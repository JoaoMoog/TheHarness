import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * The design of connecting Azure DevOps and GitHub Copilot, the values in
 * Ajustes › Administração, the pre-validation and the second brain, as the
 * prototype shows them (the same code as the app, with stand-ins outside).
 */

const card = (page: Page, name: string) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 2, name, exact: true }) });

test.describe('connecting with a button', () => {
  test('Azure DevOps signs in, asks which projects, and finds the repositories on the computer', async ({ page }) => {
    await page.goto('/#conexoes');
    const azure = card(page, 'Azure DevOps');
    await expect(azure).toContainText('Conectado como voce@empresa.com.br pelo Azure CLI');
    await azure.getByRole('button', { name: 'Desconectar' }).click();
    await expect(azure.getByText('Desconectado')).toBeVisible();

    // The address it had is still there; connecting again goes through the Microsoft sign-in.
    await expect(azure.getByLabel('Endereço da organização')).toHaveValue('https://dev.azure.com/empresa');
    await azure.getByRole('button', { name: 'Conectar' }).click();
    await expect(azure.getByText('Termine o login da Microsoft na janela que abriu, ou no navegador.')).toBeVisible();

    // The projects already in use come ticked; a new one is ticked by the person.
    const projects = azure.getByRole('group', { name: 'Em quais projetos você trabalha? Cada um vira um sistema.' });
    await expect(projects.getByRole('checkbox', { name: 'Pagamentos MM' })).toBeChecked();
    await expect(projects.getByRole('checkbox', { name: 'Pagamentos MM' })).toBeDisabled();
    await projects.getByText('Testes Internos').click();
    await azure.getByRole('button', { name: 'Continuar' }).click();

    await expect(azure.getByText('Conectado', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: 'Testes Internos' })).toBeVisible();
    const repositories = card(page, 'Pastas do computador');
    await expect(repositories).toContainText('repositórios no computador');
  });

  test('GitHub Copilot fetches its engine once, signs in on GitHub, and can be tested', async ({ page }) => {
    await page.goto('/#conexoes');
    const copilot = card(page, 'GitHub Copilot');
    await expect(copilot).toContainText('312 créditos de IA usados este mês');
    await copilot.getByRole('button', { name: 'Testar IA' }).click();
    await expect(page.getByRole('status')).toContainText('O Copilot respondeu. A IA está liberada para você.');

    // GitHub's own sign-in, in the browser.
    await copilot.getByRole('button', { name: 'Desconectar' }).click();
    await copilot.getByRole('button', { name: 'Conectar' }).click();
    await expect(copilot.getByRole('progressbar')).toBeVisible();
    await expect(copilot.getByText('Termine o login do GitHub no navegador que abriu. Depois volte para cá.')).toBeVisible({ timeout: 10_000 });
    await expect(copilot).toContainText('Conectado como voce-empresa com a sua conta do GitHub', { timeout: 10_000 });

    // Or a code to type there, when the browser cannot come back to the app. The engine is not fetched again.
    await copilot.getByRole('button', { name: 'Desconectar' }).click();
    await copilot.getByRole('button', { name: 'Conectar' }).click();
    await copilot.getByRole('button', { name: 'Usar um código' }).click();
    await expect(copilot.getByText('B7F4-29QK')).toBeVisible({ timeout: 10_000 });
    await expect(copilot.getByRole('progressbar')).toHaveCount(0);
    await expect(copilot.getByRole('button', { name: 'Copiar código e abrir o GitHub' })).toBeVisible();
    await expect(copilot).toContainText('Conectado como voce-empresa com o código do GitHub', { timeout: 10_000 });
  });

  test("the Microsoft 365 calendar signs in with the IT's app, in the browser or with a code", async ({ page }) => {
    await page.goto('/#conexoes');
    const calendar = card(page, 'Microsoft 365');
    await expect(calendar).toContainText('Conectado como voce@empresa.com.br pelo navegador');
    await expect(calendar).toContainText('O app só lê o calendário. O nome das reuniões fica neste computador e não vai para a IA.');
    await calendar.getByRole('button', { name: 'Desconectar' }).click();
    await expect(calendar.getByText('Desconectado')).toBeVisible();

    // Without the ID of the app the IT registered, the card asks for it.
    const appId = calendar.getByLabel('ID do aplicativo');
    await appId.fill('');
    await calendar.getByRole('button', { name: 'Conectar' }).click();
    await expect(calendar.getByRole('alert')).toContainText('Falta o ID do aplicativo.');

    await calendar.getByLabel('ID do aplicativo').fill('7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f');
    await calendar.getByRole('button', { name: 'Conectar de novo' }).click();
    await expect(calendar.getByText('Termine o login da Microsoft no navegador que abriu. Depois volte para cá.')).toBeVisible();
    await calendar.getByRole('button', { name: 'Usar um código' }).click();
    await expect(calendar.getByText('No site da Microsoft, digite este código:')).toBeVisible();
    await expect(calendar.getByText('GQ7H2KXM')).toBeVisible();
    await expect(calendar).toContainText('Conectado como voce@empresa.com.br com um código da Microsoft', { timeout: 10_000 });
  });

  test('each system says whether the AI may read its code', async ({ page }) => {
    await page.goto('/#conexoes');
    const system = page.getByRole('region', { name: 'Approver' });
    const allowed = system.getByRole('switch', { name: 'A IA pode ler o código deste sistema' });
    await expect(allowed).toHaveAttribute('aria-checked', 'true');
    await allowed.click();
    await expect(allowed).toHaveAttribute('aria-checked', 'false');

    // A task of that system can no longer be sent to the AI, and says why.
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Tarefas' }).click();
    await page.getByRole('link', { name: 'Filtro por centro de custo' }).click();
    const panel = page.getByRole('region', { name: 'Pré-validação' });
    await expect(panel.getByRole('button', { name: 'Pré-validar de novo' })).toHaveCount(0);
  });
});

