import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { STATE_VERSION, emptyState } from '../../src/shared/application/persisted';
import { closeApp, goToRoom, launchApp, myList } from './app';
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
  launched = await launchApp();
  const { dataDir } = launched;
  let window = launched.window;

  // O app da própria pessoa abre na Sala de controle: vazio, e nada inventado.
  await expect(window.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
  await expect(window.getByText('Dados de exemplo')).toHaveCount(0);
  // O que precisa da pessoa fica em cada tarefa: não há lista à parte.
  await expect(window.getByRole('heading', { level: 2, name: 'Precisa de você' })).toHaveCount(0);

  // Uma mensagem colada do Teams (quem pediu vem junto), que vira tarefa com um clique e é começada.
  const box = window.getByRole('main').getByRole('textbox', { name: 'Anotar um pedido' });
  await box.focus();
  await box.evaluate((element) => {
    const data = new DataTransfer();
    data.setData('text/plain', '[14:10] Marina Duarte\nNo extrato em PDF, o total precisa vir em negrito.');
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(box).toHaveValue('No extrato em PDF, o total precisa vir em negrito.');
  await box.press('Enter');
  // O pedido entra na lista de "Minhas tarefas", na mesma tela, e vira tarefa pela janela dele.
  await myList(window).getByRole('listitem').filter({ hasText: 'total precisa vir em negrito' }).getByRole('button').first().click();
  await window.getByRole('dialog', { name: 'Pedidos soltos' }).getByRole('button', { name: 'Virar tarefa' }).click();
  await expect(window.getByRole('dialog')).toHaveCount(0);
  await window.getByRole('button', { name: 'Começar: No extrato em PDF, o total precisa vir em negrito' }).click();
  await window.getByRole('region', { name: /^Você está em: / }).getByRole('link').first().click();
  // Nada pergunta onde a pessoa parou: quem pergunta é o check-in, quando a pessoa a abre.
  await expect(window.getByText('Ainda sem "onde parei". O check-in pergunta.')).toBeVisible();

  // Fechar o app deixa tudo no arquivo.
  await launched.app.close();
  const file = JSON.parse(await readFile(join(dataDir, 'dados', 'state.json'), 'utf8')) as ReturnType<typeof emptyState>;
  expect(file.version).toBe(STATE_VERSION);
  expect(file.tasks).toHaveLength(1);
  expect(file.tasks[0]).toMatchObject({ stage: 'doing', requestedBy: 'Marina Duarte' });
  expect(file.focus?.taskId).toBe(file.tasks[0]?.id);

  // E a abertura seguinte encontra tudo.
  launched = await launchApp({ dataDir });
  window = launched.window;
  await goToRoom(window);
  // Ainda é a tarefa atual (numa janela estreita, a barra de cima não tem espaço para ela; a Sala sempre tem).
  const now = window.getByRole('region', { name: /^Você está em: / });
  await expect(now.getByRole('link', { name: /No extrato em PDF, o total precisa vir em negrito/ })).toBeVisible();
});

test('um arquivo de dados que não dá para ler é posto de lado, e o app abre pela cópia anterior e avisa', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  const dir = join(dataDir, 'dados');
  await mkdir(dir, { recursive: true });
  const before = { ...emptyState(), inbox: [{ id: 'in-1', text: 'Pedido de antes do problema.', source: 'other', receivedAt: new Date().toISOString() }] };
  await writeFile(join(dir, 'state.json.bak'), JSON.stringify(before));
  await writeFile(join(dir, 'state.json'), '{"version": 1, "inbox": [{"id": "in-2", "te');

  launched = await launchApp({ dataDir });
  const { window } = launched;
  const notice = window.getByRole('alert');
  await expect(notice).toContainText('Não consegui ler seus dados e abri a cópia mais recente que estava boa.');
  await goToRoom(window);
  await expect(myList(window)).toContainText('Pedido de antes do problema.');

  // O arquivo que não deu para ler continua lá, intacto, com outro nome.
  const aside = (await readdir(dir)).filter((name) => name.startsWith('state.unreadable-'));
  expect(aside).toHaveLength(1);
  expect(await readFile(join(dir, aside[0]!), 'utf8')).toBe('{"version": 1, "inbox": [{"id": "in-2", "te');

  await notice.getByRole('button', { name: 'Entendi' }).click();
  await expect(window.getByRole('alert')).toHaveCount(0);
});
