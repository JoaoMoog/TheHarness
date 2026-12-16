import type { CardAncestor, CardCategory, Task } from './model';
import type { CardState } from './cards';
import { endsWork } from './cards';
import { levelOf } from './card-tree';
import { calendarDaysBetween } from '../../kernel/time';
import { plain } from '../chat/intent';

/**
 * "Reorganizar o board" (0.71.0): o Maestro conversa com a pessoa como um PO.
 * Lê os cards em que ela atua no Azure (as tarefas que seguem um card), faz um
 * panorama e pergunta, card a card, o que está desatualizado: o que já está em
 * produção e segue aberto, o que está parado, o que começou e o card não andou,
 * o que está solto na árvore, o que tem pouca descrição. Cada resposta vira uma
 * mudança proposta; no fim a pessoa escolhe quais aprova. Nada vai para o Azure
 * sem esse ok, e só os cards da própria pessoa mudam: os de cima (a Iniciativa
 * de outra pessoa) servem só de contexto.
 */

/** Um card da pessoa, como o PO o vê. */
export interface ReorgCard {
  taskId: string;
  cardId: number;
  title: string;
  type: string;
  state: string;
  category: CardCategory;
  systemId?: string;
  summary: string;
  acceptance: string[];
  /** A trilha acima dele (da raiz ao pai), de quem quer que seja: só contexto. */
  path: CardAncestor[];
  /** Quantos filhos ainda abertos, quando foi lido. */
  openChildren?: number;
  /** Dias sem nada acontecer na tarefa. */
  idleDays: number;
  /** Já está em produção. */
  live: boolean;
  /** A pessoa já começou (tem branch, PR, subida). */
  started: boolean;
  /** Passou do prazo. */
  overdue: boolean;
}

/** O que está desatualizado num card: um motivo para perguntar. A ordem é a da importância. */
export type ReorgSignal = 'live-open' | 'children-done' | 'started-not-moved' | 'idle' | 'loose' | 'thin';
export const SIGNAL_ORDER: readonly ReorgSignal[] = ['live-open', 'children-done', 'started-not-moved', 'idle', 'loose', 'thin'];

/** Uma mudança sem o id (que sai dela). */
export type ReorgChangeDraft = ReorgChange extends infer C ? (C extends ReorgChange ? Omit<C, 'id'> : never) : never;

/** Uma mudança proposta, que só acontece com o ok da pessoa. */
export type ReorgChange =
  /** Mudar o estado (concluir, voltar, começar), para um dos que o processo do card deixa ir. */
  | { id: string; kind: 'state'; cardId: number; title: string; from: string; to: string; why: string }
  /** Pôr o card debaixo de outro na árvore. */
  | { id: string; kind: 'parent'; cardId: number; title: string; parentId: number; parentTitle: string; why: string }
  /** Escrever a descrição e os critérios do card (o que ele já dizia continua, melhor escrito). */
  | { id: string; kind: 'detail'; cardId: number; title: string; summary: string; acceptance: string[]; why: string }
  /** Um card que falta. */
  | { id: string; kind: 'new'; title: string; type: string; summary: string; acceptance: string[]; parentId?: number; parentTitle?: string; systemId?: string; why: string }
  /** Um comentário no card (o que a pessoa contou que não é mudança de estado). */
  | { id: string; kind: 'comment'; taskId: string; cardId: number; title: string; text: string; why: string };

/** Um botão de resposta: o que ele diz e o que ele propõe (nada, para "Deixar como está"). */
export interface ReorgOption {
  id: string;
  label: string;
  changes: ReorgChange[];
}

/** Uma pergunta do PO sobre um card. */
export interface ReorgQuestion {
  id: string;
  signal: ReorgSignal;
  cardId: number;
  taskId: string;
  title: string;
  type: string;
  state: string;
  /** A pergunta, como o PO falaria. */
  ask: string;
  /** O motivo em poucas palavras, que acompanha cada mudança dela. */
  why: string;
  options: ReorgOption[];
}

