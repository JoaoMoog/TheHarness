/**
 * The voice, as plain rules: how spoken answers are measured ("Prova da
 * voz"), cleaned of what the speech model makes up on silence, and read from
 * a WAV file. Nothing here touches a microphone or a model; the screens, the
 * engine and the tests use the same functions.
 */

/** The speech model hears 16,000 samples a second, one channel. */
export const SAMPLE_RATE = 16_000;
/** An answer is at most this long: longer is cut. */
export const MOST_SECONDS = 60;

/* ------------------------------------------------------- numbers in words */

const UNITS = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'];
const TEENS = ['dez', 'onze', 'doze', 'treze', 'catorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const TENS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const HUNDREDS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

/** 0 to 999, as spoken. */
function belowThousand(n: number): string {
  if (n === 100) return 'cem';
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds > 0) parts.push(HUNDREDS[hundreds]!);
  if (rest > 0 || parts.length === 0) {
    if (rest < 10) parts.push(UNITS[rest]!);
    else if (rest < 20) parts.push(TEENS[rest - 10]!);
    else {
      const tens = TENS[Math.floor(rest / 10)]!;
      parts.push(rest % 10 === 0 ? tens : `${tens} e ${UNITS[rest % 10]!}`);
    }
  }
  return parts.join(' e ');
}

/**
 * A whole number as it is said in Brazilian Portuguese, up to 999,999:
 * 4521 is "quatro mil quinhentos e vinte e um". Bigger numbers are said digit
 * by digit, which is good enough for comparing what was said.
 */
export function numberInWords(n: number): string {
  if (!Number.isInteger(n) || n < 0) return String(n);
  if (n > 999_999) return String(n).split('').map((digit) => UNITS[Number(digit)]!).join(' ');
  if (n < 1000) return belowThousand(n);
  const thousands = Math.floor(n / 1000);
  const rest = n % 1000;
  const head = thousands === 1 ? 'mil' : `${belowThousand(thousands)} mil`;
  if (rest === 0) return head;
  // "mil e cinco", "mil e duzentos"; but "mil duzentos e cinquenta".
  const joined = rest < 100 || rest % 100 === 0;
  return `${head}${joined ? ' e ' : ' '}${belowThousand(rest)}`;
}

/* ------------------------------------------------- comparing what was said */

/** Words said two ways that mean the same. */
const SAME_WORD: Readonly<Record<string, string>> = { quatorze: 'catorze' };

/**
 * The words of a text as they are compared: lower case, without punctuation,
 * with numbers spelled out ("4521", "4.521" and "quatro mil quinhentos e vinte
 * e um" are the same), so a test counts what was heard, not how it was written.
 */
export function normalizeForWer(text: string): string[] {
  const spelled = text
    .normalize('NFC')
    .toLowerCase()
    .replace(/%/g, ' por cento')
    // 4.521 and 1.000.000: dots between groups of three digits are thousands.
    .replace(/\d{1,3}(?:\.\d{3})+(?!\d)/g, (match) => match.replace(/\./g, ''))
    // 3,5: a decimal comma.
    .replace(/(\d+),(\d+)/g, (_, whole: string, part: string) => `${whole} vírgula ${part}`)
    .replace(/\d+/g, (digits) => ` ${numberInWords(Number(digits))} `);
  return spelled
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => SAME_WORD[word] ?? word);
}

/** Edit distance between two lists of words. */
function wordDistance(a: readonly string[], b: readonly string[]): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length]!;
}

/**
 * How many words were heard wrong, as a share of what was said (the "word
 * error rate"): missing, extra and swapped words all count.
 */
export function wordErrorRate(reference: string, heard: string): number {
  const { errors, words } = wordErrors(reference, heard);
  if (words === 0) return errors === 0 ? 0 : 1;
  return errors / words;
}

/** The words heard wrong, and how many were said: added up over many answers, they give the rate of them all. */
export function wordErrors(reference: string, heard: string): { errors: number; words: number } {
  const said = normalizeForWer(reference);
  return { errors: wordDistance(said, normalizeForWer(heard)), words: said.length };
}

/* ------------------------------------------------------ cleaning what was heard */

/**
 * What speech models write on silence or noise in Portuguese: subtitle
 * credits and sign-offs they learned from videos. Removed wherever they appear.
 */
