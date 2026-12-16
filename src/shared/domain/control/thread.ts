import type { Settings, Task } from '../model';
import type { Snapshot } from '../snapshot';
import { workTasks } from '../tasks/card-tree';
import { daysToDue } from './room';
import { toLocalDateString } from '../../kernel/time';
import { ENVIRONMENT_ORDER } from '../model';
import { sessionsOfTask } from '../vscode/sessions';
import type { LinkedCodeSession } from '../vscode/sessions';

/**
 * "O fio": o que o Maestro guarda para a pessoa não depender da memória quando
 * troca de tarefa, é interrompida ou volta (o 12º levantamento, "uma coisa por
 * vez"). O próximo passo pequeno de cada tarefa, as tarefas deixadas para
 * atender outra (para voltar a elas), o que ela anotou para depois, as três
 * tarefas de hoje e quando a ordem delas pode mudar. Só regras: guardar,
 * a IA e a tela ficam com quem chama. Nada daqui escreve fora do app.
 */

/** Quantas tarefas deixadas para depois ficam guardadas para voltar. */
export const PARKED_MAX = 3;
/** Quantas anotações "para depois" ficam guardadas. */
export const LATER_MAX = 30;
/** Quantas tarefas o dia tem, no máximo. */
export const TODAY_SIZE = 3;
/** Depois de tanto tempo seguido na mesma tarefa, a pergunta "ainda é a mais importante?". */
export const STILL_ASK_MINUTES = 90;
/** Longe do computador por tanto tempo, a volta mostra onde a pessoa estava. */
export const AWAY_MINUTES = 20;
/** O aviso antes da reunião, em minutos. */
export const MEETING_HEADS_UP_MINUTES = 10;
/** Os horários padrão em que os avisos que não são urgentes chegam juntos. */
export const DEFAULT_NOTICE_TIMES: readonly string[] = ['11:00', '15:00'];
/** Os passos feitos guardados para o "Feito hoje". */
const DONE_KEEP = 40;
const STEP_MAX = 220;
const NOTE_MAX = 400;
const WHY_MAX = 200;

/** Por que a pessoa trocou de tarefa: as três primeiras guardam a anterior para voltar. */
export type SwitchWhy = 'priority' | 'urgent' | 'request' | 'stuck' | 'other';
export const SWITCH_WHYS: readonly SwitchWhy[] = ['priority', 'urgent', 'request', 'stuck', 'other'];
const KEEPS_PLACE: ReadonlySet<SwitchWhy> = new Set(['priority', 'urgent', 'request']);

/** O próximo passo pequeno de uma tarefa (até uns 15 minutos), começando por um verbo. */
export interface NextStepNote {
  text: string;
  at: string;
  by: 'ai' | 'me';
}

/** Uma tarefa deixada para atender outra: o Maestro oferece voltar. */
export interface ParkedTask {
  taskId: string;
  /** A tarefa que passou na frente. */
  forTaskId: string;
  why: SwitchWhy;
  at: string;
}

/** "Anotar para depois": uma ideia que chegou no meio de outra coisa. */
export interface LaterNote {
  id: string;
  text: string;
  at: string;
  /** A tarefa em que a pessoa estava quando anotou. */
  taskId?: string;
}

/** As tarefas de hoje, escolhidas pela pessoa (o Maestro só sugere). */
export interface TodayPlan {
  /** O dia, "AAAA-MM-DD", no relógio do computador. */
  day: string;
  taskIds: string[];
  /** "Se o dia for difícil, só esta": o plano mínimo. */
  minimal?: string;
  at: string;
  /** "Hoje não": a pergunta não volta no mesmo dia. */
  skipped?: boolean;
  /** Por que cada uma entrou, numa frase (a IA diz o que atacar e entregar). */
  why?: Record<string, string>;
  /** O dia numa frase, quando a IA escolheu. */
  headline?: string;
}

