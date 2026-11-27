import type { Snapshot } from '../api';
import type { ChangeRefusal, ConversationChange, ConversationUpdate, Meeting, NoteKind, Question, Task, Turn } from '../domain';
import type { ConversationInput } from '../engine/services';
import { whyText } from '../format/next';
import { t } from '../textos';
import { jsonIn } from './answers';
import { WEEKDAY_NAMES } from './due';
import { variableValue } from './variables';
import { plainWords } from './naming';
import { suggestNext } from './next';
import { redactSecrets } from './redact';
import { isSameDay, toLocalDateString } from './time';

/**
 * The Conversa's rules, without the AI: which questions to ask at this time
 * of the day, what "sim" and "não" mean, what goes to the AI (never a
 * meeting's name), and what a change the AI proposes may do.
 *
 * The questions carry only task titles and card numbers. A "sim" or a "não"
 * on its own is understood here, without spending credits.
 */

/** At most this many questions in one Conversa, the last one always "Mais alguma coisa?". */
export const MOST_QUESTIONS = 5;
/** At most this many questions back from the AI. */
export const MOST_FOLLOW_UPS = 2;
/** At most this many changes from one answer. */
export const MOST_UPDATES = 6;

type Asked = Pick<Snapshot, 'tasks' | 'pending' | 'settings' | 'focus'>;

/* ------------------------------------------------------------ the agenda */

/** The part of the working day: the first two hours, the last hour and a half, or the rest. */
export type DayPart = 'morning' | 'midday' | 'evening';

const minutesOf = (clock: string): number => {
  const [hour = 0, minute = 0] = clock.split(':').map(Number);
  return hour * 60 + minute;
};

export function dayPartOf(workday: { start: string; end: string }, now: Date): DayPart {
  const at = now.getHours() * 60 + now.getMinutes();
  if (at < minutesOf(workday.start) + 120) return 'morning';
  if (at >= minutesOf(workday.end) - 90) return 'evening';
  return 'midday';
}

/** The pre-validation's questions the person has not sent yet. */
function unsentQuestions(task: Task): string[] {
  const run = task.prevalidation;
  if (!run || (run.status !== 'done' && run.status !== 'stale')) return [];
  return run.findings.filter((finding) => finding.section === 'questions' && !finding.verdict).map((finding) => finding.id);
}

const openPending = (snapshot: Pick<Snapshot, 'pending'>, taskId: string) =>
  snapshot.pending.filter((item) => item.taskId === taskId && !item.doneAt);

/** A short piece of a longer text, for a question read aloud. */
const short = (text: string, most = 60): string => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= most ? clean : `${clean.slice(0, most - 1).trimEnd()}…`;
};

const ask = t.conversation.ask;

function newCardQuestion(task: Task): Question {
  return { id: `new-card:${task.id}`, kind: 'new-card', text: ask.newCard(task.cardId ?? 0, task.title), expects: 'yes-no', taskId: task.id };
}

function stoppedQuestion(task: Task): Question {
  return { id: `stopped:${task.id}`, kind: 'stopped', text: ask.stopped(task.title), expects: 'text', taskId: task.id };
}

function dueQuestion(task: Task): Question {
  return { id: `due:${task.id}`, kind: 'due', text: ask.due(task.title), expects: 'text', taskId: task.id };
}

function questionsQuestion(task: Task): Question | null {
  const findingIds = unsentQuestions(task);
  if (findingIds.length === 0) return null;
  return {
    id: `questions:${task.id}`,
    kind: 'questions',
    text: ask.questions(task.title, findingIds.length, task.requestedBy),
    expects: 'yes-no',
    taskId: task.id,
    findingIds,
  };
}

function pendingQuestion(snapshot: Pick<Snapshot, 'pending'>, task: Task): Question | null {
  const open = openPending(snapshot, task.id);
  if (open.length === 0) return null;
  const [only] = open;
  return {
    id: `pending:${task.id}`,
    kind: 'pending',
    text: open.length === 1 && only ? ask.pendingOne(task.title, short(only.text)) : ask.pendingMany(task.title, open.map((item) => short(item.text, 40)).slice(0, 3), open.length),
    expects: open.length === 1 ? 'yes-no' : 'text',
    taskId: task.id,
    pendingIds: open.map((item) => item.id),
  };
}

