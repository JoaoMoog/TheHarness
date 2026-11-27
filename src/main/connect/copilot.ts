import { mkdir, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import type { ConnectionMethod } from '@shared/domain';
import { ConnectError, PrevalidationError, isAbort } from '@shared/engine/services';
import type { AiService, AiSignIn, PrevalidationInput, StepReporter } from '@shared/engine/services';
import { readPrevalidationAnswer } from '@shared/rules/prevalidation';
import { CONVERSATION_SCHEMA, ORGANIZE_SCHEMA, PREVALIDATION_SCHEMA, conversationPrompt, organizePrompt, prevalidationPrompt } from './prompts';
import { readGuard } from './read-guard';

/**
 * GitHub Copilot, through the engine the Copilot CLI runs on (Microsoft's
 * Copilot SDK). The engine runs as a program of its own, next to the app,
 * with a folder of its own; it keeps the GitHub sign-in in Windows' own
 * credential store, never in the app's files.
 *
 * Signing in, in this order: the token kept in Ajustes › Administração; the
 * sign-in the person already has (the GitHub CLI, or an earlier "Conectar");
 * otherwise GitHub's own sign-in in the browser, or a code to type there.
 *
 * Every session the app opens to ask something can do nothing but answer:
 * no tools, no commands, no files, no memory, no instructions read from
 * anywhere. The pre-validation's session can also look at files, search
 * them and list them, only inside the task's repositories (`read-guard`).
 */

/* ------------------------------------------------- the parts of the SDK used */

export type LoginStep =
  | { kind: 'open-url'; url: string }
  | { kind: 'input-required'; prompt: string }
  | { kind: 'awaiting' }
  | { kind: 'needs-interaction' }
  | { kind: 'completed'; result: { status: string; login?: string; accounts?: Array<{ selectionId: string; login: string }> } }
  | { kind: 'error'; message: string }
  | { kind: 'device-code'; userCode: string; verificationUri: string; expiresIn: number; interval: number };

export interface SessionLike {
  readonly sessionId: string;
  rpc: {
    accounts: {
      login: {
        begin(params: { kind: 'gitHub' | 'gitHubEnterpriseCloud'; method: 'web' | 'device-code' }): Promise<{ flowId: string; step: LoginStep }>;
        advance(params: { flowId: string; input?: string }): Promise<LoginStep>;
        cancel(params: { flowId: string }): Promise<void>;
      };
    };
    ui?: {
      handlePendingSessionLimitsExhausted(params: { requestId: string; response: { action: 'cancel' } }): Promise<unknown>;
    };
  };
  on(type: 'assistant.usage', handler: (event: { data: { model?: string; copilotUsage?: { totalNanoAiu?: number } } }) => void): () => void;
  on(type: 'tool.execution_start', handler: (event: { data: { toolName: string; arguments?: unknown; mcpServerName?: string } }) => void): () => void;
  on(type: 'session_limits_exhausted.requested', handler: (event: { data: { requestId: string } }) => void): () => void;
  sendAndWait(options: { prompt: string; responseSchema?: Record<string, unknown> }, timeout?: number): Promise<{ data?: { content?: string } } | undefined>;
  /** Stops what the session is doing: waiting for an answer does not. */
  abort(): Promise<void>;
  disconnect(): Promise<void>;
}

export interface ClientLike {
  start(): Promise<void>;
  stop(): Promise<unknown>;
  getAuthStatus(): Promise<{ isAuthenticated: boolean; authType?: string; login?: string; host?: string; statusMessage?: string }>;
  listModels(): Promise<Array<{ id: string; name?: string; policy?: { state?: string } }>>;
  createSession(config: Record<string, unknown>): Promise<SessionLike>;
  deleteSession?(sessionId: string): Promise<void>;
}

export interface ClientSettings {
  /** The engine program. */
  path: string;
  /** The engine's own folder (its COPILOT_HOME). */
  home: string;
  /** The environment it runs with: the person's, without any token in it. */
  env: Record<string, string>;
  token?: string;
  resolveProxy?: (url: string) => Promise<string | undefined>;
  proxyLogin?: () => { username: string; password: string } | undefined;
}

export type ClientMaker = (settings: ClientSettings) => Promise<ClientLike>;

/** The real one: the SDK, loaded only when the AI is first used. */
export const makeSdkClient: ClientMaker = async (settings) => {
  const { CopilotClient, RuntimeConnection } = await import('@microsoft/copilot-sdk');
  const client = new CopilotClient({
    mode: 'coding-agent',
    runtime: RuntimeConnection.forSpawnedStdio({ path: settings.path, env: settings.env, baseDirectory: settings.home }),
    github: settings.token ? { token: settings.token, useLoggedInUser: false } : { useLoggedInUser: true },
    ...(settings.resolveProxy || settings.proxyLogin
      ? {
          network: {
            ...(settings.resolveProxy ? { resolveProxy: (request: { url: string }) => settings.resolveProxy!(request.url) } : {}),
            ...(settings.proxyLogin ? { authenticateBasic: async () => settings.proxyLogin!() } : {}),
          },
        }
      : {}),
  } as ConstructorParameters<typeof CopilotClient>[0]);
  return client as unknown as ClientLike;
};

/* ------------------------------------------------------------------ rules */

/** Variables that carry a GitHub token: the engine must not pick one up from the person's own environment. */
const TOKEN_VARIABLES = ['GH_TOKEN', 'GITHUB_TOKEN', 'COPILOT_GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN', 'COPILOT_SDK_AUTH_TOKEN'];
/** Variables that would change how the engine itself starts. */
const STARTUP_VARIABLES = ['NODE_OPTIONS', 'ELECTRON_RUN_AS_NODE', 'COPILOT_HOME', 'COPILOT_CLI_PATH'];

/** The environment the engine runs with. */
export function engineEnv(env: NodeJS.ProcessEnv, githubHost?: string): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) continue;
    const upper = name.toUpperCase();
    if (TOKEN_VARIABLES.includes(upper) || STARTUP_VARIABLES.includes(upper) || upper.startsWith('HARNESS_')) continue;
    clean[name] = value;
  }
  if (githubHost) clean['GH_HOST'] = new URL(githubHost).host;
  return clean;
}

