import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, launchApp, soundFilesIn } from './app';
import type { Launched } from './app';

/**
 * A voz no app de verdade: "Testar microfone" abre o microfone (um de mentira,
 * que toca resources/voz/teste.wav), para quando a frase acaba, e o processo à
 * parte da voz (com um motor de mentira) transforma o som em texto. A página
 * pode usar o microfone, só para som; a câmera é recusada; e nenhum som é
 * gravado em lugar nenhum.
 */

let launched: Launched | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
});

const CLIP = join(import.meta.dirname, '..', '..', 'resources', 'voz', 'teste.wav');

test('"Testar microfone": o que foi dito vira texto, a câmera é recusada e nenhum som fica guardado', async () => {
  test.setTimeout(90_000);
  const started = Date.now();
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  // Um arquivo de modelo de voz, até onde o app consegue saber (começa como um): quem ouve é o motor de mentira.
  const model = join(dataDir, 'ggml-voz-teste.bin');
  await writeFile(model, Buffer.concat([Buffer.from('lmgg'), Buffer.alloc(1024)]));
  await writeFile(
    join(dataDir, 'dados', 'state.json'),
    JSON.stringify({
      version: 5,
      tasks: [],
      inbox: [],
      pending: [],
      systems: [],
      repositories: [],
      settings: {},
      variables: { IA_LOCAL_VOZ: { value: model, source: 'you' } },
      brainStats: {},
      azureProjects: [],
      connections: [],
    }),
  );

  launched = await launchApp('ok', {
    dataDir,
    env: { HARNESS_FAKE_MIC: CLIP, HARNESS_FAKE_VOICE_ENGINE: '1', HARNESS_FAKE_VOICE_TEXT: 'Parei na validação do valor.' },
  });
  const { window } = launched;
  await window.evaluate(() => {
    location.hash = '#ajustes';
  });

  const localAi = window.locator('section').filter({ has: window.getByRole('heading', { name: 'IA local', exact: true }) });
  await expect(localAi.getByText('Pronta: ggml-voz-teste.bin, indicado em Administração.')).toBeVisible();

  const mic = window.locator('section').filter({ has: window.getByRole('heading', { name: 'Testar microfone' }) });
  await mic.getByRole('button', { name: 'Falar' }).click();
  await expect(mic.getByText('Ouvindo…')).toBeVisible();
  await expect(mic.getByRole('meter', { name: 'Volume do microfone' })).toBeVisible();

  // A frase toca por 5,6 s; a escuta para depois da pausa que vem em seguida, e o som vai como números.
  const heard = mic.getByText(/^Parei na validação do valor\. Ouvi \d+\.\d segundos a 16000 por segundo/);
  await expect(heard).toBeVisible({ timeout: 30_000 });
  const seconds = Number((await heard.textContent())?.match(/Ouvi (\d+\.\d) segundos/)?.[1]);
  // Sem o silêncio em volta: menos do que o áudio inteiro com a pausa, mais do que nada.
  expect(seconds).toBeGreaterThan(3);
  expect(seconds).toBeLessThan(7.5);
  await expect(mic.getByText(/^Virou texto em/)).toBeVisible();
  await expect(mic.getByText('Ouvindo…')).toHaveCount(0);

  // A página pode usar o microfone para som, e nada mais.
  const asked = await window.evaluate(async () => {
    const ask = (constraints: MediaStreamConstraints): Promise<string> =>
      navigator.mediaDevices.getUserMedia(constraints).then(
        (stream) => {
          for (const track of stream.getTracks()) track.stop();
          return 'granted';
        },
        (error: Error) => error.name,
      );
    return { camera: await ask({ video: true }), both: await ask({ audio: true, video: true }), sound: await ask({ audio: true }) };
  });
  expect(asked).toEqual({ camera: 'NotAllowedError', both: 'NotAllowedError', sound: 'granted' });

  // Nada do que foi ouvido foi gravado: nem na pasta do app, nem na pasta temporária.
  expect(await soundFilesIn(dataDir, started)).toEqual([]);
  expect(await soundFilesIn(tmpdir(), started)).toEqual([]);
});
