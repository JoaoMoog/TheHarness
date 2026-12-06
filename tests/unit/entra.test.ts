import { afterEach, describe, expect, it } from 'vitest';
import type { ConnectionStep } from '@shared/domain/model';
import { ConnectError } from '@shared/application/ports';
import { createAzureService } from '../../src/main/adapters/azure-devops/azure';
import { AZURE_DEVOPS_CLIENT_ID, AZURE_DEVOPS_SCOPE, createEntraLogin, entraProblem } from '../../src/main/adapters/azure-devops/entra';
import { createHttp } from '../../src/main/adapters/http';
// @ts-expect-error: um substituto em JavaScript puro, compartilhado com os testes do app de verdade.
import { FAKE_ACCOUNT, FAKE_TENANT, startFakeAzure } from '../fixtures/fake-azure.mjs';

const AUTHORITY = 'https://login.example.test';
const never = new AbortController().signal;

/** Um token assinado de mentira, só com o que o app lê. */
const jwt = (claims: Record<string, unknown>): string => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;

interface Asked {
  url: string;
  form: URLSearchParams;
}

/** O login da Microsoft de mentira: cada pedido é anotado e respondido pela função dada. */
function fakeLogin(answer: (asked: Asked, count: number) => { status?: number; body: Record<string, unknown> }) {
  const asked: Asked[] = [];
  const fetch = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const one = { url: String(url), form: new URLSearchParams(String(init?.body ?? '')) };
    asked.push(one);
    const { status = 200, body } = answer(one, asked.length);
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return { asked, fetch: fetch as typeof globalThis.fetch };
}

/** O cofre de mentira, em memória. */
function vault() {
  let value: string | undefined;
  return {
    get: () => value,
    async set(given: string | null) {
      value = given ?? undefined;
    },
  };
}

/** Faz o papel do navegador: abre o endereço de volta com o código, como a Microsoft faria. */
const browser = (code = 'the-code') => (url: string) => {
  const asked = new URL(url);
  const back = new URL(asked.searchParams.get('redirect_uri')!);
  back.searchParams.set('code', code);
  back.searchParams.set('state', asked.searchParams.get('state')!);
  void fetch(back);
};

const running: Array<{ close(): Promise<void> }> = [];
afterEach(async () => {
  await Promise.all(running.splice(0).map((each) => each.close()));
});

