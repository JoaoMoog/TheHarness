import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
// @ts-expect-error: um substituto em JavaScript puro, compartilhado com os testes de unidade.
import { startFakeAzure } from '../fixtures/fake-azure.mjs';
import { closeApp, goToRoom, keptState, launchApp, soundFilesIn } from './app';
import type { Launched } from './app';

/**
 * O check-in no app de verdade, do microfone ao card. Um microfone de mentira
 * toca uma frase, o processo à parte da voz (com um motor de mentira) transforma
 * cada escuta na resposta seguinte da lista abaixo, as regras entendem o "sim",
 * um GitHub Copilot de mentira entende o resto, e o Azure também é de mentira.
 * Primeiro o que tem de novo (aqui, nada). O
 * "sim" a um card novo começa por ele e move o card; onde a pessoa parou, dito
 * em voz alta, vai para a tarefa na hora, mas só chega ao card dela quando a
 * check-in acaba, uma vez só; "Desfazer" desfaz uma mudança, no Azure também.
 * Nada do que foi ouvido é gravado em lugar nenhum, e o arquivo de dados nunca
 * guarda o check-in.
 */

let launched: Launched | null = null;
let fake: FakeAzure | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
  await fake?.close();
  fake = null;
});

interface FakeAzure {
  org: string;
  calls: Array<{ method: string; path: string; body?: string }>;
  cards: Array<{ id: number; rev: number; fields: Record<string, unknown> }>;
  comments: Map<number, Array<{ id: number; text: string }>>;
  close(): Promise<void>;
}

const CLIP = join(import.meta.dirname, '..', '..', 'resources', 'voz', 'teste.wav');
const FAKE_AZ = resolve(process.platform === 'win32' ? 'tests/fixtures/fake-az/az.cmd' : 'tests/fixtures/fake-az/az');
const NEW_TASK = { summary: '', acceptance: [], priority: 2, repositories: [], review: { status: 'none' }, clientValidation: 'not-sent', documents: [], history: [] };

/** O que a voz de mentira ouve, uma fala por resposta: nada de novo, o "sim" ao card novo, depois onde a pessoa parou. */
const SAID = ['Nada de novo hoje.', 'Sim, pode começar.', 'Parei na validação do juro, falta comparar com a planilha.'];
const ASKED = SAID.slice(1);

const hhmm = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const localDay = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

