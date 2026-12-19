import { expect, test } from '@playwright/test';
import { openSystem } from './tabs';


/**
 * Menos coisa para configurar (0.36.0, ideias 7 a 11): um orçamento só, o
 * modelo em três níveis, o comando de testes por repositório, a Sala com uma
 * escolha só e o passeio curto.
 */

test.describe('comando de testes por repositório', () => {
  test('o aviso "não achei como testar" traz o campo, com o que achou no repositório, e guarda só para ele', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    const review = page.getByRole('region', { name: 'Revisão' });
    await expect(review).toContainText('não achei como este repositório se testa');
    const form = review.getByRole('form', { name: 'Como testar portal-web' });
    const field = form.getByRole('textbox', { name: 'Como testar portal-web' });
    // A primeira sugestão já vem no campo.
    await expect(field).toHaveValue('npm test');
    await form.getByRole('button', { name: 'npm run test:unit' }).click();
    await expect(field).toHaveValue('npm run test:unit');
    await form.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByRole('status')).toContainText('Guardado: portal-web se testa assim.');

    // O mesmo comando aparece na linha do repositório, em Conexões › Sistemas.
    await page.getByRole('navigation', { name: 'Lugares do app' }).waitFor();
    await page.goto('/#conexoes');
    await openSystem(page, 'Portal de Pagamentos MM');
    await page.getByRole('button', { name: 'Branches e testes por repositório (avançado)' }).first().click();
    await expect(page.getByRole('textbox', { name: 'Como testar: portal-web' }).first()).toHaveValue('npm run test:unit');
  });
});
