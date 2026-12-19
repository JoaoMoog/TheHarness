import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * "Resolver com o agente" (0.81.0): uma correção pontual que o agente resolve.
 * Antes de começar ele pergunta de qual branch parte (produção, por padrão) e
 * se falta alguma resposta; com pendência, a tarefa espera, o card vai para
 * "Blocked" só pelo "Para aprovar" e a Sala de uma coisa por vez mostra
 * "Antes de começar".
 */

async function openOnTasks(page: Page, card: string): Promise<ReturnType<Page['getByRole']>> {
  await page.goto('/#tarefas');
  await page.getByRole('searchbox', { name: /Procurar/ }).fill(`#${card}`);
  await page.getByRole('list', { name: 'Lista de tarefas' }).getByRole('button', { name: new RegExp(`#${card}`) }).click();
  const detail = page.getByTestId('task-detail');
  await detail.getByRole('button', { name: /^Resolver com o agente: / }).click();
  return page.getByRole('dialog', { name: 'Resolver com o agente?' });
}

test.describe('resolver com o agente', () => {
  test('sem pendência: pergunta a branch (produção por padrão) e o agente começa', async ({ page }) => {
    const ask = await openOnTasks(page, '4498');
    await expect(ask).toContainText('De qual branch o agente parte?');
    await expect(ask.getByRole('radio', { name: 'Produção' })).toBeChecked();
    await expect(ask.getByRole('radio', { name: 'Não, pode começar' })).toBeChecked();
    // Nenhum "Não perguntar de novo": o modal veio do botão, não do "Fazer agora".
    await expect(ask.getByRole('checkbox', { name: /Não perguntar de novo/ })).toHaveCount(0);
    expect((await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations).toEqual([]);
    await ask.getByRole('button', { name: 'Começar com o agente' }).click();
    await expect(ask).toHaveCount(0);
    await expect(page.getByText(/começou a partir da branch escolhida/)).toBeVisible();
  });

  test('com pendência: espera alguém, o card vai para "Para aprovar" e o Dashboard mostra "Antes de começar"', async ({ page }) => {
    const ask = await openOnTasks(page, '4498');
    await ask.getByText('Outra', { exact: true }).click();
    await ask.getByRole('combobox', { name: 'De qual branch o agente parte?' }).fill('release/2.3');
    await ask.getByText('Sim, esperar antes', { exact: true }).click();
    await ask.getByLabel('O que falta').fill('O desconto vale para boleto vencido?');
    await ask.getByLabel(/Quem pode responder/).fill('Ana Souza');
    await expect(ask.getByRole('checkbox', { name: /Pôr o card em "Blocked" no Azure/ })).toBeChecked();
    expect((await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations).toEqual([]);
    await ask.getByRole('button', { name: 'Deixar pendente' }).click();
    await expect(ask).toHaveCount(0);
    await expect(page.getByText('A mudança do card espera você em "Para aprovar".')).toBeVisible();

    // No detalhe, a linha da espera com "Pode começar".
    await expect(page.getByTestId('task-detail').locator('[data-solve-waiting]')).toContainText('esperando Ana Souza');

    // Na Sala de uma coisa por vez: "Antes de começar".
    await page.evaluate(() => localStorage.setItem('maestro-lembrar:sala-inteira', '0'));
    await page.goto('/#sala');
    const before = page.locator('[data-before-start]');
    await expect(before).toContainText('Antes de começar');
    await expect(before).toContainText('esperando Ana Souza');
    await expect(before).toContainText('O desconto vale para boleto vencido?');
    await expect(before).toContainText('release/2.3');
    await expect(before).toContainText('card para "Blocked" em Para aprovar');

    // A resposta que destrava vira memória do Maestro.
    await before.getByRole('textbox', { name: 'O que responderam sobre: Erro ao gerar segunda via de boleto' }).fill('O desconto não vale para boleto vencido, só para boleto em dia.');
    await before.getByRole('button', { name: 'Pode começar: Erro ao gerar segunda via de boleto' }).click();
    await expect(page.getByText('O agente começou. Acompanhe na tarefa.')).toBeVisible();
    await expect(before).toHaveCount(0);
    await page.goto('/#cerebro');
    await expect(page.getByRole('main').getByText('O desconto não vale para boleto vencido, só para boleto em dia.').first()).toBeVisible();
  });

  test('"Tirar pendência" tira do Dashboard sem começar', async ({ page }) => {
    const ask = await openOnTasks(page, '4498');
    await ask.getByText('Sim, esperar antes', { exact: true }).click();
    await ask.getByRole('button', { name: 'Deixar pendente' }).click();
    // Sem dizer o que falta nem quem, o modal pede.
    await expect(ask).toContainText('Escreva o que falta, ou diga quem pode responder.');
    await ask.getByLabel('O que falta').fill('Falta o layout da tela');
    await ask.getByRole('checkbox', { name: /Pôr o card em/ }).uncheck();
    await ask.getByRole('button', { name: 'Deixar pendente' }).click();
    await expect(page.getByText('Pendência guardada. Ela aparece no Dashboard, em "Antes de começar".')).toBeVisible();

    await page.evaluate(() => localStorage.setItem('maestro-lembrar:sala-inteira', '0'));
    await page.goto('/#sala');
    const before = page.locator('[data-before-start]');
    await expect(before).toContainText('falta uma resposta');
    await before.getByRole('button', { name: 'Tirar pendência' }).click();
    await expect(page.getByText('Pendência retirada. O agente não começou.')).toBeVisible();
    await expect(before).toHaveCount(0);
  });
});
