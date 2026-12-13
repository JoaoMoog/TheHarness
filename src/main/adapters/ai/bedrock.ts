import { realpath } from 'node:fs/promises';
import Anthropic from '@anthropic-ai/sdk';
import { AnthropicBedrockMantle } from '@anthropic-ai/bedrock-sdk';
import type { AiModelInfo, ConnectionMethod, ModelStrength } from '@shared/domain/model';
import { readModelSpec } from '@shared/domain/ai/agent-models';
import { ConnectError, PrevalidationError, isAbort } from '@shared/application/ports';
import type { AiService, AiSignIn, PrevalidationInput, StepReporter } from '@shared/application/ports';
import { readFixAnswer, readReproduceAnswer } from '@shared/domain/ai/agents';
import { readPrevalidationAnswer } from '@shared/domain/ai/prevalidation';
import { CODE_TOOLS, WRITE_TOOLS, createCodeTools } from './code-tools';
import { clipResult, emptyRoot, externalProgress, externalSystemNote, externalToolsNote } from './external-tools';
import type { ExternalTool, ExternalToolsFactory } from './external-tools';
import { ACCEPTANCE_SCHEMA, acceptancePrompt, cloudCheckPrompt, DATA_ANALYSIS_SCHEMA, dataAnalysisPrompt, fixSchemaFor, REPRODUCE_SCHEMA, REVIEW_SCHEMA, TEST_PLAN_SCHEMA, STUDY_SCHEMA, fixPrompt, reproducePrompt, reviewPrompt, studyPrompt, testPlanPrompt } from './agent-prompts';
import { readStudyAnswer } from '@shared/domain/brain/study';
import { readTestPlanAnswer } from '@shared/domain/ai/test-plan';
import { CLOUD_CHECK_SCHEMA, readCloudCheckAnswer } from '@shared/domain/cloudformation/model';
import { readDataAnalysisAnswer } from '@shared/domain/databases/analysis';
import { readAcceptanceAnswer } from '@shared/domain/quality/acceptance';
import { readReviewAnswer } from '@shared/domain/review/pr-review';
import { BRIEFING_SCHEMA, CARD_CHANGE_SCHEMA, CONVERSATION_SCHEMA, EXPLAIN_SCHEMA, FAILURE_SCHEMA, ORGANIZE_SCHEMA, PREVALIDATION_SCHEMA, PULL_REQUEST_TEXT_SCHEMA, RELEASE_NOTES_SCHEMA, briefingPrompt, cardChangePrompt, conversationPrompt, explainPrompt, failurePrompt, organizePrompt, prevalidationPrompt, pullRequestTextPrompt, releaseNotesPrompt, assistPrompt, assistSchema } from './prompts';

/**
 * O Claude no AWS Bedrock (o endpoint bedrock-mantle, com a mesma API de
 * mensagens da Anthropic), como a segunda IA do app. Faz o mesmo que o
 * Copilot: organizar um pedido, ler uma resposta da Conversa e pré-validar
 * uma tarefa lendo o código, só lendo.
 *
 * A entrada, nesta ordem: a chave do Bedrock guardada (cifrada) pelo app; as
 * chaves de acesso do IAM guardadas pelo app; o perfil do AWS CLI escolhido
 * (inclusive de login único); e, sem nada disso, o que a AWS já usa neste
 * computador. Os pedidos passam pela mesma sessão de rede do resto do app,
 * que segue o proxy e os certificados que o Windows conhece.
 *
 * Os créditos seguem a mesma conta do Copilot (1 crédito = US$ 0,01), com o
 * preço por milhão de tokens de cada modelo; é uma estimativa, para o limite
 * do dia funcionar igual com as duas IAs.
 */

export interface BedrockSettings {
  region: string;
  model: string;
  profile?: string;
  apiKey?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  sessionToken?: string;
  /** AWS_ENTRADA=navegador: o login do console pelo navegador, num perfil; chaves guardadas ficam de fora. */
  browserLogin?: boolean;
}

