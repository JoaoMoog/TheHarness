import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import type { ConnectionProblemKind } from '@shared/domain';
import { ConnectError } from '@shared/engine/services';

/**
 * Signing in to Azure DevOps through the Azure CLI (`az`), the way the person
 * already does on the command line: the Microsoft sign-in with the client's
 * own rules (MFA, Conditional Access), and the CLI's own token cache. The app
 * only asks the CLI for a token for Azure DevOps, which lasts about an hour.
 *
 * What the CLI prints is never written anywhere: it holds the token.
 */

/** Azure DevOps, as Microsoft Entra knows it. */
export const AZURE_DEVOPS_RESOURCE = '499b84ac-1321-427f-aa17-267ca6975798';

/** How the CLI is started on this computer. */
export type AzCommand =
  /** The CLI's own Python, which is what `az.cmd` runs: no command window, and a process that stops when told. */
  | { kind: 'python'; python: string }
  /** A `.cmd` that is not the usual install: through `cmd.exe`. */
  | { kind: 'cmd'; path: string }
  /** Linux and macOS, and stand-ins in tests. */
  | { kind: 'direct'; path: string };

/** Where the Azure CLI is, or null when this computer does not have it. */
export function findAz(env: NodeJS.ProcessEnv = process.env, exists: (path: string) => boolean = existsSync): AzCommand | null {
  const override = env['HARNESS_AZ'];
  if (override) return commandFor(override, exists);

  const windows = process.platform === 'win32';
  const names = windows ? ['az.cmd'] : ['az'];
  const folders = (env['PATH'] ?? env['Path'] ?? '').split(delimiter).filter(Boolean);
  if (windows) {
    // An app started from the Start menu may have an older PATH than a new terminal: look where the installers put it too.
    for (const base of [env['ProgramFiles'], env['ProgramFiles(x86)'], env['LOCALAPPDATA'] && join(env['LOCALAPPDATA'], 'Programs')]) {
      if (base) folders.push(join(base, 'Microsoft SDKs', 'Azure', 'CLI2', 'wbin'));
    }
  } else {
    folders.push('/usr/bin', '/usr/local/bin', '/opt/homebrew/bin');
  }
  for (const folder of folders) {
    for (const name of names) {
      const path = join(folder, name);
      if (exists(path)) return commandFor(path, exists);
    }
  }
  return null;
}

function commandFor(path: string, exists: (path: string) => boolean): AzCommand {
  if (!/\.(cmd|bat)$/i.test(path)) return { kind: 'direct', path };
  // The installer puts az.cmd in "wbin" and its Python one folder up.
  const python = join(dirname(path), '..', 'python.exe');
  return exists(python) ? { kind: 'python', python } : { kind: 'cmd', path };
}

export interface Ran {
  code: number | null;
  stdout: string;
  stderr: string;
}

export type Runner = (command: AzCommand, args: readonly string[], options: { signal?: AbortSignal; timeoutMs: number }) => Promise<Ran>;

/** Only plain words go to the CLI: they end up on a `cmd.exe` line when it is started that way. */
const SAFE = /^[A-Za-z0-9._:/=-]+$/;
/** Enough for any answer the CLI gives; more would be a fault. */
const MAX_OUTPUT = 1024 * 1024;

/** The environment the CLI runs with: the person's own, quieter, and in UTF-8. Never a secret of the app's. */
function azEnv(command: AzCommand): NodeJS.ProcessEnv {
  return {
    ...process.env,
    PYTHONIOENCODING: 'utf-8',
    AZURE_CORE_ONLY_SHOW_ERRORS: 'true',
    AZURE_CORE_NO_COLOR: 'true',
    AZURE_CORE_COLLECT_TELEMETRY: 'false',
    ...(command.kind === 'python' ? { AZ_INSTALLER: 'MSI' } : {}),
  };
}

/** Starts the CLI and waits for it, stopping it (and what it started) when asked or when it takes too long. */
export const runAz: Runner = (command, args, { signal, timeoutMs }) =>
  new Promise<Ran>((resolve, reject) => {
    if (args.some((arg) => !SAFE.test(arg))) {
      reject(new Error('refused an argument for the Azure CLI'));
      return;
    }
    const env = azEnv(command);
    const child =
      command.kind === 'python'
        ? spawn(command.python, ['-IBm', 'azure.cli', ...args], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
        : command.kind === 'cmd'
          ? spawn(process.env['ComSpec'] ?? 'cmd.exe', ['/d', '/s', '/c', `""${command.path}" ${args.join(' ')}"`], {
              env,
              windowsHide: true,
              windowsVerbatimArguments: true,
              stdio: ['ignore', 'pipe', 'pipe'],
            })
          : spawn(command.path, [...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });

    let stdout = '';
    let stderr = '';
    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
      if (stdout.length < MAX_OUTPUT) stdout += chunk;
    });
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
      if (stderr.length < MAX_OUTPUT) stderr += chunk;
    });
    child.stdout?.on('error', () => undefined);
    child.stderr?.on('error', () => undefined);

    let stopped: 'aborted' | 'timeout' | null = null;
    const stop = (why: 'aborted' | 'timeout'): void => {
      if (stopped || child.exitCode !== null) return;
      stopped = why;
      if (process.platform === 'win32' && child.pid) {
        // cmd.exe and the Python it started go together.
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill());
      } else {
        child.kill();
      }
    };
    const timer = setTimeout(() => stop('timeout'), timeoutMs);
    const onAbort = (): void => stop('aborted');
    signal?.addEventListener('abort', onAbort, { once: true });

    child.once('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(error.code === 'ENOENT' ? new ConnectError('az-missing') : new ConnectError('unexpected', error.message));
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (stopped === 'aborted') reject(Object.assign(new Error('The Azure CLI was stopped.'), { name: 'AbortError' }));
      else if (stopped === 'timeout') reject(new ConnectError('az-login-failed', 'the Azure CLI took too long'));
      else resolve({ code, stdout, stderr });
    });
  });

