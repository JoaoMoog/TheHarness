import { expect, test } from '@playwright/test';
import { openMoreActions, openSchedule, showQuietBlocks, showTimeline, openAsk, openComment } from './tabs';

/** A Sala de controle: a tela inicial, com tudo numa tela só. */

test.describe('a Sala de controle', () => {
  test('é a tela inicial e mostra as ações, os números e cada parte da tela', async ({ page }) => {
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
    for (const name of ['Agendar Subida', 'Rodar pipeline', 'Subir para homolog', 'Avisar homologação', 'Ver atalhos de teclado']) await expect(more.getByRole('button', { name })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(more).toHaveCount(0);

    const stats = page.getByRole('list', { name: 'Os números de agora' });
    await expect(stats.getByRole('listitem')).toHaveCount(6);

    await showQuietBlocks(page);
    for (const name of ['Minhas tarefas', 'Fluxo ao vivo', 'Saúde por repositório', 'Agora', 'Projetos']) {
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    }
    // A Linha do tempo é o outro jeito de ver o Fluxo ao vivo, no mesmo bloco (0.60.0).
    await showTimeline(page);
    await expect(page.getByRole('heading', { name: 'Linha do tempo', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Fluxo ao vivo', exact: true })).toHaveCount(0);
    // A tarefa atual, com o "onde parei" e o campo para comentar no card.
    await expect(page.getByText('Você está em', { exact: true })).toBeVisible();
    // Comentar no card fica em "Mais" da tarefa (0.61.0).
    await expect(await openComment(page)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('a linha do tempo mostra a semana e anda para trás e para a frente', async ({ page }) => {
    await page.goto('/');
    await showTimeline(page);
    const timeline = page.getByRole('region', { name: 'Linha do tempo' });
    await expect(timeline.getByText(/^Hoje, \d{2}\/\d{2}$/)).toBeVisible();
    await timeline.getByRole('button', { name: 'Dia anterior' }).click();
    await expect(timeline.getByText(/^Ontem, \d{2}\/\d{2}$/)).toBeVisible();
    await timeline.getByRole('button', { name: 'Voltar para agora' }).click();
    await expect(timeline.getByText(/^Hoje, /)).toBeVisible();

    await timeline.getByText('Semana', { exact: true }).click();
    await expect(timeline.getByText(/^Esta semana · \d{2}\/\d{2} a \d{2}\/\d{2}$/)).toBeVisible();
    await expect(timeline.getByRole('button', { name: /^Pipelines: / }).first()).toBeVisible();
    await timeline.getByRole('button', { name: 'Semana anterior' }).click();
    await expect(timeline.getByText(/^Semana passada · /)).toBeVisible();
    await timeline.getByRole('button', { name: 'Próxima semana' }).click();
    await expect(timeline.getByText(/^Esta semana · /)).toBeVisible();
  });

  test('a saúde põe primeiro o que pede atenção, sem busca nem páginas quando são poucos repositórios', async ({ page }) => {
    await page.goto('/');
    const health = page.getByRole('region', { name: 'Saúde por repositório' });
    await expect(health.getByRole('row').nth(1)).toBeVisible();
    await expect(health.getByRole('searchbox')).toHaveCount(0);
    await expect(health.getByRole('button', { name: 'Próxima página' })).toHaveCount(0);
  });

  test('um número abre a lista dele numa janela por cima', async ({ page }) => {
    await page.goto('/');
    // "Precisa de você" tem o mesmo número do sino e abre a mesma caixa (0.60.0).
    const bell = await page.locator('[data-alerts-button]').first().getAttribute('aria-label');
    await page.getByRole('button', { name: /^Precisa de você/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Caixa do Maestro' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(bell).toMatch(/\d+/);
    await expect(page.getByRole('button', { name: /^Precisa de você/ })).toContainText(bell!.match(/\d+/)![0]);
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
    // A próxima Subida aparece no número do alto.
    await expect(page.getByRole('button', { name: /^Próxima Subida/ })).not.toContainText('nenhuma marcada');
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

test.describe('Minhas tarefas: recolher e ver maior', () => {
  test('recolhe e expande em qualquer nível, abre numa janela maior e lembra o que ficou recolhido', async ({ page }) => {
    await page.goto('/');
    const list = page.getByRole('list', { name: 'As outras' });
    const story = list.getByRole('listitem').filter({ hasText: 'Erro ao gerar segunda via de boleto' });
    await expect(story).toBeVisible();
    // Recolher a Feature dos boletos (um card da pessoa com histórias dentro) esconde as histórias.
    await list.getByRole('button', { name: 'Recolher Boletos' }).click();
    await expect(story).toHaveCount(0);
    await expect(list.getByRole('button', { name: 'Expandir Boletos' })).toHaveAttribute('aria-expanded', 'false');

    // A janela maior mostra a mesma árvore, com o recolhido igual.
    await page.getByRole('button', { name: 'Ver maior' }).click();
    const dialog = page.getByRole('dialog', { name: 'Minhas tarefas' });
    const big = dialog.getByRole('list', { name: 'As outras' });
    await expect(big.getByRole('button', { name: 'Expandir Boletos' })).toBeVisible();
    await expect(big.getByRole('listitem').filter({ hasText: 'Erro ao gerar segunda via de boleto' })).toHaveCount(0);
    // Recolher a Iniciativa esconde tudo dentro dela, até os netos; expandir tudo traz de volta.
    await big.getByRole('button', { name: 'Recolher Pagamentos instantâneos 2027' }).click();
    await expect(big.getByRole('listitem').filter({ hasText: 'Boletos' })).toHaveCount(0);
    // Enquanto algo estiver aberto, o botão recolhe tudo; com tudo recolhido, ele expande tudo.
    await dialog.getByRole('button', { name: 'Recolher tudo' }).click();
    await expect(big.getByRole('button', { name: /^Recolher / })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Expandir tudo' }).click();
    await expect(big.getByRole('listitem').filter({ hasText: 'Erro ao gerar segunda via de boleto' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Recolher tudo' }).click();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // Recolhido continua recolhido ao reabrir o app.
    await page.reload();
    await expect(page.getByRole('list', { name: 'As outras' }).getByRole('button', { name: /^Recolher / })).toHaveCount(0);
  });
});
