import type { Snapshot } from '../snapshot';
import type { CardCategory, Task, TaskDraft, TaskEffort, WaitingOn, WatchedCard } from '../model';
import { t } from '../../presentation/textos';
import { calendarDaysBetween, parseLocalDate, startOfDay, toLocalDateString } from '../../kernel/time';
import { STALLED_AFTER_DAYS } from './overview';
import { workTasks } from './card-tree';
import type { ChangeContext } from './transitions';

/**
 * Cobrar e ser cobrado: o prazo de cada pedido, o aviso quando ele chega
 * perto, a tarefa travada esperando alguém (uma pessoa, ou um card de outro
 * time que o app vigia) e o texto pronto para cobrar. Tudo aqui são regras:
 * nada fala com o Azure, com o Teams ou com a IA.
 */

/* ------------------------------------------------------------------ prazo */

/** Quantos dias úteis o Maestro dá a um pedido sem prazo: rápido sai em dois dias, demorado em duas semanas. */
export const GUESSED_WORKING_DAYS: Record<TaskEffort | 'unknown', number> = { quick: 2, long: 10, unknown: 5 };

/** Soma dias úteis (segunda a sexta) a uma data. */
export function addWorkingDays(from: Date, days: number): Date {
  const date = startOfDay(from);
  let left = days;
  while (left > 0) {
    date.setDate(date.getDate() + 1);
    const weekday = date.getDay();
    if (weekday !== 0 && weekday !== 6) left -= 1;
  }
  return date;
}

/** O prazo que o Maestro dá a um pedido que não disse quando precisa: pelo tamanho dele. */
export function guessDue(effort: TaskEffort | undefined, now: Date): string {
  return toLocalDateString(addWorkingDays(now, GUESSED_WORKING_DAYS[effort ?? 'unknown']));
}

/** O rascunho com prazo: o que o pedido disse, ou o que o Maestro deu (marcado como palpite). */
export function withDue(draft: TaskDraft, now: Date): TaskDraft {
  if (draft.dueOn) return draft;
  return { ...draft, dueOn: guessDue(draft.effort, now), dueGuessed: true };
}

/** O prazo avisa quando falta isso ou menos (vence hoje ou amanhã), e quando já passou. */
export const DUE_WARN_DAYS = 1;

/** Os dias até o prazo: negativo quando já passou. */
export function daysLeft(task: Pick<Task, 'dueOn'>, now: Date): number | undefined {
  return task.dueOn ? calendarDaysBetween(now, parseLocalDate(task.dueOn)) : undefined;
}

const isOpen = (task: Task): boolean => task.stage !== 'done';

/** As tarefas cujo prazo está perto (ou passou) e que ainda não foram avisadas hoje. */
export function dueToWarn(snapshot: Pick<Snapshot, 'tasks'>, now: Date): Task[] {
  const today = toLocalDateString(now);
  return workTasks(snapshot.tasks.filter(isOpen)).filter((task) => {
    const days = daysLeft(task, now);
    return days !== undefined && days <= DUE_WARN_DAYS && task.dueWarnedOn !== today;
  });
}

/** Marca que o aviso de prazo destas tarefas já saiu hoje. */
export function markDueWarned(snapshot: Snapshot, taskIds: readonly string[], now: Date): Snapshot {
  if (taskIds.length === 0) return snapshot;
  const today = toLocalDateString(now);
  const ids = new Set(taskIds);
  return { ...snapshot, tasks: snapshot.tasks.map((task) => (ids.has(task.id) ? { ...task, dueWarnedOn: today } : task)) };
}

/* ---------------------------------------------------------- esperando alguém */

export interface WaitingInput {
  who: string;
  what?: string;
  card?: WatchedCard;
}

function changeTask(snapshot: Snapshot, taskId: string, change: (task: Task) => Task): Snapshot {
  if (!snapshot.tasks.some((task) => task.id === taskId)) throw new Error(`Unknown task "${taskId}".`);
  return { ...snapshot, tasks: snapshot.tasks.map((task) => (task.id === taskId ? change(task) : task)) };
}

