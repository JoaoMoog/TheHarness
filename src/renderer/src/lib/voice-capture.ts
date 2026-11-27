import { MOST_SECONDS, SAMPLE_RATE, listenStep, micProblemOf, startListening, trimSilence } from '@shared/rules/voice';
import type { ListenStop, MicProblem } from '@shared/rules/voice';

/**
 * The microphone, in the window: opens it, listens until the person stops
 * talking (or presses Parar), closes it, and hands the sound over as numbers
 * at 16,000 a second, one channel, without the silence around it. The sound
 * stays in memory: nothing is written anywhere.
 *
 * It needs nothing the page's security rules forbid: no worker, no
 * WebAssembly, no sound file. The recording is decoded and resampled by the
 * browser itself (an OfflineAudioContext at 16 kHz).
 */

export interface Recorded {
  samples: Float32Array;
  /** Why listening ended: a pause after speech, nothing said, the one-minute limit, or Parar. */
  why: ListenStop | 'stopped';
}

export interface Listening {
  /** The sound, once listening ends. */
  done: Promise<Recorded>;
  /** Parar: stop listening now, and keep what was said. */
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
  /** How loud the microphone is now, from 0 to 1, every 50 ms: for the level bar. */
  onLevel?: (level: number) => void;
}

/** Opens the microphone (the promise ends when it is open) and listens. */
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

  // The level, to know when the person is done. Without it (no sound device for it), Parar and the limit still work.
  let context: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  try {
    context = new AudioContext();
    analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    context.createMediaStreamSource(stream).connect(analyser);
    // A context that starts asleep hears nothing; the recording itself is not affected.
    void context.resume().catch(() => undefined);
  } catch {
    context = null;
    analyser = null;
  }

  // Listening ends once, with the first reason: a pause, nothing said, the limit or Parar.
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
    // A recorder that already stopped by itself (the microphone was unplugged) has nothing more to give.
    if (recorder.state !== 'inactive') {
      const stopped = new Promise<void>((resolve) => recorder.addEventListener('stop', () => resolve(), { once: true }));
      recorder.stop();
      await stopped;
    }
    // The microphone is let go at once: the Windows icon goes away.
    for (const track of stream.getTracks()) track.stop();
    await context?.close().catch(() => undefined);
    // Even when the level said nothing was said, the recording decides: a level that never moved hides no speech.
    if (pieces.length === 0) return { samples: new Float32Array(0), why: reason };
    const recording = new Blob(pieces, { type: recorder.mimeType });
    // Decoded at 16 kHz by the browser itself; a microphone that gave two channels is mixed into one.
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
 * The prototype's microphone: there is none, so it "listens" for a moment,
 * with a level that moves, and hands over a second of silence. The pretend
 * voice answers the same sentence whatever it gets.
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