function startQuestion(snapshot: Asked, now: Date): Question | null {
  const suggestion = suggestNext(snapshot, now);
  const task = suggestion && snapshot.tasks.find((each) => each.id === suggestion.taskId);
  if (!suggestion || !task || snapshot.focus?.taskId === task.id) return null;
  return { id: `start:${task.id}`, kind: 'start', text: ask.start(task.title, whyText(suggestion.reasons, now)), expects: 'yes-no', taskId: task.id };
}

/** The last question, always: anything else, a new request? */
export function newsQuestion(): Question {
  return { id: 'news', kind: 'news', text: ask.news, expects: 'text' };
}

/**
 * The questions of a Conversa the person opened, in order, at most five:
 *
 * - in the morning, the cards that arrived, what is due today, the
 *   pre-validation's questions not sent yet, and where to start;
 * - at the end of the day, where the person stopped on each task touched
 *   today, and the follow-ups of the one they are on;
 * - in between, where they stopped on the one they are on, its follow-ups,
 *   and what is due today (or where to start, when they are on none);
 * - always last, "Mais alguma coisa? Algum pedido novo?".
 */
export function agendaOf(snapshot: Asked, now: Date): Question[] {
  const open = snapshot.tasks.filter((task) => task.stage !== 'done');
  const today = toLocalDateString(now);
  const current = snapshot.focus ? open.find((task) => task.id === snapshot.focus?.taskId) : undefined;
  const asked: Question[] = [];
  const add = (question: Question | null): void => {
    if (!question || asked.some((each) => each.id === question.id || (each.taskId && each.taskId === question.taskId && each.kind === question.kind))) return;
    asked.push(question);
  };
  const newCards = open
    .filter((task) => task.card?.arrivedAt && task.cardId && task.id !== current?.id)
    .sort((a, b) => (b.card?.arrivedAt ?? '').localeCompare(a.card?.arrivedAt ?? ''))
    .slice(0, 2);
  const dueToday = open.filter((task) => task.dueOn === today && task.id !== current?.id);

  switch (dayPartOf(snapshot.settings.workday, now)) {
    case 'morning':
      for (const task of newCards) add(newCardQuestion(task));
      for (const task of dueToday.slice(0, 1)) add(dueQuestion(task));
      for (const task of open) {
        const question = questionsQuestion(task);
        if (question) {
          add(question);
          break;
        }
      }
      // Where to start, unless a new card already asked it.
      if (newCards.length === 0) add(startQuestion(snapshot, now));
      break;
    case 'evening': {
      const touched = open.filter((task) => task.id === current?.id || (task.stage === 'doing' && isSameDay(new Date(task.lastActivityAt), now)));
      touched.sort((a, b) => Number(b.id === current?.id) - Number(a.id === current?.id));
      for (const task of touched.slice(0, 3)) add(stoppedQuestion(task));
      if (current) add(pendingQuestion(snapshot, current));
      break;
    }
    case 'midday':
      if (current) {
        add(stoppedQuestion(current));
        add(pendingQuestion(snapshot, current));
      } else {
        add(startQuestion(snapshot, now));
      }
      for (const task of dueToday.slice(0, 1)) add(dueQuestion(task));
      for (const task of newCards.slice(0, 1)) add(newCardQuestion(task));
      break;
  }
  return [...asked.slice(0, MOST_QUESTIONS - 1), newsQuestion()];
}

