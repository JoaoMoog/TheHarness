import type { Page } from '@playwright/test';

/**
 * Abre uma aba de dentro da tela (as da tarefa e as da tela de Agentes). O nome
 * vale pelo começo: "Detalhes" também acha "Detalhes 2 (2 pendências abertas)".
 */
export async function openTab(page: Page, name: string): Promise<void> {
  await page.getByRole('tab', { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).first().click();
}

/** Abre uma aba da coluna da esquerda da Sala: Minhas tarefas, Parado e prazos ou O time. */
export async function openSideTab(page: Page, name: 'Minhas tarefas' | 'Parado e prazos' | 'O time'): Promise<void> {
  await page.getByRole('tablist', { name: 'Partes da coluna da esquerda' }).getByRole('tab', { name, exact: true }).click();
}

/** Abre "Mais ações", no alto da Sala. */
export async function openMoreActions(page: Page): Promise<void> {
  await page.getByRole('group', { name: 'Ações rápidas' }).getByRole('button', { name: 'Mais ações' }).click();
}
