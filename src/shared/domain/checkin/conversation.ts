import type { Snapshot } from '../snapshot';
import type { ChangeRefusal, ConversationChange, ConversationUpdate, Meeting, NoteKind, Question, QuestionKind, Task, TaskStage, Turn } from '../model';
import { whyText } from '../../presentation/format/next';
import { t } from '../../presentation/textos';
import { jsonIn } from './answers';
import { WEEKDAY_NAMES } from '../tasks/due';
import { plainWords } from '../tasks/naming';
import { suggestNext } from '../tasks/next';
import { redactSecrets } from '../../kernel/redact';
import { isSameDay, toLocalDateString } from '../../kernel/time';
import { modelFor } from '../ai/ai-provider';

/**
 * As regras da Conversa, sem a IA: que perguntas fazer a esta hora do dia, o
 * que "sim" e "não" querem dizer, o que vai para a IA (nunca o nome de uma
 * reunião), e o que uma mudança proposta pela IA pode fazer.
 *
 * As perguntas levam só títulos de tarefas e números de cards. Um "sim" ou um
 * "não" sozinho é entendido aqui, sem gastar créditos.
 */

/** No máximo esta quantidade de perguntas num check-in, a primeira sempre "O que tem de novo?". */
export const MOST_QUESTIONS = 5;
/** No máximo esta quantidade de perguntas de volta da IA: as de um Product Owner completando uma tarefa nova. */
export const MOST_FOLLOW_UPS = 4;
/** No máximo esta quantidade de mudanças a partir de uma resposta. */
export const MOST_UPDATES = 6;

type Asked = Pick<Snapshot, 'tasks' | 'pending' | 'settings' | 'focus'>;

/* ------------------------------------------------------------ a pauta */

/** A parte do dia de trabalho: as duas primeiras horas, a última hora e meia, ou o resto. */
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

/** As perguntas da pré-validação que a pessoa ainda não enviou. */
function unsentQuestions(task: Task): string[] {
  const run = task.prevalidation;
  if (!run || (run.status !== 'done' && run.status !== 'stale')) return [];
  return run.findings.filter((finding) => finding.section === 'questions' && !finding.verdict).map((finding) => finding.id);
}

const openPending = (snapshot: Pick<Snapshot, 'pending'>, taskId: string) =>
  snapshot.pending.filter((item) => item.taskId === taskId && !item.doneAt);

/** Um pedaço curto de um texto maior, para uma pergunta lida em voz alta. */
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

/** A primeira do registro do dia: o que a pessoa fez hoje, em cada tarefa. */
export function dayQuestion(): Question {
  return { id: 'day', kind: 'day', text: ask.day, expects: 'text' };
}

/** A primeira pergunta, sempre: o que há de novo, que tarefas chegaram ou começaram? */
export function newsQuestion(): Question {
  return { id: 'news', kind: 'news', text: ask.news, expects: 'text' };
}

/**
 * As perguntas de uma Conversa que a pessoa abriu, em ordem, no máximo cinco:
 *
 * - de manhã, os cards que chegaram, o que vence hoje, as perguntas da
 *   pré-validação ainda não enviadas, e por onde começar;
 * - no fim do dia, onde a pessoa parou em cada tarefa mexida hoje, e as
 *   pendências da tarefa atual;
 * - no meio do dia, onde ela parou na tarefa atual, as pendências dela, e o
 *   que vence hoje (ou por onde começar, quando não está em nenhuma);
 * - sempre primeiro, "O que tem de novo?": as tarefas que chegaram ou que a
 *   pessoa começou, que o check-in cria na hora.
 *
 * No registro do dia (`day`), primeiro "O que você fez hoje?" e depois as
 * pendências da tarefa atual.
 */
export function agendaOf(snapshot: Asked, now: Date, { day = false }: { day?: boolean } = {}): Question[] {
  const open = snapshot.tasks.filter((task) => task.stage !== 'done');
  const today = toLocalDateString(now);
  const current = snapshot.focus ? open.find((task) => task.id === snapshot.focus?.taskId) : undefined;
  // O registro do dia: "O que você fez hoje?" já cobre onde a pessoa parou em cada tarefa; depois, só as pendências da atual.
  if (day) return [dayQuestion(), ...(current ? [pendingQuestion(snapshot, current)].filter((question): question is Question => question !== null) : [])];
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
      // Por onde começar, a não ser que um card novo já tenha perguntado isso.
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
  return [newsQuestion(), ...asked.slice(0, MOST_QUESTIONS - 1)];
}