/** What went wrong, as the person is told: the company's rule, a missing licence, the network. */
export function copilotProblem(error: unknown): ConnectError {
  if (error instanceof ConnectError) return error;
  const message = String((error as Error)?.message ?? error);
  if (/polic(y|ies)|disabled by (your|the) (organization|enterprise|administrator)|Copilot CLI/i.test(message)) return new ConnectError('copilot-policy', message.slice(0, 300));
  if (/no (active )?copilot|not (have|entitled)|subscription|seat|licen[cs]e|not authorized to use|403/i.test(message)) return new ConnectError('copilot-no-seat', message.slice(0, 300));
  if (/bad credentials|401|token (is )?(invalid|expired|revoked)/i.test(message)) return new ConnectError('token-invalid', message.slice(0, 300));
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network|proxy|certificate|timed? ?out|socket/i.test(message)) return new ConnectError('offline', message.slice(0, 300));
  return new ConnectError('unexpected', message.slice(0, 300));
}

/** How the engine got in, in the app's words. */
export function methodOf(authType: string | undefined, hasToken: boolean): ConnectionMethod {
  if (hasToken || authType === 'token' || authType === 'env' || authType === 'api-key' || authType === 'copilot-api-token') return 'token';
  if (authType === 'gh-cli') return 'gh';
  return 'github';
}

/** The safest session there is: it can only answer. */
export function quietSession(workingDirectory: string): Record<string, unknown> {
  return {
    workingDirectory,
    tools: { availableTools: [] },
    permissions: { onRequest: async () => ({ kind: 'reject' }) },
    state: { enableCrossSessionStore: false, skipEmbeddingRetrieval: true, embeddingCacheStorage: 'in-memory', memory: { enabled: false } },
    instructions: { skipCustomInstructions: true, onDemandDiscovery: false },
    github: { telemetryEnabled: false },
    skills: { enabled: false },
    hooks: { enableRepositoryHooks: false },
    git: { enableHostGitOperations: false, coauthorEnabled: false },
    agents: { localDiscoveryOnly: true },
    mcp: { oauthTokenStorage: 'in-memory' },
  };
}

