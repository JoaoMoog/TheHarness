import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/** O passeio da primeira vez pela Sala de controle. */

/** O Playwright se anuncia como robô, e o passeio não abre sozinho para robôs: aqui ele finge ser uma pessoa. */
async function asPerson(page: Page): Promise<void> {
  await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
}

test.describe('o passeio da primeira vez', () => {
  test('abre sozinho na primeira vez, anda parte por parte e não volta depois de terminado', async ({ page }) => {
    await asPerson(page);
    await page.goto('/');
    const tour = page.getByRole('dialog', { name: 'Boas-vindas ao Maestro' });
    await expect(tour).toBeVisible();
    await expect(tour.getByText(/^1 de \d+$/)).toBeVisible();
    await tour.getByRole('button', { name: 'Começar o passeio' }).click();

    await expect(page.getByRole('dialog', { name: 'Os lugares do app' })).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('dialog', { name: 'Ações rápidas' })).toBeVisible();
    await page.getByRole('button', { name: 'Voltar' }).click();
    await expect(page.getByRole('dialog', { name: 'Os lugares do app' })).toBeVisible();

    // Até o fim, pelo teclado.
    for (let step = 0; step < 25; step += 1) {
      if (await page.getByRole('dialog', { name: 'Pronto' }).isVisible()) break;
      await page.keyboard.press('ArrowRight');
    }
    const done = page.getByRole('dialog', { name: 'Pronto' });
    await expect(done).toBeVisible();
    await done.getByRole('button', { name: 'Começar a usar' }).click();
    await expect(done).toBeHidden();

    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('pula com Esc e volta pelo botão do cabeçalho e pelos Ajustes', async ({ page }) => {
    await asPerson(page);
    await page.goto('/');
    await expect(page.getByRole('dialog', { name: 'Boas-vindas ao Maestro' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.getByRole('button', { name: 'Passeio pelo app' }).click();
    await expect(page.getByRole('dialog', { name: 'Boas-vindas ao Maestro' })).toBeVisible();
    await page.getByRole('button', { name: 'Pular passeio' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.goto('/#ajustes');
    await page.getByRole('button', { name: 'Ver o passeio' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Boas-vindas ao Maestro' })).toBeVisible();
  });

  test('sem nada conectado, pula o que não está na tela e termina levando para Conexões', async ({ page }) => {
    await asPerson(page);
    await page.goto('/?dados=locais');
    await expect(page.getByRole('dialog', { name: 'Boas-vindas ao Maestro' })).toBeVisible();
    for (let step = 0; step < 25; step += 1) {
      if (await page.getByRole('dialog', { name: 'Pronto' }).isVisible()) break;
      await page.keyboard.press('ArrowRight');
    }
    const done = page.getByRole('dialog', { name: 'Pronto' });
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