const MADE_UP: readonly RegExp[] = [
  /legendas?\s+(?:pela|por|da|de)\s+[^.!?\n]*(?:amara\.org|comunidade)[^.!?\n]*[.!?]?/giu,
  /legendas?\s+(?:pela|por)\s+[\p{L} ]{2,40}[.!?]?/giu,
  /amara\.org/giu,
  /obrigad[oa]s?\s+por\s+assistir[^.!?\n]*[.!?]?/giu,
  /inscreva-se\s+no\s+canal[^.!?\n]*[.!?]?/giu,
  /\bsubt[ií]tulos?\s+(?:realizados|por)\b[^.!?\n]*[.!?]?/giu,
];

/** A run of the same few words said over and over: kept once. */
function withoutLoops(text: string): string {
  const words = text.split(/\s+/).filter(Boolean);
  const kept: string[] = [];
  for (let i = 0; i < words.length; ) {
    let skipped = false;
    for (let size = 1; size <= 6 && !skipped; size++) {
      const piece = words.slice(i, i + size);
      if (piece.length < size) break;
      let repeats = 1;
      while (words.slice(i + repeats * size, i + (repeats + 1) * size).join(' ').toLowerCase() === piece.join(' ').toLowerCase()) repeats++;
      if (repeats >= 3) {
        kept.push(...piece);
        i += repeats * size;
        skipped = true;
      }
    }
    if (!skipped) {
      kept.push(words[i]!);
      i++;
    }
  }
  return kept.join(' ');
}

/**
 * What was heard, ready to be shown: without notes such as "[Música]" or
 * "(risos)", without the subtitle credits models make up on silence, and
 * without loops. Empty when nothing was really said.
 */
export function cleanTranscript(text: string): string {
  let clean = text.replace(/\[[^\]]{0,40}\]|\([^)]{0,40}\)|[♪♫]/gu, ' ');
  for (const pattern of MADE_UP) clean = clean.replace(pattern, ' ');
  clean = withoutLoops(clean.replace(/\s+/g, ' ').trim());
  return /[\p{L}\p{N}]/u.test(clean) ? clean.replace(/^[\s.,;:!?-]+/u, '') : '';
}

/* ---------------------------------------------------- when to stop listening */

/**
 * How the microphone decides the person is done: it learns the room's noise
 * in the first moment, counts as speech what is clearly louder than that, and
 * stops after a pause once something was said, after a while with nothing
 * said, or at the limit.
 */
export const LISTEN = {
  /** The first moment, to learn the room's noise. */
  learnMs: 300,
  /** Louder than this many times the noise is speech... */
  over: 3,
  /** ...and never quieter than this (a silent room). */
  least: 0.01,
  /** Speech this long counts (a click does not). */
  speechMs: 150,
  /** A pause this long after speech: the person is done. */
  pauseMs: 1500,
  /** Nothing said for this long: nobody is talking. */
  nothingMs: 8000,
} as const;

export interface ListenState {
  /** The room's noise, learned in the first moment. */
  noise: number;
  heard: number;
  /** When the current loud stretch started, and when speech was last heard. */
  loudSince: number | null;
  lastSpeech: number | null;
  spoke: boolean;
}

export type ListenStop = 'pause' | 'nothing' | 'limit';

export const startListening = (): ListenState => ({ noise: 0, heard: 0, loudSince: null, lastSpeech: null, spoke: false });

/** One look at how loud the microphone is (its RMS, from 0 to 1), some milliseconds after it opened. */
export function listenStep(state: ListenState, level: number, elapsedMs: number): { state: ListenState; stop?: ListenStop } {
  if (elapsedMs >= MOST_SECONDS * 1000) return { state, stop: 'limit' };
  if (elapsedMs < LISTEN.learnMs) {
    const heard = state.heard + 1;
    return { state: { ...state, heard, noise: state.noise + (level - state.noise) / heard } };
  }
  const loud = level > Math.max(state.noise * LISTEN.over, LISTEN.least);
  let next = state;
  if (loud) {
    const loudSince = state.loudSince ?? elapsedMs;
    const spoke = state.spoke || elapsedMs - loudSince >= LISTEN.speechMs;
    next = { ...state, loudSince, spoke, lastSpeech: spoke ? elapsedMs : state.lastSpeech };
  } else if (state.loudSince !== null) {
    next = { ...state, loudSince: null };
  }
  if (next.spoke && next.lastSpeech !== null && elapsedMs - next.lastSpeech >= LISTEN.pauseMs) return { state: next, stop: 'pause' };
  if (!next.spoke && elapsedMs >= LISTEN.nothingMs) return { state: next, stop: 'nothing' };
  return { state: next };
}

