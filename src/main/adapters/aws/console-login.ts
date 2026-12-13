import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { ConnectError } from '@shared/application/ports';
import type { ConnectionStep } from '@shared/domain/model';
import { listenForAnswer } from '../loopback';

/**
 * Entrar na AWS pelo navegador, com a conta do console, sem o AWS CLI: o
 * mesmo login do `aws login` (AWS CLI 2.32 ou mais novo). O app abre a página
 * de login da AWS, a pessoa escolhe a sessão do console (o perfil de dev, por
 * exemplo), e a AWS devolve ao app credenciais temporárias e um token que as
 * renova sozinho.
 *
 * O resultado fica onde o próprio `aws login` deixa: o token em
 * ~/.aws/login/cache e o perfil em ~/.aws/config, com login_session. Assim o
 * SDK da AWS (o Polly, o CloudWatch, o CloudFormation) renova as credenciais sozinho
 * ao reabrir o app, e o AWS CLI deste computador também passa a usar o perfil.
 */

/** O cliente do AWS CLI no AWS Sign-In, para o login neste mesmo computador. */
export const SAME_DEVICE_CLIENT = 'arn:aws:signin:::devtools/same-device';
const CALLBACK_PATH = '/oauth/callback';
/** O perfil que o app cria quando não há outro escolhido. */
export const DEFAULT_LOGIN_PROFILE = 'maestro';
const LOGIN_TIMEOUT_MS = 5 * 60_000;

export interface TokenOutput {
  accessToken: {
    accessKeyId: string;
    secretAccessKey: string;
    sessionToken: string;
  };
  tokenType?: string;
  expiresIn?: number;
  refreshToken: string;
  idToken: string;
}

/** Troca o código do navegador pelas credenciais; o de verdade usa o cliente do AWS Sign-In do SDK. */
export type TokenExchange = (input: {
  region: string;
  body: {
    clientId: string;
    grantType: 'authorization_code';
    code: string;
    codeVerifier: string;
    redirectUri: string;
  };
  dpop: (method: string, url: string) => string;
}) => Promise<TokenOutput>;

export interface ConsoleLoginOptions {
  openUrl(url: string): void;
  /** Onde fica a pasta .aws; os testes passam uma pasta de mentira. */
  home?: () => string;
  exchange?: TokenExchange;
  timeoutMs?: number;
  now?: () => number;
}

export interface ConsoleLoginResult {
  /** O perfil do ~/.aws/config que passou a ter o login. */
  profile: string;
  /** A identidade da sessão: arn:aws:iam::123456789012:user/joao, ou o papel. */
  session: string;
  account: string;
}

/* ---------------------------------------------------------- ~/.aws/config */

/** Onde a AWS guarda as coisas, respeitando as mesmas variáveis que o AWS CLI respeita. */
export function awsPaths(home: string, env: NodeJS.ProcessEnv = process.env): { config: string; loginCache: string } {
  return {
    config: env['AWS_CONFIG_FILE'] || join(home, '.aws', 'config'),
    loginCache: env['AWS_LOGIN_CACHE_DIRECTORY'] || join(home, '.aws', 'login', 'cache'),
  };
}

const sectionName = (profile: string): string => (profile === 'default' ? 'default' : `profile ${profile}`);

/** Os perfis de um ~/.aws/config, com as chaves de cada um. */
export function readProfiles(text: string): Map<string, Record<string, string>> {
  const profiles = new Map<string, Record<string, string>>();
  let current: Record<string, string> | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const header = /^\[\s*(.+?)\s*\]$/.exec(line);
    if (header) {
      const name = header[1] ?? '';
      const profile = name === 'default' ? 'default' : /^profile\s+(.+)$/.exec(name)?.[1]?.trim();
      current = profile ? {} : null;
      if (profile && current) profiles.set(profile, current);
      continue;
    }
    const pair = /^([^=]+?)\s*=\s*(.*)$/.exec(line);
    if (pair && current) current[(pair[1] ?? '').trim()] = (pair[2] ?? '').trim();
  }
  return profiles;
}

/** Se o perfil já entra de outro jeito (login único, chaves, papel): o login do console não pode tomar o lugar. */
export function otherWayIn(profile: Record<string, string> | undefined): boolean {
  if (!profile) return false;
  return ['sso_session', 'sso_role_name', 'sso_account_id', 'aws_access_key_id', 'role_arn', 'credential_process', 'web_identity_token_file'].some(
    (key) => key in profile,
  );
}