/** What a pre-validation may use: look at a file, search inside files, list files by name. Nothing that writes or runs. */
export const READ_TOOLS: readonly string[] = ['view', 'grep', 'glob'];

/**
 * The session a pre-validation reads in: the safest one, plus the three read
 * tools, the other repositories, and the guard every read goes through.
 */
export function readOnlySession(
  roots: readonly string[],
  options: { model?: string; maxCredits: number; onRequest: (request: unknown) => Promise<unknown> },
): Record<string, unknown> {
  const [first = '', ...others] = roots;
  return {
    ...quietSession(first),
    ...(options.model && options.model !== 'auto' ? { model: options.model } : {}),
    // Nothing on the computer tells the session how to behave: no config files read from the folders.
    enableConfigDiscovery: false,
    tools: { availableTools: READ_TOOLS.map((name) => `builtin:${name}`) },
    filesystem: { additionalDirectories: others },
    // No helper agents: they would bring tools of their own.
    agents: { localDiscoveryOnly: true, includedBuiltinAgents: [] },
    permissions: { onRequest: options.onRequest },
    execution: { limits: { maxAiCredits: Math.max(MIN_CREDITS, options.maxCredits) } },
  };
}

/** "Lendo portal-api/src/Pedidos…": what is being read, said with the repository's name, never a full path. */
export function readingNow(args: unknown, roots: readonly string[], names: readonly string[]): string {
  const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {};
  const given = ['path', 'file', 'filePath', 'directory', 'dir', 'cwd'].map((key) => record[key]).find((value): value is string => typeof value === 'string');
  if (given) {
    for (const [index, root] of roots.entries()) {
      const inside = relative(root, isAbsolute(given) ? given : join(roots[0] ?? '', given));
      if (!inside.startsWith('..') && !isAbsolute(inside)) {
        const shown = inside.replace(/\\/g, '/').split('/').slice(0, 3).join('/');
        return `Lendo ${names[index] ?? 'o código'}${shown ? `/${shown}` : ''}…`;
      }
    }
  }
  return 'Lendo o código…';
}

/** The answer "Testar IA" asks for: it proves the model answered, and costs almost nothing. */
const TEST_SCHEMA = {
  type: 'object',
  properties: { ok: { type: 'boolean' } },
  required: ['ok'],
  additionalProperties: false,
} as const;

/** The engine refuses a lower ceiling. */
const MIN_CREDITS = 30;
const LOGIN_TIMEOUT_MS = 10 * 60_000;
const TEST_TIMEOUT_MS = 90_000;
/** Reading one request; the engine's own wait, a little longer than the one in `engine/connected`. */
const ORGANIZE_TIMEOUT_MS = 100_000;
/** Reading a task's code; a little longer than the engine's own limit of six minutes, which stops it first. */
const PREVALIDATION_TIMEOUT_MS = 390_000;

const stopped = (): Error => Object.assign(new Error('stopped'), { name: 'AbortError' });

/* ---------------------------------------------------------------- service */

export interface CopilotOptions {
  /** Where the engine is; downloads it (saying how far it got) when it is not here yet. */
  motor(step: StepReporter, signal: AbortSignal): Promise<string>;
  /** The engine's own folder. */
  home: string;
  token(): string | undefined;
  githubHost(): string | undefined;
  model(): string | undefined;
  /** Opens GitHub's sign-in page in the person's browser. */
  openUrl(url: string): void;
  resolveProxy?: (url: string) => Promise<string | undefined>;
  proxyLogin?: () => { username: string; password: string } | undefined;
  env?: NodeJS.ProcessEnv;
  makeClient?: ClientMaker;
  /** Told what happened, for the diagnostics. Never a token, an address with a code, or what the AI read. */
  note?: (what: string, detail?: Record<string, unknown>) => void;
}

