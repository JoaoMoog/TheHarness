/**
 * The voice that reads aloud: the Portuguese voices that come with Windows
 * (Maria, Daniel, Francisca…), which speak on this computer. A voice that
 * would send the text away to be spoken (`localService` false, as the
 * "online" voices of some browsers) is never used. During a meeting it stays
 * quiet: the screens check before they call it.
 */

/** Portuguese, from Brazil or elsewhere: "pt-BR", "pt_PT", "pt". */
const PORTUGUESE = /^pt(?:[-_]|$)/i;
const BRAZIL = /^pt[-_]br$/i;

const synthesis = (): SpeechSynthesis | undefined => (typeof window !== 'undefined' ? window.speechSynthesis : undefined);

/**
 * The Portuguese voices that speak on this computer, Brazil's first. The list
 * can come a moment after the page opens, so it waits for it (2 s at most).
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

/** How a voice is shown: "Microsoft Maria - Portuguese (Brazil)" is "Maria (Brasil)". */
export function voiceLabel(voice: Pick<SpeechSynthesisVoice, 'name' | 'lang'>): string {
  const name = voice.name.replace(/^Microsoft\s+/i, '').split(' - ')[0]!.replace(/\s+Online\b.*$/i, '').trim() || voice.name;
  const region = BRAZIL.test(voice.lang) ? 'Brasil' : /^pt[-_]pt$/i.test(voice.lang) ? 'Portugal' : '';
  return region ? `${name} (${region})` : name;
}

/** The voice chosen in Ajustes, while it is still on the computer; otherwise the first. */
export function chosenVoice(voices: readonly SpeechSynthesisVoice[], name: string): SpeechSynthesisVoice | undefined {
  return voices.find((voice) => voice.name === name) ?? voices[0];
}

export interface Speaking {
  /** Ends when the voice is done: it finished, it was stopped, or it could not speak. */
  done: Promise<'ended' | 'stopped' | 'failed'>;
  stop(): void;
}

/** Reads a text aloud. One at a time: whatever was being read stops. */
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

/** Stops whatever is being read. */
export function stopSpeaking(): void {
  synthesis()?.cancel();
}
