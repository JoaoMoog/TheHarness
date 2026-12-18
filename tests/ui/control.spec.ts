import { expect, test } from '@playwright/test';
import { openMoreActions, openSchedule, showQuietBlocks, openAsk, openComment } from './tabs';

/** A Sala de controle: a tela inicial, com tudo numa tela só. */

test.describe('a Sala de controle', () => {
  test('é a tela inicial e mostra as ações e cada parte da tela', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Sala/ })).toHaveAttribute('aria-current', 'page');

    const actions = page.getByRole('group', { name: 'Ações rápidas' });
    // Duas ações à vista e a busca; o resto (Agendar Subida inclusive) em "Mais ações".
    await expect(actions.getByRole('button', { name: 'Agendar Subida' })).toHaveCount(0);
    for (const name of ['Novo pedido ou card', 'Mais ações']) await expect(actions.getByRole('button', { name })).toBeVisible();
    await expect(actions.getByRole('button', { name: 'Rodar pipeline' })).toHaveCount(0);
    await openMoreActions(page);
    const more = page.getByRole('dialog', { name: 'Mais ações' });
    for (const name of ['Agendar Subida', 'Rodar pipeline', 'Subir para homolog', 'Avisar homologação', 'PRs para revisar', 'Agentes trabalhando', 'Ver atalhos de teclado']) await expect(more.getByRole('button', { name })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(more).toHaveCount(0);

    // Os números, o Fluxo ao vivo e a Linha do tempo saíram (0.64.0): repetiam o sino e o "Agora".
    await expect(page.getByRole('list', { name: 'Os números de agora' })).toHaveCount(0);

    await showQuietBlocks(page);
    // Os indicadores no alto (0.109.0): um número por coisa, cada um leva ao detalhe.
    await expect(page.locator('[data-kpi-row] [data-kpi]')).toHaveCount(6);
    for (const name of ['Minhas tarefas', 'Agora']) {
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    }
    // Projetos e Meu dia saíram na 0.86.0, como o Fluxo ao vivo e a Linha do tempo na 0.64.0.
    for (const name of ['Fluxo ao vivo', 'Linha do tempo', 'Projetos', 'Meu dia', 'Saúde por repositório']) await expect(page.getByRole('heading', { name, exact: true })).toHaveCount(0);
    // A tarefa atual, com o "onde parei" e o campo para comentar no card.
    await expect(page.getByText('Você está em', { exact: true })).toBeVisible();
    // Comentar no card fica em "Mais" da tarefa (0.61.0).
    await expect(await openComment(page)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('a Sala inteira cabe numa tela, sem rolar a página: cada coluna rola por dentro (0.110.0)', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-kpi-row]')).toBeVisible();
    const main = page.getByRole('main');
    const fits = await main.evaluate((element) => element.scrollHeight <= element.clientHeight + 1);
    expect(fits).toBe(true);
    // Os indicadores, as tarefas e o "Agora" estão à vista sem rolar.
    for (const part of ['[data-kpi-row]', '[data-room-left]', '[data-room-now]']) await expect(page.locator(part)).toBeInViewport();
  });

  test('o sino é o único número do que espera você, e abre a caixa', async ({ page }) => {
    await page.goto('/');
    const bell = page.locator('[data-alerts-button]').first();
    expect(await bell.getAttribute('aria-label')).toMatch(/\d+/);
    await expect(page.getByRole('button', { name: /^Precisa de você/ })).toHaveCount(0);
    await bell.click();
    await expect(page.getByRole('dialog', { name: 'Caixa do Maestro' })).toBeVisible();
  });

  test('comentar no card manda o comentário e limpa o campo', async ({ page }) => {
    await page.goto('/');
    await (await openComment(page)).fill('Falta validar o limite noturno com a Marina.');
    await page.getByRole('button', { name: 'Enviar' }).first().click();
    await expect(page.getByRole('status')).toContainText(/Comentário enviado ao card|Anotado no histórico da tarefa/);
    await expect(page.getByLabel('Comentar no card')).toHaveValue('');
  });

  test('agendar Subida: registra o de acordo, escolhe a hora e agenda', async ({ page }) => {
    await page.goto('/');
    await openSchedule(page);
    let dialog = page.getByRole('dialog', { name: 'Agendar Subida' });
    await expect(dialog.getByText('O Maestro faz sozinho')).toBeVisible();
    await expect(dialog.getByText('O que sobe · aprovado em homologação')).toBeVisible();

    // Sem o de acordo, a tarefa não pode subir: o botão leva a registrar.
    await dialog.getByRole('button', { name: 'Registrar de acordo' }).first().click();
    const consent = page.getByRole('dialog', { name: 'De acordo para produção' });
    await consent.getByLabel('Nome do cliente').fill('Marina Duarte');
    await consent.getByLabel('Cole a conversa do Teams').fill('Marina: "pode subir, validei em homologação"');
    await consent.getByRole('button', { name: 'Registrar' }).click();

    await openSchedule(page);
    dialog = page.getByRole('dialog', { name: 'Agendar Subida' });
    const confirm = dialog.getByRole('button', { name: /^Agendar para / });
    await expect(confirm).toBeEnabled();
    // A branch de destino se escolhe ali: produção por padrão, ou outra escrita na hora.
    const target = dialog.getByRole('group', { name: 'Sobe para' });
    await expect(target.getByRole('radio', { name: 'Produção' })).toBeChecked();
    await expect(dialog).toContainText('Leva as tarefas para main');
    await target.getByText('Outra').click();
    await expect(confirm).toBeDisabled();
    await target.getByText('Produção').click();
    await confirm.click();
    await expect(page.getByRole('status')).toContainText('Subida agendada para');
    // A próxima Subida aparece em "Mais ações" (0.64.0).
    await openMoreActions(page);
    await expect(page.getByRole('dialog', { name: 'Mais ações' }).getByRole('button', { name: /^Próxima Subida/ })).toBeVisible();
  });

  test('a busca recebe ordens: "sobe o #4467 amanhã 10h" abre o agendamento', async ({ page }) => {
    await page.goto('/');
    // O atalho só vale com a Sala na tela: antes disso, a tecla se perde.
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await (await openAsk(page)).fill('sobe o #4467 amanhã 10h');
    await expect(page.getByRole('option', { name: /Agendar Subida de #4467, amanhã 10:00/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Agendar Subida' })).toBeVisible();
  });

  test('rodar pipeline começa escolhendo qual', async ({ page }) => {
    await page.goto('/');
    await openMoreActions(page);
    await page.getByRole('dialog', { name: 'Mais ações' }).getByRole('button', { name: 'Rodar pipeline' }).click();
    const dialog = page.getByRole('dialog', { name: 'Rodar pipeline' });
    await dialog.getByRole('button', { name: /^Rodar pipeline: / }).first().click();
    await expect(page.getByRole('dialog').getByRole('heading').first()).toBeVisible();
  });

  test('tem o tema claro também, pelo botão do cabeçalho', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Usar tema claro' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(background).toBe('rgb(250, 250, 250)');
  });
});

