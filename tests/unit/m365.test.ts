import { afterEach, describe, expect, it } from 'vitest';
import type { ConnectionStep } from '@shared/domain/model';
import { ConnectError } from '@shared/application/ports';
import type { CalendarService } from '@shared/application/ports';
import { createM365Service, m365Problem, mayReadCalendar, meetingOf } from '../../src/main/adapters/microsoft365/m365';
// @ts-expect-error: um substituto em JavaScript puro.
import { FAKE_CLIENT_ID, FAKE_M365_ACCOUNT, FAKE_USER_CODE, graphEvent, startFakeM365 } from '../fixtures/fake-m365.mjs';

interface FakeM365 {
  authority: string;
  graph: string;
  requests: Array<Record<string, string | null>>;
  setMeetings(events: unknown[]): void;
  expireAccess(): void;
  revoke(): void;
  close(): Promise<void>;
}

const open: FakeM365[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((fake) => fake.close()));
});

async function setUp(fakeOptions: Record<string, unknown> = {}, clientId: string = FAKE_CLIENT_ID) {
  const fake = (await startFakeM365(fakeOptions)) as FakeM365;
  open.push(fake);
  const kept: { value: string | undefined } = { value: undefined };
  const browser: { pages: string[] } = { pages: [] };
  const waits: number[] = [];
  const service: CalendarService = createM365Service({
    fetch: (url, init) => fetch(url, init),
    authority: fake.authority,
    graph: fake.graph,
    clientId: () => clientId,
    tenant: () => undefined,
    // O "navegador": vai à página da Microsoft, que o manda de volta ao endereço do próprio app.
    openUrl: (url) => {
      void fetch(url)
        .then((response) => response.text())
        .then((text) => browser.pages.push(text));
    },
    kept: {
      get: () => kept.value,
      set: async (value) => {
        kept.value = value ?? undefined;
      },
    },
    sleep: async (ms) => {
      waits.push(ms);
    },
  });
  return { fake, service, kept, browser, waits };
}

const steps = (): { seen: ConnectionStep[]; step: (step: ConnectionStep) => void } => {
  const seen: ConnectionStep[] = [];
  return { seen, step: (step) => seen.push(step) };
};

const problemOf = async (work: Promise<unknown>): Promise<string> => {
  try {
    await work;
  } catch (error) {
    return error instanceof ConnectError ? error.kind : `not a ConnectError: ${String(error)}`;
  }
  return 'no problem';
};

const DAY = '2026-11-25';
const events = [
  graphEvent({ id: 'a', subject: 'Daily', start: `${DAY}T12:30:00.000Z`, end: `${DAY}T12:45:00.000Z` }),
  graphEvent({ id: 'b', subject: 'Refinamento', start: `${DAY}T14:00:00.000Z`, end: `${DAY}T15:00:00.000Z`, showAs: 'tentative' }),
  graphEvent({ id: 'c', subject: 'Apresentação', start: `${DAY}T17:00:00.000Z`, end: `${DAY}T17:30:00.000Z`, response: 'declined' }),
];