/** Se uma pergunta ainda faz sentido: o assunto dela pode ter mudado enquanto a Conversa andava. */
export function stillAskable(question: Question, snapshot: Pick<Snapshot, 'tasks' | 'pending' | 'focus'>): boolean {
  if (question.kind === 'news' || question.kind === 'follow-up' || question.kind === 'day') return true;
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

/* ------------------------------------------------------- "sim" e "não" */

const NO = ['ainda nao', 'agora nao', 'por enquanto nao', 'nao', 'nada', 'nenhum', 'nenhuma', 'depois', 'negativo', 'nem'];
const YES = ['com certeza', 'pode ser', 'sim', 'isso', 'claro', 'pode', 'vou', 'vamos', 'bora', 'ja', 'aham', 'uhum', 'beleza', 'ok', 'certo', 'positivo', 'manda', 'mandei', 'resolvi', 'resolvida', 'resolvido', 'feito', 'feita', 'fechou'];
const UNSURE = ['nao sei', 'sei la', 'talvez', 'acho que'];
/** Palavras que não somam nada a um "sim" ou "não": com só estas em volta, as regras sozinhas entendem a resposta. */
const FILLER = new Set([
  ...YES.flatMap((phrase) => phrase.split(' ')),
  ...NO.flatMap((phrase) => phrase.split(' ')),
  'eu', 'ela', 'ele', 'esse', 'essa', 'este', 'esta', 'por', 'agora', 'tudo', 'bem', 'mais', 'hoje', 'so', 'e', 'o', 'a', 'os', 'as',
  'de', 'do', 'da', 'com', 'comecar', 'comeco', 'comecando', 'obrigado', 'obrigada', 'valeu', 'ai', 'la', 'aqui', 'tambem', 'ainda',
  'dele', 'dela', 'enquanto', 'mesmo', 'tranquilo', 'perfeito', 'otimo',
]);

export interface YesOrNo {
  answer: 'yes' | 'no';
  /** Nada mais foi dito: não precisa da IA. */
  alone: boolean;
}

/** "Sim", "não", ou nenhum dos dois ("não sei", ou uma resposta sobre outra coisa). */
export function yesOrNo(text: string): YesOrNo | null {
  const words = plainWords(text);
  const phrase = words.join(' ');
  if (!phrase || UNSURE.some((unsure) => phrase === unsure || phrase.startsWith(`${unsure} `))) return null;
  const starts = (list: readonly string[]): boolean => list.some((each) => phrase === each || phrase.startsWith(`${each} `));
  const answer = starts(NO) ? 'no' : starts(YES) ? 'yes' : null;
  if (!answer) return null;
  return { answer, alone: words.every((word) => FILLER.has(word)) };
}

/** O que as regras entenderam de uma resposta, e se a IA ainda precisa lê-la. */
export interface RulesReading {
  updates: ConversationUpdate[];
  ai: boolean;
}

/**
 * O que as regras fazem com uma resposta, antes da IA (ou sem ela). Um "sim" a
 * um card novo começa esse card e o marca como visto; um "sim" às perguntas da
 * pré-validação as marca como enviadas; um "sim" a uma única pendência a
 * resolve; um "não" ou um "nada" sozinho não muda nada e não chama a IA.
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
      // "Sim" para várias: saber quais fica para a IA.
      return { updates: [], ai: said.answer === 'yes' || ai };
    }
    default:
      // "Nada", "não": nada a mudar. Um "sim" sozinho também não diz nada.
      return { updates: [], ai };
  }
}

/**
 * Sem a IA (o GitHub Copilot não conectado, ou sem responder): uma resposta
 * sobre onde a pessoa parou vira o "onde parei" dela; qualquer outra resposta
 * é oferecida, com um clique, como "onde parei" da tarefa dela, ou como um
 * pedido novo.
 */
export function withoutAi(question: Question, answer: string, currentTaskId?: string): { apply: ConversationUpdate[]; offer?: ConversationUpdate } {
  const text = answer.trim();
  if (!text) return { apply: [] };
  if (question.kind === 'stopped' && question.taskId) return { apply: [{ kind: 'stopped', taskId: question.taskId, text }] };
  // O registro do dia não é um pedido: sem a IA para separar por tarefa, ele é oferecido como "onde parei" da tarefa atual.
  if (question.kind === 'day') return currentTaskId ? { apply: [], offer: { kind: 'stopped', taskId: currentTaskId, text } } : { apply: [] };
  if (question.taskId) return { apply: [], offer: { kind: 'stopped', taskId: question.taskId, text } };
  return { apply: [], offer: { kind: 'request', text } };
}

/* -------------------------------------------------- o que vai para a IA */

export const MEETING_MARK = '[reunião]';

const ACCENTED: Readonly<Record<string, string>> = { a: 'aáàâãä', e: 'eéèêë', i: 'iíìîï', o: 'oóòôõö', u: 'uúùûü', c: 'cç', n: 'nñ' };

/** Um padrão para um nome, sejam quais forem os acentos, as maiúsculas e os espaços dele. */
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
 * A resposta do jeito que pode ir para a IA: os nomes das reuniões de hoje
 * (todas, até as canceladas) são trocados por "[reunião]", e tudo o que parece
 * um segredo é tirado.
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

/* ------------------------------------------------- o que a IA pode mudar */

/** O que o app faz com uma mudança: faz, pede o clique da pessoa, ou recusa, dizendo por quê. */
export type UpdatePlan = { state: 'apply' } | { state: 'propose' } | { state: 'refuse'; refused: ChangeRefusal };

const sameText = (a: string, b: string): boolean => plainWords(a).join(' ') === plainWords(b).join(' ');

/**
 * Confere uma mudança com o app como ele está agora. Concluir sempre espera o
 * clique da pessoa, com a prévia do card. O prazo e a urgência de uma tarefa
 * com card são do card, no Azure: recusados, com "Abrir no Azure".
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
    case 'task': {
      if (!update.title.trim()) return refuse('nothing-to-do');
      const twice =
        snapshot.tasks.some((task) => task.stage !== 'done' && sameText(task.title, update.title)) ||
        earlier.some((change) => change.state !== 'undone' && change.update.kind === 'task' && sameText(change.update.title, update.title));
      return twice ? refuse('already-there') : { state: 'apply' };
    }
    case 'details': {
      const task = taskOf(update.taskId);
      if (!task) return refuse('task-gone');
      if (task.cardId) return refuse('card-owns-it');
      const same =
        (update.summary === undefined || sameText(update.summary, task.summary)) &&
        (update.acceptance === undefined || sameText(update.acceptance.join(' '), task.acceptance.join(' '))) &&
        (update.requestedBy === undefined || sameText(update.requestedBy, task.requestedBy ?? '')) &&
        (update.systemId === undefined || update.systemId === task.systemId);
      return same ? refuse('nothing-to-do') : { state: 'apply' };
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

/* -------------------------------------------------- o que a IA respondeu */

/** O que a IA entendeu de uma resposta, lido do jeito tolerante. */
export interface ConversationAnswer {
  /** "Entendi: …", uma frase curta. */
  heard: string;
  updates: ConversationUpdate[];
  /** Uma pergunta de volta, só quando faltou algo essencial. */
  ask: string | null;
}

const NOTE_KINDS: readonly NoteKind[] = ['where', 'how-it-works', 'how-to', 'careful', 'who', 'preference'];
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Os critérios de pronto: no máximo seis linhas curtas. */
const linesOf = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [])
    .map((line) => (typeof line === 'string' ? line.replace(/\s+/g, ' ').trim().slice(0, 200) : ''))
    .filter(Boolean)
    .slice(0, 6);

