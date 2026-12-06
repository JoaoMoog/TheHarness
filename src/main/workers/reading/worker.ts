import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { ReadingEnvelope, ReadingProblem } from './protocol';

/**
 * O processo à parte da leitura: um utility process do Electron que o app
 * inicia quando precisa ler uma pergunta em voz alta, e para um pouco depois.
 * Carrega a voz uma vez e responde um pedido por vez.
 */

const argument = (name: string): string | undefined => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const addonPath = argument('addon') ?? '';
const voiceDir = argument('voice') ?? '';
/** Em teste: nada é carregado, e o "som" é meio segundo de silêncio. */
const fake = process.argv.includes('--fake');

/** O contrato da parte nativa do sherpa-onnx (o addon do pacote sherpa-onnx-node). */
interface NativeTts {
  createOfflineTts(config: object): unknown;
  getOfflineTtsSampleRate(handle: unknown): number;
  offlineTtsGenerate(handle: unknown, request: { text: string; sid: number; speed: number; enableExternalBuffer: boolean }): { samples: Float32Array; sampleRate: number };
}

class Problem extends Error {
  constructor(
    readonly problem: ReadingProblem,
    message: string,
  ) {
    super(message);
  }
}

let addon: NativeTts | null = null;
let tts: unknown = null;

function voice(): { addon: NativeTts; tts: unknown } {
  if (!addon) {
    try {
      addon = createRequire(import.meta.url)(addonPath) as NativeTts;
    } catch (error) {
      throw new Problem('missing-runtime', String((error as Error)?.message ?? error));
    }
  }
  if (!tts) {
    try {
      tts = addon.createOfflineTts({
        model: {
          vits: {
            model: join(voiceDir, 'pt_BR-faber-medium.onnx'),
            tokens: join(voiceDir, 'tokens.txt'),
            dataDir: join(voiceDir, 'espeak-ng-data'),
          },
          numThreads: 2,
          provider: 'cpu',
          debug: 0,
        },
        maxNumSentences: 1,
      });
    } catch (error) {
      throw new Problem('bad-voice', String((error as Error)?.message ?? error));
    }
  }
  return { addon, tts };
}

const port = process.parentPort;
let line: Promise<void> = Promise.resolve();

port.on('message', (event) => {
  const request = event.data as ReadingEnvelope;
  line = line.then(() => answer(request));
});

async function answer(request: ReadingEnvelope): Promise<void> {
  try {
    switch (request.kind) {
      case 'hello':
        port.postMessage({ id: request.id, ok: true, result: { engine: fake ? 'fake' : 'sherpa-onnx' } });
        return;
      case 'say': {
        const started = performance.now();
        if (fake) {
          port.postMessage({ id: request.id, ok: true, result: { samples: new Float32Array(11025), sampleRate: 22050, seconds: 0 } });
          return;
        }
        const ready = voice();
        // O Electron não aceita memória de fora do V8: o som vem copiado.
        const said = ready.addon.offlineTtsGenerate(ready.tts, { text: request.text, sid: 0, speed: request.speed, enableExternalBuffer: false });
        port.postMessage({ id: request.id, ok: true, result: { samples: said.samples, sampleRate: said.sampleRate, seconds: (performance.now() - started) / 1000 } });
        return;
      }
    }
  } catch (error) {
    const problem = error instanceof Problem ? error.problem : 'bad-voice';
    port.postMessage({ id: request.id, ok: false, problem, detail: String((error as Error)?.message ?? error).slice(0, 500) });
  }
}