/** The loudness of each 20 ms piece of the sound. */
function frameLevels(samples: Float32Array, rate: number): { levels: number[]; size: number } {
  const size = Math.max(1, Math.round(rate / 50));
  const levels: number[] = [];
  for (let start = 0; start < samples.length; start += size) {
    let sum = 0;
    const end = Math.min(samples.length, start + size);
    for (let index = start; index < end; index++) sum += samples[index]! * samples[index]!;
    levels.push(Math.sqrt(sum / (end - start)));
  }
  return { levels, size };
}

/**
 * What counts as speech in this sound: clearly louder than its quietest tenth
 * (the room), but never so high that a sound that is all speech counts as none.
 */
function speechLevel(levels: readonly number[]): number {
  const sorted = [...levels].sort((a, b) => a - b);
  const quiet = sorted[Math.floor(sorted.length * 0.1)] ?? 0;
  const peak = sorted[sorted.length - 1] ?? 0;
  return Math.max(LISTEN.least, Math.min(quiet * LISTEN.over, peak * 0.3));
}

/** The sound without the silence before and after what was said (a quarter of a second is kept around it). */
export function trimSilence(samples: Float32Array, rate: number): Float32Array {
  const { levels, size } = frameLevels(samples, rate);
  const level = speechLevel(levels);
  const first = levels.findIndex((each) => each > level);
  if (first < 0) return new Float32Array(0);
  let last = levels.length - 1;
  while (last > first && levels[last]! <= level) last--;
  const pad = Math.round(rate / 4);
  return samples.slice(Math.max(0, first * size - pad), Math.min(samples.length, (last + 1) * size + pad));
}

/** How many seconds of the sound are speech. */
export function voicedSeconds(samples: Float32Array, rate: number): number {
  const { levels, size } = frameLevels(samples, rate);
  const level = speechLevel(levels);
  return (levels.filter((each) => each > level).length * size) / rate;
}

/* --------------------------------------------------------------- WAV files */

/** A WAV file's sound, one channel, as numbers between -1 and 1. */
export interface WavSound {
  samples: Float32Array;
  rate: number;
}

const PCM = 1;
const FLOAT = 3;
const EXTENSIBLE = 0xfffe;

/**
 * Reads a WAV file: 16-bit whole numbers or 32-bit floats, one channel or
 * more (mixed down to one). Throws on anything else.
 */
export function readWav(bytes: Uint8Array): WavSound {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number): string => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file.');
  let format = 0;
  let channels = 0;
  let rate = 0;
  let bits = 0;
  let data: Uint8Array | null = null;
  for (let at = 12; at + 8 <= bytes.byteLength; ) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (id === 'fmt ') {
      format = view.getUint16(body, true);
      channels = view.getUint16(body + 2, true);
      rate = view.getUint32(body + 4, true);
      bits = view.getUint16(body + 14, true);
      // WAVE_FORMAT_EXTENSIBLE says the real format in its sub-format.
      if (format === EXTENSIBLE && size >= 26) format = view.getUint16(body + 24, true);
    } else if (id === 'data') {
      data = bytes.subarray(body, Math.min(body + size, bytes.byteLength));
    }
    at = body + size + (size % 2);
  }
  if (!data || channels < 1 || rate < 1) throw new Error('The WAV file has no sound.');
  const width = bits / 8;
  if (!((format === PCM && bits === 16) || (format === FLOAT && bits === 32))) throw new Error(`Unsupported WAV format (${format}, ${bits} bits).`);
  const frames = Math.floor(data.byteLength / (width * channels));
  const sound = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const samples = new Float32Array(frames);
  for (let frame = 0; frame < frames; frame++) {
    let sum = 0;
    for (let channel = 0; channel < channels; channel++) {
      const at = (frame * channels + channel) * width;
      sum += format === PCM ? sound.getInt16(at, true) / 32768 : sound.getFloat32(at, true);
    }
    samples[frame] = sum / channels;
  }
  return { samples, rate };
}