test('o check-in por voz: primeiro o que tem de novo; "sim" começa o card novo, onde a pessoa parou chega ao card uma vez, no fim; "Desfazer" desfaz no Azure também', async () => {
  test.setTimeout(150_000);
  const started = Date.now();
  fake = (await startFakeAzure()) as FakeAzure;
  const azure = fake;
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  // O Azure CLI de mentira já está com o login feito.
  const azDir = await mkdtemp(join(tmpdir(), 'fake-az-'));
  await writeFile(join(azDir, 'signed-in'), '');
  // Um arquivo de modelo de voz, até onde o app consegue saber: quem ouve é o motor de mentira.
  const model = join(dataDir, 'ggml-voz-teste.bin');
  await writeFile(model, Buffer.concat([Buffer.from('lmgg'), Buffer.alloc(1024)]));

  // O horário de trabalho começou há uma hora, então o check-in faz as perguntas da manhã: o card que chegou, o que vence hoje.
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const at = now.toISOString();
  await writeFile(
    join(dataDir, 'dados', 'state.json'),
    JSON.stringify({
      version: 5,
      tasks: [
        {
          id: 't-102',
          cardId: 102,
          title: 'Tela de extrato lenta',
          stage: 'todo',
          lastActivityAt: at,
          ...NEW_TASK,
          card: { url: `${azure.org}/Pagamentos/_workitems/edit/102`, state: 'New', category: 'proposed', type: 'Bug', rev: 1, arrivedAt: at },
        },
        {
          id: 't-101',
          cardId: 101,
          title: 'Boleto com juros errados',
          stage: 'doing',
          lastActivityAt: at,
          ...NEW_TASK,
          dueOn: localDay(now),
          card: { url: `${azure.org}/Pagamentos/_workitems/edit/101`, state: 'Active', category: 'in-progress', type: 'User Story', rev: 3 },
        },
      ],
      inbox: [],
      pending: [],
      systems: [{ id: 'pagamentos', name: 'Pagamentos', cards: { azureProject: 'Pagamentos', board: 'Pagamentos Team' }, repositoryIds: [], pipelineIds: [], aiAllowed: false }],
      repositories: [],
      settings: { workday: { start: hhmm(Math.max(0, minutes - 60)), end: '23:59' } },
      variables: { AZURE_DEVOPS_ORG: { value: azure.org, source: 'you' }, IA_LOCAL_VOZ: { value: model, source: 'you' } },
      brainStats: {},
      azureProjects: [],
      connections: [
        { id: 'azure', connected: true, account: 'ana.souza@cliente.example', method: 'az', checkedAt: at },
        { id: 'copilot', connected: true, account: 'voce-empresa', method: 'github', detail: 'Plano Business', checkedAt: at },
      ],
      aiUsage: { month: at.slice(0, 7), used: 0 },
    }),
  );

  launched = await launchApp({
    dataDir,
    env: {
      HARNESS_AZ: FAKE_AZ,
      FAKE_AZ_DIR: azDir,
      HARNESS_FAKE_AI: '1',
      HARNESS_FAKE_MIC: CLIP,
      HARNESS_FAKE_VOICE_ENGINE: '1',
      HARNESS_FAKE_VOICE_TEXT: SAID.join(' | '),
    },
  });
  const { window } = launched;
  const card = (id: number): Record<string, unknown> => azure.cards.find((each) => each.id === id)!.fields;
  const question = window.locator('#conversation-question');
  // O check-in é um chat numa janela por cima da Sala; o microfone só escuta quando a pessoa clica nele.
  const talk = async (): Promise<void> => {
    await window.getByRole('dialog', { name: 'Check-in' }).getByRole('button', { name: 'Falar a resposta' }).click({ timeout: 15_000 });
  };

  // Só a pessoa o abre, e a primeira pergunta é o que tem de novo.
  await goToRoom(window);
  await window.getByRole('banner').getByRole('button', { name: 'Check-in' }).click();
  await expect(question).toHaveText('O que tem de novo? Me conta as tarefas que chegaram ou que você começou.');
  await talk();

  // Nada de novo: nada muda, e o check-in segue para as perguntas da manhã.
  await expect(window.getByRole('blockquote')).toContainText(SAID[0]!, { timeout: 45_000 });
  await expect(question).toHaveText('Chegou o card 102, "Tela de extrato lenta". Vai começar por ele agora? Se sim, o card vai para "em andamento".');

  // Um clique no microfone; o que foi ouvido vai, como texto, dois segundos depois de a pessoa parar de falar.
  await talk();
  await expect(window.getByText('Ouvindo…')).toBeVisible({ timeout: 15_000 });
  await expect(window.getByRole('blockquote').last()).toContainText(ASKED[0]!, { timeout: 30_000 });
  // As regras entendem o "sim": a tarefa vira a atual, e o card dela vai para Active.
  const startedTask = window.getByText('Agora você está em "Tela de extrato lenta".', { exact: true });
  await expect(startedTask).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => card(102)['System.State'], { timeout: 10_000 }).toBe('Active');

  // Onde a pessoa parou, dito em voz alta, é entendido pela IA: a tarefa já tem isso; o card dela ainda não.
  await expect(question).toHaveText('"Boleto com juros errados" vence hoje. Como está?', { timeout: 15_000 });
  await talk();
  await expect(window.getByText(`Onde parei em "Boleto com juros errados": ${ASKED[1]}`, { exact: false })).toBeVisible({ timeout: 45_000 });
  await expect(question).toHaveText(/^Era isso\./);
  const held = (await keptState(dataDir)).tasks.find((task) => task.id === 't-101')?.stoppedAt;
  expect(held?.note.startsWith(ASKED[1]!)).toBe(true);
  expect(held?.cardHeld).toBe(true);
  expect(azure.calls.filter((call) => call.path.includes('/comments') && call.method !== 'GET')).toEqual([]);

  // "Desfazer" no começo: a tarefa deixa de ser a atual, e o card dela volta atrás no Azure.
  const row = window.locator('div').filter({ has: startedTask }).last();
  await row.getByRole('button', { name: 'Desfazer' }).click();
  await expect(row.getByText('Desfeito.')).toBeVisible();
  await expect.poll(() => card(102)['System.State'], { timeout: 10_000 }).toBe('New');
  await expect.poll(async () => (await keptState(dataDir)).focus?.taskId).toBeUndefined();

  // "Encerrar": o que mudou, os créditos usados, e onde a pessoa parou vai para o card, uma vez.
  await window.getByRole('button', { name: 'Encerrar' }).click();
  const summary = window.getByRole('region', { name: 'O que o check-in mudou' });
  await expect(summary).toBeVisible({ timeout: 70_000 });
  await expect(summary).toContainText(/Usou 1,2 créditos de IA/);
  await expect.poll(() => azure.comments.get(101)?.length ?? 0, { timeout: 10_000 }).toBe(1);
  expect(azure.comments.get(101)?.[0]?.text).toContain(ASKED[1]);
  expect(azure.comments.get(102)).toBeUndefined();

  // Nada fica mais retido (o arquivo é gravado um instante depois de a tela mudar), e os
  // créditos contam no mês, nunca no dia do Automático.
  await expect.poll(async () => (await keptState(dataDir)).tasks.find((task) => task.id === 't-101')?.stoppedAt?.cardHeld, { timeout: 10_000 }).toBeUndefined();
  const kept = await keptState(dataDir);
  expect(kept.aiUsage.used).toBe(3);
  expect(kept.aiUsage.automatic?.used ?? 0).toBe(0);

  // O arquivo de dados guarda onde a pessoa parou, como parte da tarefa; nunca o check-in em si.
  const raw = await readFile(join(dataDir, 'dados', 'state.json'), 'utf8');
  expect(Object.keys(JSON.parse(raw) as object)).not.toContain('conversation');
  for (const piece of ['Chegou o card', 'vence hoje. Como está', 'O que tem de novo', ASKED[0]!, 'Entendi']) expect(raw).not.toContain(piece);

  // Nada do que foi ouvido foi gravado: nem na pasta do app, nem na pasta temporária.
  expect(await soundFilesIn(dataDir, started)).toEqual([]);
  expect(await soundFilesIn(tmpdir(), started)).toEqual([]);
});