describe('o login da Microsoft da pessoa para o Azure DevOps', () => {
  it('entra pelo navegador, com PKCE, no diretório da organização, e guarda só o login renovável', async () => {
    let clock = 1_000_000;
    const login = fakeLogin(() => ({
      body: { access_token: jwt({ upn: 'ana@empresa.com' }), refresh_token: 'refresh-1', id_token: jwt({ preferred_username: 'ana@empresa.com' }), expires_in: 3600 },
    }));
    const kept = vault();
    const opened: string[] = [];
    const entra = createEntraLogin({
      fetch: login.fetch,
      authority: AUTHORITY,
      clientId: () => undefined,
      openUrl: (url) => (opened.push(url), browser()(url)),
      kept,
      now: () => clock,
    });
    const steps: ConnectionStep[] = [];

    const signedIn = await entra.signIn({ tenant: FAKE_TENANT, step: (step) => steps.push(step), signal: never });
    expect(signedIn).toMatchObject({ account: 'ana@empresa.com', tenant: FAKE_TENANT });

    const authorize = new URL(opened[0]!);
    expect(authorize.origin + authorize.pathname).toBe(`${AUTHORITY}/${FAKE_TENANT}/oauth2/v2.0/authorize`);
    expect(authorize.searchParams.get('client_id')).toBe(AZURE_DEVOPS_CLIENT_ID);
    expect(authorize.searchParams.get('scope')).toContain(AZURE_DEVOPS_SCOPE);
    expect(authorize.searchParams.get('scope')).toContain('offline_access');
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authorize.searchParams.get('redirect_uri')).toMatch(/^http:\/\/localhost:\d+$/);
    expect(steps).toEqual([{ kind: 'waiting-browser', url: opened[0] }]);

    // O código foi trocado uma vez, com o segredo do PKCE.
    expect(login.asked).toHaveLength(1);
    expect(login.asked[0]!.url).toBe(`${AUTHORITY}/${FAKE_TENANT}/oauth2/v2.0/token`);
    expect(login.asked[0]!.form.get('grant_type')).toBe('authorization_code');
    expect(login.asked[0]!.form.get('code_verifier')).toBeTruthy();

    // Guardado: o login renovável, o diretório e a conta. Nunca o token de acesso.
    expect(JSON.parse(kept.get()!)).toEqual({ refresh: 'refresh-1', tenant: FAKE_TENANT, account: 'ana@empresa.com' });
    expect(entra.signedIn()).toBe(true);

    // Enquanto vale, o mesmo token, sem pedir nada.
    await entra.token();
    expect(login.asked).toHaveLength(1);
    // Perto de vencer: renovado sozinho, no mesmo diretório, e o login renovável novo substitui o antigo.
    clock += 3600_000;
    await entra.token();
    expect(login.asked).toHaveLength(2);
    expect(login.asked[1]!.url).toBe(`${AUTHORITY}/${FAKE_TENANT}/oauth2/v2.0/token`);
    expect(login.asked[1]!.form.get('grant_type')).toBe('refresh_token');
    expect(login.asked[1]!.form.get('refresh_token')).toBe('refresh-1');
  });

  it('numa organização de contas pessoais da Microsoft, entra por "organizations", e continua lá ao renovar', async () => {
    let clock = 0;
    const login = fakeLogin((_, count) => ({ body: { access_token: jwt({ tid: 'f8cdef31-a31e-4b4a-93e4-5f571e91255a' }), refresh_token: `refresh-${count}`, expires_in: 3600 } }));
    const kept = vault();
    const opened: string[] = [];
    const entra = createEntraLogin({ fetch: login.fetch, authority: AUTHORITY, clientId: () => '', openUrl: (url) => (opened.push(url), browser()(url)), kept, now: () => clock });

    await entra.signIn({ step: () => undefined, signal: never });
    expect(new URL(opened[0]!).pathname).toBe('/organizations/oauth2/v2.0/authorize');
    clock += 3600_000;
    await entra.token();
    expect(new URL(login.asked[1]!.url).pathname).toBe('/organizations/oauth2/v2.0/token');
    expect(JSON.parse(kept.get()!)).toEqual({ refresh: 'refresh-2' });
  });

  it('esquece um login que a Microsoft não aceita mais, e pede para entrar de novo', async () => {
    const login = fakeLogin(() => ({ status: 400, body: { error: 'invalid_grant', error_codes: [700082] } }));
    const kept = vault();
    await kept.set(JSON.stringify({ refresh: 'old', tenant: FAKE_TENANT }));
    const entra = createEntraLogin({ fetch: login.fetch, authority: AUTHORITY, clientId: () => undefined, openUrl: () => undefined, kept });

    await expect(entra.token()).rejects.toMatchObject({ kind: 'az-login-failed' });
    expect(kept.get()).toBeUndefined();
    expect(entra.signedIn()).toBe(false);
  });

  it('mantém o login quando a Microsoft só está fora do ar', async () => {
    const login = fakeLogin(() => ({ status: 503, body: {} }));
    const kept = vault();
    await kept.set(JSON.stringify({ refresh: 'still-good' }));
    const entra = createEntraLogin({ fetch: login.fetch, authority: AUTHORITY, clientId: () => undefined, openUrl: () => undefined, kept });

    await expect(entra.token()).rejects.toMatchObject({ kind: 'offline' });
    expect(entra.signedIn()).toBe(true);
  });

  it('entende os números da Microsoft', () => {
    expect(entraProblem({ error_codes: [53003] })).toBe('blocked-by-company');
    expect(entraProblem({ error_description: 'AADSTS50020: User account from identity provider does not exist in tenant' })).toBe('no-access');
    expect(entraProblem({ error: 'access_denied' })).toBe('az-login-failed');
  });

  it('o Azure DevOps entra com o login da pessoa, e o git recebe o mesmo token', async () => {
    const fake = (await startFakeAzure({})) as { org: string; calls: Array<{ path: string; auth: string | null }>; close(): Promise<void> };
    running.push(fake);
    const login = fakeLogin(() => ({ body: { access_token: 'fake-az-token-entra', refresh_token: 'r', expires_in: 3600 } }));
    const entra = createEntraLogin({ fetch: login.fetch, authority: AUTHORITY, clientId: () => undefined, openUrl: browser(), kept: vault() });
    const http = createHttp({ fetch: (url, init) => fetch(url, init), sleep: async () => undefined });
    const azure = createAzureService({ http, az: () => null, pat: () => 'a-pat-that-must-not-be-used', entra, login: () => 'microsoft' });

    const signedIn = await azure.signIn({ org: fake.org, step: () => undefined, signal: never });
    expect(signedIn).toEqual({ account: FAKE_ACCOUNT, method: 'microsoft', org: fake.org, tenantId: FAKE_TENANT });
    // O diretório veio da organização, antes de entrar.
    expect(new URL(login.asked[0]!.url).pathname).toBe(`/${FAKE_TENANT}/oauth2/v2.0/token`);
    expect(fake.calls.slice(1).every((call) => call.auth === 'Bearer')).toBe(true);
    expect(await azure.gitAuthorization()).toBe('Bearer fake-az-token-entra');

    // Desconectar apaga o login do app.
    await azure.signOut();
    expect(entra.signedIn()).toBe(false);
    expect(await azure.gitAuthorization()).toBeUndefined();
  });

  it('um token recusado vira ConnectError, nunca um erro solto', async () => {
    const login = fakeLogin(() => ({ status: 400, body: { error: 'invalid_client', error_codes: [700016] } }));
    const entra = createEntraLogin({ fetch: login.fetch, authority: AUTHORITY, clientId: () => undefined, openUrl: browser(), kept: vault() });
    const error = await entra.signIn({ step: () => undefined, signal: never }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ConnectError);
    expect(error).toMatchObject({ kind: 'blocked-by-company' });
  });
});