/** O perfil que recebe o login: o escolhido, se ele não entra de outro jeito; senão o "maestro". */
export function profileForLogin(config: string, wanted: string | undefined): string {
  const profiles = readProfiles(config);
  const asked = wanted?.trim();
  if (asked && !otherWayIn(profiles.get(asked))) return asked;
  if (!otherWayIn(profiles.get(DEFAULT_LOGIN_PROFILE))) return DEFAULT_LOGIN_PROFILE;
  throw new ConnectError('aws-credentials', `profile ${DEFAULT_LOGIN_PROFILE} already signs in another way`);
}

/**
 * Põe as chaves num perfil do ~/.aws/config, mudando só as linhas dele: o
 * resto do arquivo (comentários, outros perfis) fica como estava. `onlyIfMissing`
 * não troca um valor que já existe (a região que a pessoa escolheu).
 */
export function setProfileKeys(text: string, profile: string, keys: Record<string, string>, onlyIfMissing: readonly string[] = []): string {
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.length > 0 ? text.split(/\r?\n/) : [];
  const wanted = sectionName(profile);
  let start = -1;
  let end = lines.length;
  for (let index = 0; index < lines.length; index++) {
    const header = /^\s*\[\s*(.+?)\s*\]\s*$/.exec(lines[index] ?? '');
    if (!header) continue;
    if (start >= 0) {
      end = index;
      break;
    }
    if ((header[1] ?? '').replace(/\s+/g, ' ') === wanted) start = index;
  }
  if (start < 0) {
    while (lines.length > 0 && lines[lines.length - 1]?.trim() === '') lines.pop();
    if (lines.length > 0) lines.push('');
    lines.push(`[${wanted}]`, ...Object.entries(keys).map(([key, value]) => `${key} = ${value}`), '');
    return lines.join(newline);
  }
  const section = lines.slice(start + 1, end);
  for (const [key, value] of Object.entries(keys)) {
    const at = section.findIndex((line) => new RegExp(`^\\s*${key}\\s*=`).test(line));
    if (at >= 0) {
      if (!onlyIfMissing.includes(key)) section[at] = `${key} = ${value}`;
      continue;
    }
    // Antes das linhas em branco do fim da seção, para ela continuar junta.
    let insertAt = section.length;
    while (insertAt > 0 && section[insertAt - 1]?.trim() === '') insertAt--;
    section.splice(insertAt, 0, `${key} = ${value}`);
  }
  return [...lines.slice(0, start + 1), ...section, ...lines.slice(end)].join(newline);
}

/* ------------------------------------------------------------------ token */

/** O que vem dentro do id_token (um JWT): só é lido, a AWS já o conferiu na troca. */
export function idTokenClaims(idToken: string): Record<string, unknown> {
  const payload = idToken.split('.')[1];
  if (!payload) throw new ConnectError('aws-credentials', 'id token without payload');
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
}

/** O nome do arquivo do token: o sha256 da sessão, como o AWS CLI e o SDK procuram. */
export const loginCacheFile = (directory: string, session: string): string =>
  join(directory, `${createHash('sha256').update(session, 'utf8').digest('hex')}.json`);

/** A prova DPoP (RFC 9449) que vai em cada pedido de token, assinada pela chave desta sessão. */
export function dpopProof(key: KeyObject, method: string, url: string, now: number): string {
  const jwk = key.export({ format: 'jwk' });
  const header = {
    typ: 'dpop+jwt',
    alg: 'ES256',
    jwk: { kty: 'EC', x: jwk.x, y: jwk.y, crv: 'P-256' },
  };
  const payload = {
    htm: method,
    htu: url,
    iat: Math.floor(now / 1000),
    jti: randomUUID(),
  };
  const encode = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');
  const input = `${encode(header)}.${encode(payload)}`;
  const signature = sign('sha256', Buffer.from(input), {
    key,
    dsaEncoding: 'ieee-p1363',
  });
  return `${input}.${signature.toString('base64url')}`;
}

