import { expect, test } from '@playwright/test';
import { gotoTasks, openConnection, openNote, openTab, openTaskMore } from './tabs';
import type { Page } from '@playwright/test';

/**
 * O app de verdade sem nada conectado: as mesmas telas, respondidas pelo motor
 * em vez dos dados de exemplo (aqui com a memória como armazenamento). Só é
 * oferecido o que funciona neste computador sozinho.
 */

const LOCAL = '/?dados=locais';

const section = (page: Page, title: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: title, exact: true }) });

/** Escreve um pedido em "Novo pedido ou card" e o guarda. */
async function note(page: Page, text: string): Promise<void> {
  const box = await openNote(page);
  await box.fill(text);
  await box.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** Uma linha da tela Tarefas (Minhas tarefas saiu da Sala na 0.115.0): uma tarefa ou um pedido solto. */
const row = (page: Page, text: string) =>
  page.getByRole('list', { name: /^(Lista de tarefas|Pedidos ainda sem tarefa)$/ }).getByRole('listitem').filter({ hasText: text });
/** Abre um pedido solto na janela dele. */
async function openRequest(page: Page, text: string) {
  await gotoTasks(page, 'requests');
  await row(page, text).getByRole('button').first().click();
  return page.getByRole('dialog', { name: 'Pedidos soltos' });
}
const current = (page: Page) => page.getByRole('region', { name: /^Você está em: / });

test.describe('o app sem nada conectado', () => {
  test('abre vazio, como o app da própria pessoa, e só oferece o que funciona neste computador', async ({ page }) => {
    await page.goto(LOCAL);
    // A primeira tela é a Sala de controle, também sem nada conectado.
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

    // Nenhum dado inventado, e nenhum aviso dizendo que há.
    await expect(page.getByText('Dados de exemplo')).toHaveCount(0);
    // O que precisa da pessoa fica em cada tarefa: não há lista à parte dizendo que não há nada.
    await expect(page.getByRole('heading', { level: 2, name: 'Precisa de você' })).toHaveCount(0);

    // Lugares que precisam de conexão não estão no menu, e os endereços deles levam ao início.
    const menu = page.getByRole('navigation', { name: 'Lugares do app' });
    // Aprender (em Inteligência) funciona só com as tarefas deste computador.
    await expect(menu.getByRole('link')).toHaveText(['Dashboard', 'Tarefas', 'Inteligência', 'Ajustes']);
    await page.goto(`${LOCAL}#subidas`);
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await expect(page).toHaveURL(/#sala$/);

    // Nada pergunta sobre sistemas enquanto não houver nenhum.
    await expect(page.getByLabel('Mostrar tarefas de')).toHaveCount(0);
  });

  test('um pedido vira tarefa com um clique, que é começada e concluída à mão, com a pendência dela', async ({ page }) => {
    await page.goto(LOCAL);
    await note(page, 'No extrato em PDF, o total precisa vir em negrito.');
    await note(page, 'E a data de emissão no rodapé.');
    // Os pedidos ficam na tela Tarefas, no lugar deles.

    // Nada aqui oferece a IA: não há nenhuma conectada.
    await expect(page.getByText(/créditos/)).toHaveCount(0);

    // O primeiro pedido vira tarefa na hora, escrita com regras simples: nenhuma outra janela pergunta nada.
    await (await openRequest(page, 'total precisa vir em negrito')).getByRole('button', { name: 'Virar tarefa' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const notice = page.getByRole('region', { name: 'Pedido que você acabou de anotar' });
    await expect(notice).toContainText('Tarefa criada: No extrato em PDF, o total precisa vir em negrito');
    await notice.getByRole('button', { name: 'Fechar' }).click();

    // O segundo é pendência dessa tarefa.
    await (await openRequest(page, 'data de emissão no rodapé')).getByRole('button', { name: 'É pendência de…' }).click();
    await page.getByRole('dialog', { name: 'É pendência de qual tarefa?' }).getByRole('button').filter({ hasText: 'total precisa vir em negrito' }).click();
    await expect(row(page, 'data de emissão no rodapé')).toHaveCount(0);

    // Começada pela lista da tela Tarefas: sem nada conectado, nenhuma janela pergunta sobre repositórios.
    await (await gotoTasks(page)).getByRole('button', { name: 'Começar: No extrato em PDF, o total precisa vir em negrito' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('status').getByText('Tarefa iniciada.')).toBeVisible();
    // Sem conexão, a Sala é a tarefa atual e as de hoje.
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Dashboard/ }).click();

    // Ela vira a tarefa atual, que diz o que está pendente e pode ser concluída à mão.
    await expect(current(page)).toContainText('No extrato em PDF, o total precisa vir em negrito');
    await expect(current(page)).toContainText('1 pendência');
    await expect(current(page).getByRole('button', { name: /^Concluir/ })).toBeVisible();

    // Na tela da tarefa: sem caminho até produção, sem card, sem repositórios; a pessoa diz em que pé ela está.
    await current(page).getByRole('link', { name: /No extrato em PDF/ }).first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('No extrato em PDF, o total precisa vir em negrito');
    await expect(page.getByText('Caminho até produção')).toHaveCount(0);
    await expect(page.getByText('Sem card ainda')).toHaveCount(0);
    // Com a origem dela: o pedido, como foi escrito.
    await expect(page.getByRole('tab')).toHaveText(['Resumo', /^Agentes e qualidade/, /^Detalhes/]);
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Onde parei', 'Andamento']);
    await openTab(page, 'Detalhes');
    // O que era a aba "Custo e histórico" mora nos Detalhes (18/12).
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Pendências', 'O que foi pedido', 'Pedido original', 'Histórico']);
    await expect(section(page, 'Pendências').getByRole('checkbox', { name: 'E a data de emissão no rodapé.' })).toBeVisible();
    await openTab(page, 'Resumo');
    const progress = page.getByRole('group', { name: 'Andamento' });
    await expect(progress.getByRole('radio', { name: 'Fazendo' })).toBeChecked();

    // Concluir com algo ainda pendente é permitido, e avisado.
    // A escolha é feita no rótulo; o botão de opção em si só está lá para o teclado e para os leitores de tela.
    await progress.getByText('Concluída', { exact: true }).click();
    await expect(page.getByRole('status').getByText('Tarefa concluída. Ainda há 1 pendência aberta nela.')).toBeVisible();
    await openTab(page, 'Detalhes');
    await expect(page.getByText('Movida para “Concluída”.')).toBeVisible();

    // E desfeito, se foi engano.
    await openTab(page, 'Resumo');
    await progress.getByText('Fazendo', { exact: true }).click();
    await expect(await gotoTasks(page)).toContainText('No extrato em PDF, o total precisa vir em negrito');
  });

  test('uma tarefa é corrigida onde está, e "Não era tarefa" a manda de volta para os pedidos', async ({ page }) => {
    await page.goto(LOCAL);
    await note(page, 'Precisamos que o aprovador veja o histórico de aprovações.');
    await (await openRequest(page, 'aprovador veja o histórico')).getByRole('button', { name: 'Virar tarefa' }).click();
    const notice = page.getByRole('region', { name: 'Pedido que você acabou de anotar' });
    await expect(notice).toContainText('Tarefa criada', { timeout: 10_000 });
    await notice.getByRole('button', { name: 'Abrir tarefa' }).click();

    await openTab(page, 'Detalhes');
    const asked = section(page, 'O que foi pedido');
    const fix = asked.getByRole('button', { name: 'Corrigir' });
    await fix.click();
    const title = asked.getByLabel('Título');
    await expect(title).toBeFocused();
    await title.fill('Histórico de aprovações na tela do aprovador');
    await asked.getByText('Urgente', { exact: true }).click();
    await asked.getByRole('button', { name: 'Amanhã' }).click();
    await asked.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Histórico de aprovações na tela do aprovador' })).toBeVisible();
    await expect(page.getByText('Vence amanhã')).toBeVisible();

    // Esc desiste de uma correção.
    await fix.click();
    await asked.getByLabel('Título').fill('rascunho');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { level: 1, name: 'Histórico de aprovações na tela do aprovador' })).toBeVisible();

    // Nada foi feito com ela ainda: ela pode voltar a ser um pedido.
    await page.getByRole('button', { name: 'Não era tarefa' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await expect(page.getByRole('status')).toContainText('O pedido voltou para os Pedidos.');
    // Volta com o que a tarefa dizia (o título corrigido).
    await gotoTasks(page, 'requests');
    await expect(row(page, 'Histórico de aprovações na tela do aprovador')).toBeVisible();
  });

  test('sem o Azure, excluir tira a tarefa do Maestro: não há card para perguntar', async ({ page }) => {
    await page.goto(LOCAL);
    await note(page, 'Ajustar a margem do recibo.');
    await (await openRequest(page, 'margem do recibo')).getByRole('button', { name: 'Virar tarefa' }).click();
    const notice = page.getByRole('region', { name: 'Pedido que você acabou de anotar' });
    await notice.getByRole('button', { name: 'Abrir tarefa' }).click();
    // Sem o Azure não há "Só no Maestro": é onde a tarefa mora.
    await expect(page.getByText('Só no Maestro')).toHaveCount(0);
    await openTaskMore(page);
    await page.getByRole('button', { name: 'Excluir tarefa' }).click();
    const dialog = page.getByRole('dialog', { name: 'Excluir esta tarefa?' });
    await expect(dialog.getByRole('radio')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Excluir', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await gotoTasks(page);
    await expect(row(page, 'margem do recibo')).toHaveCount(0);
  });

  test('uma tarefa esperando na lista começa e termina com um clique cada', async ({ page }) => {
    await page.goto(LOCAL);
    await note(page, 'Trocar o texto do botão de pagar.');
    await (await openRequest(page, 'Trocar o texto do botão de pagar')).getByRole('button', { name: 'Virar tarefa' }).click();
    await expect(page.getByRole('region', { name: 'Pedido que você acabou de anotar' })).toContainText('Tarefa criada');

    await (await gotoTasks(page)).getByRole('button', { name: 'Começar: Trocar o texto do botão de pagar' }).click();
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Dashboard/ }).click();
    await expect(current(page)).toContainText('Trocar o texto do botão de pagar');

    await current(page).getByRole('button', { name: 'Concluir: Trocar o texto do botão de pagar' }).click();
    await expect(page.getByRole('status').getByText('Tarefa concluída.')).toBeVisible();
    await expect(current(page)).toHaveCount(0);
    await gotoTasks(page);
    await expect(row(page, 'Trocar o texto do botão de pagar')).toHaveCount(0);
  });

  test('diz o que cada conexão vai trazer, sem oferecer testar o que não está lá', async ({ page }) => {
    await page.goto(`${LOCAL}#conexoes`);
    // 0.128.0: a frase de baixo do título mora no "?" do título.
    await page.getByRole('main').locator('[data-help="connections"]').first().click();
    await expect(page.locator('[data-help-note]')).toContainText('Por enquanto o app funciona sozinho');
    await page.keyboard.press('Escape');
    // Azure DevOps, GitHub Copilot, AWS, Microsoft 365, as pastas do computador e o Datadog.
    await expect(page.locator('[data-connection-tile][data-status="unavailable"]')).toHaveCount(6);
    const calendar = await openConnection(page, 'Microsoft 365');
    await expect(calendar.getByText('Vai ler as suas reuniões, para pausar a tarefa e saber quanto tempo livre você tem.')).toBeVisible();
    await expect(calendar.getByText('Ainda não disponível')).toBeVisible();
    await expect(calendar.getByRole('button', { name: 'Testar' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { level: 2, name: 'Sistemas' })).toHaveCount(0);

    await page.goto(`${LOCAL}#ajustes`);
    await expect(page.getByText(/Seus pedidos, pendências e tarefas ficam neste computador. O app só fala com o Azure DevOps/)).toBeVisible();
    await expect(page.getByText('Pasta das tarefas')).toHaveCount(0);
  });
});
