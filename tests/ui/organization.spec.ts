import { expect, test } from '@playwright/test';

/**
 * A organização do app: o menu com quatro lugares (e as abas de dentro de cada
 * um), os Ajustes em perguntas com o Avançado escondido, e a Sala do meu jeito.
 */

const nav = (page: import('@playwright/test').Page) => page.getByRole('navigation', { name: 'Lugares do app' });

test.describe('o menu com quatro lugares', () => {
  test('mostra Sala, Entregas, Inteligência e Ajustes, e cada um tem as abas dele', async ({ page }) => {
    await page.goto('/#sala');
    await expect(nav(page).getByRole('link')).toHaveText([/^Sala/, 'Entregas', 'Inteligência', 'Ajustes']);

    await nav(page).getByRole('link', { name: 'Inteligência' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Agentes' })).toBeVisible();
    // O menu revisto (0.29.0): Aprender virou Qualidade, e o Primeiro dia mora dentro do Cérebro.
    await expect(page.getByRole('navigation', { name: 'Partes de Inteligência' }).getByRole('link')).toHaveText(['Agentes', 'Cérebro', 'Custos', 'Qualidade']);
    await page.getByRole('navigation', { name: 'Partes de Inteligência' }).getByRole('link', { name: 'Cérebro' }).click();
    await page.getByRole('link', { name: 'Primeiro dia' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Primeiro dia' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Partes de Inteligência' }).getByRole('link', { name: 'Cérebro' })).toHaveAttribute('aria-current', 'page');

    await nav(page).getByRole('link', { name: 'Ajustes' }).click();
    const settings = page.getByRole('navigation', { name: 'Partes de Ajustes' });
    await expect(settings.getByRole('link')).toHaveText(['Geral', 'Conexões', 'Funções', 'Avançado']);
    await expect(settings.getByRole('link', { name: 'Geral' })).toHaveAttribute('aria-current', 'page');

    // A Sala tem o Plano da semana ao lado.
    await nav(page).getByRole('link', { name: /^Sala/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sala de controle' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Partes de Sala' }).getByRole('link')).toHaveText(['Sala de controle', 'Plano da semana']);
  });

  test('os endereços antigos e os novos chegam no lugar certo', async ({ page }) => {
    for (const [hash, title, place] of [
      ['#subidas', 'Subidas', 'Entregas'],
      ['#entregas', 'Subidas', 'Entregas'],
      ['#cerebro', 'Cérebro', 'Inteligência'],
      ['#inteligencia', 'Agentes', 'Inteligência'],
      ['#conexoes', 'Conexões', 'Ajustes'],
      // A Hoje e o lugar "Trabalho" saíram: os endereços deles levam à Sala, e uma tarefa fica na Sala.
      ['#hoje', 'Sala de controle', /^Sala/],
      ['#trabalho', 'Sala de controle', /^Sala/],
      ['#visao-geral', 'Sala de controle', /^Sala/],
      ['#tarefa-4521', 'Limite do PIX por horário', /^Sala/],
    ] as const) {
      await page.goto(`/${hash}`);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      await expect(nav(page).getByRole('link', { name: place })).toHaveAttribute('aria-current', 'page');
    }
  });
});

test.describe('Ajustes em perguntas', () => {
  test('responder uma pergunta muda o mesmo valor do Avançado, e dá para voltar ao padrão', async ({ page }) => {
    await page.goto('/#ajustes');
    const questions = page.getByRole('region', { name: 'Como o Maestro trabalha para você' });
    await expect(questions).toBeVisible();

    const review = questions.getByRole('group', { name: 'A IA revisa o pull request antes de uma subida?' });
    await expect(review.getByRole('radio', { name: /segura o PR/ })).toBeChecked();
    await review.getByRole('radio', { name: 'Sim, mas só comenta' }).check();
    await expect(page.getByText('Resposta salva.').first()).toBeVisible();

    // Um orçamento só, em dólares; os limites em créditos ficam no Avançado.
    await expect(questions.getByRole('spinbutton', { name: 'Quanto de Copilot o Maestro pode gastar sozinho por dia?' })).toHaveCount(0);
    const budget = questions.getByRole('spinbutton', { name: 'Quanto a IA pode gastar por mês?' });
    await budget.fill('2000000');
    await budget.press('Enter');
    await expect(questions.getByText('Escreva um número inteiro de 0 a 1000000.')).toBeVisible();
    await budget.fill('200');
    await expect(questions.getByText('US$ 200,00 por mês')).toBeVisible();
    await budget.press('Enter');

    // No Avançado, os mesmos valores, com o nome técnico.
    await page.getByRole('navigation', { name: 'Partes de Ajustes' }).getByRole('link', { name: 'Avançado' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Avançado' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: /Revisão da IA antes de subir/ })).toHaveValue('avisar');
    await expect(page.getByRole('textbox', { name: /Orçamento da IA por mês/ })).toHaveValue('200');

    // A busca do Avançado acha pelo nome técnico ou pelo que faz.
    await page.getByRole('searchbox', { name: 'Procurar pelo nome ou pelo que faz' }).fill('proxy');
    await expect(page.getByText('1 de')).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Rede' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Azure DevOps' })).toHaveCount(0);

    await page.getByRole('navigation', { name: 'Partes de Ajustes' }).getByRole('link', { name: 'Geral' }).click();
    await questions.getByRole('button', { name: 'Voltar ao padrão: A IA revisa o pull request antes de uma subida?' }).click();
    await expect(review.getByRole('radio', { name: /segura o PR/ })).toBeChecked();
  });
});