test.describe('Ajustes › Administração', () => {
  test('edits the values like a .env file, checks them, and keeps tokens one way', async ({ page }) => {
    await page.goto('/#ajustes');
    await page.getByRole('tab', { name: 'Administração' }).click();
    const panel = page.getByRole('tabpanel', { name: 'Administração' });
    await expect(panel.getByRole('heading', { level: 2 })).toHaveText(['Variáveis', 'Azure DevOps', 'Repositórios', 'GitHub Copilot', 'Microsoft 365', 'IA local', 'Rede']);

    const org = panel.getByRole('textbox', { name: /Endereço da organização/ });
    await expect(org).toHaveValue('https://dev.azure.com/empresa');
    await org.fill('isto não é endereço');
    await org.press('Enter');
    await expect(panel.getByText('Não parece um endereço. Exemplo: https://dev.azure.com/empresa')).toBeVisible();
    await org.fill('dev.azure.com/OutraEmpresa');
    await org.press('Enter');
    await expect(page.getByRole('status')).toContainText('Endereço da organização salvo.');
    await expect(org).toHaveValue('https://dev.azure.com/outraempresa');

    // A token goes in once and never shows again.
    await panel.getByRole('button', { name: 'Trocar: Token pessoal do Azure DevOps' }).click();
    const token = panel.getByRole('textbox', { name: /Token pessoal do Azure DevOps/ });
    await expect(token).toHaveAttribute('type', 'password');
    await token.fill('um-token-de-mentira');
    await panel.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByRole('status')).toContainText('Token pessoal do Azure DevOps guardado, cifrado.');
    await expect(page.getByText('um-token-de-mentira')).toHaveCount(0);
    await expect(page.locator('input[value="um-token-de-mentira"]')).toHaveCount(0);

    // A colleague's configuration: what is known is applied, tokens are left out.
    await panel.getByRole('button', { name: 'Colar configuração' }).click();
    const paste = page.getByRole('dialog', { name: 'Colar configuração' });
    await paste.getByLabel('Configuração').fill('AZURE_DEVOPS_ORG=https://dev.azure.com/empresa\nCOPILOT_GITHUB_TOKEN=ghp_nada\nCOPILOT_LIMITE_CREDITOS=35\n');
    await paste.getByRole('button', { name: 'Aplicar' }).click();
    await expect(page.getByRole('status')).toContainText('2 valores aplicados; ignorados: COPILOT_GITHUB_TOKEN.');
    await expect(panel.getByRole('textbox', { name: /Limite por pré-validação/ })).toHaveValue('35');
  });
});

