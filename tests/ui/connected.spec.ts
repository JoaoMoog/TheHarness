import { expect, test } from '@playwright/test';
import { openAgent, openConnection, openTab, openMyTasks } from './tabs';
import type { Page } from '@playwright/test';

/**
 * O desenho da conexão com o Azure DevOps e o GitHub Copilot, os valores em
 * Ajustes › Administração, a pré-validação e o Cérebro, como o protótipo os
 * mostra (o mesmo código do app, com serviços de mentira do lado de fora).
 */

const card = (page: Page, name: string) => openConnection(page, name);

test.describe('conectar com um botão', () => {
  test('o Azure DevOps faz login, pergunta quais projetos e acha os repositórios no computador', async ({ page }) => {
    await page.goto('/#conexoes');
    const azure = await card(page, 'Azure DevOps');
    await expect(azure).toContainText('Conectado como voce@empresa.com.br pelo Azure CLI');
    await azure.getByRole('button', { name: 'Desconectar' }).click();
    await expect(azure.getByText('Desconectado')).toBeVisible();

    // O endereço que ele tinha continua lá; conectar de novo passa pelo login da Microsoft.
    await expect(azure.getByLabel('Endereço da organização')).toHaveValue('https://dev.azure.com/empresa');
    await azure.getByRole('button', { name: 'Conectar' }).click();
    await expect(azure.getByText('Termine o login da Microsoft na janela que abriu, ou no navegador.')).toBeVisible();

    // Os projetos já em uso vêm marcados; um novo é marcado pela pessoa.
    const projects = azure.getByRole('group', { name: 'Em quais projetos você trabalha? Cada um vira um sistema.' });
    await expect(projects.getByRole('checkbox', { name: 'Pagamentos MM' })).toBeChecked();
    await expect(projects.getByRole('checkbox', { name: 'Pagamentos MM' })).toBeDisabled();
    await projects.getByText('Testes Internos').click();
    await azure.getByRole('button', { name: 'Continuar' }).click();

    await expect(azure.getByText('Conectado', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: 'Testes Internos' })).toBeVisible();
    const repositories = await card(page, 'Pastas do computador');
    await expect(repositories).toContainText('repositórios no computador');

    // O repositório do projeto novo não está no computador: um botão clona e já liga ao sistema.
    await expect(repositories).toContainText('falta clonar 1');
    await repositories.getByRole('button', { name: 'Clonar o que falta' }).click();
    await expect(page.getByRole('status')).toContainText('Clonei 1 repositório.', { timeout: 10_000 });
    await expect(repositories.getByRole('button', { name: 'Clonar o que falta' })).toHaveCount(0);
  });

  test('o GitHub Copilot baixa o motor uma vez, faz login no GitHub e pode ser testado', async ({ page }) => {
    await page.goto('/#conexoes');
    const copilot = await card(page, 'GitHub Copilot');
    await expect(copilot).toContainText('312 créditos de IA usados este mês');
    await copilot.getByRole('button', { name: 'Testar IA' }).click();
    await expect(page.getByRole('status')).toContainText('O Copilot respondeu. A IA está liberada para você.');

    // O login do próprio GitHub, no navegador.
    await copilot.getByRole('button', { name: 'Desconectar' }).click();
    await copilot.getByRole('button', { name: 'Conectar' }).click();
    await expect(copilot.getByRole('progressbar')).toBeVisible();
    await expect(copilot.getByText('Termine o login do GitHub no navegador que abriu. Depois volte para cá.')).toBeVisible({ timeout: 10_000 });
    await expect(copilot).toContainText('Conectado como voce-empresa com a sua conta do GitHub', { timeout: 10_000 });

    // Ou um código para digitar lá, quando o navegador não consegue voltar para o app. O motor não é baixado de novo.
    await copilot.getByRole('button', { name: 'Desconectar' }).click();
    await copilot.getByRole('button', { name: 'Conectar' }).click();
    await copilot.getByRole('button', { name: 'Usar um código' }).click();
    await expect(copilot.getByText('B7F4-29QK')).toBeVisible({ timeout: 10_000 });
    await expect(copilot.getByRole('progressbar')).toHaveCount(0);
    await expect(copilot.getByRole('button', { name: 'Copiar código e abrir o GitHub' })).toBeVisible();
    await expect(copilot).toContainText('Conectado como voce-empresa com o código do GitHub', { timeout: 10_000 });

    // Uma conta da empresa: o GitHub com domínio próprio pede o endereço; a EMU entra pelo login da Microsoft.
    await copilot.getByRole('button', { name: 'Desconectar' }).click();
    const account = copilot.getByRole('combobox', { name: 'Qual conta do GitHub' });
    await account.selectOption({ label: 'GitHub da empresa com domínio próprio (.ghe.com)' });
    await copilot.getByRole('button', { name: 'Conectar' }).click();
    await expect(copilot).toContainText('Falta o endereço do GitHub da empresa.');
    await account.selectOption({ label: 'Conta gerenciada pela empresa (EMU), com o login da Microsoft' });
    await expect(copilot).toContainText('A empresa precisa ligar o GitHub ao Entra ID por OIDC');
    await expect(copilot.getByRole('textbox', { name: 'Endereço do GitHub da empresa' })).toHaveCount(0);
    await copilot.getByRole('button', { name: 'Conectar' }).click();
    await expect(copilot).toContainText('Conectado como voce-empresa', { timeout: 10_000 });
  });

  test('a AWS entra pelo login da AWS no navegador, com um botão só, e não é IA', async ({ page }) => {
    await page.goto('/#conexoes');
    const aws = await card(page, 'AWS');
    await expect(aws.getByText('Desconectado')).toBeVisible();
    await expect(aws).toContainText('Produção e custos');
    // Região e perfil ficam guardados em "Outras formas de entrar"; o caminho principal não pede nada, nem modelo de IA.
    await expect(aws.getByLabel('Região da AWS')).toBeHidden();
    await expect(aws.getByLabel('Modelo')).toHaveCount(0);
    await aws.getByRole('button', { name: 'Entrar na AWS' }).click();
    await expect(aws).toContainText('Termine o login da AWS no navegador que abriu');
    await expect(aws.getByRole('button', { name: 'Usar um código' })).toHaveCount(0);
    await expect(aws).toContainText('com o login da AWS no navegador', { timeout: 10_000 });
    await expect(aws).toContainText('A IA do app é o seu GitHub Copilot.');
  });

  test('a AWS ainda entra com a região e o perfil; o Testar só confere a conta', async ({ page }) => {
    await page.goto('/#conexoes');
    const aws = await card(page, 'AWS');
    await expect(aws.getByText('Desconectado')).toBeVisible();
    await aws.getByText('Outras formas de entrar e opções').click();
    await expect(aws.getByLabel('Chave do Bedrock (opcional)')).toHaveCount(0);
    await aws.getByLabel('Região da AWS').fill('sa-east-1');
    await aws.getByLabel('Perfil da AWS (opcional)').fill('empresa-dev');
    await aws.getByRole('button', { name: 'Conectar com perfil' }).click();
    await expect(aws).toContainText('com o perfil da AWS', { timeout: 10_000 });
    // Não há mais "Usar esta IA": a IA é sempre o Copilot.
    await expect(aws.getByRole('button', { name: 'Usar esta IA' })).toHaveCount(0);
    await expect(aws.getByRole('button', { name: 'Testar IA' })).toHaveCount(0);
    await aws.getByRole('button', { name: 'Testar', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('A AWS respondeu: a entrada está valendo.');
  });

  test("o calendário do Microsoft 365 faz login com o aplicativo da TI, pelo navegador ou com um código", async ({ page }) => {
    await page.goto('/#conexoes');
    const calendar = await card(page, 'Microsoft 365');
    await expect(calendar).toContainText('Conectado como voce@empresa.com.br pelo navegador');
    await expect(calendar).toContainText('O app só lê o calendário. O nome das reuniões fica neste computador e não vai para a IA.');
    await calendar.getByRole('button', { name: 'Desconectar' }).click();
    await expect(calendar.getByText('Desconectado')).toBeVisible();

    // Sem o ID do aplicativo que a TI registrou, o card pede esse ID.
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

  test('cada sistema diz se a IA pode ler o código dele', async ({ page }) => {
    await page.goto('/#conexoes');
    const system = page.getByRole('region', { name: 'Approver' });
    const allowed = system.getByRole('switch', { name: 'A IA pode ler o código deste sistema' });
    await expect(allowed).toHaveAttribute('aria-checked', 'true');
    await allowed.click();
    await expect(allowed).toHaveAttribute('aria-checked', 'false');

    // Uma tarefa desse sistema não pode mais ir para a IA, e diz por quê.
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Sala/ }).click();
    await page.getByRole('list', { name: 'As outras' }).getByRole('link', { name: /Filtro por centro de custo/ }).click();
    const panel = await openAgent(page, 'prevalidator');
    await expect(panel.getByRole('button', { name: 'Pré-validar de novo' })).toHaveCount(0);
  });
});

test.describe('Ajustes › Avançado', () => {
  test('mostra só o que nenhum login preenche, confere os valores e guarda os tokens num sentido só', async ({ page }) => {
    await page.goto('/#ajustes');
    await page.getByRole('navigation', { name: 'Partes de Ajustes' }).getByRole('link', { name: 'Avançado' }).click();
    const panel = page.getByRole('main');
    // O que o login, os cartões de Conexões e as perguntas de Geral preenchem não aparece mais (0.68.0).
    await expect(panel.getByRole('heading', { level: 2 })).toHaveText(['Rede da empresa', 'Atualizações do Maestro', 'Motor do Copilot', 'Produção na AWS', 'Datadog', 'IA local']);
    await expect(panel.getByRole('textbox', { name: /Endereço da organização/ })).toHaveCount(0);
    await expect(panel.getByText('AZURE_DEVOPS_PAT')).toHaveCount(0);
    await expect(panel.getByText('PR_LIMITE_LINHAS')).toHaveCount(0);
    await expect(panel.getByRole('searchbox')).toHaveCount(0);

    const tag = panel.getByRole('textbox', { name: /Custo da AWS: tag do sistema/ });
    await tag.fill('sistema');
    await tag.press('Enter');
    await expect(page.getByRole('status')).toContainText('Custo da AWS: tag do sistema salvo.');
    await expect(tag).toHaveValue('sistema');

    // Um token entra uma vez e nunca mais aparece.
    await panel.getByRole('button', { name: /^(Trocar|Guardar): Proxy$/ }).click();
    const proxy = panel.getByRole('textbox', { name: /^Proxy/ });
    await expect(proxy).toHaveAttribute('type', 'password');
    await proxy.fill('http://usuario:senha@proxy:8080');
    await panel.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Proxy guardado, cifrado.');
    await expect(page.locator('input[value="http://usuario:senha@proxy:8080"]')).toHaveCount(0);

    // A configuração de um colega: o que é conhecido é aplicado, mesmo o que não aparece mais; os tokens ficam de fora.
    await panel.getByRole('button', { name: 'Colar configuração' }).click();
    const paste = page.getByRole('dialog', { name: 'Colar configuração' });
    await paste.getByLabel('Configuração').fill('AZURE_DEVOPS_ORG=https://dev.azure.com/empresa\nCOPILOT_GITHUB_TOKEN=ghp_nada\nSAUDE_LOGS=/ecs/portal-prod\n');
    await paste.getByRole('button', { name: 'Aplicar' }).click();
    await expect(page.getByRole('status')).toContainText('2 valores aplicados; ignorados: COPILOT_GITHUB_TOKEN.');
    await expect(panel.getByRole('textbox', { name: /Saúde: grupos de logs/ })).toHaveValue('/ecs/portal-prod');
  });
});

test.describe('o token pessoal saiu do Avançado', () => {
  test('fica em "Outras formas de entrar", no cartão do Azure DevOps, e nunca mais aparece', async ({ page }) => {
    await page.goto('/#conexoes');
    const azure = await openConnection(page, 'Azure DevOps');
    await azure.getByRole('button', { name: 'Desconectar' }).click();
    await azure.getByText('Outras formas de entrar').click();
    const token = azure.getByLabel('Token pessoal do Azure DevOps');
    await expect(token).toHaveAttribute('type', 'password');
    await expect(azure.getByRole('button', { name: 'Entrar com o token' })).toBeDisabled();
    await token.fill('um-token-de-mentira');
    await azure.getByRole('button', { name: 'Entrar com o token' }).click();
    await expect(page.locator('input[value="um-token-de-mentira"]')).toHaveCount(0);
  });
});

test.describe('a pré-validação e o Cérebro', () => {
  test('mostra o que a IA achou, e uma correção vira nota no Cérebro', async ({ page }) => {
    await page.goto('/#tarefa-5133');
    const panel = await openAgent(page, 'prevalidator');
    await expect(panel).toContainText('Na lista de pedidos do Approver, incluir um filtro por centro de custo');
    await expect(panel).toContainText('Tamanho: Média');
    await expect(panel).toContainText('Leu approver-web (master');
    const where = panel.getByRole('region', { name: 'Onde mexer' });
    await expect(where.getByText('Corrigido')).toBeVisible();

    // A pessoa diz que a IA errou um, e escreve o que é.
    const controller = where.getByRole('listitem').filter({ hasText: 'PedidosController.cs' });
    await controller.getByRole('button', { name: 'Não é isso' }).click();
    await controller.getByLabel('O que é, então?').fill('A consulta da lista fica no PedidosQuery.cs, não no controller.');
    await controller.getByRole('button', { name: 'Guardar no cérebro' }).click();
    await expect(controller).toContainText('A consulta da lista fica no PedidosQuery.cs, não no controller.');
    await expect(controller.getByRole('link', { name: 'Guardado no cérebro.' })).toBeVisible();

    // As dúvidas são copiadas para perguntar no Teams; uma resposta também ensina o Cérebro.
    const questions = panel.getByRole('region', { name: 'Dúvidas para quem pediu' });
    await expect(questions.getByRole('button', { name: 'Copiar as dúvidas' })).toBeVisible();
    const many = questions.getByRole('listitem').filter({ hasText: 'mais de um centro de custo' });
    await many.getByRole('button', { name: 'Já sei a resposta' }).click();
    await many.getByLabel('Qual é a resposta?').fill('Sim, pode escolher vários.');
    await many.getByRole('button', { name: 'Guardar no cérebro' }).click();
    await expect(many).toContainText('Respondida');

    await controller.getByRole('link', { name: 'Guardado no cérebro.' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Cérebro' })).toBeVisible();
    await page.locator('label', { has: page.getByRole('radio', { name: 'Lista' }) }).click();
    await expect(page.getByRole('listitem').filter({ hasText: 'PedidosQuery.cs' })).toContainText('A IA tinha dito: “A consulta da lista precisa aceitar o centro de custo.”');
    await expect(page.getByRole('listitem').filter({ hasText: 'Sim, pode escolher vários.' })).toBeVisible();
  });

  test('um card novo é pré-validado com um clique, e o resultado fica na tarefa', async ({ page }) => {
    await page.goto('/#sala');
    // O card que chegou diz isso na linha da tarefa, na Sala.
    const arrived = page.getByRole('list', { name: 'As outras' }).getByRole('listitem').filter({ hasText: 'Aviso de pagamento recusado' });
    await expect(arrived).toContainText('Card novo');
    await arrived.getByRole('link', { name: /Aviso de pagamento recusado/ }).click();
    const panel = await openAgent(page, 'prevalidator');
    await expect(panel).toContainText('A IA lê o código de portal-api, portal-web, portal-conciliacao');
    await panel.getByRole('button', { name: 'Pré-validar com IA' }).click();
    await expect(page.getByRole('status')).toContainText('A IA começou a ler o código. Pode seguir trabalhando.');
    await expect(panel).toContainText('Lendo portal-api');
    await expect(panel.getByRole('region', { name: 'Onde mexer' })).toBeVisible({ timeout: 15_000 });
    await expect(panel).toContainText(/Usou \d+ coisas? do Cérebro/);

    // O card veio vago: a IA sugere critérios de aceite e como testar, e as dúvidas vão para o autor no card.
    const draft = panel.getByRole('region', { name: 'Card bem escrito' });
    await expect(draft).toContainText('Como testar');
    await draft.getByRole('button', { name: 'Usar no card' }).click();
    await expect(page.getByRole('status')).toContainText('Critérios e passos de teste foram para o card.');
    await expect(draft.getByRole('button', { name: 'Usar no card' })).toHaveCount(0);
    await panel.getByRole('button', { name: 'Perguntar ao autor no card' }).click();
    await expect(page.getByRole('status')).toContainText('Dúvidas enviadas como comentário no card.');
  });

  test('no Cérebro dá para buscar e ensinar à mão, e uma nota pode ser mudada ou esquecida', async ({ page }) => {
    await page.goto('/#cerebro');
    await page.locator('label', { has: page.getByRole('radio', { name: 'Lista' }) }).click();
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

  test('o Cérebro se monta sozinho a partir dos projetos escolhidos, e diz o que já leu de cada repositório', async ({ page }) => {
    await page.goto('/#cerebro');
    await page.locator('label', { has: page.getByRole('radio', { name: 'Lista' }) }).click();
    const study = page.getByRole('region', { name: 'O que já li dos seus projetos' });
    await expect(study).toContainText('Você não precisa ensinar nada.');
    const portal = study.getByRole('region', { name: 'Portal de Pagamentos MM' });
    await expect(portal.getByRole('listitem')).toHaveCount(3);
    const api = portal.getByRole('listitem').filter({ hasText: 'portal-api' });
    await expect(api).toContainText(/Lido .+ · \d+ notas?/);
    await expect(api).toContainText('A IA também leu o código');
    // Ninguém precisa pedir; "Ler de novo" é só para não esperar.
    await api.getByRole('button', { name: 'Ler de novo: portal-api' }).click();
    await expect(page.getByRole('status')).toContainText('Lendo os projetos de novo.');
    await expect(api).toContainText(/Lido agora · \d+ notas/, { timeout: 15_000 });
    const note = page.getByRole('main').getByRole('listitem').filter({ hasText: 'Para rodar os testes do portal-api, use dotnet test.' }).filter({ hasText: 'lido do projeto' });
    await expect(note).toContainText('como fazer · lido do projeto');
    await expect(page.getByRole('region', { name: 'Aprendi esta semana' })).toContainText('Aprendi com a leitura do projeto.');
  });

  test('o Cérebro mostra o que aprendeu na semana, só pergunta o que não consegue decidir e guarda o que arquivou', async ({ page }) => {
    await page.goto('/#cerebro');
    await page.locator('label', { has: page.getByRole('radio', { name: 'Lista' }) }).click();
    // Duas notas discordam, e a nova veio de outra pessoa: a pessoa resolve com um clique.
    const review = page.getByRole('region', { name: 'Para conferir' });
    await expect(review).toContainText('Os PDFs do Portal agora são gerados no portal-web.');
    await expect(review).toContainText('A outra diz: “No Portal, todo PDF');
    await review.getByRole('button', { name: 'Fica a outra' }).click();
    await expect(page.getByRole('status')).toContainText('Pronto: o Cérebro já sabe.');
    await expect(page.getByRole('region', { name: 'Para conferir' })).toHaveCount(0);

    // O que os agentes fizeram sozinhos, cada um com Desfazer; o que deixaram de fora, recolhido.
    const learned = page.getByRole('region', { name: 'Aprendi esta semana' });
    await expect(learned).toContainText('Aprendi com a mensagem de Marina Duarte.');
    await learned.getByRole('button', { name: /^Desfazer: O total do relatório/ }).click();
    await expect(page.getByRole('status')).toContainText('Desfeito.');
    // Desfeito: a nota que ele tinha aprendido sumiu, e as palavras dela também.
    await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: 'é calculado de novo no portal-web' })).toHaveCount(0);
    await expect(page.getByText('7 notas')).toBeVisible();
    await learned.getByText('2 coisas que não guardei').click();
    await expect(learned).toContainText('Hoje a homologação está mais lenta que o normal.');

    // Arquivada, não perdida: ela pode voltar.
    await page.locator('label', { has: page.getByRole('radio', { name: 'Arquivadas' }) }).click();
    await page.getByRole('button', { name: /^Trazer de volta: O Approver usava uma fila do RabbitMQ/ }).click();
    await expect(page.getByRole('status')).toContainText('A nota voltou a ser usada.');
    await page.locator('label', { has: page.getByRole('radio', { name: 'Em uso' }) }).click();
    await expect(page.getByRole('button', { name: /^Editar: O Approver usava uma fila do RabbitMQ/ })).toBeVisible();
  });

  test('"Criar card no Azure" num pedido traz a tarefa pelo card, e o Copilot se oferece para ler os pedidos sozinho', async ({ page }) => {
    await page.goto('/#sala');
    await page.getByRole('list', { name: 'As outras' }).getByRole('listitem').filter({ hasText: 'Precisamos que o aprovador veja o histórico' }).getByRole('button').first().click();
    const request = page.getByRole('dialog', { name: 'Pedidos soltos' });
    await request.getByRole('button', { name: 'Criar card no Azure' }).click();
    const draft = page.getByRole('dialog', { name: 'Confira antes de criar' });
    await draft.getByLabel('Título').fill('Histórico de aprovações na tela do aprovador');
    await draft.getByRole('button', { name: 'Criar o card no Azure' }).click();
    await page.getByRole('dialog', { name: 'Card criado' }).getByRole('button', { name: 'Fechar' }).first().click();
    await expect(page.getByRole('list', { name: 'As outras' }).getByRole('link', { name: /Histórico de aprovações na tela do aprovador/ })).toBeVisible({ timeout: 10_000 });

    // Com a IA lá, o próximo passo é oferecido onde ela foi conectada.
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Ajustes' }).click();
    await page.getByRole('navigation', { name: 'Partes de Ajustes' }).getByRole('link', { name: 'Conexões' }).click();
    const copilot = await openConnection(page, 'GitHub Copilot');
    await copilot.getByRole('button', { name: 'Ligar o Automático' }).click();
    await expect(page.getByRole('status')).toContainText('Automático ligado.');
    await expect(copilot.getByRole('button', { name: 'Ligar o Automático' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Ajustes' }).click();
    await expect(page.getByRole('switch', { name: 'Automático' })).toBeChecked();
  });
});

test.describe('os agentes da tarefa', () => {
  test('"Validar com IA" diz se o cenário acontece; "Pode iniciar" corrige numa branch e abre o pull request', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    const panel = page.getByRole('region', { name: 'Agentes da tarefa' });
    await openAgent(page, 'fixer');
    await expect(panel).toContainText('fix/4521-');

    await (await openAgent(page, 'reproducer')).getByRole('button', { name: 'Validar com IA' }).click();
    await expect(panel.getByText('O cenário acontece no código')).toBeVisible({ timeout: 15_000 });
    await expect(panel.getByRole('heading', { name: 'Como ver acontecer' })).toBeVisible();
    await expect(panel).toContainText('portal-api/src/Pedidos/Validacao.cs:42');

    await panel.getByRole('button', { name: 'Pode iniciar' }).click();
    // Antes do código, a especificação (0.50.0): aprovar já começa o agente.
    await page.getByRole('dialog', { name: /Especificação antes do código/ }).getByRole('button', { name: 'Aprovar e começar' }).click();
    await expect(panel.getByRole('link', { name: 'Abrir o pull request de portal-api' })).toBeVisible({ timeout: 20_000 });
    await expect(panel).toContainText('2 arquivos mudaram');
    await expect(panel.getByRole('heading', { name: 'Confira antes de aprovar' })).toBeVisible();

    // Na Sala, a tarefa diz que a correção espera revisão, com o link do pull request.
    await page.goto('/#sala');
    const card = page.getByRole('region', { name: 'Você está em: Limite do PIX por horário' });
    await expect(card).toContainText('Correção da IA pronta: falta você revisar');
    await expect(card.getByRole('link', { name: 'Abrir o pull request da correção' })).toBeVisible();

    // A aba Agentes conta o que eles fizeram.
    await page.goto('/#agentes');
    await openTab(page, 'Equipe');
    await expect(page.getByRole('heading', { level: 2, name: 'Corretor' })).toBeVisible();
    await openTab(page, 'Agora');
    await expect(page.getByText(/Corrigiu “Limite do PIX por horário” na branch fix\/4521-/)).toBeVisible();
  });
});

test.describe('seus cards no Azure', () => {
  test('"Atualizar cards" traz um card atribuído a você, cujo texto é o do Azure', async ({ page }) => {
    // Meio-dia em São Paulo: "há cinco minutos" ainda é hoje (alguns minutos depois da meia-noite, aparece "ontem").
    await page.clock.install({ time: new Date('2026-11-25T15:00:00Z') });
    await page.goto('/#sala');
    // O botão fica na tela Tarefas (0.77.0) e diz, ao passar o mouse, quando os cards foram lidos.
    // "Atualizar cards" mora no "Mais" da tela Tarefas (18/12).
    await (await openMyTasks(page)).locator('[data-tasks-more]').click();
    const refresh = page.getByRole('button', { name: 'Atualizar cards' });
    await expect(refresh).toHaveAttribute('title', /Seus cards do Azure, conferidos há 5 min/);
    await refresh.click();
    await expect(page.getByRole('status')).toContainText('1 card novo chegou.');
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Sala/ }).click();

    const card = page.getByRole('list', { name: 'As outras' }).getByRole('link', { name: /Exportar o extrato em CSV/ });
    await expect(card).toBeVisible();
    await card.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Exportar o extrato em CSV' })).toBeVisible();
    await expect(page.getByText('Card 5140', { exact: true })).toBeVisible();
    await openTab(page, 'Detalhes');
    const asked = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'O que foi pedido' }) });
    await expect(asked).toContainText('O título, a descrição e os critérios vêm do card. Para mudar, mude no Azure.');
    await expect(asked).toContainText('O financeiro quer abrir o extrato no Excel.');
    await expect(asked.getByRole('button', { name: 'Corrigir' })).toHaveCount(0);

    // Pedir de novo não traz nada novo.
    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: /^Sala/ }).click();
    await (await openMyTasks(page)).locator('[data-tasks-more]').click();
    await page.getByRole('button', { name: 'Atualizar cards' }).click();
    await expect(page.getByRole('status')).toContainText('Cards atualizados.');
  });
});

