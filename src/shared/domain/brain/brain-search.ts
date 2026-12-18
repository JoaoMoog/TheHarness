import type { BrainNote, NoteTrust, Task } from '../model';
import { t } from '../../presentation/textos';
import { stemsOf } from './brain';

/**
 * O bibliotecário: escolhe, do Cérebro, o que vai junto com um pedido para a
 * IA. Sempre um pequeno resumo do sistema (as notas dele mais confiáveis e mais
 * usadas), depois as notas de que o pedido trata, achadas pelas palavras delas
 * (BM25, a mesma medida que o SQLite e o Lucene usam, sobre os radicais das
 * palavras), pelos repositórios que elas citam e pelo quanto se pode confiar
 * nelas. E até duas tarefas terminadas parecidas com esta, com onde a pessoa
 * trabalhou e onde ela parou.
 *
 * Só vão notas em uso: uma que espera pela pessoa, arquivada ou substituída
 * nunca vai. Uma nota dita por outra pessoa precisa tratar claramente do pedido.
 */

const K1 = 1.2;
const B = 0.75;

export interface Ranked<T> {
  item: T;
  score: number;
}

/** BM25: quanto cada documento tem a ver com a consulta, pelos radicais em comum (quanto mais raro, mais conta). */
export function bm25<T>(documents: readonly T[], stemsOfDocument: (document: T) => readonly string[], query: readonly string[]): Ranked<T>[] {
  const prepared = documents.map((document) => {
    const counts = new Map<string, number>();
    const stems = stemsOfDocument(document);
    for (const stem of stems) counts.set(stem, (counts.get(stem) ?? 0) + 1);
    return { document, counts, length: stems.length };
  });
  const total = prepared.length;
  if (total === 0) return [];
  const average = prepared.reduce((sum, each) => sum + each.length, 0) / total || 1;
  const terms = [...new Set(query)];
  const holding = new Map(terms.map((term) => [term, prepared.filter((each) => each.counts.has(term)).length]));
  return prepared.map(({ document, counts, length }) => {
    let score = 0;
    for (const term of terms) {
      const found = counts.get(term);
      if (!found) continue;
      const rarity = Math.log(1 + (total - holding.get(term)! + 0.5) / (holding.get(term)! + 0.5));
      score += (rarity * found * (K1 + 1)) / (found + K1 * (1 - B + (B * length) / average));
    }
    return { item: document, score };
  });
}

/** Do que um pedido trata, para escolher as notas. */
export interface NoteContext {
  systemId?: string;
  /**
   * O nome do sistema do pedido. Uma nota de outro sistema que fala dele por
   * nome também vale aqui ("o Pagamentos manda as baixas para o SAP" serve a
   * uma tarefa do SAP): o que o Maestro aprendeu num lugar vale onde ele toca.
   */
  systemName?: string;
  repositoryIds: readonly string[];
  /** O que o pedido diz: título, descrição, pendências, quem pediu. */
  text: string;
  /** Notas que já vão junto com ele (o resumo do sistema): não são escolhidas duas vezes. */
  exclude?: ReadonlySet<string>;
  /** O quanto cada nota se parece com o pedido pelo sentido, segundo a IA local, quando ela está ligada. */
  meaning?: ReadonlyMap<string, number>;
}

export interface NoteLimits {
  max: number;
  /** Todas as notas juntas, para uma nota longa não tirar o espaço das outras. */
  chars: number;
}

export const NOTE_LIMITS: NoteLimits = { max: 8, chars: 4000 };

/**
 * Uma nota trata de um pedido quando tem pelo menos dois radicais em comum com
 * ele, ou um raro (uma pontuação BM25 deste tamanho); uma correspondência forte
 * assim conta por inteiro. Ter quatro radicais em comum também conta por
 * inteiro: uma palavra que toda nota tem pesa pouco no BM25, mas uma nota com
 * todas as palavras do pedido ainda trata dele.
 */
const SOME_MATCH = 0.8;
const STRONG_MATCH = 3;
const FEW_SHARED = 2;
const MANY_SHARED = 4;
/** As palavras de outra pessoa só vão quando tratam claramente do pedido. */
const CLEARLY = 0.5;
/**
 * A partir desta semelhança, uma nota trata do pedido só pelo sentido, mesmo
 * sem nenhuma palavra em comum ("estorno" e "devolução"). Medido na "Prova
 * do Cérebro" (tests/eval): 73% das notas certas ficam acima dele, e 1% das
 * outras.
 */