test.describe('the pre-validation and the second brain', () => {
  test('shows what the AI found, and a correction becomes a note in the brain', async ({ page }) => {
    await page.goto('/#tarefa-5133');
    const panel = page.getByRole('region', { name: 'Pré-validação' });
    await expect(panel).toContainText('Na lista de pedidos do Approver, incluir um filtro por centro de custo');
    await expect(panel).toContainText('Tamanho: Média');
    await expect(panel).toContainText('Leu approver-web (master');
    const where = panel.getByRole('region', { name: 'Onde mexer' });
    await expect(where.getByText('Corrigido')).toBeVisible();

    // The person says the AI got one wrong, and writes what it is.
    const controller = where.getByRole('listitem').filter({ hasText: 'PedidosController.cs' });
    await controller.getByRole('button', { name: 'Não é isso' }).click();
    await controller.getByLabel('O que é, então?').fill('A consulta da lista fica no PedidosQuery.cs, não no controller.');
    await controller.getByRole('button', { name: 'Guardar no cérebro' }).click();
    await expect(controller).toContainText('A consulta da lista fica no PedidosQuery.cs, não no controller.');
    await expect(controller.getByRole('link', { name: 'Guardado no cérebro.' })).toBeVisible();

    // Questions are copied to ask in Teams; an answer also teaches the brain.
    const questions = panel.getByRole('region', { name: 'Dúvidas para quem pediu' });
    await expect(questions.getByRole('button', { name: 'Copiar as dúvidas' })).toBeVisible();
    const many = questions.getByRole('listitem').filter({ hasText: 'mais de um centro de custo' });
    await many.getByRole('button', { name: 'Já sei a resposta' }).click();
    await many.getByLabel('Qual é a resposta?').fill('Sim, pode escolher vários.');
    await many.getByRole('button', { name: 'Guardar no cérebro' }).click();
    await expect(many).toContainText('Respondida');

    await controller.getByRole('link', { name: 'Guardado no cérebro.' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Cérebro' })).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: 'PedidosQuery.cs' })).toContainText('A IA tinha dito: “A consulta da lista precisa aceitar o centro de custo.”');
    await expect(page.getByRole('listitem').filter({ hasText: 'Sim, pode escolher vários.' })).toBeVisible();
  });

  test('a new card is pre-validated with one click, and the result is on the task', async ({ page }) => {
    await page.goto('/');
    // Three lines at a glance; the card that came in is further down.
    await page.getByRole('button', { name: /Ver mais/ }).click();
    await page.getByRole('link', { name: /Aviso de pagamento recusado/ }).click();
    const panel = page.getByRole('region', { name: 'Pré-validação' });
    await expect(panel).toContainText('A IA lê o código de portal-api, portal-web, portal-conciliacao');
    await panel.getByRole('button', { name: 'Pré-validar com IA' }).click();
    await expect(page.getByRole('status')).toContainText('A IA começou a ler o código. Pode seguir trabalhando.');
    await expect(panel).toContainText('Lendo portal-api');
    await expect(panel.getByRole('region', { name: 'Onde mexer' })).toBeVisible({ timeout: 15_000 });
    await expect(panel).toContainText(/Usou \d+ coisas? do Cérebro/);
  });

  test('the brain is searched, taught by hand, and a note can be changed or forgotten', async ({ page }) => {
    await page.goto('/#cerebro');
    await expect(page.getByText('9 notas')).toBeVisible();
    await page.getByRole('searchbox', { name: 'Buscar nas notas' }).fill('pdf');
    await expect(page.getByText('3 notas', { exact: true })).toBeVisible();
    await page.getByRole('searchbox', { name: 'Buscar nas notas' }).fill('');
    await page.getByLabel('Tipo').selectOption({ label: 'Quem é quem' });
    await expect(page.getByText('2 notas', { exact: true })).toBeVisible();
    await page.getByLabel('Tipo').selectOption({ label: 'Todos os tipos' });

    await page.getByRole('button', { name: 'Ensinar algo novo' }).click();
    const teach = page.getByRole('dialog', { name: 'Ensinar algo novo' });
    await teach.getByLabel('O que a IA precisa saber').fill('O boleto de segunda via usa o layout do banco, não o nosso.');
    await teach.getByLabel('Tipo').selectOption({ label: 'Onde fica' });
    await teach.getByLabel('Sistema').selectOption({ label: 'Portal de Pagamentos MM' });
    await teach.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByRole('status')).toContainText('Nota guardada.');
    await expect(page.getByText('10 notas')).toBeVisible();
    const note = page.getByRole('listitem').filter({ hasText: 'O boleto de segunda via' });
    await expect(note).toContainText('onde fica · você ensinou');

    await note.getByRole('button', { name: /^Apagar:/ }).click();
    await expect(page.getByText('9 notas')).toBeVisible();
  });

  test('the brain shows what it learned this week, asks only what it cannot decide, and keeps what it archived', async ({ page }) => {
    await page.goto('/#cerebro');
    // Two notes disagree, and the new one came from someone else: the person settles it with one click.
    const review = page.getByRole('region', { name: 'Para conferir' });
    await expect(review).toContainText('Os PDFs do Portal agora são gerados no portal-web.');
    await expect(review).toContainText('A outra diz: “No Portal, todo PDF');
    await review.getByRole('button', { name: 'Fica a outra' }).click();
    await expect(page.getByRole('status')).toContainText('Pronto: o Cérebro já sabe.');
    await expect(page.getByRole('region', { name: 'Para conferir' })).toHaveCount(0);

    // What the agents did by themselves, each with Desfazer; what they left out, folded away.
    const learned = page.getByRole('region', { name: 'Aprendi esta semana' });
    await expect(learned).toContainText('Aprendi com a mensagem de Marina Duarte.');
    await learned.getByRole('button', { name: /^Desfazer: O total do relatório/ }).click();
    await expect(page.getByRole('status')).toContainText('Desfeito.');
    // Undone: the note it had learned is gone, and so are its words.
    await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: 'é calculado de novo no portal-web' })).toHaveCount(0);
    await expect(page.getByText('7 notas')).toBeVisible();
    await learned.getByText('2 coisas que não guardei').click();
    await expect(learned).toContainText('Hoje a homologação está mais lenta que o normal.');

    // Archived, not lost: it can come back.
    await page.getByRole('tab', { name: 'Arquivadas' }).click();
    await page.getByRole('button', { name: /^Trazer de volta: O Approver usava uma fila do RabbitMQ/ }).click();
    await expect(page.getByRole('status')).toContainText('A nota voltou a ser usada.');
    await page.getByRole('tab', { name: 'Em uso' }).click();
    await expect(page.getByRole('button', { name: /^Editar: O Approver usava uma fila do RabbitMQ/ })).toBeVisible();
  });

  test('"Virar tarefa" makes the task and reads its code in one click, and Copilot offers to do it alone', async ({ page }) => {
    await page.goto('/#caixa-de-entrada');
    const request = page.getByRole('listitem').filter({ hasText: 'Carlos Lima' });
    await request.getByRole('button', { name: 'Virar tarefa' }).click();
    await expect(request).toContainText('Entendendo o pedido…');
    const notice = page.getByRole('region', { name: 'Mensagem que você acabou de pegar' });
    await expect(notice).toContainText('Tarefa criada', { timeout: 10_000 });
    await notice.getByRole('button', { name: 'Abrir tarefa' }).click();

    // A click reads the code at once: nothing to tick, no window.
    const prevalidation = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'Pré-validação' }) });
    await expect(prevalidation.getByRole('heading', { level: 3, name: 'O que entendi' })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'Pedido original' }) })).toContainText(
      'A IA escreveu esta tarefa a partir do pedido.',
    );

    // With the AI there, the next step is offered where it was connected.
    await page.getByRole('navigation').getByRole('link', { name: 'Conexões' }).click();
    await page.getByRole('button', { name: 'Ligar o Automático' }).click();
    await expect(page.getByRole('status')).toContainText('Automático ligado.');
    await expect(page.getByRole('button', { name: 'Ligar o Automático' })).toHaveCount(0);
    await page.getByRole('navigation').getByRole('link', { name: 'Ajustes' }).click();
    await expect(page.getByRole('switch', { name: 'Automático' })).toBeChecked();
  });
});

