import type { ConnectionMethod } from '@shared/domain/model';
import { ConnectError, isAbort } from '@shared/application/ports';
import type { AwsAccountService, AwsSignIn, StepReporter } from '@shared/application/ports';
import { credentialsOf, signed } from './cloudwatch';
import type { AwsCredentials, CloudWatchSettings } from './cloudwatch';

/**
 * A entrada na AWS do app (a conexão "AWS", que guarda o id `bedrock` por
 * compatibilidade). Não é uma IA: desde 13/12/2026 toda a IA passa pelo
 * GitHub Copilot do usuário, e a AWS serve a voz do Amazon Polly, a saúde de
 * produção (CloudWatch), os custos (Cost Explorer) e o especialista em
 * CloudFormation.
 *
 * Entrar e "Testar" só perguntam à AWS quem é a conta (sts:GetCallerIdentity):
 * não custa nada e não pede permissão nenhuma no IAM. A entrada, nesta ordem:
 * as chaves de acesso do IAM guardadas (cifradas) pelo app; o perfil do AWS
 * CLI escolhido (inclusive o do login no navegador); e, sem nada disso, o que
 * a AWS já usa neste computador.
 */

export interface AwsAccountSettings extends CloudWatchSettings {
  /** AWS_ENTRADA=navegador: o login do console pelo navegador, num perfil; chaves guardadas ficam de fora. */
  browserLogin?: boolean;
}

/** O login da AWS no navegador (console-login.ts); os testes passam um de mentira. */
export interface AwsBrowserLogin {
  signIn(input: { region: string; profile?: string; step: StepReporter; signal: AbortSignal }): Promise<{ profile: string; session: string; account: string }>;
}

export interface AwsAccountOptions {
  settings(): AwsAccountSettings;
  /** O fetch da sessão de rede do app (o proxy e os certificados do Windows). */
  fetch: typeof fetch;
  /** Entrar na AWS pelo navegador, sem o AWS CLI. */
  browserLogin?: AwsBrowserLogin;
  /** Quem dá as credenciais; os testes passam umas de mentira. */
  credentials?: (settings: CloudWatchSettings) => Promise<AwsCredentials>;
  /** Nos testes, uma AWS de mentira neste computador. */
  endpoint?: (region: string) => string;
  /** Fica sabendo o que aconteceu, para o diagnóstico. Nunca uma chave. */
  note?: (what: string, detail?: Record<string, unknown>) => void;
}

const TIMEOUT_MS = 20_000;

const stopped = (): Error => Object.assign(new Error('stopped'), { name: 'AbortError' });

/** Como o app entrou na AWS, nas palavras dele. */
export function awsMethodOf(settings: AwsAccountSettings): ConnectionMethod {
  if (settings.browserLogin) return 'aws-console';
  if (settings.accessKeyId && settings.secretAccessKey) return 'aws-keys';
  return 'aws-profile';
}

/** O que deu errado, do jeito que é dito à pessoa: a entrada na AWS ou a rede. */
export function awsAccountProblem(error: unknown): ConnectError {
  if (error instanceof ConnectError) return error;
  const message = String((error as Error)?.message ?? error).slice(0, 300);
  const name = String((error as { name?: string } | null)?.name ?? '');
  if (/CredentialsProviderError|Could not load credentials|credential|SSO|token (has )?expired|profile|InvalidClientTokenId|SignatureDoesNotMatch|ExpiredToken|security token/i.test(`${name} ${message}`)) {
    return new ConnectError('aws-credentials', message);
  }
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network|proxy|certificate|socket|fetch failed|TimeoutError/i.test(`${name} ${message}`)) return new ConnectError('offline', message);
  return new ConnectError('unexpected', message);
}

/** O número da conta numa resposta do GetCallerIdentity. */
export const accountOf = (xml: string): string => /<Account>([^<]+)<\/Account>/.exec(xml)?.[1]?.trim() ?? '';

export function createAwsAccount(options: AwsAccountOptions): AwsAccountService {
  const note = options.note ?? (() => undefined);
  const credentials = options.credentials ?? credentialsOf;

  /** Quem é a conta, com estas configurações. */
  async function whoAmI(settings: AwsAccountSettings, signal?: AbortSignal): Promise<string> {
    const region = settings.region || 'us-east-1';
    const body = new URLSearchParams({ Action: 'GetCallerIdentity', Version: '2011-06-15' }).toString();
    const started = Date.now();
    try {
      const { url, init } = await signed('sts', region, await credentials(settings), { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' }, body, options.endpoint?.(region));
      const timeout = AbortSignal.timeout(TIMEOUT_MS);
      const response = await options.fetch(url, { ...init, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      const text = await response.text();
      note('aws who am i', { region, status: response.status, ms: Date.now() - started });
      if (response.status === 403 || response.status === 401) throw new ConnectError('aws-credentials', (/<Message>([^<]+)<\/Message>/.exec(text)?.[1] ?? `HTTP ${response.status}`).slice(0, 300));
      if (!response.ok) throw new ConnectError('unexpected', `HTTP ${response.status}`);
      const account = accountOf(text);
      if (!account) throw new ConnectError('unexpected', 'no account in the answer');
      return account;
    } catch (error) {
      if (signal?.aborted || isAbort(error)) throw stopped();
      const problem = awsAccountProblem(error);
      note('aws who am i failed', { kind: problem.kind, message: problem.detail ?? '' });
      throw problem;
    }
  }

  const signedIn = (settings: AwsAccountSettings, account: string, profile?: string): AwsSignIn => {
    const region = settings.region || 'us-east-1';
    const shownProfile = profile ?? settings.profile;
    return {
      account: shownProfile ? `${account} (${shownProfile})` : account,
      method: awsMethodOf(settings),
      detail: region,
      ...(profile ? { awsProfile: profile } : {}),
    };
  };

  return {
    async signIn({ step, signal }) {
      step({ kind: 'starting' });
      if (signal.aborted) throw stopped();
      let settings = options.settings();
      let profile: string | undefined;
      if (settings.browserLogin) {
        if (!options.browserLogin) throw new ConnectError('unexpected', 'no browser login here');
        // O login do console abre no navegador; o que ele devolve fica num perfil, que o resto do app passa a usar.
        const login = await options.browserLogin.signIn({ region: settings.region || 'us-east-1', ...(settings.profile ? { profile: settings.profile } : {}), step, signal });
        if (signal.aborted) throw stopped();
        step({ kind: 'starting' });
        profile = login.profile;
        settings = { ...settings, profile: login.profile, accessKeyId: undefined, secretAccessKey: undefined, sessionToken: undefined };
      }
      const account = await whoAmI(settings, signal);
      return signedIn(settings, account, profile);
    },

    async test() {
      const settings = options.settings();
      return signedIn(settings, await whoAmI(settings));
    },

    async signOut() {
      // Nada fica aberto: cada pedido entra de novo com o que está guardado.
    },
  };
}
