import type { Page } from '@playwright/test';

/**
 * Abre uma aba de dentro da tela (as da tarefa e as da tela de Agentes). O nome
 * vale pelo começo: "Detalhes" também acha "Detalhes 2 (2 pendências abertas)".
 */
export async function openTab(page: Page, name: string): Promise<void> {
  await page.getByRole('tab', { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).first().click();
}
