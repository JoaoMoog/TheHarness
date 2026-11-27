import { mkdir, mkdtemp, readdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, launchApp } from './app';
import type { Launched } from './app';

/**
 * The voice in the real app: "Testar microfone" opens the microphone (a
 * pretend one, playing resources/voz/teste.wav), stops when the sentence
 * ends, and the voice's own process (with a stand-in engine) turns the sound
 * into text. The page may have the microphone, only for sound; the camera is
 * refused; and no sound is written anywhere.
 */

let launched: Launched | null = null;

test.afterEach(async () => {
  const closing = launched;
  launched = null;
  await closeApp(closing);
});

const CLIP = join(import.meta.dirname, '..', '..', 'resources', 'voz', 'teste.wav');
const SOUND_FILE = /\.(wav|webm|ogg|opus|pcm|mp3|m4a|weba)$/i;

/** Sound files written since `since`, anywhere under `folder`. */
async function soundFilesIn(folder: string, since: number): Promise<string[]> {
  const found: string[] = [];
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isFile() || !SOUND_FILE.test(entry.name)) continue;
    const path = join(entry.parentPath, entry.name);
    const info = await stat(path).catch(() => null);
    if (info && info.mtimeMs >= since) found.push(path);
  }
  return found;
}

test('"Testar microfone": what was said becomes text, the camera is refused, and no sound is kept', async () => {
  test.setTimeout(90_000);
  const started = Date.now();
  const dataDir = await mkdtemp(join(tmpdir(), 'harness-test-'));
  await mkdir(join(dataDir, 'dados'), { recursive: true });
  // A speech model's file, as far as the app can tell (it starts as one): the stand-in engine does the hearing.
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

  // The sentence plays for 5.6 s; listening stops after the pause that follows, and the sound goes as numbers.
  const heard = mic.getByText(/^Parei na validação do valor\. Ouvi \d+\.\d segundos a 16000 por segundo/);
  await expect(heard).toBeVisible({ timeout: 30_000 });
  const seconds = Number((await heard.textContent())?.match(/Ouvi (\d+\.\d) segundos/)?.[1]);
  // Without the silence around it: less than the whole clip and the pause, more than nothing.
  expect(seconds).toBeGreaterThan(3);
  expect(seconds).toBeLessThan(7.5);
  await expect(mic.getByText(/^Virou texto em/)).toBeVisible();
  await expect(mic.getByText('Ouvindo…')).toHaveCount(0);

  // The page may have the microphone for sound, and nothing else.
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

  // Nothing heard was written: not in the app's folder, not in the temporary folder.
  expect(await soundFilesIn(dataDir, started)).toEqual([]);
  expect(await soundFilesIn(tmpdir(), started)).toEqual([]);
});