test.describe('Minhas tarefas em árvore', () => {
  test('cada tarefa diz o tipo do card e o sistema, dentro da Iniciativa, e o card que agrupa avisa que não fecha antes dos de dentro', async ({ page }) => {
    await page.goto('/');
    const list = page.getByRole('list', { name: 'As outras' });
    // A Iniciativa aparece uma vez só, como cabeçalho, com quantas tarefas da pessoa tem dentro.
    const initiative = list.getByRole('listitem', { name: /^Initiative Pagamentos instantâneos 2027/ });
    await expect(initiative).toHaveCount(1);
    await expect(initiative).toContainText('tarefas suas dentro');
    // O tipo vem com o nome que o Azure dá, e a linha diz de que sistema é.
    const story = list.getByRole('listitem').filter({ hasText: 'Erro ao gerar segunda via de boleto' });
    await expect(story).toContainText('User Story');
    await expect(story).toContainText('Portal de Pagamentos MM');
    // A Feature dos boletos é da pessoa e tem histórias dentro: não dá para fechar antes delas.
    const feature = list.getByRole('listitem').filter({ hasText: '#3260 Boletos' });
    await expect(feature).toContainText('Feature');
    await expect(feature).toContainText('feche depois: 3 abertos dentro');
    await expect(feature.getByRole('button', { name: 'Abrir: Boletos' })).toBeVisible();
    // Uma história com tarefas de colegas ainda abertas avisa também.
    await expect(list.getByRole('listitem').filter({ hasText: 'Aprovação em lote' })).toContainText('feche depois: 2 abertos dentro');
  });
});

test.describe('Minhas tarefas: recolher e ver todas', () => {
  test('recolhe e expande em qualquer nível, abre a tela Tarefas e lembra o que ficou recolhido', async ({ page }) => {
    await page.goto('/');
    const list = page.getByRole('list', { name: 'As outras' });
    const story = list.getByRole('listitem').filter({ hasText: 'Erro ao gerar segunda via de boleto' });
    await expect(story).toBeVisible();
    // Recolher a Feature dos boletos (um card da pessoa com histórias dentro) esconde as histórias.
    await list.getByRole('button', { name: 'Recolher Boletos' }).click();
    await expect(story).toHaveCount(0);
    await expect(list.getByRole('button', { name: 'Expandir Boletos' })).toHaveAttribute('aria-expanded', 'false');

    // A tela Tarefas mostra a mesma árvore, com o recolhido igual.
    await page.getByRole('link', { name: 'Ver todas' }).click();
    const screen = page.getByRole('main');
    const big = screen.getByRole('list', { name: 'Lista de tarefas' });
    await expect(big.getByRole('button', { name: 'Expandir Boletos' })).toBeVisible();
    await expect(big.getByRole('listitem').filter({ hasText: 'Erro ao gerar segunda via de boleto' })).toHaveCount(0);
    // Recolher a Iniciativa esconde tudo dentro dela, até os netos; expandir tudo traz de volta.
    await big.getByRole('button', { name: 'Recolher Pagamentos instantâneos 2027' }).click();
    await expect(big.getByRole('listitem').filter({ hasText: 'Boletos' })).toHaveCount(0);
    // Enquanto algo estiver aberto, o botão recolhe tudo; com tudo recolhido, ele expande tudo.
    await screen.getByRole('button', { name: 'Recolher tudo' }).click();
    await expect(big.getByRole('button', { name: /^Recolher / })).toHaveCount(0);
    await screen.getByRole('button', { name: 'Expandir tudo' }).click();
    await expect(big.getByRole('listitem').filter({ hasText: 'Erro ao gerar segunda via de boleto' })).toBeVisible();
    await screen.getByRole('button', { name: 'Recolher tudo' }).click();
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Sala/ }).click();

    // Recolhido continua recolhido ao reabrir o app.
    await page.reload();
    await expect(page.getByRole('list', { name: 'As outras' }).getByRole('button', { name: /^Recolher / })).toHaveCount(0);
  });
});
