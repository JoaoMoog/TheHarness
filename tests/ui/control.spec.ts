import { expect, test } from '@playwright/test';
import { gotoTasks, openMoreActions, openOneThing, openSchedule, showQuietBlocks, openAsk, openComment } from './tabs';

/** A Sala de controle: a tela inicial, com tudo numa tela só. */

test.describe('o Dashboard', () => {
  test('é a tela inicial e mostra as ações e cada parte da tela', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Dashboard/ })).toHaveAttribute('aria-current', 'page');

    const actions = page.getByRole('group', { name: 'Ações rápidas' });
    // Duas ações à vista e a busca; o resto (Agendar Subida inclusive) em "Mais ações".
    await expect(actions.getByRole('button', { name: 'Agendar Subida' })).toHaveCount(0);
    // 0.128.0: "Novo pedido ou card" mora só na barra de cima; o cabeçalho guarda "Mais ações".
    await expect(actions.getByRole('button', { name: 'Mais ações' })).toBeVisible();
    await expect(page.locator('[data-guide="capture"]')).toBeVisible();
    await expect(actions.getByRole('button', { name: 'Rodar pipeline' })).toHaveCount(0);
    await openMoreActions(page);
    const more = page.getByRole('dialog', { name: 'Mais ações' });
    for (const name of ['Agendar Subida', 'Rodar pipeline', 'Subir para homolog', 'Avisar homologação', 'PRs para revisar', 'Agentes trabalhando', 'Ver atalhos de teclado']) await expect(more.getByRole('button', { name })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(more).toHaveCount(0);

    // Os números, o Fluxo ao vivo e a Linha do tempo saíram (0.64.0): repetiam o sino e o "Agora".
    await expect(page.getByRole('list', { name: 'Os números de agora' })).toHaveCount(0);

    await showQuietBlocks(page);
    // Os indicadores no alto (0.124.0, a lista aprovada pelo João), na ordem de importância; cada um leva ao detalhe.
    await expect(page.locator('[data-kpi-row] [data-kpi]')).toHaveCount(8);
    const order = await page.locator('[data-kpi-row] [data-kpi]').evaluateAll((tiles) => tiles.map((tile) => tile.getAttribute('data-kpi')));
    expect(order).toEqual(['waiting', 'production', 'datadog', 'next', 'testing', 'failed', 'stalled', 'branches']);
    await expect(page.locator('[data-kpi="tasks"]')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Serviços no Datadog' })).toHaveCount(0);
    // O painel: o que sobe (com a semana), a homologação, o "Agora", o time, as pipelines que quebraram e as tarefas paradas.
    for (const name of ['O que sobe', 'O time', 'Agora']) {
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    }
    await expect(page.getByRole('heading', { name: /^Homologação/ })).toBeVisible();
    await expect(page.locator('[data-homolog-line]').first()).toBeVisible();
    // 0.128.0: as pipelines que quebraram não têm mais bloco (repetia o indicador); o indicador abre o modal com a lista.
    await expect(page.locator('[data-pipelines-panel]')).toHaveCount(0);
    await page.locator('[data-kpi="failed"]').click();
    await expect(page.getByRole('dialog').locator('[data-failing-pipeline]').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: /^Tarefas paradas/ })).toBeVisible();
    // O que sobe é um calendário do mês (0.126.0): semanas inteiras, de segunda a domingo, com setas para o mês ao lado.
    // 0.128.0: no Dashboard fica a semana; o mês inteiro abre no modal, por "Ver o mês".
    await expect(page.locator('[data-week-strip]')).toBeVisible();
    await page.locator('[data-month-open]').click();
    const calendar = page.getByRole('dialog').getByRole('region', { name: 'Calendário das subidas' });
    const days = await calendar.locator('[data-month-day]').count();
    expect(days % 7).toBe(0);
    expect(days).toBeGreaterThanOrEqual(28);
    await expect(calendar.locator('[data-month-day][data-today]')).toHaveCount(1);
    const month = await calendar.getAttribute('data-month');
    await calendar.getByRole('button', { name: 'Próximo mês' }).click();
    await expect(calendar).not.toHaveAttribute('data-month', month!);
    await calendar.getByRole('button', { name: 'Hoje' }).click();
    await expect(calendar).toHaveAttribute('data-month', month!);
    await page.keyboard.press('Escape');
    // O time: quem está travado vem primeiro, marcado.
    await expect(page.locator('[data-team-line]').first()).toHaveAttribute('data-stuck', 'true');
    // O custo da AWS saiu (mora em Custos).
    await expect(page.getByRole('heading', { name: 'Custo da AWS', exact: true })).toHaveCount(0);
    // Minhas tarefas saiu na 0.115.0 (as tarefas têm a tela delas); Projetos e Meu dia na 0.86.0, o Fluxo ao vivo e a Linha do tempo na 0.64.0.
    for (const name of ['Minhas tarefas', 'Fluxo ao vivo', 'Linha do tempo', 'Projetos', 'Meu dia', 'Saúde por repositório']) await expect(page.getByRole('heading', { name, exact: true })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('o Dashboard inteiro cabe numa tela, sem rolar a página: cada coluna rola por dentro (0.110.0)', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-kpi-row]')).toBeVisible();
    const main = page.getByRole('main');
    const fits = await main.evaluate((element) => element.scrollHeight <= element.clientHeight + 1);
    expect(fits).toBe(true);
    // Os indicadores, o painel dos ambientes e o "Agora" estão à vista sem rolar.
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
    // A tarefa atual, com o campo para comentar no card, mora na Sala de uma coisa por vez.
    await openOneThing(page);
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
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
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

test.describe('as tarefas em árvore', () => {
  test('cada tarefa diz o tipo do card e o sistema, dentro da Iniciativa, e o card que agrupa avisa que não fecha antes dos de dentro', async ({ page }) => {
    await page.goto('/#tarefas');
    const list = await gotoTasks(page);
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

test.describe('a árvore da tela Tarefas: recolher', () => {
  test('recolhe e expande em qualquer nível e lembra o que ficou recolhido', async ({ page }) => {
    await page.goto('/#tarefas');
    const big = await gotoTasks(page);
    const screen = page.getByRole('main');
    const story = big.getByRole('listitem').filter({ hasText: 'Erro ao gerar segunda via de boleto' });
    await expect(story).toBeVisible();
    // Recolher a Feature dos boletos (um card da pessoa com histórias dentro) esconde as histórias.
    await big.getByRole('button', { name: 'Recolher Boletos' }).click();
    await expect(story).toHaveCount(0);
    await expect(big.getByRole('button', { name: 'Expandir Boletos' })).toHaveAttribute('aria-expanded', 'false');
    // Recolher a Iniciativa esconde tudo dentro dela, até os netos; expandir tudo traz de volta.
    await big.getByRole('button', { name: 'Recolher Pagamentos instantâneos 2027' }).click();
    await expect(big.getByRole('listitem').filter({ hasText: 'Boletos' })).toHaveCount(0);
    // Enquanto algo estiver aberto, o botão recolhe tudo; com tudo recolhido, ele expande tudo.
    await screen.getByRole('button', { name: 'Recolher tudo' }).click();
    await expect(big.getByRole('button', { name: /^Recolher / })).toHaveCount(0);
    await screen.getByRole('button', { name: 'Expandir tudo' }).click();
    await expect(story).toBeVisible();
    await screen.getByRole('button', { name: 'Recolher tudo' }).click();

    // Recolhido continua recolhido ao reabrir o app.
    await page.reload();
    await expect((await gotoTasks(page)).getByRole('button', { name: /^Recolher / })).toHaveCount(0);
  });
});