/** O panorama, as perguntas e o que a IA já deixou escrito. */
export interface ReorgSession {
  /** O panorama em poucas frases. */
  summary: string;
  counts: { cards: number; doing: number; todo: number; idle: number; live: number; loose: number; thin: number };
  questions: ReorgQuestion[];
  /** Quando foi lido do Azure, para o "agora há pouco". */
  at: string;
  by: 'ai' | 'rules';
  noAi?: 'no-ai' | 'budget' | 'failed';
  /** O Azure não está ligado: sem cards para reorganizar. */
  offline?: boolean;
  credits?: number;
  model?: string;
}

/** O que a resposta escrita (ou falada) a uma pergunta quer dizer. */
export interface ReorgAnswer {
  reply: string;
  changes: ReorgChange[];
  by: 'ai' | 'rules';
}

/** Quantos dias sem nada para um card em andamento ser "parado". */
export const IDLE_DAYS = 14;
/** Uma descrição com menos que isso (ou sem critérios num card de entrega) é "pouca descrição". */
export const THIN_SUMMARY = 60;
/** Quantas perguntas, no máximo: mais que isso cansa. As mais importantes primeiro. */
export const MAX_QUESTIONS = 12;
/** Quantos cards a IA detalha de uma vez. */
export const MAX_DETAILS = 6;

const open = (task: Task): boolean => task.stage !== 'done' && !task.archivedAt;

/** Os cards da pessoa: as tarefas abertas que seguem um card. Os de cima delas são de quem forem, e só contexto. */
export function reorgCards(tasks: readonly Task[], now: Date, systemId?: string | null): ReorgCard[] {
  const today = now.toISOString().slice(0, 10);
  return tasks
    .filter((task) => open(task) && task.cardId !== undefined && task.card && !endsWork(task.card.category))
    .filter((task) => !systemId || !task.systemId || task.systemId === systemId)
    .map((task) => {
      const card = task.card!;
      const started = task.stage !== 'todo' || task.repositories.length > 0 || Boolean(task.fix);
      return {
        taskId: task.id,
        cardId: task.cardId!,
        title: task.title,
        type: card.type,
        state: card.state,
        category: card.category,
        ...(task.systemId ? { systemId: task.systemId } : {}),
        summary: task.summary,
        acceptance: task.acceptance,
        path: card.path ?? [],
        ...(card.openChildren !== undefined ? { openChildren: card.openChildren } : {}),
        idleDays: Math.max(0, calendarDaysBetween(new Date(task.lastActivityAt), now)),
        live: task.promotions.prod.status === 'live',
        started,
        overdue: Boolean(task.dueOn && task.dueOn < today),
      };
    });
}

/** Um card que agrupa outros (Iniciativa, Épico, Feature): não precisa de pai, e a descrição dele é a de um tema. */
const grouping = (type: string): boolean => ['initiative', 'epic', 'feature'].includes(levelOf(type));
/** Um card que fica no alto da árvore: sem pai é normal. */
const top = (type: string): boolean => ['initiative', 'epic'].includes(levelOf(type));

/** O que está desatualizado em cada card, na ordem da importância. */
export function signalsOf(card: ReorgCard, hasChildren: boolean): ReorgSignal[] {
  const out: ReorgSignal[] = [];
  if (card.live) out.push('live-open');
  if (!card.live && hasChildren && card.openChildren === 0) out.push('children-done');
  if (card.started && card.category === 'proposed' && !card.live) out.push('started-not-moved');
  if (card.category === 'in-progress' && !card.live && card.idleDays >= IDLE_DAYS) out.push('idle');
  if (card.path.length === 0 && !top(card.type)) out.push('loose');
  if (thin(card)) out.push('thin');
  return out;
}

/** Pouca descrição: quase nada escrito, ou um card de entrega sem critério de aceite. */
export function thin(card: Pick<ReorgCard, 'summary' | 'acceptance' | 'type'>): boolean {
  const words = card.summary.replace(/\s+/g, ' ').trim();
  return words.length < THIN_SUMMARY || (!grouping(card.type) && levelOf(card.type) !== 'task' && card.acceptance.length === 0);
}

/** Para onde um card pode ir, por categoria: o primeiro estado de cada uma, entre os que o processo deixa. */
export function stateTo(moves: readonly CardState[], goal: 'done' | 'start' | 'back' | 'removed'): string | undefined {
  const first = (category: CardCategory): string | undefined => moves.find((state) => state.category === category)?.name;
  if (goal === 'done') return first('resolved') ?? first('completed');
  if (goal === 'start') return first('in-progress');
  if (goal === 'back') return first('proposed');
  return first('removed');
}