const textOf = (value: unknown, most = 400): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '');

/**
 * Lê a resposta da IA comparando com o que existe: tarefas, pendências e
 * sistemas desconhecidos ficam de fora (nunca são adivinhados), e também tudo
 * o que não está na lista fechada. No máximo seis mudanças.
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
      case 'task': {
        const title = textOf(item['title'], 120);
        const from = textOf(item['from'], 80);
        const acceptance = linesOf(item['acceptance']);
        const dueOn = typeof item['dueOn'] === 'string' && ISO_DAY.test(item['dueOn']) ? item['dueOn'] : undefined;
        const priority = item['priority'] === 1 || item['priority'] === 2 || item['priority'] === 3 ? item['priority'] : undefined;
        if (title)
          updates.push({
            kind: 'task',
            title,
            summary: text,
            acceptance,
            ...(from ? { from } : {}),
            ...(systemId ? { systemId } : {}),
            ...(dueOn ? { dueOn } : {}),
            ...(priority ? { priority } : {}),
            ...(item['start'] === true ? { start: true } : {}),
          });
        break;
      }
      case 'details': {
        const from = textOf(item['from'], 80);
        const acceptance = Array.isArray(item['acceptance']) ? linesOf(item['acceptance']) : undefined;
        const details = {
          ...(text ? { summary: text } : {}),
          ...(acceptance && acceptance.length > 0 ? { acceptance } : {}),
          ...(from ? { requestedBy: from } : {}),
          ...(systemId ? { systemId } : {}),
        };
        if (taskId && Object.keys(details).length > 0) updates.push({ kind: 'details', taskId, ...details });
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
  // A própria tela diz "Entendi: …": uma resposta que começa com isso diria duas vezes.
  const heard = textOf(answer['heard'], 200).replace(/^entendi\b[\s:,.;-]*/i, '');
  return { heard: heard.charAt(0).toUpperCase() + heard.slice(1), updates, ask: askBack || null };
}