export const ABOUT_BY_MEANING = 0.5;
/** Quanto pesa uma nota achada pelo sentido, como uma fração de palavras: de 0.4 no limite até 1 bem acima dele. */
function wordsByMeaning(likeness: number): number {
  return likeness < ABOUT_BY_MEANING ? 0 : 0.4 + 0.6 * Math.min(1, (likeness - ABOUT_BY_MEANING) / 0.25);
}
const TRUST_POINTS: Readonly<Record<NoteTrust, number>> = { high: 1, medium: 0.5, low: 0 };
/** Duas notas parecidas assim dizem o mesmo: só a primeira vai. */
const ALIKE = 0.8;

const noteStems = (note: BrainNote): string[] => stemsOf(`${note.text} ${note.paths.join(' ')}`);

/** Duas notas que dizem a mesma coisa, com mais ou menos as mesmas palavras. */
export function sayTheSame(a: BrainNote, b: BrainNote): boolean {
  return alike(a, b);
}

function alike(a: BrainNote, b: BrainNote): boolean {
  const left = new Set(noteStems(a));
  const right = new Set(noteStems(b));
  let shared = 0;
  for (const stem of left) if (right.has(stem)) shared++;
  return shared / (left.size + right.size - shared || 1) >= ALIKE;
}

/** Verdadeiro quando a nota fala do sistema pelo nome (todas as palavras do nome aparecem nela). */
export function mentionsSystem(note: Pick<BrainNote, 'text'>, systemName: string | undefined): boolean {
  const name = systemName ? stemsOf(systemName) : [];
  if (name.length === 0) return false;
  const said = new Set(stemsOf(note.text));
  return name.every((stem) => said.has(stem));
}

/** De outro sistema, mas falando do sistema do pedido pelo nome. */
const fromNeighbour = (note: BrainNote, context: NoteContext): boolean =>
  Boolean(note.systemId && context.systemId && note.systemId !== context.systemId && mentionsSystem(note, context.systemName));

/** Notas em uso, sobre o sistema do pedido, sobre nenhum, ou de outro sistema que fala dele. */
const usable = (note: BrainNote, context: NoteContext): boolean =>
  note.status === 'active' && (!(note.systemId && context.systemId && note.systemId !== context.systemId) || fromNeighbour(note, context));

/** Escolhe, em ordem, o que cabe nos limites, deixando de fora o que diz o mesmo que uma nota já escolhida. */
function within(notes: readonly BrainNote[], limits: NoteLimits): BrainNote[] {
  const chosen: BrainNote[] = [];
  let chars = 0;
  for (const note of notes) {
    if (chosen.length >= limits.max) break;
    if (chars + note.text.length > limits.chars) continue;
    if (chosen.some((other) => alike(other, note))) continue;
    chosen.push(note);
    chars += note.text.length;
  }
  return chosen;
}

/** As notas que vão junto com um pedido: as que tratam dele, as mais úteis primeiro, dentro dos limites. */
export function pickNotes(notes: readonly BrainNote[], context: NoteContext, limits: NoteLimits = NOTE_LIMITS): BrainNote[] {
  const candidates = notes.filter((note) => usable(note, context) && !context.exclude?.has(note.id));
  const query = stemsOf(context.text);
  const asked = new Set(query);
  const ranked = bm25(candidates, noteStems, query);
  const best = Math.max(STRONG_MATCH, ...ranked.map((each) => each.score));
  const scored = ranked.flatMap(({ item: note, score }) => {
    const shared = new Set(noteStems(note).filter((stem) => asked.has(stem))).size;
    const about = score >= SOME_MATCH || shared >= FEW_SHARED;
    const byWords = about ? 0.5 * Math.min(1, score / best) + 0.5 * Math.min(1, shared / Math.min(asked.size, MANY_SHARED)) : 0;
    // O sentido só acha mais: uma nota que trata do pedido pelas palavras fica com o que as palavras dão.
    const words = Math.max(byWords, wordsByMeaning(context.meaning?.get(note.id) ?? 0));
    const repositories = note.repositoryIds.filter((id) => context.repositoryIds.includes(id)).length;
    // Uma nota de outro sistema que fala deste pelo nome já trata do pedido.
    const neighbour = fromNeighbour(note, context);
    if (words === 0 && repositories === 0 && !neighbour) return [];
    if (note.trust === 'low' && words < CLEARLY) return [];
    const total =
      words * 5 +
      (note.systemId && note.systemId === context.systemId ? 1.5 : 0) +
      (neighbour ? 1.5 : 0) +
      Math.min(repositories, 2) * 1.5 +
      TRUST_POINTS[note.trust] +
      Math.min(note.uses, 5) * 0.1;
    return [{ note, total }];
  });
  scored.sort((a, b) => b.total - a.total || b.note.uses - a.note.uses || b.note.updatedAt.localeCompare(a.note.updatedAt));
  return within(
    scored.map((each) => each.note),
    limits,
  );
}

