import { expect, test } from '@playwright/test';

test.describe('Pôr à prova', () => {
  test('Conferir de verdade lê cada serviço e diz o que funciona, o que foi pulado e por quê', async ({ page }) => {
    await page.goto('/#conexoes');
    const panel = page.getByRole('region', { name: /Pôr à prova/ });
    await expect(panel.getByText('Ainda não conferido neste computador.')).toBeVisible();
    await panel.getByRole('button', { name: 'Conferir de verdade' }).click();
    await expect(panel.getByRole('button', { name: 'Conferir de novo' })).toBeVisible({ timeout: 15_000 });
    await expect(panel.getByText(/funcionando/)).toBeVisible();

    const card = panel.locator('[data-check="azure-card"]');
    await expect(card).toHaveAttribute('data-status', 'ok');
    await expect(card).toContainText(/Card #\d+/);
    await expect(panel.locator('[data-check="datadog-monitors"]')).toContainText('Funciona');
    // Sem a tag de custo, a leitura do custo (que custa US$ 0,01) nem é feita.
    await expect(panel.locator('[data-check="aws-cost"]')).toContainText('Falta a tag de custo da AWS');
    await expect(panel.locator('[data-check="aws-cost"]')).toHaveAttribute('data-status', 'skipped');

    // Cada banco é conferido entrando nele, só lendo; o que pede cuidado fica separado.
    const databases = panel.locator('[data-check^="database:"]');
    expect(await databases.count()).toBeGreaterThan(0);

    // O diagnóstico de todas as conexões fica ao lado.
    await expect(panel.getByRole('button', { name: 'Gerar diagnóstico de todas as conexões' })).toBeVisible();
  });

  test('o modo ensaio liga por serviço e mostra o que foi segurado, com o que iria junto', async ({ page }) => {
    await page.goto('/#conexoes');
    const panel = page.getByRole('region', { name: /Pôr à prova/ });
    await panel.getByText('Modo ensaio').click();
    const teams = panel.locator('[data-rehearsal="teams"]');
    await expect(teams.getByText('Valendo')).toBeVisible();
    await teams.getByRole('switch').click();
    await expect(teams.getByText('Ensaiando')).toBeVisible();
    await expect(panel.getByText('Ensaio ligado em 1 serviço', { exact: false })).toBeVisible();
    await expect(panel.locator('[data-rehearsed="teams-post"]')).toContainText('Postar no grupo Homologação Portal');
    await expect(panel.locator('[data-rehearsed="teams-post"]')).toContainText('Arquivo: roteiro-4812.xlsx');

    const azure = panel.locator('[data-rehearsal="azure"]');
    await azure.getByRole('switch').click();
    await expect(azure.getByText('Ensaiando')).toBeVisible();
    await expect(panel.getByText('Ensaio ligado em 2 serviços', { exact: false })).toBeVisible();

    await panel.getByRole('button', { name: 'Limpar a lista' }).click();
    await expect(panel.getByText('Nada ainda.', { exact: false })).toBeVisible();
  });

  test('com o ensaio do Azure ligado, mudar o estado de um card fica só na lista', async ({ page }) => {
    await page.goto('/#conexoes');
    const panel = page.getByRole('region', { name: /Pôr à prova/ });
    await panel.getByText('Modo ensaio').click();
    await panel.locator('[data-rehearsal="azure"]').getByRole('switch').click();
    await expect(panel.locator('[data-rehearsal="azure"]').getByText('Ensaiando')).toBeVisible();
    await panel.getByRole('button', { name: 'Limpar a lista' }).click();

    // O mesmo botão de sempre: o ensaio segura o pedido antes de chegar ao Azure.
    await page.goto('/#tarefa-4498');
    const status = page.getByRole('region', { name: 'Estado no Azure e filhos' });
    await status.getByLabel('Mudar para').selectOption('Resolved');
    await status.getByRole('button', { name: 'Mudar estado' }).click();
    await expect(page.getByText(/Modo ensaio: nada foi enviado/).first()).toBeVisible();
    await expect(page.getByText('Card #4498 agora está em “Resolved”.')).toHaveCount(0);

    await page.goto('/#conexoes');
    await panel.getByText('Modo ensaio').click();
    const held = panel.locator('[data-rehearsed="azure-change-card"]');
    await expect(held).toContainText('Mudar o card #4498');
    await expect(held).toContainText('State: Resolved');
  });

  test('a lista do que já rodou filtra o que nunca foi usado e o que falhou', async ({ page }) => {
    await page.goto('/#conexoes');
    const panel = page.getByRole('region', { name: /Pôr à prova/ });
    await panel.getByText('Já rodou de verdade').click();
    await expect(panel.locator('[data-feature="azure-read-cards"]')).toContainText('Funcionou');
    await panel.getByText('Falharam', { exact: true }).click();
    const failed = panel.locator('[data-feature="aws-cost"]');
    await expect(failed).toContainText('Falhou da última vez');
    await expect(failed).toContainText('ce:GetCostAndUsage');
    await panel.getByText('Nunca usadas', { exact: true }).click();
    await expect(panel.locator('[data-feature="azure-wiki-write"]')).toContainText('Nunca usada');
    await expect(panel.locator('[data-feature="azure-read-cards"]')).toHaveCount(0);
    // A lista é paginada.
    await expect(panel.getByRole('navigation', { name: /O que já rodou de verdade/ })).toBeVisible();
  });

  test('numa tela estreita, o painel cabe sem rolar para o lado', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#conexoes');
    const panel = page.getByRole('region', { name: /Pôr à prova/ });
    await panel.scrollIntoViewIfNeeded();
    const box = await panel.boundingBox();
    expect(box!.width).toBeLessThanOrEqual(390);
    const wide = await panel.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(wide).toBeLessThanOrEqual(1);
  });
});
