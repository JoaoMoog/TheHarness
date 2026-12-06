import { MOST_SECONDS, SAMPLE_RATE, listenStep, micProblemOf, startListening, trimSilence } from '@shared/domain/checkin/voice';
import type { ListenStop, MicProblem } from '@shared/domain/checkin/voice';

/**
 * O microfone, na janela: abre o microfone, escuta até a pessoa parar de
 * falar (ou apertar Parar), fecha e entrega o som como números, 16.000 por
 * segundo, um canal, sem o silêncio em volta. O som fica na memória: nada é
 * gravado em lugar nenhum.
 *
 * Não precisa de nada que as regras de segurança da página proíbem: nenhum
 * worker, nenhum WebAssembly, nenhum arquivo de som. A gravação é decodificada
 * e reamostrada pelo próprio navegador (um OfflineAudioContext a 16 kHz).
 */

export interface Recorded {
  samples: Float32Array;
  /** Por que a escuta terminou: uma pausa depois da fala, nada dito, o limite de um minuto ou Parar. */
  why: ListenStop | 'stopped';
}

export interface Listening {
  /** O som, quando a escuta termina. */
  done: Promise<Recorded>;
  /** Parar: para de escutar agora e fica com o que foi dito. */
  stop(): void;
}

export class MicError extends Error {
  constructor(
    readonly problem: MicProblem,
    detail = '',
  ) {
    super(detail || problem);
    this.name = 'MicError';
  }
}

export interface ListenOptions {
  /** O volume do microfone agora, de 0 a 1, a cada 50 ms: para a barra de nível. */
  onLevel?: (level: number) => void;
}

/** Abre o microfone (a promise termina quando ele está aberto) e escuta. */
export async function openMicrophone(options: ListenOptions = {}): Promise<Listening> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
  } catch (error) {
    throw new MicError(micProblemOf(error), String((error as Error)?.message ?? error));
  }

  const type = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
  const recorder = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 64_000 } : undefined);
  const pieces: Blob[] = [];
  recorder.addEventListener('dataavailable', (event) => {
    if (event.data.size > 0) pieces.push(event.data);
  });

  // O nível, para saber quando a pessoa terminou. Sem ele (sem aparelho de som para isso), Parar e o limite ainda funcionam.
  let context: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  try {
    context = new AudioContext();
    analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    context.createMediaStreamSource(stream).connect(analyser);
    // Um contexto que começa dormindo não ouve nada; a gravação em si não é afetada.
    void context.resume().catch(() => undefined);
  } catch {
    context = null;
    analyser = null;
  }

  // A escuta termina uma vez só, com o primeiro motivo: uma pausa, nada dito, o limite ou Parar.
  let finish: ((why: Recorded['why']) => void) | null = null;
  const ended = new Promise<Recorded['why']>((resolve) => {
    finish = resolve;
  });
  const end = (why: Recorded['why']): void => {
    finish?.(why);
    finish = null;
  };

  const levels = new Float32Array(analyser?.fftSize ?? 0);
  const started = performance.now();
  let state = startListening();
  const timer = window.setInterval(() => {
    const elapsed = performance.now() - started;
    if (!analyser) {
      if (elapsed >= MOST_SECONDS * 1000) end('limit');
      return;
    }
    analyser.getFloatTimeDomainData(levels);
    let sum = 0;
    for (const value of levels) sum += value * value;
    const level = Math.sqrt(sum / levels.length);
    options.onLevel?.(level);
    const step = listenStep(state, level, elapsed);
    state = step.state;
    if (step.stop) end(step.stop);
  }, 50);
  recorder.start(250);

  const done = (async (): Promise<Recorded> => {
    const reason = await ended;
    window.clearInterval(timer);
    // Um gravador que já parou sozinho (o microfone foi desconectado) não tem mais nada para dar.
    if (recorder.state !== 'inactive') {
      const stopped = new Promise<void>((resolve) => recorder.addEventListener('stop', () => resolve(), { once: true }));
      recorder.stop();
      await stopped;
    }
    // O microfone é liberado na hora: o ícone do Windows some.
    for (const track of stream.getTracks()) track.stop();
    await context?.close().catch(() => undefined);
    // Mesmo quando o nível disse que nada foi dito, quem decide é a gravação: um nível que nunca se mexeu não esconde fala.
    if (pieces.length === 0) return { samples: new Float32Array(0), why: reason };
    const recording = new Blob(pieces, { type: recorder.mimeType });
    // Decodificado a 16 kHz pelo próprio navegador; um microfone que deu dois canais é misturado num só.
    const decoded = await new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(await recording.arrayBuffer());
    const samples = trimSilence(mixedDown(decoded), SAMPLE_RATE);
    const most = MOST_SECONDS * SAMPLE_RATE;
    return { samples: samples.length > most ? samples.slice(0, most) : samples, why: reason };
  })();

  return { done, stop: () => end('stopped') };
}

function mixedDown(sound: AudioBuffer): Float32Array {
  if (sound.numberOfChannels === 1) return sound.getChannelData(0);
  const mixed = new Float32Array(sound.length);
  for (let channel = 0; channel < sound.numberOfChannels; channel++) {
    const data = sound.getChannelData(channel);
    for (let index = 0; index < mixed.length; index++) mixed[index]! += data[index]! / sound.numberOfChannels;
  }
  return mixed;
}

/**
 * O microfone do protótipo: não existe, então ele "escuta" por um instante,
 * com um nível que se mexe, e entrega um segundo de silêncio. A voz de mentira
 * responde a mesma frase, receba o que receber.
 */
export async function openPretendMicrophone(options: ListenOptions = {}): Promise<Listening> {
  let stopNow: () => void = () => undefined;
  const done = new Promise<Recorded>((resolve) => {
    let ticks = 0;
    const timer = window.setInterval(() => {
      ticks += 1;
      options.onLevel?.(ticks < 28 ? 0.05 + 0.05 * Math.abs(Math.sin(ticks / 2)) : 0.004);
      if (ticks >= 36) finish('pause');
    }, 50);
    const finish = (why: Recorded['why']): void => {
      window.clearInterval(timer);
      resolve({ samples: new Float32Array(SAMPLE_RATE), why });
    };
    stopNow = () => finish('stopped');
  });
  return { done, stop: () => stopNow() };
}
