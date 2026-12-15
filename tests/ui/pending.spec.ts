import { expect, test } from '@playwright/test';
import { openTab } from './tabs';
import type { Page } from '@playwright/test';

const section = (page: Page, title: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: title, exact: true }) });

/** A lista de "Minhas tarefas" na Sala (sem a tarefa atual, que fica no alto). */
const myList = (page: Page) => page.getByRole('list', { name: 'As outras' });
const row = (page: Page, text: string) => myList(page).getByRole('listitem').filter({ hasText: text });
const current = (page: Page) => page.getByRole('region', { name: /^Você está em: / });

test.describe('a primeira tela de relance', () => {
  test('mostra o que estou fazendo e as tarefas, com o que precisa de mim na linha de cada uma', async ({ page }) => {
    await page.goto('/#sala');
    // Não há uma lista à parte do que precisa da pessoa: está em cada tarefa.
    await expect(page.getByRole('heading', { level: 2, name: 'Precisa de você' })).toHaveCount(0);
    // A tarefa atual: a subida marcada para hoje e as pendências dela.
    // A Subida de hoje aparece uma vez só, no caminho da tarefa (0.61.0).
    await expect(current(page)).toContainText(/Subida marcada para hoje \d\d:\d\d/);
    await expect(current(page)).not.toContainText('marcada para hoje às');
    await expect(current(page)).toContainText('2 pendências');
    // A execução que quebrou vai para a linha da tarefa, já explicada, com o caminho para ver por quê.
    const broken = row(page, 'Aprovação em lote');
    await expect(broken).toContainText('approver-web: Falhou: O teste "aprova em lote só os pedidos selecionados" falhou');
    await expect(broken.getByRole('link', { name: 'Ver por que quebrou' })).toHaveAttribute('href', '#pipeline-approver-web');
    // O card que chegou e a dúvida da pré-validação, cada um na sua tarefa.
    await expect(row(page, 'Aviso de pagamento recusado')).toContainText('Card novo');
    await expect(row(page, 'Filtro por centro de custo')).toContainText('1 dúvida da pré-validação para perguntar a Carlos Lima');
  });

  test('uma pendência aparece na linha da tarefa, é marcada na tela dela, e some da Sala', async ({ page }) => {
    await page.goto('/#sala');
    const card = row(page, 'Extrato em PDF');
    await card.getByRole('link', { name: '1 pendência' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Extrato em PDF' })).toBeVisible();
    await openTab(page, 'Detalhes');
    const logo = section(page, 'Pendências').getByRole('checkbox', { name: 'Logo da empresa maior' });
    await logo.check();
    await expect(logo).toBeChecked();

    // De volta à primeira tela, o que está feito não pede mais nada.
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Sala/ }).click();
    await expect(row(page, 'Extrato em PDF')).toBeVisible();
    await expect(row(page, 'Extrato em PDF').getByRole('link', { name: /pendência/ })).toHaveCount(0);
  });
});

test.describe('pull requests para revisar', () => {
  test('o número "PRs para revisar" abre os pull requests de colegas, o que a IA achou, e lê um novo com um clique', async ({ page }) => {
    await page.goto('/#sala');
    await page.getByRole('button', { name: /^PRs para revisar/ }).click();
    const reviews = page.getByRole('dialog', { name: 'PRs para revisar' });
    await expect(reviews.getByRole('heading', { level: 3 })).toHaveText(['Tela de comprovante com QR code', 'Aprovação por alçada de valor']);

    const read = reviews.getByRole('article').filter({ hasText: 'Tela de comprovante com QR code' });
    await expect(read).toContainText('A IA pediu atenção');
    await expect(read).toContainText('Rafael Nunes');
    await read.getByRole('button', { name: '2 pontos para olhar' }).click();
    await expect(read).toContainText('src/comprovante/Comprovante.tsx:58');
    await expect(read.getByRole('link', { name: 'Abrir no Azure: Tela de comprovante com QR code' })).toHaveAttribute('href', /pullrequest\/9821$/);

    const fresh = reviews.getByRole('article').filter({ hasText: 'Aprovação por alçada de valor' });
    await fresh.getByRole('button', { name: 'Revisar com a IA: Aprovação por alçada de valor' }).click();
    await expect(fresh.getByText(/^A IA (não achou problema|pediu atenção|achou um problema sério)$/)).toBeVisible({ timeout: 15_000 });
  });
});

test.describe('pendências de uma tarefa', () => {
  test('uma é escrita com Enter e removida com um clique', async ({ page }) => {
    await page.goto('/#tarefa-5120');
    await openTab(page, 'Detalhes');
    const pending = section(page, 'Pendências');
    await expect(pending.getByRole('checkbox')).toHaveCount(1);

    await pending.getByLabel('Nova pendência').fill('Conferir o lote com mais de 50 pedidos');
    await pending.getByLabel('Nova pendência').press('Enter');
    await expect(pending.getByRole('checkbox', { name: 'Conferir o lote com mais de 50 pedidos' })).toBeVisible();
    await expect(pending.getByLabel('Nova pendência')).toHaveValue('');

    await pending.getByRole('button', { name: 'Remover: Mostrar o total selecionado antes de aprovar' }).click();
    await expect(pending.getByRole('checkbox')).toHaveCount(1);

    // A Sala conta o que está aberto.
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Sala/ }).click();
    await expect(row(page, 'Aprovação em lote')).toContainText('1 pendência');
  });

  test('um pedido da Caixa de entrada pode virar pendência de uma tarefa', async ({ page }) => {
    await page.goto('/#sala');
    // O pedido solto abre na janela dele, com "É pendência de…".
    await row(page, 'Precisamos que o aprovador veja o histórico').getByRole('button').first().click();
    await page.getByRole('dialog', { name: 'Pedidos soltos' }).getByRole('button', { name: 'É pendência de…' }).click();

    const dialog = page.getByRole('dialog', { name: 'É pendência de qual tarefa?' });
    // As tarefas que essa pessoa pediu vêm primeiro (o botão de fechar da janela é a última coisa nela).
    await expect(dialog.getByRole('button').first()).toContainText('Aprovação em lote');
    await expect(dialog.getByRole('button').last()).toHaveAccessibleName('Fechar');
    await dialog.getByRole('button', { name: /Aprovação em lote/ }).click();

    await expect(page.getByRole('status')).toContainText('Virou pendência de “Aprovação em lote”.');
    await expect(row(page, 'Precisamos que o aprovador veja o histórico')).toHaveCount(0);
    await expect(page.getByRole('navigation').getByText('2 pedidos novos')).toBeAttached();

    await page.goto('/#tarefa-5120');
    await openTab(page, 'Detalhes');
    await expect(section(page, 'Pendências').getByRole('checkbox', { name: /histórico de quem já aprovou/ })).toBeVisible();
  });

  test('subir avisa quando algo ainda está pendente, sem impedir a subida', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    await page.getByRole('button', { name: 'Subir para Homologação' }).click();
    const dialog = page.getByRole('dialog', { name: 'Subir para Homologação' });
    await expect(dialog.getByText('Esta tarefa tem 2 pendências abertas.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Abrir Pull Request' })).toBeEnabled();
  });

  test('o print de uma mensagem pega abre em tamanho cheio e fecha voltando para onde estava', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    await openTab(page, 'Detalhes');
    const print = page.getByRole('button', { name: /^Print da mensagem: No aviso de limite/ });
    await print.click();
    const dialog = page.getByRole('dialog', { name: 'Ver o print' });
    await expect(dialog.getByRole('img', { name: /^Print da mensagem/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(print).toBeFocused();
  });
});
