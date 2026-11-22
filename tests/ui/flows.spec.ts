import { expect, test } from '@playwright/test';

test.describe('requests', () => {
  test('a request jotted down lands in the inbox', async ({ page }) => {
    await page.goto('/');
    const opener = page.getByRole('button', { name: 'Anotar pedido' });
    await opener.click();

    const dialog = page.getByRole('dialog', { name: 'Anotar pedido' });
    await expect(dialog.getByLabel('O que pediram')).toBeFocused();
    await dialog.getByLabel('O que pediram').fill('Trocar o texto do botão de pagar para “Pagar agora”.');
    await dialog.getByLabel('Quem pediu').fill('Paula Reis');
    await dialog.getByRole('button', { name: 'Guardar pedido' }).click();

    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('status')).toContainText('Pedido guardado na caixa de entrada.');
    await expect(opener).toBeFocused();

    await page.getByRole('navigation').getByRole('link', { name: /Caixa de entrada/ }).click();
    await expect(page.getByText('Trocar o texto do botão de pagar')).toBeVisible();
    await expect(page.getByRole('navigation').getByText('4 pedidos novos')).toBeAttached();
  });

  test('Esc closes the dialog without saving and returns focus', async ({ page }) => {
    await page.goto('/#caixa-de-entrada');
    const opener = page.getByRole('button', { name: 'Anotar pedido' });
    await opener.click();
    await page.getByLabel('O que pediram').fill('Rascunho que não deve ficar');
    await page.keyboard.press('Escape');

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(page.getByText('Rascunho que não deve ficar')).toHaveCount(0);
  });

  test('the organizer writes a card draft on request', async ({ page }) => {
    await page.goto('/#caixa-de-entrada');
    const request = page.getByRole('listitem').filter({ hasText: 'Carlos Lima' });
    await expect(request.getByText('Sugestão do Organizador')).toHaveCount(0);

    await request.getByRole('button', { name: 'Pedir ajuda para organizar' }).click();
    await expect(request.getByText('Sugestão do Organizador')).toBeVisible();
    await expect(request.getByRole('button', { name: 'Pedir ajuda para organizar' })).toHaveCount(0);
  });

  test('a request becomes a card in the right column', async ({ page }) => {
    await page.goto('/#caixa-de-entrada');
    const request = page.getByRole('listitem').filter({ hasText: 'Marina Duarte' });
    await request.getByRole('button', { name: 'Virar tarefa' }).click();

    const dialog = page.getByRole('dialog', { name: 'Virar tarefa' });
    await expect(dialog.getByLabel('Título do card')).toHaveValue('Relatório mensal de pagamentos não mostra os estornos');
    await expect(dialog.getByText('O card será criado no quadro Pagamentos, no projeto Gestão de Demandas.')).toBeVisible();
    await dialog.getByRole('button', { name: 'Criar card' }).click();

    await expect(page.getByRole('status')).toContainText('Card 5134 criado.');
    await expect(page.getByText('Marina Duarte')).toHaveCount(0);

    await page.getByRole('navigation').getByRole('link', { name: 'Tarefas' }).click();
    const todo = page.getByRole('region', { name: 'A fazer' });
    await expect(todo.getByRole('link', { name: /Relatório mensal de pagamentos/ })).toBeVisible();
  });
});

test.describe('going up', () => {
  test('a clean task passes every check and opens its pull requests', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    await page.getByRole('button', { name: 'Subir para Homologação' }).click();

    const dialog = page.getByRole('dialog', { name: 'Subir para Homologação' });
    await expect(dialog.getByText('Tudo foi enviado para o servidor.')).toBeVisible();
    await expect(dialog.getByText('A revisão está em dia.')).toBeVisible();
    await expect(dialog.getByText('A branch só tem mudanças desta tarefa.')).toBeVisible();
    await expect(dialog.getByText('Abro 2 Pull Requests:')).toBeVisible();
    await expect(dialog.getByText('homologation').first()).toBeVisible();

    await dialog.getByRole('button', { name: 'Abrir Pull Request' }).click();
    await expect(page.getByRole('status')).toContainText('Pull Request para Homologação aberto.');
    await expect(page.getByRole('list', { name: 'Caminho até produção' })).toContainText('Pull Request aberto, esperando aprovação');
  });

  test('a promotion can be booked for later instead', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    await page.getByRole('button', { name: 'Subir para Homologação' }).click();
    const dialog = page.getByRole('dialog');

    await dialog.getByText('Marcar para depois').click();
    await dialog.getByLabel('Dia e hora').fill('2030-01-15T09:30');
    await dialog.getByRole('button', { name: 'Marcar subida' }).click();

    await expect(page.getByRole('status')).toContainText('Subida marcada para 15/01 09:30.');
  });

  test('production is refused until the client approves homologation', async ({ page }) => {
    await page.goto('/#subidas');
    const booked = page.getByRole('listitem').filter({ hasText: 'Extrato em PDF' });
    await booked.getByRole('button', { name: 'Subir agora' }).click();

    const dialog = page.getByRole('dialog', { name: 'Subir para Produção' });
    await expect(dialog.getByText('O cliente ainda não aprovou em homologação.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Abrir Pull Request' })).toBeDisabled();
    await expect(dialog.getByText('Resolva os itens em vermelho para poder subir.')).toBeVisible();
  });

  test('a branch carrying someone else’s changes is called out on the task', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    await expect(page.getByText('Esta branch contém 3 alterações de outra tarefa (de Rafael Nunes).')).toBeVisible();
  });

  test('the client’s answer moves the task to "ready for production"', async ({ page }) => {
    await page.goto('/#tarefa-4467');
    await page.getByRole('button', { name: 'Cliente aprovou' }).click();

    await expect(page.getByRole('status')).toContainText('Aprovação do cliente registrada.');
    await expect(page.getByRole('list', { name: 'Caminho até produção' })).toContainText('Cliente aprovou');
    await expect(page.getByRole('button', { name: 'Subir para Produção' })).toBeVisible();
  });
});