/** Whether a question still makes sense: what it is about may have changed while the Conversa went on. */
export function stillAskable(question: Question, snapshot: Pick<Snapshot, 'tasks' | 'pending' | 'focus'>): boolean {
  if (question.kind === 'news' || question.kind === 'follow-up') return true;
  const task = question.taskId ? snapshot.tasks.find((each) => each.id === question.taskId) : undefined;
  if (!task || task.stage === 'done') return false;
  switch (question.kind) {
    case 'new-card':
      return Boolean(task.card?.arrivedAt) && snapshot.focus?.taskId !== task.id;
    case 'start':
      return snapshot.focus?.taskId !== task.id;
    case 'questions': {
      const unsent = new Set(unsentQuestions(task));
      return (question.findingIds ?? []).some((id) => unsent.has(id));
    }
    case 'pending': {
      const open = new Set(openPending(snapshot, task.id).map((item) => item.id));
      return (question.pendingIds ?? []).some((id) => open.has(id));
    }
    default:
      return true;
  }
}

/* ------------------------------------------------------- "sim" and "não" */

const NO = ['ainda nao', 'agora nao', 'por enquanto nao', 'nao', 'nada', 'nenhum', 'nenhuma', 'depois', 'negativo', 'nem'];
const YES = ['com certeza', 'pode ser', 'sim', 'isso', 'claro', 'pode', 'vou', 'vamos', 'bora', 'ja', 'aham', 'uhum', 'beleza', 'ok', 'certo', 'positivo', 'manda', 'mandei', 'resolvi', 'resolvida', 'resolvido', 'feito', 'feita', 'fechou'];
const UNSURE = ['nao sei', 'sei la', 'talvez', 'acho que'];
/** Words that add nothing to a "sim" or a "não": with only these around it, the answer is understood by the rules alone. */
const FILLER = new Set([
  ...YES.flatMap((phrase) => phrase.split(' ')),
  ...NO.flatMap((phrase) => phrase.split(' ')),
  'eu', 'ela', 'ele', 'esse', 'essa', 'este', 'esta', 'por', 'agora', 'tudo', 'bem', 'mais', 'hoje', 'so', 'e', 'o', 'a', 'os', 'as',
  'de', 'do', 'da', 'com', 'comecar', 'comeco', 'comecando', 'obrigado', 'obrigada', 'valeu', 'ai', 'la', 'aqui', 'tambem', 'ainda',
  'dele', 'dela', 'enquanto', 'mesmo', 'tranquilo', 'perfeito', 'otimo',
]);

export interface YesOrNo {
  answer: 'yes' | 'no';
  /** Nothing else was said: no need for the AI. */
  alone: boolean;
}

/** "Sim", "não", or neither ("não sei", or an answer that is about something else). */
export function yesOrNo(text: string): YesOrNo | null {
  const words = plainWords(text);
  const phrase = words.join(' ');
  if (!phrase || UNSURE.some((unsure) => phrase === unsure || phrase.startsWith(`${unsure} `))) return null;
  const starts = (list: readonly string[]): boolean => list.some((each) => phrase === each || phrase.startsWith(`${each} `));
  const answer = starts(NO) ? 'no' : starts(YES) ? 'yes' : null;
  if (!answer) return null;
  return { answer, alone: words.every((word) => FILLER.has(word)) };
}

/** What the rules understood of an answer, and whether the AI still has to read it. */
export interface RulesReading {
  updates: ConversationUpdate[];
  ai: boolean;
}

/**
 * What the rules do with an answer, before (or without) the AI. A "sim" to
 * a new card starts it and marks the card as seen; a "sim" to the
 * pre-validation's questions marks them sent; a "sim" to a single follow-up
 * solves it; a "não" or a "nada" on its own changes nothing and calls no AI.
 */
export function rulesRead(question: Question, answer: string): RulesReading {
  const said = yesOrNo(answer);
  const ai = !said?.alone;
  const taskId = question.taskId;
  if (!said) return { updates: [], ai: true };
  switch (question.kind) {
    case 'new-card':
      if (!taskId) return { updates: [], ai };
      return { updates: said.answer === 'yes' ? [{ kind: 'focus', taskId }, { kind: 'seen-card', taskId }] : [{ kind: 'seen-card', taskId }], ai };
    case 'start':
      return { updates: said.answer === 'yes' && taskId ? [{ kind: 'focus', taskId }] : [], ai };
    case 'questions':
      return { updates: said.answer === 'yes' && taskId ? [{ kind: 'questions-sent', taskId, findingIds: question.findingIds ?? [] }] : [], ai };
    case 'pending': {
      const [only, ...more] = question.pendingIds ?? [];
      if (said.answer === 'yes' && only && more.length === 0) return { updates: [{ kind: 'pending-done', pendingId: only }], ai };
      // "Sim" to several: which ones takes the AI.
      return { updates: [], ai: said.answer === 'yes' || ai };
    }
    default:
      // "Nada", "não": nothing to change. A "sim" on its own says nothing either.
      return { updates: [], ai };
  }
}