/** Quem a tarefa espera, como dito na tela: o nome digitado, ou com quem o card está, ou o projeto dele. */
export function waitingWho(input: { who?: string; card?: Pick<WatchedCard, 'assignedTo' | 'project'> }): string {
  return input.who?.trim() || input.card?.assignedTo?.trim() || input.card?.project?.trim() || '';
}

/** A tarefa passa a esperar alguém (ou um card de outro time). A espera de antes, se havia, é trocada. */
export function setWaitingOn(snapshot: Snapshot, taskId: string, input: WaitingInput, context: ChangeContext): Snapshot {
  const who = waitingWho(input);
  if (!who) throw new Error('Waiting on nobody.');
  return changeTask(snapshot, taskId, (task) => {
    const what = input.what?.trim();
    const waitingOn: WaitingOn = {
      who,
      ...(what ? { what } : {}),
      since: task.waitingOn?.who === who && task.waitingOn.card?.id === input.card?.id ? task.waitingOn.since : context.now,
      ...(input.card ? { card: input.card } : {}),
    };
    const text = input.card ? t.followUp.history.waitingCard(who, input.card.id, input.card.title) : t.followUp.history.waiting(who);
    return { ...task, waitingOn, lastActivityAt: context.now, history: [{ at: context.now, text }, ...task.history] };
  });
}

/** A tarefa não espera mais ninguém: "Destravar". */
export function clearWaitingOn(snapshot: Snapshot, taskId: string, context: ChangeContext): Snapshot {
  return changeTask(snapshot, taskId, (task) => {
    if (!task.waitingOn) return task;
    const { waitingOn, ...rest } = task;
    return { ...rest, lastActivityAt: context.now, history: [{ at: context.now, text: t.followUp.history.unblocked(waitingOn.who) }, ...task.history] };
  });
}

/** A pessoa copiou a cobrança: fica anotado quando, para a Sala dizer "cobrado há 2 dias". */
export function nudgeCopied(snapshot: Snapshot, taskId: string, context: ChangeContext): Snapshot {
  return changeTask(snapshot, taskId, (task) =>
    task.waitingOn
      ? { ...task, waitingOn: { ...task.waitingOn, nudgedAt: context.now }, history: [{ at: context.now, text: t.followUp.history.nudged(task.waitingOn.who) }, ...task.history] }
      : task,
  );
}

/** O card vigiado, como está agora no Azure. */
export interface CardRead {
  title: string;
  state: string;
  category: CardCategory;
  assignedTo?: string;
}

/**
 * O card que a tarefa espera foi lido de novo. Quando o estado mudou, fica
 * anotado que ele andou (de qual para qual), até a pessoa dizer "Entendi".
 * Um card que foi e voltou entre leituras conta só a última mudança.
 */
export function watchedCardRead(snapshot: Snapshot, taskId: string, read: CardRead, context: ChangeContext): Snapshot {
  return changeTask(snapshot, taskId, (task) => {
    const card = task.waitingOn?.card;
    if (!task.waitingOn || !card) return task;
    const moved = read.state !== card.state;
    const { problem: _problem, ...kept } = card;
    const next: WatchedCard = {
      ...kept,
      title: read.title || card.title,
      state: read.state,
      category: read.category,
      ...(read.assignedTo ? { assignedTo: read.assignedTo } : {}),
      checkedAt: context.now,
      ...(moved ? { moved: { from: card.moved?.from ?? card.state, to: read.state, at: context.now } } : {}),
    };
    if (moved && next.moved && next.moved.from === next.moved.to) delete next.moved;
    const history = moved ? [{ at: context.now, text: t.followUp.history.cardMoved(card.id, card.state, read.state) }, ...task.history] : task.history;
    return { ...task, waitingOn: { ...task.waitingOn, card: next }, history };
  });
}