/* ------------------------------------------------ o que a IA recebe */

/** No máximo esta quantidade de tarefas abertas e pendências vai para a IA. */
const MOST_TASKS = 30;
const MOST_PENDING = 20;
/** A resposta, no máximo deste tamanho: uma resposta falada tem poucas frases. */
const MOST_ANSWER = 2000;

const ISO = (date: Date): string => toLocalDateString(date);

/**
 * O que uma resposta da Conversa manda para a IA: a pergunta, a resposta sem
 * os nomes das reuniões de hoje nem segredos, o que as regras já fizeram, o
 * que foi entendido antes, e as tarefas abertas e pendências por id e título
 * (a tarefa atual primeiro). Nada do Cérebro, e nenhuma reunião.
 */
export function conversationInputOf(
  snapshot: Pick<Snapshot, 'tasks' | 'pending' | 'systems' | 'focus' | 'meetings' | 'variables' | 'conversation'> & Partial<Pick<Snapshot, 'connections'>>,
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
      dueOn: task.dueOn ?? null,
      summary: short(task.summary, 200),
      acceptance: task.acceptance.slice(0, 6),
    })),
    pending: snapshot.pending
      .filter((item) => !item.doneAt && openIds.has(item.taskId))
      .slice(0, MOST_PENDING)
      .map((item) => ({ id: item.id, taskId: item.taskId, text: short(item.text, 160) })),
    systems: snapshot.systems.map((system) => ({ id: system.id, name: system.name })),
    model: modelFor(snapshot, 'organizer'),
  };
}

/**
 * Uma resposta da Conversa, para a IA dizer o que ela muda. A resposta vai sem
 * os nomes das reuniões de hoje e sem nada que pareça um segredo; ela foi
 * falada, então pode ter uma ou duas palavras erradas.
 */
export interface ConversationInput {
  today: { date: string; weekday: string };
  question: { kind: QuestionKind; text: string; taskId: string | null };
  answer: string;
  /** O que as regras já fizeram com ela, em palavras: para não ser feito duas vezes. */
  done: string[];
  /** O que a IA entendeu antes na mesma Conversa (no máximo cinco). */
  earlier: string[];
  /** No máximo trinta: a tarefa atual vem primeiro. */
  openTasks: Array<{
    id: string;
    title: string;
    stage: TaskStage;
    cardId: number | null;
    requestedBy: string | null;
    systemId: string | null;
    current: boolean;
    dueOn: string | null;
    /** A descrição, curta: o Product Owner vê o que ainda falta. */
    summary: string;
    acceptance: string[];
  }>;
  /** No máximo vinte pendências abertas. */
  pending: Array<{ id: string; taskId: string; text: string }>;
  systems: Array<{ id: string; name: string }>;
  model: string;
}
