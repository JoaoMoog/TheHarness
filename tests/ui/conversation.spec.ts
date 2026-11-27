import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * The Conversa in the prototype, with a pretend microphone, voice and
 * Windows voice: the person opens it, each question is read aloud, the
 * answer heard goes by itself two seconds after they stop talking (or is
 * corrected first), each change shows with "Desfazer", and "Encerrar" shows
 * what changed.
 */

/** A Windows voice that speaks at once, and remembers what it read. */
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

/** Thursday, 27 November 2026, 09:40 in São Paulo: the morning's questions. */
async function morning(page: Page): Promise<void> {
  await page.clock.install({ time: new Date('2026-11-27T12:40:00Z') });
  await page.clock.resume();
}

const question = (page: Page) => page.locator('#conversation-question');

test('opened from the top bar: the question is read aloud, the answer heard goes by itself, and "Desfazer" takes it back', async ({ page }) => {
  await readsAloud(page);
  await morning(page);
  await page.goto('/#visao-geral');
  await page.getByRole('banner').getByRole('button', { name: 'Conversar' }).click();
  await expect(page).toHaveURL(/#conversa$/);
  await expect(question(page)).toHaveText(/^Chegou o card \d+, ".+"\. Vai começar por ele agora\?/);
  await expect.poll(() => page.evaluate(() => (window as unknown as { spoken: string[] }).spoken.length)).toBe(1);

  // It listens by itself after reading; the pretend voice "hears" a "sim".
  await expect(page.getByText('Você disse')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('Sim, pode começar por ele agora.', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Vai em \d s\.$/)).toBeVisible();

  // Two seconds later it went, and the rules understood it: the task started, the card was seen.
  const started = page.getByText(/^Agora você está em ".+"\.$/);
  await expect(started).toBeVisible({ timeout: 6_000 });
  await expect(page.getByText(/^O card de ".+" foi visto\.$/)).toBeVisible();
  await expect(question(page)).not.toHaveText(/Chegou o card/);

  const row = page.locator('div').filter({ has: started }).last();
  await row.getByRole('button', { name: 'Desfazer' }).click();
  await expect(page.getByText('Desfeito.')).toBeVisible();
  await expect(row.getByRole('button', { name: 'Desfazer' })).toHaveCount(0);
});

test('"Corrigir" stops the sending; a typed answer, "Pular" and "Encerrar" end with what changed', async ({ page }) => {
  await readsAloud(page);
  await morning(page);
  await page.goto('/#conversa');
  await page.getByRole('main').getByRole('button', { name: 'Conversar' }).click();
  await expect(page.getByText('Você disse')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Corrigir' }).click();
  // What was heard is in the field, to change before it goes.
  const field = page.getByLabel('Ou digite a resposta');
  await expect(field).toHaveValue('Sim, pode começar por ele agora.');
  await field.fill('Agora não.');
  await page.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.getByText('Agora não.', { exact: false })).toBeVisible();
  await expect(page.getByText(/^O card de ".+" foi visto\.$/)).toBeVisible();
  await expect(page.getByText(/^Agora você está em/)).toHaveCount(0);

  // The rest is skipped, up to the last question.
  for (let turn = 0; turn < 5 && (await question(page).textContent()) !== 'Mais alguma coisa? Algum pedido novo?'; turn++) {
    await page.getByRole('button', { name: 'Pular' }).click();
  }
  await expect(question(page)).toHaveText('Mais alguma coisa? Algum pedido novo?');
  await page.getByRole('button', { name: 'Pular' }).click();
  await expect(page.getByText(/^Era isso\./)).toBeVisible();

  await page.getByRole('button', { name: 'Encerrar' }).click();
  const summary = page.getByRole('region', { name: 'O que a Conversa mudou' });
  await expect(summary).toBeVisible();
  await expect(summary.getByRole('listitem')).toHaveCount(1);
  await expect(summary).toContainText('Não usou créditos de IA.');
  await expect(page.getByRole('button', { name: 'Conversar de novo' })).toBeVisible();
});

test('with "Enviar sozinho" off, what was heard waits in the field for "Enviar"', async ({ page }) => {
  await readsAloud(page);
  await morning(page);
  await page.goto('/#ajustes');
  const panel = page.getByRole('region', { name: 'Conversa' });
  await panel.getByRole('switch', { name: 'Enviar sozinho quando eu parar de falar' }).click();
  await expect(panel.getByRole('switch', { name: 'Enviar sozinho quando eu parar de falar' })).not.toBeChecked();

  await page.getByRole('banner').getByRole('button', { name: 'Conversar' }).click();
  await expect(page.getByLabel('Ou digite a resposta')).toHaveValue('Sim, pode começar por ele agora.', { timeout: 10_000 });
  await expect(page.getByText(/^Agora você está em/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.getByText(/^Agora você está em ".+"\.$/)).toBeVisible();
});
