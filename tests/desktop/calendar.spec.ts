import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
// @ts-expect-error: um substituto em JavaScript puro, compartilhado com os testes de unidade.
import { FAKE_CLIENT_ID, FAKE_M365_ACCOUNT, graphEvent, startFakeM365 } from '../fixtures/fake-m365.mjs';
import { closeApp, keptState, launchApp } from './app';

/**
 * O calendário do Microsoft 365, no app de verdade: o login com o aplicativo que
 * a TI da empresa registrou (o login da Microsoft é de mentira, e o "navegador" é
 * o teste), depois uma reunião que não pergunta nada (nada para: nada é
 * cronometrado) e o fim dela, que lembra a pessoa da tarefa em que ela está.
 */

const NEW_TASK = { summary: '', acceptance: [], priority: 2, repositories: [], review: { status: 'none' }, clientValidation: 'not-sent', documents: [], history: [] };

interface FakeM365 {
  authority: string;
  graph: string;
  requests: Array<Record<string, string | null>>;
  setMeetings(events: unknown[]): void;
  close(): Promise<void>;
}

test('o calendário faz login com o aplicativo da TI; uma reunião não pergunta nada, e o fim dela lembra a pessoa da tarefa em que está', async () => {
  const fake = (await startFakeM365({ pending: 0 })) as FakeM365;
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  const now = new Date().toISOString();
  await writeFile(
    join(dataDir, 'dados', 'state.json'),
    JSON.stringify({
      version: 4,
      // Onde a pessoa parou, dito numa Conversa anterior.
      tasks: [{ id: 't-101', title: 'Limite do PIX por horário', stage: 'doing', lastActivityAt: now, ...NEW_TASK, stoppedAt: { note: 'Falta o teste do limite da noite.', at: now } }],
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

    // "Conectar": o app abre o login da Microsoft no navegador. Aqui, o navegador é o teste.
    await window.evaluate(() => {
      location.hash = '#conexoes';
    });
    const calendar = window.getByRole('listitem').filter({ has: window.getByRole('heading', { level: 2, name: 'Microsoft 365', exact: true }) });
    await expect(calendar.getByLabel('ID do aplicativo')).toHaveValue(FAKE_CLIENT_ID);
    await calendar.getByRole('button', { name: 'Conectar' }).click();
    const opened = join(dataDir, 'dados', 'enderecos-abertos.log');
    await expect.poll(async () => (await readFile(opened, 'utf8').catch(() => '')).includes('/oauth2/v2.0/authorize?'), { timeout: 10_000 }).toBe(true);
    const signIn = (await readFile(opened, 'utf8')).trim().split('\n').at(-1) ?? '';
    // A página da Microsoft devolve o navegador ao app, neste computador, com um código que só vale uma vez.
    const page = await fetch(signIn);
    expect(await page.text()).toContain('Pronto');
    await expect(calendar).toContainText(`Conectado como ${FAKE_M365_ACCOUNT} pelo navegador`, { timeout: 10_000 });

    // O que fica guardado no disco: a conexão, nunca o login em si (esse fica nos segredos cifrados).
    await expect.poll(async () => (await keptState(dataDir)).connections.find((connection) => connection.id === 'calendar')).toMatchObject({ connected: true, method: 'm365' });
    expect(await readFile(join(dataDir, 'dados', 'state.json'), 'utf8')).not.toContain('fake-refresh');

    // A pessoa está numa tarefa.
    await window.evaluate(() => {
      location.hash = '#tarefa-t-101';
    });
    await window.getByRole('button', { name: 'Fazer agora: Limite do PIX por horário' }).click();
    await expect.poll(async () => (await keptState(dataDir)).focus?.taskId).toBe('t-101');

    // Uma reunião daqui a alguns segundos; "Testar" lê o calendário de novo.
    const start = Date.now() + 5000;
    fake.setMeetings([graphEvent({ id: 'm-1', subject: 'Daily do time', start: new Date(start).toISOString(), end: new Date(start + 6000).toISOString() })]);
    await window.evaluate(() => {
      location.hash = '#conexoes';
    });
    await calendar.getByRole('button', { name: 'Testar' }).click();
    await expect(window.getByRole('status')).toContainText('Microsoft 365: conexão funcionando.');

    // A reunião começa: nada aparece, nada pergunta e nada para (nada é cronometrado).
    // O canto só aparece quando ela acaba, para lembrar a pessoa da tarefa em que está e de onde parou. Nada para clicar.
    const appearing = app.waitForEvent('window', { timeout: 25_000 });
    const notice = await appearing;
    expect(Date.now()).toBeGreaterThanOrEqual(start + 6000 - 1000);
    const corner = notice.getByRole('region', { name: 'Agora' });
    await expect(corner).toContainText('A reunião acabou. Você está em "Limite do PIX por horário"', { timeout: 15_000 });
    await expect(corner).toContainText('Onde parei: Falta o teste do limite da noite.');
    await expect(corner).not.toContainText('Daily do time');
    await expect(corner.getByRole('button', { name: 'Voltar' })).toHaveCount(0);
    expect((await keptState(dataDir)).focus?.taskId).toBe('t-101');
  } finally {
    await closeApp(launched);
    await fake.close();
  }
});