test.describe('your cards in Azure', () => {
  test('"Atualizar cards" brings in a card assigned to you, whose text is Azure’s', async ({ page }) => {
    // Midday in São Paulo: "five minutes ago" is still today (a few minutes after midnight it reads "ontem").
    await page.clock.install({ time: new Date('2026-11-25T15:00:00Z') });
    await page.goto('/#tarefas');
    await expect(page.getByText(/Seus cards do Azure, conferidos há 5 min/)).toBeVisible();
    await page.getByRole('button', { name: 'Atualizar cards' }).click();
    await expect(page.getByRole('status')).toContainText('1 card novo chegou.');

    const card = page.getByRole('region', { name: 'A fazer' }).getByRole('link', { name: /Exportar o extrato em CSV/ });
    await expect(card).toBeVisible();
    await card.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Exportar o extrato em CSV' })).toBeVisible();
    await expect(page.getByText('Card 5140', { exact: true })).toBeVisible();
    const asked = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'O que foi pedido' }) });
    await expect(asked).toContainText('O título, a descrição e os critérios vêm do card. Para mudar, mude no Azure.');
    await expect(asked).toContainText('O financeiro quer abrir o extrato no Excel.');
    await expect(asked.getByRole('button', { name: 'Corrigir' })).toHaveCount(0);

    // Asking again brings nothing new.
    await page.getByRole('navigation').getByRole('link', { name: 'Tarefas' }).click();
    await page.getByRole('button', { name: 'Atualizar cards' }).click();
    await expect(page.getByRole('status')).toContainText('Cards atualizados.');
  });
});

