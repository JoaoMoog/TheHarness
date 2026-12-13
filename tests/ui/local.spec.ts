import { expect, test } from '@playwright/test';
import { openTab } from './tabs';
import type { Page } from '@playwright/test';

/**
 * O app de verdade sem nada conectado: as mesmas telas, respondidas pelo motor
 * em vez dos dados de exemplo (aqui com a memória como armazenamento). Só é
 * oferecido o que funciona neste computador sozinho.
 */

const LOCAL = '/?dados=locais';

const section = (page: Page, title: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: title, exact: true }) });

/** Escreve um pedido na caixa da primeira tela e o guarda. */
async function note(page: Page, text: string): Promise<void> {
  const box = page.getByRole('main').getByRole('textbox', { name: 'Anotar um pedido' });
  await box.fill(text);
  await box.press('Enter');
  await expect(box).toHaveValue('');
}

/** Uma linha da lista de "Minhas tarefas" na Sala: uma tarefa ou um pedido solto. */
const row = (page: Page, text: string) => page.getByRole('list', { name: 'As outras' }).getByRole('listitem').filter({ hasText: text });
/** Abre um pedido solto na janela dele. */
async function openRequest(page: Page, text: string) {
  await row(page, text).getByRole('button').first().click();
  return page.getByRole('dialog', { name: 'Pedidos soltos' });
}
const current = (page: Page) => page.getByRole('region', { name: /^Você está em: / });

test.describe('o app sem nada conectado', () => {
  test('abre vazio, como o app da própria pessoa, e só oferece o que funciona neste computador', async ({ page }) => {
    await page.goto(LOCAL);
    // A primeira tela é a Sala de controle, também sem nada conectado.
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();

    // Nenhum dado inventado, e nenhum aviso dizendo que há.
    await expect(page.getByText('Dados de exemplo')).toHaveCount(0);
    // O que precisa da pessoa fica em cada tarefa: não há lista à parte dizendo que não há nada.
    await expect(page.getByRole('heading', { level: 2, name: 'Precisa de você' })).toHaveCount(0);

    // Lugares que precisam de conexão não estão no menu, e os endereços deles levam ao início.
    const menu = page.getByRole('navigation', { name: 'Lugares do app' });
    // Aprender (em Inteligência) funciona só com as tarefas deste computador.
    await expect(menu.getByRole('link')).toHaveText(['Sala', 'Inteligência', 'Ajustes']);
    await page.goto(`${LOCAL}#subidas`);
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await expect(page).toHaveURL(/#sala$/);

    // Nada pergunta sobre sistemas enquanto não houver nenhum.
    await expect(page.getByLabel('Mostrar tarefas de')).toHaveCount(0);
  });

  test('um pedido vira tarefa com um clique, que é começada e concluída à mão, com a pendência dela', async ({ page }) => {
    await page.goto(LOCAL);
    await note(page, 'No extrato em PDF, o total precisa vir em negrito.');
    await note(page, 'E a data de emissão no rodapé.');
    // Os pedidos ficam na lista de "Minhas tarefas", na mesma tela.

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

    // Começada pela lista: sem nada conectado, nenhuma janela pergunta sobre repositórios.
    // O "Agora" também sugere começar esta tarefa: aqui, o botão é o da lista.
    await page.getByRole('region', { name: 'Minhas tarefas' }).getByRole('button', { name: 'Começar: No extrato em PDF, o total precisa vir em negrito' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('status').getByText('Tarefa iniciada.')).toBeVisible();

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
    await expect(page.getByRole('tab')).toHaveText(['Resumo', 'Agentes', /^Qualidade/, /^Detalhes/, 'Custo e histórico']);
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Onde parei', 'Andamento']);
    await openTab(page, 'Detalhes');
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Pendências', 'O que foi pedido', 'Pedido original']);
    await expect(section(page, 'Pendências').getByRole('checkbox', { name: 'E a data de emissão no rodapé.' })).toBeVisible();
    await openTab(page, 'Custo e histórico');
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Histórico']);
    await openTab(page, 'Resumo');
    const progress = page.getByRole('group', { name: 'Andamento' });
    await expect(progress.getByRole('radio', { name: 'Fazendo' })).toBeChecked();

    // Concluir com algo ainda pendente é permitido, e avisado.
    // A escolha é feita no rótulo; o botão de opção em si só está lá para o teclado e para os leitores de tela.
    await progress.getByText('Concluída', { exact: true }).click();
    await expect(page.getByRole('status').getByText('Tarefa concluída. Ainda há 1 pendência aberta nela.')).toBeVisible();
    await openTab(page, 'Custo e histórico');
    await expect(page.getByText('Movida para “Concluída”.')).toBeVisible();

    // E desfeito, se foi engano.
    await openTab(page, 'Resumo');
    await progress.getByText('Fazendo', { exact: true }).click();
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Sala/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await expect(page.getByRole('main')).toContainText('No extrato em PDF, o total precisa vir em negrito');
  });

  test('uma tarefa esperando na lista começa e termina com um clique cada', async ({ page }) => {
    await page.goto(LOCAL);
    await note(page, 'Trocar o texto do botão de pagar.');
    await (await openRequest(page, 'Trocar o texto do botão de pagar')).getByRole('button', { name: 'Virar tarefa' }).click();
    await expect(page.getByRole('region', { name: 'Pedido que você acabou de anotar' })).toContainText('Tarefa criada');

    // O "Agora" também sugere começar esta tarefa: aqui, o botão é o da lista.
    await page.getByRole('region', { name: 'Minhas tarefas' }).getByRole('button', { name: 'Começar: Trocar o texto do botão de pagar' }).click();
    await expect(current(page)).toContainText('Trocar o texto do botão de pagar');

    await current(page).getByRole('button', { name: 'Concluir: Trocar o texto do botão de pagar' }).click();
    await expect(page.getByRole('status').getByText('Tarefa concluída.')).toBeVisible();
    await expect(current(page)).toHaveCount(0);
    await expect(row(page, 'Trocar o texto do botão de pagar')).toHaveCount(0);
  });

  test('diz o que cada conexão vai trazer, sem oferecer testar o que não está lá', async ({ page }) => {
    await page.goto(`${LOCAL}#conexoes`);
    await expect(page.getByText('Por enquanto o app funciona sozinho')).toBeVisible();
    // Azure DevOps, GitHub Copilot, AWS Bedrock, Microsoft 365, as pastas do computador e o Datadog.
    await expect(page.getByText('Ainda não disponível')).toHaveCount(6);
    await expect(page.getByText('Vai ler as suas reuniões, para pausar a tarefa e saber quanto tempo livre você tem.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Testar' })).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2, name: 'Sistemas' })).toHaveCount(0);

    await page.goto(`${LOCAL}#ajustes`);
    await expect(page.getByText(/Seus pedidos, pendências e tarefas ficam neste computador. O app só fala com o Azure DevOps/)).toBeVisible();
    await expect(page.getByText('Pasta das tarefas')).toHaveCount(0);
  });
});
