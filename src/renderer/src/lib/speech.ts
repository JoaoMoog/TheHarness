/**
 * A voz que lê em voz alta: as vozes em português que vêm com o Windows
 * (Maria, Daniel, Francisca…), que falam neste computador. Uma voz que
 * mandaria o texto para fora para ser falado (`localService` false, como as
 * vozes "online" de alguns navegadores) nunca é usada. Durante uma reunião ela
 * fica quieta: as telas conferem antes de chamá-la.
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
}