test.describe('Sala do meu jeito', () => {
  test('o modo Simples mostra só as tarefas e a linha do tempo, e fica guardado', async ({ page }) => {
    await page.goto('/#sala');
    await expect(page.getByRole('heading', { name: 'Saúde por repositório' })).toBeVisible();
    await page.getByRole('group', { name: 'Jeito da Sala' }).getByText('Simples').click();
    await expect(page.getByRole('heading', { name: 'Saúde por repositório' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Minhas tarefas' }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Linha do tempo' })).toBeVisible();
    await expect(page.getByText('9 blocos escondidos')).toBeVisible();

    await page.reload();
    await expect(page.getByRole('radio', { name: 'Simples' })).toBeChecked();
    await expect(page.getByRole('heading', { name: 'Saúde por repositório' })).toHaveCount(0);
  });

  test('esconde e reordena blocos pela janela "Sala do meu jeito"', async ({ page }) => {
    await page.goto('/#sala');
    await page.getByRole('button', { name: 'Personalizar' }).click();
    const dialog = page.getByRole('dialog', { name: 'Sala do meu jeito' });
    await dialog.getByRole('switch', { name: 'Fluxo ao vivo' }).click();
    await expect(dialog.getByRole('radio', { name: /Do meu jeito/ })).toBeChecked();
    // Até o topo: passa o Fluxo ao vivo (escondido), o Meu dia, o Check-in e a Linha do tempo.
    for (let times = 0; times < 4; times += 1) await dialog.getByRole('button', { name: 'Subir: Saúde por repositório' }).click();
    await expect(dialog.getByRole('button', { name: 'Subir: Saúde por repositório' })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Pronto' }).click();
    await expect(dialog).toBeHidden();

    await expect(page.getByRole('heading', { name: 'Fluxo ao vivo' })).toHaveCount(0);
    const titles = await page.getByRole('main').getByRole('heading', { level: 2 }).allTextContents();
    const health = titles.findIndex((title) => title.includes('Saúde por repositório'));
    const timeline = titles.findIndex((title) => title.includes('Linha do tempo'));
    expect(health).toBeGreaterThanOrEqual(0);
    expect(health).toBeLessThan(timeline);

    // "Voltar ao padrão" mostra tudo de novo.
    await page.getByRole('button', { name: 'Personalizar' }).click();
    await dialog.getByRole('button', { name: 'Voltar ao padrão' }).click();
    await dialog.getByRole('button', { name: 'Pronto' }).click();
    await expect(page.getByRole('heading', { name: 'Fluxo ao vivo' })).toBeVisible();
  });
});

test.describe('Funções (0.29.0)', () => {
  test('esconder uma função tira ela do menu e da Sala; "Ligar todas" devolve', async ({ page }) => {
    await page.goto('/#ajustes-funcoes');
    await expect(page.getByRole('heading', { level: 1, name: 'Funções' })).toBeVisible();
    await page.getByRole('switch', { name: 'Custos' }).click();
    await page.getByRole('switch', { name: 'Fluxo ao vivo' }).click();
    await expect(page.getByText('13 de 15 ligadas')).toBeVisible();

    await page.goto('/#agentes');
    await expect(page.getByRole('navigation', { name: 'Partes de Inteligência' }).getByRole('link')).toHaveText(['Agentes', 'Cérebro', 'Qualidade']);
    // O endereço da tela escondida leva a outra aba do mesmo lugar.
    await page.goto('/#custos');
    await expect(page.getByRole('heading', { level: 1, name: 'Agentes' })).toBeVisible();
    await page.goto('/#sala');
    await expect(page.getByRole('heading', { name: 'Fluxo ao vivo', exact: true })).toHaveCount(0);

    await page.goto('/#ajustes-funcoes');
    await page.getByRole('button', { name: 'Ligar todas' }).click();
    await page.goto('/#sala');
    await expect(page.getByRole('heading', { name: 'Fluxo ao vivo', exact: true })).toBeVisible();
  });
});
