import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { STATE_VERSION, emptyState } from '../../src/shared/engine/persisted';
import { closeApp, launchApp } from './app';
import type { Launched } from './app';

/**
 * Os dados da própria pessoa no app instalado: guardados num arquivo no
 * computador, de volta na próxima vez que o app abre e nunca perdidos em silêncio.
 */

let launched: Launched | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
});

test('o que foi anotado continua lá depois de fechar e abrir o app de novo', async () => {
  launched = await launchApp('ok');
  const { dataDir } = launched;
  let window = launched.window;

  // O app da própria pessoa: vazio, e nada inventado.
  await expect(window.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
  await expect(window.getByText('Dados de exemplo')).toHaveCount(0);
  await expect(window.getByText('Nada precisando de você agora.')).toBeVisible();

  // Uma mensagem colada do Teams (quem pediu vem junto), que vira tarefa com um clique e é começada.
  const box = window.getByRole('main').getByRole('textbox', { name: 'Anotar pedido' });
  await box.focus();
  await box.evaluate((element) => {
    const data = new DataTransfer();
    data.setData('text/plain', '[14:10] Marina Duarte\nNo extrato em PDF, o total precisa vir em negrito.');
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(box).toHaveValue('No extrato em PDF, o total precisa vir em negrito.');
  await box.press('Enter');
  await window.getByRole('main').getByRole('link', { name: '1 pedido esperando virar tarefa' }).click();
  await window.getByRole('button', { name: 'Virar tarefa' }).last().click();
  await expect(window.getByRole('heading', { level: 2, name: 'Nenhum pedido esperando' })).toBeVisible();
  await window.evaluate(() => {
    location.hash = '#tarefas';
  });
  await window.getByRole('button', { name: 'Começar: No extrato em PDF, o total precisa vir em negrito' }).click();
  await window.getByRole('article').getByRole('link').click();
  // Nada pergunta onde a pessoa parou: quem pergunta é a Conversa, quando a pessoa a abre.
  await expect(window.getByText('Ainda sem "onde parei". A Conversa pergunta.')).toBeVisible();

  // Fechar o app deixa tudo no arquivo.
  await launched.app.close();
  const file = JSON.parse(await readFile(join(dataDir, 'dados', 'state.json'), 'utf8')) as ReturnType<typeof emptyState>;
  expect(file.version).toBe(STATE_VERSION);
  expect(file.tasks).toHaveLength(1);
  expect(file.tasks[0]).toMatchObject({ stage: 'doing', requestedBy: 'Marina Duarte' });
  expect(file.focus?.taskId).toBe(file.tasks[0]?.id);

  // E a abertura seguinte encontra tudo.
  launched = await launchApp('ok', { dataDir });
  window = launched.window;
  const doing = window.locator('section').filter({ has: window.getByRole('heading', { level: 2, name: 'Fazendo' }) });
  await expect(doing.getByRole('heading', { level: 3 })).toHaveText(['No extrato em PDF, o total precisa vir em negrito']);
  // Ainda é a tarefa atual (numa janela estreita, a barra de cima não tem espaço para ela; a Visão geral sempre tem).
  const now = window.locator('section').filter({ has: window.getByRole('heading', { level: 2, name: 'Agora' }) });
  await expect(now.getByRole('link', { name: 'No extrato em PDF, o total precisa vir em negrito' })).toBeVisible();
});

test('um arquivo de dados que não dá para ler é posto de lado, e o app abre pela cópia anterior e avisa', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  const dir = join(dataDir, 'dados');
  await mkdir(dir, { recursive: true });
  const before = { ...emptyState(), inbox: [{ id: 'in-1', text: 'Pedido de antes do problema.', source: 'other', receivedAt: new Date().toISOString() }] };
  await writeFile(join(dir, 'state.json.bak'), JSON.stringify(before));
  await writeFile(join(dir, 'state.json'), '{"version": 1, "inbox": [{"id": "in-2", "te');

  launched = await launchApp('ok', { dataDir });
  const { window } = launched;
  const notice = window.getByRole('alert');
  await expect(notice).toContainText('Não consegui ler seus dados e abri a cópia mais recente que estava boa.');
  await expect(window.getByRole('main').getByRole('link', { name: '1 pedido esperando virar tarefa' })).toBeVisible();

  // O arquivo que não deu para ler continua lá, intacto, com outro nome.
  const aside = (await readdir(dir)).filter((name) => name.startsWith('state.unreadable-'));
  expect(aside).toHaveLength(1);
  expect(await readFile(join(dir, aside[0]!), 'utf8')).toBe('{"version": 1, "inbox": [{"id": "in-2", "te');

  await notice.getByRole('button', { name: 'Entendi' }).click();
  await expect(window.getByRole('alert')).toHaveCount(0);
});
