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
/**
 * Desde a 0.115.0 a Sala é um painel: Minhas tarefas saiu (as tarefas têm a tela delas) e o time é uma linha por
 * pessoa, com o painel inteiro num modal. "Minhas tarefas" leva à tela Tarefas; "O time" abre o time todo.
 */
export async function openSideTab(page: Page, name: 'Minhas tarefas' | 'O time'): Promise<void> {
  if (name === 'Minhas tarefas') {
    await openMyTasks(page);
    return;
  }
  await page.getByRole('button', { name: 'Ver o time todo' }).click();
}

/**
 * Mostra os blocos da Sala guardados por não terem nada a dizer agora ("Tudo
 * certo") ou por serem de outra hora do dia ("Para depois"). Os testes rodam a
 * qualquer hora: assim o bloco aparece seja qual for o momento do dia.
 */
export async function showQuietBlocks(page: Page): Promise<void> {
  await page.getByRole('heading', { level: 1, name: 'Dashboard' }).waitFor();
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
  // 0.128.0: o botão mora só na barra de cima, em todas as telas (o do Dashboard repetia).
  await page.locator('[data-guide="capture"]').first().click();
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

/** A tela Tarefas ("Ver todas" na Sala): filtrar, recolher, atualizar do Azure e o aviso do limite moram ali (0.77.0). */
/**
 * A tela Tarefas, no lugar pedido (0.115.0: Minhas tarefas saiu da Sala, e a lista dela mora aqui). Devolve a lista:
 * as tarefas do board ("Lista de tarefas") ou os pedidos ainda sem tarefa.
 */
export async function gotoTasks(page: Page, place: 'board' | 'requests' = 'board'): Promise<Locator> {
  if (!page.url().endsWith('#tarefas')) await page.evaluate(() => (window.location.hash = '#tarefas'));
  await page.getByRole('main').getByRole('heading', { level: 1, name: 'Tarefas' }).waitFor();
  const tile = page.locator(`[data-kpi="${place}"]`);
  if ((await tile.getAttribute('aria-pressed')) !== 'true') await tile.click();
  return page.getByRole('list', { name: place === 'board' ? 'Lista de tarefas' : 'Pedidos ainda sem tarefa' });
}

/** Escolhe uma tarefa na tela Tarefas e devolve o detalhe dela ao lado (os avisos, o caminho, o card). */
export async function taskDetail(page: Page, title: string): Promise<Locator> {
  const list = await gotoTasks(page);
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // A linha certa é a do link "Abrir a tarefa: título"; o botão que escolhe é o que fica marcado (aria-pressed).
  const row = list.getByRole('listitem').filter({ has: page.getByRole('link', { name: new RegExp(`^Abrir a tarefa: (#\\d+ )?${escaped}$`) }) });
  await row.locator('button[aria-pressed]').first().click();
  return page.getByTestId('task-detail').filter({ hasText: title }).first();
}

/** Na Sala aberta no painel, volta para "uma coisa por vez": a tarefa atual ("Você está em"), o próximo passo e as de hoje. */
export async function toOneThing(page: Page): Promise<void> {
  // 0.128.0: o cabeçalho do Dashboard guarda só "Mais ações"; a volta mora lá.
  await openMoreActions(page);
  await page.getByRole('dialog', { name: 'Mais ações' }).getByRole('button', { name: 'Voltar para uma coisa por vez' }).click();
  await page.locator('[data-one-thing]').waitFor();
}

/** A Sala de "uma coisa por vez": a tarefa atual ("Você está em"), o próximo passo e as de hoje. */
export async function openOneThing(page: Page, path = '/'): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('maestro-lembrar:sala-inteira', '0'));
  await page.goto(path);
  await page.locator('[data-one-thing]').waitFor();
}

export async function openMyTasks(page: Page): Promise<Locator> {
  // Minhas tarefas saiu da Sala (0.115.0): as tarefas moram na tela Tarefas, com a lista inteira.
  if (!page.url().endsWith('#tarefas')) await page.evaluate(() => (window.location.hash = '#tarefas'));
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

/**
 * Abre o modal "Agora" (0.127.0): no Dashboard o "Agora" é um resumo de linhas curtas; os botões que resolvem,
 * os erros em produção inteiros e todas as próximas ficam no modal.
 */
export async function openNow(page: Page): Promise<Locator> {
  await page.locator('[data-now-card]').getByRole('button', { name: 'Ver detalhes' }).click();
  const dialog = page.getByRole('dialog', { name: 'Agora' });
  await dialog.waitFor();
  return dialog;
}

/** "O que eu vejo": desde a 0.128.0 fica em "Mais ações", não mais numa faixa do Dashboard. */
export async function openWhatISee(page: Page): Promise<void> {
  await openMoreActions(page);
  await page.getByRole('dialog', { name: 'Mais ações' }).getByRole('button', { name: 'O que eu vejo' }).click();
}

/** Uma parte da Gestão de release: Subidas e Calendário ficam à vista, o resto no "Mais" (0.128.0). */
export async function deskPart(page: Page, part: string): Promise<void> {
  const pill = page.locator(`[data-desk-parts] [data-desk-part="${part}"]`);
  if (await pill.isVisible()) {
    await pill.click();
    return;
  }
  await page.locator('[data-desk-parts-more]').click();
  await page.locator(`[data-desk-part="${part}"]`).click();
}

/** Abre a linha que leva ao modal (0.128.0: resumo na tela, detalhe no modal) e devolve o corpo do modal. */
export async function openModalRow(page: Page, id: string): Promise<Locator> {
  await page.locator(`[data-modal-row="${id}"]`).first().click();
  const body = page.locator(`[data-modal-row-body="${id}"]`);
  await expect(body).toBeVisible();
  return body;
}

/** Um cartão de Ajustes que mostra a resposta e edita num modal (0.128.0). Devolve o corpo do modal. */
export async function editSettings(page: Page, titleId: string): Promise<Locator> {
  await page.locator(`[data-settings-edit="${titleId}"]`).click();
  const body = page.locator(`[data-modal-row-body="settings-${titleId}"]`);
  await expect(body).toBeVisible();
  return body;
}

/** Um sistema em Conexões: uma linha por sistema, o cartão inteiro no modal (0.128.0). */
export async function openSystem(page: Page, name: string): Promise<Locator> {
  await page.locator('[data-modal-row^="system-"]').filter({ hasText: name }).first().click();
  const dialog = page.getByRole('dialog', { name });
  await expect(dialog).toBeVisible();
  return dialog;
}
