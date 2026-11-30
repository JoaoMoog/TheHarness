import { t } from '@/textos';

/**
 * A voz que lê em voz alta. No app de computador, a primeira é uma voz neural
 * (Piper, a "faber", em português do Brasil) que roda neste computador, num
 * processo à parte: soa como uma pessoa lendo, não como a voz robótica do
 * Windows. Depois dela, e quando ela não está aqui, as vozes em português que
 * vêm com o Windows (Maria, Daniel, Francisca…). Uma voz que mandaria o texto
 * para fora para ser falado (`localService` false, como as vozes "online" de
 * alguns navegadores) nunca é usada. Durante uma reunião ela fica quieta: as
 * telas conferem antes de chamá-la.
 */

/** Português, do Brasil ou de outro lugar: "pt-BR", "pt_PT", "pt". */
const PORTUGUESE = /^pt(?:[-_]|$)/i;
const BRAZIL = /^pt[-_]br$/i;

const synthesis = (): SpeechSynthesis | undefined => (typeof window !== 'undefined' ? window.speechSynthesis : undefined);

/**
 * As vozes em português que falam neste computador, as do Brasil primeiro. A
 * lista pode chegar um instante depois de a página abrir, então espera por ela
 * (2 s no máximo).
 */
export async function localPtVoices(waitMs = 2000): Promise<SpeechSynthesisVoice[]> {
  const speech = synthesis();
  if (!speech) return [];
  let voices = speech.getVoices();
  if (voices.length === 0) {
    await new Promise<void>((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        speech.removeEventListener('voiceschanged', done);
        resolve();
      };
      const timer = setTimeout(done, waitMs);
      speech.addEventListener('voiceschanged', done);
    });
    voices = speech.getVoices();
  }
  return voices
    .filter((voice) => voice.localService && PORTUGUESE.test(voice.lang))
    .sort((a, b) => Number(BRAZIL.test(b.lang)) - Number(BRAZIL.test(a.lang)));
}

/** Como uma voz aparece: "Microsoft Maria - Portuguese (Brazil)" vira "Maria (Brasil)". */
export function voiceLabel(voice: Pick<SpeechSynthesisVoice, 'name' | 'lang'>): string {
  const name = voice.name.replace(/^Microsoft\s+/i, '').split(' - ')[0]!.replace(/\s+Online\b.*$/i, '').trim() || voice.name;
  const region = BRAZIL.test(voice.lang) ? 'Brasil' : /^pt[-_]pt$/i.test(voice.lang) ? 'Portugal' : '';
  return region ? `${name} (${region})` : name;
}

/** A voz escolhida em Ajustes, enquanto ela ainda estiver no computador; senão, a primeira. */
export function chosenVoice(voices: readonly SpeechSynthesisVoice[], name: string): SpeechSynthesisVoice | undefined {
  return voices.find((voice) => voice.name === name) ?? voices[0];
}

export interface Speaking {
  /** Termina quando a voz acaba: ela terminou, foi parada ou não conseguiu falar. */
  done: Promise<'ended' | 'stopped' | 'failed'>;
  stop(): void;
}

/** Lê um texto em voz alta. Um de cada vez: o que estava sendo lido para. */
export function speak(text: string, voice: SpeechSynthesisVoice): Speaking {
  const speech = synthesis();
  if (!speech) return { done: Promise.resolve('failed'), stop: () => undefined };
  speech.cancel();
  playing?.stop();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = voice.lang;
  let stopped = false;
  const done = new Promise<'ended' | 'stopped' | 'failed'>((resolve) => {
    utterance.onend = () => resolve(stopped ? 'stopped' : 'ended');
    utterance.onerror = (event) => resolve(stopped || event.error === 'canceled' || event.error === 'interrupted' ? 'stopped' : 'failed');
  });
  speech.speak(utterance);
  return {
    done,
    stop() {
      stopped = true;
      speech.cancel();
    },
  };
}

/** Para o que estiver sendo lido. */
export function stopSpeaking(): void {
  synthesis()?.cancel();
  playing?.stop();
}

/* --------------------------------------------------------- a voz neural */

/** Como a voz neural é guardada em Ajustes (o nome de uma voz do Windows nunca começa assim). */
export const NEURAL_VOICE = 'harness:faber';

/** Uma voz que lê: a neural deste app, ou uma do Windows. */
export interface ReadingVoice {
  id: string;
  label: string;
  neural: boolean;
  system?: SpeechSynthesisVoice;
}

/** As vozes que podem ler as perguntas: a neural primeiro (quando está aqui), depois as do Windows. */
export async function readingVoices(): Promise<ReadingVoice[]> {
  const speech = typeof window !== 'undefined' ? window.desktop?.speech : undefined;
  const neural = speech ? await speech.available().catch(() => false) : false;
  const system = await localPtVoices();
  return [
    ...(neural ? [{ id: NEURAL_VOICE, label: t.voiceTest.neuralVoice, neural: true }] : []),
    ...system.map((voice) => ({ id: voice.name, label: voiceLabel(voice), neural: false, system: voice })),
  ];
}

/** A voz escolhida em Ajustes, enquanto ela ainda estiver aqui; senão, a primeira (a neural, quando há). */
export function chosenReadingVoice(voices: readonly ReadingVoice[], id: string): ReadingVoice | undefined {
  return voices.find((voice) => voice.id === id) ?? voices[0];
}

let playing: { stop(): void } | null = null;

/** Lê com a voz neural: o som é feito no processo à parte e tocado aqui. */
function speakNeural(text: string): Speaking {
  synthesis()?.cancel();
  playing?.stop();
  let stopped = false;
  let source: AudioBufferSourceNode | null = null;
  let context: AudioContext | null = null;
  let finish: (how: 'ended' | 'stopped' | 'failed') => void = () => undefined;
  const handle = {
    stop() {
      stopped = true;
      try {
        source?.stop();
      } catch {
        // Já tinha parado.
      }
      finish('stopped');
    },
  };
  playing = handle;
  const done = new Promise<'ended' | 'stopped' | 'failed'>((resolve) => {
    finish = resolve;
    void (async () => {
      const said = await window.desktop?.speech.say(text).catch(() => null);
      if (stopped) return;
      if (!said || said.samples.length === 0) return resolve('failed');
      try {
        context = new AudioContext();
        const buffer = context.createBuffer(1, said.samples.length, said.sampleRate);
        buffer.copyToChannel(Float32Array.from(said.samples), 0);
        source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        source.onended = () => resolve(stopped ? 'stopped' : 'ended');
        source.start();
      } catch {
        resolve('failed');
      }
    })();
  }).finally(() => {
    if (playing === handle) playing = null;
    void context?.close().catch(() => undefined);
  });
  return { done, stop: handle.stop };
}

/**
 * Lê um texto com a voz escolhida. Se a voz neural falhar neste computador, a
 * primeira voz do Windows lê no lugar dela: a pergunta nunca fica sem ser lida.
 */
export function read(text: string, voice: ReadingVoice, voices: readonly ReadingVoice[] = []): Speaking {
  if (!voice.neural) return voice.system ? speak(text, voice.system) : { done: Promise.resolve('failed'), stop: () => undefined };
  const neural = speakNeural(text);
  const fallback = voices.find((each) => !each.neural && each.system);
  if (!fallback?.system) return neural;
  let current: Speaking = neural;
  const done = neural.done.then((how) => {
    if (how !== 'failed') return how;
    current = speak(text, fallback.system as SpeechSynthesisVoice);
    return current.done;
  });
  return { done, stop: () => current.stop() };
}
