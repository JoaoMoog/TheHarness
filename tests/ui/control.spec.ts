import { expect, test } from '@playwright/test';

/** A Sala de controle: a tela inicial, com tudo numa tela só. */

test.describe('a Sala de controle', () => {
  test('é a tela inicial e mostra as ações, os números e cada parte da tela', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Sala de controle/ })).toHaveAttribute('aria-current', 'page');

    const actions = page.getByRole('group', { name: 'Ações rápidas' });
    for (const name of ['Anotar pedido', 'Check-in', 'Rodar pipeline', 'Subir para homolog', 'Agendar Subida']) await expect(actions.getByRole('button', { name })).toBeVisible();

    const stats = page.getByRole('list', { name: 'Os números de agora' });
    await expect(stats.getByRole('listitem')).toHaveCount(6);

    for (const name of ['Minhas tarefas', 'Linha do tempo', 'Fluxo ao vivo', 'Saúde por repositório', 'Para aprovar · feito pela IA', 'Projetos', 'Check-in com o Maestro']) {
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    }
    // A tarefa atual, com o "onde parei" e o campo para comentar no card.
    await expect(page.getByText('Você está em', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Comentar no card')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('a linha do tempo mostra a semana e anda para trás e para a frente', async ({ page }) => {
    await page.goto('/');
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
    await page.getByRole('button', { name: /^Precisa de você:/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Precisa de você' });
    await expect(dialog.getByRole('listitem').first()).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog).toBeHidden();
  });

  test('comentar no card manda o comentário e limpa o campo', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Comentar no card').fill('Falta validar o limite noturno com a Marina.');
    await page.getByRole('button', { name: 'Enviar' }).first().click();
    await expect(page.getByRole('status')).toContainText(/Comentário enviado ao card|Anotado no histórico da tarefa/);
    await expect(page.getByLabel('Comentar no card')).toHaveValue('');
  });

  test('agendar Subida: registra o de acordo, escolhe a hora e agenda', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('group', { name: 'Ações rápidas' }).getByRole('button', { name: 'Agendar Subida' }).click();
    let dialog = page.getByRole('dialog', { name: 'Agendar Subida' });
    await expect(dialog.getByText('O Maestro faz sozinho')).toBeVisible();
    await expect(dialog.getByText('O que sobe · aprovado em homologação')).toBeVisible();

    // Sem o de acordo, a tarefa não pode subir: o botão leva a registrar.
    await dialog.getByRole('button', { name: 'Registrar de acordo' }).first().click();
    const consent = page.getByRole('dialog', { name: 'De acordo para produção' });
    await consent.getByLabel('Nome do cliente').fill('Marina Duarte');
    await consent.getByLabel('Cole a conversa do Teams').fill('Marina: "pode subir, validei em homologação"');
    await consent.getByRole('button', { name: 'Registrar' }).click();

    await page.getByRole('group', { name: 'Ações rápidas' }).getByRole('button', { name: 'Agendar Subida' }).click();
    dialog = page.getByRole('dialog', { name: 'Agendar Subida' });
    const confirm = dialog.getByRole('button', { name: /^Agendar para / });
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(page.getByRole('status')).toContainText('Subida agendada para');
    // A próxima Subida aparece no número do alto.
    await expect(page.getByRole('button', { name: /^Próxima Subida:/ })).not.toContainText('nenhuma marcada');
  });

  test('a busca recebe ordens: "sobe o #4467 amanhã 10h" abre o agendamento', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Control+k');
    await page.getByPlaceholder(/Busque, ou mande/).fill('sobe o #4467 amanhã 10h');
    await expect(page.getByRole('option', { name: /Agendar Subida de #4467, amanhã 10:00/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Agendar Subida' })).toBeVisible();
  });

  test('rodar pipeline começa escolhendo qual', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('group', { name: 'Ações rápidas' }).getByRole('button', { name: 'Rodar pipeline' }).click();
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