/**
 * Without the AI (the GitHub Copilot not connected, or not answering): an
 * answer about where the person stopped becomes their "onde parei"; any
 * other answer is offered, with a click, as "onde parei" of its task, or as
 * a new request.
 */
export function withoutAi(question: Question, answer: string): { apply: ConversationUpdate[]; offer?: ConversationUpdate } {
  const text = answer.trim();
  if (!text) return { apply: [] };
  if (question.kind === 'stopped' && question.taskId) return { apply: [{ kind: 'stopped', taskId: question.taskId, text }] };
  if (question.taskId) return { apply: [], offer: { kind: 'stopped', taskId: question.taskId, text } };
  return { apply: [], offer: { kind: 'request', text } };
}

/* -------------------------------------------------- what goes to the AI */

export const MEETING_MARK = '[reunião]';

const ACCENTED: Readonly<Record<string, string>> = { a: 'aáàâãä', e: 'eéèêë', i: 'iíìîï', o: 'oóòôõö', u: 'uúùûü', c: 'cç', n: 'nñ' };

/** A pattern for a name, whatever its accents, its capitals and the spaces in it. */
function loosely(name: string): RegExp {
  let pattern = '';
  for (const char of name.normalize('NFC')) {
    if (/\s/u.test(char)) {
      if (!pattern.endsWith('\\s+')) pattern += '\\s+';
      continue;
    }
    const base = char.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase();
    const variants = ACCENTED[base];
    pattern += variants ? `[${variants}${variants.toUpperCase()}]` : char.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
  }
  return new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, 'giu');
}

/**
 * The answer as it may go to the AI: the names of today's meetings (all of
 * them, even the cancelled ones) are swapped for "[reunião]", and anything
 * that looks like a secret is taken out.
 */
export function withoutMeetingNames(text: string, meetings: readonly Meeting[], now: Date, secrets: Iterable<string> = []): string {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  const names = meetings
    .filter((meeting) => Date.parse(meeting.end) > start && Date.parse(meeting.start) < end)
    .map((meeting) => meeting.subject.trim())
    .filter((name) => name.length >= 3 && plainWords(name).length > 0)
    .sort((a, b) => b.length - a.length);
  let out = text;
  for (const name of names) out = out.replace(loosely(name), MEETING_MARK);
  return redactSecrets(out, secrets);
}

/* ------------------------------------------------- what the AI may change */

/** What the app does with one change: makes it, asks for the person's click, or refuses it, saying why. */
export type UpdatePlan = { state: 'apply' } | { state: 'propose' } | { state: 'refuse'; refused: ChangeRefusal };

const sameText = (a: string, b: string): boolean => plainWords(a).join(' ') === plainWords(b).join(' ');

/**
 * Checks a change against the app as it is now. Concluding always waits for
 * the person's click, with the card's preview. Due date and urgency of a
 * task with a card are the card's, in Azure: refused, with "Abrir no Azure".
 */