/** O login da AWS no navegador (console-login.ts); os testes passam um de mentira. */
export interface AwsBrowserLogin {
  signIn(input: { region: string; profile?: string; step: StepReporter; signal: AbortSignal }): Promise<{ profile: string; session: string; account: string }>;
}

/** A parte do cliente da Anthropic que o app usa; os testes passam uma de mentira. */
export interface MessagesLike {
  create(body: Record<string, unknown>, options?: { signal?: AbortSignal; timeout?: number }): Promise<MessageLike>;
}

export interface MessageLike {
  model?: string;
  stop_reason: string | null;
  content: Array<{ type: string; text?: string; id?: string; name?: string; input?: unknown }>;
  usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
}

export type BedrockClientMaker = (settings: BedrockSettings) => MessagesLike;

export interface BedrockOptions {
  settings(): BedrockSettings;
  /** O fetch da sessão de rede do app (o proxy e os certificados do Windows). */
  fetch?: typeof fetch;
  makeClient?: BedrockClientMaker;
  /** Entrar na AWS pelo navegador, sem o AWS CLI. */
  browserLogin?: AwsBrowserLogin;
  /** Os modelos do Bedrock na região de agora; os testes passam uma lista de mentira. */
  listModelIds?: (settings: BedrockSettings) => Promise<string[]>;
  /** Fica sabendo o que aconteceu, para o diagnóstico. Nunca uma chave, o que foi perguntado ou o que a IA leu. */
  note?: (what: string, detail?: Record<string, unknown>) => void;
  /** As ferramentas de fora do código (as de leitura do Datadog e dos bancos), para os agentes que investigam. */
  externalTools?: ExternalToolsFactory;
}

export const DEFAULT_BEDROCK_MODEL = 'anthropic.claude-opus-5-5';

const TEST_TIMEOUT_MS = 90_000;
const ORGANIZE_TIMEOUT_MS = 100_000;
/** Cada passo da leitura do código; a leitura toda tem o limite de seis minutos do app. */
const STEP_TIMEOUT_MS = 180_000;
/** Quantas vezes a IA pode pedir uma ferramenta numa pré-validação. */
const MAX_TURNS = 40;
/** Corrigir pede mais passos: ler, mudar e conferir. */
const MAX_FIX_TURNS = 80;

/** Preço de cada modelo no Bedrock, em US$ por milhão de tokens (entrada, saída). */
const PRICES: ReadonlyArray<[RegExp, number, number]> = [
  [/opus-5-5/, 4, 20],
  [/opus-(5|4-[5-8])/, 5, 25],
  [/sonnet/, 2, 10],
  [/haiku-5-5/, 0.1, 0.5],
  [/haiku/, 1, 5],
  [/fable|mythos/, 10, 50],
];

/** Quanto custou uma resposta, em créditos (centavos de dólar). */
export function creditsOf(model: string, usage: MessageLike['usage']): number {
  const [, input, output] = PRICES.find(([pattern]) => pattern.test(model)) ?? [/./, 5, 25];
  const fresh = usage?.input_tokens ?? 0;
  const read = usage?.cache_read_input_tokens ?? 0;
  const written = usage?.cache_creation_input_tokens ?? 0;
  const dollars = ((fresh + read * 0.1 + written * 1.25) * input + (usage?.output_tokens ?? 0) * output) / 1e6;
  return dollars * 100;
}

/** O esforço só vai para os modelos que o aceitam; os mais antigos recusariam o pedido. */
const takesEffort = (model: string): boolean => /(opus|sonnet|haiku)-5|fable|mythos|opus-4-[678]|sonnet-4-6/.test(model);

/** Como o app entrou na AWS, nas palavras dele. */
export function methodOf(settings: BedrockSettings): ConnectionMethod {
  if (settings.browserLogin) return 'aws-console';
  if (settings.apiKey) return 'aws-api-key';
  if (settings.accessKeyId && settings.secretAccessKey) return 'aws-keys';
  return 'aws-profile';
}

