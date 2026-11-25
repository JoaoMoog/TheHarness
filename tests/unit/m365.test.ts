import { afterEach, describe, expect, it } from 'vitest';
import type { ConnectionStep } from '@shared/domain';
import { ConnectError } from '@shared/engine/services';
import type { CalendarService } from '@shared/engine/services';
import { createM365Service, m365Problem, mayReadCalendar, meetingOf } from '../../src/main/connect/m365';
// @ts-expect-error: a plain JavaScript stand-in.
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
    // The "browser": goes to Microsoft's page, which sends it back to the app's own address.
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

describe('Microsoft 365 sign-in', () => {
  it('signs in in the browser, with a one-off secret, coming back to this computer', async () => {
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

  it('signs in with a code typed on Microsoft\'s site, asking again until it is done', async () => {
    const { service, kept, waits } = await setUp({ pending: 2 });
    const { seen, step } = steps();
    const signedIn = await service.signIn({ step, signal: new AbortController().signal, deviceCode: true });

    expect(signedIn.method).toBe('m365-code');
    expect(seen).toContainEqual({ kind: 'device-code', code: FAKE_USER_CODE, url: 'https://microsoft.com/devicelogin' });
    expect(waits).toEqual([1000, 1000, 1000]);
    expect(kept.value).toBeTruthy();
  });

  it('says in plain words what the IT has to fix', async () => {
    const consent = await setUp({ authorizeError: { error: 'consent_required', error_description: 'AADSTS65001: The user or administrator has not consented.' } });
    expect(await problemOf(consent.service.signIn({ step: () => undefined, signal: new AbortController().signal }))).toBe('m365-consent');

    const web = await setUp({ tokenError: { status: 401, body: { error: 'invalid_client', error_description: "AADSTS7000218: The request body must contain 'client_assertion'.", error_codes: [7000218] } } });
    expect(await problemOf(web.service.signIn({ step: () => undefined, signal: new AbortController().signal, deviceCode: true }))).toBe('m365-public-client');

    const unknown = await setUp({}, '00000000-0000-0000-0000-000000000000');
    expect(await problemOf(unknown.service.signIn({ step: () => undefined, signal: new AbortController().signal, deviceCode: true }))).toBe('m365-app-unknown');

    const missing = await setUp({}, '');
    expect(await problemOf(missing.service.signIn({ step: () => undefined, signal: new AbortController().signal }))).toBe('m365-app-id-missing');
  });

  it('does not keep a sign-in that cannot read the calendar', async () => {
    const { service, kept } = await setUp({ scopes: 'User.Read' });
    expect(await problemOf(service.signIn({ step: () => undefined, signal: new AbortController().signal, deviceCode: true }))).toBe('m365-no-calendar');
    expect(kept.value).toBeUndefined();
  });

  it('stops waiting for the browser when the person cancels', async () => {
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
    // The one-off address is closed again.
    await expect(fetch(`http://127.0.0.1:${port}/?state=x`)).rejects.toBeTruthy();
  });
});

describe('reading the meetings', () => {
  it('reads every page, waits when Graph asks to, and keeps only what the app needs', async () => {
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
    expect(views).toHaveLength(3); // asked to wait once, then two pages
    expect(views[0]?.prefer).toBe('outlook.timezone="UTC"');
    expect(views[0]?.start).toBe(`${DAY}T03:00:00.000Z`);
  });

  it('renews the key by itself when it stops working, and asks for a new sign-in when that is gone', async () => {
    const { fake, service, kept } = await setUp({ meetings: events, pending: 0 });
    await service.signIn({ step: () => undefined, signal: new AbortController().signal, deviceCode: true });
    const first = kept.value;

    fake.expireAccess();
    expect(await service.meetings({ from: `${DAY}T03:00:00.000Z`, to: '2026-11-28T03:00:00.000Z' })).toHaveLength(3);
    expect(kept.value).not.toBe(first); // the renewable sign-in is handed out anew each time

    fake.expireAccess();
    fake.revoke();
    expect(await problemOf(service.meetings({ from: `${DAY}T03:00:00.000Z`, to: '2026-11-28T03:00:00.000Z' }))).toBe('m365-login-again');
    expect(kept.value).toBeUndefined();
  });
});

describe('what Microsoft says, in the app\'s words', () => {
  it('names the problem from the AADSTS number or the OAuth word', () => {
    expect(m365Problem({ error: 'invalid_request', error_codes: [90094] })).toBe('m365-consent');
    expect(m365Problem({ error: 'unauthorized_client', error_description: 'AADSTS700016: Application with identifier was not found.' })).toBe('m365-app-unknown');
    expect(m365Problem({ error: 'interaction_required', error_description: 'AADSTS53003: Access has been blocked by Conditional Access policies.' })).toBe('m365-blocked');
    expect(m365Problem({ error: 'invalid_grant', error_codes: [700082] })).toBe('m365-login-again');
    expect(m365Problem({ error: 'access_denied' })).toBe('m365-login-failed');
    expect(m365Problem({ error: 'server_error' })).toBe('unexpected');
  });

  it('reads the meetings Graph writes, and leaves out what it cannot read', () => {
    expect(meetingOf({ id: 'x', subject: ' Daily ', start: { dateTime: '2026-11-25T12:30:00.0000000', timeZone: 'UTC' }, end: { dateTime: '2026-11-25T12:45:00.0000000', timeZone: 'UTC' }, showAs: 'workingElsewhere', isAllDay: false })).toMatchObject({
      subject: 'Daily',
      start: '2026-11-25T12:30:00.000Z',
      showAs: 'elsewhere',
    });
    expect(meetingOf({ id: 'y', start: { dateTime: 'not a date' }, end: { dateTime: '2026-11-25T12:45:00' } })).toBeNull();
    expect(meetingOf({ id: 'z', start: { dateTime: '2026-11-25T13:00:00' }, end: { dateTime: '2026-11-25T12:00:00' } })).toBeNull();
  });

  it('knows whether the sign-in may read the calendar', () => {
    expect(mayReadCalendar({ scope: 'https://graph.microsoft.com/Calendars.Read openid profile' })).toBe(true);
    expect(mayReadCalendar({ scope: 'https://graph.microsoft.com/User.Read openid' })).toBe(false);
    expect(mayReadCalendar({ scope: 'openid profile offline_access' })).toBe(true);
  });
});