describe('login do Microsoft 365', () => {
  it('faz login no navegador, com um segredo de uso único, voltando para este computador', async () => {
    const { fake, service, kept, browser } = await setUp();
    const { seen, step } = steps();
    const signedIn = await service.signIn({ step, signal: new AbortController().signal });

    expect(signedIn).toEqual({ account: FAKE_M365_ACCOUNT, method: 'm365' });
    expect(kept.value).toMatch(/^fake-refresh-/);
    const waiting = seen.find((each) => each.kind === 'waiting-browser');
    expect(waiting && 'url' in waiting ? waiting.url : '').toContain(`${fake.authority}/organizations/oauth2/v2.0/authorize?`);
    const asked = fake.requests.find((each) => each.what === 'authorize');
    expect(asked?.redirectUri).toMatch(/^http:\/\/localhost:\d+$/);
    expect(asked?.method).toBe('S256');
    await expect.poll(() => browser.pages.join('')).toContain('Pronto');
  });

  it('faz login com um código digitado no site da Microsoft, perguntando de novo até terminar', async () => {
    const { service, kept, waits } = await setUp({ pending: 2 });
    const { seen, step } = steps();
    const signedIn = await service.signIn({ step, signal: new AbortController().signal, deviceCode: true });

    expect(signedIn.method).toBe('m365-code');
    expect(seen).toContainEqual({ kind: 'device-code', code: FAKE_USER_CODE, url: 'https://microsoft.com/devicelogin' });
    expect(waits).toEqual([1000, 1000, 1000]);
    expect(kept.value).toBeTruthy();
  });

  it('diz em palavras simples o que a TI precisa consertar', async () => {
    const consent = await setUp({ authorizeError: { error: 'consent_required', error_description: 'AADSTS65001: The user or administrator has not consented.' } });
    expect(await problemOf(consent.service.signIn({ step: () => undefined, signal: new AbortController().signal }))).toBe('m365-consent');

    const web = await setUp({ tokenError: { status: 401, body: { error: 'invalid_client', error_description: "AADSTS7000218: The request body must contain 'client_assertion'.", error_codes: [7000218] } } });
    expect(await problemOf(web.service.signIn({ step: () => undefined, signal: new AbortController().signal, deviceCode: true }))).toBe('m365-public-client');

    const unknown = await setUp({}, '00000000-0000-0000-0000-000000000000');
    expect(await problemOf(unknown.service.signIn({ step: () => undefined, signal: new AbortController().signal, deviceCode: true }))).toBe('m365-app-unknown');

    const missing = await setUp({}, '');
    expect(await problemOf(missing.service.signIn({ step: () => undefined, signal: new AbortController().signal }))).toBe('m365-app-id-missing');
  });

  it('não guarda um login que não consegue ler o calendário', async () => {
    const { service, kept } = await setUp({ scopes: 'User.Read' });
    expect(await problemOf(service.signIn({ step: () => undefined, signal: new AbortController().signal, deviceCode: true }))).toBe('m365-no-calendar');
    expect(kept.value).toBeUndefined();
  });

  it('para de esperar o navegador quando a pessoa cancela', async () => {
    const fake = (await startFakeM365()) as FakeM365;
    open.push(fake);
    const service = createM365Service({
      fetch: (url, init) => fetch(url, init),
      authority: fake.authority,
      clientId: () => FAKE_CLIENT_ID,
      tenant: () => undefined,
      openUrl: () => undefined,
      kept: { get: () => undefined, set: async () => undefined },
    });
    const controller = new AbortController();
    let port = 0;
    const signingIn = service.signIn({
      step: (step) => {
        if (step.kind === 'waiting-browser') port = Number(new URL(new URL(step.url).searchParams.get('redirect_uri') ?? '').port);
      },
      signal: controller.signal,
    });
    await expect.poll(() => port).toBeGreaterThan(0);
    controller.abort();
    await expect(signingIn).rejects.toBeTruthy();
    // O endereço de uso único é fechado de novo.
    await expect(fetch(`http://127.0.0.1:${port}/?state=x`)).rejects.toBeTruthy();
  });
});

describe('lendo as reuniões', () => {
  it('lê todas as páginas, espera quando o Graph pede e guarda só o que o app precisa', async () => {
    const { fake, service } = await setUp({ meetings: events, pageSize: 2, waitOnce: true, pending: 0 });
    await service.signIn({ step: () => undefined, signal: new AbortController().signal, deviceCode: true });
    const meetings = await service.meetings({ from: `${DAY}T03:00:00.000Z`, to: '2026-11-28T03:00:00.000Z' });

    expect(meetings.map((each) => each.id)).toEqual(['a', 'b', 'c']);
    expect(meetings[0]).toEqual({
      id: 'a',
      subject: 'Daily',
      start: `${DAY}T12:30:00.000Z`,
      end: `${DAY}T12:45:00.000Z`,
      showAs: 'busy',
      allDay: false,
      cancelled: false,
      declined: false,
    });
    expect(meetings[1]?.showAs).toBe('tentative');
    expect(meetings[2]?.declined).toBe(true);
    const views = fake.requests.filter((each) => each.what === 'calendarView');
    expect(views).toHaveLength(3); // pediu para esperar uma vez, depois duas páginas
    expect(views[0]?.prefer).toBe('outlook.timezone="UTC"');
    expect(views[0]?.start).toBe(`${DAY}T03:00:00.000Z`);
  });

  it('renova a chave sozinho quando ela para de funcionar, e pede um login novo quando isso acaba', async () => {
    const { fake, service, kept } = await setUp({ meetings: events, pending: 0 });
    await service.signIn({ step: () => undefined, signal: new AbortController().signal, deviceCode: true });
    const first = kept.value;

    fake.expireAccess();
    expect(await service.meetings({ from: `${DAY}T03:00:00.000Z`, to: '2026-11-28T03:00:00.000Z' })).toHaveLength(3);
    expect(kept.value).not.toBe(first); // o login renovável é entregue de novo a cada vez

    fake.expireAccess();
    fake.revoke();
    expect(await problemOf(service.meetings({ from: `${DAY}T03:00:00.000Z`, to: '2026-11-28T03:00:00.000Z' }))).toBe('m365-login-again');
    expect(kept.value).toBeUndefined();
  });
});

