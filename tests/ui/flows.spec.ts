import { expect, test } from '@playwright/test';
import { gotoTasks, openMyTasks, openNote, openTab, openTaskMore, passSwitch, showMoreOptions, taskDetail } from './tabs';
import type { Locator, Page } from '@playwright/test';

/** Um dia daqui a `days` dias (ou o primeiro com aquele dia da semana, 0 = domingo), em Brasília: "2026-12-12" e "12/12". */
function daysAhead(days: number, weekday?: number): { day: string; short: string } {
  const zoned = (at: Date): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(at);
  let at = new Date(Date.now() + days * 86_400_000);
  while (weekday !== undefined && new Date(`${zoned(at)}T12:00:00Z`).getUTCDay() !== weekday) at = new Date(at.getTime() + 86_400_000);
  const day = zoned(at);
  return { day, short: `${day.slice(8, 10)}/${day.slice(5, 7)}` };
}

/** Cola texto do jeito que o Ctrl+V faria, no que quer que `target` seja. */
async function paste(target: Locator, text: string): Promise<void> {
  await target.evaluate((element, value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

/** A lista das tarefas na tela Tarefas (Minhas tarefas saiu da Sala na 0.115.0): as tarefas, em árvore. */
const myList = (page: Page): Locator => page.getByRole('list', { name: 'Lista de tarefas' });
/** Os pedidos ainda sem tarefa, no lugar deles na tela Tarefas. */
const requestList = (page: Page): Locator => page.getByRole('list', { name: 'Pedidos ainda sem tarefa' });
/** Um pedido solto, achado pelo texto como foi escrito (a linha mostra o título que a IA sugeriu, quando há). */
const requestRow = (page: Page, text: string): Locator =>
  requestList(page).getByRole('listitem').filter({ has: page.getByRole('button', { name: new RegExp(`^Criar card no Azure: .*${text}`) }) });
/** Abre um pedido solto na janela dele, com tudo o que dá para fazer com ele. */
async function openRequest(page: Page, text: string): Promise<Locator> {
  await gotoTasks(page, 'requests');
  await requestRow(page, text).getByRole('button').first().click();
  return page.getByRole('dialog', { name: 'Pedidos soltos' });
}

const FROM_TEAMS = '[10:32] Paula Reis\nBom dia!\n[10:33] Paula Reis\nO botão de pagar precisa dizer “Pagar agora”.';

test.describe('pedidos', () => {
  test('digitar em "Novo pedido ou card" e apertar Enter guarda o pedido', async ({ page }) => {
    await page.goto('/#sala');
    const box = await openNote(page);
    await box.fill('Incluir o CNPJ no cabeçalho do extrato.');
    await box.press('Shift+Enter');
    await box.pressSequentially('Pedido do financeiro.');
    await expect(box).toHaveValue('Incluir o CNPJ no cabeçalho do extrato.\nPedido do financeiro.');

    await box.press('Enter');
    await expect(page.getByRole('status')).toContainText('Pedido guardado na caixa de entrada.');
    // O modal fecha: o pedido já está na lista.
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('navigation').getByText('4 pedidos novos')).toBeAttached();
    await expect(await gotoTasks(page, 'requests')).toContainText('Incluir o CNPJ no cabeçalho do extrato.');
  });

  test('Enter numa caixa vazia não guarda nada', async ({ page }) => {
    await page.goto('/#sala');
    const box = await openNote(page);
    await box.press('Enter');
    await page.getByRole('dialog', { name: 'Novo pedido ou card' }).getByRole('button', { name: 'Guardar pedido' }).click();
    // O modal continua aberto, pedindo o texto.
    expect(await box.evaluate((element: HTMLTextAreaElement) => element.validity.valueMissing)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('navigation').getByText('3 pedidos novos')).toBeAttached();
  });

  test('uma mensagem colada do Teams diz quem pediu, sem campo nenhum para preencher', async ({ page }) => {
    await page.goto('/#sala');
    const box = await openNote(page);
    await box.focus();
    await paste(box, FROM_TEAMS);

    await expect(box).toHaveValue('Bom dia!\nO botão de pagar precisa dizer “Pagar agora”.');
    await expect(page.getByText('Reconheci a mensagem: quem pediu foi Paula Reis.')).toBeVisible();
    // Só o texto: quem pediu, de onde veio e o sistema não são perguntados.
    const form = page.locator('form').filter({ has: box });
    await expect(form.getByLabel('Quem pediu')).toHaveCount(0);
    await expect(form.getByRole('radio')).toHaveCount(0);

    await box.press('Enter');
    const saved = await openRequest(page, 'O botão de pagar precisa dizer');
    await expect(saved).toContainText('O botão de pagar precisa dizer “Pagar agora”.');
    await expect(saved).toContainText('Teams');
    await expect(page.getByText('[10:32]')).toHaveCount(0);
  });

  test('colar sem nenhum campo com foco abre a janela já preenchida', async ({ page }) => {
    await page.goto('/#sala');
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await paste(page.locator('body'), FROM_TEAMS);

    const dialog = page.getByRole('dialog', { name: 'Novo pedido ou card' });
    await expect(dialog.getByLabel('O que pediram')).toBeFocused();
    await expect(dialog.getByLabel('O que pediram')).toHaveValue('Bom dia!\nO botão de pagar precisa dizer “Pagar agora”.');
    await expect(dialog).toContainText('Reconheci a mensagem: quem pediu foi Paula Reis.');

    // Colar de novo com a janela aberta vai para o campo, não para uma segunda janela.
    await paste(page.locator('body'), 'outra coisa');
    await expect(page.getByRole('dialog')).toHaveCount(1);
  });

  test('o atalho abre a janela, e o texto é tudo o que ela pede', async ({ page }) => {
    await page.goto('/#sala');
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await page.keyboard.press('Control+Alt+a');

    const dialog = page.getByRole('dialog', { name: 'Novo pedido ou card' });
    await expect(dialog.getByRole('textbox')).toHaveCount(1);
    await dialog.getByLabel('O que pediram').fill('Liberar o perfil de consulta para a auditoria.');
    await dialog.getByRole('button', { name: 'Guardar pedido' }).click();

    const saved = await openRequest(page, 'Liberar o perfil de consulta');
    await expect(saved).toContainText('Anotação');
  });

  test('um pedido anotado vai parar nos pedidos da tela Tarefas', async ({ page }) => {
    await page.goto('/#sala');
    const opener = page.getByRole('button', { name: 'Novo pedido ou card' });
    await opener.click();

    const dialog = page.getByRole('dialog', { name: 'Novo pedido ou card' });
    await expect(dialog.getByLabel('O que pediram')).toBeFocused();
    await dialog.getByLabel('O que pediram').fill('Trocar o texto do botão de pagar para “Pagar agora”.');
    await dialog.getByRole('button', { name: 'Guardar pedido' }).click();

    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('status')).toContainText('Pedido guardado na caixa de entrada.');
    await expect(opener).toBeFocused();

    await expect(page.getByRole('navigation').getByText('4 pedidos novos')).toBeAttached();
    await expect((await gotoTasks(page, 'requests')).getByText('Trocar o texto do botão de pagar')).toBeVisible();
  });

  test('um pedido só precisa do texto', async ({ page }) => {
    await page.goto('/#sala');
    await page.getByRole('button', { name: 'Novo pedido ou card' }).click();
    const dialog = page.getByRole('dialog', { name: 'Novo pedido ou card' });
    await dialog.getByLabel('O que pediram').fill('Ver por que o extrato demora para abrir.');
    await dialog.getByLabel('O que pediram').press('Enter');

    await expect(dialog).toHaveCount(0);
    const saved = await openRequest(page, 'Ver por que o extrato demora');
    await expect(saved).toContainText('Anotação');
  });

  test('Esc fecha a janela sem guardar e devolve o foco', async ({ page }) => {
    await page.goto('/#sala');
    const opener = page.getByRole('button', { name: 'Novo pedido ou card' });
    await opener.click();
    await page.getByLabel('O que pediram').fill('Rascunho que não deve ficar');
    await page.keyboard.press('Escape');

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(page.getByText('Rascunho que não deve ficar')).toHaveCount(0);
  });

  test('com o Azure ligado, o pedido vira card: o rascunho mostra tipo e lugar, e o pedido sai quando o card é criado', async ({ page }) => {
    await page.goto('/#sala');
    const request = await openRequest(page, 'Cliente pediu para exportar');
    // Nenhuma tarefa só neste computador: o botão diz para onde vai.
    await expect(request.getByRole('button', { name: 'Virar tarefa' })).toHaveCount(0);
    await request.getByRole('button', { name: 'Criar card no Azure' }).click();

    const draft = page.getByRole('dialog', { name: 'Confira antes de criar' });
    await expect(draft).toContainText('Vai para o board', { timeout: 10_000 });
    await expect(draft.getByTestId('spoken-from')).toContainText('Este pedido vira card no seu board do Azure');
    await expect(draft.getByLabel('Tipo')).toBeVisible();
    await expect(draft.getByTestId('spoken-parent')).toBeVisible();
    await draft.getByRole('button', { name: 'Criar o card no Azure' }).click();

    const done = page.getByRole('dialog', { name: 'Card criado' });
    await expect(done).toBeVisible();
    await done.getByRole('button', { name: 'Fechar' }).first().click();
    // O pedido saiu, e o card chegou como tarefa, com o número do Azure.
    await expect(requestRow(page, 'Cliente pediu para exportar')).toHaveCount(0);
    await expect((await gotoTasks(page)).getByRole('link', { name: /^Abrir a tarefa: #52\d\d Cliente pediu/ })).toBeVisible({ timeout: 10_000 });
  });

  test('uma tarefa que ficou só no Maestro avisa, vira card com um clique ou é excluída', async ({ page }) => {
    await page.goto('/?cenario=sem-card#tarefas');
    await gotoTasks(page);
    await expect(page.getByTestId('no-card-notice')).toContainText('1 tarefa só no Maestro, sem card no Azure');
    const row = myList(page).getByRole('listitem').filter({ hasText: 'Trocar o texto do botão de pagar' });
    await expect(row.getByTestId('no-card-badge')).toHaveText('Só no Maestro');

    // A tarefa abre com o aviso e o card já montado.
    await row.getByRole('link', { name: /Trocar o texto do botão de pagar/ }).click();
    const card = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'Card no Azure' }) });
    await expect(card.getByTestId('no-card-warning')).toContainText('Esta tarefa ainda não está no Azure DevOps');
    await expect(card).toContainText('User Story no quadro Pagamentos, projeto Gestão de Demandas.');
    await card.getByRole('button', { name: 'Criar card' }).click();
    await expect(page.getByRole('status')).toContainText(/Card \d+ criado no Azure\./);
    await expect(card).toHaveCount(0);
    await expect(page.getByText('Só no Maestro')).toHaveCount(0);
  });

  test('excluir uma tarefa com card: só do Maestro, ou também no Azure (vai para a Lixeira)', async ({ page }) => {
    await page.goto('/#tarefas');
    await (await gotoTasks(page)).getByRole('link', { name: /^Abrir a tarefa: #4498 / }).click();
    await openTaskMore(page);
    await page.getByRole('button', { name: 'Excluir tarefa' }).click();

    const dialog = page.getByRole('dialog', { name: 'Excluir esta tarefa?' });
    await expect(dialog).toContainText('ligada ao card #4498');
    // O padrão é o que não mexe no Azure.
    await expect(dialog.getByRole('radio', { name: /Só tirar do Maestro/ })).toBeChecked();
    await dialog.getByRole('radio', { name: /Excluir também no Azure/ }).check();
    await expect(dialog).toContainText('Lixeira do projeto');
    await dialog.getByRole('button', { name: 'Excluir a tarefa e o card #4498' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await expect(page.getByRole('status')).toContainText('O card #4498 foi para a Lixeira do Azure DevOps.');
    await expect((await gotoTasks(page)).getByRole('link', { name: /^Abrir a tarefa: #4498 / })).toHaveCount(0);
  });

  test('excluir uma tarefa só do Maestro: ela some e o card não volta na leitura seguinte', async ({ page }) => {
    await page.goto('/?cenario=sem-card#tarefas');
    const row = (await gotoTasks(page)).getByRole('listitem').filter({ hasText: 'Trocar o texto do botão de pagar' });
    await row.getByRole('button', { name: 'Excluir tarefa: Trocar o texto do botão de pagar' }).click();
    const dialog = page.getByRole('dialog', { name: 'Excluir esta tarefa?' });
    await expect(dialog).toContainText('Ela existe só no Maestro');
    await expect(dialog.getByRole('radio')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Excluir', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Tarefa excluída.');
    await expect(row).toHaveCount(0);
    await expect(page.getByTestId('no-card-notice')).toHaveCount(0);
  });
});

test.describe('começar uma tarefa', () => {
  test('de uma anotação a um card e ao trabalho, sem sair da primeira tela', async ({ page }) => {
    await page.goto('/#sala');
    await (await openNote(page)).fill('Oi! Incluir o CNPJ no cabeçalho do extrato. É para a auditoria.');
    // Com o Azure ligado, "Novo pedido ou card" não cria tarefa só neste computador: o texto vira o rascunho do card.
    const capture = page.getByRole('dialog', { name: 'Novo pedido ou card' });
    await expect(capture.getByRole('button', { name: 'Virar tarefa' })).toHaveCount(0);
    await capture.getByRole('button', { name: 'Criar card no Azure' }).click();

    const draft = page.getByRole('dialog', { name: 'Confira antes de criar' });
    await expect(draft).toContainText('Vai para o board', { timeout: 10_000 });
    const title = draft.getByLabel('Título');
    await title.fill('Incluir o CNPJ no cabeçalho do extrato');
    await draft.getByRole('button', { name: 'Criar o card no Azure' }).click();
    await page.getByRole('dialog', { name: 'Card criado' }).getByRole('button', { name: 'Fechar' }).first().click();

    // O card chega como tarefa, e é começada pela lista da tela Tarefas.
    const row = (await gotoTasks(page)).getByRole('listitem').filter({ hasText: 'Incluir o CNPJ no cabeçalho do extrato' });
    await expect(row).toBeVisible({ timeout: 10_000 });
    await row.getByRole('button', { name: /^Começar/ }).click();
    await passSwitch(page);

    const start = page.getByRole('dialog', { name: 'Começar tarefa' });
    await expect(start.getByLabel('Nome da branch')).toHaveValue(/^feature\/52\d\d-incluir-cnpj-cabecalho-extrato$/);
    await start.getByRole('checkbox').first().check();
    await start.getByRole('button', { name: 'Começar' }).click();

    await expect(page).toHaveURL(/#tarefa-52\d\d$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Incluir o CNPJ no cabeçalho do extrato' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('uma tarefa é começada pela lista da tela Tarefas, com a branch que a pessoa quiser', async ({ page }) => {
    await page.goto('/#tarefas');
    await (await gotoTasks(page)).getByRole('button', { name: 'Começar: Filtro por centro de custo' }).click();
    await passSwitch(page);

    const dialog = page.getByRole('dialog', { name: 'Começar tarefa' });
    await expect(dialog.getByText('Você já tem 4 tarefas em andamento. Seu limite é 3.')).toBeVisible();
    // Os repositórios que a pré-validação mandou mudar vêm marcados.
    await expect(dialog.getByRole('checkbox', { name: /approver-web/ })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: /approver-api/ })).toBeChecked();
    await dialog.getByRole('checkbox', { name: /approver-api/ }).uncheck();
    await expect(dialog.getByText('Crio a branch em approver-web.')).toBeVisible();
    await expect(dialog.getByText('Abro o VS Code em approver-web.')).toBeVisible();
    // A branch nasce de produção, a menos que a pessoa escolha outra na hora.
    const web = dialog.getByRole('checkbox', { name: /approver-web/ }).locator('..');
    await expect(web).toContainText('a partir de master');
    const from = dialog.getByRole('group', { name: 'Parte de' });
    await expect(from.getByRole('radio', { name: 'Produção' })).toBeChecked();
    await from.getByText('Desenvolvimento').click();
    await expect(web).toContainText('a partir de develop');
    await from.getByText('Outra').click();
    await expect(dialog.getByRole('combobox', { name: 'Parte de' })).toBeVisible();
    await from.getByText('Produção').click();

    // Um nome que o git recusaria não passa do formulário.
    const branch = dialog.getByLabel('Nome da branch');
    await expect(branch).toHaveValue('feature/5133-filtro-centro-custo');
    await branch.fill('minha branch');
    await dialog.getByRole('button', { name: 'Começar' }).click();
    await expect(branch).toHaveJSProperty('validationMessage', 'Use letras, números, hífen, ponto e barra. Sem espaços.');
    await expect(dialog).toBeVisible();

    await branch.fill('bugfix/5133-filtro');
    await dialog.getByRole('button', { name: 'Começar' }).click();

    await expect(page).toHaveURL(/#tarefa-5133$/);
    await expect(page.getByRole('status')).toContainText('Tarefa iniciada: a branch está pronta e o VS Code abriu.');
    await expect(page.getByRole('button', { name: 'Abrir no VS Code' }).first()).toBeVisible();
    await openTab(page, 'Detalhes');
    await expect(page.getByText('bugfix/5133-filtro')).toBeVisible();

    // Começada, ela vira a tarefa atual na Sala de uma coisa por vez.
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Sala/ }).click();
    await page.getByRole('button', { name: 'Voltar para uma coisa por vez' }).click();
    await expect(page.getByRole('region', { name: /^Você está em: .*Filtro por centro de custo/ })).toBeVisible();
  });

  test('enviar as alterações e revisar antes do PR: os testes rodam neste computador e a IA lê a branch', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    await page.getByRole('button', { name: 'Enviar alterações' }).click();
    await expect(page.getByRole('status')).toContainText('Alterações enviadas para o servidor.');
    await page.getByRole('button', { name: 'Pedir revisão' }).click();
    await expect(page.getByRole('status')).toContainText('Revisão concluída.', { timeout: 15_000 });
    const review = page.getByRole('region', { name: 'Revisão' });
    // A revisão que passou fica numa linha: o título abre o resto.
    await review.getByRole('button', { name: 'Revisão', exact: true }).click();
    await expect(review).toContainText('Testes neste computador');
    await expect(review).toContainText('portal-api');
    await expect(review).toContainText('dotnet test');
    await expect(review).toContainText('Passaram');
    // Primeiro os testes do que mudou, depois a suíte inteira.
    await expect(review).toContainText('Testes do que mudou');
  });

  test('fechar a janela de começar devolve o foco ao botão que a abriu', async ({ page }) => {
    await page.goto('/#tarefas');
    const start = (await gotoTasks(page)).getByRole('button', { name: 'Começar: Aviso de pagamento recusado' });
    await start.click();
    await passSwitch(page);
    await expect(page.getByRole('dialog', { name: 'Começar tarefa' })).toContainText('Aviso de pagamento recusado');
    await page.keyboard.press('Escape');
    await expect(start).toBeFocused();
  });

  test('uma tarefa da lista da tela Tarefas abre a tela dela', async ({ page }) => {
    await page.goto('/#tarefas');
    await (await gotoTasks(page)).getByRole('link', { name: /Aprovação em lote/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Aprovação em lote' })).toBeVisible();
  });

  test('"onde parei" é corrigido na tarefa e aparece na primeira tela; sem ele, a tarefa diz que falta', async ({ page }) => {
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

    // Esc desiste da mudança.
    await fix.click();
    await page.getByLabel('Onde parei', { exact: true }).fill('rascunho');
    await page.keyboard.press('Escape');
    await expect(page.getByText('“Subi para homologação. Falta avisar a Marina.”')).toBeVisible();
    await expect(page.getByText('rascunho', { exact: true })).toHaveCount(0);

    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Sala/ }).click();
    await page.getByRole('button', { name: 'Voltar para uma coisa por vez' }).click();
    await expect(page.getByRole('region', { name: /^Você está em/ })).toContainText('Subi para homologação. Falta avisar a Marina.');

    // Uma tarefa começada sem ele: nada para escrever aqui.
    await page.goto('/#tarefa-4533');
    await page.getByRole('button', { name: 'Fazer agora: Aviso de pagamento recusado' }).click();
    await passSwitch(page);
    await page.getByRole('dialog', { name: 'Resolver com o agente?' }).getByRole('button', { name: 'Eu mesmo faço' }).click();
    await expect(page.getByText('Ainda sem "onde parei".')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Corrigir onde parei' })).toHaveCount(0);
  });
});

test.describe('subidas', () => {
  test('uma tarefa limpa passa em todas as conferências e abre os pull requests dela', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    await page.getByRole('button', { name: 'Subir para Homologação' }).click();

    const dialog = page.getByRole('dialog', { name: 'Subir para Homologação' });
    await expect(dialog.getByText('Tudo foi enviado para o servidor.')).toBeVisible();
    await expect(dialog.getByText('A revisão está em dia.')).toBeVisible();
    await expect(dialog.getByText('A branch só tem mudanças desta tarefa.')).toBeVisible();
    await expect(dialog.getByText('Abro 2 Pull Requests:')).toBeVisible();
    await expect(dialog.getByText('homologation').first()).toBeVisible();

    // A previsão de risco, pelo Git: a nota de 0 a 100 e o que somou.
    const risk = dialog.getByRole('region', { name: 'Risco da subida' });
    await expect(risk.getByRole('meter', { name: 'Risco da subida' })).toBeVisible();
    await expect(risk).toContainText(/Risco (baixo|médio|alto) · \d+ de 100/);
    await expect(risk).toContainText('linhas mudadas');

    await dialog.getByRole('button', { name: 'Abrir Pull Request' }).click();
    await expect(page.getByRole('status')).toContainText('Pull Request para Homologação aberto.');
    await expect(page.getByRole('list', { name: 'Caminho até produção' })).toContainText('Pull Request aberto, esperando aprovação');

    // A IA revisou o pull request antes de juntar: o que ela achou fica na tarefa, com o link do pull request.
    const review = page.getByRole('region', { name: 'Revisão da IA do pull request' });
    await expect(review.getByRole('heading', { name: /Subida para Homologação/ })).toContainText('Pontos de atenção');
    await expect(review.getByRole('list', { name: 'O que a IA achou' })).toContainText('Um desconto maior que o valor deixa o total negativo');
    await expect(review.getByRole('button', { name: 'Revisar de novo' })).toBeVisible();
  });

  test('em vez disso, uma subida pode ser marcada para depois', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    await page.getByRole('button', { name: 'Subir para Homologação' }).click();
    const dialog = page.getByRole('dialog');

    await dialog.getByText('Marcar para depois').click();
    // Num sábado, o horário entra na nota.
    await dialog.getByLabel('Dia e hora').fill('2030-01-19T09:30');
    await expect(dialog.getByRole('region', { name: 'Risco da subida' })).toContainText('Cai no fim de semana');
    await dialog.getByLabel('Dia e hora').fill('2030-01-15T09:30');
    await expect(dialog.getByRole('region', { name: 'Risco da subida' })).not.toContainText('Cai no fim de semana');
    await dialog.getByRole('button', { name: 'Marcar subida' }).click();

    await expect(page.getByRole('status')).toContainText('Subida marcada para 15/01 09:30.');
  });

  test('produção pede o de acordo do cliente, colado do Teams, e o registra no card', async ({ page }) => {
    await page.goto('/#tarefa-4467');
    await expect(page.getByText('Falta o de acordo do cliente, ou a sua autorização, para subir para produção.')).toBeVisible();
    await page.getByRole('button', { name: 'Registrar de acordo' }).click();

    const dialog = page.getByRole('dialog', { name: 'De acordo para produção' });
    await expect(dialog.getByRole('button', { name: 'Registrar' })).toBeDisabled();
    await dialog.getByLabel('Nome do cliente').fill('Marina Duarte');
    await dialog.getByLabel('Cole a conversa do Teams').fill('[10:42] Marina Duarte: testei o extrato em homologação, pode subir.');
    await dialog.getByRole('button', { name: 'Registrar' }).click();

    await expect(page.getByRole('status')).toContainText('De acordo registrado no card.');
    await expect(page.getByText('Pronta para produção, com o de acordo de Marina Duarte.')).toBeVisible();
  });

  test('uma branch que leva mudanças de outra pessoa é apontada na tarefa', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    await expect(page.getByText('Esta branch contém 3 alterações de outra tarefa (de Rafael Nunes).')).toBeVisible();
  });

  test('a Subida leva só as tarefas com de acordo, numa branch de release, e diz o que fica de fora', async ({ page }) => {
    await page.goto('/#subidas');
    const pick = page.getByRole('checkbox', { name: 'Incluir “Extrato em PDF”' });
    await expect(pick).toBeDisabled();
    await page.getByRole('listitem').filter({ has: pick }).getByRole('button', { name: 'Registrar de acordo' }).click();
    const consent = page.getByRole('dialog', { name: 'De acordo para produção' });
    await consent.getByText('Eu autorizo').click();
    await consent.getByLabel('Seu nome').fill('João');
    await consent.getByLabel('Por que pode subir').fill('Correção urgente combinada com o gestor.');
    await consent.getByRole('button', { name: 'Registrar' }).click();
    await expect(page.getByText('Autorizado por João')).toBeVisible();

    await pick.check();
    await page.getByRole('button', { name: 'Montar Subida com 1 tarefa' }).click();
    const dialog = page.getByRole('dialog', { name: 'Montar Subida para produção' });
    await expect(dialog.getByText(/^release\/\d{4}-\d{2}-\d{2}-\d{4}$/)).toBeVisible();
    await expect(dialog.getByRole('region', { name: 'Risco da subida' })).toContainText(/\d+ de 100/);
    await dialog.getByRole('button', { name: 'Montar agora' }).click();
    await expect(page.getByRole('status')).toContainText('Montando a Subida.');

    const releases = page.getByRole('listitem').filter({ hasText: /^release\// });
    await expect(releases.first()).toContainText('No ar em produção', { timeout: 30_000 });
    await expect(releases.first()).toContainText('4 commits sobem. 2 commits de homologação ficam de fora.');
    await releases.first().getByText('Ver os commits').click();
    await expect(releases.first()).toContainText('Ajuste no relatório de outra tarefa');

    // As notas de versão, escritas pela IA, prontas para copiar.
    await releases.first().getByText('Notas de versão, escritas pela IA').click();
    await expect(releases.first()).toContainText('agora funciona como o combinado.');
    await releases.first().getByRole('button', { name: 'Copiar as notas' }).click();
    await expect(page.getByRole('status')).toContainText('Notas de versão copiadas.');
    // E as notas para o time técnico, na outra aba.
    await releases.first().getByRole('tab', { name: 'Para o time técnico' }).click();
    await expect(releases.first()).toContainText('notas técnicas');
    await expect(releases.first()).toContainText('Na subida, confira:');

    // No ar, dá para reverter com um clique, depois de confirmar.
    await releases.first().getByRole('button', { name: 'Reverter a Subida' }).click();
    const confirm = releases.first().getByRole('alertdialog', { name: 'Reverter esta Subida?' });
    await expect(confirm).toContainText('Nada muda antes disso.');
    await confirm.getByRole('button', { name: 'Reverter', exact: true }).click();
    await expect(releases.first()).toContainText('Revertida: produção voltou ao que era antes', { timeout: 30_000 });
    await expect(releases.first().getByRole('link', { name: 'Reversão em portal-api' })).toBeVisible();
    await expect(releases.first().getByRole('button', { name: 'Reverter a Subida' })).toHaveCount(0);
  });

  test('a Subida para produção pode ser agendada: fica pronta, muda de horário e sobe agora', async ({ page }) => {
    await page.goto('/#subidas');
    const pick = page.getByRole('checkbox', { name: 'Incluir “Extrato em PDF”' });
    await page.getByRole('listitem').filter({ has: pick }).getByRole('button', { name: 'Registrar de acordo' }).click();
    const consent = page.getByRole('dialog', { name: 'De acordo para produção' });
    await consent.getByText('Eu autorizo').click();
    await consent.getByLabel('Seu nome').fill('João');
    await consent.getByLabel('Por que pode subir').fill('Janela combinada com o cliente.');
    await consent.getByRole('button', { name: 'Registrar' }).click();

    await pick.check();
    await page.getByRole('button', { name: 'Montar Subida com 1 tarefa' }).click();
    const dialog = page.getByRole('dialog', { name: 'Montar Subida para produção' });
    await dialog.getByText('Marcar para depois').click();
    await expect(dialog.getByText('Monto a branch de release agora', { exact: false })).toBeVisible();
    await expect(dialog.getByText('O commit fica guardado', { exact: false })).toBeVisible();
    await dialog.getByLabel('Dia e hora').fill('2020-01-15T20:00');
    await expect(dialog.getByText('Escolha uma hora que ainda não passou.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Agendar Subida' })).toBeDisabled();
    await dialog.getByLabel('Dia e hora').fill('2099-01-15T20:00');
    await expect(dialog.getByText('Dá para agendar até 29 dias à frente.')).toBeVisible();
    const first = daysAhead(10);
    await dialog.getByLabel('Dia e hora').fill(`${first.day}T20:00`);
    await expect(dialog.getByText(`release/${first.day}-2000`)).toBeVisible();
    await dialog.getByRole('button', { name: 'Agendar Subida' }).click();
    await expect(page.getByRole('status')).toContainText(`Subida marcada para ${first.short} 20:00.`);

    const release = page.getByRole('listitem').filter({ hasText: new RegExp(`^release/${first.day}-2000`) });
    await expect(release).toContainText('Pronta, esperando a hora', { timeout: 30_000 });
    await expect(release).toContainText('o agendador no Azure DevOps libera o pull request');
    await expect(release.getByRole('link', { name: 'Execução do agendador' })).toBeVisible();
    await expect(release).toContainText(`Marcada para ${first.short} 20:00`);
    await expect(release.getByRole('link', { name: /Pull request em/ }).first()).toBeVisible();
    // O commit guardado aparece na Subida, e é ele que sobe.
    await expect(release).toContainText(/Commit guardado em \S+\s*c0ffee01/);

    await release.getByRole('button', { name: 'Mudar horário' }).click();
    const reschedule = page.getByRole('dialog', { name: 'Mudar o horário da Subida' });
    const second = daysAhead(11);
    await reschedule.getByLabel('Dia e hora').fill(`${second.day}T21:30`);
    await reschedule.getByRole('button', { name: 'Salvar horário' }).click();
    await expect(page.getByRole('status')).toContainText(`Subida remarcada para ${second.short} 21:30.`);
    await expect(release).toContainText(`Marcada para ${second.short} 21:30`);

    await release.getByRole('button', { name: 'Subir agora' }).click();
    await expect(release).toContainText('No ar em produção', { timeout: 30_000 });
    await expect(release).toContainText(/Entrou em produção em \S+\s*a11ce012/);
  });

  test('num dia congelado, a Subida pede um motivo para subir mesmo assim', async ({ page }) => {
    await page.goto('/#ajustes');
    const rules = page.locator('[aria-labelledby="release-rules-title"]');
    await rules.getByLabel('sexta').check();
    await rules.getByRole('button', { name: /Feriados nacionais de \d{4}/ }).first().click();
    await expect(rules.getByRole('list', { name: 'Datas congeladas' })).toBeVisible();

    await page.goto('/#subidas');
    const pick = page.getByRole('checkbox', { name: 'Incluir “Extrato em PDF”' });
    await page.getByRole('listitem').filter({ has: pick }).getByRole('button', { name: 'Registrar de acordo' }).click();
    const consent = page.getByRole('dialog', { name: 'De acordo para produção' });
    await consent.getByText('Eu autorizo').click();
    await consent.getByLabel('Seu nome').fill('João');
    await consent.getByLabel('Por que pode subir').fill('Pode subir.');
    await consent.getByRole('button', { name: 'Registrar' }).click();
    await pick.check();
    await page.getByRole('button', { name: 'Montar Subida com 1 tarefa' }).click();
    const dialog = page.getByRole('dialog', { name: 'Montar Subida para produção' });
    await dialog.getByText('Marcar para depois').click();
    // Uma sexta que não seja feriado nacional fixo: num feriado, o motivo do congelamento seria a data, e não a sexta.
    const HOLIDAYS = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'];
    let ahead = 8;
    while (HOLIDAYS.includes(daysAhead(ahead, 5).day.slice(5))) ahead += 7;
    const friday = daysAhead(ahead, 5);
    await dialog.getByLabel('Dia e hora').fill(`${friday.day}T20:00`);
    await expect(dialog.getByText(/^Produção está congelada: /)).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Agendar Subida' })).toBeDisabled();
    await dialog.getByLabel('Motivo para subir mesmo assim').fill('Correção urgente combinada com o gestor.');
    await dialog.getByRole('button', { name: 'Agendar Subida' }).click();
    const release = page.getByRole('listitem').filter({ hasText: new RegExp(`^release/${friday.day}-2000`) });
    await expect(release).toContainText('Exceção ao congelamento. Motivo: Correção urgente combinada com o gestor.');

    // A exceção fica registrada em Ajustes, com a regra que valia.
    await page.goto('/#ajustes');
    const exceptions = page.getByRole('list', { name: 'Exceções registradas' });
    await expect(exceptions).toContainText(`release/${friday.day}-2000`);
    await expect(exceptions).toContainText('sexta é dia de congelamento');
  });

  test('numa janela da semana, a Subida oferece agendar para quando produção abrir', async ({ page }) => {
    await page.goto('/#ajustes');
    const rules = page.locator('[aria-labelledby="release-rules-title"]');
    await rules.getByRole('button', { name: 'Sexta à noite (sexta 18:00 até segunda 08:00)' }).click();
    await expect(rules.getByRole('list', { name: 'Janelas da semana' })).toContainText('sexta 18:00 até segunda 08:00');

    await page.goto('/#subidas');
    const pick = page.getByRole('checkbox', { name: 'Incluir “Extrato em PDF”' });
    await page.getByRole('listitem').filter({ has: pick }).getByRole('button', { name: 'Registrar de acordo' }).click();
    const consent = page.getByRole('dialog', { name: 'De acordo para produção' });
    await consent.getByText('Eu autorizo').click();
    await consent.getByLabel('Seu nome').fill('João');
    await consent.getByLabel('Por que pode subir').fill('Pode subir.');
    await consent.getByRole('button', { name: 'Registrar' }).click();
    await pick.check();
    await page.getByRole('button', { name: 'Montar Subida com 1 tarefa' }).click();
    const dialog = page.getByRole('dialog', { name: 'Montar Subida para produção' });
    await dialog.getByText('Marcar para depois').click();
    const friday = daysAhead(8, 5);
    const monday = new Date(Date.parse(`${friday.day}T12:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10);
    await dialog.getByLabel('Dia e hora').fill(`${friday.day}T20:00`);
    await expect(dialog.getByText(/^Produção está congelada: Sexta à noite, até segunda, /)).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Agendar Subida' })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Agendar para quando abrir' }).click();
    await expect(dialog.getByLabel('Dia e hora')).toHaveValue(`${monday}T08:00`);
    await expect(dialog.getByText(/^Produção está congelada/)).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Agendar Subida' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: new RegExp(`^release/${monday}-0800`) })).toBeVisible();
  });
});

test.describe('pipelines', () => {
  test('rodar uma pipeline diz com palavras simples o que vai acontecer', async ({ page }) => {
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

  test('uma tarefa esperando a pipeline dela é publicada quando a execução termina', async ({ page }) => {
    await page.goto('/#tarefa-4540');
    await page.getByRole('button', { name: 'Rodar pipeline de Desenvolvimento' }).click();

    const dialog = page.getByRole('dialog', { name: 'Rodar pipeline' });
    await expect(dialog.getByText('Você vai publicar o portal-conciliacao em Desenvolvimento usando a branch develop.')).toBeVisible();
    await dialog.getByRole('button', { name: 'Rodar' }).click();

    await expect(page.getByText('A pipeline de Desenvolvimento está rodando.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Subir para Homologação' })).toBeVisible({ timeout: 15_000 });
    await openTab(page, 'Detalhes');
    await expect(page.getByText('Publicado em Desenvolvimento.')).toBeVisible();
  });

  test('uma execução que falhou diz por quê, e a IA corrige a tarefa a partir do log', async ({ page }) => {
    await page.goto('/#tarefas');
    // Na tela Tarefas, a falha já vem explicada no detalhe da tarefa.
    const card = await taskDetail(page, 'Aprovação em lote');
    await expect(card).toContainText('Falhou: O teste "aprova em lote só os pedidos selecionados" falhou');
    await card.getByRole('link', { name: 'Ver por que quebrou' }).click();

    const why = page.getByRole('region', { name: 'Por que quebrou' });
    await expect(why).toContainText('Teste falhou');
    await expect(why).toContainText('No passo “npm test”');
    await expect(why).toContainText('Em AprovacaoLote.tsx');
    await why.getByRole('button', { name: 'Ver o fim do log' }).click();
    await expect(why).toContainText('expected [ \'P-101\'');

    await why.getByRole('button', { name: 'Corrigir com a IA: Aprovação em lote' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Aprovação em lote' })).toBeVisible();
    // Quem corrige aparece trabalhando no Resumo, embaixo do card (os mascotes); o pull request fica na aba Agentes.
    await expect(page.locator('[data-agent-crew]')).toContainText('Zeca');
    await page.getByRole('tab', { name: /^Agentes/ }).click();
    await expect(page.getByRole('region', { name: 'Agentes da tarefa' }).getByRole('link', { name: /Abrir o pull request de/ })).toBeVisible({ timeout: 20_000 });
  });

  test('a branch que ficou para trás da develop é atualizada pela linha da tarefa; a que daria conflito só avisa', async ({ page }) => {
    await page.goto('/#tarefas');
    const behind = await taskDetail(page, 'Arquivo de retorno processado duas vezes');
    await expect(behind).toContainText('portal-conciliacao: 8 commits atrás da develop');
    await behind.getByRole('button', { name: 'Atualizar com a develop' }).click();
    await expect(page.getByText('portal-conciliacao: a develop entrou na sua branch. Nada foi enviado ao servidor.')).toBeVisible();
    await expect(behind).not.toContainText('commits atrás da develop');

    const conflict = await taskDetail(page, 'Erro ao gerar segunda via de boleto');
    await expect(conflict).toContainText('portal-api: juntar com a develop vai dar conflito em 2 arquivos');
    await expect(conflict.getByRole('button', { name: /Atualizar com a/ })).toHaveCount(0);
  });

  test('uma etapa pode ganhar um nome simples', async ({ page }) => {
    await page.goto('/#pipeline-portal-web');
    await page.getByRole('dialog', { name: 'portal-web' }).getByText('Nomes simples e ambientes das etapas').click();
    await page.getByRole('button', { name: 'Editar etapas' }).click();
    await page.getByLabel('Nome simples: UnitTests').fill('Rodar os testes');
    await page.getByRole('button', { name: 'Salvar etapas' }).click();

    await expect(page.getByRole('status')).toContainText('Etapas salvas.');
    await expect(page.getByRole('rowheader', { name: 'Rodar os testes' })).toBeVisible();
  });
});

test.describe('configuração', () => {
  test('as branches de um repositório ficam no avançado, e mudam lá quando o time usa outros nomes', async ({ page }) => {
    await page.goto('/#conexoes');
    const portal = page.getByRole('region', { name: 'Portal de Pagamentos MM', exact: true });
    await expect(page.getByLabel('Branch de origem: portal-api')).toHaveCount(0);
    await portal.getByRole('button', { name: 'Branches e testes por repositório (avançado)' }).click();
    const base = page.getByLabel('Branch de origem: portal-api');
    await expect(base).toHaveValue('main');
    const row = page.getByRole('row').filter({ hasText: 'D:\\projetos\\portal\\portal-api' });
    await expect(row.getByRole('button', { name: 'Salvar' })).toBeDisabled();

    await base.fill('release');
    await row.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByRole('status')).toContainText('portal-api salvo.');
    await expect(row.getByRole('button', { name: 'Salvar' })).toBeDisabled();
  });

  test('cards, código e pipelines podem apontar cada um para um projeto diferente', async ({ page }) => {
    await page.goto('/#conexoes');
    // A seção mais interna com esse título é o card do próprio sistema.
    const system = page.locator('section').filter({ has: page.getByRole('heading', { level: 3, name: 'Approver' }) }).last();
    // Descoberto ao conectar: aparece em linhas, e mudar fica num clique.
    await expect(system).toContainText('Cards: Gestão de Demandas › Approver');
    await system.getByRole('button', { name: 'Mudar onde fica cada coisa' }).click();
    await expect(system.getByLabel('Projeto').first()).toHaveValue('Gestão de Demandas');
    await expect(system.getByLabel('Quadro')).toHaveValue('Approver');
    await expect(system.getByLabel('Projeto').nth(1)).toHaveValue('Approver');
  });

  test('o tema escolhido é aplicado e lembrado, e o padrão é o escuro', async ({ page }) => {
    await page.goto('/#ajustes');
    // Quem nunca escolheu abre no escuro, o tema da Sala de controle.
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('radio', { name: 'Escuro' })).toBeChecked();

    await page.getByText('Claro', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('radio', { name: 'Claro' })).toBeChecked();

    // "Do computador" também fica guardado: o app não volta para o escuro ao abrir de novo.
    await page.getByText('Do computador', { exact: true }).click();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);
    await page.reload();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);
    await expect(page.getByRole('radio', { name: 'Do computador' })).toBeChecked();
  });

  test('um atalho é trocado apertando as teclas novas, e uma tecla sozinha é recusada', async ({ page }) => {
    await page.goto('/#ajustes');
    await showMoreOptions(page);
    const change = page.getByRole('button', { name: 'Trocar: Atalho para anotar pedido' });
    await expect(page.getByText('Ctrl + Alt + A', { exact: true })).toBeVisible();

    await change.click();
    await expect(page.getByText('Aperte a nova combinação… (Esc cancela)')).toBeVisible();
    // Uma letra sozinha seria tirada de tudo o mais que se digita neste computador.
    await page.keyboard.press('m');
    await expect(page.getByText('Use Ctrl ou Alt junto com uma letra, um número ou F1 a F12.')).toBeVisible();
    // Uma combinação que já é de outro atalho do Maestro (a lupa) é recusada.
    await page.keyboard.press('Control+Alt+m');
    await expect(page.getByText('Ctrl + Alt + M já é de "Lupa sobre o texto copiado" no Maestro. Escolha outra combinação.')).toBeVisible();
    await page.keyboard.press('Control+Alt+j');
    await expect(page.getByText('Ctrl + Alt + J', { exact: true })).toBeVisible();
    await expect(page.getByText('Ctrl + Alt + A', { exact: true })).toHaveCount(0);

    // Esc deixa como estava.
    await change.click();
    await page.keyboard.press('Escape');
    await expect(page.getByText('Aperte a nova combinação')).toHaveCount(0);
    await expect(page.getByText('Ctrl + Alt + J', { exact: true })).toBeVisible();

    // O atalho novo abre o "Novo pedido ou card".
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Sala/ }).click();
    await page.keyboard.press('Control+Alt+j');
    await expect(page.getByRole('dialog', { name: 'Novo pedido ou card' })).toBeVisible();
  });

  test('o limite de tarefas ao mesmo tempo muda o que a primeira tela avisa', async ({ page }) => {
    await page.goto('/#sala');
    // O aviso do limite mora na tela Tarefas (0.77.0), no indicador "No board" (0.109.0).
    await expect((await openMyTasks(page)).locator('[data-kpi="board"]')).toContainText('acima do limite de 3');
    await page.goto('/#ajustes');
    await page.getByRole('button', { name: 'Aumentar' }).click();
    await expect(page.locator('output')).toHaveText('4');

    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Sala/ }).click();
    await expect((await openMyTasks(page)).locator('[data-kpi="board"]')).not.toContainText('acima do limite');
  });
});
