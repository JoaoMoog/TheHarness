import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
// @ts-expect-error: a plain JavaScript stand-in, shared with the unit tests.
import { FAKE_CLIENT_ID, FAKE_M365_ACCOUNT, graphEvent, startFakeM365 } from '../fixtures/fake-m365.mjs';
import { closeApp, keptState, launchApp } from './app';

/**
 * The Microsoft 365 calendar, in the real app: signing in with the app the
 * company's IT registered (Microsoft's sign-in is a stand-in, and the
 * "browser" is the test), then a meeting that asks where the person stopped
 * on the task they are on (nothing stops: nothing is timed), and its end,
 * which reminds them what they are on.
 */

const NEW_TASK = { summary: '', acceptance: [], priority: 2, repositories: [], review: { status: 'none' }, clientValidation: 'not-sent', documents: [], history: [] };

interface FakeM365 {
  authority: string;
  graph: string;
  requests: Array<Record<string, string | null>>;
  setMeetings(events: unknown[]): void;
  close(): Promise<void>;
}

test('the calendar signs in with the IT\'s app; a meeting asks where the person stopped, and its end reminds them', async () => {
  const fake = (await startFakeM365({ pending: 0 })) as FakeM365;
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  const now = new Date().toISOString();
  await writeFile(
    join(dataDir, 'dados', 'state.json'),
    JSON.stringify({
      version: 4,
      tasks: [{ id: 't-101', title: 'Limite do PIX por horário', stage: 'doing', lastActivityAt: now, ...NEW_TASK }],
      inbox: [],
      pending: [],
      systems: [],
      repositories: [],
      settings: {},
      variables: { M365_CLIENT_ID: { value: FAKE_CLIENT_ID, source: 'you' } },
      brain: [],
      azureProjects: [],
      connections: [],
      aiUsage: { month: now.slice(0, 7), used: 0 },
    }),
  );

  const launched = await launchApp('ok', { dataDir, env: { HARNESS_M365_AUTHORITY: fake.authority, HARNESS_GRAPH_URL: fake.graph } });
  try {
    const { app, window } = launched;

    // "Conectar": the app opens Microsoft's sign-in in the browser. Here the test is the browser.
    await window.evaluate(() => {
      location.hash = '#conexoes';
    });
    const calendar = window.getByRole('listitem').filter({ has: window.getByRole('heading', { level: 2, name: 'Microsoft 365', exact: true }) });
    await expect(calendar.getByLabel('ID do aplicativo')).toHaveValue(FAKE_CLIENT_ID);
    await calendar.getByRole('button', { name: 'Conectar' }).click();
    const opened = join(dataDir, 'dados', 'enderecos-abertos.log');
    await expect.poll(async () => (await readFile(opened, 'utf8').catch(() => '')).includes('/oauth2/v2.0/authorize?'), { timeout: 10_000 }).toBe(true);
    const signIn = (await readFile(opened, 'utf8')).trim().split('\n').at(-1) ?? '';
    // Microsoft's page sends the browser back to the app, on this computer, with a code that works once.
    const page = await fetch(signIn);
    expect(await page.text()).toContain('Pronto');
    await expect(calendar).toContainText(`Conectado como ${FAKE_M365_ACCOUNT} pelo navegador`, { timeout: 10_000 });

    // What is kept on disk: the connection, never the sign-in itself (that is in the encrypted secrets).
    await expect.poll(async () => (await keptState(dataDir)).connections.find((connection) => connection.id === 'calendar')).toMatchObject({ connected: true, method: 'm365' });
    expect(await readFile(join(dataDir, 'dados', 'state.json'), 'utf8')).not.toContain('fake-refresh');

    // The person is on a task.
    await window.evaluate(() => {
      location.hash = '#tarefa-t-101';
    });
    await window.getByRole('button', { name: 'Fazer agora: Limite do PIX por horário' }).click();
    await expect.poll(async () => (await keptState(dataDir)).focus?.taskId).toBe('t-101');

    // A meeting a few seconds from now; "Testar" reads the calendar again.
    const start = Date.now() + 5000;
    fake.setMeetings([graphEvent({ id: 'm-1', subject: 'Daily do time', start: new Date(start).toISOString(), end: new Date(start + 6000).toISOString() })]);
    await window.evaluate(() => {
      location.hash = '#conexoes';
    });
    await calendar.getByRole('button', { name: 'Testar' }).click();
    await expect(window.getByRole('status')).toContainText('Microsoft 365: conexão funcionando.');

    // The meeting begins: the corner asks where the person stopped. Nothing stops: nothing is timed.
    const appearing = app.waitForEvent('window', { timeout: 15_000 });
    const corner = (await appearing).getByRole('region', { name: 'Agora' });
    await expect(corner).toContainText('Reunião começando. Você está em "Limite do PIX por horário"', { timeout: 15_000 });
    await expect(corner).toContainText('Começou: Daily do time');
    expect((await keptState(dataDir)).focus?.taskId).toBe('t-101');
    await corner.getByRole('textbox', { name: 'Onde você parou?' }).fill('Falta o teste do limite da noite.');
    await corner.getByRole('textbox', { name: 'Onde você parou?' }).press('Enter');
    await expect.poll(async () => (await keptState(dataDir)).tasks.find((task) => task.id === 't-101')?.stoppedAt?.note).toBe('Falta o teste do limite da noite.');

    // The meeting ends: the corner reminds the person what they are on and where they stopped. Nothing to click.
    await expect(corner).toContainText('A reunião acabou. Você está em "Limite do PIX por horário"', { timeout: 15_000 });
    await expect(corner).toContainText('Onde parei: Falta o teste do limite da noite.');
    await expect(corner.getByRole('button', { name: 'Voltar' })).toHaveCount(0);
    expect((await keptState(dataDir)).focus?.taskId).toBe('t-101');
  } finally {
    await closeApp(launched);
    await fake.close();
  }
});
