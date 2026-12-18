import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { openTaskMore, passSwitch } from './tabs';

/**
 * A tela da tarefa compactada (18/12, pedido do João): três abas em vez de
 * cinco, a equipe de agentes (os bonequinhos) à vista ao lado das abas, e o
 * que se usa de vez em quando num "Mais" no alto.
 */

const TITLE = 'Erro ao gerar segunda via de boleto';

test.describe('tela da tarefa compacta', () => {
  test('três abas, com a equipe ao lado; a equipe abre os agentes e a qualidade', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    await expect(page.getByRole('tab')).toHaveText(['Resumo', /^Agentes e qualidade/, /^Detalhes/]);
    const peek = page.locator('[data-team-peek]');
    await expect(peek).toHaveAttribute('data-team-peek', 'idle');
    await expect(peek.locator('svg[data-mascot]')).toHaveCount(5);
    await peek.click();
    await expect(page.getByRole('tab', { name: /^Agentes e qualidade/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { name: 'Agentes da tarefa' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pronto para homologação?' })).toBeVisible();
    // O que era "Custo e histórico" mora nos Detalhes.
    await page.getByRole('tab', { name: /^Detalhes/ }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Histórico', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Estimativa pelo histórico' })).toBeVisible();
  });

  test('o Resumo não mostra convites parados: Esperando alguém, hotfix e excluir ficam no "Mais"', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    await expect(page.getByRole('region', { name: 'Hotfix' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /está esperando alguém$/ })).toHaveCount(0);
    await openTaskMore(page);
    await expect(page.getByRole('button', { name: `Marcar que ${TITLE} está esperando alguém` })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Começar hotfix' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Excluir tarefa' })).toBeVisible();
  });

  test('com os agentes trabalhando, o da vez fala em cima das abas e a equipe se mexe ao lado delas', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    await page.getByRole('region', { name: 'Agora' }).getByRole('button', { name: `Fazer agora: ${TITLE}` }).click();
    await passSwitch(page);
    await page.getByRole('dialog', { name: 'Resolver com o agente?' }).getByRole('button', { name: 'Começar com o agente' }).click();
    const crew = page.getByRole('region', { name: `Agentes trabalhando em ${TITLE}` });
    await expect(crew).toBeVisible();
    await expect(crew.locator('[data-crew-says]')).not.toBeEmpty();
    await expect(page.locator('[data-team-peek="working"]')).toBeVisible();
    // Nos Detalhes a equipe continua à vista; na aba dos agentes, o trabalho de cada um já está ali.
    await page.getByRole('tab', { name: /^Detalhes/ }).click();
    await expect(crew).toBeVisible();
    await page.getByRole('tab', { name: /^Agentes e qualidade/ }).click();
    await expect(crew).toHaveCount(0);
  });

  test('no celular, as três abas e a equipe cabem sem rolar a tela para o lado', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#tarefa-4498');
    await expect(page.locator('[data-team-peek] svg[data-mascot]')).toHaveCount(5);
    const tabs = page.getByRole('tablist', { name: 'Partes da tarefa' });
    const box = await tabs.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(300);
    // As três abas inteiras, sem precisar rolar a barra.
    expect(await tabs.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('passa na acessibilidade, no claro e no escuro', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#tarefa-4498');
    for (const theme of ['claro', 'escuro']) {
      await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value === 'escuro' ? 'dark' : 'light'), theme);
      // A troca de tema tem uma transição curta nas cores: mede de novo até ela assentar.
      await expect(async () => {
        const result = await new AxeBuilder({ page }).include('[role=tablist]').include('[data-team-peek]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
        expect(result.violations.map((violation) => `${theme} ${violation.id}: ${violation.nodes[0]?.target.join(' ')}`)).toEqual([]);
      }).toPass({ timeout: 5000 });
    }
  });
});