/** A sugestão das de hoje: pela IA (sessões do VS Code, commits, cards) ou pelas regras. */
export interface TodaySuggestion {
  taskIds: string[];
  minimal?: string;
  why: Record<string, string>;
  headline?: string;
  by: 'ai' | 'rules';
}

/** Um passo pequeno que a pessoa marcou como feito. */
export interface StepDone {
  taskId: string;
  text: string;
  at: string;
}

export interface FocusThread {
  steps?: Record<string, NextStepNote>;
  parked?: ParkedTask[];
  later?: LaterNote[];
  today?: TodayPlan;
  /** "Manter a ordem": as mudanças que a pessoa recusou hoje, `dia:tarefa`. */
  kept?: string[];
  /** A última vez que a pessoa disse "continuar" na pergunta do hiperfoco. */
  still?: { taskId: string; at: string };
  /** Os passos feitos, os mais novos primeiro. */
  done?: StepDone[];
}

/* ------------------------------------------------------------------ ajustes */

/** "Uma coisa por vez": ligado, a não ser que a pessoa desligue. */
export function oneThingOn(settings: Pick<Settings, 'oneThing'>): boolean {
  return settings.oneThing !== false;
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Os horários dos avisos juntos, válidos e em ordem. Sem nenhum escolhido, os de fábrica. */
export function noticeTimesOf(settings: Pick<Settings, 'noticeTimes'>): string[] {
  const given = (settings.noticeTimes ?? []).filter((time) => CLOCK.test(time));
  return [...new Set(given.length > 0 ? given : DEFAULT_NOTICE_TIMES)].sort();
}

/** Os horários que a pessoa digitou, conferidos para guardar: até quatro. */
export function readNoticeTimes(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const times = [...new Set(value.filter((time): time is string => typeof time === 'string' && CLOCK.test(time)))].sort().slice(0, 4);
  return times.length > 0 ? times : undefined;
}

const at = (clock: string, now: Date): Date => {
  const [hour = 0, minute = 0] = clock.split(':').map(Number);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute);
};

/** O horário de avisos mais recente que já passou hoje, se algum passou. */
export function lastNoticeTime(settings: Pick<Settings, 'noticeTimes'>, now: Date): Date | undefined {
  const passed = noticeTimesOf(settings)
    .map((time) => at(time, now))
    .filter((when) => when.getTime() <= now.getTime());
  return passed.at(-1);
}

/** O próximo horário de avisos, hoje ou amanhã. */
export function nextNoticeTime(settings: Pick<Settings, 'noticeTimes'>, now: Date): Date {
  const times = noticeTimesOf(settings);
  const today = times.map((time) => at(time, now)).find((when) => when.getTime() > now.getTime());
  if (today) return today;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return at(times[0]!, tomorrow);
}

/* ------------------------------------------------------------------ leitura */

const threadOf = (snapshot: Pick<Snapshot, 'thread'>): FocusThread => snapshot.thread ?? {};
const withThread = (snapshot: Snapshot, change: (thread: FocusThread) => FocusThread): Snapshot => ({ ...snapshot, thread: change(threadOf(snapshot)) });
const dayOf = (now: Date): string => toLocalDateString(now);
const clip = (text: string, max: number): string => text.replace(/\s+/g, ' ').trim().slice(0, max);

const isOpen = (task: Task): boolean => task.stage !== 'done' && task.card?.category !== 'completed' && task.card?.category !== 'removed';

/** As tarefas de trabalho ainda abertas (sem os cards que só agrupam outros). */
export function openWork(snapshot: Pick<Snapshot, 'tasks'>): Task[] {
  return workTasks(snapshot.tasks).filter(isOpen);
}

const taskOf = (snapshot: Pick<Snapshot, 'tasks'>, taskId: string): Task | undefined => snapshot.tasks.find((task) => task.id === taskId);

