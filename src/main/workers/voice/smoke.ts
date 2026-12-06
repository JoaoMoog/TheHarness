import { readFile } from 'node:fs/promises';
import { readWav } from '@shared/domain/checkin/voice';
import { VoiceClient } from './client';
import { forkVoice } from './utility';

/**
 * A verificação de partida da voz, para o `--smoke`: o processo dela inicia e o
 * arquivo nativo do motor carrega, como empacotado. Com HARNESS_VOICE_SELFTEST
 * apontando para um modelo de voz (o CI usa o minúsculo), ela também transforma
 * o áudio de teste em texto.
 */

export interface VoiceCheck {
  ok: boolean;
  engine?: string;
  /** De onde o arquivo nativo do motor foi carregado. */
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