/** A troca de verdade: o cliente do AWS Sign-In do SDK, com a prova DPoP em cada pedido. */
const sdkExchange: TokenExchange = async ({ region, body, dpop }) => {
  const { SigninClient, CreateOAuth2TokenCommand } = await import('@aws-sdk/nested-clients/signin');
  const client = new SigninClient({
    region,
    credentials: { accessKeyId: '', secretAccessKey: '' },
  });
  client.middlewareStack.add(
    (next) => async (args) => {
      const request = args.request as {
        protocol?: string;
        hostname?: string;
        port?: number;
        path?: string;
        method?: string;
        headers?: Record<string, string>;
      };
      if (request?.hostname) {
        const url = `${request.protocol}//${request.hostname}${request.port ? `:${request.port}` : ''}${request.path}`;
        request.headers = {
          ...request.headers,
          DPoP: dpop(request.method ?? 'POST', url),
        };
      }
      return next(args);
    },
    { step: 'finalizeRequest', name: 'maestroDpop', override: true },
  );
  try {
    const answer = await client.send(new CreateOAuth2TokenCommand({ tokenInput: body }));
    const output = answer.tokenOutput;
    if (!output?.accessToken?.accessKeyId || !output.refreshToken || !output.idToken)
      throw new ConnectError('aws-credentials', 'token answer without credentials');
    return output as TokenOutput;
  } catch (error) {
    if (error instanceof ConnectError) throw error;
    const kind = String((error as { error?: string })?.error ?? '');
    const message = String((error as Error)?.message ?? error).slice(0, 300);
    if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket|certificate/i.test(message)) throw new ConnectError('offline', message);
    // Sem a permissão de entrar por aqui (SignInLocalDevelopmentAccess), o código que venceu, o resto.
    throw new ConnectError(kind === 'INSUFFICIENT_PERMISSIONS' ? 'aws-login-permission' : 'aws-credentials', `${kind} ${message}`.trim());
  } finally {
    client.destroy();
  }
};

/* ------------------------------------------------------------------ login */

export function createAwsConsoleLogin(options: ConsoleLoginOptions): {
  signIn(input: { region: string; profile?: string; step: (step: ConnectionStep) => void; signal: AbortSignal }): Promise<ConsoleLoginResult>;
} {
  const home = options.home ?? homedir;
  const exchange = options.exchange ?? sdkExchange;
  const now = options.now ?? Date.now;

  return {
    async signIn({ region, profile, step, signal }) {
      const paths = awsPaths(home());
      const config = await readFile(paths.config, 'utf8').catch(() => '');
      const chosen = profileForLogin(config, profile);

      // O PKCE do AWS CLI: 64 caracteres seguros; o desafio é o sha256 em base64url, sem "=".
      const verifier = randomBytes(48).toString('base64url').slice(0, 64);
      const challenge = createHash('sha256').update(verifier).digest('base64url');
      const state = randomUUID();
      const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });

      const loop = await listenForAnswer({
        done: 'O Maestro já entrou na AWS com a sua conta. Pode fechar esta aba e voltar para o app.',
        timeout: () => new ConnectError('aws-credentials', 'the browser sign-in did not finish in time'),
        path: CALLBACK_PATH,
      });
      let output: TokenOutput;
      const redirectUri = `http://127.0.0.1:${loop.port}${CALLBACK_PATH}`;
      try {
        const query = new URLSearchParams({
          response_type: 'code',
          client_id: SAME_DEVICE_CLIENT,
          state,
          code_challenge_method: 'SHA-256',
          scope: 'openid',
          redirect_uri: redirectUri,
          code_challenge: challenge,
        });
        const url = `https://${region}.signin.aws.amazon.com/v1/authorize?${query.toString()}`;
        step({ kind: 'waiting-browser', url });
        options.openUrl(url);
        const params = await loop.answer(state, signal, options.timeoutMs ?? LOGIN_TIMEOUT_MS);
        const code = params.get('code');
        if (!code) throw new ConnectError('aws-credentials', params.get('error_description') ?? params.get('error') ?? 'no code');
        output = await exchange({
          region,
          body: {
            clientId: SAME_DEVICE_CLIENT,
            grantType: 'authorization_code',
            code,
            codeVerifier: verifier,
            redirectUri,
          },
          dpop: (method, at) => dpopProof(privateKey, method, at, now()),
        });
      } finally {
        loop.close();
      }

      const session = String(idTokenClaims(output.idToken)['sub'] ?? '');
      const account = /^arn:[^:]+:[^:]*:[^:]*:(\d{12}):/.exec(session)?.[1];
      if (!session || !account) throw new ConnectError('aws-credentials', 'id token without the session');
      const expiresAt = new Date(now() + (output.expiresIn ?? 900) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
      const token = {
        accessToken: { ...output.accessToken, accountId: account, expiresAt },
        tokenType: output.tokenType ?? 'aws_sigv4',
        clientId: SAME_DEVICE_CLIENT,
        refreshToken: output.refreshToken,
        idToken: output.idToken,
        dpopKey: privateKey.export({ format: 'pem', type: 'sec1' }).toString(),
        signInRegion: region,
      };
      const file = loginCacheFile(paths.loginCache, session);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify(token, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });

      // O perfil aponta para a sessão; a região só entra se o perfil ainda não tinha uma.
      const latest = await readFile(paths.config, 'utf8').catch(() => '');
      await mkdir(dirname(paths.config), { recursive: true });
      await writeFile(paths.config, setProfileKeys(latest, chosen, { login_session: session, region }, ['region']), 'utf8');
      return { profile: chosen, session, account };
    },
  };
}
