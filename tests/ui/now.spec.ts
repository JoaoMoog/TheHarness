import { expect, test } from '@playwright/test';
import { passSwitch, showMoreOptions, toOneThing } from './tabs';
import type { Page } from '@playwright/test';

/**
 * "Agora": a tarefa em que a pessoa está, sempre à vista, com onde ela parou
 * (nada aqui pergunta), e "Por onde começo?" sugere uma tarefa, no card, sem sair da atual.
 * Nada é cronometrado.
 */

/** Na Sala de uma coisa por vez, a tarefa atual (Minhas tarefas saiu da Sala na 0.115.0). */
const nowCard = (page: Page) => page.getByRole('region', { name: /^Você está em: / });

test.describe('a tarefa em que a pessoa está', () => {
  test('aparece no Dashboard e na barra de cima, com onde a pessoa parou', async ({ page }) => {
    await page.goto('/#sala');
    await toOneThing(page);
    const card = nowCard(page);
    await expect(card.getByRole('link', { name: /Limite do PIX por horário/ })).toBeVisible();
    await expect(page.getByRole('banner').getByRole('link', { name: /Agora: Limite do PIX por horário/ })).toBeVisible();
    // Nada é cronometrado, e nada pede uma linha.
    await expect(card).not.toContainText(/Hoje \d|no total/);
    await expect(card).toContainText('Validação do valor pronta. Falta subir para homologação e avisar a Marina.');
  });

  test('"Por onde começo?" dá uma tarefa, o porquê e o primeiro passo; outra se pedir; começar a torna a atual', async ({ page }) => {
    await page.goto('/#sala');
    await toOneThing(page);
    // "Por onde começo?" fica no "Mais" da tarefa atual: o botão à vista é só o próximo passo.
    await nowCard(page).getByRole('button', { name: /^Mais ações de / }).click();
    await page.getByRole('dialog', { name: /^Mais ações de / }).getByRole('button', { name: 'Por onde começo?' }).click();
    const suggestion = page.getByRole('region', { name: 'Por onde começo?' });
    const first = await suggestion.locator('a').first().innerText();
    // A tarefa em que a pessoa está não é sugerida: ela já está nela.
    expect(first).not.toBe('Limite do PIX por horário');
    await expect(suggestion.locator('p').first()).toBeVisible();
    await suggestion.getByRole('button', { name: 'Outra sugestão' }).click();
    await expect(suggestion.locator('a').first()).not.toHaveText(first);
    const second = await suggestion.locator('a').first().innerText();
    await suggestion.getByRole('button', { name: `Começar ${second}` }).click();
    await passSwitch(page);
    // Com a IA conectada, o app pergunta se a pessoa quer deixar os agentes fazerem; aqui, ela mesma faz.
    await page.getByRole('dialog', { name: 'Resolver com o agente?' }).getByRole('button', { name: 'Eu mesmo faço' }).click();
    await expect(nowCard(page)).toContainText(second);
    await expect(page.getByRole('region', { name: 'Por onde começo?' })).toHaveCount(0);
  });

  test('uma tarefa diz quando a pessoa está nela, e "Fazer agora" leva a pessoa para ela', async ({ page }) => {
    await page.goto('/#tarefa-4498');
    const strip = page.getByRole('region', { name: 'Agora' });
    await strip.getByRole('button', { name: 'Fazer agora: Erro ao gerar segunda via de boleto' }).click();
    await passSwitch(page);
    await page.getByRole('dialog', { name: 'Resolver com o agente?' }).getByRole('button', { name: 'Eu mesmo faço' }).click();
    await expect(strip).toContainText('Você está nesta tarefa agora.');
    await expect(page.getByRole('banner').getByRole('link', { name: /Agora: Erro ao gerar segunda via de boleto/ })).toBeVisible();
    await page.goto('/#sala');
    await toOneThing(page);
    await expect(nowCard(page)).toContainText('Erro ao gerar segunda via de boleto');
  });

  test('com o calendário, diz até quando a pessoa está livre, o que vem depois e as reuniões do dia', async ({ page }) => {
    // Dez da manhã em São Paulo, num dia de semana, e o relógio para ali: dentro do horário de trabalho,
    // então há tempo livre para mostrar, e as reuniões dos dados de exemplo caem em horas redondas.
    await page.clock.install({ time: new Date('2026-11-25T12:50:00Z') });
    await page.clock.pauseAt(new Date('2026-11-25T13:00:00Z'));
    await page.goto('/#sala');
    await toOneThing(page);
    const card = nowCard(page);
    // Na Sala de uma coisa por vez, a barra do tempo que falta até a próxima reunião.
    await expect(card).toContainText('Faltam 45 min até Refinamento do backlog às 10:45');
    // A reunião que a pessoa recusou não ocupa tempo e não aparece.
    await expect(card).not.toContainText('Apresentação da área');

    // Durante uma reunião, não há tempo livre para contar.
    await page.clock.fastForward('50:00');
    await expect(card.locator('[data-time-bar]')).toHaveCount(0);
  });

  test('o protótipo simula uma reunião: nada pergunta nada enquanto ela dura; o fim dela lembra a pessoa da tarefa em que está', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-25T12:50:00Z') });
    await page.clock.pauseAt(new Date('2026-11-25T13:00:00Z'));
    await page.goto('/#ajustes');
    await showMoreOptions(page);
    await page.getByRole('button', { name: 'Simular reunião' }).click();
    await expect(page.getByText('Reunião simulada: acaba em 8 segundos.')).toBeVisible();
    const corner = page.getByRole('region', { name: 'Agora' });
    await expect(corner).toHaveCount(0);
    // Nada para: a barra de cima ainda diz em que tarefa a pessoa está.
    await expect(page.getByRole('banner').getByRole('link', { name: /Agora: Limite do PIX por horário/ })).toBeVisible();

    await page.clock.fastForward(8000);
    await expect(corner).toContainText('A reunião acabou. Você está em "Limite do PIX por horário"');
    await expect(corner).toContainText('Livre até 10:45 (45 min) · depois: Refinamento do backlog');
    await expect(corner).toContainText('Durante a reunião chegou 1 aviso.');
    // Nada para clicar para seguir em frente.
    await expect(corner.getByRole('button', { name: 'Voltar' })).toHaveCount(0);
  });

  test('Ajustes diz o que o app faz sozinho com a tarefa atual e guarda a escolha; o atalho do check-in saiu', async ({ page }) => {
    await page.goto('/#ajustes');
    await showMoreOptions(page);
    const panel = page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'Tarefa atual' }) });
    await expect(panel.getByRole('switch', { name: 'Seguir a branch' })).toBeChecked();
    await expect(panel.getByRole('switch', { name: 'Som nos avisos' })).not.toBeChecked();
    await panel.getByRole('switch', { name: 'Som nos avisos' }).click();
    await expect(panel.getByRole('switch', { name: 'Som nos avisos' })).toBeChecked();
    // O atalho do check-in saiu junto com ele (0.61.0): as teclas não abrem nada.
    await expect(page.getByText('Atalho do check-in')).toHaveCount(0);
    await page.keyboard.press('Control+Alt+KeyO');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // A voz e a conversa continuam com o painel delas.
    await expect(page.getByRole('region', { name: 'Microfone e voz' }).getByText('Enviar sozinho quando eu parar de falar')).toBeVisible();
  });

  test('o protótipo simula uma troca de branch: o canto diz qual é a tarefa atual e que o card mudou, com "Desfazer"; ele não pergunta nada', async ({ page }) => {
    await page.goto('/#ajustes');
    await showMoreOptions(page);
    await page.getByRole('button', { name: 'Simular troca de branch' }).click();
    const corner = page.getByRole('region', { name: 'Agora' });
    await expect(corner).toContainText(/^Agora: /);
    // O card só muda no Azure com o ok da pessoa (0.44.0): a mudança espera em "Para aprovar", no sino.
    await expect(corner).not.toContainText(/foi para Active/);
    await page.locator('[data-alerts-button]').click();
    const box = page.getByRole('dialog', { name: 'Caixa do Maestro' });
    await expect(box.getByRole('tab', { name: /Para aprovar/ })).toHaveAttribute('aria-selected', 'true');
    const row = box.locator('[data-approval="card-sync"]').filter({ hasText: 'Muda o card para' }).first();
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: /^Aprovar:/ }).click();
    await page.keyboard.press('Escape');
    await expect(corner).toContainText(/O card \d+ foi para Active\./);
    await expect(corner.getByRole('textbox')).toHaveCount(0);
    await corner.getByRole('button', { name: 'Desfazer' }).click();
    await expect(corner).not.toContainText(/foi para Active/);
  });
});