/** A leitura do card vigiado não deu: fica dito na tarefa, e a próxima tenta de novo. */
export function watchedCardFailed(snapshot: Snapshot, taskId: string, problem: string, context: ChangeContext): Snapshot {
  return changeTask(snapshot, taskId, (task) => {
    const card = task.waitingOn?.card;
    return task.waitingOn && card ? { ...task, waitingOn: { ...task.waitingOn, card: { ...card, checkedAt: context.now, problem } } } : task;
  });
}

/** "Entendi": a pessoa viu que o card andou. */
export function seenWaitingMove(snapshot: Snapshot, taskId: string): Snapshot {
  return changeTask(snapshot, taskId, (task) => {
    const card = task.waitingOn?.card;
    if (!task.waitingOn || !card?.moved) return task;
    const { moved: _moved, ...rest } = card;
    return { ...task, waitingOn: { ...task.waitingOn, card: rest } };
  });
}

/** De quanto em quanto tempo um card vigiado é lido de novo. */
export const WATCH_EVERY_MS = 5 * 60_000;

/** As tarefas cujo card vigiado está na hora de ser lido de novo. */
export function cardsToWatch(snapshot: Pick<Snapshot, 'tasks'>, now: Date, everyMs = WATCH_EVERY_MS): Task[] {
  return snapshot.tasks.filter((task) => {
    const card = task.waitingOn?.card;
    if (!isOpen(task) || !card) return false;
    // Um card que já ficou pronto não muda mais: é a pessoa que destrava.
    if (card.category === 'completed' || card.category === 'removed') return false;
    return now.getTime() - Date.parse(card.checkedAt) >= everyMs;
  });
}

/** O card vigiado ficou pronto (ou foi removido): a tarefa pode seguir. */
export const watchedCardDone = (card: Pick<WatchedCard, 'category'> | undefined): boolean => card?.category === 'completed' || card?.category === 'resolved';

/* ---------------------------------------------------------------- cobrança */

const cardRef = (task: Pick<Task, 'cardId' | 'title'>): string => (task.cardId === undefined ? `"${task.title}"` : `#${task.cardId} (${task.title})`);

/**
 * O texto para cobrar quem a tarefa espera, pronto para colar no Teams. Curto,
 * educado, diz o que falta, desde quando e até quando a tarefa precisa.
 */
export function nudgeFor(task: Task, now: Date): string {
  const waiting = task.waitingOn;
  if (!waiting) return '';
  const first = waiting.who.split(/\s+/)[0] ?? waiting.who;
  const days = calendarDaysBetween(new Date(waiting.since), now);
  const due = daysLeft(task, now);
  return t.followUp.nudgeText({
    name: first,
    task: cardRef(task),
    what: waiting.what,
    card: waiting.card ? { id: waiting.card.id, title: waiting.card.title, state: waiting.card.state } : undefined,
    days,
    due: task.dueOn && due !== undefined ? { day: dayWord(task.dueOn, now), late: due < 0 } : undefined,
    again: waiting.nudgedAt !== undefined,
  });
}

/** O texto para avisar quem pediu que o prazo está perto ou passou: o que já andou e o que falta. */
export function headsUpFor(task: Task, now: Date): string {
  if (!task.requestedBy || !task.dueOn) return '';
  const first = task.requestedBy.split(/\s+/)[0] ?? task.requestedBy;
  const due = daysLeft(task, now) ?? 0;
  return t.followUp.headsUpText({
    name: first,
    task: cardRef(task),
    day: dayWord(task.dueOn, now),
    late: due < 0,
    stage: task.stage,
    waitingOn: task.waitingOn?.who,
  });
}

/** "hoje", "amanhã", "sexta (12/12)", "ontem", "terça (09/12)". */
export function dayWord(dueOn: string, now: Date): string {
  const days = calendarDaysBetween(now, parseLocalDate(dueOn));
  if (days === 0) return t.followUp.day.today;
  if (days === 1) return t.followUp.day.tomorrow;
  if (days === -1) return t.followUp.day.yesterday;
  const date = parseLocalDate(dueOn);
  const weekday = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][date.getDay()];
  return `${weekday} (${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')})`;
}