/** Os pais possíveis para um card solto: as Features e Épicos que a pessoa já tem por perto, do mesmo sistema. */
export function parentChoices(card: ReorgCard, all: readonly ReorgCard[]): Array<{ id: number; title: string; type: string }> {
  const found = new Map<number, { id: number; title: string; type: string }>();
  const fits = (type: string): boolean => (levelOf(card.type) === 'feature' ? levelOf(type) === 'epic' : ['feature', 'epic'].includes(levelOf(type)));
  for (const other of all) {
    if (other.cardId === card.cardId || (card.systemId && other.systemId && other.systemId !== card.systemId)) continue;
    for (const ancestor of other.path) if (fits(ancestor.type) && !found.has(ancestor.id)) found.set(ancestor.id, { id: ancestor.id, title: ancestor.title, type: ancestor.type });
    if (fits(other.type) && !found.has(other.cardId)) found.set(other.cardId, { id: other.cardId, title: other.title, type: other.type });
  }
  // As Features antes dos Épicos: quanto mais perto do trabalho, melhor.
  return [...found.values()].sort((a, b) => Number(levelOf(a.type) === 'epic') - Number(levelOf(b.type) === 'epic'));
}

/** Um id estável para uma mudança: o mesmo para a mesma coisa. */
export function changeId(change: ReorgChangeDraft): string {
  switch (change.kind) {
    case 'state':
      return `state:${change.cardId}:${change.to}`;
    case 'parent':
      return `parent:${change.cardId}:${change.parentId}`;
    case 'detail':
      return `detail:${change.cardId}`;
    case 'comment':
      return `comment:${change.cardId}:${plain(change.text).slice(0, 40)}`;
    case 'new':
      return `new:${plain(change.title).slice(0, 60)}`;
  }
}

const withId = (change: ReorgChangeDraft): ReorgChange => ({ ...change, id: changeId(change) }) as ReorgChange;

/** O que a IA (ou ninguém) já escreveu: a descrição melhor de cada card e um pai sugerido para os soltos. */
export interface ReorgHints {
  details?: ReadonlyMap<number, { summary: string; acceptance: string[] }>;
  parents?: ReadonlyMap<number, number>;
}

/** Os textos das perguntas: ficam na apresentação, para o domínio não ter frase solta. */
export interface ReorgWords {
  ask(signal: ReorgSignal, card: ReorgCard): string;
  option: {
    done(to: string): string;
    start(to: string): string;
    back(to: string): string;
    under(title: string): string;
    detail: string;
    keep: string;
    stillDoing: string;
  };
  why(signal: ReorgSignal, card: ReorgCard): string;
}

/**
 * As perguntas do PO, uma por card e motivo, as mais importantes primeiro.
 * `moves` traz, para cada card, os estados para onde ele pode ir agora: sem
 * eles, uma pergunta que muda o estado fica de fora (não se inventa estado).
 */