export function planUpdate(update: ConversationUpdate, snapshot: Pick<Snapshot, 'tasks' | 'pending' | 'inbox' | 'focus'>, earlier: readonly ConversationChange[] = []): UpdatePlan {
  const taskOf = (taskId: string): Task | undefined => snapshot.tasks.find((task) => task.id === taskId && task.stage !== 'done');
  const refuse = (refused: ChangeRefusal): UpdatePlan => ({ state: 'refuse', refused });
  switch (update.kind) {
    case 'stopped':
    case 'pending-add':
      return taskOf(update.taskId) && update.text.trim() ? { state: 'apply' } : refuse('task-gone');
    case 'focus':
      if (!taskOf(update.taskId)) return refuse('task-gone');
      return snapshot.focus?.taskId === update.taskId ? refuse('nothing-to-do') : { state: 'apply' };
    case 'conclude':
      return taskOf(update.taskId) ? { state: 'propose' } : refuse('task-gone');
    case 'pending-done': {
      const item = snapshot.pending.find((each) => each.id === update.pendingId);
      if (!item) return refuse('unknown-pending');
      return item.doneAt ? refuse('nothing-to-do') : { state: 'apply' };
    }
    case 'request': {
      if (!update.text.trim()) return refuse('nothing-to-do');
      const twice =
        snapshot.inbox.some((item) => sameText(item.text, update.text)) ||
        earlier.some((change) => change.state !== 'undone' && change.update.kind === 'request' && sameText(change.update.text, update.text));
      return twice ? refuse('already-there') : { state: 'apply' };
    }
    case 'due':
    case 'priority': {
      const task = taskOf(update.taskId);
      if (!task) return refuse('task-gone');
      if (task.cardId) return refuse('card-owns-it');
      const same = update.kind === 'due' ? (task.dueOn ?? null) === update.dueOn : task.priority === update.priority;
      return same ? refuse('nothing-to-do') : { state: 'apply' };
    }
    case 'remember':
      return update.text.trim() ? { state: 'apply' } : refuse('nothing-to-do');
    case 'questions-sent': {
      const task = taskOf(update.taskId);
      if (!task) return refuse('task-gone');
      const unsent = new Set(unsentQuestions(task));
      return update.findingIds.some((id) => unsent.has(id)) ? { state: 'apply' } : refuse('nothing-to-do');
    }
    case 'seen-card': {
      const task = taskOf(update.taskId);
      if (!task) return refuse('task-gone');
      return task.card?.arrivedAt ? { state: 'apply' } : refuse('nothing-to-do');
    }
  }
}

/* -------------------------------------------------- what the AI answered */

/** What the AI made of one answer, read the tolerant way. */
export interface ConversationAnswer {
  /** "Entendi: …", one short sentence. */
  heard: string;
  updates: ConversationUpdate[];
  /** A question back, only when something essential was missing. */
  ask: string | null;
}

const NOTE_KINDS: readonly NoteKind[] = ['where', 'how-it-works', 'how-to', 'careful', 'who', 'preference'];
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

const textOf = (value: unknown, most = 400): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '');

/**
 * Reads the AI's answer against what exists: unknown tasks, follow-ups and
 * systems are left out (never guessed), and so is anything not on the
 * closed list. At most six changes.
 */
