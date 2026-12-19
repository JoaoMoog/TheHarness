import { expect, test } from '@playwright/test';
import { passSwitch } from './tabs';

/**
 * Os fluxos de agentes: "Fazer agora" pergunta se a pessoa quer deixar os
 * agentes fazerem e mostra o fluxo do tipo do card; o fluxo anda na tarefa e
 * na tela Agentes; cada agente tem um texto editável, com um modelo padrão
 * para todos; e os fluxos se editam na tela Agentes.
 */

test.describe('fluxos de agentes', () => {
  test('"Fazer agora" num bug mostra o fluxo de bug, e os agentes trabalham um depois do outro', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    await page.getByRole('region', { name: 'Agora' }).getByRole('button', { name: 'Fazer agora: Erro ao gerar segunda via de boleto' }).click();
    await passSwitch(page);
    const ask = page.getByRole('dialog', { name: 'Resolver com o agente?' });
    await expect(ask).toContainText('Este card parece ser bug.');
    await expect(ask.getByRole('combobox', { name: 'Fluxo' })).toHaveValue('bug');
    for (const name of ['Pré-validador', 'Validador', 'Corretor', 'Revisor de código', 'Especialista em teste']) await expect(ask.getByText(name, { exact: true }).first()).toBeVisible();
    await expect(ask).toContainText('o pull request abre como rascunho');
    await ask.getByRole('button', { name: 'Começar com o agente' }).click();
    await expect(ask).toHaveCount(0);

    // O fluxo começou: o da vez fala em cima das abas e a equipe se mexe ao lado delas, sem trocar de aba (18/12).
    await expect(page.getByRole('tab', { name: 'Resumo' })).toHaveAttribute('aria-selected', 'true');
    const crew = page.getByRole('region', { name: 'Agentes trabalhando em Erro ao gerar segunda via de boleto' });
    await expect(crew).toContainText('Lia');
    const team = page.locator('[data-team-peek="working"]');
    await expect(team.locator('svg[data-mascot]')).toHaveCount(5);
    await expect(team).toHaveAccessibleName(/Lia, Teco, Zeca, Olga, Bia/);
    // A equipe termina sorrindo, e o detalhe de cada um continua na aba Agentes.
    await expect(crew).toContainText('Terminamos!', { timeout: 30_000 });
    await page.getByRole('tab', { name: /^Agentes/ }).click();
    // Uma lista só: o fluxo no alto e um agente por linha, na ordem do fluxo.
    const panel = page.getByRole('region', { name: 'Agentes da tarefa' });
    await expect(panel).toContainText('Fluxo de bug');
    await expect(panel.locator('[data-agent-row]').first()).toHaveAttribute('data-agent-row', 'prevalidator');
    await expect(panel).toContainText('Terminou', { timeout: 30_000 });
    await expect(panel.locator('[data-agent-row="tester"]')).toHaveAttribute('data-state', 'done');
  });

  test('a tela Agentes mostra quem está trabalhando, ao vivo', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    await page.getByRole('region', { name: 'Agora' }).getByRole('button', { name: 'Fazer agora: Erro ao gerar segunda via de boleto' }).click();
    await passSwitch(page);
    await page.getByRole('dialog', { name: 'Resolver com o agente?' }).getByRole('button', { name: 'Começar com o agente' }).click();
    await page.goto('/#agentes');
    const live = page.getByRole('region', { name: 'Trabalhando agora' });
    await expect(live).toContainText('1 fluxo rodando');
    await expect(live.locator('[data-busy]').first()).toBeVisible();
    await expect(live.locator('[data-task="t-4498"]')).toContainText('Erro ao gerar segunda via de boleto');
    // O fluxo termina; os agentes do VS Code do exemplo continuam ali, cada um no seu card.
    await expect(live.locator('[data-task="t-4498"]')).toHaveCount(0, { timeout: 30_000 });
    await expect(live.locator('[data-vscode-agents]')).toContainText('GitHub Copilot');
  });

  test('"Não perguntar de novo" desliga a pergunta, e a tela Agentes liga de volta', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    await page.getByRole('region', { name: 'Agora' }).getByRole('button', { name: 'Fazer agora: Erro ao gerar segunda via de boleto' }).click();
    await passSwitch(page);
    const ask = page.getByRole('dialog', { name: 'Resolver com o agente?' });
    await ask.getByRole('checkbox', { name: /Não perguntar de novo/ }).check();
    await ask.getByRole('button', { name: 'Eu mesmo faço' }).click();
    await expect(page.getByRole('region', { name: 'Agora' })).toContainText('Você está nesta tarefa agora.');
    await page.goto('/#agentes');
    await page.getByRole('tab', { name: /^Agora/ }).click();
    await expect(page.getByRole('switch', { name: 'Perguntar ao clicar em "Fazer agora"' })).not.toBeChecked();
  });

  test('editar um agente e o modelo padrão: as regras aparecem como vão para a IA', async ({ page }) => {
    await page.goto('/#agentes');
    await page.getByRole('tab', { name: 'Equipe' }).click();
    await page.getByRole('button', { name: 'Editar Corretor' }).click();
    const dialog = page.getByRole('dialog', { name: 'O jeito do Corretor' });
    await dialog.getByRole('textbox', { name: 'O que ele não deve fazer' }).fill('Não mexer em migrations.\nNão trocar bibliotecas.');
    await expect(dialog.getByRole('complementary', { name: 'Como vai para a IA' })).toContainText('Não mexer em migrations.');
    await dialog.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByRole('status')).toContainText('Texto do agente salvo.');
    await expect(page.locator('li', { has: page.getByRole('button', { name: 'Editar Corretor' }) })).toContainText('Texto seu');

    await page.getByRole('button', { name: 'Modelo padrão' }).click();
    const base = page.getByRole('dialog', { name: 'Modelo padrão de todos os agentes' });
    await base.getByRole('textbox', { name: 'O que ele deve fazer' }).fill('Responder sempre em português.');
    await base.getByRole('button', { name: 'Salvar' }).click();
    await page.getByRole('button', { name: 'Editar Validador' }).click();
    await expect(page.getByRole('dialog', { name: 'O jeito do Validador' })).toContainText('Responder sempre em português.');
  });

  test('cada agente tem um nível (Econômico, Equilibrado, Caprichado), e dá para fixar um modelo no "Editar"', async ({ page }) => {
    await page.goto('/#agentes');
    await page.getByRole('tab', { name: 'Equipe' }).click();
    const panel = page.getByRole('region', { name: 'Modelos de IA' });
    await expect(panel).toContainText('na sua conta do GitHub Copilot');
    // Quem escreve código usa o modelo "para código" (a Fusion High); o resto, o "para o resto" (o Haiku 5.5); o especialista em teste a pessoa já fixou.
    await expect(page.getByTestId('agent-model-fixer')).toContainText('Copilot Fusion High');
    await expect(page.getByTestId('agent-model-fixer')).toContainText('Caprichado');
    await expect(page.getByTestId('agent-model-organizer')).toContainText('Claude Haiku 5.5 · raciocínio baixo');
    await expect(page.getByTestId('agent-model-organizer')).toContainText('Econômico');
    await expect(page.getByTestId('agent-model-tester')).toContainText('Fixado por você');

    // O redator sobe para o Caprichado: o modelo vem da lista, sem escolher nome.
    await page.getByRole('button', { name: 'Editar Redator' }).click();
    const writer = page.getByRole('dialog', { name: 'O jeito do Redator' });
    const levels = writer.getByRole('group', { name: 'Nível do modelo' });
    await expect(levels.getByRole('radio', { name: 'Econômico (padrão)' })).toBeChecked();
    await levels.getByText('Caprichado', { exact: true }).click();
    await expect(writer.getByTestId('agent-level-uses-writer')).toContainText('Copilot Fusion High');
    await writer.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByTestId('agent-model-writer')).toContainText('Caprichado');
    await expect(page.getByTestId('agent-model-writer')).toContainText('Copilot Fusion High');

    // Fixar um modelo exato fica recolhido, para quem quiser.
    await page.getByRole('button', { name: 'Editar Corretor' }).click();
    const dialog = page.getByRole('dialog', { name: 'O jeito do Corretor' });
    await expect(dialog.getByRole('combobox', { name: 'Modelo', exact: true })).toBeHidden();
    await dialog.getByRole('button', { name: 'Fixar um modelo (avançado)' }).click();
    await expect(dialog.getByRole('combobox', { name: 'Modelo', exact: true })).toHaveValue('');
    await dialog.getByRole('combobox', { name: 'Modelo', exact: true }).selectOption({ label: 'Claude Opus 5.5' });
    await expect(dialog).toContainText('3× o preço base');
    await dialog.getByRole('combobox', { name: 'Raciocínio' }).selectOption({ label: 'máximo' });
    await dialog.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByTestId('agent-model-fixer')).toContainText('Claude Opus 5.5 · raciocínio máximo');
    await expect(page.getByTestId('agent-model-fixer')).toContainText('Fixado por você');

    await panel.getByRole('button', { name: 'Atualizar lista' }).click();
    await expect(page.getByRole('status')).toContainText('Lista de modelos atualizada.');
  });

  test('editar um fluxo: tirar um passo, marcar "esperar meu ok" e salvar', async ({ page }) => {
    await page.goto('/#agentes');
    await page.getByRole('tab', { name: /^Agora/ }).click();
    const flows = page.getByRole('region', { name: 'Fluxos de agentes' });
    await flows.getByRole('button', { name: 'Editar: Fluxo de bug' }).click();
    // 0.128.0: uma linha por fluxo; editar abre o modal.
    const form = page.getByRole('form', { name: 'Editar: Fluxo de bug' });
    await form.getByRole('button', { name: 'Tirar Especialista em teste' }).click();
    await form.locator('li', { hasText: 'Corretor' }).getByRole('checkbox', { name: 'Esperar meu ok antes' }).check();
    await form.getByRole('button', { name: 'Salvar fluxo' }).click();
    await expect(page.getByRole('status')).toContainText('Fluxo salvo.');
    const bug = flows.locator('[data-flow="bug"]');
    await expect(bug.locator('[data-agent="tester"]')).toHaveCount(0);
    await expect(bug).toContainText('Esperar meu ok antes');
    await flows.getByRole('button', { name: 'Voltar aos fluxos de fábrica' }).click();
    await expect(bug.locator('[data-agent="tester"]')).toHaveCount(1);
  });
});