test.describe('pipelines', () => {
  test('running a pipeline says in plain words what will happen', async ({ page }) => {
    await page.goto('/#pipeline-portal-api');
    await page.getByRole('button', { name: 'Rodar' }).click();

    const dialog = page.getByRole('dialog', { name: 'Rodar pipeline' });
    await expect(dialog.getByText('Você vai publicar o portal-api em Desenvolvimento usando a branch develop.')).toBeVisible();
    await expect(dialog.getByText('As 2 etapas seguintes não rodam.')).toBeVisible();

    await dialog.getByLabel('Até onde').selectOption({ label: 'Testar' });
    await expect(dialog.getByText('Você vai rodar o portal-api até “Testar” usando a branch develop. Nada é publicado.')).toBeVisible();

    await dialog.getByLabel('Branch').selectOption('main');
    await dialog.getByLabel('Até onde').selectOption({ label: 'Publicar em Produção' });
    await expect(dialog.getByText('Isto publica em Produção.')).toBeVisible();
  });

  test('a task waiting for its pipeline is published when the run finishes', async ({ page }) => {
    await page.goto('/#tarefa-4540');
    await page.getByRole('button', { name: 'Rodar pipeline de Desenvolvimento' }).click();

    const dialog = page.getByRole('dialog', { name: 'Rodar pipeline' });
    await expect(dialog.getByText('Você vai publicar o portal-conciliacao em Desenvolvimento usando a branch develop.')).toBeVisible();
    await dialog.getByRole('button', { name: 'Rodar' }).click();

    await expect(page.getByText('A pipeline de Desenvolvimento está rodando.')).toBeVisible();
    await expect(page.getByText('Publicado em Desenvolvimento.')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Subir para Homologação' })).toBeVisible();
  });

  test('a stage can be given a plain name', async ({ page }) => {
    await page.goto('/#pipeline-portal-web');
    await page.getByRole('button', { name: 'Editar etapas' }).click();
    await page.getByLabel('Nome simples: UnitTests').fill('Rodar os testes');
    await page.getByRole('button', { name: 'Salvar etapas' }).click();

    await expect(page.getByRole('status')).toContainText('Etapas salvas.');
    await expect(page.getByRole('rowheader', { name: 'Rodar os testes' })).toBeVisible();
  });
});

test.describe('setup', () => {
  test('a repository can change the branch its tasks start from', async ({ page }) => {
    await page.goto('/#conexoes');
    const base = page.getByLabel('Branch de origem: portal-api');
    await expect(base).toHaveValue('main');
    const row = page.getByRole('row').filter({ hasText: 'D:\\projetos\\portal\\portal-api' });
    await expect(row.getByRole('button', { name: 'Salvar' })).toBeDisabled();

    await base.fill('release');
    await row.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByRole('status')).toContainText('portal-api salvo.');
    await expect(row.getByRole('button', { name: 'Salvar' })).toBeDisabled();
  });

  test('cards, code and pipelines can each point to a different project', async ({ page }) => {
    await page.goto('/#conexoes');
    // The innermost section with that heading is the system's own card.
    const system = page.locator('section').filter({ has: page.getByRole('heading', { level: 3, name: 'Approver' }) }).last();
    await expect(system.getByLabel('Projeto').first()).toHaveValue('Gestão de Demandas');
    await expect(system.getByLabel('Quadro')).toHaveValue('Approver');
    await expect(system.getByLabel('Projeto').nth(1)).toHaveValue('Approver');
  });

  test('the chosen theme is applied and remembered', async ({ page }) => {
    await page.goto('/#ajustes');
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);

    await page.getByText('Escuro', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('radio', { name: 'Escuro' })).toBeChecked();

    await page.getByText('Automático', { exact: true }).click();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);
  });

  test('the limit of tasks at once changes what the first screen warns about', async ({ page }) => {
    await page.goto('/#ajustes');
    await page.getByRole('button', { name: 'Aumentar' }).click();
    await expect(page.locator('output')).toHaveText('4');

    await page.getByRole('navigation').getByRole('link', { name: 'Visão geral' }).click();
    await expect(page.getByText('Limite: 4')).toBeVisible();
    await expect(page.getByText('Acima do seu limite')).toHaveCount(0);
  });
});