/** A tarefa atual, quando ainda está aberta. */
export function currentTask(snapshot: Pick<Snapshot, 'tasks' | 'focus'>): Task | undefined {
  const task = snapshot.focus ? taskOf(snapshot, snapshot.focus.taskId) : undefined;
  return task && isOpen(task) ? task : undefined;
}

/* ------------------------------------------------------------ próximo passo */

export function stepOf(snapshot: Pick<Snapshot, 'thread'>, taskId: string): NextStepNote | undefined {
  return threadOf(snapshot).steps?.[taskId];
}

/** Guarda o próximo passo (vazio tira). */
export function withStep(snapshot: Snapshot, taskId: string, text: string, by: NextStepNote['by'], now: string): Snapshot {
  const said = clip(text, STEP_MAX);
  return withThread(snapshot, (thread) => {
    const steps = { ...(thread.steps ?? {}) };
    if (said) steps[taskId] = { text: said, at: now, by };
    else delete steps[taskId];
    return { ...thread, steps };
  });
}

/** "Feito": o passo vai para o "Feito hoje" e sai da tarefa (o próximo vem a seguir). */
export function finishStep(snapshot: Snapshot, taskId: string, now: string): Snapshot {
  const step = stepOf(snapshot, taskId);
  if (!step) return snapshot;
  return withThread(snapshot, (thread) => {
    const steps = { ...(thread.steps ?? {}) };
    delete steps[taskId];
    return { ...thread, steps, done: [{ taskId, text: step.text, at: now }, ...(thread.done ?? [])].slice(0, DONE_KEEP) };
  });
}

/* ------------------------------------------------------- trocar e voltar */

export interface SwitchInput {
  /** A tarefa de que a pessoa sai. */
  from: string;
  /** Para onde ela vai; ausente quando só guarda o fio (antes de uma reunião). */
  to?: string;
  why?: SwitchWhy;
  note?: string;
  step?: string;
}

/**
 * Trocar de tarefa com o fio guardado: o próximo passo da que fica, e, quando
 * a troca foi por prioridade, urgência ou pedido, ela entra na lista para
 * voltar. O "onde parei" é gravado por quem chama, como sempre foi.
 */
export function switchThread(snapshot: Snapshot, input: SwitchInput, now: string): Snapshot {
  let next = input.step !== undefined ? withStep(snapshot, input.from, input.step, 'me', now) : snapshot;
  const keeps = input.to !== undefined && input.to !== input.from && input.why !== undefined && KEEPS_PLACE.has(input.why);
  next = withThread(next, (thread) => {
    // Quem volta para uma tarefa a tira da lista de voltar.
    const others = (thread.parked ?? []).filter((each) => each.taskId !== input.to && each.taskId !== input.from);
    const parked = keeps ? [{ taskId: input.from, forTaskId: input.to!, why: input.why!, at: now }, ...others] : others;
    return { ...thread, parked: parked.slice(0, PARKED_MAX) };
  });
  return next;
}

/** As tarefas deixadas para atender outra, ainda abertas e que não são a atual, as mais novas primeiro. */
export function parkedNow(snapshot: Pick<Snapshot, 'thread' | 'tasks' | 'focus'>): Array<{ parked: ParkedTask; task: Task; forTask?: Task; forDone: boolean }> {
  return (threadOf(snapshot).parked ?? []).flatMap((parked) => {
    const task = taskOf(snapshot, parked.taskId);
    if (!task || !isOpen(task) || snapshot.focus?.taskId === parked.taskId) return [];
    const forTask = taskOf(snapshot, parked.forTaskId);
    return [{ parked, task, ...(forTask ? { forTask } : {}), forDone: !forTask || !isOpen(forTask) }];
  });
}

/** Tira uma tarefa da lista de voltar ("Voltar" ou "Não vou voltar"). */
export function unpark(snapshot: Snapshot, taskId: string): Snapshot {
  return withThread(snapshot, (thread) => ({ ...thread, parked: (thread.parked ?? []).filter((each) => each.taskId !== taskId) }));
}

