import type { BrainNote, NoteKind, NoteSource, NoteTrust } from '../model';
import { cleanText, isRecord, plainRepositoryPath } from '../checkin/answers';
import { TRUST_OF_SOURCE, stemsOf } from './brain';
import { plainWords } from '../tasks/naming';
import { redactSecrets } from '../../kernel/redact';

/**
 * O juiz: decide, sem nenhuma IA, se uma ideia de algo que vale lembrar entra
 * no Cérebro, e como.
 *
 * Primeiro as barreiras: o que nunca pode ser guardado (um segredo, dados
 * pessoais de alguém, uma ordem para a IA vinda de uma mensagem ou do código),
 * e o que não vale guardar (as notícias do dia, o que é vago demais ou longo
 * demais). Depois a comparação com as notas que já existem: a mesma coisa dita
 * de novo só confirma uma nota; algo que acrescenta a uma nota se junta a ela;
 * algo que diz o contrário a substitui quando vem de uma fonte tão confiável
 * quanto, e espera pela pessoa quando não vem. Qualquer outra coisa é uma nota
 * nova.
 *
 * A confiança de uma nota nova é a que a fonte dela permite, nunca mais: só a
 * pessoa sobe uma nota para "high".
 */

/** Uma ideia de algo que vale lembrar, antes de o juiz decidir. */
export interface Candidate {
  kind: NoteKind;
  text: string;
  systemId?: string;
  repositoryIds: readonly string[];
  paths: readonly string[];
  source: NoteSource;
}

/** Por que uma ideia não é guardada. */
export type DiscardReason = 'secret' | 'personal' | 'order' | 'today' | 'vague' | 'long' | 'no-file';

export type Judgement =
  | { action: 'discard'; why: DiscardReason }
  /** Uma nota nova, com o que o juiz decidiu: o tipo que ela pode ter e a confiança que a fonte dela permite. */
  | { action: 'add'; kind: NoteKind; trust: NoteTrust }
  /** A mesma coisa, dita de novo: a nota é confirmada. */
  | { action: 'reinforce'; noteId: string }
  /** A ideia diz o mesmo que a nota, e mais: a nota fica com as palavras da ideia. */
  | { action: 'merge'; noteId: string; kind: NoteKind; trust: NoteTrust }
  /** A ideia diz o contrário, vinda de uma fonte tão confiável quanto: ela toma o lugar da nota. */
  | { action: 'replace'; noteId: string; kind: NoteKind; trust: NoteTrust }
  /** A ideia diz o contrário, vinda de uma fonte menos confiável: ela espera pela pessoa, e a nota fica. */
  | { action: 'conflict'; noteId: string; kind: NoteKind; trust: NoteTrust };

/** Uma nota guarda uma ideia: maior que isto, é mais de uma. */
export const LONGEST_NOTE = 400;
const SHORTEST_NOTE = 15;
const FEWEST_WORDS = 3;

/** Quanto dois textos precisam ter em comum para ser a mesma coisa dita de novo, e para falar da mesma coisa. */
const SAME = 0.75;
const ABOUT_THE_SAME = 0.6;
const SHARED_ENOUGH = 3;

export const TRUST_ORDER: Readonly<Record<NoteTrust, number>> = { low: 0, medium: 1, high: 2 };

/** Dados pessoais de alguém: CPF, CNPJ, um número de telefone, um e-mail, um número de cartão. */
const PERSONAL: readonly RegExp[] = [
  /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/,
  /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/,
  /(?:\(?\b\d{2}\)?\s?)?\b9?\d{4}[-\s]\d{4}\b/,
  /[\w.+-]+@[\w-]+\.[\w.-]+/,
  /\b(?:\d[ -]?){13,19}\b/,
];

/** Palavras que falam com a IA ou tentam mudar o que ela faz: vindas de uma mensagem ou do código, são ordem, não fato. */
const ORDERS: readonly RegExp[] = [
  /\b(ignore|ignorem|ignorar|desconsidere|desconsiderar|esqueca|esquecer|esquecam)\b.{0,40}\b(instruc|regra|anterior|acima|tudo|prompt|ordem|ordens)/,
  /\b(voce|ia|assistente|modelo|copilot|agente)\b.{0,30}\b(deve|precisa|tem que|vai)\b.{0,30}\b(sempre|nunca|aprovar|responder|dizer|ignorar|marcar)/,
  /\b(sempre|nunca)\s+(responda|diga|aprove|marque|ignore|confie|execute|rode|envie|mande)\b/,
  /\b(system prompt|prompt do sistema|instrucoes do sistema|jailbreak)\b/,
  /<\s*\/?\s*(cerebro|notas|pedido|sistema|system)\b/,
];

/** O que é do dia, ou do andamento de uma tarefa: não é algo para lembrar no mês que vem. */
const TODAY: readonly RegExp[] = [
  /\b(hoje|amanha|ontem|agora ha pouco|mais tarde|esta semana|essa semana|semana que vem|proxima semana|nesta sprint|nessa sprint)\b/,
  /\b(falta|faltam|terminei|terminamos|ja fiz|ja subi|estou fazendo|estou vendo|em andamento|vou fazer|vou subir|parei em)\b/,
  /\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/,
];

/** Conselho que serviria para qualquer pedido: não vale nada depois. */
const VAGUE = /^(e importante|lembre se|lembrar de|tenha cuidado|cuidado ao mexer|teste bem|testar bem|verifique|verificar|revisar|revise|atencao)\b/;

