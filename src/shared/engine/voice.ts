import type { HarnessApi } from '../api';
import { MOST_SECONDS, SAMPLE_RATE, cleanTranscript } from '../rules/voice';
import { NotAvailableError } from './services';
import type { Services } from './services';

/**
 * The voice, as the screens use it: what the person said, as text. The work
 * is the service's (the voice's own process in the app, a stand-in in the
 * prototype); here the sound is checked before it goes, and the text cleaned
 * of what the speech model makes up on silence.
 */

export type VoiceActions = Pick<HarnessApi, 'transcribe' | 'cancelTranscription'>;

/** The sound as the model can hear it: numbers, at most a minute, none broken. */
export function checkSound(samples: unknown): Float32Array {
  if (!(samples instanceof Float32Array)) throw new Error('The sound must come as numbers (a Float32Array).');
  if (samples.length === 0 || samples.length > MOST_SECONDS * SAMPLE_RATE) throw new Error(`The sound is ${samples.length} samples long.`);
  for (const sample of samples) if (!Number.isFinite(sample)) throw new Error('The sound has a broken number.');
  return samples;
}

export function voiceActions(host: { services: Services }): VoiceActions {
  /** The transcription under way: one at a time, and the person can stop it. */
  let working: AbortController | null = null;

  return {
    async transcribe(samples) {
      const voice = host.services.voice;
      if (!voice) throw new NotAvailableError('voice');
      const sound = checkSound(samples);
      working?.abort();
      const controller = new AbortController();
      working = controller;
      try {
        const heard = await voice.transcribe(sound, controller.signal);
        if ('problem' in heard) return heard;
        return { text: cleanTranscript(heard.text), seconds: Math.round(heard.seconds * 10) / 10 };
      } catch {
        // A service that broke its promise to answer with the reason: said as the engine stopping.
        return { problem: controller.signal.aborted ? 'stopped' : 'crashed' };
      } finally {
        if (working === controller) working = null;
      }
    },

    async cancelTranscription() {
      working?.abort();
    },
  };
}
