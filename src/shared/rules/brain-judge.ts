import type { BrainNote, NoteKind, NoteSource, NoteTrust } from '../domain';
import type { RememberIdea } from '../engine/services';
import { cleanText, isRecord, plainRepositoryPath } from './answers';
import { TRUST_OF_SOURCE, stemsOf } from './brain';
import { plainWords } from './naming';
import { redactSecrets } from './redact';

/**
 * The judge: decides, without any AI, whether an idea of something worth
 * remembering goes into the second brain, and how.
 *
 * First the barriers: what must never be kept (a secret, someone's personal
 * data, an order to the AI coming from a message or from code), and what is
 * not worth keeping (the day's news, what is too vague or too long). Then the
 * comparison with the notes already there: the same thing said again only
 * confirms a note; something that adds to a note joins it; something that
 * says otherwise replaces it when it comes from as trusted a source, and
 * waits for the person when it does not. Anything else is a new note.
 *
 * The trust of a new note is the one its source allows, never more: only the
 * person lifts a note to "high".
 */

/** An idea of something worth remembering, before the judge decides. */
export interface Candidate {
  kind: NoteKind;
  text: string;
  systemId?: string;
  repositoryIds: readonly string[];
  paths: readonly string[];
  source: NoteSource;
}

/** Why an idea is not kept. */
export type DiscardReason = 'secret' | 'personal' | 'order' | 'today' | 'vague' | 'long' | 'no-file';

export type Judgement =
  | { action: 'discard'; why: DiscardReason }
  /** A new note, with what the judge settled: the kind it may have, and the trust its source allows. */
  | { action: 'add'; kind: NoteKind; trust: NoteTrust }
  /** The same thing, said again: the note is confirmed. */
  | { action: 'reinforce'; noteId: string }
  /** The idea says the same as the note, and more: the note takes its words. */
  | { action: 'merge'; noteId: string; kind: NoteKind; trust: NoteTrust }
  /** The idea says otherwise, from a source trusted as much: it takes the note's place. */
  | { action: 'replace'; noteId: string; kind: NoteKind; trust: NoteTrust }
  /** The idea says otherwise, from a source trusted less: it waits for the person, and the note stays. */
  | { action: 'conflict'; noteId: string; kind: NoteKind; trust: NoteTrust };

/** A note holds one idea: longer than this, it is more than one. */
export const LONGEST_NOTE = 400;
const SHORTEST_NOTE = 15;
const FEWEST_WORDS = 3;

/** How much two texts share to be the same thing said again, and to be about the same thing. */
const SAME = 0.75;
const ABOUT_THE_SAME = 0.6;
const SHARED_ENOUGH = 3;

export const TRUST_ORDER: Readonly<Record<NoteTrust, number>> = { low: 0, medium: 1, high: 2 };

/** Someone's personal data: CPF, CNPJ, a phone number, an e-mail, a card number. */
const PERSONAL: readonly RegExp[] = [
  /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/,
  /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/,
  /(?:\(?\b\d{2}\)?\s?)?\b9?\d{4}[-\s]\d{4}\b/,
  /[\w.+-]+@[\w-]+\.[\w.-]+/,
  /\b(?:\d[ -]?){13,19}\b/,
];

/** Words that speak to the AI, or try to change what it does: from a message or from code, they are an order, not a fact. */
const ORDERS: readonly RegExp[] = [
  /\b(ignore|ignorem|ignorar|desconsidere|desconsiderar|esqueca|esquecer|esquecam)\b.{0,40}\b(instruc|regra|anterior|acima|tudo|prompt|ordem|ordens)/,
  /\b(voce|ia|assistente|modelo|copilot|agente)\b.{0,30}\b(deve|precisa|tem que|vai)\b.{0,30}\b(sempre|nunca|aprovar|responder|dizer|ignorar|marcar)/,
  /\b(sempre|nunca)\s+(responda|diga|aprove|marque|ignore|confie|execute|rode|envie|mande)\b/,
  /\b(system prompt|prompt do sistema|instrucoes do sistema|jailbreak)\b/,
  /<\s*\/?\s*(cerebro|notas|pedido|sistema|system)\b/,
];

/** What belongs to the day, or to how a task is going: not something to remember next month. */
const TODAY: readonly RegExp[] = [
  /\b(hoje|amanha|ontem|agora ha pouco|mais tarde|esta semana|essa semana|semana que vem|proxima semana|nesta sprint|nessa sprint)\b/,
  /\b(falta|faltam|terminei|terminamos|ja fiz|ja subi|estou fazendo|estou vendo|em andamento|vou fazer|vou subir|parei em)\b/,
  /\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/,
];

/** Advice that would fit any request: worth nothing later. */
const VAGUE = /^(e importante|lembre se|lembrar de|tenha cuidado|cuidado ao mexer|teste bem|testar bem|verifique|verificar|revisar|revise|atencao)\b/;

/** From someone else's message, only facts: how things work, and who takes care of what. */
const MESSAGE_KINDS: readonly NoteKind[] = ['how-it-works', 'who'];

/** The plain words of a text, joined: what the patterns above look at. */
const plain = (text: string): string => plainWords(text).join(' ');