/** O resumo de um sistema: o que vai junto com todo pedido dele. Pequeno, e só com o que é confiável. */
export const SUMMARY_LIMITS: NoteLimits = { max: 5, chars: 800 };

const lastSeen = (note: BrainNote): string => [note.checkedAt, note.lastUsedAt, note.updatedAt].filter(Boolean).sort().at(-1) ?? '';

/** As notas mais confiáveis e mais usadas de um sistema: o resumo dele, que vai com todo pedido desse sistema. */
export function systemSummary(notes: readonly BrainNote[], systemId: string | undefined, limits: NoteLimits = SUMMARY_LIMITS): BrainNote[] {
  if (!systemId) return [];
  const trusted = notes.filter((note) => note.systemId === systemId && note.status === 'active' && note.trust !== 'low');
  trusted.sort(
    (a, b) =>
      TRUST_POINTS[b.trust] - TRUST_POINTS[a.trust] || b.uses - a.uses || lastSeen(b).localeCompare(lastSeen(a)) || a.id.localeCompare(b.id),
  );
  return within(trusted, limits);
}

/** Como uma nota se apresenta para a IA: o que ela é, e de onde veio. */
export function noteLabel(note: BrainNote): string {
  const kind = t.brain.kinds[note.kind].toLowerCase();
  const source = note.source;
  const from =
    source.kind === 'message'
      ? note.trust === 'low'
        ? t.brain.labels.saidUnconfirmed(source.by)
        : t.brain.labels.said(source.by)
      : t.brain.labels[source.kind];
  return `${kind} · ${from}`;
}

/* --------------------------------------------------------- tarefas parecidas */

/** Uma tarefa terminada parecida com a do momento, do jeito que vai para a IA. */
export interface SimilarTask {
  title: string;
  /** Quando foi terminada, como "nov/2026". */
  when: string;
  /** Onde a pessoa trabalhou: repositório e caminho. */
  where: string[];
  /** O último "onde parei". */
  stopped?: string;
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'] as const;
/** Uma tarefa terminada precisa ter pelo menos isto em comum com o pedido para ser parecida com ele. */
const LOOKS_ALIKE = 1.5;
const MOST_SIMILAR = 2;

const taskStems = (task: Task): string[] => stemsOf(`${task.title} ${task.summary} ${task.acceptance.join(' ')}`);

/** O que vai para a IA de uma tarefa terminada: onde se trabalhou (o que a pessoa não disse estar errado) e onde ela parou. */
export function similarOf(task: Task): SimilarTask {
  const where = (task.prevalidation?.findings ?? [])
    .filter((finding) => finding.section === 'where' && finding.repository && finding.verdict?.kind !== 'wrong')
    .map((finding) => (finding.path ? `${finding.repository}/${finding.path}` : finding.repository!))
    .slice(0, 3);
  const date = new Date(task.lastActivityAt);
  const similar: SimilarTask = { title: task.title, when: `${MONTHS[date.getMonth()]}/${date.getFullYear()}`, where };
  if (task.stoppedAt?.note) similar.stopped = task.stoppedAt.note;
  return similar;
}

/** Até duas tarefas terminadas parecidas com o pedido, do mesmo sistema: o que a pessoa aprendeu fazendo. */
export function similarTasks(tasks: readonly Task[], context: { systemId?: string; text: string; exclude?: string }): Task[] {
  const done = tasks.filter(
    (task) => task.stage === 'done' && task.id !== context.exclude && (!context.systemId || !task.systemId || task.systemId === context.systemId),
  );
  return bm25(done, taskStems, stemsOf(context.text))
    .filter((each) => each.score >= LOOKS_ALIKE)
    .sort((a, b) => b.score - a.score)
    .slice(0, MOST_SIMILAR)
    .map((each) => each.item);
}

/** Uma nota do Cérebro, do jeito que vai para a IA: com o que ela é e de onde veio. */
export interface SentNote {
  id: string;
  text: string;
  /** "onde fica · você ensinou", "como funciona · dito por Marina, não confirmado". */
  label?: string;
  /** Parte do resumo do sistema, que vai com todo pedido dele. */
  summary?: boolean;
}