export function readConversationAnswer(
  raw: unknown,
  known: { taskIds: ReadonlySet<string>; pendingIds: ReadonlySet<string>; systemIds: ReadonlySet<string> },
): ConversationAnswer {
  const parsed = typeof raw === 'string' ? jsonIn(raw) : raw;
  const answer = (parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}) as Record<string, unknown>;
  const updates: ConversationUpdate[] = [];
  for (const entry of Array.isArray(answer['updates']) ? answer['updates'] : []) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const taskId = typeof item['taskId'] === 'string' && known.taskIds.has(item['taskId']) ? item['taskId'] : undefined;
    const text = textOf(item['text']);
    const systemId = typeof item['systemId'] === 'string' && known.systemIds.has(item['systemId']) ? item['systemId'] : undefined;
    switch (item['kind']) {
      case 'stopped':
      case 'pending-add':
        if (taskId && text) updates.push({ kind: item['kind'], taskId, text });
        break;
      case 'focus':
      case 'conclude':
        if (taskId) updates.push({ kind: item['kind'], taskId });
        break;
      case 'pending-done':
        if (typeof item['pendingId'] === 'string' && known.pendingIds.has(item['pendingId'])) updates.push({ kind: 'pending-done', pendingId: item['pendingId'] });
        break;
      case 'request': {
        const from = textOf(item['from'], 80);
        if (text) updates.push({ kind: 'request', text, ...(from ? { from } : {}), ...(systemId ? { systemId } : {}) });
        break;
      }
      case 'due': {
        const dueOn = item['dueOn'] === null ? null : typeof item['dueOn'] === 'string' && ISO_DAY.test(item['dueOn']) ? item['dueOn'] : undefined;
        if (taskId && dueOn !== undefined) updates.push({ kind: 'due', taskId, dueOn });
        break;
      }
      case 'priority':
        if (taskId && (item['priority'] === 1 || item['priority'] === 2 || item['priority'] === 3)) updates.push({ kind: 'priority', taskId, priority: item['priority'] });
        break;
      case 'remember': {
        const noteKind = NOTE_KINDS.includes(item['noteKind'] as NoteKind) ? (item['noteKind'] as NoteKind) : 'how-it-works';
        if (text) updates.push({ kind: 'remember', text, noteKind, ...(systemId ? { systemId } : {}) });
        break;
      }
      default:
        break;
    }
    if (updates.length >= MOST_UPDATES) break;
  }
  const askBack = textOf(answer['ask'], 200);
  // The screen says "Entendi: …" itself: an answer that starts with it would say it twice.
  const heard = textOf(answer['heard'], 200).replace(/^entendi\b[\s:,.;-]*/i, '');
  return { heard: heard.charAt(0).toUpperCase() + heard.slice(1), updates, ask: askBack || null };
}

/* ------------------------------------------------ what the AI is given */

/** At most this many open tasks and follow-ups go to the AI. */
const MOST_TASKS = 30;
const MOST_PENDING = 20;
/** The answer, at most this long: a spoken answer is a few sentences. */
const MOST_ANSWER = 2000;

const ISO = (date: Date): string => toLocalDateString(date);

/**
 * What one answer of the Conversa sends to the AI: the question, the answer
 * without today's meeting names or secrets, what the rules already did, what
 * was understood earlier, and the open tasks and follow-ups by id and title
 * (the one the person is on first). Nothing from the second brain, and no
 * meeting at all.
 */
export function conversationInputOf(
  snapshot: Pick<Snapshot, 'tasks' | 'pending' | 'systems' | 'focus' | 'meetings' | 'variables' | 'conversation'>,
  turn: Turn,
  now: Date,
  done: readonly string[],
): ConversationInput {
  const current = snapshot.focus?.taskId;
  const open = snapshot.tasks
    .filter((task) => task.stage !== 'done')
    .sort((a, b) => Number(b.id === current) - Number(a.id === current) || b.lastActivityAt.localeCompare(a.lastActivityAt))
    .slice(0, MOST_TASKS);
  const openIds = new Set(open.map((task) => task.id));
  const earlier = (snapshot.conversation?.turns ?? [])
    .filter((each) => each.id !== turn.id && each.heard)
    .map((each) => each.heard as string)
    .slice(-5);
  return {
    today: { date: ISO(now), weekday: WEEKDAY_NAMES[now.getDay()]! },
    question: { kind: turn.question.kind, text: turn.question.text, taskId: turn.question.taskId ?? null },
    answer: withoutMeetingNames(turn.answer?.text ?? '', snapshot.meetings?.items ?? [], now).slice(0, MOST_ANSWER),
    done: [...done],
    earlier,
    openTasks: open.map((task) => ({
      id: task.id,
      title: task.title,
      stage: task.stage,
      cardId: task.cardId ?? null,
      requestedBy: task.requestedBy ?? null,
      systemId: task.systemId ?? null,
      current: task.id === current,
    })),
    pending: snapshot.pending
      .filter((item) => !item.doneAt && openIds.has(item.taskId))
      .slice(0, MOST_PENDING)
      .map((item) => ({ id: item.id, taskId: item.taskId, text: short(item.text, 160) })),
    systems: snapshot.systems.map((system) => ({ id: system.id, name: system.name })),
    model: variableValue(snapshot.variables, 'COPILOT_MODELO') ?? 'auto',
  };
}
