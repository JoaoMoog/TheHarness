import { describe, expect, it } from 'vitest';
import { NotAvailableError } from '../../src/shared/application/ports';
import type { VoiceService } from '../../src/shared/application/ports';
import { checkSound, voiceActions } from '../../src/shared/application/checkin/voice';
import type { Heard } from '../../src/shared/domain/model';

/**
 * A voz, como as telas a usam: o som é conferido antes de ir, o texto volta
 * sem o que o modelo inventa, e um problema volta como o motivo dele, nunca
 * como um erro que a tela não consegue ler.
 */

const pretend = (answer: (samples: Float32Array, signal: AbortSignal) => Promise<Heard>): VoiceService => ({
  async warm() {},
  transcribe: answer,
  async test() {
    return { at: '2026-11-27T10:00:00.000Z', ok: true };
  },
  release() {},
});

const host = (voice?: VoiceService) => ({ services: voice ? { voice } : {} });
const second = new Float32Array(16_000);

describe('a voz, como as telas a usam', () => {
  it('aceita só o som que o modelo consegue ouvir: números, até um minuto, nenhum quebrado', () => {
    expect(checkSound(second)).toBe(second);
    expect(() => checkSound(new Float32Array(0))).toThrow();
    expect(() => checkSound(new Float32Array(60 * 16_000 + 1))).toThrow();
    expect(() => checkSound(Float32Array.from([0, Number.NaN]))).toThrow();
    expect(() => checkSound([0, 0.5])).toThrow();
  });

  it('devolve o que foi dito, sem o que o modelo inventou no silêncio', async () => {
    const voice = voiceActions(host(pretend(async () => ({ text: ' Parei na validação. Legendas pela comunidade Amara.org', seconds: 2.94 }))));
    expect(await voice.transcribe(second)).toEqual({ text: 'Parei na validação.', seconds: 2.9 });
    const silence = voiceActions(host(pretend(async () => ({ text: '[Música]', seconds: 1 }))));
    expect(await silence.transcribe(second)).toEqual({ text: '', seconds: 1 });
  });

  it('repassa o motivo quando a voz não consegue ouvir, e um serviço quebrado é informado como queda', async () => {
    const short = voiceActions(host(pretend(async () => ({ problem: 'no-memory' }))));
    expect(await short.transcribe(second)).toEqual({ problem: 'no-memory' });
    const broken = voiceActions(
      host(
        pretend(async () => {
          throw new Error('boom');
        }),
      ),
    );
    expect(await broken.transcribe(second)).toEqual({ problem: 'crashed' });
  });

  it('ouve uma resposta por vez: uma nova, ou Parar, interrompe a que está em andamento', async () => {
    const voice = voiceActions(
      host(
        pretend(
          (_samples, signal) =>
            new Promise<Heard>((resolve) => {
              const timer = setTimeout(() => resolve({ text: 'ouvi', seconds: 1 }), 200);
              signal.addEventListener('abort', () => {
                clearTimeout(timer);
                resolve({ problem: 'stopped' });
              });
            }),
        ),
      ),
    );
    const first = voice.transcribe(second);
    const next = voice.transcribe(second);
    expect(await first).toEqual({ problem: 'stopped' });
    expect(await next).toEqual({ text: 'ouvi', seconds: 1 });

    const stopped = voice.transcribe(second);
    await voice.cancelTranscription();
    expect(await stopped).toEqual({ problem: 'stopped' });
  });

  it('sem a voz nesta versão do app, diz isso', async () => {
    await expect(voiceActions(host()).transcribe(second)).rejects.toBeInstanceOf(NotAvailableError);
  });
});
