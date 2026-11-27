import { describe, expect, it } from 'vitest';
import {
  LISTEN,
  PROOF_SIZE,
  cleanTranscript,
  listenStep,
  micProblemOf,
  normalizeForWer,
  numberInWords,
  proofScore,
  proofSentences,
  readWav,
  startListening,
  trimSilence,
  voicedSeconds,
  wordErrorRate,
  wordErrors,
  writeWav,
} from '@shared/rules/voice';
import type { ListenStop } from '@shared/rules/voice';

/**
 * The voice's rules: numbers said in words, how wrong a transcript is, what
 * the speech model makes up on silence, and WAV files.
 */

describe('numbers, as they are said', () => {
  it('in Brazilian Portuguese, up to 999.999', () => {
    const said: Array<[number, string]> = [
      [0, 'zero'],
      [1, 'um'],
      [14, 'catorze'],
      [21, 'vinte e um'],
      [100, 'cem'],
      [101, 'cento e um'],
      [110, 'cento e dez'],
      [999, 'novecentos e noventa e nove'],
      [1000, 'mil'],
      [1005, 'mil e cinco'],
      [1100, 'mil e cem'],
      [1250, 'mil duzentos e cinquenta'],
      [2000, 'dois mil'],
      [4521, 'quatro mil quinhentos e vinte e um'],
      [21_000, 'vinte e um mil'],
      [999_999, 'novecentos e noventa e nove mil novecentos e noventa e nove'],
    ];
    for (const [number, words] of said) expect(numberInWords(number)).toBe(words);
    // Bigger ones, digit by digit: enough to compare.
    expect(numberInWords(1_000_000)).toBe('um zero zero zero zero zero zero');
  });
});

describe('how wrong a transcript is', () => {
  it('compares words, not how they were written', () => {
    expect(normalizeForWer('O card 4.521 está 50% pronto!')).toEqual(['o', 'card', ...numberInWords(4521).split(' '), 'está', 'cinquenta', 'por', 'cento', 'pronto']);
    expect(wordErrorRate('O card 4521 travou.', 'o card quatro mil quinhentos e vinte e um travou')).toBe(0);
    expect(wordErrorRate('Quatorze pedidos', 'catorze pedidos')).toBe(0);
    expect(normalizeForWer('R$ 3,5 mil')).toEqual(['r', 'três', 'vírgula', 'cinco', 'mil']);
  });

  it('counts swapped, missing and extra words against what was said', () => {
    expect(wordErrorRate('parei na validação do valor', 'parei na validação do calor')).toBeCloseTo(0.2);
    expect(wordErrorRate('parei na validação do valor', 'parei na validação')).toBeCloseTo(0.4);
    expect(wordErrorRate('parei na validação', 'eu parei ali na validação')).toBeCloseTo(2 / 3);
    expect(wordErrorRate('', '')).toBe(0);
    expect(wordErrorRate('', 'algo')).toBe(1);
  });
});

describe('what the speech model made up', () => {
  it('drops subtitle credits, notes and loops; keeps what was said', () => {
    expect(cleanTranscript(' Legendas pela comunidade Amara.org')).toBe('');
    expect(cleanTranscript('[Música]')).toBe('');
    expect(cleanTranscript('(risos) Tá bom, pode ser.')).toBe('Tá bom, pode ser.');
    expect(cleanTranscript('Parei na validação do valor. Obrigado por assistir!')).toBe('Parei na validação do valor.');
    expect(cleanTranscript('sim sim sim sim sim')).toBe('sim');
    expect(cleanTranscript('vai pra homologação vai pra homologação vai pra homologação')).toBe('vai pra homologação');
    expect(cleanTranscript('A Marina pediu para mudar o filtro até sexta.')).toBe('A Marina pediu para mudar o filtro até sexta.');
    expect(cleanTranscript(' ... ')).toBe('');
  });
});

