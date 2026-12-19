import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { passSwitch, toOneThing } from './tabs';

/**
 * Os mascotes (18/12): cada agente é um personagem com nome, e depois de
 * "Fazer agora" a equipe aparece embaixo do card, trabalhando, com o da vez
 * dizendo num balão o que está fazendo. O Maestro é o mascote da conversa.
 */

const TITLE = 'Erro ao gerar segunda via de boleto';

async function startFlow(page: Page): Promise<void> {
  await page.goto('/#tarefa-4498');
  await page.getByRole('region', { name: 'Agora' }).getByRole('button', { name: `Fazer agora: ${TITLE}` }).click();
  await passSwitch(page);
  const ask = page.getByRole('dialog', { name: 'Resolver com o agente?' });
  // A pergunta já apresenta a equipe pelo nome.
  for (const name of ['Lia', 'Teco', 'Zeca', 'Olga', 'Bia']) await expect(ask.getByText(name, { exact: true })).toBeVisible();
  await expect(ask.locator('svg[data-mascot]')).toHaveCount(5);
  await ask.getByRole('button', { name: 'Começar com o agente' }).click();
  await expect(ask).toHaveCount(0);
}

test.describe('mascotes dos agentes', () => {
  test('depois de "Fazer agora", a equipe aparece embaixo do card no Dashboard, e o da vez fala', async ({ page }) => {
    await startFlow(page);
    await page.goto('/#sala');
    // A tarefa atual mora na Sala de uma coisa por vez (0.115.0).
    await toOneThing(page);
    const current = page.getByRole('region', { name: `Você está em: ${TITLE}` });
    const crew = current.getByRole('region', { name: `Agentes trabalhando em ${TITLE}` });
    await expect(crew).toBeVisible();
    await expect(crew.locator('[data-crew-member]')).toHaveCount(5);
    // O balão diz quem é e o que está fazendo; a fileira mostra quem já foi.
    await expect(crew.locator('[data-crew-says]')).not.toBeEmpty();
    await expect(crew.getByRole('button', { name: 'Parar fluxo' })).toBeVisible();
    await expect(crew.getByRole('link', { name: `Ver o trabalho dos agentes em ${TITLE}` })).toBeVisible();
    // O fluxo termina, e a equipe comemora.
    await expect(crew).toContainText('Terminamos!', { timeout: 30_000 });
    await expect(crew.locator('[data-crew-member][data-mood="done"]')).toHaveCount(5);
  });

  test('a equipe passa na acessibilidade, no claro e no escuro', async ({ page }) => {
    // Sem movimento: o balão que chega de leve não fica a meio caminho quando o axe mede o contraste.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await startFlow(page);
    for (const theme of ['claro', 'escuro']) {
      await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value === 'escuro' ? 'dark' : 'light'), theme);
      const result = await new AxeBuilder({ page }).include('[data-agent-crew]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(result.violations.map((violation) => `${theme} ${violation.id}: ${violation.nodes[0]?.target.join(' ')}`)).toEqual([]);
    }
  });

  test('na tela Agentes, cada um tem cara e nome; a conversa é o Maestro', async ({ page }) => {
    await page.goto('/#agentes');
    await page.getByRole('tab', { name: 'Equipe' }).click();
    await expect(page.getByRole('heading', { level: 2, name: /^Zeca/ })).toContainText('Corretor');
    await expect(page.getByRole('heading', { level: 2, name: /^Maestrinho/ })).toContainText('Ajudante de leitura');
    await expect(page.locator('[data-chat-button] svg[data-mascot="maestro"]')).toBeVisible();
  });
});
