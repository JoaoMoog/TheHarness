import { describe, expect, it } from 'vitest';
import { NotAvailableError } from '../../src/shared/engine/services';
import type { VoiceService } from '../../src/shared/engine/services';
import { checkSound, voiceActions } from '../../src/shared/engine/voice';
import type { Heard } from '../../src/shared/domain';

/**
 * The voice, as the screens use it: the sound is checked before it goes, the
 * text comes back without what the model makes up, and a problem comes back
 * as its reason, never as an error the screen cannot read.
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

describe('the voice, as the screens use it', () => {
  it('takes only sound the model can hear: numbers, up to a minute, none broken', () => {
    expect(checkSound(second)).toBe(second);
    expect(() => checkSound(new Float32Array(0))).toThrow();
    expect(() => checkSound(new Float32Array(60 * 16_000 + 1))).toThrow();
    expect(() => checkSound(Float32Array.from([0, Number.NaN]))).toThrow();
    expect(() => checkSound([0, 0.5])).toThrow();
  });

  it('gives back what was said, without what the model made up on silence', async () => {
    const voice = voiceActions(host(pretend(async () => ({ text: ' Parei na validação. Legendas pela comunidade Amara.org', seconds: 2.94 }))));
    expect(await voice.transcribe(second)).toEqual({ text: 'Parei na validação.', seconds: 2.9 });
    const silence = voiceActions(host(pretend(async () => ({ text: '[Música]', seconds: 1 }))));
    expect(await silence.transcribe(second)).toEqual({ text: '', seconds: 1 });
  });

  it('passes the reason along when the voice cannot hear, and a broken service is said as a crash', async () => {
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

  it('hears one answer at a time: a new one, or Parar, stops the one under way', async () => {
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

  it('without the voice in this version of the app, says so', async () => {
    await expect(voiceActions(host()).transcribe(second)).rejects.toBeInstanceOf(NotAvailableError);
  });
});
