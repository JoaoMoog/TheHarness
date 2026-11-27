import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';

/** Pastes text the way Ctrl+V would, onto whatever `target` is. */
async function paste(target: Locator, text: string): Promise<void> {
  await target.evaluate((element, value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

const FROM_TEAMS = '[10:32] Paula Reis\nBom dia!\n[10:33] Paula Reis\nO botão de pagar precisa dizer “Pagar agora”.';

test.describe('requests', () => {
  test('typing in the box on the first screen and pressing Enter saves the request', async ({ page }) => {
    await page.goto('/');
    const box = page.getByRole('textbox', { name: 'Anotar pedido' });
    await box.fill('Incluir o CNPJ no cabeçalho do extrato.');
    await box.press('Shift+Enter');
    await box.pressSequentially('Pedido do financeiro.');
    await expect(box).toHaveValue('Incluir o CNPJ no cabeçalho do extrato.\nPedido do financeiro.');

    await box.press('Enter');
    await expect(page.getByRole('status')).toContainText('Pedido guardado na caixa de entrada.');
    // The box is empty and still in focus, ready for the next request.
    await expect(box).toHaveValue('');
    await expect(box).toBeFocused();
    await expect(page.getByRole('link', { name: /esperando virar tarefa/ })).toContainText('4 pedidos');
  });

  test('Enter on an empty box saves nothing', async ({ page }) => {
    await page.goto('/#caixa-de-entrada');
    const box = page.getByRole('textbox', { name: 'Anotar pedido' });
    await box.press('Enter');
    await page.getByRole('main').getByRole('button', { name: 'Guardar pedido' }).click();
    await expect(page.getByRole('navigation').getByText('3 pedidos novos')).toBeAttached();
    expect(await box.evaluate((element: HTMLTextAreaElement) => element.validity.valueMissing)).toBe(true);
  });

  test('a message pasted from Teams says who asked, with no field to fill in', async ({ page }) => {
    await page.goto('/#caixa-de-entrada');
    const box = page.getByRole('textbox', { name: 'Anotar pedido' });
    await box.focus();
    await paste(box, FROM_TEAMS);

    await expect(box).toHaveValue('Bom dia!\nO botão de pagar precisa dizer “Pagar agora”.');
    await expect(page.getByText('Reconheci a mensagem: quem pediu foi Paula Reis.')).toBeVisible();
    // Only the text: who asked, where it came from and the system are not asked for.
    await expect(page.getByRole('main').getByLabel('Quem pediu')).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('radio')).toHaveCount(0);

    await box.press('Enter');
    const saved = page.getByRole('listitem').filter({ hasText: 'Paula Reis' });
    await expect(saved).toContainText('O botão de pagar precisa dizer “Pagar agora”.');
    await expect(saved).toContainText('Teams');
    await expect(page.getByText('[10:32]')).toHaveCount(0);
  });

  test('pasting with no field in focus opens the window already filled in', async ({ page }) => {
    await page.goto('/#tarefas');
    await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();
    await paste(page.locator('body'), FROM_TEAMS);

    const dialog = page.getByRole('dialog', { name: 'Anotar pedido' });
    await expect(dialog.getByLabel('O que pediram')).toBeFocused();
    await expect(dialog.getByLabel('O que pediram')).toHaveValue('Bom dia!\nO botão de pagar precisa dizer “Pagar agora”.');
    await expect(dialog).toContainText('Reconheci a mensagem: quem pediu foi Paula Reis.');

    // Pasting again while the window is open goes to the field, not to a second window.
    await paste(page.locator('body'), 'outra coisa');
    await expect(page.getByRole('dialog')).toHaveCount(1);
  });

  test('the shortcut opens the window, and the text is all it asks for', async ({ page }) => {
    await page.goto('/#tarefas');
    await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();
    await page.keyboard.press('Control+Alt+a');

    const dialog = page.getByRole('dialog', { name: 'Anotar pedido' });
    await expect(dialog.getByRole('textbox')).toHaveCount(1);
    await dialog.getByLabel('O que pediram').fill('Liberar o perfil de consulta para a auditoria.');
    await dialog.getByRole('button', { name: 'Guardar pedido' }).click();

    await page.getByRole('navigation').getByRole('link', { name: /Caixa de entrada/ }).click();
    const saved = page.getByRole('listitem').filter({ hasText: 'Liberar o perfil de consulta' });
    await expect(saved).toContainText('Anotação');
  });

  test('a request jotted down lands in the inbox', async ({ page }) => {
    await page.goto('/');
    const opener = page.getByRole('button', { name: 'Anotar pedido' });
    await opener.click();

    const dialog = page.getByRole('dialog', { name: 'Anotar pedido' });
    await expect(dialog.getByLabel('O que pediram')).toBeFocused();
    await dialog.getByLabel('O que pediram').fill('Trocar o texto do botão de pagar para “Pagar agora”.');
    await dialog.getByRole('button', { name: 'Guardar pedido' }).click();

    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('status')).toContainText('Pedido guardado na caixa de entrada.');
    await expect(opener).toBeFocused();

    await page.getByRole('navigation').getByRole('link', { name: /Caixa de entrada/ }).click();
    await expect(page.getByText('Trocar o texto do botão de pagar')).toBeVisible();
    await expect(page.getByRole('navigation').getByText('4 pedidos novos')).toBeAttached();
  });

  test('a request needs nothing but its text', async ({ page }) => {
    await page.goto('/#caixa-de-entrada');
    await page.getByRole('button', { name: 'Anotar pedido' }).click();
    const dialog = page.getByRole('dialog', { name: 'Anotar pedido' });
    await dialog.getByLabel('O que pediram').fill('Ver por que o extrato demora para abrir.');
    await dialog.getByLabel('O que pediram').press('Enter');

    await expect(dialog).toHaveCount(0);
    const saved = page.getByRole('listitem').filter({ hasText: 'Ver por que o extrato demora' });
    await expect(saved).toContainText('Anotação');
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

  test('"Virar tarefa" makes the task in one click, and "Criar sem a IA" does not wait for it', async ({ page }) => {
    await page.goto('/#caixa-de-entrada');
    const request = page.getByRole('listitem').filter({ hasText: 'Reunião de alinhamento' });
    await request.getByRole('button', { name: 'Virar tarefa' }).click();
    // No window: the AI reads it, and the request says so.
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(request).toContainText('Entendendo o pedido…');
    await request.getByRole('button', { name: 'Criar sem a IA' }).click();

    const notice = page.getByRole('region', { name: 'Mensagem que você acabou de pegar' });
    await expect(notice).toContainText('Tarefa criada: Cliente pediu para exportar a lista de pagamentos pendentes em Excel');
    await expect(page.getByText('Reunião de alinhamento')).toHaveCount(0);
    await notice.getByRole('button', { name: 'Abrir tarefa' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Cliente pediu para exportar a lista de pagamentos pendentes em Excel' })).toBeVisible();
    // It says how it was written, and keeps the request it came from.
    const origin = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'Pedido original' }) });
    await expect(origin).toContainText('Tarefa escrita com regras simples, sem a IA.');
    await expect(origin).toContainText('Cliente pediu para exportar a lista de pagamentos pendentes em Excel.');
  });

  test('a task is corrected where it is, and "Não era tarefa" sends it back to the inbox', async ({ page }) => {
    await page.goto('/#caixa-de-entrada');
    await page.getByRole('listitem').filter({ hasText: 'Carlos Lima' }).getByRole('button', { name: 'Virar tarefa' }).click();
    const notice = page.getByRole('region', { name: 'Mensagem que você acabou de pegar' });
    await expect(notice).toContainText('Tarefa criada', { timeout: 10_000 });
    await notice.getByRole('button', { name: 'Abrir tarefa' }).click();

    const asked = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'O que foi pedido' }) });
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
    await expect(fix).toBeFocused();

    // Esc gives up a correction.
    await fix.click();
    await asked.getByLabel('Título').fill('rascunho');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { level: 1, name: 'Histórico de aprovações na tela do aprovador' })).toBeVisible();

    // Nothing was done with it yet: it can go back to being a request.
    await page.getByRole('button', { name: 'Não era tarefa' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Caixa de entrada' })).toBeVisible();
    await expect(page.getByRole('status')).toContainText('O pedido voltou para a Caixa de entrada.');
    await expect(page.getByRole('listitem').filter({ hasText: 'Carlos Lima' })).toContainText('Precisamos que o aprovador veja o histórico');
  });

  test('the card is ready on the task and goes to Azure with one click', async ({ page }) => {
    await page.goto('/#caixa-de-entrada');
    await page.getByRole('listitem').filter({ hasText: 'Marina Duarte' }).getByRole('button', { name: 'Virar tarefa' }).click();
    const notice = page.getByRole('region', { name: 'Mensagem que você acabou de pegar' });
    await expect(notice).toContainText('Tarefa criada', { timeout: 10_000 });
    await notice.getByRole('button', { name: 'Abrir tarefa' }).click();

    const card = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'Card no Azure' }) });
    await expect(card).toContainText('User Story no quadro Pagamentos, projeto Gestão de Demandas.');
    // Nothing went to Azure yet.
    await expect(page.getByText('Sem card ainda')).toBeVisible();
    await card.getByRole('button', { name: 'Criar card' }).click();

    await expect(page.getByRole('status')).toContainText('Card 5134 criado no Azure.');
    await expect(page.getByText('Card 5134', { exact: true })).toBeVisible();
    await expect(card).toHaveCount(0);

    await page.getByRole('navigation').getByRole('link', { name: 'Tarefas' }).click();
    const todo = page.getByRole('region', { name: 'A fazer' });
    await expect(todo.getByRole('link', { name: /Relatório mensal de pagamentos/ })).toBeVisible();
  });
});

