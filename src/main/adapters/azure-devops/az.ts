import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import type { ConnectionProblemKind } from '@shared/domain/model';
import { ConnectError } from '@shared/application/ports';

/**
 * Entrar no Azure DevOps pelo Azure CLI (`az`), do jeito que a pessoa já faz na
 * linha de comando: o login da Microsoft com as regras do próprio cliente (MFA,
 * Conditional Access) e o cache de tokens do próprio CLI. O app só pede ao CLI
 * um token para o Azure DevOps, que dura cerca de uma hora.
 *
 * O que o CLI imprime nunca é escrito em lugar nenhum: ali está o token.
 */

/** O Azure DevOps, do jeito que o Microsoft Entra o conhece. */
export const AZURE_DEVOPS_RESOURCE = '499b84ac-1321-427f-aa17-267ca6975798';

/** Como o CLI é iniciado neste computador. */
export type AzCommand =
  /** O Python do próprio CLI, que é o que o `az.cmd` roda: sem janela de comando, e um processo que para quando mandam. */
  | { kind: 'python'; python: string }
  /** Um `.cmd` que não é a instalação de sempre: pelo `cmd.exe`. */
  | { kind: 'cmd'; path: string }
  /** Linux e macOS, e os CLIs de mentira nos testes. */
  | { kind: 'direct'; path: string };

/** Onde está o Azure CLI, ou null quando este computador não tem. */
export function findAz(env: NodeJS.ProcessEnv = process.env, exists: (path: string) => boolean = existsSync): AzCommand | null {
  const override = env['HARNESS_AZ'];
  if (override) return commandFor(override, exists);

  const windows = process.platform === 'win32';
  const names = windows ? ['az.cmd'] : ['az'];
  const folders = (env['PATH'] ?? env['Path'] ?? '').split(delimiter).filter(Boolean);
  if (windows) {
    // Um app aberto pelo menu Iniciar pode ter um PATH mais antigo que um terminal novo: procura também onde os instaladores o põem.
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
  // O instalador põe o az.cmd em "wbin" e o Python dele uma pasta acima.
  const python = join(dirname(path), '..', 'python.exe');
  return exists(python) ? { kind: 'python', python } : { kind: 'cmd', path };
}

export interface Ran {
  code: number | null;
  stdout: string;
  stderr: string;
}

export type Runner = (command: AzCommand, args: readonly string[], options: { signal?: AbortSignal; timeoutMs: number }) => Promise<Ran>;

/** Só palavras simples vão para o CLI: elas acabam numa linha do `cmd.exe` quando ele é iniciado desse jeito. */
const SAFE = /^[A-Za-z0-9._:/=-]+$/;
/** Basta para qualquer resposta que o CLI dá; mais que isso seria defeito. */
const MAX_OUTPUT = 1024 * 1024;

/** O ambiente em que o CLI roda: o da própria pessoa, mais quieto e em UTF-8. Nunca um segredo do app. */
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

/** Inicia o CLI e espera por ele, parando-o (e o que ele iniciou) quando pedem ou quando demora demais. */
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
        // O cmd.exe e o Python que ele iniciou vão juntos.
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

/** O que um erro do CLI quer dizer: entrar de novo, ou um dos problemas de que a pessoa é avisada. */
export function azProblem(stderr: string): 'needs-login' | ConnectionProblemKind {
  const text = stderr;
  // Bloqueado de propósito pelas regras do cliente: entrar de novo não ajudaria.
  if (/AADSTS53\d{3}|AADSTS530\d{3}|Conditional Access|AADSTS65001|AADSTS7000112/i.test(text)) return 'blocked-by-company';
  // A conta não pertence àquele diretório, ou o diretório não existe.
  if (/AADSTS50020|AADSTS50034|AADSTS90072|AADSTS90002|AADSTS900023|AADSTS50128|AADSTS50059/i.test(text)) return 'no-access';
  if (/az login|AADSTS50076|AADSTS50079|AADSTS50078|AADSTS50158|AADSTS700082|AADSTS70043|AADSTS50173|AADSTS50133|AADSTS50132|AADSTS700084|AADSTS50005|AADSTS50097|interaction_required|refresh token|re-?authenticate|No subscriptions? found|not logged in|TokenExpired|expired/i.test(text)) {
    return 'needs-login';
  }
  if (/Failed to establish a new connection|getaddrinfo|NameResolutionError|Max retries exceeded|timed out|ProxyError|SSLError|CERTIFICATE_VERIFY_FAILED|ConnectionError|connection (?:was )?(?:reset|refused|aborted)/i.test(text)) return 'offline';
  if (/cancel/i.test(text)) return 'az-login-failed';
  return 'az-login-failed';
}

/** A última linha que o CLI escreveu, curta, para o diagnóstico. Nunca o stdout: é lá que ficam os tokens. */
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
  /** Milissegundos desde 1970. */
  expiresAt: number;
  tenant?: string;
}

export interface AzCli {
  /** Um token para o Azure DevOps, do cache do CLI. Lança `needs-login` quando a pessoa precisa entrar. */
  token(tenant: string | undefined, signal?: AbortSignal): Promise<AzToken>;
  /** Abre o login da Microsoft (um navegador ou uma janela do Windows) e espera até a pessoa terminar. */
  login(tenant: string | undefined, signal?: AbortSignal): Promise<void>;
}

export class NeedsLoginError extends Error {
  constructor(readonly detail: string) {
    super('The Azure CLI needs the person to sign in.');
    this.name = 'NeedsLoginError';
  }
}

const TOKEN_TIMEOUT_MS = 60_000;
/** A pessoa pode demorar a achar o celular para o MFA. */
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
