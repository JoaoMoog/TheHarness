import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

/**
 * Abre uma aba de dentro da tela (as da tarefa e as da tela de Agentes). O nome
 * vale pelo começo: "Detalhes" também acha "Detalhes 2 (2 pendências abertas)".
 */
export async function openTab(page: Page, name: string): Promise<void> {
  await page.getByRole('tab', { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).first().click();
}

/** Abre uma aba da coluna da esquerda da Sala: Minhas tarefas ou O time. */
export async function openSideTab(page: Page, name: 'Minhas tarefas' | 'O time'): Promise<void> {
  await page.getByRole('tablist', { name: 'Partes da coluna da esquerda' }).getByRole('tab', { name, exact: true }).click();
}

/**
 * Mostra os blocos da Sala guardados por não terem nada a dizer agora ("Tudo
 * certo") ou por serem de outra hora do dia ("Para depois"). Os testes rodam a
 * qualquer hora: assim o bloco aparece seja qual for o momento do dia.
 */
export async function showQuietBlocks(page: Page): Promise<void> {
  await page.getByRole('heading', { level: 1, name: 'Sala de controle' }).waitFor();
  const lines = page.getByRole('region', { name: 'Blocos guardados' });
  if (await lines.count()) await lines.getByRole('button', { name: 'Mostrar todos' }).click();
}

/** Abre "Mais ações", no alto da Sala. */
export async function openMoreActions(page: Page): Promise<void> {
  await page.getByRole('group', { name: 'Ações rápidas' }).getByRole('button', { name: 'Mais ações' }).click();
}

/**
 * Abre a caixa do sino em "Precisa de mim", num filtro: Aprovar, Revisar PR,
 * Prazos (o antigo Parado e prazos), Novidades ou Avisos.
 */
export async function openNeeds(page: Page, filter: 'Tudo' | 'Aprovar' | 'Revisar PR' | 'Prazos' | 'Novidades' | 'Avisos'): Promise<void> {
  await page.locator('[data-alerts-button]').click();
  // O sino abre em "Para aprovar" quando há o que aprovar (0.44.0): a aba "Precisa de mim" vem com um clique.
  await page.getByRole('dialog', { name: 'Caixa do Maestro' }).getByRole('tab', { name: /Precisa de mim/ }).click();
  await page.getByRole('dialog', { name: 'Caixa do Maestro' }).locator('label').filter({ hasText: new RegExp(`^${filter} \\d+$`) }).click();
}

/**
 * Abre a linha de um agente na aba Agentes da tarefa (a lista só) e devolve o
 * que abriu dentro dela. `agent`: prevalidator, reproducer, fixer, tester,
 * cloudformation ou analyst.
 */
export async function openAgent(page: Page, agent: string): Promise<Locator> {
  const agents = page.getByRole('tab', { name: /^Agentes/ }).first();
  if ((await agents.getAttribute('aria-selected')) !== 'true') await agents.click();
  const row = page.locator(`[data-agent-row="${agent}"]`);
  const toggle = row.locator('button[aria-expanded]').first();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  return row.locator(':scope > [role="region"]');
}

/** "Agendar Subida": fica em "Mais ações" desde a 0.46.0, para sobrar menos botão à vista na Sala. */
export async function openSchedule(page: Page): Promise<void> {
  await openMoreActions(page);
  await page.getByRole('dialog', { name: 'Mais ações' }).getByRole('button', { name: 'Agendar Subida' }).click();
}

/**
 * Abre "Novo pedido ou card" (o botão do alto da Sala) e devolve a caixa do texto. Desde a 0.59.0 a
 * Sala tem um lugar só para anotar: a caixa repetida dentro de "Minhas tarefas" saiu.
 */
export async function openNote(page: Page): Promise<Locator> {
  await page.getByRole('main').getByRole('button', { name: 'Novo pedido ou card' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Novo pedido ou card' });
  await expect(dialog).toBeVisible();
  return dialog.getByRole('textbox', { name: 'O que pediram' });
}

/**
 * Abre o campo único do alto, "Buscar ou pedir ao Maestro" (0.60.0: a busca e o
 * "Peça ao Maestro" viraram um campo só), e devolve onde se escreve.
 */
export async function openAsk(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Buscar ou pedir ao Maestro' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Buscar' });
  await expect(dialog).toBeVisible();
  return dialog.getByRole('combobox');
}

/** A Saúde e os Serviços no Datadog são um bloco só (0.60.0): escolhe o jeito de ver no seletor do canto. */
export async function showServices(page: Page): Promise<void> {
  await page.getByRole('group', { name: 'Ver a saúde por' }).getByText(/^Datadog/).click();
}

/** A tela Tarefas ("Ver todas" na Sala): filtrar, recolher, atualizar do Azure e o aviso do limite moram ali (0.77.0). */
export async function openMyTasks(page: Page): Promise<Locator> {
  // "Ver todas" leva à tela Tarefas (0.77.0), com a lista inteira, os filtros e o aviso do limite.
  await page.getByRole('link', { name: 'Ver todas' }).first().click();
  const screen = page.getByRole('main');
  await screen.getByRole('heading', { level: 1, name: 'Tarefas' }).waitFor();
  return screen;
}

/** O campo de comentar no card mora em "Mais" da tarefa atual (0.61.0). */
export async function openComment(page: Page): Promise<Locator> {
  await page.locator('[data-next-step]').getByRole('button', { name: /^Mais/ }).first().click();
  await page.getByRole('button', { name: 'Comentar no card' }).click();
  return page.getByLabel('Comentar no card');
}

/** "PRs para revisar" mora em "Mais ações" desde que os números da Sala saíram (0.64.0). */
export async function openReviews(page: Page): Promise<Locator> {
  await openMoreActions(page);
  await page.getByRole('dialog', { name: 'Mais ações' }).getByRole('button', { name: 'PRs para revisar' }).click();
  const dialog = page.getByRole('dialog', { name: 'PRs para revisar' });
  await dialog.waitFor();
  return dialog;
}

/** "O que sobe" da próxima Subida: em "Mais ações", desde que os números da Sala saíram (0.64.0). */
export async function openNextRelease(page: Page): Promise<void> {
  await openMoreActions(page);
  await page.getByRole('dialog', { name: 'Mais ações' }).getByRole('button', { name: /^Próxima Subida/ }).click();
}

/**
 * "Uma coisa por vez" (0.79.0): sair de uma tarefa em andamento para outra
 * pergunta antes pelo fio. Os testes que só querem trocar seguem sem guardar.
 */
export async function passSwitch(page: Page): Promise<void> {
  const ask = page.getByRole('dialog', { name: 'Antes de trocar de tarefa' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Trocar sem guardar' }).click();
  await expect(ask).toHaveCount(0);
}

/** Abre o "Mais" no alto da tarefa (18/12): Esperando alguém, Começar hotfix e Excluir tarefa ficam ali. */
export async function openTaskMore(page: Page): Promise<void> {
  await page.locator('[data-task-more]').click();
}

/**
 * Em Conexões, cada conexão é um cartão pequeno (18/12): o cartão inteiro, com
 * entrar, testar e sair, abre num modal com o nome dela. Fecha o que estiver
 * aberto antes.
 */
export async function openConnection(page: Page, name: string): Promise<Locator> {
  const dialog = page.getByRole('dialog', { name, exact: true });
  if (await dialog.isVisible()) return dialog;
  if ((await page.getByRole('dialog').count()) > 0) {
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await page.locator('[data-connection-tile]').filter({ has: page.getByRole('heading', { level: 2, name, exact: true }) }).getByRole('button').click();
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Nos Ajustes, abre todos os "Mais opções" fechados (o que quase ninguém muda fica lá, 18/12). */
export async function showMoreOptions(page: Page): Promise<void> {
  const closed = page.locator('[data-more-options] > button[aria-expanded="false"]');
  await expect(page.locator('[data-more-options]').first()).toBeVisible();
  while ((await closed.count()) > 0) await closed.first().click();
}
