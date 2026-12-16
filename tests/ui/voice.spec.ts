import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * "Microfone e voz" no protótipo, que roda as mesmas telas do app com microfone e
 * voz de mentira: "Testar microfone" mostra o que foi entendido, "Prova da voz"
 * conta as palavras ouvidas errado, e "Ouvir" lê uma pergunta com uma voz do
 * Windows, nunca com uma que mandaria o texto para fora.
 */

const HEARD = 'Parei na validação do valor, falta subir para homologação.';

const card = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'Microfone e voz', exact: true }) });
const part = (page: Page, title: string) =>
  card(page).locator('section').filter({ has: page.getByRole('heading', { level: 3, name: title, exact: true }) });

test('"Testar microfone" escuta e depois mostra o que a voz entendeu e quanto tempo levou', async ({ page }) => {
  await page.goto('/#ajustes');
  const mic = part(page, 'Testar microfone');
  await mic.getByRole('button', { name: 'Falar' }).click();
  await expect(mic.getByText('Ouvindo…')).toBeVisible();
  await expect(mic.getByRole('meter', { name: 'Volume do microfone' })).toBeVisible();
  await expect(mic.getByText(HEARD)).toBeVisible({ timeout: 10_000 });
  await expect(mic.getByText('Virou texto em 2,9 s.')).toBeVisible();
  await expect(mic.getByText('Ouvindo…')).toHaveCount(0);
});

test('"Parar" encerra a escuta, e o Esc também', async ({ page }) => {
  await page.goto('/#ajustes');
  const mic = part(page, 'Testar microfone');
  await mic.getByRole('button', { name: 'Falar' }).click();
  await expect(mic.getByText('Ouvindo…')).toBeVisible();
  await page.keyboard.press('Escape');
  // O que foi dito até ali segue e vira texto.
  await expect(mic.getByText(HEARD)).toBeVisible({ timeout: 10_000 });

  await mic.getByRole('button', { name: 'Falar' }).click();
  await mic.getByRole('button', { name: 'Parar' }).click();
  await expect(mic.getByRole('button', { name: 'Falar' })).toBeVisible({ timeout: 10_000 });
});

test('"Prova da voz": frases com os nomes da própria pessoa, as palavras ouvidas errado e um resultado para copiar', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/#ajustes');
  const proof = part(page, 'Prova da voz');
  await proof.getByRole('button', { name: 'Começar a prova' }).click();
  await expect(proof.getByText('Frase 1 de 12')).toBeVisible();
  await expect(proof.getByText('Parei na validação do valor, falta subir para homologação.', { exact: true })).toBeVisible();

  // A voz de mentira ouve a primeira frase certinho.
  await proof.getByRole('button', { name: 'Falar' }).click();
  await expect(proof.getByText('Nenhuma palavra errada.', { exact: false })).toBeVisible({ timeout: 10_000 });
  await proof.getByRole('button', { name: 'Próxima frase' }).click();

  // A segunda ela erra: ela sempre ouve a mesma frase.
  await expect(proof.getByText('Frase 2 de 12')).toBeVisible();
  await proof.getByRole('button', { name: 'Falar' }).click();
  await expect(proof.getByText(/\d+ palavras erradas\./)).toBeVisible({ timeout: 10_000 });
  await proof.getByRole('button', { name: 'Ler de novo' }).click();
  await expect(proof.getByRole('button', { name: 'Falar' })).toBeVisible();
  await proof.getByRole('button', { name: 'Pular esta' }).click();
  await expect(proof.getByText('Frase 3 de 12')).toBeVisible();

  // As frases trazem o sistema, o repositório e o card da própria pessoa, e nunca o nome de uma reunião.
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
  expect(copied).toContain('Prova da voz, Maestro');
  expect(copied).toContain('Modelo: Whisper small');
  expect(copied).toContain('1. 0 erros, 2,9 s');
  expect(copied).toContain('12. Pulada.');
});

test('"Ouvir" lê uma pergunta com uma voz em português deste computador, nunca com uma que manda o texto para fora', async ({ page }) => {
  // Vozes do Windows de mentira: a Maria fala aqui; a "online" mandaria o texto para fora.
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
  const listen = part(page, 'A voz que lê as respostas');
  const choice = listen.getByRole('combobox', { name: 'Voz' });
  await expect(choice.getByRole('option')).toHaveText(['Maria (Brasil)', 'Helia (Portugal)']);
  await listen.getByRole('button', { name: 'Ouvir' }).click();
  await expect(listen.getByRole('button', { name: 'Ouvir' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { spoken: string[] }).spoken)).toEqual([
    'Microsoft Maria - Portuguese (Brazil): Oi! Onde você parou na tarefa do relatório de estornos?',
  ]);

  // A escolha fica guardada.
  await choice.selectOption('Microsoft Helia - Portuguese (Portugal)');
  await listen.getByRole('button', { name: 'Ouvir' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { spoken: string[] }).spoken.length)).toBe(2);
  expect(await page.evaluate(() => (window as unknown as { spoken: string[] }).spoken[1])).toMatch(/^Microsoft Helia/);
});

test('sem voz em português no computador, as respostas aparecem só escritas, e nada quebra', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', {
      value: { getVoices: () => [], speak() {}, cancel() {}, addEventListener() {}, removeEventListener() {} },
    });
  });
  await page.goto('/#ajustes');
  const listen = part(page, 'A voz que lê as respostas');
  await expect(listen).toContainText('Nenhuma voz em português no Windows: as respostas aparecem só escritas.', { timeout: 5_000 });
  await expect(listen.getByRole('button', { name: 'Ouvir' })).toHaveCount(0);
});