/** O que deu errado, do jeito que é dito à pessoa: a entrada na AWS, o acesso ao modelo, a rede. */
export function bedrockProblem(error: unknown): ConnectError {
  if (error instanceof ConnectError) return error;
  const message = String((error as Error)?.message ?? error).slice(0, 300);
  const status = (error as { status?: number } | null)?.status;
  const name = String((error as { name?: string } | null)?.name ?? '');
  if (error instanceof Anthropic.APIConnectionError && !(error instanceof Anthropic.APIConnectionTimeoutError)) return new ConnectError('offline', message);
  if (status === 401) return new ConnectError('aws-credentials', message);
  if (status === 403) {
    // Uma assinatura que não confere é a entrada; o resto é acesso ao modelo (o IAM ou o acesso no Bedrock).
    if (/signature|security token|credential|expired/i.test(message)) return new ConnectError('aws-credentials', message);
    return new ConnectError('bedrock-no-access', message);
  }
  if (status === 404 || (status === 400 && /model/i.test(message))) return new ConnectError('bedrock-model', message);
  if (/CredentialsProviderError|Could not load credentials|credential|SSO|token (has )?expired|profile/i.test(`${name} ${message}`)) {
    return new ConnectError('aws-credentials', message);
  }
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network|proxy|certificate|socket|fetch failed/i.test(message)) return new ConnectError('offline', message);
  return new ConnectError('unexpected', message);
}

/** O cliente de verdade: o Claude in Amazon Bedrock, com a região e a entrada de agora. */
export function makeMantleClient(settings: BedrockSettings, fetchHere?: typeof fetch): MessagesLike {
  const client = new AnthropicBedrockMantle({
    awsRegion: settings.region,
    ...(settings.apiKey ? { apiKey: settings.apiKey } : {}),
    ...(settings.accessKeyId && settings.secretAccessKey
      ? { awsAccessKey: settings.accessKeyId, awsSecretAccessKey: settings.secretAccessKey, awsSessionToken: settings.sessionToken ?? null }
      : {}),
    ...(settings.profile ? { awsProfile: settings.profile } : {}),
    ...(fetchHere ? { fetch: fetchHere as never } : {}),
    maxRetries: 2,
  });
  return client.messages as unknown as MessagesLike;
}

/**
 * Os modelos que a conta tem no bedrock-mantle (o mesmo endpoint das
 * mensagens): o `/v1/models` dele, no formato da OpenAI. O cliente da
 * Anthropic não tem a lista, mas assina o pedido do mesmo jeito.
 */
export async function listMantleModels(settings: BedrockSettings, fetchHere?: typeof fetch): Promise<string[]> {
  const client = new AnthropicBedrockMantle({
    awsRegion: settings.region,
    baseURL: `https://bedrock-mantle.${settings.region}.api.aws`,
    ...(settings.apiKey ? { apiKey: settings.apiKey } : {}),
    ...(settings.accessKeyId && settings.secretAccessKey
      ? { awsAccessKey: settings.accessKeyId, awsSecretAccessKey: settings.secretAccessKey, awsSessionToken: settings.sessionToken ?? null }
      : {}),
    ...(settings.profile ? { awsProfile: settings.profile } : {}),
    ...(fetchHere ? { fetch: fetchHere as never } : {}),
    maxRetries: 1,
  });
  const listed = await client.get<{ data?: Array<{ id?: unknown }> }>('/v1/models', { timeout: 30_000 });
  return (listed.data ?? []).map((model) => model.id).filter((id): id is string => typeof id === 'string');
}

/** O que a família do Claude diz do modelo: o Haiku é o leve, o Sonnet o equilibrado, o resto o forte. */
const strengthOfClaude = (id: string): ModelStrength => (/haiku/.test(id) ? 'light' : /sonnet/.test(id) ? 'balanced' : 'strong');

/**
 * A lista do Bedrock nas palavras do app: só os modelos do Claude (os outros
 * não falam a API de mensagens que o app usa), com o preço da tabela do app
 * e os níveis de raciocínio dos que aceitam.
 */