export interface CopilotService extends AiService {
  /** Stops the engine: the app is closing. */
  dispose(): Promise<void>;
}

export function createCopilotService(options: CopilotOptions): CopilotService {
  const make = options.makeClient ?? makeSdkClient;
  const note = options.note ?? (() => undefined);
  let current: { key: string; client: ClientLike } | null = null;

  /** The engine running with what the variables say now; started again when they changed. */
  async function clientFor(path: string): Promise<ClientLike> {
    const token = options.token();
    const host = options.githubHost();
    const key = JSON.stringify([path, token ? 'token' : 'user', token, host]);
    if (current?.key === key) return current.client;
    await stop();
    await mkdir(options.home, { recursive: true });
    const client = await make({
      path,
      home: options.home,
      env: engineEnv(options.env ?? process.env, host),
      token,
      resolveProxy: options.resolveProxy,
      proxyLogin: options.proxyLogin,
    });
    try {
      await client.start();
      note('copilot engine started', { token: Boolean(token), host: host ?? 'github.com' });
    } catch (error) {
      note('copilot engine did not start', { error: String((error as Error)?.message ?? error) });
      await client.stop().catch(() => undefined);
      // It would not even start: an antivirus, a company rule, a damaged download.
      throw new ConnectError('engine-blocked', String((error as Error)?.message ?? error).slice(0, 300));
    }
    current = { key, client };
    return client;
  }

  async function stop(): Promise<void> {
    const running = current;
    current = null;
    await running?.client.stop().catch(() => undefined);
  }

  /** A session that can only answer, in an empty folder of the engine's own. */
  async function quiet(client: ClientLike, extra: Record<string, unknown> = {}): Promise<SessionLike> {
    const folder = join(options.home, 'vazio');
    await mkdir(folder, { recursive: true });
    return client.createSession({ ...quietSession(folder), ...extra });
  }

  /** GitHub's own sign-in: a page in the browser, or a code to type there. */
  async function logIn(client: ClientLike, step: StepReporter, signal: AbortSignal, deviceCode: boolean): Promise<void> {
    const session = await quiet(client);
    const host = options.githubHost();
    const login = session.rpc.accounts.login;
    let flowId: string | null = null;
    // Stopped by the person, or given up on after a while: either way GitHub is told, and nothing waits any longer.
    const stopped = AbortSignal.any([signal, AbortSignal.timeout(LOGIN_TIMEOUT_MS)]);
    const onStop = (): void => {
      if (flowId) void login.cancel({ flowId }).catch(() => undefined);
    };
    stopped.addEventListener('abort', onStop, { once: true });
    /** Waits for the engine, unless the sign-in is stopped first. */
    const until = <T>(work: Promise<T>): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const quit = (): void => reject(signal.aborted ? Object.assign(new Error('stopped'), { name: 'AbortError' }) : new ConnectError('github-login-failed', 'the sign-in took too long'));
        if (stopped.aborted) {
          // What the engine answers afterwards no longer matters, but it must not go unanswered.
          work.catch(() => undefined);
          return quit();
        }
        stopped.addEventListener('abort', quit, { once: true });
        work.then(
          (value) => {
            stopped.removeEventListener('abort', quit);
            resolve(value);
          },
          (error: unknown) => {
            stopped.removeEventListener('abort', quit);
            reject(error);
          },
        );
      });
    try {
      const begun = await until(login.begin({ kind: host ? 'gitHubEnterpriseCloud' : 'gitHub', method: deviceCode ? 'device-code' : 'web' }));
      flowId = begun.flowId;
      const advance = (input?: string): Promise<LoginStep> => until(login.advance({ flowId: begun.flowId, ...(input === undefined ? {} : { input }) }));
      let next: LoginStep = begun.step;
      for (let turns = 0; turns < 12; turns++) {
        switch (next.kind) {
          case 'open-url':
            note('github sign-in opened in the browser');
            options.openUrl(next.url);
            step({ kind: 'waiting-browser', url: next.url });
            next = await advance();
            break;
          case 'device-code':
            note('github sign-in with a code');
            step({ kind: 'device-code', code: next.userCode, url: next.verificationUri });
            next = await advance();
            break;
          case 'input-required':
            next = await advance(host ? new URL(host).host : '');
            break;
          case 'awaiting':
          case 'needs-interaction':
            next = await advance();
            break;
          case 'completed': {
            const { status, accounts } = next.result;
            note('github sign-in ended', { status });
            if (status === 'completed') return;
            if (status === 'needs-account-selection' && accounts?.[0]) {
              next = await advance(accounts[0].selectionId);
              break;
            }
            // Windows' credential store was not there to keep the sign-in, and the app will not keep it in plain text.
            throw new ConnectError('github-login-failed', status);
          }
          case 'error':
            throw new ConnectError('github-login-failed', next.message.slice(0, 300));
        }
      }
      throw new ConnectError('github-login-failed', 'the sign-in did not finish');
    } catch (error) {
      if (signal.aborted) throw Object.assign(new Error('stopped'), { name: 'AbortError' });
      throw error instanceof ConnectError ? error : new ConnectError('github-login-failed', String((error as Error)?.message ?? error).slice(0, 300));
    } finally {
      stopped.removeEventListener('abort', onStop);
      await session.disconnect().catch(() => undefined);
    }
  }

  /**
   * The engine running and signed in, without asking the person anything:
   * after the app opens again, "Testar IA" starts it by itself. A sign-in
   * that is gone is said as such, so "Conectar de novo" is what is offered.
   */
  async function ready(): Promise<ClientLike> {
    if (current) return current.client;
    const signal = AbortSignal.timeout(LOGIN_TIMEOUT_MS);
    const path = await options.motor(() => undefined, signal);
    const client = await clientFor(path);
    const status = await client.getAuthStatus();
    if (!status.isAuthenticated) throw new ConnectError(options.token() ? 'token-invalid' : 'github-login-failed', status.statusMessage?.slice(0, 300));
    return client;
  }

  /** Signed in is not enough: the person needs a Copilot licence, and the company must allow the CLI. */
  async function checkAllowed(client: ClientLike): Promise<void> {
    let models: Awaited<ReturnType<ClientLike['listModels']>>;
    try {
      models = await client.listModels();
    } catch (error) {
      throw copilotProblem(error);
    }
    if (models.length === 0) throw new ConnectError('copilot-no-seat', 'no models offered');
  }

  /**
   * One question with a strict answer, in a quiet session with no tools: the
   * organizer's and the Conversa's. What was asked and answered stays out of
   * the diagnostics; only the credits and the model are noted.
   */
  async function quietAnswer(
    ask: { prompt: string; schema: unknown; model: string; what: 'organize' | 'conversation' },
    signal: AbortSignal,
  ): Promise<{ answer: unknown; credits: number; model: string }> {
    if (signal.aborted) throw stopped();
    const client = await ready();
    const model = ask.model;
    let session: SessionLike;
    try {
      session = await quiet(client, {
        ...(model && model !== 'auto' ? { model } : {}),
        execution: { limits: { maxAiCredits: MIN_CREDITS } },
      });
    } catch (error) {
      throw copilotProblem(error);
    }
    let credits = 0;
    let used = model && model !== 'auto' ? model : '';
    const stopListening = session.on('assistant.usage', (event) => {
      credits += (event.data.copilotUsage?.totalNanoAiu ?? 0) / 1e9;
      if (event.data.model) used = event.data.model;
    });
    // Waiting for the answer does not stop the work: the session itself is told to stop.
    const onStop = (): void => void session.abort().catch(() => undefined);
    signal.addEventListener('abort', onStop, { once: true });
    try {
      // Cancelled while the session was being made: nothing is sent, and the session is told to stop all the same.
      if (signal.aborted) {
        onStop();
        throw stopped();
      }
      const answer = await session.sendAndWait({ prompt: ask.prompt, responseSchema: ask.schema as Record<string, unknown> }, ORGANIZE_TIMEOUT_MS);
      if (signal.aborted) throw stopped();
      // What was said and what the AI answered stay out of the diagnostics.
      note(ask.what === 'organize' ? 'copilot organized a request' : 'copilot read an answer of the Conversa', { model: used || 'auto', credits });
      return { answer: answer?.data?.content ?? '', credits, model: used || 'auto' };
    } catch (error) {
      if (signal.aborted || isAbort(error)) throw stopped();
      const problem = copilotProblem(error);
      note(ask.what === 'organize' ? 'copilot organize failed' : 'copilot conversation failed', { kind: problem.kind, message: problem.detail ?? '' });
      throw problem;
    } finally {
      signal.removeEventListener('abort', onStop);
      stopListening();
      await session.disconnect().catch(() => undefined);
      await client.deleteSession?.(session.sessionId).catch(() => undefined);
    }
  }

  return {
    async signIn({ step, signal, deviceCode }): Promise<AiSignIn> {
      try {
        const path = await options.motor(step, signal);
        if (signal.aborted) throw Object.assign(new Error('stopped'), { name: 'AbortError' });
        step({ kind: 'starting' });
        const client = await clientFor(path);
        let status = await client.getAuthStatus();
        note('copilot sign-in status', { signedIn: status.isAuthenticated, authType: status.authType ?? '', message: status.statusMessage ?? '' });
        if (!status.isAuthenticated) {
          // A token that does not get in is the token's problem; asking for a sign-in would not fix it.
          if (options.token()) throw new ConnectError('token-invalid', status.statusMessage?.slice(0, 300));
          await logIn(client, step, signal, Boolean(deviceCode));
          status = await client.getAuthStatus();
          if (!status.isAuthenticated) throw new ConnectError('github-login-failed', status.statusMessage?.slice(0, 300));
        }
        step({ kind: 'starting' });
        await checkAllowed(client);
        return { account: status.login ?? '', method: methodOf(status.authType, Boolean(options.token())) };
      } catch (error) {
        if (isAbort(error) || signal.aborted) throw Object.assign(new Error('stopped'), { name: 'AbortError' });
        const problem = copilotProblem(error);
        note('copilot sign-in failed', { kind: problem.kind, message: problem.detail ?? '' });
        throw problem;
      }
    },

    async test() {
      const client = await ready();
      const model = options.model();
      let session: SessionLike;
      try {
        session = await quiet(client, {
          ...(model && model !== 'auto' ? { model } : {}),
          execution: { limits: { maxAiCredits: MIN_CREDITS } },
        });
      } catch (error) {
        throw copilotProblem(error);
      }
      let credits = 0;
      let used = model && model !== 'auto' ? model : '';
      const stopListening = session.on('assistant.usage', (event) => {
        credits += (event.data.copilotUsage?.totalNanoAiu ?? 0) / 1e9;
        if (event.data.model) used = event.data.model;
      });
      try {
        const answer = await session.sendAndWait(
          { prompt: 'Teste de conexão. Responda apenas com {"ok": true}.', responseSchema: TEST_SCHEMA as unknown as Record<string, unknown> },
          TEST_TIMEOUT_MS,
        );
        const content = answer?.data?.content ?? '';
        if (!/"ok"\s*:\s*true/.test(content)) throw new ConnectError('unexpected', 'the answer was not the one asked for');
        note('copilot test answered', { model: used || 'auto', credits });
        return { model: used || 'auto', credits };
      } catch (error) {
        const problem = copilotProblem(error);
        note('copilot test failed', { kind: problem.kind, message: problem.detail ?? '' });
        throw problem;
      } finally {
        stopListening();
        await session.disconnect().catch(() => undefined);
        await client.deleteSession?.(session.sessionId).catch(() => undefined);
      }
    },

    async organize(input, signal) {
      return quietAnswer({ prompt: organizePrompt(input), schema: ORGANIZE_SCHEMA, model: input.model, what: 'organize' }, signal);
    },

    async interpretAnswer(input, signal) {
      return quietAnswer({ prompt: conversationPrompt(input), schema: CONVERSATION_SCHEMA, model: input.model, what: 'conversation' }, signal);
    },

    async prevalidate(input: PrevalidationInput, progress, signal) {
      if (signal.aborted) throw stopped();
      // The folders as they really are on disk; one that is gone means there is no code to read.
      const roots: string[] = [];
      for (const repository of input.repositories) {
        const real = await realpath(repository.path).catch(() => null);
        if (!real) throw new PrevalidationError('no-code', repository.name);
        roots.push(real);
      }
      if (roots.length === 0) throw new PrevalidationError('no-code');

      const client = await ready();
      const guard = await readGuard(roots);
      let session: SessionLike;
      try {
        session = await client.createSession(
          readOnlySession(roots, {
            model: input.model,
            maxCredits: input.maxCredits,
            onRequest: async (request) => {
              const decision = await guard(request);
              if (decision.kind === 'reject') note('copilot read refused', { why: decision.feedback });
              return decision;
            },
          }),
        );
      } catch (error) {
        throw copilotProblem(error);
      }

      let credits = 0;
      let used = input.model && input.model !== 'auto' ? input.model : '';
      let outOfBounds = false;
      let overLimit = false;
      const names = input.repositories.map((repository) => repository.name);
      const stopListening = [
        session.on('assistant.usage', (event) => {
          credits += (event.data.copilotUsage?.totalNanoAiu ?? 0) / 1e9;
          if (event.data.model) used = event.data.model;
        }),
        session.on('tool.execution_start', (event) => {
          // Only the three read tools were offered; anything else means the session is not what it should be.
          if (!READ_TOOLS.includes(event.data.toolName) || event.data.mcpServerName) {
            outOfBounds = true;
            note('copilot used a tool it was not given', { tool: event.data.toolName });
            void session.abort().catch(() => undefined);
            return;
          }
          progress(readingNow(event.data.arguments, roots, names));
        }),
        session.on('session_limits_exhausted.requested', (event) => {
          // The ceiling is the person's: it is never raised from here.
          overLimit = true;
          void session.rpc.ui?.handlePendingSessionLimitsExhausted({ requestId: event.data.requestId, response: { action: 'cancel' } }).catch(() => undefined);
        }),
      ];
      const onStop = (): void => void session.abort().catch(() => undefined);
      signal.addEventListener('abort', onStop, { once: true });
      try {
        if (signal.aborted) {
          onStop();
          throw stopped();
        }
        const answer = await session.sendAndWait(
          { prompt: prevalidationPrompt(input), responseSchema: PREVALIDATION_SCHEMA as unknown as Record<string, unknown> },
          PREVALIDATION_TIMEOUT_MS,
        );
        if (signal.aborted) throw stopped();
        if (outOfBounds) throw new PrevalidationError('policy', 'a tool that was not offered', credits);
        if (overLimit) throw new PrevalidationError('over-limit', undefined, credits);
        const read = readPrevalidationAnswer(answer?.data?.content ?? '', input);
        if (!read) throw new PrevalidationError('unreadable-answer', undefined, credits);
        // What the code says and what the AI answered stay out of the diagnostics.
        note('copilot pre-validated a task', { model: used || 'auto', credits, findings: read.findings.length });
        return { ...read, credits, model: used || 'auto' };
      } catch (error) {
        if (signal.aborted || isAbort(error)) throw stopped();
        if (error instanceof PrevalidationError) throw error.credits === credits ? error : new PrevalidationError(error.kind, error.detail, credits);
        if (outOfBounds) throw new PrevalidationError('policy', 'a tool that was not offered', credits);
        if (overLimit) throw new PrevalidationError('over-limit', undefined, credits);
        const problem = copilotProblem(error);
        note('copilot pre-validation failed', { kind: problem.kind, message: problem.detail ?? '' });
        throw problem;
      } finally {
        signal.removeEventListener('abort', onStop);
        for (const off of stopListening) off();
        await session.disconnect().catch(() => undefined);
        await client.deleteSession?.(session.sessionId).catch(() => undefined);
      }
    },

    async signOut() {
      // The sign-in stays in Windows' credential store, for the next "Conectar"; the engine stops.
      await stop();
    },

    dispose: stop,
  };
}
