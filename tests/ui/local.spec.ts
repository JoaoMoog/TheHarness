import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * The real app with nothing connected: the same screens, answered by the
 * engine instead of the sample (here with memory for a store). Only what
 * works on this computer alone is offered.
 */

const LOCAL = '/?dados=locais';

const section = (page: Page, title: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: title, exact: true }) });

/** Writes a request in the box on the first screen and keeps it. */
async function note(page: Page, text: string): Promise<void> {
  const box = page.getByRole('main').getByRole('textbox', { name: 'Anotar pedido' });
  await box.fill(text);
  await box.press('Enter');
  await expect(box).toHaveValue('');
}

test.describe('the app with nothing connected', () => {
  test('opens empty, as the person\'s own, and offers only what works on this computer', async ({ page }) => {
    await page.goto(LOCAL);
    await expect(page.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();

    // No made-up data, and no sign saying there is.
    await expect(page.getByText('Dados de exemplo')).toHaveCount(0);
    await expect(page.getByText('Nada precisando de você agora.')).toBeVisible();
    await expect(page.getByText('Tudo guardado neste computador')).toBeVisible();

    // Places that need a connection are not on the menu, and their addresses lead home.
    const menu = page.getByRole('navigation', { name: 'Lugares do app' });
    await expect(menu.getByRole('link')).toHaveText(['Visão geral', 'Tarefas', 'Caixa de entrada', 'Conexões', 'Ajustes']);
    await page.goto(`${LOCAL}#subidas`);
    await expect(page.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
    await expect(page).toHaveURL(/#visao-geral$/);

    // Nothing asks about systems while there are none.
    await expect(page.getByLabel('Mostrar tarefas de')).toHaveCount(0);
    await expect(page.getByRole('main').getByText('Sistema')).toHaveCount(0);
  });

  test('a request becomes a task with one click, is started and finished by hand, with its follow-up', async ({ page }) => {
    await page.goto(LOCAL);
    await note(page, 'No extrato em PDF, o total precisa vir em negrito.');
    await note(page, 'E a data de emissão no rodapé.');
    await page.getByRole('link', { name: '2 pedidos esperando virar tarefa' }).click();

    // Nothing here offers the AI: there is none connected.
    await expect(page.getByText(/créditos/)).toHaveCount(0);

    // The first request becomes a task at once, written by simple rules: no window asks anything.
    await page.getByRole('listitem').filter({ hasText: 'total precisa vir em negrito' }).getByRole('button', { name: 'Virar tarefa' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const notice = page.getByRole('region', { name: 'Mensagem que você acabou de pegar' });
    await expect(notice).toContainText('Tarefa criada: No extrato em PDF, o total precisa vir em negrito');
    await notice.getByRole('button', { name: 'Fechar' }).click();

    // The second is a follow-up of that task.
    await page.getByRole('button', { name: 'É pendência de…' }).click();
    await page.getByRole('dialog', { name: 'É pendência de qual tarefa?' }).getByRole('button').filter({ hasText: 'total precisa vir em negrito' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Nenhum pedido esperando' })).toBeVisible();

    // Started from the board: with nothing connected, no window asks about repositories.
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Tarefas' }).click();
    await page.getByRole('button', { name: 'Começar: No extrato em PDF, o total precisa vir em negrito' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('status').getByText('Tarefa iniciada.')).toBeVisible();

    // The board has the two columns a task can be in without pipelines, and the card says what is pending.
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['A fazer', 'Fazendo']);
    const card = page.getByRole('article').filter({ hasText: 'total precisa vir em negrito' });
    await expect(card).toContainText('1 pendência');
    await expect(card.getByRole('button', { name: /^Concluir/ })).toBeVisible();

    // On the task's own screen: no way up to production, no card, no repositories; the person says where it is.
    await card.getByRole('link').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('No extrato em PDF, o total precisa vir em negrito');
    await expect(page.getByText('Caminho até produção')).toHaveCount(0);
    await expect(page.getByText('Sem card ainda')).toHaveCount(0);
    // With where it came from: the request, as it was written.
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Onde parei', 'Andamento', 'Pendências', 'O que foi pedido', 'Pedido original', 'Histórico']);
    const progress = page.getByRole('group', { name: 'Andamento' });
    await expect(progress.getByRole('radio', { name: 'Fazendo' })).toBeChecked();

    // Finishing with something still pending is allowed, and said.
    // The choice is made on its label; the radio itself is only there for the keyboard and for screen readers.
    await progress.getByText('Concluída', { exact: true }).click();
    await expect(page.getByRole('status').getByText('Tarefa concluída. Ainda há 1 pendência aberta nela.')).toBeVisible();
    await expect(page.getByText('Movida para “Concluída”.')).toBeVisible();

    // And taken back, if it was a slip.
    await progress.getByText('Fazendo', { exact: true }).click();
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Visão geral' }).click();
    await expect(section(page, 'Fazendo').getByRole('heading', { level: 3 })).toHaveText(['No extrato em PDF, o total precisa vir em negrito']);
    await expect(section(page, 'Pendências').getByRole('checkbox', { name: 'E a data de emissão no rodapé.' })).toBeVisible();
  });

  test('a task waiting on the board starts and finishes with one click each', async ({ page }) => {
    await page.goto(LOCAL);
    await note(page, 'Trocar o texto do botão de pagar.');
    await page.getByRole('main').getByRole('link', { name: '1 pedido esperando virar tarefa' }).click();
    await page.getByRole('button', { name: 'Virar tarefa' }).last().click();
    await expect(page.getByRole('heading', { level: 2, name: 'Nenhum pedido esperando' })).toBeVisible();

    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Tarefas' }).click();
    const todo = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'A fazer' }) });
    const doing = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'Fazendo' }) });
    await todo.getByRole('button', { name: 'Começar: Trocar o texto do botão de pagar' }).click();
    await expect(doing.getByRole('article')).toHaveCount(1);

    await doing.getByRole('button', { name: 'Concluir: Trocar o texto do botão de pagar' }).click();
    await expect(page.getByRole('status').getByText('Tarefa concluída.')).toBeVisible();
    await expect(doing.getByRole('article')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2, name: /^Concluída/ })).toBeVisible();
  });

  test('says what each connection will bring, without offering to test what is not there', async ({ page }) => {
    await page.goto(`${LOCAL}#conexoes`);
    await expect(page.getByText('Por enquanto o app funciona sozinho')).toBeVisible();
    // Azure DevOps, GitHub Copilot, Microsoft 365 and the computer's folders.
    await expect(page.getByText('Ainda não disponível')).toHaveCount(4);
    await expect(page.getByText('Vai ler as suas reuniões, para pausar a tarefa e saber quanto tempo livre você tem.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Testar' })).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2, name: 'Sistemas' })).toHaveCount(0);

    await page.goto(`${LOCAL}#ajustes`);
    await expect(page.getByText(/Seus pedidos, pendências e tarefas ficam neste computador. O app só fala com o Azure DevOps/)).toBeVisible();
    await expect(page.getByText('Pasta das tarefas')).toHaveCount(0);
  });
});