export function bedrockCatalog(ids: readonly string[]): AiModelInfo[] {
  const seen = new Set<string>();
  return ids
    .filter((id) => /(^|\.)anthropic\.claude|^claude-/.test(id) && !seen.has(id) && Boolean(seen.add(id)))
    .map((id) => {
      const [, input, output] = PRICES.find(([pattern]) => pattern.test(id)) ?? [/./, 5, 25];
      return {
        id,
        name: modelName(id),
        strength: strengthOfClaude(id),
        dollars: { input, output },
        ...(takesEffort(id) ? { efforts: ['low', 'medium', 'high'], defaultEffort: 'high' } : {}),
      };
    })
    .sort((a, b) => a.dollars.input - b.dollars.input || a.name.localeCompare(b.name));
}

const stopped = (): Error => Object.assign(new Error('stopped'), { name: 'AbortError' });

/** O texto de uma resposta, juntando os blocos de texto. */
const textOf = (message: MessageLike): string =>
  message.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('');

/** "anthropic.claude-opus-5-5" vira "Claude Opus 5.5". */
export function modelName(model: string): string {
  const match = /claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(model);
  if (!match) return model;
  const [, family = '', major, minor] = match;
  return `Claude ${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}${minor ? `.${minor}` : ''}`;
}

export function createBedrockService(options: BedrockOptions): AiService {
  const note = options.note ?? (() => undefined);
  const make = options.makeClient ?? ((settings) => makeMantleClient(settings, options.fetch));

  /** As configurações de agora, com o modelo de cada pedido quando ele diz um. */
  const current = (spec?: string, override?: Partial<BedrockSettings>): BedrockSettings & { effort?: string } => {
    const settings = { ...options.settings(), ...override };
    const { model, effort } = readModelSpec(spec);
    const chosen = model && model !== 'auto' ? model : settings.model || DEFAULT_BEDROCK_MODEL;
    return { ...settings, model: chosen, ...(effort ? { effort } : {}) };
  };
  /** O raciocínio do pedido: o do agente, senão o de sempre para aquele trabalho; nada para um modelo que não aceita. */
  const effortOf = (settings: { model: string; effort?: string }, fallback: string): Record<string, string> =>
    takesEffort(settings.model) ? { effort: settings.effort ?? fallback } : {};

  /** Uma pergunta sem ferramentas, com resposta estrita: o teste, o organizador e a Conversa. */
  async function strict(
    ask: { prompt: string; schema: unknown; model?: string; what: string; timeout: number; maxTokens: number; settings?: Partial<BedrockSettings> },
    signal: AbortSignal,
  ): Promise<{ answer: string; credits: number; model: string }> {
    if (signal.aborted) throw stopped();
    const settings = current(ask.model, ask.settings);
    const client = make(settings);
    try {
      const message = await client.create(
        {
          model: settings.model,
          max_tokens: ask.maxTokens,
          messages: [{ role: 'user', content: ask.prompt }],
          output_config: { format: { type: 'json_schema', schema: ask.schema }, ...effortOf(settings, 'low') },
        },
        { signal, timeout: ask.timeout },
      );
      if (signal.aborted) throw stopped();
      const credits = creditsOf(settings.model, message.usage);
      if (message.stop_reason === 'refusal') throw new ConnectError('unexpected', 'the model declined to answer');
      // O que foi perguntado e respondido fica fora do diagnóstico.
      note(`bedrock ${ask.what}`, { model: settings.model, credits: Math.round(credits * 100) / 100 });
      return { answer: textOf(message), credits, model: settings.model };
    } catch (error) {
      if (signal.aborted || isAbort(error)) throw stopped();
      const problem = bedrockProblem(error);
      note(`bedrock ${ask.what} failed`, { kind: problem.kind, message: problem.detail ?? '' });
      throw problem;
    }
  }

  async function test(override?: Partial<BedrockSettings>): Promise<{ model: string; credits: number }> {
    const asked = await strict(
      {
        ...(override ? { settings: override } : {}),
        prompt: 'Teste de conexão. Responda apenas com {"ok": true}.',
        schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false },
        what: 'test',
        timeout: TEST_TIMEOUT_MS,
        maxTokens: 1024,
      },
      AbortSignal.timeout(TEST_TIMEOUT_MS),
    );
    if (!/"ok"\s*:\s*true/.test(asked.answer)) throw new ConnectError('unexpected', 'the answer was not the one asked for');
    return { model: asked.model, credits: asked.credits };
  }

  /**
   * A IA trabalhando no código: pede uma ferramenta, o app a roda (presa às
   * pastas dadas), e assim até ela responder com o JSON pedido. Com
   * `writable`, as duas ferramentas de escrita entram também.
   */
  async function codeLoop<T>(
    job: {
      input: { repositories: Array<{ name: string; path: string }>; model: string; maxCredits: number; taskId?: string };
      prompt: string;
      schema: unknown;
      system: string;
      read: (text: string) => T | null;
      what: string;
      writable?: boolean;
      /** Pode consultar o Datadog e os bancos (os agentes que investigam). */
      external?: boolean;
      /** Só estes bancos (a análise escolhida pela pessoa). */
      databases?: readonly string[];
      /** Pode trabalhar sem código (uma análise sem sistema): sem repositórios, ele recebe uma pasta vazia. */
      codeOptional?: boolean;
      /** O especialista em CloudFormation: as ferramentas da AWS no lugar do Datadog e dos bancos. */
      aws?: boolean;
    },
    progress: (text: string) => void,
    signal: AbortSignal,
  ): Promise<{ answer: T; credits: number; model: string }> {
    if (signal.aborted) throw stopped();
    const { input } = job;
    const external = job.external && options.externalTools ? await options.externalTools({ ...(input.taskId ? { taskId: input.taskId } : {}), ...(job.databases ? { databases: job.databases } : {}), ...(job.aws ? { aws: { repositories: input.repositories } } : {}) }).catch(() => [] as ExternalTool[]) : [];
    const externalByName = new Map(external.map((tool) => [tool.name, tool]));
    const roots: string[] = [];
    for (const repository of input.repositories) {
      const real = await realpath(repository.path).catch(() => null);
      if (!real) throw new PrevalidationError('no-code', repository.name);
      roots.push(real);
    }
    if (roots.length === 0 && job.codeOptional) roots.push(await emptyRoot());
    if (roots.length === 0) throw new PrevalidationError('no-code');

    const settings = current(input.model);
    const client = make(settings);
    const tools = await createCodeTools(roots, { signal, writable: job.writable });
    const names = input.repositories.map((repository) => repository.name);
    const messages: Array<Record<string, unknown>> = [{ role: 'user', content: job.prompt + externalToolsNote(external) }];
    let credits = 0;

    try {
      for (let turn = 0; turn < (job.writable ? MAX_FIX_TURNS : MAX_TURNS); turn++) {
        if (signal.aborted) throw stopped();
        const message = await client.create(
          {
            model: settings.model,
            max_tokens: job.writable ? 32000 : 16000,
            // O que já foi lido fica em cache entre um passo e outro: cada passo só paga o que é novo.
            cache_control: { type: 'ephemeral' },
            system: external.length > 0 ? `${job.system} ${externalSystemNote(external)}` : job.system,
            tools: [
              ...(job.writable ? [...CODE_TOOLS, ...WRITE_TOOLS] : CODE_TOOLS),
              ...external.map((tool) => ({ name: tool.name, description: tool.description, input_schema: tool.input_schema })),
            ],
            messages,
            output_config: {
              format: { type: 'json_schema', schema: job.schema },
              ...effortOf(settings, job.writable ? 'high' : 'medium'),
            },
          },
          { signal, timeout: STEP_TIMEOUT_MS },
        );
        credits += creditsOf(settings.model, message.usage);
        // O teto é da pessoa: passou dele, o trabalho para.
        if (credits > input.maxCredits) throw new PrevalidationError('over-limit', undefined, credits);
        if (message.stop_reason === 'refusal') throw new PrevalidationError('unreadable-answer', 'declined', credits);

        const calls = message.content.filter((block) => block.type === 'tool_use');
        if (message.stop_reason !== 'tool_use' || calls.length === 0) {
          const read = job.read(textOf(message));
          if (!read) throw new PrevalidationError('unreadable-answer', undefined, credits);
          note(`bedrock ${job.what}`, { model: settings.model, credits: Math.round(credits * 100) / 100, turns: turn + 1, changed: tools.changed().length });
          return { answer: read, credits, model: settings.model };
        }

        messages.push({ role: 'assistant', content: message.content });
        const results = [];
        for (const call of calls) {
          const outside = externalByName.get(call.name ?? '');
          if (outside) {
            progress(externalProgress(outside));
            const asked = await outside.run(call.input, signal);
            results.push({ type: 'tool_result', tool_use_id: call.id, content: clipResult(asked.text), ...(asked.isError ? { is_error: true } : {}) });
            continue;
          }
          const ran = await tools.run(call.name ?? '', call.input);
          const label = ran.path ? readingLabel(ran.path, roots, names) : 'Lendo o código…';
          progress(ran.wrote ? label.replace(/^Lendo/, 'Mudando') : label);
          if (ran.isError) note('bedrock tool refused', { tool: call.name ?? '' });
          results.push({ type: 'tool_result', tool_use_id: call.id, content: ran.text, ...(ran.isError ? { is_error: true } : {}) });
        }
        // Todas as respostas das ferramentas vão juntas, numa mensagem só.
        messages.push({ role: 'user', content: results });
      }
      throw new PrevalidationError('over-limit', 'too many steps', credits);
    } catch (error) {
      if (signal.aborted || isAbort(error)) throw stopped();
      if (error instanceof PrevalidationError) throw error.credits === credits ? error : new PrevalidationError(error.kind, error.detail, credits);
      const problem = bedrockProblem(error);
      note(`bedrock failed: ${job.what}`, { kind: problem.kind, message: problem.detail ?? '' });
      if (credits > 0) throw new PrevalidationError(problem.kind === 'offline' ? 'offline' : 'unexpected', problem.detail, credits);
      throw problem;
    }
  }

  return {
    async signIn({ step, signal }): Promise<AiSignIn> {
      step({ kind: 'starting' });
      if (signal.aborted) throw stopped();
      let settings = current();
      let login: { profile: string; account: string } | null = null;
      if (settings.browserLogin) {
        if (!options.browserLogin) throw new ConnectError('unexpected', 'no browser login here');
        // O login do console abre no navegador; o que ele devolve fica num perfil, que o resto do app passa a usar.
        login = await options.browserLogin.signIn({ region: settings.region, profile: settings.profile, step, signal });
        if (signal.aborted) throw stopped();
        step({ kind: 'starting' });
        settings = current(undefined, { profile: login.profile });
      }
      const answered = await test(login ? { profile: login.profile } : undefined);
      if (signal.aborted) throw stopped();
      return {
        account: login ? `${login.account} (${login.profile})` : settings.profile ? `${settings.profile} (${settings.region})` : settings.region,
        method: methodOf(settings),
        detail: `${modelName(answered.model)} · ${settings.region}`,
        ...(login ? { awsProfile: login.profile } : {}),
      };
    },

    test: () => test(),

    async listModels() {
      const settings = current();
      try {
        const ids = await (options.listModelIds ?? ((given) => listMantleModels(given, options.fetch)))(settings);
        const listed = bedrockCatalog(ids);
        note('bedrock models listed', { models: listed.length });
        return listed;
      } catch (error) {
        throw bedrockProblem(error);
      }
    },

    async organize(input, signal) {
      const asked = await strict(
        { prompt: organizePrompt(input), schema: ORGANIZE_SCHEMA, model: input.model, what: 'organized a request', timeout: ORGANIZE_TIMEOUT_MS, maxTokens: 8000 },
        signal,
      );
      return { answer: asked.answer, credits: asked.credits, model: asked.model };
    },

    async interpretAnswer(input, signal) {
      const asked = await strict(
        { prompt: conversationPrompt(input), schema: CONVERSATION_SCHEMA, model: input.model, what: 'read an answer of the Conversa', timeout: ORGANIZE_TIMEOUT_MS, maxTokens: 8000 },
        signal,
      );
      return { answer: asked.answer, credits: asked.credits, model: asked.model };
    },

    async explainFailure(input, signal) {
      const asked = await strict(
        { prompt: failurePrompt(input), schema: FAILURE_SCHEMA, model: input.model, what: 'explain a failed run', timeout: ORGANIZE_TIMEOUT_MS, maxTokens: 2000 },
        signal,
      );
      return { answer: asked.answer, credits: asked.credits, model: asked.model };
    },

    async explainChange(input, signal) {
      const asked = await strict(
        { prompt: explainPrompt(input), schema: EXPLAIN_SCHEMA, model: input.model, what: 'explain a change', timeout: ORGANIZE_TIMEOUT_MS, maxTokens: 2500 },
        signal,
      );
      return { answer: asked.answer, credits: asked.credits, model: asked.model };
    },

    async writeBriefing(input, signal) {
      const asked = await strict(
        { prompt: briefingPrompt(input), schema: BRIEFING_SCHEMA, model: input.model, what: 'write the briefing', timeout: ORGANIZE_TIMEOUT_MS, maxTokens: 1500 },
        signal,
      );
      return { answer: asked.answer, credits: asked.credits, model: asked.model };
    },

    async explainCardChange(input, signal) {
      const asked = await strict(
        { prompt: cardChangePrompt(input), schema: CARD_CHANGE_SCHEMA, model: input.model, what: 'explain a card change', timeout: ORGANIZE_TIMEOUT_MS, maxTokens: 1000 },
        signal,
      );
      return { answer: asked.answer, credits: asked.credits, model: asked.model };
    },

    async describePullRequest(input, signal) {
      const asked = await strict(
        { prompt: pullRequestTextPrompt(input), schema: PULL_REQUEST_TEXT_SCHEMA, model: input.model, what: 'describe a pull request', timeout: ORGANIZE_TIMEOUT_MS, maxTokens: 3000 },
        signal,
      );
      return { answer: asked.answer, credits: asked.credits, model: asked.model };
    },

    async assist(input, signal) {
      const asked = await strict(
        { prompt: assistPrompt(input), schema: assistSchema(input), model: input.model, what: `assist (${input.kind})`, timeout: ORGANIZE_TIMEOUT_MS, maxTokens: 3000 },
        signal,
      );
      return { answer: asked.answer, credits: asked.credits, model: asked.model };
    },

    async writeReleaseNotes(input, signal) {
      const asked = await strict(
        { prompt: releaseNotesPrompt(input), schema: RELEASE_NOTES_SCHEMA, model: input.model, what: 'write release notes', timeout: ORGANIZE_TIMEOUT_MS, maxTokens: 4000 },
        signal,
      );
      return { answer: asked.answer, credits: asked.credits, model: asked.model };
    },

    async prevalidate(input: PrevalidationInput, progress, signal) {
      const ran = await codeLoop(
        {
          input,
          prompt: prevalidationPrompt(input),
          schema: PREVALIDATION_SCHEMA,
          system:
            'Você só tem três ferramentas, todas de leitura: view, grep e glob. Use-as para ler o código antes de responder. Quando terminar de ler, responda só com o JSON pedido.',
          read: (text) => readPrevalidationAnswer(text, input),
          what: 'pre-validated a task',
          external: true,
        },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async reproduce(input, progress, signal) {
      const names = input.repositories.map((repository) => repository.name);
      const ran = await codeLoop(
        {
          input,
          prompt: reproducePrompt(input),
          schema: REPRODUCE_SCHEMA,
          system:
            'Você só tem três ferramentas, todas de leitura: view, grep e glob. Siga o cenário pelo código antes de responder. Quando terminar, responda só com o JSON pedido.',
          read: (text) => readReproduceAnswer(text, names),
          what: 'reproduced a task',
          external: true,
        },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async studyRepository(input, progress, signal) {
      const name = input.repository.name;
      const ran = await codeLoop(
        {
          input: { repositories: [input.repository], model: input.model, maxCredits: input.maxCredits },
          prompt: studyPrompt(input),
          schema: STUDY_SCHEMA,
          system:
            'Você só tem três ferramentas, todas de leitura: view, grep e glob. Leia o código antes de responder. Quando terminar, responda só com o JSON pedido.',
          read: (text) => readStudyAnswer(text, name),
          what: 'studied a repository',
        },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async writeAcceptanceTests(input, progress, signal) {
      const names = input.repositories.map((repository) => repository.name);
      const ran = await codeLoop(
        {
          input,
          prompt: acceptancePrompt(input),
          schema: ACCEPTANCE_SCHEMA,
          system:
            'Você só tem três ferramentas, todas de leitura: view, grep e glob. Leia os testes que já existem para escrever no mesmo estilo antes de responder. Quando terminar, responda só com o JSON pedido.',
          read: (text) => readAcceptanceAnswer(text, names),
          what: 'wrote acceptance tests',
        },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async writeTestPlan(input, progress, signal) {
      const ran = await codeLoop(
        {
          input,
          prompt: testPlanPrompt(input),
          schema: TEST_PLAN_SCHEMA,
          system:
            'Você só tem três ferramentas, todas de leitura: view, grep e glob. Leia o código para achar os nomes das telas, botões e mensagens antes de responder. Quando terminar, responda só com o JSON pedido.',
          read: (text) => readTestPlanAnswer(text),
          what: 'wrote a test plan',
        },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async fix(input, progress, signal) {
      const ran = await codeLoop(
        {
          input,
          prompt: fixPrompt(input),
          schema: fixSchemaFor(input),
          system:
            'Ferramentas: view, grep e glob para ler; edit_file e create_file para mudar arquivos, só dentro das pastas da correção. Leia antes de mudar. Quando terminar, responda só com o JSON pedido.',
          read: (text) => readFixAnswer(text),
          what: 'fixed a task',
          writable: true,
          external: true,
        },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async analyzeData(input, progress, signal) {
      const ran = await codeLoop(
        {
          input,
          prompt: dataAnalysisPrompt(input),
          schema: DATA_ANALYSIS_SCHEMA,
          system:
            'Ferramentas: view, grep e glob para ler o código; banco_listar, banco_tabelas, banco_colunas e banco_consultar para ler os bancos, só leitura. Quando terminar, responda só com o JSON pedido.',
          read: (text) => readDataAnalysisAnswer(text),
          what: 'analyzed data',
          external: true,
          databases: input.databases.map((each) => each.id),
          codeOptional: true,
        },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async checkCloudFormation(input, progress, signal) {
      const ran = await codeLoop(
        {
          input,
          prompt: cloudCheckPrompt(input),
          schema: CLOUD_CHECK_SCHEMA,
          system:
            'Ferramentas: view, grep e glob para ler o código; aws_conexao, cfn_conferir_modelo, cfn_pilha e cfn_rascunho_subida para conferir na AWS sem criar nada. Quando terminar, responda só com o JSON pedido.',
          read: (text) => readCloudCheckAnswer(text),
          what: 'checked cloudformation',
          external: true,
          aws: true,
        },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async reviewChanges(input, progress, signal) {
      const names = input.repositories.map((repository) => repository.name);
      const ran = await codeLoop(
        {
          input,
          prompt: reviewPrompt(input),
          schema: REVIEW_SCHEMA,
          system:
            'Você só tem três ferramentas, todas de leitura: view, grep e glob. Leia o diff e o código em volta antes de concluir. Quando terminar, responda só com o JSON pedido.',
          read: (text) => readReviewAnswer(text, names),
          what: 'reviewed a pull request',
        },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async signOut() {
      // Nada fica aberto: cada pedido entra de novo com o que está guardado.
    },
  };
}

/** "Lendo portal-api/src/Pedidos…": o repositório e o começo do caminho, nunca o caminho completo do computador. */
function readingLabel(path: string, roots: readonly string[], names: readonly string[]): string {
  const normal = path.replace(/\\/g, '/');
  for (const [index, root] of roots.entries()) {
    const base = root.replace(/\\/g, '/').replace(/\/+$/, '');
    if (normal === base || normal.startsWith(`${base}/`)) {
      const inside = normal.slice(base.length + 1).split('/').slice(0, 3).join('/');
      return `Lendo ${names[index] ?? 'o código'}${inside ? `/${inside}` : ''}…`;
    }
  }
  return 'Lendo o código…';
}