export function reorgQuestions(
  cards: readonly ReorgCard[],
  moves: ReadonlyMap<number, readonly CardState[]>,
  words: ReorgWords,
  hints: ReorgHints = {},
  hasChildren: (card: ReorgCard) => boolean = (card) => card.openChildren !== undefined && grouping(card.type),
): ReorgQuestion[] {
  const out: ReorgQuestion[] = [];
  const o = words.option;
  for (const card of cards) {
    const can = moves.get(card.cardId) ?? [];
    const state = (goal: 'done' | 'start' | 'back', label: (to: string) => string, signal: ReorgSignal): ReorgOption | null => {
      const to = stateTo(can, goal);
      return to && to !== card.state
        ? { id: `${goal}`, label: label(to), changes: [withId({ kind: 'state', cardId: card.cardId, title: card.title, from: card.state, to, why: words.why(signal, card) })] }
        : null;
    };
    const keep: ReorgOption = { id: 'keep', label: o.keep, changes: [] };
    const base = { cardId: card.cardId, taskId: card.taskId, title: card.title, type: card.type, state: card.state };
    for (const signal of signalsOf(card, hasChildren(card))) {
      let options: Array<ReorgOption | null> = [];
      if (signal === 'live-open' || signal === 'children-done') options = [state('done', o.done, signal), keep];
      else if (signal === 'started-not-moved') options = [state('start', o.start, signal), keep];
      else if (signal === 'idle') options = [state('done', o.done, signal), state('back', o.back, signal), { id: 'keep', label: o.stillDoing, changes: [] }];
      else if (signal === 'loose') {
        const choices = parentChoices(card, cards);
        const hinted = hints.parents?.get(card.cardId);
        const ordered = hinted !== undefined ? [...choices.filter((each) => each.id === hinted), ...choices.filter((each) => each.id !== hinted)] : choices;
        options = [
          ...ordered.slice(0, 3).map((parent) => ({
            id: `under:${parent.id}`,
            label: o.under(`#${parent.id} ${parent.title}`),
            changes: [withId({ kind: 'parent', cardId: card.cardId, title: card.title, parentId: parent.id, parentTitle: parent.title, why: words.why(signal, card) })],
          })),
          keep,
        ];
      } else {
        const detail = hints.details?.get(card.cardId);
        options = detail ? [{ id: 'detail', label: o.detail, changes: [withId({ kind: 'detail', cardId: card.cardId, title: card.title, summary: detail.summary, acceptance: detail.acceptance, why: words.why(signal, card) })] }, keep] : [];
      }
      const real = options.filter((each): each is ReorgOption => each !== null);
      // Só pergunta o que tem o que propor além de "deixar".
      if (!real.some((each) => each.changes.length > 0)) continue;
      out.push({ id: `${signal}:${card.cardId}`, signal, ...base, ask: words.ask(signal, card), why: words.why(signal, card), options: real });
    }
  }
  return out.sort((a, b) => SIGNAL_ORDER.indexOf(a.signal) - SIGNAL_ORDER.indexOf(b.signal)).slice(0, MAX_QUESTIONS);
}

/** Os números do panorama. */
export function reorgCounts(cards: readonly ReorgCard[]): ReorgSession['counts'] {
  return {
    cards: cards.length,
    doing: cards.filter((card) => card.category === 'in-progress').length,
    todo: cards.filter((card) => card.category === 'proposed').length,
    idle: cards.filter((card) => card.category === 'in-progress' && !card.live && card.idleDays >= IDLE_DAYS).length,
    live: cards.filter((card) => card.live).length,
    loose: cards.filter((card) => card.path.length === 0 && !top(card.type)).length,
    thin: cards.filter((card) => thin(card)).length,
  };
}

/* ------------------------------------------------------------ a resposta da IA */

const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const lines = (value: unknown): string[] =>
  Array.isArray(value)
    ? value
        .map((line) => text(line, 300))
        .filter(Boolean)
        .slice(0, 10)
    : [];

/**
 * O panorama da IA, conferido: só cards da própria pessoa ganham descrição, e
 * só pais que estão entre os possíveis. `null` quando não dá para aproveitar.
 */
export function readReorgOverview(
  value: unknown,
  cards: readonly ReorgCard[],
): { summary: string; details: Map<number, { summary: string; acceptance: string[] }>; parents: Map<number, number> } | null {
  if (!value || typeof value !== 'object') return null;
  const entry = value as Record<string, unknown>;
  const summary = typeof entry['summary'] === 'string' ? entry['summary'].trim().slice(0, 1200) : '';
  const mine = new Map(cards.map((card) => [card.cardId, card]));
  const details = new Map<number, { summary: string; acceptance: string[] }>();
  for (const raw of Array.isArray(entry['details']) ? entry['details'] : []) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const id = item['cardId'];
    const description = typeof item['summary'] === 'string' ? item['summary'].trim().slice(0, 4000) : '';
    if (typeof id !== 'number' || !mine.has(id) || !description) continue;
    details.set(id, { summary: description, acceptance: lines(item['acceptance']) });
  }
  const parents = new Map<number, number>();
  for (const raw of Array.isArray(entry['parents']) ? entry['parents'] : []) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const id = item['cardId'];
    const parent = item['parentId'];
    const card = typeof id === 'number' ? mine.get(id) : undefined;
    if (!card || typeof parent !== 'number' || !parentChoices(card, cards).some((each) => each.id === parent)) continue;
    parents.set(card.cardId, parent);
  }
  if (!summary && details.size === 0 && parents.size === 0) return null;
  return { summary, details, parents };
}