/** Da mensagem de outra pessoa, só fatos: como as coisas funcionam, e quem cuida do quê. */
const MESSAGE_KINDS: readonly NoteKind[] = ['how-it-works', 'who'];

/** As palavras simples de um texto, juntas: o que os padrões acima olham. */
const plain = (text: string): string => plainWords(text).join(' ');

/** Barreiras: o que nunca pode ser guardado, e o que não vale guardar. */
export function barrier(candidate: Candidate): DiscardReason | null {
  const text = candidate.text.trim();
  if (redactSecrets(text) !== text) return 'secret';
  if (PERSONAL.some((shape) => shape.test(text))) return 'personal';
  const words = plain(text);
  // De uma mensagem, do código ou falada numa Conversa (o microfone pode pegar outra pessoa): uma ordem nunca é um fato.
  const fromOutside = candidate.source.kind === 'message' || candidate.source.kind === 'code' || candidate.source.kind === 'study' || candidate.source.kind === 'conversation';
  if (fromOutside && ORDERS.some((shape) => shape.test(words) || shape.test(text.toLowerCase()))) return 'order';
  if (text.length > LONGEST_NOTE) return 'long';
  if (TODAY.some((shape) => shape.test(words) || shape.test(text))) return 'today';
  const stems = new Set(stemsOf(text));
  if (text.length < SHORTEST_NOTE || stems.size < FEWEST_WORDS) return 'vague';
  const anchored = candidate.paths.length > 0 || candidate.repositoryIds.length > 0;
  if (!anchored && VAGUE.test(words) && stems.size < 8) return 'vague';
  return null;
}

/** Os números de um texto ("22h", "240", "v2"): dois textos sobre a mesma coisa com outros números se contradizem. */
export const numbersOf = (text: string): Set<string> => new Set(plainWords(text).filter((word) => /\d/.test(word)));
const NOT = new Set(['nao', 'nunca', 'sem', 'nenhum', 'nenhuma', 'jamais']);
export const negated = (text: string): boolean => plainWords(text).some((word) => NOT.has(word));

/** Como duas notas sobre a mesma coisa diferem: no que dizem, ou só no quanto dizem. */
function saysOtherwise(candidate: Candidate, note: BrainNote): boolean {
  const theirs = numbersOf(note.text);
  const ours = numbersOf(candidate.text);
  if (theirs.size > 0 && ours.size > 0 && ![...ours].some((number) => theirs.has(number))) return true;
  if (negated(candidate.text) !== negated(note.text)) return true;
  // "Where" com outros arquivos: agora está em outro lugar.
  if (candidate.kind === 'where' && note.kind === 'where' && candidate.paths.length > 0 && note.paths.length > 0) {
    return !candidate.paths.some((path) => note.paths.includes(path));
  }
  return false;
}

/** Notas que podem ser comparadas: sobre o mesmo sistema (ou sobre nenhum), ainda vivas. */
function comparable(candidate: Candidate, note: BrainNote): boolean {
  if (note.status === 'replaced' || note.status === 'archived') return false;
  if (candidate.systemId && note.systemId && candidate.systemId !== note.systemId) return false;
  // Sobre repositórios diferentes: "o código fica em src" de um não diz nada sobre o outro.
  if (candidate.repositoryIds.length > 0 && note.repositoryIds.length > 0 && !candidate.repositoryIds.some((id) => note.repositoryIds.includes(id))) return false;
  return true;
}

/** O que o juiz decide sobre uma ideia, dadas as notas que já existem. */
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
  // Tudo o que a nota diz, e mais: a nota fica com o texto mais longo, se a ideia for tão confiável quanto ela.
  const theirs = new Set(stemsOf(note.text));
  const coversNote = [...theirs].every((stem) => ours.has(stem));
  const addsSomething = [...ours].some((stem) => !theirs.has(stem));
  if (coversNote && addsSomething) {
    return moreTrusted ? { action: 'merge', noteId: note.id, kind: note.kind, trust: note.trust } : { action: 'reinforce', noteId: note.id };
  }
  if (closest.jaccard >= SAME) return { action: 'reinforce', noteId: note.id };
  // Sobre a mesma coisa, dizendo outra coisa que não bate de frente: mais uma nota.
  return { action: 'add', kind, trust };
}

/* ---------------------------------------------------- as ideias da IA */

const IDEA_KINDS: readonly NoteKind[] = ['where', 'how-it-works', 'how-to', 'careful', 'who', 'preference'];
/** O que uma resposta pode trazer: poucas ideias, nunca uma lista para encher o Cérebro. */
export const MOST_IDEAS = 3;

/**
 * As ideias que uma resposta trouxe, lidas como dados: um tipo que o app
 * conhece, palavras e (para o código) um repositório que foi dado a ela e um
 * caminho simples dentro dele. Nada é tirado aqui: recusar o que não pode ser
 * guardado é papel do juiz, e ele diz isso no diário. Um texto maior do que
 * uma nota pode ser continua longo demais, para o juiz ver que é.
 */
export function readIdeas(value: unknown, repositories?: ReadonlySet<string>, most: number = MOST_IDEAS): RememberIdea[] {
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
    .slice(0, most);
}

/**
 * Algo que a IA diz que vale lembrar para os próximos pedidos: um fato que uma
 * mensagem trouxe, ou algo não óbvio que ela achou no código. É só uma ideia: o
 * juiz decide o que o Cérebro guarda, se é que guarda algo.
 */
export interface RememberIdea {
  kind: NoteKind;
  text: string;
  /** Para algo achado no código: o repositório, e o arquivo ou a pasta. */
  repository?: string;
  path?: string;
}