describe('WAV files', () => {
  it('reads 16-bit sound back as it was written', () => {
    const samples = Float32Array.from({ length: 1600 }, (_, index) => Math.sin(index / 10) * 0.5);
    const sound = readWav(writeWav(samples, 16_000));
    expect(sound.rate).toBe(16_000);
    expect(sound.samples.length).toBe(1600);
    expect(Math.max(...sound.samples.map((value, index) => Math.abs(value - samples[index]!)))).toBeLessThan(1 / 16_000);
  });

  it('reads 32-bit float sound, and mixes two channels into one', () => {
    const frames = 4;
    const bytes = new Uint8Array(44 + frames * 2 * 4);
    const view = new DataView(bytes.buffer);
    const text = (at: number, value: string): void => value.split('').forEach((char, index) => view.setUint8(at + index, char.charCodeAt(0)));
    text(0, 'RIFF');
    view.setUint32(4, bytes.length - 8, true);
    text(8, 'WAVE');
    text(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 3, true);
    view.setUint16(22, 2, true);
    view.setUint32(24, 16_000, true);
    view.setUint32(28, 16_000 * 8, true);
    view.setUint16(32, 8, true);
    view.setUint16(34, 32, true);
    text(36, 'data');
    view.setUint32(40, frames * 8, true);
    for (let frame = 0; frame < frames; frame++) {
      view.setFloat32(44 + frame * 8, 0.5, true);
      view.setFloat32(44 + frame * 8 + 4, -0.25, true);
    }
    expect(Array.from(readWav(bytes).samples)).toEqual([0.125, 0.125, 0.125, 0.125]);
  });

  it('refuses what is not a WAV file', () => {
    expect(() => readWav(new TextEncoder().encode('não é som'))).toThrow();
  });
});

describe('when the microphone stops listening', () => {
  /** Feeds a level every 50 ms and says when (and why) it stopped. */
  function listen(levelAt: (ms: number) => number): { at: number; why: ListenStop } {
    let state = startListening();
    for (let ms = 0; ms <= 70_000; ms += 50) {
      const step = listenStep(state, levelAt(ms), ms);
      state = step.state;
      if (step.stop) return { at: ms, why: step.stop };
    }
    throw new Error('never stopped');
  }
  const ROOM = 0.004;
  const VOICE = 0.08;

  it('after a pause, once something was said', () => {
    // Speech from 0.5 s to 3 s, then the room.
    expect(listen((ms) => (ms >= 500 && ms < 3000 ? VOICE : ROOM))).toEqual({ at: 3000 + LISTEN.pauseMs - 50, why: 'pause' });
  });

  it('not on a click, nor on short breaths between words', () => {
    const clickThenTalk = listen((ms) => (ms === 600 ? VOICE : ms >= 2000 && ms < 4000 && ms % 400 !== 0 ? VOICE : ROOM));
    expect(clickThenTalk.why).toBe('pause');
    expect(clickThenTalk.at).toBeGreaterThan(4000);
  });

  it('after a while with nothing said, and at the limit', () => {
    expect(listen(() => ROOM)).toEqual({ at: LISTEN.nothingMs, why: 'nothing' });
    // Talking without a pause, after the first moment: up to the limit.
    expect(listen((ms) => (ms < LISTEN.learnMs ? ROOM : VOICE))).toEqual({ at: 60_000, why: 'limit' });
    // Loud from the very first moment is the room itself.
    expect(listen(() => VOICE).why).toBe('nothing');
  });

  it("learns a noisy room's level, so the noise is not taken for speech", () => {
    const NOISY = 0.03;
    expect(listen((ms) => (ms >= 1000 && ms < 2500 ? 0.2 : NOISY))).toEqual({ at: 2500 + LISTEN.pauseMs - 50, why: 'pause' });
  });
});