test.describe('picking up a task', () => {
  test('from a note to a card to work, without leaving the first screen', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('textbox', { name: 'Anotar pedido' }).fill('Oi! Incluir o CNPJ no cabeçalho do extrato. É para a auditoria.');
    await page.getByRole('main').getByRole('button', { name: 'Virar tarefa' }).click();

    const notice = page.getByRole('region', { name: 'Mensagem que você acabou de pegar' });
    await expect(notice).toContainText('Tarefa criada: Incluir o CNPJ no cabeçalho do extrato', { timeout: 10_000 });
    await notice.getByRole('button', { name: 'Abrir tarefa' }).click();

    // What the AI got wrong is corrected right there.
    const asked = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'O que foi pedido' }) });
    await asked.getByRole('button', { name: 'Corrigir' }).click();
    await asked.getByText('Urgente', { exact: true }).click();
    await asked.getByRole('button', { name: 'Amanhã' }).click();
    await asked.getByLabel('Sistema').selectOption({ label: 'Approver' });
    await asked.getByRole('button', { name: 'Salvar' }).click();

    const card = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'Card no Azure' }) });
    await expect(card).toContainText('quadro Approver');
    await card.getByRole('button', { name: 'Criar card' }).click();
    await expect(page.getByRole('status')).toContainText('Card 5134 criado no Azure.');
    await page.getByRole('button', { name: 'Começar tarefa' }).click();

    const start = page.getByRole('dialog', { name: 'Começar tarefa' });
    await expect(start.getByLabel('Nome da branch')).toHaveValue('feature/5134-incluir-cnpj-cabecalho-extrato');
    await start.getByRole('checkbox', { name: /approver-api/ }).check();
    await start.getByRole('button', { name: 'Começar' }).click();

    await expect(page).toHaveURL(/#tarefa-5134$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Incluir o CNPJ no cabeçalho do extrato' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Caminho até produção' })).toContainText('Nenhuma alteração ainda');
    await expect(page.getByText('feature/5134-incluir-cnpj-cabecalho-extrato')).toBeVisible();
    await expect(page.getByText('Vence amanhã')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('a task is started from the board, with the branch the person wants', async ({ page }) => {
    await page.goto('/#tarefas');
    await page.getByRole('region', { name: 'A fazer' }).getByRole('button', { name: 'Começar: Filtro por centro de custo' }).click();

    const dialog = page.getByRole('dialog', { name: 'Começar tarefa' });
    await expect(dialog.getByText('Você já tem 4 tarefas em andamento. Seu limite é 3.')).toBeVisible();
    // The repositories the pre-validation said to change come ticked.
    await expect(dialog.getByRole('checkbox', { name: /approver-web/ })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: /approver-api/ })).toBeChecked();
    await dialog.getByRole('checkbox', { name: /approver-api/ }).uncheck();
    await expect(dialog.getByText('Crio a branch em approver-web.')).toBeVisible();

    // A name git would refuse does not get past the form.
    const branch = dialog.getByLabel('Nome da branch');
    await expect(branch).toHaveValue('feature/5133-filtro-centro-custo');
    await branch.fill('minha branch');
    await dialog.getByRole('button', { name: 'Começar' }).click();
    await expect(branch).toHaveJSProperty('validationMessage', 'Use letras, números, hífen, ponto e barra. Sem espaços.');
    await expect(dialog).toBeVisible();

    await branch.fill('bugfix/5133-filtro');
    await dialog.getByRole('button', { name: 'Começar' }).click();

    await expect(page).toHaveURL(/#tarefa-5133$/);
    await expect(page.getByRole('status')).toContainText('Tarefa iniciada.');
    await expect(page.getByText('bugfix/5133-filtro')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Abrir no VS Code' })).toBeVisible();

    await page.getByRole('navigation').getByRole('link', { name: 'Tarefas' }).click();
    await expect(page.getByRole('region', { name: 'Fazendo' }).getByRole('link', { name: 'Filtro por centro de custo' })).toBeVisible();
  });

  test('closing the start window gives focus back to the card that opened it', async ({ page }) => {
    await page.goto('/#tarefas');
    const start = page.getByRole('button', { name: 'Começar: Aviso de pagamento recusado' });
    await start.click();
    await expect(page.getByRole('dialog', { name: 'Começar tarefa' })).toContainText('Aviso de pagamento recusado');
    await page.keyboard.press('Escape');
    await expect(start).toBeFocused();
  });

  test('a card on the board opens the task wherever it is clicked', async ({ page }) => {
    await page.goto('/#tarefas');
    const card = page.getByRole('article').filter({ hasText: 'Aprovação em lote' });
    await card.click({ position: { x: 12, y: 12 } });
    await expect(page.getByRole('heading', { level: 1, name: 'Aprovação em lote' })).toBeVisible();
  });

  test('where I stopped is corrected on the task and found on the first screen; without one, the Conversa asks for it', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    const fix = page.getByRole('button', { name: 'Corrigir onde parei' });
    await fix.click();
    const note = page.getByLabel('Onde parei', { exact: true });
    await expect(note).toBeFocused();
    await expect(note).toHaveValue('Validação do valor pronta. Falta subir para homologação e avisar a Marina.');

    await note.fill('Subi para homologação. Falta avisar a Marina.');
    await note.press('Enter');
    await expect(page.getByRole('status')).toContainText('Corrigido.');
    await expect(page.getByText('“Subi para homologação. Falta avisar a Marina.”')).toBeVisible();
    await expect(fix).toBeFocused();

    // Esc gives up the change.
    await fix.click();
    await page.getByLabel('Onde parei', { exact: true }).fill('rascunho');
    await page.keyboard.press('Escape');
    await expect(page.getByText('“Subi para homologação. Falta avisar a Marina.”')).toBeVisible();
    await expect(page.getByText('rascunho')).toHaveCount(0);

    await page.getByRole('navigation').getByRole('link', { name: 'Visão geral' }).click();
    await expect(page.getByText('“Subi para homologação. Falta avisar a Marina.”')).toBeVisible();

    // A task begun without one: nothing to write here.
    await page.goto('/#tarefa-4533');
    await page.getByRole('button', { name: 'Fazer agora: Aviso de pagamento recusado' }).click();
    await expect(page.getByText('Ainda sem "onde parei". A Conversa pergunta.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Corrigir onde parei' })).toHaveCount(0);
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

    await page.getByText('Do computador', { exact: true }).click();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);
  });

  test('a shortcut is changed by pressing the new keys, and a plain key is refused', async ({ page }) => {
    await page.goto('/#ajustes');
    const change = page.getByRole('button', { name: 'Trocar: Atalho para pegar mensagem' });
    await expect(page.getByText('Ctrl + Alt + P', { exact: true })).toBeVisible();

    await change.click();
    await expect(page.getByText('Aperte a nova combinação… (Esc cancela)')).toBeVisible();
    // A letter alone would be taken away from everything else typed on this computer.
    await page.keyboard.press('m');
    await expect(page.getByText('Use Ctrl ou Alt junto com uma letra, um número ou F1 a F12.')).toBeVisible();
    await page.keyboard.press('Control+Alt+m');
    await expect(page.getByText('Ctrl + Alt + M', { exact: true })).toBeVisible();
    await expect(page.getByText('Ctrl + Alt + P', { exact: true })).toHaveCount(0);

    // Esc leaves it as it was.
    await change.click();
    await page.keyboard.press('Escape');
    await expect(page.getByText('Aperte a nova combinação')).toHaveCount(0);
    await expect(page.getByText('Ctrl + Alt + M', { exact: true })).toBeVisible();

    // The button that picks a message now says the new keys.
    await expect(page.getByRole('button', { name: 'Pegar mensagem', exact: true })).toHaveAttribute('title', 'Ctrl + Alt + M');
  });

  test('the limit of tasks at once changes what the first screen warns about', async ({ page }) => {
    await page.goto('/#ajustes');
    await page.getByRole('button', { name: 'Aumentar' }).click();
    await expect(page.locator('output')).toHaveText('4');

    await page.getByRole('navigation').getByRole('link', { name: 'Visão geral' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Fazendo' })).toBeVisible();
    await expect(page.getByText('Acima do seu limite')).toHaveCount(0);
  });
});
