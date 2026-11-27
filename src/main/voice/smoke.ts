import { readFile } from 'node:fs/promises';
import { readWav } from '@shared/rules/voice';
import { VoiceClient } from './client';
import { forkVoice } from './utility';

/**
 * The start-up check of the voice, for `--smoke`: its process starts and the
 * engine's native file loads, as packaged. With HARNESS_VOICE_SELFTEST
 * pointing to a speech model (CI uses the tiny one), it also turns the test
 * clip into text.
 */

export interface VoiceCheck {
  ok: boolean;
  engine?: string;
  /** Where the engine's native file was loaded from. */
  loadedFrom?: string[];
  selftest?: { text: string; seconds: number; audioSeconds: number; systemInfo?: string };
  problem?: string;
}

export async function checkVoice(options: { addon: string; testClip: string }): Promise<VoiceCheck> {
  const output: string[] = [];
  const client = new VoiceClient(() => forkVoice({ addon: options.addon, onOutput: (text) => output.push(text) }));
  try {
    const hello = await client.start();
    const check: VoiceCheck = { ok: true, engine: hello.engine, loadedFrom: hello.loadedFrom };
    const model = process.env['HARNESS_VOICE_SELFTEST'];
    if (model) {
      await client.request({ kind: 'load', modelPath: model });
      const { samples } = readWav(new Uint8Array(await readFile(options.testClip)));
      const heard = await client.request({ kind: 'transcribe', samples, language: 'pt', threads: 2 });
      check.selftest = heard;
      check.ok = heard.text.trim().length > 0;
    }
    return check;
  } catch (error) {
    return { ok: false, problem: [String((error as Error)?.message ?? error), ...output].join(' | ').slice(0, 1500) };
  } finally {
    client.stop();
  }
}