/* ------------------------------------------------- a lista da Sala */

/** Por que uma tarefa está na lista de "Parado e prazos". */
export type FollowUpReason =
  | { kind: 'card-moved'; cardId: number; from: string; to: string; done: boolean }
  | { kind: 'overdue'; days: number }
  | { kind: 'due-soon'; days: number; guessed: boolean }
  | { kind: 'waiting'; who: string; days: number; cardId?: number; nudgedDays?: number }
  | { kind: 'stalled'; days: number };

export interface FollowUp {
  task: Task;
  reasons: FollowUpReason[];
  /** Pode cobrar alguém: a tarefa espera uma pessoa ou um time. */
  canNudge: boolean;
  /** Pode avisar quem pediu: o prazo está perto ou passou, e se sabe quem pediu. */
  canHeadsUp: boolean;
}

/** Quantos dias antes do prazo a tarefa entra na lista. */
export const DUE_SOON_LIST_DAYS = 2;

const REASON_WEIGHT: Record<FollowUpReason['kind'], number> = { 'card-moved': 50, overdue: 40, 'due-soon': 30, waiting: 20, stalled: 10 };

/**
 * O que está parado ou com prazo perto, junto: os pedidos que vencem, as
 * tarefas travadas esperando alguém, os cards de outro time que andaram e o
 * que ninguém mexe há dias. O mais urgente primeiro.
 */
export function followUps(snapshot: Pick<Snapshot, 'tasks'>, now: Date, systemId: string | null = null): FollowUp[] {
  const tasks = workTasks(snapshot.tasks.filter((task) => isOpen(task) && (systemId === null || task.systemId === systemId)));
  const items: Array<FollowUp & { weight: number }> = [];
  for (const task of tasks) {
    const reasons: FollowUpReason[] = [];
    const card = task.waitingOn?.card;
    if (card?.moved) reasons.push({ kind: 'card-moved', cardId: card.id, from: card.moved.from, to: card.moved.to, done: watchedCardDone(card) });
    const due = daysLeft(task, now);
    if (due !== undefined && due < 0) reasons.push({ kind: 'overdue', days: -due });
    else if (due !== undefined && due <= DUE_SOON_LIST_DAYS) reasons.push({ kind: 'due-soon', days: due, guessed: task.dueGuessed === true });
    if (task.waitingOn) {
      reasons.push({
        kind: 'waiting',
        who: task.waitingOn.who,
        days: calendarDaysBetween(new Date(task.waitingOn.since), now),
        ...(card ? { cardId: card.id } : {}),
        ...(task.waitingOn.nudgedAt ? { nudgedDays: calendarDaysBetween(new Date(task.waitingOn.nudgedAt), now) } : {}),
      });
    } else if (task.stage === 'doing') {
      const idle = calendarDaysBetween(new Date(task.lastActivityAt), now);
      if (idle >= STALLED_AFTER_DAYS) reasons.push({ kind: 'stalled', days: idle });
    }
    if (reasons.length === 0) continue;
    const weight = Math.max(...reasons.map((reason) => REASON_WEIGHT[reason.kind])) + (due !== undefined && due < 0 ? Math.min(-due, 9) : 0);
    items.push({
      task,
      reasons,
      canNudge: task.waitingOn !== undefined,
      canHeadsUp: Boolean(task.requestedBy) && due !== undefined && due <= DUE_SOON_LIST_DAYS,
      weight,
    });
  }
  return items
    .sort((a, b) => b.weight - a.weight || (a.task.dueOn ?? '9999').localeCompare(b.task.dueOn ?? '9999') || a.task.title.localeCompare(b.task.title))
    .map(({ weight: _weight, ...item }) => item);
}