/** Barriers: what must never be kept, and what is not worth keeping. */
export function barrier(candidate: Candidate): DiscardReason | null {
  const text = candidate.text.trim();
  if (redactSecrets(text) !== text) return 'secret';
  if (PERSONAL.some((shape) => shape.test(text))) return 'personal';
  const words = plain(text);
  // From a message, from code, or spoken in a Conversa (the microphone may catch someone else): an order is never a fact.
  const fromOutside = candidate.source.kind === 'message' || candidate.source.kind === 'code' || candidate.source.kind === 'conversation';
  if (fromOutside && ORDERS.some((shape) => shape.test(words) || shape.test(text.toLowerCase()))) return 'order';
  if (text.length > LONGEST_NOTE) return 'long';
  if (TODAY.some((shape) => shape.test(words) || shape.test(text))) return 'today';
  const stems = new Set(stemsOf(text));
  if (text.length < SHORTEST_NOTE || stems.size < FEWEST_WORDS) return 'vague';
  const anchored = candidate.paths.length > 0 || candidate.repositoryIds.length > 0;
  if (!anchored && VAGUE.test(words) && stems.size < 8) return 'vague';
  return null;
}

/** The numbers in a text ("22h", "240", "v2"): two texts about the same thing with other numbers say otherwise. */
export const numbersOf = (text: string): Set<string> => new Set(plainWords(text).filter((word) => /\d/.test(word)));
const NOT = new Set(['nao', 'nunca', 'sem', 'nenhum', 'nenhuma', 'jamais']);
export const negated = (text: string): boolean => plainWords(text).some((word) => NOT.has(word));

/** How two notes on the same thing differ: in what they say, or only in how much. */
function saysOtherwise(candidate: Candidate, note: BrainNote): boolean {
  const theirs = numbersOf(note.text);
  const ours = numbersOf(candidate.text);
  if (theirs.size > 0 && ours.size > 0 && ![...ours].some((number) => theirs.has(number))) return true;
  if (negated(candidate.text) !== negated(note.text)) return true;
  // "Where" with other files: it is somewhere else now.
  if (candidate.kind === 'where' && note.kind === 'where' && candidate.paths.length > 0 && note.paths.length > 0) {
    return !candidate.paths.some((path) => note.paths.includes(path));
  }
  return false;
}

/** Notes that can be compared: about the same system (or about none), still alive. */
function comparable(candidate: Candidate, note: BrainNote): boolean {
  if (note.status === 'replaced' || note.status === 'archived') return false;
  if (candidate.systemId && note.systemId && candidate.systemId !== note.systemId) return false;
  return true;
}

/** What the judge decides about an idea, given the notes already there. */
export function judge(candidate: Candidate, notes: readonly BrainNote[]): Judgement {
  const why = barrier(candidate);
  if (why) return { action: 'discard', why };

  const fromMessage = candidate.source.kind === 'message';
  const kind = fromMessage && !MESSAGE_KINDS.includes(candidate.kind) ? 'how-it-works' : candidate.kind;
  const trust = TRUST_OF_SOURCE[candidate.source.kind];

  const ours = new Set(stemsOf(candidate.text));
  let closest: { note: BrainNote; jaccard: number; overlap: number; shared: number } | null = null;
  for (const note of notes) {
    if (!comparable(candidate, note)) continue;
    const theirs = new Set(stemsOf(note.text));
    let shared = 0;
    for (const stem of ours) if (theirs.has(stem)) shared++;
    if (shared === 0) continue;
    const jaccard = shared / (ours.size + theirs.size - shared);
    const overlap = shared / Math.min(ours.size, theirs.size);
    if (!closest || jaccard > closest.jaccard) closest = { note, jaccard, overlap, shared };
  }
  if (!closest || closest.overlap < ABOUT_THE_SAME || closest.shared < SHARED_ENOUGH) return { action: 'add', kind, trust };

  const { note } = closest;
  const moreTrusted = TRUST_ORDER[trust] >= TRUST_ORDER[note.trust];
  if (saysOtherwise(candidate, note)) {
    return moreTrusted ? { action: 'replace', noteId: note.id, kind, trust } : { action: 'conflict', noteId: note.id, kind, trust };
  }
  // Everything the note says, and more: the note takes the longer words, if the idea is trusted as much.
  const theirs = new Set(stemsOf(note.text));
  const coversNote = [...theirs].every((stem) => ours.has(stem));
  const addsSomething = [...ours].some((stem) => !theirs.has(stem));
  if (coversNote && addsSomething) {
    return moreTrusted ? { action: 'merge', noteId: note.id, kind: note.kind, trust: note.trust } : { action: 'reinforce', noteId: note.id };
  }
  if (closest.jaccard >= SAME) return { action: 'reinforce', noteId: note.id };
  // About the same thing, saying something else that does not clash: one more note.
  return { action: 'add', kind, trust };
}

/* ---------------------------------------------------- the AI's ideas */

const IDEA_KINDS: readonly NoteKind[] = ['where', 'how-it-works', 'how-to', 'careful', 'who', 'preference'];
/** What an answer may bring: a few ideas, never a list to fill the brain with. */
export const MOST_IDEAS = 3;

/**
 * The ideas an answer brought, read as data: a kind the app knows, words,
 * and (for the code) a repository it was given and a plain path inside it.
 * Nothing is taken out here: what must not be kept is the judge's to refuse,
 * and it says so in the journal. A text longer than a note can be stays too
 * long, so the judge sees it is.
 */
export function readIdeas(value: unknown, repositories?: ReadonlySet<string>): RememberIdea[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((entry): RememberIdea[] => {
      if (!isRecord(entry)) return [];
      const kind = IDEA_KINDS.find((each) => each === entry['kind']);
      const text = cleanText(entry['text'], LONGEST_NOTE + 1, { oneLine: true });
      if (!kind || !text) return [];
      const idea: RememberIdea = { kind, text };
      const repository = typeof entry['repository'] === 'string' && repositories?.has(entry['repository']) ? entry['repository'] : undefined;
      const path = repository ? plainRepositoryPath(entry['path']) : undefined;
      if (repository) idea.repository = repository;
      if (path) idea.path = path;
      return [idea];
    })
    .slice(0, MOST_IDEAS);
}