/**
 * Trocar para `to` pede o modal "Antes de trocar": a pessoa está numa tarefa
 * começada (em andamento), que não é a de destino.
 */
export function asksBeforeSwitch(snapshot: Pick<Snapshot, 'tasks' | 'focus'>, to: string): boolean {
  const current = currentTask(snapshot);
  return Boolean(current && current.id !== to && current.stage === 'doing');
}

/* ---------------------------------------------------------- para depois */

export function laterNotes(snapshot: Pick<Snapshot, 'thread'>): LaterNote[] {
  return threadOf(snapshot).later ?? [];
}

export function addLater(snapshot: Snapshot, text: string, now: string, taskId?: string): Snapshot {
  const said = clip(text, NOTE_MAX);
  if (!said) return snapshot;
  const note: LaterNote = { id: `later-${Date.parse(now).toString(36)}-${Math.random().toString(36).slice(2, 6)}`, text: said, at: now, ...(taskId ? { taskId } : {}) };
  return withThread(snapshot, (thread) => ({ ...thread, later: [note, ...(thread.later ?? [])].slice(0, LATER_MAX) }));
}

export function dropLater(snapshot: Snapshot, id: string): Snapshot {
  return withThread(snapshot, (thread) => ({ ...thread, later: (thread.later ?? []).filter((note) => note.id !== id) }));
}

/* --------------------------------------------------------------- hoje */

export type TodayReason = 'current' | 'urgent' | 'overdue' | 'due-today' | 'release-today' | 'in-session' | 'due-soon' | 'doing' | 'waiting-me' | 'todo';

/** Mexida no VS Code (sessão do Copilot ou commit) há tão pouco tempo conta como "você está nela". */
export const ACTIVE_HOURS = 36;

/** Por que uma tarefa pesa hoje, e quanto. A pessoa vê o motivo; o número só ordena. */
export function todayReason(snapshot: Pick<Snapshot, 'focus' | 'codeSessions'>, task: Task, now: Date): { reason: TodayReason; weight: number } {
  if (snapshot.focus?.taskId === task.id) return { reason: 'current', weight: 100 };
  if (task.priority === 1) return { reason: 'urgent', weight: 90 };
  const due = daysToDue(task, now);
  if (due !== undefined && due < 0) return { reason: 'overdue', weight: 85 };
  if (due === 0) return { reason: 'due-today', weight: 80 };
  const today = dayOf(now);
  if (ENVIRONMENT_ORDER.some((environment) => task.promotions[environment]?.scheduledFor && dayOf(new Date(task.promotions[environment].scheduledFor!)) === today)) {
    return { reason: 'release-today', weight: 75 };
  }
  if (recentSessions(snapshot, task, now).length > 0) return { reason: 'in-session', weight: 70 };
  if (due !== undefined && due <= 2) return { reason: 'due-soon', weight: 60 };
  if (task.stage === 'doing') return { reason: 'doing', weight: 40 };
  if (task.stage !== 'todo') return { reason: 'waiting-me', weight: 30 };
  return { reason: 'todo', weight: 10 };
}

/** O que pesa a ponto de mudar a ordem do dia sozinho, se a pessoa aceitar. */
const PRESSING: ReadonlySet<TodayReason> = new Set(['urgent', 'overdue', 'due-today', 'release-today']);

/** As tarefas abertas na ordem que o Maestro sugere para hoje, com o motivo. */
export function rankToday(snapshot: Pick<Snapshot, 'tasks' | 'focus' | 'codeSessions'>, now: Date): Array<{ task: Task; reason: TodayReason }> {
  return openWork(snapshot)
    .filter((task) => !task.waitingOn)
    .map((task) => ({ task, ...todayReason(snapshot, task, now) }))
    .sort((a, b) => b.weight - a.weight || Date.parse(b.task.lastActivityAt) - Date.parse(a.task.lastActivityAt))
    .map(({ task, reason }) => ({ task, reason }));
}

