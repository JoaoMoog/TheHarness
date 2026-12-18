import { expect, test } from '@playwright/test';
import { showMoreOptions } from './tabs';
import type { Page } from '@playwright/test';

/** O passeio da primeira vez pela Sala de controle. */

/** O Playwright se anuncia como robô, e o passeio não abre sozinho para robôs: aqui ele finge ser uma pessoa. */
async function asPerson(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
    // Quem já respondeu as perguntas do começo (0.48.0) vê o passeio; a primeira vez de verdade está em chat.spec.ts.
    localStorage.setItem('maestro-primeiro-dia-conversado', 'visto');
  });
}

test.describe('o passeio da primeira vez', () => {
  test('abre sozinho na primeira vez, são 6 paradas até a primeira tarefa, e não volta depois de terminado', async ({ page }) => {
    await asPerson(page);
    await page.goto('/');
    const tour = page.getByRole('dialog', { name: 'Boas-vindas! Comece pelas conexões' });
    await expect(tour).toBeVisible();
    await expect(tour.getByText('1 de 6')).toBeVisible();
    await tour.getByRole('button', { name: 'Começar o passeio' }).click();

    await expect(page.getByRole('dialog', { name: 'Suas tarefas' })).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('dialog', { name: 'Agora' })).toBeVisible();
    await page.getByRole('button', { name: 'Voltar', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Suas tarefas' })).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('dialog', { name: 'Começar uma tarefa' })).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('dialog', { name: 'O sino' })).toBeVisible();
    await page.keyboard.press('ArrowRight');
    const done = page.getByRole('dialog', { name: 'Dúvida? O "?" responde' });
    await expect(done.getByText('6 de 6')).toBeVisible();
    await done.getByRole('button', { name: 'Começar a usar' }).click();
    await expect(done).toBeHidden();

    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('pula com Esc e volta pelo botão do cabeçalho e pelos Ajustes', async ({ page }) => {
    await asPerson(page);
    await page.goto('/');
    await expect(page.getByRole('dialog', { name: 'Boas-vindas! Comece pelas conexões' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.getByRole('button', { name: 'Ajuda', exact: true }).click();
    await page.getByRole('button', { name: 'Passeio pelo app' }).click();
    await expect(page.getByRole('dialog', { name: 'Boas-vindas! Comece pelas conexões' })).toBeVisible();
    await page.getByRole('button', { name: 'Pular passeio' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.goto('/#ajustes');
    await showMoreOptions(page);
    await page.getByRole('button', { name: 'Ver o passeio' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Boas-vindas! Comece pelas conexões' })).toBeVisible();
  });

  test('sem nada conectado, pula o que não está na tela e termina levando para Conexões', async ({ page }) => {
    await asPerson(page);
    await page.goto('/?dados=locais');
    await expect(page.getByRole('dialog', { name: 'Boas-vindas! Comece pelas conexões' })).toBeVisible();
    for (let step = 0; step < 8; step += 1) {
      if (await page.getByRole('dialog', { name: 'Dúvida? O "?" responde' }).isVisible()) break;
      await page.keyboard.press('ArrowRight');
    }
    const done = page.getByRole('dialog', { name: 'Dúvida? O "?" responde' });
    await expect(done.getByText('Conecte o Azure DevOps para ver seus cards, repositórios e pipelines.')).toBeVisible();
    await expect(done.getByText(/Conecte o seu GitHub Copilot/)).toBeVisible();
    await done.getByRole('button', { name: 'Ir para Conexões' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Conexões' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('não abre sozinho para os testes de tela', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});
