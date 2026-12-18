import { expect, test } from '@playwright/test';
import { openMoreActions, openSideTab } from './tabs';

/** O time: em que Features e cards cada pessoa está (a visão do líder), quem é do time, quem mexe no mesmo que a subida e os avisos de homologação. */

/** "2026-12-11T14:30" no relógio de Brasília, o do navegador dos testes (não o do processo que roda o teste). */
const local = (date: Date): string => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
};

test.describe('o time na Sala de controle', () => {
  test('mostra cada pessoa com as Features e os cards, e quem mexe nos mesmos arquivos que você', async ({ page }) => {
    await page.goto('/');
    await openSideTab(page, 'O time');
    const panel = page.getByRole('region', { name: 'O time agora' });
    for (const name of ['Ana Ribeiro', 'Rafael Nunes', 'Carla Mendes', 'Bruno Teixeira', 'Marina Duarte']) await expect(panel.getByRole('button', { name: `Ver o que ${name} está fazendo` })).toBeVisible();
    // Nada de nome de branch no resumo: as Features e os cards.
    await expect(panel.getByText('feature/4533-juros-boleto-atrasado')).toHaveCount(0);
    await expect(panel.getByText('PIX no portal').first()).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Card 4533: Juros proporcionais no boleto atrasado' })).toBeVisible();
    await expect(panel.getByText('Em homologação').first()).toBeVisible();
    await expect(panel.getByText('Mexe em 1 arquivo seu')).toBeVisible();
    await expect(panel.getByText(/^Ao vivo · lido/)).toBeVisible();

    // Por Feature: quem está em cada uma.
    await panel.getByText('Por Feature', { exact: true }).click();
    const pix = panel.getByRole('listitem').filter({ hasText: 'PIX no portal' }).first();
    await expect(pix.getByText('3 pessoas')).toBeVisible();

    // A pessoa, num modal: os cards e as branches de cada um.
    await panel.getByText('Por pessoa', { exact: true }).click();
    await panel.getByRole('button', { name: 'Ver o que Ana Ribeiro está fazendo' }).click();
    const person = page.getByRole('dialog', { name: 'Ana Ribeiro' });
    await expect(person.getByText(/portal-api · feature\/4533-juros-boleto-atrasado/)).toBeVisible();
    await expect(person.getByText(/As sessões do Copilot no VS Code ficam no computador de cada pessoa/)).toBeVisible();
    await person.getByText(/portal-api · feature\/4533-juros-boleto-atrasado/).click();
    const dialog = page.getByRole('dialog', { name: 'O time agora' });
    await expect(dialog.getByText('Arquivos que você também está mudando')).toBeVisible();
    await expect(dialog.getByText('src/Boletos/Juros.cs').first()).toBeVisible();
  });

  test('o líder tira alguém do time e põe de volta em "Quem é do time"', async ({ page }) => {
    await page.goto('/');
    await openSideTab(page, 'O time');
    const panel = page.getByRole('region', { name: 'O time agora' });
    await panel.getByRole('button', { name: 'Ver o que Bruno Teixeira está fazendo' }).click();
    await page.getByRole('dialog', { name: 'Bruno Teixeira' }).getByRole('button', { name: 'Tirar do time' }).click();
    // Na Sala, a linha da pessoa sai; o time todo (num modal) diz quem ficou de fora.
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-team-line="Bruno Teixeira"]')).toHaveCount(0);
    await openSideTab(page, 'O time');
    await expect(panel.getByRole('button', { name: 'Ver o que Bruno Teixeira está fazendo' })).toHaveCount(0);
    await panel.getByRole('button', { name: '1 pessoa fora do time' }).click();
    const roster = page.getByRole('dialog', { name: 'Quem é do time' });
    const bruno = roster.getByRole('checkbox', { name: /Bruno Teixeira/ });
    await expect(bruno).not.toBeChecked();
    await bruno.check();
    await roster.getByRole('button', { name: 'Pronto' }).click();
    await expect(page.locator('[data-team-line="Bruno Teixeira"]')).toBeVisible();
  });

  test('o aviso de homologação aparece no alto e um novo é marcado para o time', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText(/^Homologação vai travar /)).toBeVisible();
    await openMoreActions(page);
    await page.getByRole('dialog', { name: 'Mais ações' }).getByRole('button', { name: 'Avisar homologação' }).click();
    const dialog = page.getByRole('dialog', { name: 'Avisar o time: homologação em andamento' });
    const start = new Date(Date.now() - 30 * 60_000);
    await dialog.getByLabel('A partir de').fill(local(start));
    await dialog.getByLabel('Até').fill(local(new Date(start.getTime() + 3 * 3_600_000)));
    await dialog.getByLabel('Motivo').fill('Homologação com o cliente');
    await dialog.getByRole('button', { name: 'Avisar o time' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(/^Homologação travada até /)).toBeVisible();

    // Com a homologação travada, subir pede uma escolha: esperar acabar, ou um motivo.
    await openMoreActions(page);
    await page.getByRole('dialog', { name: 'Mais ações' }).getByRole('button', { name: 'Subir para homolog' }).click();
    const promote = page.getByRole('dialog', { name: /Subir para Homologação/ });
    await expect(promote.getByText(/^Homologação travada até /)).toBeVisible();
    await expect(promote.getByText('Quem mais está mexendo nisso')).toBeVisible();
    await expect(promote.getByText(/Ana Ribeiro · feature\/4533/)).toBeVisible();
    const confirm = promote.getByRole('button', { name: 'Abrir Pull Request' });
    await expect(confirm).toBeDisabled();
    await promote.getByLabel('Subir mesmo assim').check();
    await promote.getByLabel('Por que precisa subir agora?').fill('Correção pedida pelo cliente');
    await expect(confirm).toBeEnabled();
    await promote.getByLabel('Subir mesmo assim').uncheck();
    await promote.getByRole('button', { name: 'Agendar para quando acabar' }).click();
    await expect(promote.getByText(/^Homologação travada/)).toBeHidden();
  });
});