test.describe('the local AI', () => {
  test('its files are chosen, checked and kept; "Testar" says how fast each model is; a model can be deleted', async ({ page }) => {
    await page.goto('/#ajustes');
    const panel = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'IA local', exact: true }) });
    await expect(panel.getByText('Pronta: Qwen3-Embedding 0.6B, 639 MB.')).toBeVisible();
    await expect(panel.getByText('Falta o arquivo.')).toBeVisible();
    await expect(panel.getByRole('switch', { name: 'IA do jardineiro' })).toBeDisabled();
    await expect(panel.getByRole('link', { name: 'Abrir a página dos arquivos' })).toHaveAttribute('href', /github\.com\/.+\/releases/);

    await panel.getByRole('button', { name: 'Escolher arquivos' }).click();
    await expect(panel.getByRole('status')).toContainText('Conferindo os arquivos');
    await expect(panel.getByText('Pronto: Qwen3.5 4B.')).toBeVisible();
    await expect(panel.getByText('Pronta: Qwen3.5 4B, 2,7 GB.')).toBeVisible();
    await expect(panel.getByRole('switch', { name: 'IA do jardineiro' })).toBeChecked();
    // What it needs to work, said once its model is here.
    await expect(panel.getByText('Trabalha com o computador parado há 5 minutos, na tomada, fora de reunião e com 4,4 GB de memória livre.')).toBeVisible();

    await panel.getByRole('button', { name: 'Testar' }).click();
    await expect(panel.getByText('Carregou em 1,2 s e lê 9 textos por segundo.')).toBeVisible();
    await expect(panel.getByText('Carregou em 2,4 s e escreve cerca de 1,7 palavras por segundo.')).toBeVisible();

    // The prototype does now what the app does by itself while the computer rests.
    await panel.getByRole('button', { name: 'Simular uma rodada da IA local' }).click();
    await expect(panel.getByText('Última vez agora: olhou 4 pares de notas e mudou 2 notas (veja no Cérebro).')).toBeVisible();

    // Turned off, it stays on the computer and does nothing.
    await panel.getByRole('switch', { name: 'IA do jardineiro' }).click();
    await expect(panel.getByRole('switch', { name: 'IA do jardineiro' })).not.toBeChecked();

    await panel.getByRole('button', { name: 'Apagar Qwen3.5 4B' }).click();
    await expect(panel.getByText('Falta o arquivo.')).toBeVisible();
  });

  test('what a round of the local AI did shows in the Cérebro, said so, with its reason and Desfazer', async ({ page }) => {
    await page.goto('/#ajustes');
    const panel = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'IA local', exact: true }) });
    await panel.getByRole('button', { name: 'Escolher arquivos' }).click();
    await expect(panel.getByText('Pronta: Qwen3.5 4B, 2,7 GB.')).toBeVisible();
    await panel.getByRole('button', { name: 'Simular uma rodada da IA local' }).click();
    await expect(panel.getByText(/^Última vez agora/)).toBeVisible();

    await page.getByRole('link', { name: 'Cérebro' }).click();
    const learned = page.getByRole('region', { name: 'Aprendi esta semana' });
    const same = learned.getByRole('listitem').filter({ hasText: 'A IA local viu que esta nota dizia o mesmo que outra' });
    await expect(same.getByText('IA local', { exact: true })).toBeVisible();
    await expect(same).toContainText('Motivo: As duas dizem o mesmo, com outras palavras.');
    // A conflict waiting for the person gets what the local AI saw.
    await expect(page.getByRole('region', { name: 'Para conferir' })).toContainText('A IA local diz: Uma diz onde era; a outra diz onde ficou agora.');

    await same.getByRole('button', { name: /^Desfazer/ }).click();
    await expect(page.getByRole('status')).toContainText('Desfeito.');
    await expect(same.getByRole('button', { name: /^Desfazer/ })).toHaveCount(0);
  });
});
