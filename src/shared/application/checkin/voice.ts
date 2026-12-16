import type { MaestroApi } from '../../contracts/api';
import { MOST_SECONDS, SAMPLE_RATE, cleanTranscript } from '../../domain/checkin/voice';
import { NotAvailableError } from '../ports';
import type { Services } from '../ports';

/**
 * A voz, do jeito que as telas a usam: o que a pessoa disse, como texto. O
 * trabalho é do serviço (o processo da própria voz no app, um de mentira no
 * protótipo); aqui o som é conferido antes de ir, e o texto é limpo do que o
 * modelo de voz inventa no silêncio.
 */

export type VoiceActions = Pick<MaestroApi, 'transcribe' | 'cancelTranscription'>;

/** O som do jeito que o modelo consegue ouvir: números, no máximo um minuto, nenhum quebrado. */
export function checkSound(samples: unknown): Float32Array {
  if (!(samples instanceof Float32Array)) throw new Error('The sound must come as numbers (a Float32Array).');
  if (samples.length === 0 || samples.length > MOST_SECONDS * SAMPLE_RATE) throw new Error(`The sound is ${samples.length} samples long.`);
  for (const sample of samples) if (!Number.isFinite(sample)) throw new Error('The sound has a broken number.');
  return samples;
}

export interface VoiceHost {
  services: Services;
  /** Deixa o modelo da voz pronto (baixa sozinho quando falta); verdadeiro quando ele está lá. */
  ready?: () => Promise<boolean>;
}

export function voiceActions(host: VoiceHost): VoiceActions {
  /** A transcrição em andamento: uma de cada vez, e a pessoa pode pará-la. */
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
        let heard = await voice.transcribe(sound, controller.signal);
        // Sem o modelo ainda: o app o baixa (ou espera o download que já começou) e ouve de novo.
        if ('problem' in heard && heard.problem === 'no-model' && host.ready) {
          // Parar não para o download (ele continua para a próxima vez), só a espera por ele.
          const stopped = new Promise<false>((resolve) => controller.signal.addEventListener('abort', () => resolve(false), { once: true }));
          const ready = await Promise.race([host.ready(), stopped]);
          if (controller.signal.aborted) return { problem: 'stopped' };
          if (ready) heard = await voice.transcribe(sound, controller.signal);
        }
        if ('problem' in heard) return heard;
        return { text: cleanTranscript(heard.text), seconds: Math.round(heard.seconds * 10) / 10 };
      } catch {
        // Um serviço que quebrou a promessa de responder com o motivo: dito como o motor tendo parado.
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