describe('o que a Microsoft diz, com as palavras do app', () => {
  it('dá nome ao problema pelo número AADSTS ou pela palavra do OAuth', () => {
    expect(m365Problem({ error: 'invalid_request', error_codes: [90094] })).toBe('m365-consent');
    expect(m365Problem({ error: 'unauthorized_client', error_description: 'AADSTS700016: Application with identifier was not found.' })).toBe('m365-app-unknown');
    expect(m365Problem({ error: 'interaction_required', error_description: 'AADSTS53003: Access has been blocked by Conditional Access policies.' })).toBe('m365-blocked');
    expect(m365Problem({ error: 'invalid_grant', error_codes: [700082] })).toBe('m365-login-again');
    expect(m365Problem({ error: 'access_denied' })).toBe('m365-login-failed');
    expect(m365Problem({ error: 'server_error' })).toBe('unexpected');
  });

  it('lê as reuniões que o Graph escreve, e deixa de fora o que não consegue ler', () => {
    expect(meetingOf({ id: 'x', subject: ' Daily ', start: { dateTime: '2026-11-25T12:30:00.0000000', timeZone: 'UTC' }, end: { dateTime: '2026-11-25T12:45:00.0000000', timeZone: 'UTC' }, showAs: 'workingElsewhere', isAllDay: false })).toMatchObject({
      subject: 'Daily',
      start: '2026-11-25T12:30:00.000Z',
      showAs: 'elsewhere',
    });
    expect(meetingOf({ id: 'y', start: { dateTime: 'not a date' }, end: { dateTime: '2026-11-25T12:45:00' } })).toBeNull();
    expect(meetingOf({ id: 'z', start: { dateTime: '2026-11-25T13:00:00' }, end: { dateTime: '2026-11-25T12:00:00' } })).toBeNull();
  });

  it('sabe se o login pode ler o calendário', () => {
    expect(mayReadCalendar({ scope: 'https://graph.microsoft.com/Calendars.Read openid profile' })).toBe(true);
    expect(mayReadCalendar({ scope: 'https://graph.microsoft.com/User.Read openid' })).toBe(false);
    expect(mayReadCalendar({ scope: 'openid profile offline_access' })).toBe(true);
  });
});

describe('o bloco do modo foco', () => {
  it('é marcado como ocupado, sem convidados, e encurtado quando o foco termina antes', async () => {
    const { fake, service } = await setUp({ scopes: 'Calendars.ReadWrite User.Read' });
    await service.signIn({ step: () => undefined, signal: new AbortController().signal });
    const block = await service.blockTime!({ start: '2026-12-10T17:00:00.000Z', end: '2026-12-10T18:00:00.000Z', subject: 'Foco (Maestro)', body: 'Bloco de foco.' });
    expect(block).toEqual({ id: 'fake-event-1' });
    const created = JSON.parse(String(fake.requests.find((each) => each.what === 'createEvent')?.body));
    expect(created).toMatchObject({
      subject: 'Foco (Maestro)',
      showAs: 'busy',
      attendees: [],
      start: { dateTime: '2026-12-10T17:00:00.000', timeZone: 'UTC' },
      end: { dateTime: '2026-12-10T18:00:00.000', timeZone: 'UTC' },
    });
    await service.endBlock!({ id: 'fake-event-1', end: '2026-12-10T17:20:00.000Z' });
    const updated = fake.requests.find((each) => each.what === 'updateEvent');
    expect(updated?.path).toMatch(/\/me\/events\/fake-event-1$/);
    expect(JSON.parse(String(updated?.body))).toEqual({ end: { dateTime: '2026-12-10T17:20:00.000', timeZone: 'UTC' } });
  });

  it('sem a permissão de escrever, diz que falta a permissão do calendário', async () => {
    const { service } = await setUp({ scopes: 'Calendars.Read User.Read' });
    await service.signIn({ step: () => undefined, signal: new AbortController().signal });
    expect(await problemOf(service.blockTime!({ start: '2026-12-10T17:00:00.000Z', end: '2026-12-10T18:00:00.000Z', subject: 's', body: 'b' }))).toBe('m365-no-calendar');
  });
});