test.describe('a IA local', () => {
  test('os arquivos dela são escolhidos, conferidos e guardados; "Testar" diz a velocidade de cada modelo; um modelo pode ser apagado', async ({ page }) => {
    await page.goto('/#ajustes');
    const panel = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'IA local', exact: true }) });
    await expect(panel.getByText('Pronta: Qwen3-Embedding 0.6B, 639 MB.')).toBeVisible();
    await expect(panel.getByText('Ainda não está neste computador.')).toBeVisible();
    await expect(panel.getByRole('switch', { name: 'IA do jardineiro' })).toBeDisabled();
    // Sem internet, os arquivos vêm de outro lugar: fica recolhido, o "Baixar" é o caminho de sempre.
    await panel.getByText('Sem internet aqui? Trazer os arquivos de outro lugar').click();
    await expect(panel.getByRole('link', { name: 'Abrir a página dos arquivos' })).toHaveAttribute('href', /github\.com\/.+\/releases/);

    await panel.getByRole('button', { name: 'Escolher arquivos' }).click();
    await expect(panel.getByRole('status')).toContainText('Conferindo os arquivos');
    await expect(panel.getByText('Pronto: Qwen3.5 4B.')).toBeVisible();
    await expect(panel.getByText('Pronta: Qwen3.5 4B, 2,7 GB.')).toBeVisible();
    await expect(panel.getByRole('switch', { name: 'IA do jardineiro' })).toBeChecked();
    // Do que ela precisa para trabalhar, dito assim que o modelo dela está aqui.
    await expect(panel.getByText('Trabalha com o computador parado há 5 minutos, na tomada, fora de reunião e com 4,4 GB de memória livre.')).toBeVisible();

    await panel.getByRole('button', { name: 'Testar' }).click();
    await expect(panel.getByText('Carregou em 1,2 s e lê 9 textos por segundo.')).toBeVisible();
    await expect(panel.getByText('Carregou em 2,4 s e escreve cerca de 1,7 palavras por segundo.')).toBeVisible();

    // O protótipo faz agora o que o app faz sozinho enquanto o computador descansa.
    await panel.getByRole('button', { name: 'Simular uma rodada da IA local' }).click();
    await expect(panel.getByText('Última vez agora: olhou 4 pares de notas e mudou 2 notas (veja no Cérebro).')).toBeVisible();

    // Desligada, ela fica no computador e não faz nada.
    await panel.getByRole('switch', { name: 'IA do jardineiro' }).click();
    await expect(panel.getByRole('switch', { name: 'IA do jardineiro' })).not.toBeChecked();

    await panel.getByRole('button', { name: 'Apagar Qwen3.5 4B' }).click();
    await expect(panel.getByText('Ainda não está neste computador.')).toBeVisible();
  });

  test('"Baixar" traz o modelo sozinho, com o andamento na tela', async ({ page }) => {
    await page.goto('/#ajustes');
    const panel = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'IA local', exact: true }) });
    await panel.getByRole('button', { name: 'Baixar (2,7 GB)' }).click();
    await expect(panel.getByRole('status').filter({ hasText: /^Baixando: \d+%$/ })).toBeVisible();
    await expect(panel.getByText('Pronta: Qwen3.5 4B, 2,7 GB.')).toBeVisible();
    await expect(panel.getByRole('button', { name: /^Baixar/ })).toHaveCount(0);
  });

  test('o que uma rodada da IA local fez aparece no Cérebro, avisado, com o motivo e Desfazer', async ({ page }) => {
    await page.goto('/#ajustes');
    const panel = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'IA local', exact: true }) });
    await panel.getByRole('button', { name: 'Baixar (2,7 GB)' }).click();
    await expect(panel.getByText('Pronta: Qwen3.5 4B, 2,7 GB.')).toBeVisible();
    await panel.getByRole('button', { name: 'Simular uma rodada da IA local' }).click();
    await expect(panel.getByText(/^Última vez agora/)).toBeVisible();

    await page.getByRole('navigation', { name: 'Lugares do app' }).getByRole('link', { name: 'Inteligência' }).click();
    await page.getByRole('navigation', { name: 'Partes de Inteligência' }).getByRole('link', { name: 'Cérebro' }).click();
    await page.locator('label', { has: page.getByRole('radio', { name: 'Lista' }) }).click();
    const learned = page.getByRole('region', { name: 'Aprendi esta semana' });
    const same = learned.getByRole('listitem').filter({ hasText: 'A IA local viu que esta nota dizia o mesmo que outra' });
    await expect(same.getByText('IA local', { exact: true })).toBeVisible();
    await expect(same).toContainText('Motivo: As duas dizem o mesmo, com outras palavras.');
    // Um conflito à espera da pessoa ganha o que a IA local viu.
    await expect(page.getByRole('region', { name: 'Para conferir' })).toContainText('A IA local diz: Uma diz onde era; a outra diz onde ficou agora.');

    await same.getByRole('button', { name: /^Desfazer/ }).click();
    await expect(page.getByRole('status')).toContainText('Desfeito.');
    await expect(same.getByRole('button', { name: /^Desfazer/ })).toHaveCount(0);
  });
});