/** A sugestão do Maestro: até três tarefas, e a primeira como plano mínimo. */
export function suggestToday(snapshot: Pick<Snapshot, 'tasks' | 'focus' | 'codeSessions'>, now: Date): { taskIds: string[]; minimal?: string } {
  const taskIds = rankToday(snapshot, now)
    .slice(0, TODAY_SIZE)
    .map(({ task }) => task.id);
  return taskIds.length > 0 ? { taskIds, minimal: taskIds[0] } : { taskIds };
}

/** O plano de hoje, se a pessoa escolheu (e não pulou) hoje. */
export function todayPlan(snapshot: Pick<Snapshot, 'thread'>, now: Date): TodayPlan | undefined {
  const plan = threadOf(snapshot).today;
  return plan && plan.day === dayOf(now) && !plan.skipped ? plan : undefined;
}

/** Pergunta "as 3 de hoje" quando o dia ainda não foi escolhido nem pulado, e há o que escolher. */
export function shouldAskToday(snapshot: Pick<Snapshot, 'thread' | 'tasks' | 'settings'>, now: Date): boolean {
  if (!oneThingOn(snapshot.settings)) return false;
  if (threadOf(snapshot).today?.day === dayOf(now)) return false;
  return openWork(snapshot).length > TODAY_SIZE;
}

export function chooseToday(snapshot: Snapshot, taskIds: readonly string[], minimal: string | undefined, now: Date, said: { why?: Record<string, string>; headline?: string } = {}): Snapshot {
  const known = new Set(openWork(snapshot).map((task) => task.id));
  const ids = [...new Set(taskIds)].filter((id) => known.has(id)).slice(0, TODAY_SIZE);
  const why = Object.fromEntries(ids.flatMap((id) => (said.why?.[id] ? [[id, clip(said.why[id], WHY_MAX)]] : [])));
  const headline = said.headline ? clip(said.headline, WHY_MAX) : '';
  const plan: TodayPlan = {
    day: dayOf(now),
    taskIds: ids,
    at: now.toISOString(),
    ...(minimal && ids.includes(minimal) ? { minimal } : {}),
    ...(Object.keys(why).length > 0 ? { why } : {}),
    ...(headline ? { headline } : {}),
  };
  return withThread(snapshot, (thread) => ({ ...thread, today: plan }));
}

export function skipToday(snapshot: Snapshot, now: Date): Snapshot {
  return withThread(snapshot, (thread) => ({ ...thread, today: { day: dayOf(now), taskIds: [], at: now.toISOString(), skipped: true } }));
}

/** As sessões do VS Code (e os commits nelas) desta tarefa nas últimas horas, as mais novas primeiro. */
export function recentSessions(snapshot: Pick<Snapshot, 'codeSessions'>, task: Pick<Task, 'id' | 'cardId'>, now: Date): LinkedCodeSession[] {
  const since = now.getTime() - ACTIVE_HOURS * 3_600_000;
  return sessionsOfTask(snapshot.codeSessions, task).filter((session) => Date.parse(session.lastAt) >= since || session.commits.some((commit) => Date.parse(commit.at) >= since));
}

/** O que vai para a IA escolher as de hoje: só fatos curtos de cada tarefa aberta, nenhum código. */
export interface TodayCandidate {
  id: string;
  title: string;
  type?: string;
  stage: Task['stage'];
  reason: TodayReason;
  urgent: boolean;
  /** Dias até o prazo (negativo: já passou). */
  dueInDays?: number;
  stopped?: string;
  /** As sessões recentes do VS Code: o título, os primeiros pedidos e os commits. */
  sessions: Array<{ title: string; hoursAgo: number; turns: number; prompts: string[]; commits: string[] }>;
}

