import { expect, test } from '@playwright/test';
import { showMoreOptions, openWhatISee, openMoreActions } from './tabs';

/**
 * A organização do app: o menu com quatro lugares (e as abas de dentro de cada
 * um), os Ajustes em perguntas com o Avançado escondido, e a Sala do meu jeito.
 */

const nav = (page: import('@playwright/test').Page) => page.getByRole('navigation', { name: 'Lugares do app' });

test.describe('o menu com seis lugares', () => {
  test('mostra Dashboard, Tarefas, Gestão de release, Pipelines, Inteligência e Ajustes, e cada um tem as abas dele', async ({ page }) => {
    await page.goto('/#sala');
    await expect(nav(page).getByRole('link')).toHaveText([/^Dashboard/, 'Tarefas', 'Gestão de release', 'Pipelines', 'Inteligência', 'Ajustes']);

    await nav(page).getByRole('link', { name: 'Inteligência' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Agentes' })).toBeVisible();
    // O menu revisto (0.29.0): Aprender virou Qualidade, e o Primeiro dia mora dentro do Cérebro.
    await expect(page.getByRole('navigation', { name: 'Partes de Inteligência' }).getByRole('link')).toHaveText(['Agentes', 'Cérebro', 'Custos', 'Qualidade']);
    await page.getByRole('navigation', { name: 'Partes de Inteligência' }).getByRole('link', { name: 'Cérebro' }).click();
    // O Primeiro dia abre num modal por cima do Cérebro (0.43.0).
    await page.getByRole('button', { name: 'Primeiro dia' }).click();
    await expect(page.getByRole('dialog', { name: 'Primeiro dia' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { level: 1, name: 'Cérebro' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Partes de Inteligência' }).getByRole('link', { name: 'Cérebro' })).toHaveAttribute('aria-current', 'page');

    await nav(page).getByRole('link', { name: 'Ajustes' }).click();
    const settings = page.getByRole('navigation', { name: 'Partes de Ajustes' });
    await expect(settings.getByRole('link')).toHaveText(['Geral', 'Conexões', 'O que eu vejo', 'Avançado']);
    await expect(settings.getByRole('link', { name: 'Geral' })).toHaveAttribute('aria-current', 'page');

    // A Sala é uma tela só: o Plano da semana abre num modal, por "Mais ações".
    await nav(page).getByRole('link', { name: /^Dashboard/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Partes de Dashboard' })).toHaveCount(0);
    await page.getByRole('group', { name: 'Ações rápidas' }).getByRole('button', { name: 'Mais ações' }).click();
    await page.getByRole('dialog', { name: 'Mais ações' }).getByRole('button', { name: 'Plano da semana' }).click();
    await expect(page.getByRole('dialog', { name: 'Plano da semana' })).toBeVisible();
  });

  test('os endereços antigos e os novos chegam no lugar certo', async ({ page }) => {
    for (const [hash, title, place] of [
      // Entregas e Ambientes juntaram na Gestão de release (0.114.0); Pipelines ficou num lugar próprio.
      ['#subidas', 'Gestão de release', 'Gestão de release'],
      ['#entregas', 'Gestão de release', 'Gestão de release'],
      ['#ambientes', 'Gestão de release', 'Gestão de release'],
      ['#agendar', 'Gestão de release', 'Gestão de release'],
      ['#pipelines', 'Pipelines', 'Pipelines'],
      ['#cerebro', 'Cérebro', 'Inteligência'],
      ['#inteligencia', 'Agentes', 'Inteligência'],
      ['#conexoes', 'Conexões', 'Ajustes'],
      // A Hoje e o lugar "Trabalho" saíram: os endereços deles levam à Sala. Uma tarefa fica em Tarefas (0.77.0).
      ['#hoje', 'Dashboard', /^Dashboard/],
      ['#trabalho', 'Dashboard', /^Dashboard/],
      ['#visao-geral', 'Dashboard', /^Dashboard/],
      ['#tarefas', 'Tarefas', 'Tarefas'],
      ['#tarefa-4521', 'Limite do PIX por horário', 'Tarefas'],
    ] as const) {
      await page.goto(`/${hash}`);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      await expect(nav(page).getByRole('link', { name: place })).toHaveAttribute('aria-current', 'page');
    }
    // O que virou modal: a tela de baixo, com o modal aberto por cima.
    for (const [hash, modal, under] of [
      ['#planejar', 'Plano da semana', /#sala$/],
      ['#primeiro-dia', 'Primeiro dia', /#cerebro$/],
    ] as const) {
      await page.goto(`/${hash}`);
      await expect(page.getByRole('dialog', { name: modal })).toBeVisible();
      await expect(page).toHaveURL(under);
    }
  });
});

test.describe('Ajustes em perguntas', () => {
  test('responder uma pergunta guarda a resposta, e dá para voltar ao padrão', async ({ page }) => {
    await page.goto('/#ajustes');
    await showMoreOptions(page);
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

    // O que tem pergunta não se repete no Avançado (0.68.0).
    await page.getByRole('navigation', { name: 'Partes de Ajustes' }).getByRole('link', { name: 'Avançado' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Avançado' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: /Revisão da IA antes de subir/ })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: /Orçamento da IA por mês/ })).toHaveCount(0);

    await page.getByRole('navigation', { name: 'Partes de Ajustes' }).getByRole('link', { name: 'Geral' }).click();
    await questions.getByRole('button', { name: 'Voltar ao padrão: A IA revisa o pull request antes de uma subida?' }).click();
    await expect(review.getByRole('radio', { name: /segura o PR/ })).toBeChecked();
  });
});

test.describe('O que eu vejo (0.36.0)', () => {
  test('o Dashboard não tem mais modos: um botão abre "O que eu vejo", e o que se desliga fica guardado', async ({ page }) => {
    await page.goto('/#sala');
    await expect(page.getByRole('group', { name: 'Jeito do Dashboard' })).toHaveCount(0);
    await openWhatISee(page);
    const dialog = page.getByRole('dialog', { name: 'O que eu vejo' });
    // O custo da AWS saiu do Dashboard na 0.124.0 (mora em Custos): o bloco para desligar aqui é o time.
    await dialog.getByRole('switch', { name: 'O time agora' }).click();
    await expect(dialog.getByRole('status')).toHaveText('1 bloco desligado.');
    await dialog.getByRole('button', { name: 'Pronto' }).click();
    await expect(page.getByRole('heading', { name: 'O time', exact: true })).toHaveCount(0);
    // 0.128.0: o que está desligado aparece em "Mais ações", junto de "O que eu vejo".
    await openMoreActions(page);
    await expect(page.getByRole('dialog', { name: 'Mais ações' }).getByText('1 bloco desligado')).toBeVisible();
    await page.keyboard.press('Escape');

    await page.reload();
    await expect(page.getByRole('heading', { name: 'O que sobe', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'O time', exact: true })).toHaveCount(0);
  });

  test('esconde e reordena blocos pela janela "O que eu vejo"', async ({ page }) => {
    await page.goto('/#sala');
    await openWhatISee(page);
    const dialog = page.getByRole('dialog', { name: 'O que eu vejo' });
    await dialog.getByRole('switch', { name: 'O time agora' }).click();
    // O time é o único bloco do lugar dele: não há para onde subir nem descer.
    await expect(dialog.getByRole('button', { name: 'Subir: O time agora' })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Descer: O time agora' })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Pronto' }).click();
    await expect(dialog).toBeHidden();

    await expect(page.getByRole('heading', { name: 'O time', exact: true })).toHaveCount(0);

    // "Voltar ao padrão" mostra tudo de novo.
    await openWhatISee(page);
    await dialog.getByRole('button', { name: 'Voltar ao padrão' }).click();
    await dialog.getByRole('button', { name: 'Mostrar tudo' }).click();
    await dialog.getByRole('button', { name: 'Pronto' }).click();
    await expect(dialog).toBeHidden();
    await openWhatISee(page);
    await expect(dialog.getByRole('switch', { name: 'O time agora' })).toBeChecked();
  });

  test('em Ajustes, a mesma lista: esconder uma tela tira ela do menu; "Mostrar tudo" devolve', async ({ page }) => {
    await page.goto('/#ajustes-funcoes');
    await expect(page.getByRole('heading', { level: 1, name: 'O que eu vejo' })).toBeVisible();
    await page.getByRole('switch', { name: 'Custos' }).click();
    // O custo da AWS saiu do Dashboard na 0.124.0: esconder Custos não leva bloco junto.
    await expect(page.getByRole('switch', { name: 'Custo da AWS' })).toHaveCount(0);
    await page.getByRole('switch', { name: 'O time agora' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'desligad' })).toHaveText('1 bloco desligado e 1 tela ou função desligada.');

    await page.goto('/#agentes');
    await expect(page.getByRole('navigation', { name: 'Partes de Inteligência' }).getByRole('link')).toHaveText(['Agentes', 'Cérebro', 'Qualidade']);
    // O endereço da tela escondida leva a outra aba do mesmo lugar.
    await page.goto('/#custos');
    await expect(page.getByRole('heading', { level: 1, name: 'Agentes' })).toBeVisible();
    await page.goto('/#sala');
    // Sem O time, a coluna da esquerda fica só com os ambientes e as próximas subidas.
    await expect(page.locator('[data-room-left]').getByRole('heading', { name: 'O time', exact: true })).toHaveCount(0);

    await page.goto('/#ajustes-funcoes');
    await page.getByRole('button', { name: 'Mostrar tudo' }).click();
    await page.goto('/#sala');
    await expect(page.locator('[data-room-left]').getByRole('heading', { name: 'O time', exact: true })).toBeVisible();
  });

  test('na primeira vez, "Qual é o seu perfil?" monta o Dashboard; "Agora não" deixa tudo', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('maestro-lembrar:perguntar-papel', '1'));
    await page.goto('/#sala');
    const ask = page.getByRole('region', { name: 'Qual é o seu perfil: Analista ou Líder?' });
    await expect(ask).toBeVisible();
    await ask.getByRole('button', { name: /^Líder/ }).click();
    await expect(page.getByRole('status').first()).toContainText('o Dashboard agora é o do líder');
    await expect(ask).toHaveCount(0);
    await openMoreActions(page);
    await expect(page.getByRole('dialog', { name: 'Mais ações' }).getByText('Dashboard do líder')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.getByRole('region', { name: 'Qual é o seu perfil: Analista ou Líder?' })).toHaveCount(0);
  });
});