/** A WAV file of 16-bit sound, one channel: for tests and the "Prova da voz" fixtures. */
export function writeWav(samples: Float32Array, rate: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string): void => value.split('').forEach((char, index) => view.setUint8(at + index, char.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, PCM, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => view.setInt16(44 + index * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true));
  return bytes;
}

/* ------------------------------------------------------ the microphone's trouble */

/** Why the microphone did not open, in the few words the screens know. */
export type MicProblem = 'blocked' | 'missing' | 'busy' | 'other';

/** The browser's error, as one of those: refused, no microphone, or in use by another program. */
export function micProblemOf(error: unknown): MicProblem {
  const name = (error as { name?: unknown } | null)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'blocked';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'missing';
  if (name === 'NotReadableError' || name === 'AbortError') return 'busy';
  return 'other';
}

/* ----------------------------------------------------------- "Prova da voz" */

/** The person's own names, for the sentences of the test: never a meeting's. */
export interface ProofNames {
  systems: readonly string[];
  repositories: readonly string[];
  cards: readonly number[];
}

interface ProofName {
  system: string;
  repository: string;
  card: number;
}

/**
 * The sentences, as the person will answer in a conversation: where they
 * stopped, yes and no, someone's request, dates, numbers. Three carry their
 * own system, repository and card number, the words a speech model gets wrong
 * most.
 */
const PROOF: ReadonlyArray<string | ((name: ProofName) => string)> = [
  'Parei na validação do valor, falta subir para homologação.',
  'Sim, pode começar por esse agora.',
  'Ainda não, deixa para depois do almoço.',
  'A Marina pediu para mudar o filtro do relatório até sexta-feira.',
  (name) => `No ${name.system}, o erro só aparece quando o valor passa de mil reais.`,
  (name) => `O card ${name.card} está parado esperando o acesso ao banco de homologação.`,
  'Falta testar o estorno com cartão de crédito e com Pix.',
  (name) => `Mexi no ${name.repository}, no serviço que calcula os limites.`,
  'Resolvi a pendência da tela de login, pode dar como feita.',
  'Amanhã cedo eu subo a correção do cálculo de juros.',
  'Lembrar que a homologação cai às dez da noite.',
  'Nada mais por hoje, obrigado.',
];

export const PROOF_SIZE = PROOF.length;

/** For someone with no systems, repositories or cards yet. */
const PROOF_FALLBACK: ProofName = { system: 'sistema de pagamentos', repository: 'pix-api', card: 4521 };

/** A name a person can say: letters in it, and not too long. */
const sayable = (name: string): boolean => /\p{L}/u.test(name) && name.trim().length <= 40;

export function proofSentences(names: ProofNames): string[] {
  const name: ProofName = {
    system: names.systems.map((each) => each.trim()).find(sayable) ?? PROOF_FALLBACK.system,
    repository: names.repositories.map((each) => each.trim()).find(sayable) ?? PROOF_FALLBACK.repository,
    card: names.cards.find((each) => Number.isInteger(each) && each > 0 && each < 1_000_000) ?? PROOF_FALLBACK.card,
  };
  return PROOF.map((sentence) => (typeof sentence === 'string' ? sentence : sentence(name)));
}

/** One sentence of the test: what was on the screen, what the voice heard, and how long it took. */
export interface ProofAnswer {
  said: string;
  heard: string;
  seconds: number;
}

export interface ProofScore {
  /** Words heard wrong, as a share of all the words said. */
  wer: number;
  errors: number;
  words: number;
  /** How long an answer took to become text: the middle one, and the slowest. */
  middleSeconds: number;
  slowestSeconds: number;
}

export function proofScore(answers: readonly ProofAnswer[]): ProofScore {
  let errors = 0;
  let words = 0;
  for (const answer of answers) {
    const counted = wordErrors(answer.said, answer.heard);
    errors += counted.errors;
    words += counted.words;
  }
  const times = answers.map((answer) => answer.seconds).sort((a, b) => a - b);
  const middle = times.length === 0 ? 0 : times.length % 2 === 1 ? times[(times.length - 1) / 2]! : (times[times.length / 2 - 1]! + times[times.length / 2]!) / 2;
  return { wer: words === 0 ? 0 : errors / words, errors, words, middleSeconds: middle, slowestSeconds: times.at(-1) ?? 0 };
}