/** As candidatas das de hoje, na ordem das regras (no máximo `max`). */
export function todayCandidates(snapshot: Pick<Snapshot, 'tasks' | 'focus' | 'codeSessions'>, now: Date, max = 15): TodayCandidate[] {
  return rankToday(snapshot, now)
    .slice(0, max)
    .map(({ task, reason }) => {
      const due = daysToDue(task, now);
      return {
        id: task.id,
        title: task.cardId === undefined ? task.title : `#${task.cardId} ${task.title}`,
        ...(task.cardType ? { type: task.cardType } : {}),
        stage: task.stage,
        reason,
        urgent: task.priority === 1,
        ...(due !== undefined ? { dueInDays: due } : {}),
        ...(task.stoppedAt?.note ? { stopped: task.stoppedAt.note } : {}),
        sessions: recentSessions(snapshot, task, now)
          .slice(0, 3)
          .map((session) => ({
            title: session.title,
            hoursAgo: Math.max(0, Math.round((now.getTime() - Date.parse(session.lastAt)) / 3_600_000)),
            turns: session.turns,
            prompts: session.prompts.slice(0, 2),
            commits: session.commits.slice(0, 5).map((commit) => commit.subject),
          })),
      };
    });
}

/** A escolha das regras, com o motivo de cada uma em palavras. */
export function rulesToday(snapshot: Pick<Snapshot, 'tasks' | 'focus' | 'codeSessions'>, now: Date, reasonText: (reason: TodayReason) => string): TodaySuggestion {
  const ranked = rankToday(snapshot, now).slice(0, TODAY_SIZE);
  const taskIds = ranked.map(({ task }) => task.id);
  return { taskIds, ...(taskIds[0] ? { minimal: taskIds[0] } : {}), why: Object.fromEntries(ranked.map(({ task, reason }) => [task.id, reasonText(reason)])), by: 'rules' };
}

/** A resposta da IA só vale para tarefas abertas que ela recebeu; o resto sai. */
export function readTodayAnswer(answer: { picks: Array<{ id: string; why: string }>; minimal?: string; headline?: string } | null, candidates: readonly TodayCandidate[]): TodaySuggestion | null {
  if (!answer) return null;
  const known = new Set(candidates.map((candidate) => candidate.id));
  const picks = answer.picks.filter((pick, index, all) => known.has(pick.id) && all.findIndex((other) => other.id === pick.id) === index).slice(0, TODAY_SIZE);
  if (picks.length === 0) return null;
  const taskIds = picks.map((pick) => pick.id);
  return {
    taskIds,
    minimal: answer.minimal && taskIds.includes(answer.minimal) ? answer.minimal : taskIds[0]!,
    why: Object.fromEntries(picks.map((pick) => [pick.id, clip(pick.why, WHY_MAX)])),
    ...(answer.headline ? { headline: clip(answer.headline, WHY_MAX) } : {}),
    by: 'ai',
  };
}

/** As tarefas de hoje ainda abertas, na ordem escolhida, e quantas ficaram guardadas fora delas. */
export function todayList(snapshot: Pick<Snapshot, 'thread' | 'tasks'>, now: Date): { tasks: Task[]; minimal?: string; rest: number; why: Record<string, string>; headline?: string } | undefined {
  const plan = todayPlan(snapshot, now);
  if (!plan) return undefined;
  const tasks = plan.taskIds.flatMap((id) => {
    const task = taskOf(snapshot, id);
    return task && isOpen(task) ? [task] : [];
  });
  const inPlan = new Set(tasks.map((task) => task.id));
  return {
    tasks,
    ...(plan.minimal && inPlan.has(plan.minimal) ? { minimal: plan.minimal } : {}),
    rest: openWork(snapshot).filter((task) => !inPlan.has(task.id)).length,
    why: plan.why ?? {},
    ...(plan.headline ? { headline: plan.headline } : {}),
  };
}

