import { expect, test } from '@playwright/test';
import { openAgent, openMoreActions, openSchedule, openModalRow } from './tabs';

/**
 * IA que pensa antes e ver o tempo (0.50.0): a especificação antes do código,
 * o pré-mortem da Subida, os arquivos que mais quebram, a máquina do tempo da
 * Sala e o "Quando fica pronto?". O app de exemplo usa uma IA de mentira.
 */

test.describe('IA que pensa antes e ver o tempo', () => {
  test('antes do agente de código, a especificação abre para mudar e aprovar', async ({ page }) => {
    await page.goto('/#tarefa-4521');
    const fixer = await openAgent(page, 'fixer');
    await fixer.getByRole('button', { name: 'Pode iniciar' }).click();
    const dialog = page.getByRole('dialog', { name: /Especificação antes do código/ });
    await expect(dialog.locator('[data-spec-status="ready"]')).toBeVisible();
    for (const name of ['O que muda', 'O que não muda', 'Pronto quando', 'Arquivos que vai tocar', 'Plano']) await expect(dialog.getByRole('heading', { name })).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Adicionar: Pronto quando' }).fill('O PDF continua igual');
    await dialog.getByRole('button', { name: 'Adicionar' }).nth(2).click();
    await expect(dialog.getByRole('textbox', { name: /^Pronto quando \d/ }).last()).toHaveValue('O PDF continua igual');
    await dialog.getByRole('button', { name: 'Aprovar e começar' }).click();
    await expect(dialog).toHaveCount(0);
    // A folha promete mexer num arquivo que quebrou muito: o resumo da tarefa mostra quem conhece.
    await page.getByRole('tab', { name: /^Resumo/ }).first().click();
    await expect(page.locator('[data-spec-line="approved"]').first()).toBeVisible();
    await openModalRow(page, 'hot-files');
    const notice = page.locator('[data-hot-notice]');
    await expect(notice).toContainText('bugs em 60 dias');
    await notice.getByRole('button', { name: /^Pedir revisão de / }).first().click();
    await expect(notice.getByRole('button', { name: / vai como revisor$/ }).first()).toHaveAttribute('aria-pressed', 'true');
  });

  test('agendar Subida traz o pré-mortem com sinais para vigiar', async ({ page }) => {
    await page.goto('/');
    await openSchedule(page);
    const dialog = page.getByRole('dialog', { name: 'Agendar Subida' });
    // Sem o de acordo, nada pode subir: registra primeiro.
    await dialog.getByRole('button', { name: 'Registrar de acordo' }).first().click();
    const consent = page.getByRole('dialog', { name: 'De acordo para produção' });
    await consent.getByLabel('Nome do cliente').fill('Marina Duarte');
    await consent.getByLabel('Cole a conversa do Teams').fill('Marina: "pode subir"');
    await consent.getByRole('button', { name: 'Registrar' }).click();
    await openSchedule(page);
    const premortem = page.getByRole('dialog', { name: 'Agendar Subida' }).locator('[data-premortem]');
    await expect(premortem).toHaveAttribute('data-premortem', 'ready');
    await expect(premortem.locator('[data-premortem-risk]')).toHaveCount(3);
    await expect(premortem.getByText('Se der errado amanhã, provavelmente será por:')).toBeVisible();
    await expect(premortem.getByRole('checkbox', { name: /Vigiar esses sinais/ })).toBeChecked();
  });

  test('arquivos que mais quebram: o mapa por sistema no Cérebro', async ({ page }) => {
    await page.goto('/#cerebro');
    await page.getByRole('button', { name: 'Onde dói' }).click();
    const dialog = page.getByRole('dialog', { name: 'Arquivos que mais quebram' });
    await expect(dialog.locator('[data-heat-grid]').first()).toBeVisible();
    await expect(dialog.locator('[data-heat-file]').first()).toBeVisible();
    await expect(dialog.getByRole('region', { name: 'Quem conhece' })).toContainText('%');
    await dialog.getByText('Fechar', { exact: true }).click();
    await expect(dialog).toHaveCount(0);
  });

  test('a máquina do tempo mostra o Dashboard de ontem, só leitura, e volta para agora', async ({ page }) => {
    await page.goto('/');
    await openMoreActions(page);
    await page.getByRole('dialog', { name: 'Mais ações' }).getByRole('button', { name: 'Ver como estava o Dashboard' }).click();
    const dialog = page.getByRole('dialog', { name: 'Máquina do tempo' });
    await expect(dialog.locator('[data-time-banner]')).toContainText('Você está vendo hoje');
    await dialog.getByRole('button', { name: 'Dia anterior' }).click();
    await expect(dialog.locator('[data-time-banner]')).toContainText('Você está vendo ontem');
    await dialog.locator('[data-time-mark]').first().click();
    await expect(dialog.locator('[data-time-frame]')).toBeVisible();
    await dialog.getByRole('button', { name: 'Voltar para agora' }).click();
    await expect(dialog).toHaveCount(0);
  });

  test('"Quando fica pronto?" na Feature dá as datas com chance e o texto para o gestor', async ({ page }) => {
    await page.goto('/#tarefa-4467');
    await page.getByRole('navigation', { name: 'Onde este card fica' }).getByRole('button', { name: 'Extratos e relatórios' }).click();
    await page.getByRole('dialog', { name: 'Extratos e relatórios' }).getByRole('button', { name: 'Quando fica pronto?' }).click();
    const dialog = page.getByRole('dialog', { name: 'Quando fica pronto?' });
    await expect(dialog.locator('[data-forecast-p="85"]')).toContainText('85% de chance até aqui');
    await expect(dialog.locator('[data-forecast-p="50"]')).toBeVisible();
    await dialog.getByText('Como calculei').click();
    await expect(dialog).toContainText('simulações');
    await expect(dialog.getByRole('button', { name: 'Copiar para o gestor' })).toBeVisible();
  });
});