/** O que a pessoa quer para o card, pelo que disse. */
export type AnswerGoal = 'done' | 'start' | 'back' | 'removed' | 'keep' | null;

/** Pelas regras: o que a resposta escrita diz sobre o card. */
export function goalSaid(said: string): AnswerGoal {
  const words = plain(said);
  if (/\b(cancel|nao vai (ser feit|mais)|desist|remov|descart|nao precisa mais)/.test(words)) return 'removed';
  if (/\b(ainda nao comec|nem comec|nao comec|volta|voltar|devolv|parei|pausad)/.test(words)) return 'back';
  if (/\b(conclu|termin|finaliz|fechad|fecha|entreg|pronto|pronta|feito|feita|ja subiu|em producao)/.test(words) && !/\bnao (esta|ta) (pronto|feito|terminad)/.test(words)) return 'done';
  if (/\b(comecei|comecando|to fazendo|estou fazendo|em andamento|fazendo)/.test(words)) return 'start';
  if (/\b(deixa|deixar|assim mesmo|pode deixar|segue|continua)/.test(words)) return 'keep';
  return null;
}

/**
 * A resposta escrita a uma pergunta, pelas regras: o estado que ela pede
 * (entre os que o card pode ir), ou o que ela conta vira um comentário no card.
 */
export function plainAnswer(question: ReorgQuestion, said: string, moves: readonly CardState[], why: string): ReorgChange[] {
  const goal = goalSaid(said);
  const base = { cardId: question.cardId, title: question.title };
  if (goal === 'keep') return [];
  const to = goal ? stateTo(moves, goal) : undefined;
  const changes: ReorgChange[] = [];
  if (to && to !== question.state) changes.push(withId({ kind: 'state', ...base, from: question.state, to, why }));
  const told = said.replace(/\s+/g, ' ').trim();
  // O que ela contou além do "terminei" fica registrado no card.
  if (told.split(' ').length >= 4) changes.push(withId({ kind: 'comment', ...base, taskId: question.taskId, text: told.slice(0, 1000), why }));
  return changes;
}

/** A resposta da IA a uma pergunta, conferida: só o card da pergunta e só estados que ele pode ir. */
export function readReorgAnswer(value: unknown, question: ReorgQuestion, moves: readonly CardState[], why: string): ReorgAnswer | null {
  if (!value || typeof value !== 'object') return null;
  const entry = value as Record<string, unknown>;
  const reply = text(entry['reply'], 600);
  const goal = ['done', 'start', 'back', 'removed'].find((each) => each === entry['state']) as Exclude<AnswerGoal, 'keep' | null> | undefined;
  const base = { cardId: question.cardId, title: question.title };
  const changes: ReorgChange[] = [];
  const to = goal ? stateTo(moves, goal) : undefined;
  if (to && to !== question.state) changes.push(withId({ kind: 'state', ...base, from: question.state, to, why }));
  const comment = typeof entry['comment'] === 'string' ? entry['comment'].trim().slice(0, 1000) : '';
  if (comment) changes.push(withId({ kind: 'comment', ...base, taskId: question.taskId, text: comment, why }));
  const summary = typeof entry['summary'] === 'string' ? entry['summary'].trim().slice(0, 4000) : '';
  if (summary) changes.push(withId({ kind: 'detail', ...base, summary, acceptance: lines(entry['acceptance']), why }));
  if (!reply && changes.length === 0) return null;
  return { reply, changes, by: 'ai' };
}

/**
 * As mudanças escolhidas, sem repetição e sem brigar entre si: para o mesmo
 * card fica uma mudança de estado só (a última dita) e um pai só.
 */
export function mergeChanges(changes: readonly ReorgChange[]): ReorgChange[] {
  const out = new Map<string, ReorgChange>();
  for (const change of changes) {
    const key = change.kind === 'state' ? `state:${change.cardId}` : change.kind === 'parent' ? `parent:${change.cardId}` : change.kind === 'detail' ? `detail:${change.cardId}` : change.id;
    out.delete(key);
    out.set(key, change);
  }
  return [...out.values()];
}