/**
 * "A ordem mudou": uma tarefa fora das de hoje passou a pesar (ficou urgente,
 * venceu, tem Subida hoje). A lista não se mexe sozinha: a pessoa aceita ou
 * mantém. Uma por vez, a que mais pesa.
 */
export function orderChange(snapshot: Pick<Snapshot, 'thread' | 'tasks' | 'focus' | 'codeSessions'>, now: Date): { task: Task; reason: TodayReason } | undefined {
  const plan = todayPlan(snapshot, now);
  if (!plan) return undefined;
  const inPlan = new Set(plan.taskIds);
  const kept = new Set(threadOf(snapshot).kept ?? []);
  const day = dayOf(now);
  return rankToday(snapshot, now).find(({ task, reason }) => PRESSING.has(reason) && !inPlan.has(task.id) && !kept.has(`${day}:${task.id}`));
}

/** Aceitar a nova ordem: a tarefa entra em primeiro; a última sai para o resto. */
export function acceptOrderChange(snapshot: Snapshot, taskId: string, now: Date): Snapshot {
  const plan = todayPlan(snapshot, now);
  if (!plan) return snapshot;
  const taskIds = [taskId, ...plan.taskIds.filter((id) => id !== taskId)].slice(0, TODAY_SIZE);
  return withThread(snapshot, (thread) => ({ ...thread, today: { ...plan, taskIds, ...(plan.minimal && taskIds.includes(plan.minimal) ? {} : { minimal: taskId }) } }));
}

/** Manter a ordem: a mesma mudança não volta hoje. */
export function keepOrder(snapshot: Snapshot, taskId: string, now: Date): Snapshot {
  const key = `${dayOf(now)}:${taskId}`;
  return withThread(snapshot, (thread) => ({ ...thread, kept: [key, ...(thread.kept ?? []).filter((each) => each !== key)].slice(0, 50) }));
}

/* ------------------------------------------------------------- hiperfoco */

/** Minutos seguidos na tarefa atual, desde que ela virou a atual (ou desde o último "continuar"). */
export function minutesOnTask(snapshot: Pick<Snapshot, 'thread' | 'focus'>, now: Date): number {
  const focus = snapshot.focus;
  if (!focus) return 0;
  const still = threadOf(snapshot).still;
  const since = Math.max(Date.parse(focus.since), still?.taskId === focus.taskId ? Date.parse(still.at) : 0);
  return Math.max(0, Math.floor((now.getTime() - since) / 60_000));
}

/** "Ainda é a mais importante?": depois de 90 minutos seguidos, com "Uma coisa por vez" ligado. */
export function shouldAskStill(snapshot: Pick<Snapshot, 'thread' | 'focus' | 'tasks' | 'settings'>, now: Date): boolean {
  if (!oneThingOn(snapshot.settings) || !currentTask(snapshot)) return false;
  return minutesOnTask(snapshot, now) >= STILL_ASK_MINUTES;
}

export function stillOn(snapshot: Snapshot, taskId: string, now: string): Snapshot {
  return withThread(snapshot, (thread) => ({ ...thread, still: { taskId, at: now } }));
}

/* ------------------------------------------------------------ feito hoje */

/** O que a pessoa fez hoje, sem pedir nada a ela: passos marcados e tarefas que chegaram ao fim. */
export function doneToday(snapshot: Pick<Snapshot, 'thread' | 'tasks' | 'flowLog'>, now: Date): { steps: StepDone[]; tasks: Task[] } {
  const day = dayOf(now);
  const steps = (threadOf(snapshot).done ?? []).filter((step) => dayOf(new Date(step.at)) === day);
  const finished = new Set((snapshot.flowLog ?? []).filter((mark) => mark.step === 'done' && dayOf(new Date(mark.at)) === day).map((mark) => mark.taskId));
  return { steps, tasks: snapshot.tasks.filter((task) => finished.has(task.id)) };
}

/* -------------------------------------------------------------- guardar */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const str = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value : undefined);

