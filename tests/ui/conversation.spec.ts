import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * O check-in no protótipo, com microfone, voz e voz do Windows de mentira: a
 * pessoa o abre numa janela por cima da tela (um chat), clica no microfone para falar, a primeira pergunta é o que tem de novo, cada pergunta é lida em voz alta, a resposta ouvida vai sozinha
 * dois segundos depois de a pessoa parar de falar (ou é corrigida antes), cada
 * mudança aparece com "Desfazer", e "Encerrar" mostra o que mudou.
 */

/** Uma voz do Windows que fala na hora e lembra o que leu. */
async function readsAloud(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const spoken: string[] = [];
    const voices = [{ name: 'Microsoft Maria - Portuguese (Brazil)', lang: 'pt-BR', localService: true, voiceURI: 'maria', default: true }];
    class Utterance {
      text: string;
      voice: unknown = null;
      lang = '';
      onend: (() => void) | null = null;
      onerror: ((event: { error: string }) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Utterance });
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => voices,
        speak(utterance: Utterance) {
          spoken.push(utterance.text);
          setTimeout(() => utterance.onend?.(), 20);
        },
        cancel() {},
        addEventListener() {},
        removeEventListener() {},
      },
    });
    (window as unknown as { spoken: string[] }).spoken = spoken;
  });
}

/** Quinta-feira, 27 de novembro de 2026, 09:40 em São Paulo: as perguntas da manhã. */
async function morning(page: Page): Promise<void> {
  await page.clock.install({ time: new Date('2026-11-27T12:40:00Z') });
  await page.clock.resume();
}

const question = (page: Page) => page.locator('#conversation-question');
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Check-in' });
const mic = (page: Page) => dialog(page).getByRole('button', { name: 'Falar a resposta' });

