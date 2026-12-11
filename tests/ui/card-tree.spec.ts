import { expect, test } from '@playwright/test';

test.describe('a árvore do Azure no quadro', () => {
  test('cada cartão diz em que Feature, Épico e Iniciativa fica, e as frentes filtram o quadro', async ({ page }) => {
    await page.goto('/#hoje');
    const card = page.getByRole('article').filter({ hasText: 'Limite do PIX por horário' });
    // A Feature aparece inteira; a Iniciativa e o Épico, antes dela.
    await expect(card).toContainText('Limites e segurança do PIX');
    await expect(card.getByText('Dentro de Iniciativa Pagamentos instantâneos 2027 › Épico PIX empresarial › Feature Limites e segurança do PIX')).toBeAttached();

    const fronts = page.getByRole('region', { name: 'Frentes' });
    await expect(fronts.getByRole('button', { name: 'Todas' })).toHaveAttribute('aria-pressed', 'true');
    const boletos = fronts.getByRole('button', { name: /^Mostrar só .*Feature Boletos \(2 tarefas\)$/ });
    await boletos.click();
    await expect(boletos).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('region', { name: 'Fazendo' }).getByRole('heading', { level: 3 })).toHaveText([
      'Erro ao gerar segunda via de boleto',
      'Arquivo de retorno processado duas vezes',
    ]);
    // Os pedidos soltos não são de uma frente: continuam na coluna deles.
    await expect(page.getByRole('region', { name: 'Pedidos' }).getByRole('listitem').first()).toBeVisible();

    // Um segundo clique na mesma frente mostra tudo de novo.
    await boletos.click();
    await expect(page.getByRole('region', { name: 'Fazendo' }).getByRole('heading', { level: 3 })).toHaveCount(4);
  });

  test('a tarefa mostra a árvore inteira, da Iniciativa até ela; cada nível abre o estado e os filhos dele', async ({ page }) => {
    await page.goto('/#tarefa-4467');
    const tree = page.getByRole('navigation', { name: 'Onde este card fica' });
    await expect(tree.getByRole('listitem')).toHaveText([/Iniciativa\s*Portal do cliente/, /Épico\s*Autoatendimento/, /Feature\s*Extratos e relatórios/, /História\s*Este card/]);
    await tree.getByRole('button', { name: 'Extratos e relatórios' }).click();
    const dialog = page.getByRole('dialog', { name: '#3310 Extratos e relatórios' });
    await expect(dialog.getByRole('link', { name: 'Abrir no Azure' })).toHaveAttribute('href', /_workitems\/edit\/3310$/);
    await expect(dialog.getByRole('region', { name: /Filhos/ })).toContainText('3 · 2 abertos');
  });
});

test.describe('o tema', () => {
  test('o botão do cabeçalho troca entre claro e escuro, e Ajustes acompanha', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/#hoje');
    // O app abre escuro por padrão, mesmo com o computador no claro.
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Usar tema claro' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByRole('button', { name: 'Usar tema escuro' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Usar tema claro' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // A escolha fica guardada.
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('button', { name: 'Usar tema escuro' })).toBeVisible();
  });
});
