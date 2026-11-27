import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * "Teste de voz" in the prototype, which runs the same screens as the app
 * with a pretend microphone and voice: "Testar microfone" shows what was
 * understood, "Prova da voz" counts the words heard wrong, and "Ouvir" reads
 * a question with a Windows voice, never one that would send the text away.
 */

const HEARD = 'Parei na validação do valor, falta subir para homologação.';

const card = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'Teste de voz', exact: true }) });
const part = (page: Page, title: string) =>
  card(page).locator('section').filter({ has: page.getByRole('heading', { level: 3, name: title, exact: true }) });

test('"Testar microfone" listens, then shows what the voice understood and how long it took', async ({ page }) => {
  await page.goto('/#ajustes');
  const mic = part(page, 'Testar microfone');
  await mic.getByRole('button', { name: 'Falar' }).click();
  await expect(mic.getByText('Ouvindo…')).toBeVisible();
  await expect(mic.getByRole('meter', { name: 'Volume do microfone' })).toBeVisible();
  await expect(mic.getByText(HEARD)).toBeVisible({ timeout: 10_000 });
  await expect(mic.getByText('Virou texto em 2,9 s.')).toBeVisible();
  await expect(mic.getByText('Ouvindo…')).toHaveCount(0);
});

test('"Parar" ends listening, and Esc too', async ({ page }) => {
  await page.goto('/#ajustes');
  const mic = part(page, 'Testar microfone');
  await mic.getByRole('button', { name: 'Falar' }).click();
  await expect(mic.getByText('Ouvindo…')).toBeVisible();
  await page.keyboard.press('Escape');
  // What was said so far goes on to become text.
  await expect(mic.getByText(HEARD)).toBeVisible({ timeout: 10_000 });

  await mic.getByRole('button', { name: 'Falar' }).click();
  await mic.getByRole('button', { name: 'Parar' }).click();
  await expect(mic.getByRole('button', { name: 'Falar' })).toBeVisible({ timeout: 10_000 });
});

test('"Prova da voz": sentences with the person\'s own names, the words heard wrong, and a result to copy', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/#ajustes');
  const proof = part(page, 'Prova da voz');
  await proof.getByRole('button', { name: 'Começar a prova' }).click();
  await expect(proof.getByText('Frase 1 de 12')).toBeVisible();
  await expect(proof.getByText('Parei na validação do valor, falta subir para homologação.', { exact: true })).toBeVisible();

  // The pretend voice hears the first sentence just right.
  await proof.getByRole('button', { name: 'Falar' }).click();
  await expect(proof.getByText('Nenhuma palavra errada.', { exact: false })).toBeVisible({ timeout: 10_000 });
  await proof.getByRole('button', { name: 'Próxima frase' }).click();

  // The second it gets wrong: it always hears the same sentence.
  await expect(proof.getByText('Frase 2 de 12')).toBeVisible();
  await proof.getByRole('button', { name: 'Falar' }).click();
  await expect(proof.getByText(/\d+ palavras erradas\./)).toBeVisible({ timeout: 10_000 });
  await proof.getByRole('button', { name: 'Ler de novo' }).click();
  await expect(proof.getByRole('button', { name: 'Falar' })).toBeVisible();
  await proof.getByRole('button', { name: 'Pular esta' }).click();
  await expect(proof.getByText('Frase 3 de 12')).toBeVisible();

  // The sentences carry the person's own system, repository and card, and never a meeting's name.
  const sentences: string[] = [];
  for (let at = 3; at <= 12; at++) {
    await expect(proof.getByText(`Frase ${at} de 12`)).toBeVisible();
    sentences.push((await proof.locator('blockquote').textContent()) ?? '');
    await proof.getByRole('button', { name: 'Pular esta' }).click();
  }
  expect(sentences.join(' ')).toMatch(/O card \d{4} está parado/);

  await expect(proof).toContainText('Errou 0% das palavras.');
  await expect(proof).toContainText('1 de 12 frases lidas.');
  await proof.getByRole('button', { name: 'Copiar resultado' }).click();
  await expect(page.getByText('Resultado copiado.', { exact: false })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('Prova da voz, Harness');
  expect(copied).toContain('Modelo: Whisper small');
  expect(copied).toContain('1. 0 erros, 2,9 s');
  expect(copied).toContain('12. Pulada.');
});

test('"Ouvir" reads a question with a Portuguese voice of this computer, never one that sends the text away', async ({ page }) => {
  // A stand-in for the Windows voices: Maria speaks here; the "online" one would send the text away.
  await page.addInitScript(() => {
    const spoken: string[] = [];
    const voices = [
      { name: 'Google português do Brasil', lang: 'pt-BR', localService: false, voiceURI: 'google-pt', default: false },
      { name: 'Microsoft Maria - Portuguese (Brazil)', lang: 'pt-BR', localService: true, voiceURI: 'maria', default: true },
      { name: 'Microsoft Helia - Portuguese (Portugal)', lang: 'pt-PT', localService: true, voiceURI: 'helia', default: false },
      { name: 'Microsoft Zira - English (United States)', lang: 'en-US', localService: true, voiceURI: 'zira', default: false },
    ];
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
          spoken.push(`${(utterance.voice as { name: string }).name}: ${utterance.text}`);
          setTimeout(() => utterance.onend?.(), 50);
        },
        cancel() {},
        addEventListener() {},
        removeEventListener() {},
      },
    });
    (window as unknown as { spoken: string[] }).spoken = spoken;
  });
  await page.goto('/#ajustes');
  const listen = part(page, 'A voz que lê as perguntas');
  const choice = listen.getByRole('combobox', { name: 'Voz' });
  await expect(choice.getByRole('option')).toHaveText(['Microsoft Maria - Portuguese (Brazil)', 'Microsoft Helia - Portuguese (Portugal)']);
  await listen.getByRole('button', { name: 'Ouvir' }).click();
  await expect(listen.getByRole('button', { name: 'Ouvir' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { spoken: string[] }).spoken)).toEqual([
    'Microsoft Maria - Portuguese (Brazil): Oi! Onde você parou na tarefa do relatório de estornos?',
  ]);

  // The choice is kept.
  await choice.selectOption('Microsoft Helia - Portuguese (Portugal)');
  await listen.getByRole('button', { name: 'Ouvir' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { spoken: string[] }).spoken.length)).toBe(2);
  expect(await page.evaluate(() => (window as unknown as { spoken: string[] }).spoken[1])).toMatch(/^Microsoft Helia/);
});

test('with no Portuguese voice on the computer, the questions are only written, and nothing breaks', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', {
      value: { getVoices: () => [], speak() {}, cancel() {}, addEventListener() {}, removeEventListener() {} },
    });
  });
  await page.goto('/#ajustes');
  const listen = part(page, 'A voz que lê as perguntas');
  await expect(listen).toContainText('Nenhuma voz em português no Windows: as perguntas aparecem só escritas.', { timeout: 5_000 });
  await expect(listen.getByRole('button', { name: 'Ouvir' })).toHaveCount(0);
});