test('aberto pela barra de cima, como um chat por cima da tela: a pergunta é lida, a pessoa clica no microfone e fala, a resposta vai sozinha, e "Desfazer" volta atrás', async ({ page }) => {
  await readsAloud(page);
  await morning(page);
  await page.goto('/#subidas');
  await page.getByRole('banner').getByRole('button', { name: 'Check-in' }).click();
  // Nada de tela nova: a janela abre por cima de onde a pessoa estava.
  await expect(dialog(page)).toBeVisible();
  await expect(page).toHaveURL(/#subidas$/);
  // Como com um Product Owner, primeiro o que tem de novo; aqui não há nada.
  await expect(question(page)).toHaveText(/O que tem de novo\? Me conta as tarefas que chegaram ou que você começou\./);
  await expect.poll(() => page.evaluate(() => (window as unknown as { spoken: string[] }).spoken.length)).toBe(1);
  await dialog(page).getByRole('button', { name: 'Pular' }).click();
  await expect(question(page)).toHaveText(/Chegou o card \d+, ".+"\. Vai começar por ele agora\?/);
  await expect.poll(() => page.evaluate(() => (window as unknown as { spoken: string[] }).spoken.length)).toBe(2);
  // A pergunta que ficou para trás e "Pulada." continuam no chat.
  await expect(dialog(page).getByRole('log')).toContainText('Pulada.');

  // O microfone só escuta quando a pessoa clica; a voz de mentira "ouve" um "sim", e o que vai é o texto.
  await mic(page).click();
  await expect(dialog(page).getByText('Você disse')).toBeVisible({ timeout: 10_000 });
  await expect(dialog(page).getByText('Sim, pode começar por ele agora.', { exact: true })).toBeVisible();
  await expect(dialog(page).getByText(/^Vai em \d s\.$/)).toBeVisible();

  // Dois segundos depois ela foi, como mensagem escrita, e as regras a entenderam: a tarefa começou, o card foi visto.
  const started = dialog(page).getByText(/^Agora você está em ".+"\.$/);
  await expect(started).toBeVisible({ timeout: 6_000 });
  await expect(dialog(page).getByRole('log')).toContainText('Sim, pode começar por ele agora.falado');
  await expect(dialog(page).getByText(/^O card de ".+" foi visto\.$/)).toBeVisible();
  await expect(question(page)).not.toHaveText(/Chegou o card/);

  const row = dialog(page).locator('div').filter({ has: page.getByText(/^Agora você está em ".+"\.$/) }).last();
  await row.getByRole('button', { name: 'Desfazer' }).click();
  await expect(dialog(page).getByText('Desfeito.')).toBeVisible();
  await expect(row.getByRole('button', { name: 'Desfazer' })).toHaveCount(0);

  // Fechar não encerra: o botão da Sala mostra que ele espera, e abre de novo onde estava.
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await page.goto('/#sala');
  await page.getByRole('main').getByRole('button', { name: /^Check-in · Continuar o check-in$/ }).click();
  await expect(dialog(page).getByText('Desfeito.')).toBeVisible();
});

test('"Corrigir" para o envio; "Sim/Não" e uma resposta digitada; "Pular" e "Encerrar" terminam com o que mudou', async ({ page }) => {
  await readsAloud(page);
  await morning(page);
  await page.goto('/#sala');
  await page.getByRole('main').getByRole('button', { name: 'Check-in', exact: true }).click();
  await expect(question(page)).toHaveText(/O que tem de novo\?/);
  await dialog(page).getByRole('button', { name: 'Pular' }).click();
  await expect(question(page)).toHaveText(/Chegou o card/);
  // Pergunta de sim ou não: as respostas rápidas aparecem.
  await expect(dialog(page).getByRole('group', { name: 'Respostas rápidas' })).toBeVisible();
  await mic(page).click();
  await expect(dialog(page).getByText('Você disse')).toBeVisible({ timeout: 10_000 });
  await dialog(page).getByRole('button', { name: 'Corrigir' }).click();
  // O que foi ouvido está no campo, para mudar antes de ir.
  const field = dialog(page).getByLabel('Sua resposta');
  await expect(field).toHaveValue('Sim, pode começar por ele agora.');
  await field.fill('Agora não.');
  await dialog(page).getByRole('button', { name: 'Enviar' }).click();
  await expect(dialog(page).getByRole('log')).toContainText('Agora não.digitado');
  await expect(dialog(page).getByText(/^O card de ".+" foi visto\.$/)).toBeVisible();
  await expect(dialog(page).getByText(/^Agora você está em/)).toHaveCount(0);

  // O resto é pulado, até não sobrar pergunta.
  const done = dialog(page).getByText(/Era isso\./);
  for (let turn = 0; turn < 5 && !(await done.isVisible()); turn++) {
    await dialog(page).getByRole('button', { name: 'Pular' }).click();
  }
  await expect(done).toBeVisible();

  await dialog(page).getByRole('button', { name: 'Encerrar' }).click();
  const summary = dialog(page).getByRole('region', { name: 'O que o check-in mudou' });
  await expect(summary).toBeVisible();
  await expect(summary.getByRole('listitem')).toHaveCount(1);
  await expect(summary).toContainText('Não usou créditos de IA.');
  await expect(dialog(page).getByRole('button', { name: 'Novo check-in' })).toBeVisible();
});

test('com "Enviar sozinho" desligado, o que foi falado entra no campo e espera pelo "Enviar"', async ({ page }) => {
  await readsAloud(page);
  await morning(page);
  await page.goto('/#ajustes');
  const panel = page.getByRole('region', { name: 'Check-in' });
  await panel.getByRole('switch', { name: 'Enviar sozinho quando eu parar de falar' }).click();
  await expect(panel.getByRole('switch', { name: 'Enviar sozinho quando eu parar de falar' })).not.toBeChecked();

  await page.getByRole('banner').getByRole('button', { name: 'Check-in' }).click();
  await dialog(page).getByRole('button', { name: 'Pular' }).click();
  await expect(question(page)).toHaveText(/Chegou o card/);
  await mic(page).click();
  await expect(dialog(page).getByLabel('Sua resposta')).toHaveValue('Sim, pode começar por ele agora.', { timeout: 10_000 });
  await expect(dialog(page).getByText(/^Agora você está em/)).toHaveCount(0);
  await dialog(page).getByRole('button', { name: 'Enviar' }).click();
  await expect(dialog(page).getByText(/^Agora você está em ".+"\.$/)).toBeVisible();
});