/** What an error from the CLI means: sign in again, or one of the problems the person is told about. */
export function azProblem(stderr: string): 'needs-login' | ConnectionProblemKind {
  const text = stderr;
  // Blocked on purpose by the client's rules: signing in again would not help.
  if (/AADSTS53\d{3}|AADSTS530\d{3}|Conditional Access|AADSTS65001|AADSTS7000112/i.test(text)) return 'blocked-by-company';
  // The account does not belong to that directory, or the directory does not exist.
  if (/AADSTS50020|AADSTS50034|AADSTS90072|AADSTS90002|AADSTS900023|AADSTS50128|AADSTS50059/i.test(text)) return 'no-access';
  if (/az login|AADSTS50076|AADSTS50079|AADSTS50078|AADSTS50158|AADSTS700082|AADSTS70043|AADSTS50173|AADSTS50133|AADSTS50132|AADSTS700084|AADSTS50005|AADSTS50097|interaction_required|refresh token|re-?authenticate|No subscriptions? found|not logged in|TokenExpired|expired/i.test(text)) {
    return 'needs-login';
  }
  if (/Failed to establish a new connection|getaddrinfo|NameResolutionError|Max retries exceeded|timed out|ProxyError|SSLError|CERTIFICATE_VERIFY_FAILED|ConnectionError|connection (?:was )?(?:reset|refused|aborted)/i.test(text)) return 'offline';
  if (/cancel/i.test(text)) return 'az-login-failed';
  return 'az-login-failed';
}

/** The last line the CLI wrote, short, for the diagnostics. Never stdout: that is where tokens are. */
const lastWords = (stderr: string): string =>
  stderr
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-2)
    .join(' ')
    .slice(0, 300);

export interface AzToken {
  token: string;
  /** Milliseconds since 1970. */
  expiresAt: number;
  tenant?: string;
}

export interface AzCli {
  /** A token for Azure DevOps from the CLI's cache. Throws `needs-login` when the person must sign in. */
  token(tenant: string | undefined, signal?: AbortSignal): Promise<AzToken>;
  /** Opens the Microsoft sign-in (a browser or a Windows window) and waits until the person finishes. */
  login(tenant: string | undefined, signal?: AbortSignal): Promise<void>;
}

export class NeedsLoginError extends Error {
  constructor(readonly detail: string) {
    super('The Azure CLI needs the person to sign in.');
    this.name = 'NeedsLoginError';
  }
}

const TOKEN_TIMEOUT_MS = 60_000;
/** The person may take a while to find their phone for the MFA. */
const LOGIN_TIMEOUT_MS = 10 * 60_000;

export function createAzCli({ command, run = runAz }: { command: AzCommand; run?: Runner }): AzCli {
  const tenantArgs = (tenant?: string): string[] => (tenant ? ['--tenant', tenant] : []);

  return {
    async token(tenant, signal) {
      const ran = await run(command, ['account', 'get-access-token', '--resource', AZURE_DEVOPS_RESOURCE, ...tenantArgs(tenant), '--output', 'json'], {
        signal,
        timeoutMs: TOKEN_TIMEOUT_MS,
      });
      if (ran.code !== 0) {
        const problem = azProblem(ran.stderr);
        if (problem === 'needs-login') throw new NeedsLoginError(lastWords(ran.stderr));
        throw new ConnectError(problem, lastWords(ran.stderr));
      }
      let answer: { accessToken?: unknown; expires_on?: unknown; expiresOn?: unknown; tenant?: unknown };
      try {
        answer = JSON.parse(ran.stdout) as typeof answer;
      } catch {
        throw new ConnectError('unexpected', 'the Azure CLI answered something that is not JSON');
      }
      if (typeof answer.accessToken !== 'string' || !answer.accessToken) throw new ConnectError('unexpected', 'the Azure CLI gave no token');
      const epoch = Number(answer.expires_on);
      const expiresAt = Number.isFinite(epoch) && epoch > 0 ? epoch * 1000 : Date.parse(String(answer.expiresOn ?? '')) || Date.now() + 30 * 60_000;
      return { token: answer.accessToken, expiresAt, tenant: typeof answer.tenant === 'string' ? answer.tenant : undefined };
    },

    async login(tenant, signal) {
      const ran = await run(command, ['login', ...tenantArgs(tenant), '--allow-no-subscriptions', '--output', 'none'], {
        signal,
        timeoutMs: LOGIN_TIMEOUT_MS,
      });
      if (ran.code !== 0) {
        const problem = azProblem(ran.stderr);
        throw new ConnectError(problem === 'needs-login' ? 'az-login-failed' : problem, lastWords(ran.stderr));
      }
    },
  };
}
