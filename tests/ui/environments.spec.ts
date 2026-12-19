import { deskPart } from './tabs';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test.describe('Ambientes', () => {
  test('sem lado a lado nem divergência: bibliotecas por projeto, ambientes de teste e o histórico de quem subiu', async ({ page }) => {
    // Ambientes juntou na Gestão de release (0.114.0): o endereço antigo abre o histórico.
    await page.goto('/#ambientes');
    await expect(page.getByRole('heading', { level: 1, name: 'Gestão de release' })).toBeVisible();
    await expect(page.locator('[data-desk-part="history"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: 'Lado a lado' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Divergência entre ambientes' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Levar para a dev' })).toHaveCount(0);

    // O histórico vem recolhido e diz quando foi o último registro.
    const history = page.locator('section', { has: page.getByRole('heading', { name: 'Histórico e auditoria' }) });
    await expect(history.getByText(/^Último registro /)).toBeVisible();
    await expect(history.getByRole('searchbox')).toHaveCount(0);
    await history.getByRole('button', { name: 'Histórico e auditoria', expanded: false }).click();
    await expect(history.getByText('No ar em Produção').first()).toBeVisible();
    await expect(history.getByText('Quem: voce@empresa.com.br').first()).toBeVisible();

    // Só produção, e só o que chegou.
    await history.getByText('Produção', { exact: true }).click();
    await history.getByText('Só o que chegou').click();
    await expect(history.getByText('Pull request para Desenvolvimento aberto')).toHaveCount(0);
    await expect(history.getByText('No ar em Produção').first()).toBeVisible();

    // Procurar pelo card.
    await history.getByRole('searchbox').fill('4412');
    await expect(history.locator('li').filter({ hasText: 'No ar em Produção' })).toHaveCount(1);

    const [download] = await Promise.all([page.waitForEvent('download'), history.getByRole('button', { name: 'Exportar CSV' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^maestro-historico-\d{4}-\d{2}-\d{2}\.csv$/);
    const csv = await readFile((await download.path())!, 'utf8');
    expect(csv).toContain('Quando;Ambiente;O que;Tarefas');
    expect(csv).toContain('4412');
  });

  test('as bibliotecas vêm por projeto, recolhidas, e o que fica aberto é lembrado', async ({ page }) => {
    await page.goto('/#subidas');
    await deskPart(page, 'libraries');
    const panel = page.getByRole('region', { name: 'Bibliotecas e falhas de segurança' });
    const projects = panel.getByTestId('dependency-project');
    await expect(projects).toHaveCount(2);
    // Recolhido, o projeto diz o que soma; os repositórios só aparecem ao abrir.
    const portal = projects.filter({ hasText: 'Portal de Pagamentos MM' });
    await expect(portal.getByText('3 repositórios')).toBeVisible();
    await expect(portal.getByText(/com falha/).first()).toBeVisible();
    await expect(panel.getByTestId('dependency-repository')).toHaveCount(0);

    await portal.getByRole('button', { name: 'Portal de Pagamentos MM', expanded: false }).click();
    await expect(portal.getByTestId('dependency-repository')).toHaveCount(3);
    // O repositório abre a lista de bibliotecas.
    await portal.getByRole('button', { name: 'portal-api', exact: true }).click();
    await expect(portal.getByText('Falha crítica').first()).toBeVisible();

    // Lembrado ao voltar.
    await page.reload();
    await expect(panel.getByTestId('dependency-project').filter({ hasText: 'Portal de Pagamentos MM' }).getByText('Falha crítica').first()).toBeVisible();

    // Recolher todos, e procurar pelo repositório abre o projeto achado.
    await panel.getByRole('button', { name: 'Recolher todos' }).click();
    await expect(panel.getByTestId('dependency-repository')).toHaveCount(0);
    await panel.getByRole('searchbox', { name: 'Procurar projeto ou repositório' }).fill('approver-web');
    await expect(panel.getByTestId('dependency-project')).toHaveCount(1);
    await expect(panel.getByTestId('dependency-repository')).toHaveCount(1);
    await panel.getByRole('searchbox', { name: 'Procurar projeto ou repositório' }).fill('');

    // O painel inteiro também recolhe.
    await panel.getByRole('button', { name: 'Bibliotecas e falhas de segurança', expanded: true }).click();
    await expect(panel.getByTestId('dependency-project')).toHaveCount(0);
  });

  test('uma subida feita no app entra no histórico na hora', async ({ page }) => {
    // Meio-dia: os dados de exemplo marcam uma subida para as 23:00, e depois disso ela já teria disparado sozinha.
    await page.clock.install({ time: new Date('2026-11-25T15:00:00Z') });
    await page.goto('/#subidas');
    await page.locator('[data-desk-lane="queue"] button').filter({ hasText: 'Limite do PIX por horário' }).click();
    await page.getByTestId('desk-next').click();
    const dialog = page.getByRole('dialog', { name: 'Subir para Homologação' });
    await dialog.locator('label', { hasText: /^Agora$/ }).click();
    await dialog.getByRole('button', { name: 'Abrir Pull Request' }).click();
    await expect(dialog).toBeHidden();
    // 0.128.0: o caminho do card abre num modal; fechado, as partes da Gestão de release voltam.
    await page.keyboard.press('Escape');
    await deskPart(page, 'history');
    const history = page.locator('section', { has: page.getByRole('heading', { name: 'Histórico e auditoria' }) });
    await history.getByRole('button', { name: 'Histórico e auditoria' }).click();
    const first = history.locator('li').first();
    await expect(first).toContainText('Limite do PIX por horário');
    await expect(first).toContainText('Pull request para Homologação aberto');
    await expect(first).toContainText('Quem: voce@empresa.com.br');
  });

  test('no celular, nada rola para o lado', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#ambientes');
    await expect(page.getByRole('heading', { level: 1, name: 'Gestão de release' })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBe(0);
  });
});
