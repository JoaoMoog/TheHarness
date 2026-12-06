import { constants, setPriority } from 'node:os';
import { MOST_SECONDS, SAMPLE_RATE } from '@shared/domain/checkin/voice';
import type { VoiceEngine } from './engine';
import type { VoiceEnvelope, VoiceProblem, VoiceReply } from './protocol';
import { openWhisper } from './whisper';

/**
 * O processo à parte da voz: um utility process do Electron que o app inicia
 * quando uma conversa precisa ouvir a pessoa, e para um pouco depois.
 *
 * A pessoa está esperando o texto, então não é trabalho para quando o
 * computador está ocioso: ele roda um pouco abaixo da prioridade normal, o
 * bastante para a janela continuar fluida. Responde um pedido por vez. O som
 * chega como números na memória e nunca é escrito em lugar nenhum.
 */

try {
  setPriority(0, constants.priority.PRIORITY_BELOW_NORMAL);
} catch {
  // Não é permitido aqui: ele roda mesmo assim, como um programa normal.
}

const argument = (name: string): string | undefined => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const addonPath = argument('addon') ?? '';
/**
 * O motor de mentira dos testes: ele não ouve nada, e diz quanto som recebeu.
 * Várias respostas, separadas por "|", saem uma a cada vez que ele ouve; a
 * última fica.
 */
const fakeText = argument('fake-text');

class Problem extends Error {
  constructor(
    readonly problem: VoiceProblem,
    message: string,
  ) {
    super(message);
  }
}

let engine: VoiceEngine | null = null;

function opened(): VoiceEngine {
  if (engine) return engine;
  try {
    engine = fakeText !== undefined ? fakeEngine(fakeText) : openWhisper(addonPath);
  } catch (error) {
    throw new Problem('missing-runtime', String((error as Error)?.message ?? error));
  }
  return engine;
}

const port = process.parentPort;
let line: Promise<void> = Promise.resolve();

port.on('message', (event) => {
  const request = event.data as VoiceEnvelope;
  line = line.then(() => answer(request));
});

async function answer(request: VoiceEnvelope): Promise<void> {
  let reply: VoiceReply;
  try {
    reply = { id: request.id, ok: true, result: run(request) };
  } catch (error) {
    const problem: VoiceProblem = error instanceof Problem ? error.problem : 'crashed';
    reply = { id: request.id, ok: false, problem, detail: String((error as Error)?.message ?? error).slice(0, 500) };
  }
  port.postMessage(reply);
}

function run(request: VoiceEnvelope): unknown {
  switch (request.kind) {
    case 'hello': {
      const voice = opened();
      return { engine: voice.name, loadedFrom: loadedFrom() };
    }
    case 'load':
      try {
        return opened().load(request.modelPath);
      } catch (error) {
        if (error instanceof Problem) throw error;
        const message = String((error as Error)?.message ?? error);
        throw new Problem(/memory|alloc/i.test(message) ? 'no-memory' : 'bad-file', message);
      }
    case 'transcribe': {
      const samples = soundOf(request.samples);
      try {
        return opened().transcribe(samples, { language: 'pt', threads: Math.max(1, Math.min(16, Math.round(request.threads) || 1)) });
      } catch (error) {
        if (error instanceof Problem) throw error;
        const message = String((error as Error)?.message ?? error);
        throw new Problem(/no speech model|not loaded|closed/i.test(message) ? 'not-loaded' : 'crashed', message);
      }
    }
    case 'unload':
      engine?.unload();
      return null;
  }
}

/** O som como o modelo o ouve: números, no máximo um minuto, nenhum deles quebrado. */
function soundOf(value: unknown): Float32Array {
  const samples = value instanceof Float32Array ? value : ArrayBuffer.isView(value) ? new Float32Array(value.buffer.slice(0)) : null;
  if (!samples) throw new Problem('bad-audio', 'The sound did not arrive as numbers.');
  if (samples.length === 0 || samples.length > MOST_SECONDS * SAMPLE_RATE) throw new Problem('bad-audio', `The sound is ${samples.length} samples long.`);
  for (const sample of samples) if (!Number.isFinite(sample)) throw new Problem('bad-audio', 'The sound has a broken number.');
  return samples;
}

/** De onde o arquivo nativo do motor foi carregado, para a verificação de partida. */
function loadedFrom(): string[] {
  const report = process.report?.getReport() as { sharedObjects?: string[] } | undefined;
  return (report?.sharedObjects ?? []).filter((path) => /nodejs_whisper\.node|msvcp140|vcruntime140/i.test(path));
}

function fakeEngine(said: string): VoiceEngine {
  const answers = said.split('|').map((answer) => answer.trim());
  let heard = 0;
  let loaded = false;
  return {
    name: 'fake',
    load() {
      loaded = true;
      return { seconds: 0 };
    },
    transcribe(samples) {
      if (!loaded) throw new Problem('not-loaded', 'No speech model is loaded.');
      let sum = 0;
      for (const sample of samples) sum += Math.abs(sample);
      const audioSeconds = samples.length / SAMPLE_RATE;
      const text = answers[Math.min(heard++, answers.length - 1)] ?? '';
      // Quanto som chegou, dito em palavras: uma observação entre parênteses seria limpa junto com o que os modelos inventam.
      return { text: `${text} Ouvi ${audioSeconds.toFixed(1)} segundos a ${SAMPLE_RATE} por segundo, soma ${sum.toFixed(2)}.`, seconds: 0.01, audioSeconds };
    },
    unload() {
      loaded = false;
    },
  };
}
