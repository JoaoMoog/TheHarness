import { expect, test } from '@playwright/test';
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
  const box = page.getByRole('main').getByRole('textbox', { name: 'Anotar pedido' });
  await box.fill(text);
  await box.press('Enter');
  await expect(box).toHaveValue('');
}

test.describe('o app sem nada conectado', () => {
  test('abre vazio, como o app da própria pessoa, e só oferece o que funciona neste computador', async ({ page }) => {
    await page.goto(LOCAL);
    await expect(page.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();

    // Nenhum dado inventado, e nenhum aviso dizendo que há.
    await expect(page.getByText('Dados de exemplo')).toHaveCount(0);
    await expect(page.getByText('Nada precisando de você agora.')).toBeVisible();
    await expect(page.getByText('Tudo guardado neste computador')).toBeVisible();

    // Lugares que precisam de conexão não estão no menu, e os endereços deles levam ao início.
    const menu = page.getByRole('navigation', { name: 'Lugares do app' });
    await expect(menu.getByRole('link')).toHaveText(['Visão geral', 'Tarefas', 'Caixa de entrada', 'Conexões', 'Ajustes']);
    await page.goto(`${LOCAL}#subidas`);
    await expect(page.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible();
    await expect(page).toHaveURL(/#visao-geral$/);

    // Nada pergunta sobre sistemas enquanto não houver nenhum.
    await expect(page.getByLabel('Mostrar tarefas de')).toHaveCount(0);
    await expect(page.getByRole('main').getByText('Sistema')).toHaveCount(0);
  });

  test('um pedido vira tarefa com um clique, que é começada e concluída à mão, com a pendência dela', async ({ page }) => {
    await page.goto(LOCAL);
    await note(page, 'No extrato em PDF, o total precisa vir em negrito.');
    await note(page, 'E a data de emissão no rodapé.');
    await page.getByRole('link', { name: '2 pedidos esperando virar tarefa' }).click();

    // Nada aqui oferece a IA: não há nenhuma conectada.
    await expect(page.getByText(/créditos/)).toHaveCount(0);

    // O primeiro pedido vira tarefa na hora, escrita com regras simples: nenhuma janela pergunta nada.
    await page.getByRole('listitem').filter({ hasText: 'total precisa vir em negrito' }).getByRole('button', { name: 'Virar tarefa' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const notice = page.getByRole('region', { name: 'Mensagem que você acabou de pegar' });
    await expect(notice).toContainText('Tarefa criada: No extrato em PDF, o total precisa vir em negrito');
    await notice.getByRole('button', { name: 'Fechar' }).click();

    // O segundo é pendência dessa tarefa.
    await page.getByRole('button', { name: 'É pendência de…' }).click();
    await page.getByRole('dialog', { name: 'É pendência de qual tarefa?' }).getByRole('button').filter({ hasText: 'total precisa vir em negrito' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Nenhum pedido esperando' })).toBeVisible();

    // Começada pelo quadro: sem nada conectado, nenhuma janela pergunta sobre repositórios.
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Tarefas' }).click();
    await page.getByRole('button', { name: 'Começar: No extrato em PDF, o total precisa vir em negrito' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('status').getByText('Tarefa iniciada.')).toBeVisible();

    // O quadro tem as duas colunas em que uma tarefa pode estar sem pipelines, e o card diz o que está pendente.
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['A fazer', 'Fazendo']);
    const card = page.getByRole('article').filter({ hasText: 'total precisa vir em negrito' });
    await expect(card).toContainText('1 pendência');
    await expect(card.getByRole('button', { name: /^Concluir/ })).toBeVisible();

    // Na tela da tarefa: sem caminho até produção, sem card, sem repositórios; a pessoa diz em que pé ela está.
    await card.getByRole('link').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('No extrato em PDF, o total precisa vir em negrito');
    await expect(page.getByText('Caminho até produção')).toHaveCount(0);
    await expect(page.getByText('Sem card ainda')).toHaveCount(0);
    // Com a origem dela: o pedido, como foi escrito.
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Onde parei', 'Andamento', 'Pendências', 'O que foi pedido', 'Pedido original', 'Histórico']);
    const progress = page.getByRole('group', { name: 'Andamento' });
    await expect(progress.getByRole('radio', { name: 'Fazendo' })).toBeChecked();

    // Concluir com algo ainda pendente é permitido, e avisado.
    // A escolha é feita no rótulo; o botão de opção em si só está lá para o teclado e para os leitores de tela.
    await progress.getByText('Concluída', { exact: true }).click();
    await expect(page.getByRole('status').getByText('Tarefa concluída. Ainda há 1 pendência aberta nela.')).toBeVisible();
    await expect(page.getByText('Movida para “Concluída”.')).toBeVisible();

    // E desfeito, se foi engano.
    await progress.getByText('Fazendo', { exact: true }).click();
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Visão geral' }).click();
    await expect(section(page, 'Fazendo').getByRole('heading', { level: 3 })).toHaveText(['No extrato em PDF, o total precisa vir em negrito']);
    await expect(section(page, 'Pendências').getByRole('checkbox', { name: 'E a data de emissão no rodapé.' })).toBeVisible();
  });

  test('uma tarefa esperando no quadro começa e termina com um clique cada', async ({ page }) => {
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

  test('diz o que cada conexão vai trazer, sem oferecer testar o que não está lá', async ({ page }) => {
    await page.goto(`${LOCAL}#conexoes`);
    await expect(page.getByText('Por enquanto o app funciona sozinho')).toBeVisible();
    // Azure DevOps, GitHub Copilot, AWS Bedrock, Microsoft 365 e as pastas do computador.
    await expect(page.getByText('Ainda não disponível')).toHaveCount(5);
    await expect(page.getByText('Vai ler as suas reuniões, para pausar a tarefa e saber quanto tempo livre você tem.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Testar' })).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2, name: 'Sistemas' })).toHaveCount(0);

    await page.goto(`${LOCAL}#ajustes`);
    await expect(page.getByText(/Seus pedidos, pendências e tarefas ficam neste computador. O app só fala com o Azure DevOps/)).toBeVisible();
    await expect(page.getByText('Pasta das tarefas')).toHaveCount(0);
  });
});
