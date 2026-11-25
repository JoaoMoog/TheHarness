import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * "Agora": the task the person is on, always in sight; "Anotar onde parei"
 * keeps a line without stopping anything (nothing is timed), and "Por onde
 * começo?" suggests one task, in the card, without leaving the one on.
 */

const nowCard = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: /^(Agora|Por onde começo\?)$/ }) });

test.describe('the task the person is on', () => {
  test('shows on the overview and in the top bar, and "Anotar onde parei" keeps where the person stopped, stopping nothing', async ({ page }) => {
    await page.goto('/');
    const card = nowCard(page);
    await expect(card.getByRole('link', { name: 'Limite do PIX por horário' })).toBeVisible();
    await expect(page.getByRole('banner').getByRole('link', { name: /Agora: Limite do PIX por horário/ })).toBeVisible();
    // Nothing is timed.
    await expect(card).not.toContainText(/Hoje \d|no total/);

    await card.getByRole('button', { name: 'Anotar onde parei' }).click();
    const dialog = page.getByRole('dialog', { name: 'Anotar onde parei em Limite do PIX por horário' });
    const note = dialog.getByRole('textbox', { name: 'Onde você parou?' });
    await expect(note).toHaveValue('Validação do valor pronta. Falta subir para homologação e avisar a Marina.');
    await note.fill('Falta só avisar a Marina.');
    await note.press('Enter');
    await expect(page.getByRole('status')).toContainText('Anotado.');
    // Still the one the person is on, with the new line.
    await expect(nowCard(page).getByRole('heading', { level: 2, name: 'Agora' })).toBeVisible();
    await expect(nowCard(page)).toContainText('Onde parei: Falta só avisar a Marina.');
  });

  test('"Por onde começo?" gives one task, why, and the first step; another on request; starting puts it on', async ({ page }) => {
    await page.goto('/');
    await nowCard(page).getByRole('button', { name: 'Por onde começo?' }).click();
    const suggestion = page.getByRole('region', { name: 'Por onde começo?' });
    const first = await suggestion.locator('a').first().innerText();
    // The task the person is on is not suggested: it is already theirs.
    expect(first).not.toBe('Limite do PIX por horário');
    await expect(suggestion.locator('p').first()).toBeVisible();
    await suggestion.getByRole('button', { name: 'Outra sugestão' }).click();
    await expect(suggestion.locator('a').first()).not.toHaveText(first);
    const second = await suggestion.locator('a').first().innerText();
    await suggestion.getByRole('button', { name: `Começar ${second}` }).click();
    await expect(nowCard(page).getByRole('link', { name: second })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Por onde começo?' })).toHaveCount(0);
  });

  test('a task says when the person is on it, and "Fazer agora" moves them to it', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    const strip = page.getByRole('region', { name: 'Agora' });
    await strip.getByRole('button', { name: 'Fazer agora: Erro ao gerar segunda via de boleto' }).click();
    await expect(strip).toContainText('Você está nesta tarefa agora.');
    await expect(page.getByRole('banner').getByRole('link', { name: /Agora: Erro ao gerar segunda via de boleto/ })).toBeVisible();
    await page.goto('/#tarefas');
    await expect(page.getByRole('article').filter({ hasText: 'Erro ao gerar segunda via de boleto' })).toContainText('Agora');
  });

  test('with the calendar, says until when the person is free, what comes next, and the meetings of the day', async ({ page }) => {
    // Ten in the morning in São Paulo, on a weekday, and the clock stands still there: inside the workday,
    // so there is free time to show, and the sample's meetings fall on round times.
    await page.clock.install({ time: new Date('2026-11-25T12:50:00Z') });
    await page.clock.pauseAt(new Date('2026-11-25T13:00:00Z'));
    await page.goto('/');
    const card = nowCard(page);
    await expect(card).toContainText('Livre até 10:45 (45 min) · depois: Refinamento do backlog');
    await expect(card).toContainText('Ainda hoje: 10:45 Refinamento do backlog · 12:45 Revisão da sprint');
    // The meeting the person said no to takes no time, and is not there.
    await expect(card).not.toContainText('Apresentação da área');

    // During a meeting: until when, and which.
    await page.clock.fastForward('50:00');
    await expect(card).toContainText('Em reunião até 11:45: Refinamento do backlog');
  });

  test('the prototype pretends a meeting: the corner asks where the person stopped; its end reminds them what they are on', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-25T12:50:00Z') });
    await page.clock.pauseAt(new Date('2026-11-25T13:00:00Z'));
    await page.goto('/#ajustes');
    await page.getByRole('button', { name: 'Simular reunião' }).click();
    const corner = page.getByRole('region', { name: 'Agora' });
    await expect(corner).toContainText('Reunião começando. Você está em "Limite do PIX por horário"');
    await expect(corner).toContainText('Começou: Daily do time');
    // Nothing stops: the top bar still says what the person is on.
    await expect(page.getByRole('banner').getByRole('link', { name: /Agora: Limite do PIX por horário/ })).toBeVisible();

    await page.clock.fastForward(8000);
    await expect(corner).toContainText('A reunião acabou. Você está em "Limite do PIX por horário"');
    await expect(corner).toContainText('Livre até 10:45 (45 min) · depois: Refinamento do backlog');
    await expect(corner).toContainText('Durante a reunião chegou 1 aviso.');
    // Nothing to click to go on.
    await expect(corner.getByRole('button', { name: 'Voltar' })).toHaveCount(0);
  });

  test('Ajustes says what the app does by itself with the task on, and keeps the choice', async ({ page }) => {
    await page.goto('/#ajustes');
    const panel = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'Tarefa atual' }) });
    await expect(panel.getByRole('switch', { name: 'Seguir a branch' })).toBeChecked();
    await expect(panel.getByRole('switch', { name: 'Som nos avisos' })).not.toBeChecked();
    await panel.getByRole('switch', { name: 'Som nos avisos' }).click();
    await expect(panel.getByRole('switch', { name: 'Som nos avisos' })).toBeChecked();
    await expect(panel.getByText('Ctrl + Alt + O')).toBeVisible();
  });

  test('the prototype pretends a branch switch: the corner says what is on now, the card moved, and asks where the person stopped', async ({ page }) => {
    await page.goto('/#ajustes');
    await page.getByRole('button', { name: 'Simular troca de branch' }).click();
    const corner = page.getByRole('region', { name: 'Agora' });
    await expect(corner).toContainText(/^Agora: /);
    await expect(corner).toContainText(/O card \d+ foi para Active\./);
    const left = corner.getByRole('textbox', { name: 'Onde você parou em "Limite do PIX por horário"?' });
    await left.fill('Faltou avisar a Marina.');
    await left.press('Enter');
    await expect(corner).toHaveCount(0);
    await page.goto('/#tarefa-4521');
    await expect(page.getByText('“Faltou avisar a Marina.”')).toBeVisible();
  });
});
