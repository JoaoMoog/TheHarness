import { createPrivateKey, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fromLoginCredentials } from '@aws-sdk/credential-provider-login';
import type { ConnectionStep } from '@shared/domain/model';
import {
  SAME_DEVICE_CLIENT,
  createAwsConsoleLogin,
  dpopProof,
  loginCacheFile,
  profileForLogin,
  readProfiles,
  setProfileKeys,
} from '../../src/main/adapters/aws/console-login';
import type { TokenExchange } from '../../src/main/adapters/aws/console-login';
import { accountOf, awsAccountProblem, createAwsAccount } from '../../src/main/adapters/aws/aws-account';
import type { CloudWatchSettings } from '../../src/main/adapters/aws/cloudwatch';

const SESSION = 'arn:aws:iam::123456789012:user/joao';
/** Um id_token de mentira, só com o que o app lê. */
const idToken = (claims: Record<string, unknown>): string => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;

const saved = {
  config: process.env['AWS_CONFIG_FILE'],
  cache: process.env['AWS_LOGIN_CACHE_DIRECTORY'],
};
afterEach(() => {
  for (const [name, value] of [
    ['AWS_CONFIG_FILE', saved.config],
    ['AWS_LOGIN_CACHE_DIRECTORY', saved.cache],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe('~/.aws/config', () => {
  it('lê os perfis, o default e os "profile nome"', () => {
    const profiles = readProfiles('[default]\nregion = us-east-1\n\n[profile dev]\nsso_session = empresa\n[sso-session empresa]\nsso_start_url = x\n');
    expect([...profiles.keys()]).toEqual(['default', 'dev']);
    expect(profiles.get('dev')).toEqual({ sso_session: 'empresa' });
  });

  it('cria o perfil no fim, sem mexer no resto', () => {
    const before = '# meus perfis\n[profile dev]\nregion = sa-east-1\n';
    expect(
      setProfileKeys(before, 'maestro', {
        login_session: SESSION,
        region: 'us-east-1',
      }),
    ).toBe(`# meus perfis\n[profile dev]\nregion = sa-east-1\n\n[profile maestro]\nlogin_session = ${SESSION}\nregion = us-east-1\n`);
    expect(setProfileKeys('', 'default', { region: 'us-east-1' })).toBe('[default]\nregion = us-east-1\n');
  });

  it('num perfil que já existe, troca a sessão e não troca a região escolhida', () => {
    const before = '[profile maestro]\r\nlogin_session = antiga\r\nregion = sa-east-1\r\n\r\n[profile outro]\r\nregion = eu-west-1\r\n';
    expect(setProfileKeys(before, 'maestro', { login_session: SESSION, region: 'us-east-1' }, ['region'])).toBe(
      `[profile maestro]\r\nlogin_session = ${SESSION}\r\nregion = sa-east-1\r\n\r\n[profile outro]\r\nregion = eu-west-1\r\n`,
    );
  });

  it('não toma o lugar de um perfil que entra de outro jeito (login único, chaves)', () => {
    const config = '[profile dev]\nsso_session = empresa\n[profile console]\nlogin_session = x\n';
    expect(profileForLogin(config, 'dev')).toBe('maestro');
    expect(profileForLogin(config, 'console')).toBe('console');
    expect(profileForLogin(config, undefined)).toBe('maestro');
    expect(() => profileForLogin('[profile maestro]\naws_access_key_id = AKIA\n', '')).toThrow(/aws-credentials/);
  });

  it('quem já entrou com o perfil "mharness", de antes do nome Maestro, continua nele', () => {
    expect(profileForLogin('[profile mharness]\nlogin_session = x\nregion = sa-east-1\n', 'mharness')).toBe('mharness');
  });
});

describe('prova DPoP', () => {
  it('é um JWT ES256 com a chave pública e assinatura que confere', () => {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const proof = dpopProof(privateKey, 'POST', 'https://us-east-1.signin.aws.amazon.com/v1/token', 1_765_000_000_000);
    const [header, payload, signature] = proof.split('.') as [string, string, string];
    const head = JSON.parse(Buffer.from(header, 'base64url').toString()) as {
      typ: string;
      alg: string;
      jwk: Record<string, string>;
    };
    expect(head).toMatchObject({
      typ: 'dpop+jwt',
      alg: 'ES256',
      jwk: { kty: 'EC', crv: 'P-256' },
    });
    expect(JSON.parse(Buffer.from(payload, 'base64url').toString())).toMatchObject({
      htm: 'POST',
      htu: 'https://us-east-1.signin.aws.amazon.com/v1/token',
      iat: 1_765_000_000,
    });
    const publicKey = createPublicKey({
      key: head.jwk as never,
      format: 'jwk',
    });
    expect(verify('sha256', Buffer.from(`${header}.${payload}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))).toBe(
      true,
    );
  });
});

/** Faz o papel do navegador: segue o endereço de volta com o código, como a AWS faria. */
function browser(answer: (authorize: URL) => string | null) {
  const opened: string[] = [];
  return {
    opened,
    openUrl(url: string) {
      opened.push(url);
      const authorize = new URL(url);
      const back = new URL(authorize.searchParams.get('redirect_uri') ?? '');
      const code = answer(authorize);
      if (code) back.searchParams.set('code', code);
      else back.searchParams.set('error', 'access_denied');
      back.searchParams.set('state', authorize.searchParams.get('state') ?? '');
      setTimeout(() => void fetch(back).catch(() => undefined), 10);
    },
  };
}

async function tempHome(): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), 'maestro-aws-'));
  process.env['AWS_CONFIG_FILE'] = join(home, '.aws', 'config');
  process.env['AWS_LOGIN_CACHE_DIRECTORY'] = join(home, '.aws', 'login', 'cache');
  return home;
}

describe('login da AWS pelo navegador', () => {
  it('abre o login da AWS, troca o código e deixa o perfil pronto para o SDK', async () => {
    const home = await tempHome();
    await mkdir(join(home, '.aws'), { recursive: true });
    await writeFile(join(home, '.aws', 'config'), '[profile dev]\nsso_session = empresa\n');
    const page = browser(() => 'codigo-123');
    const exchanged: Array<Parameters<TokenExchange>[0]> = [];
    const login = createAwsConsoleLogin({
      openUrl: page.openUrl,
      home: () => home,
      now: () => Date.parse('2026-12-10T12:00:00Z'),
      exchange: async (input) => {
        exchanged.push(input);
        return {
          accessToken: {
            accessKeyId: 'ASIAFAKE',
            secretAccessKey: 'segredo',
            sessionToken: 'sessao',
          },
          tokenType: 'aws_sigv4',
          expiresIn: 900,
          refreshToken: 'renovar',
          idToken: idToken({ sub: SESSION, aws_home_region: 'us-east-1' }),
        };
      },
    });
    const steps: ConnectionStep[] = [];
    const signedIn = await login.signIn({
      region: 'sa-east-1',
      profile: 'dev',
      step: (step) => steps.push(step),
      signal: new AbortController().signal,
    });
    expect(signedIn).toEqual({
      profile: 'maestro',
      session: SESSION,
      account: '123456789012',
    });

    // O endereço é o mesmo do aws login: cliente same-device, PKCE com SHA-256, volta em 127.0.0.1/oauth/callback.
    const authorize = new URL(page.opened[0] ?? '');
    expect(authorize.origin + authorize.pathname).toBe('https://sa-east-1.signin.aws.amazon.com/v1/authorize');
    expect(Object.fromEntries(authorize.searchParams)).toMatchObject({
      response_type: 'code',
      client_id: SAME_DEVICE_CLIENT,
      code_challenge_method: 'SHA-256',
      scope: 'openid',
    });
    expect(authorize.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/oauth\/callback$/);
    expect(authorize.searchParams.get('code_challenge')).not.toContain('=');
    expect(steps).toEqual([{ kind: 'waiting-browser', url: page.opened[0] }]);
    expect(exchanged[0]?.body).toMatchObject({
      clientId: SAME_DEVICE_CLIENT,
      grantType: 'authorization_code',
      code: 'codigo-123',
      redirectUri: authorize.searchParams.get('redirect_uri'),
    });
    expect(exchanged[0]?.body.codeVerifier).toHaveLength(64);

    // O perfil novo, sem mexer no de login único.
    expect(await readFile(join(home, '.aws', 'config'), 'utf8')).toBe(
      `[profile dev]\nsso_session = empresa\n\n[profile maestro]\nlogin_session = ${SESSION}\nregion = sa-east-1\n`,
    );
    const file = loginCacheFile(join(home, '.aws', 'login', 'cache'), SESSION);
    const token = JSON.parse(await readFile(file, 'utf8')) as {
      dpopKey: string;
      accessToken: { expiresAt: string; accountId: string };
    };
    expect(token.accessToken).toMatchObject({
      accountId: '123456789012',
      expiresAt: '2026-12-10T12:15:00Z',
    });
    expect(() => createPrivateKey({ key: token.dpopKey, format: 'pem', type: 'sec1' })).not.toThrow();
    if (process.platform !== 'win32') expect((await stat(file)).mode & 0o077).toBe(0);
  });

  it('o SDK da AWS lê o que o login deixou, como lê o do aws login', async () => {
    const home = await tempHome();
    const page = browser(() => 'codigo');
    const login = createAwsConsoleLogin({
      openUrl: page.openUrl,
      home: () => home,
      exchange: async () => ({
        accessToken: {
          accessKeyId: 'ASIAFAKE',
          secretAccessKey: 'segredo',
          sessionToken: 'sessao',
        },
        expiresIn: 3600,
        refreshToken: 'renovar',
        idToken: idToken({ sub: SESSION }),
      }),
    });
    await login.signIn({
      region: 'us-east-1',
      step: () => undefined,
      signal: new AbortController().signal,
    });
    const credentials = await fromLoginCredentials({ profile: 'maestro' })();
    expect(credentials).toMatchObject({
      accessKeyId: 'ASIAFAKE',
      secretAccessKey: 'segredo',
      sessionToken: 'sessao',
      accountId: '123456789012',
    });
  });

  it('um login recusado no navegador vira um problema de entrada', async () => {
    const home = await tempHome();
    const login = createAwsConsoleLogin({
      openUrl: browser(() => null).openUrl,
      home: () => home,
      exchange: async () => {
        throw new Error('não devia trocar');
      },
    });
    await expect(
      login.signIn({
        region: 'us-east-1',
        step: () => undefined,
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ kind: 'aws-credentials' });
  });
});

describe('Entrada na AWS (a conexão "AWS", que não é IA)', () => {
  const answer = (account = '123456789012') =>
    `<GetCallerIdentityResponse><GetCallerIdentityResult><Arn>arn:aws:iam::${account}:user/joao</Arn><Account>${account}</Account></GetCallerIdentityResult></GetCallerIdentityResponse>`;

  it('entra pelo navegador, confere a conta com o perfil do login e diz qual perfil ficou', async () => {
    const used: CloudWatchSettings[] = [];
    const asked: string[] = [];
    const service = createAwsAccount({
      settings: () => ({ region: 'us-east-1', browserLogin: true }),
      browserLogin: {
        async signIn({ step }) {
          step({ kind: 'waiting-browser', url: 'https://us-east-1.signin.aws.amazon.com/v1/authorize' });
          return { profile: 'maestro', session: SESSION, account: '123456789012' };
        },
      },
      credentials: async (settings) => {
        used.push(settings);
        return { accessKeyId: 'AKIAFAKE', secretAccessKey: 'secret' };
      },
      fetch: (async (url: string, init?: RequestInit) => {
        asked.push(`${url} ${String(init?.body)}`);
        return new Response(answer(), { status: 200 });
      }) as typeof fetch,
    });
    const steps: ConnectionStep[] = [];
    const signedIn = await service.signIn({ step: (step) => steps.push(step), signal: new AbortController().signal });
    expect(signedIn).toEqual({ account: '123456789012 (maestro)', method: 'aws-console', detail: 'us-east-1', awsProfile: 'maestro' });
    expect(used[0]?.profile).toBe('maestro');
    expect(asked[0]).toContain('https://sts.us-east-1.amazonaws.com/');
    expect(asked[0]).toContain('Action=GetCallerIdentity');
    expect(steps.map((step) => step.kind)).toEqual(['starting', 'waiting-browser', 'starting']);
  });

  it('o "Testar" só pergunta quem é a conta, com o perfil de sempre', async () => {
    const service = createAwsAccount({
      settings: () => ({ region: 'sa-east-1', profile: 'dev' }),
      credentials: async () => ({ accessKeyId: 'AKIAFAKE', secretAccessKey: 'secret' }),
      fetch: (async () => new Response(answer('999988887777'), { status: 200 })) as unknown as typeof fetch,
    });
    expect(await service.test()).toEqual({ account: '999988887777 (dev)', method: 'aws-profile', detail: 'sa-east-1' });
  });

  it('uma entrada recusada vira "aws-credentials"; a rede fora, "offline"', async () => {
    const refused = createAwsAccount({
      settings: () => ({ region: 'us-east-1', accessKeyId: 'AKIA', secretAccessKey: 'x' }),
      credentials: async () => ({ accessKeyId: 'AKIA', secretAccessKey: 'x' }),
      fetch: (async () => new Response('<ErrorResponse><Error><Code>InvalidClientTokenId</Code><Message>The security token included in the request is invalid.</Message></Error></ErrorResponse>', { status: 403 })) as unknown as typeof fetch,
    });
    await expect(refused.test()).rejects.toMatchObject({ kind: 'aws-credentials' });
    expect(awsAccountProblem(new Error('getaddrinfo ENOTFOUND sts.us-east-1.amazonaws.com')).kind).toBe('offline');
    expect(awsAccountProblem(Object.assign(new Error('Could not load credentials from any providers'), { name: 'CredentialsProviderError' })).kind).toBe('aws-credentials');
    expect(accountOf(answer('111122223333'))).toBe('111122223333');
  });
});