/** O fio como foi gravado; o que não serve fica de fora. Tarefas que sumiram saem. */
export function readThread(value: unknown, taskIds: ReadonlySet<string>): FocusThread | undefined {
  if (!isRecord(value)) return undefined;
  const steps: Record<string, NextStepNote> = {};
  if (isRecord(value['steps'])) {
    for (const [taskId, step] of Object.entries(value['steps'])) {
      if (!taskIds.has(taskId) || !isRecord(step) || !str(step['text']) || !str(step['at'])) continue;
      steps[taskId] = { text: clip(step['text'] as string, STEP_MAX), at: step['at'] as string, by: step['by'] === 'ai' ? 'ai' : 'me' };
    }
  }
  const list = (raw: unknown): Record<string, unknown>[] => (Array.isArray(raw) ? raw.filter(isRecord) : []);
  const parked = list(value['parked'])
    .filter((each) => str(each['taskId']) && taskIds.has(each['taskId'] as string) && str(each['forTaskId']) && str(each['at']))
    .map((each): ParkedTask => ({ taskId: each['taskId'] as string, forTaskId: each['forTaskId'] as string, why: SWITCH_WHYS.find((why) => why === each['why']) ?? 'other', at: each['at'] as string }))
    .slice(0, PARKED_MAX);
  const later = list(value['later'])
    .filter((each) => str(each['id']) && str(each['text']) && str(each['at']))
    .map((each): LaterNote => ({ id: each['id'] as string, text: clip(each['text'] as string, NOTE_MAX), at: each['at'] as string, ...(str(each['taskId']) ? { taskId: each['taskId'] as string } : {}) }))
    .slice(0, LATER_MAX);
  const rawToday = value['today'];
  const today: TodayPlan | undefined =
    isRecord(rawToday) && str(rawToday['day']) && Array.isArray(rawToday['taskIds'])
      ? {
          day: rawToday['day'] as string,
          taskIds: rawToday['taskIds'].filter((id): id is string => typeof id === 'string' && taskIds.has(id)).slice(0, TODAY_SIZE),
          at: str(rawToday['at']) ?? new Date(0).toISOString(),
          ...(str(rawToday['minimal']) && taskIds.has(rawToday['minimal'] as string) ? { minimal: rawToday['minimal'] as string } : {}),
          ...(rawToday['skipped'] === true ? { skipped: true } : {}),
          ...(isRecord(rawToday['why'])
            ? { why: Object.fromEntries(Object.entries(rawToday['why']).flatMap(([id, why]) => (taskIds.has(id) && str(why) ? [[id, clip(why as string, WHY_MAX)]] : []))) }
            : {}),
          ...(str(rawToday['headline']) ? { headline: clip(rawToday['headline'] as string, WHY_MAX) } : {}),
        }
      : undefined;
  const kept = Array.isArray(value['kept']) ? value['kept'].filter((key): key is string => typeof key === 'string').slice(0, 50) : [];
  const rawStill = value['still'];
  const still = isRecord(rawStill) && str(rawStill['taskId']) && str(rawStill['at']) ? { taskId: rawStill['taskId'] as string, at: rawStill['at'] as string } : undefined;
  const done = list(value['done'])
    .filter((each) => str(each['taskId']) && str(each['text']) && str(each['at']))
    .map((each): StepDone => ({ taskId: each['taskId'] as string, text: clip(each['text'] as string, STEP_MAX), at: each['at'] as string }))
    .slice(0, DONE_KEEP);
  const thread: FocusThread = {
    ...(Object.keys(steps).length > 0 ? { steps } : {}),
    ...(parked.length > 0 ? { parked } : {}),
    ...(later.length > 0 ? { later } : {}),
    ...(today ? { today } : {}),
    ...(kept.length > 0 ? { kept } : {}),
    ...(still ? { still } : {}),
    ...(done.length > 0 ? { done } : {}),
  };
  return Object.keys(thread).length > 0 ? thread : undefined;
}