describe('the silence around what was said', () => {
  const RATE = 16_000;
  const tone = (seconds: number, level: number): Float32Array => Float32Array.from({ length: seconds * RATE }, (_, index) => Math.sin(index / 5) * level);
  const join = (...pieces: Float32Array[]): Float32Array => {
    const all = new Float32Array(pieces.reduce((sum, piece) => sum + piece.length, 0));
    let at = 0;
    for (const piece of pieces) {
      all.set(piece, at);
      at += piece.length;
    }
    return all;
  };

  it('is cut, keeping a quarter of a second around the speech', () => {
    const sound = join(tone(2, 0.002), tone(1, 0.2), tone(3, 0.002));
    const trimmed = trimSilence(sound, RATE);
    expect(trimmed.length / RATE).toBeGreaterThan(1.4);
    expect(trimmed.length / RATE).toBeLessThan(1.6);
    expect(voicedSeconds(sound, RATE)).toBeCloseTo(1, 1);
  });

  it('leaves nothing when nothing was said, and everything when it is all speech', () => {
    expect(trimSilence(tone(3, 0.002), RATE).length).toBe(0);
    expect(voicedSeconds(tone(3, 0.002), RATE)).toBe(0);
    expect(trimSilence(tone(2, 0.2), RATE).length).toBe(2 * RATE);
  });
});

describe('when the microphone does not open', () => {
  it('tells a refusal, a missing microphone and a busy one apart', () => {
    const named = (name: string): Error => Object.assign(new Error(name), { name });
    expect(micProblemOf(named('NotAllowedError'))).toBe('blocked');
    expect(micProblemOf(named('SecurityError'))).toBe('blocked');
    expect(micProblemOf(named('NotFoundError'))).toBe('missing');
    expect(micProblemOf(named('OverconstrainedError'))).toBe('missing');
    expect(micProblemOf(named('NotReadableError'))).toBe('busy');
    expect(micProblemOf(named('AbortError'))).toBe('busy');
    expect(micProblemOf(new Error('?'))).toBe('other');
    expect(micProblemOf(null)).toBe('other');
  });
});

describe('"Prova da voz"', () => {
  it('has twelve sentences, three with the person\'s own system, repository and card', () => {
    const sentences = proofSentences({ systems: ['', '123', 'Portal MM'], repositories: ['pix-api'], cards: [0, 4521] });
    expect(sentences).toHaveLength(PROOF_SIZE);
    expect(PROOF_SIZE).toBe(12);
    expect(sentences.filter((sentence) => sentence.includes('Portal MM'))).toHaveLength(1);
    expect(sentences.filter((sentence) => sentence.includes('pix-api'))).toHaveLength(1);
    expect(sentences.filter((sentence) => sentence.includes('4521'))).toHaveLength(1);
  });

  it('has words of its own for someone with no systems, repositories or cards yet', () => {
    const sentences = proofSentences({ systems: [], repositories: [], cards: [] });
    expect(sentences).toHaveLength(PROOF_SIZE);
    expect(sentences.join(' ')).not.toMatch(/undefined|null/);
  });

  it('adds up the words heard wrong over all the sentences, and says the middle and the slowest time', () => {
    expect(wordErrors('parei na validação do valor', 'parei na validação do calor')).toEqual({ errors: 1, words: 5 });
    const score = proofScore([
      { said: 'parei na validação do valor', heard: 'parei na validação do calor', seconds: 3 },
      { said: 'sim pode começar', heard: 'sim pode começar', seconds: 2 },
      { said: 'ainda não', heard: 'ainda', seconds: 5 },
    ]);
    // 2 wrong of 10 words: not the mean of 20%, 0% and 50%.
    expect(score).toEqual({ wer: 0.2, errors: 2, words: 10, middleSeconds: 3, slowestSeconds: 5 });
    expect(proofScore([])).toEqual({ wer: 0, errors: 0, words: 0, middleSeconds: 0, slowestSeconds: 0 });
    expect(proofScore([{ said: 'a', heard: 'a', seconds: 1 }, { said: 'b', heard: 'b', seconds: 4 }]).middleSeconds).toBe(2.5);
  });
});
