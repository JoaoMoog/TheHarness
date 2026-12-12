import type { Snapshot } from '../snapshot';
import type { Settings, Task } from '../model';
import { ENVIRONMENT_ORDER } from '../model';
import { parseLocalDate, toLocalDateString } from '../../kernel/time';
import { dayLogSettingsOf } from '../checkin/day-log';
import { daysBetween, workWindow } from './work-log';

/**
 * "Onde o trabalho espera": por onde cada tarefa passou, quanto tempo ficou em
 * cada etapa e quanto disso foi espera (revisão, homologação, a próxima subida,
 * outra pessoa). Sem cronômetro: cada vez que a etapa de uma tarefa muda, o app
 * anota uma marca (`FlowMark`), e o tempo é a distância entre as marcas.
 *
 * O tempo conta só no horário de trabalho dos Ajustes, nos dias de trabalho do
 * lembrete do dia: um PR aberto na sexta e aprovado na segunda esperou umas
 * poucas horas úteis, não três dias.
 */

/** As etapas de uma tarefa, do jeito que o tempo é contado. */
export type FlowStep =
  /** Ainda não começou. */
  | 'queue'
  /** A pessoa (ou o agente) está programando. */
  | 'coding'
  /** O pull request espera revisão e aprovação. */
  | 'review'
  /** Voltou: a revisão pediu mudança, a pipeline falhou, o cliente reprovou. */
  | 'fixing'
  /** Travada esperando outra pessoa ou outro time ("Esperando alguém"). */
  | 'blocked'
  /** A pipeline está rodando ou na fila do Azure. */
  | 'pipeline'
  /** Na homologação, esperando o cliente testar e aprovar. */
  | 'homolog'
  /** Pronta, esperando a próxima subida (para a homologação ou para produção). */
  | 'release'
  | 'done';

/** Trabalho, espera, máquina ou nada ainda. */
export type FlowKind = 'backlog' | 'work' | 'wait' | 'machine' | 'done';

export const FLOW_STEPS: readonly FlowStep[] = ['queue', 'coding', 'review', 'fixing', 'blocked', 'pipeline', 'homolog', 'release', 'done'];
/** As esperas entre as etapas: onde quase sempre está o ganho. */
export const WAIT_STEPS: readonly FlowStep[] = ['review', 'homolog', 'release', 'blocked'];

export const FLOW_KIND: Readonly<Record<FlowStep, FlowKind>> = {
  queue: 'backlog',
  coding: 'work',
  fixing: 'work',
  review: 'wait',
  homolog: 'wait',
  release: 'wait',
  blocked: 'wait',
  pipeline: 'machine',
  done: 'done',
};

/** Uma marca: a partir de `at`, a tarefa estava nesta etapa. */
export interface FlowMark {
  taskId: string;
  step: FlowStep;
  at: string;
}

/** As marcas guardadas: as dos últimos meses (a última de cada tarefa fica sempre). */
export const FLOW_LOG_DAYS = 120;

const isDone = (task: Task): boolean => task.stage === 'done' || task.card?.category === 'completed' || task.card?.category === 'removed';

/** Em que etapa a tarefa está agora, pelo que o app sabe dela. */
export function flowStepOf(task: Task): FlowStep {
  if (isDone(task)) return 'done';
  if (task.waitingOn) return 'blocked';
  if (task.stage === 'todo') return 'queue';
  if (task.review.status === 'changes-requested' || task.clientValidation === 'rejected') return 'fixing';
  // Cada ambiente diz uma etapa; vale a que mais segura a tarefa (uma subida agendada
  // para produção não conta enquanto o cliente ainda testa na homologação).
  const found = new Set<FlowStep>();
  for (const environment of ENVIRONMENT_ORDER) {
    const { status } = task.promotions[environment];
    if (status === 'review-blocked' || status === 'pipeline-failed') found.add('fixing');
    else if (status === 'reviewing' || status === 'pr-open') found.add('review');
    else if (status === 'waiting-pipeline' || status === 'pipeline-running') found.add('pipeline');
    else if (status === 'scheduled') found.add('release');
    else if (status === 'live') {
      if (environment === 'prod') return 'done';
      found.add(environment === 'hml' && task.clientValidation !== 'approved' ? 'homolog' : 'release');
    }
  }
  const held = (['fixing', 'review', 'pipeline', 'homolog', 'release'] as const).find((step) => found.has(step));
  if (held) return held;
  if (task.stage === 'homologation') return 'homolog';
  if (task.stage === 'ready') return 'release';
  return 'coding';
}

/**
 * Anota as tarefas que mudaram de etapa entre `before` e `next` (e as novas).
 * As marcas antigas saem, menos a última de cada tarefa que ainda existe.
 */
export function withFlowLog(before: Snapshot, next: Snapshot, now: string): Snapshot {
  if (before.tasks === next.tasks && before.flowLog) return next;
  const log = next.flowLog ?? [];
  const last = new Map<string, FlowStep>();
  for (const mark of log) last.set(mark.taskId, mark.step);
  const added: FlowMark[] = [];
  for (const task of next.tasks) {
    const step = flowStepOf(task);
    if (last.get(task.id) === step) continue;
    // A primeira marca de uma tarefa que o app já conhecia antes do registro começa agora; uma nova, desde que chegou.
    const known = last.has(task.id) || before.tasks.some((each) => each.id === task.id);
    const arrived = task.card?.arrivedAt;
    added.push({ taskId: task.id, step, at: !known && arrived && arrived < now ? arrived : now });
  }
  if (added.length === 0) return next;
  return { ...next, flowLog: trimFlowLog([...log, ...added], next.tasks, now) };
}

/** Tira as marcas velhas; a última de cada tarefa que existe fica, para o tempo dela continuar contando. */
export function trimFlowLog(log: readonly FlowMark[], tasks: readonly Pick<Task, 'id'>[], now: string): FlowMark[] {
  const oldest = Date.parse(now) - FLOW_LOG_DAYS * 86_400_000;
  const alive = new Set(tasks.map((task) => task.id));
  const lastIndex = new Map<string, number>();
  log.forEach((mark, index) => lastIndex.set(mark.taskId, index));
  return log.filter((mark, index) => alive.has(mark.taskId) && (Date.parse(mark.at) >= oldest || lastIndex.get(mark.taskId) === index));
}

/* ------------------------------------------------------- entregue, e quando */

/**
 * Quando a tarefa foi entregue: quando chegou em produção; sem isso, quando
 * entrou em "feita" no registro de etapas; sem registro, a última atividade de
 * uma tarefa feita. Ausente numa tarefa que não terminou.
 */
export function deliveredAt(task: Task, flowLog: readonly FlowMark[] = []): string | undefined {
  const prod = task.promotions.prod;
  if (prod.status === 'live' && prod.updatedAt) return prod.updatedAt;
  if (!isDone(task) && prod.status !== 'live') return undefined;
  const done = [...flowLog].reverse().find((mark) => mark.taskId === task.id && mark.step === 'done');
  return done?.at ?? task.lastActivityAt;
}

/** As tarefas entregues entre `from` (inclusive) e `to` (exclusive), ISO. */
export function deliveredIn(tasks: readonly Task[], from: string, to: string, flowLog: readonly FlowMark[] = []): Task[] {
  const start = Date.parse(from);
  const end = Date.parse(to);
  return tasks.filter((task) => {
    const at = deliveredAt(task, flowLog);
    const time = at ? Date.parse(at) : NaN;
    return Number.isFinite(time) && time >= start && time < end;
  });
}

/* ------------------------------------------------------------- horas úteis */

type Workdays = Pick<Settings, 'workday' | 'dayLog'>;

/** As horas úteis entre dois instantes: só no horário de trabalho, nos dias de trabalho. */
export function workHoursBetween(from: number, to: number, settings: Workdays): number {
  if (!(to > from)) return 0;
  const weekdays = new Set(dayLogSettingsOf(settings).weekdays);
  let total = 0;
  for (const day of daysBetween(toLocalDateString(new Date(from)), toLocalDateString(new Date(to)))) {
    if (!weekdays.has(parseLocalDate(day).getDay())) continue;
    const [start, end] = workWindow(day, settings.workday);
    const a = Math.max(from, start);
    const b = Math.min(to, end);
    if (b > a) total += b - a;
  }
  return total / 3_600_000;
}

/* ------------------------------------------------------------- os pedaços */

/** Um pedaço do caminho de uma tarefa: de `from` a `to`, numa etapa. */
export interface FlowSegment {
  taskId: string;
  step: FlowStep;
  from: number;
  to: number;
  /** As horas úteis dentro do período pedido. */
  hours: number;
  /** O pedaço ainda está aberto (é onde a tarefa está agora). */
  open: boolean;
}

/** Os pedaços de cada tarefa, cortados ao período `[from, to)`. */
export function flowSegments(log: readonly FlowMark[], settings: Workdays, from: number, to: number): FlowSegment[] {
  const byTask = new Map<string, FlowMark[]>();
  for (const mark of log) byTask.set(mark.taskId, [...(byTask.get(mark.taskId) ?? []), mark]);
  const segments: FlowSegment[] = [];
  for (const [taskId, marks] of byTask) {
    const sorted = [...marks].sort((a, b) => a.at.localeCompare(b.at));
    sorted.forEach((mark, index) => {
      if (mark.step === 'done') return;
      const start = Date.parse(mark.at);
      const nextMark = sorted[index + 1];
      const end = nextMark ? Date.parse(nextMark.at) : to;
      const a = Math.max(start, from);
      const b = Math.min(end, to);
      if (!(b > a)) return;
      segments.push({ taskId, step: mark.step, from: start, to: end, hours: workHoursBetween(a, b, settings), open: !nextMark });
    });
  }
  return segments;
}

/* ------------------------------------------------------------- o relatório */

export interface StepTotal {
  step: FlowStep;
  hours: number;
  /** Quantas tarefas passaram por esta etapa no período. */
  tasks: number;
}

/** Uma tarefa que esperou: em que etapa, há quanto tempo (em horas úteis). */
export interface Waiting {
  task: Task;
  step: FlowStep;
  hours: number;
  since: string;
}

export interface Bottleneck {
  step: FlowStep;
  hours: number;
  /** A fatia da espera toda que ficou nesta etapa, de 0 a 1. */
  share: number;
  /** As horas desta etapa no período anterior, para comparar. */
  before: number;
  /** As tarefas que mais esperaram aqui. */
  worst: Waiting[];
}

export interface FlowReport {
  from: string;
  to: string;
  /** Por etapa, sem "feita" e sem "na fila", na ordem do caminho. */
  steps: StepTotal[];
  work: number;
  wait: number;
  machine: number;
  /** A fatia do tempo (trabalho + espera + máquina) que foi espera, de 0 a 1. */
  waitShare: number;
  /** A mesma fatia no período anterior. */
  waitShareBefore?: number;
  bottleneck?: Bottleneck;
  /** O que está esperando agora, o que espera há mais tempo primeiro. */
  waitingNow: Waiting[];
  /** Entregues no período e, delas, do começo até a entrega em média (horas úteis) e quanto foi espera. */
  delivered: number;
  leadHours?: number;
  leadWaitShare?: number;
  /** Por sistema: quanto esperou e onde mais. */
  bySystem: Array<{ systemId?: string; wait: number; work: number; worst?: FlowStep }>;
  /** Há marcas no período: sem elas, a tela explica que a conta começa agora. */
  hasData: boolean;
  /** A marca mais antiga guardada: o registro começa nela. */
  since?: string;
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

function totals(segments: readonly FlowSegment[]): Map<FlowStep, { hours: number; tasks: Set<string> }> {
  const byStep = new Map<FlowStep, { hours: number; tasks: Set<string> }>();
  for (const segment of segments) {
    const entry = byStep.get(segment.step) ?? { hours: 0, tasks: new Set<string>() };
    entry.hours += segment.hours;
    entry.tasks.add(segment.taskId);
    byStep.set(segment.step, entry);
  }
  return byStep;
}

const hoursOfKind = (byStep: Map<FlowStep, { hours: number }>, kind: FlowKind): number =>
  sum([...byStep].filter(([step]) => FLOW_KIND[step] === kind).map(([, entry]) => entry.hours));

/** O relatório de um período de `days` dias até `now`, comparado com o período anterior do mesmo tamanho. */
export function flowReport(snapshot: Pick<Snapshot, 'tasks' | 'flowLog' | 'settings'>, now: Date, days = 7): FlowReport {
  const log = snapshot.flowLog ?? [];
  const to = now.getTime();
  const from = to - days * 86_400_000;
  const segments = flowSegments(log, snapshot.settings, from, to);
  const previous = flowSegments(log, snapshot.settings, from - days * 86_400_000, from);
  const byStep = totals(segments);
  const beforeStep = totals(previous);
  const tasks = new Map(snapshot.tasks.map((task) => [task.id, task]));

  const work = hoursOfKind(byStep, 'work');
  const wait = hoursOfKind(byStep, 'wait');
  const machine = hoursOfKind(byStep, 'machine');
  const all = work + wait + machine;
  const beforeAll = hoursOfKind(beforeStep, 'work') + hoursOfKind(beforeStep, 'wait') + hoursOfKind(beforeStep, 'machine');

  const steps: StepTotal[] = FLOW_STEPS.filter((step) => step !== 'done' && step !== 'queue' && byStep.has(step)).map((step) => ({
    step,
    hours: byStep.get(step)!.hours,
    tasks: byStep.get(step)!.tasks.size,
  }));

  const waitingIn = (step: FlowStep): Waiting[] => {
    const perTask = new Map<string, Waiting>();
    for (const segment of segments) {
      if (segment.step !== step) continue;
      const task = tasks.get(segment.taskId);
      if (!task) continue;
      const known = perTask.get(segment.taskId);
      perTask.set(segment.taskId, { task, step, hours: (known?.hours ?? 0) + segment.hours, since: known?.since ?? new Date(segment.from).toISOString() });
    }
    return [...perTask.values()].sort((a, b) => b.hours - a.hours);
  };

  const worstStep = WAIT_STEPS.map((step) => ({ step, hours: byStep.get(step)?.hours ?? 0 })).sort((a, b) => b.hours - a.hours)[0];
  const bottleneck: Bottleneck | undefined =
    worstStep && worstStep.hours >= 0.25
      ? { step: worstStep.step, hours: worstStep.hours, share: wait > 0 ? worstStep.hours / wait : 0, before: beforeStep.get(worstStep.step)?.hours ?? 0, worst: waitingIn(worstStep.step).slice(0, 5) }
      : undefined;

  const waitingNow: Waiting[] = [];
  const lastMark = new Map<string, FlowMark>();
  for (const mark of [...log].sort((a, b) => a.at.localeCompare(b.at))) lastMark.set(mark.taskId, mark);
  for (const mark of lastMark.values()) {
    const task = tasks.get(mark.taskId);
    if (!task || FLOW_KIND[mark.step] !== 'wait') continue;
    waitingNow.push({ task, step: mark.step, since: mark.at, hours: workHoursBetween(Date.parse(mark.at), to, snapshot.settings) });
  }
  waitingNow.sort((a, b) => b.hours - a.hours);

  // Do começo à entrega: da primeira marca de trabalho até a entrega, das entregues no período.
  const delivered = deliveredIn(snapshot.tasks, new Date(from).toISOString(), new Date(to + 1).toISOString(), log);
  const leads = delivered.flatMap((task) => {
    const marks = log.filter((mark) => mark.taskId === task.id).sort((a, b) => a.at.localeCompare(b.at));
    const started = marks.find((mark) => mark.step !== 'queue');
    const end = deliveredAt(task, log);
    if (!started || !end) return [];
    const own = flowSegments(marks, snapshot.settings, Date.parse(started.at), Date.parse(end));
    const total = sum(own.filter((segment) => FLOW_KIND[segment.step] !== 'backlog').map((segment) => segment.hours));
    const waited = sum(own.filter((segment) => FLOW_KIND[segment.step] === 'wait').map((segment) => segment.hours));
    return total > 0 ? [{ total, waited }] : [];
  });

  const systems = new Map<string | undefined, { wait: number; work: number; steps: Map<FlowStep, number> }>();
  for (const segment of segments) {
    const kind = FLOW_KIND[segment.step];
    if (kind !== 'wait' && kind !== 'work') continue;
    const systemId = tasks.get(segment.taskId)?.systemId;
    const entry = systems.get(systemId) ?? { wait: 0, work: 0, steps: new Map<FlowStep, number>() };
    if (kind === 'wait') {
      entry.wait += segment.hours;
      entry.steps.set(segment.step, (entry.steps.get(segment.step) ?? 0) + segment.hours);
    } else entry.work += segment.hours;
    systems.set(systemId, entry);
  }

  const oldest = log.reduce<string | undefined>((min, mark) => (!min || mark.at < min ? mark.at : min), undefined);
  return {
    from: new Date(from).toISOString(),
    to: now.toISOString(),
    steps,
    work,
    wait,
    machine,
    waitShare: all > 0 ? wait / all : 0,
    ...(beforeAll > 0 ? { waitShareBefore: hoursOfKind(beforeStep, 'wait') / beforeAll } : {}),
    ...(bottleneck ? { bottleneck } : {}),
    waitingNow,
    delivered: delivered.length,
    ...(leads.length > 0 ? { leadHours: sum(leads.map((lead) => lead.total)) / leads.length, leadWaitShare: sum(leads.map((lead) => lead.waited)) / Math.max(sum(leads.map((lead) => lead.total)), 1e-9) } : {}),
    bySystem: [...systems]
      .map(([systemId, entry]) => ({
        ...(systemId ? { systemId } : {}),
        wait: entry.wait,
        work: entry.work,
        ...(entry.steps.size > 0 ? { worst: [...entry.steps].sort((a, b) => b[1] - a[1])[0]![0] } : {}),
      }))
      .sort((a, b) => b.wait - a.wait),
    hasData: segments.length > 0,
    ...(oldest ? { since: oldest } : {}),
  };
}

/** O caminho de uma tarefa: cada etapa por que passou, com as horas úteis, na ordem. */
export function taskJourney(snapshot: Pick<Snapshot, 'flowLog' | 'settings'>, taskId: string, now: Date): Array<{ step: FlowStep; from: string; to?: string; hours: number }> {
  const marks = (snapshot.flowLog ?? []).filter((mark) => mark.taskId === taskId).sort((a, b) => a.at.localeCompare(b.at));
  return marks.flatMap((mark, index) => {
    if (mark.step === 'done') return [];
    const next = marks[index + 1];
    const end = next ? Date.parse(next.at) : now.getTime();
    return [{ step: mark.step, from: mark.at, ...(next ? { to: next.at } : {}), hours: workHoursBetween(Date.parse(mark.at), end, snapshot.settings) }];
  });
}

/** As marcas gravadas, lidas do arquivo: só as de tarefas que existem, com etapa e hora certas. */
export function readFlowLog(value: unknown, taskIds: ReadonlySet<string>): FlowMark[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const steps = new Set<string>(FLOW_STEPS);
  const marks = value.flatMap((entry): FlowMark[] => {
    if (typeof entry !== 'object' || entry === null) return [];
    const { taskId, step, at } = entry as Record<string, unknown>;
    if (typeof taskId !== 'string' || !taskIds.has(taskId) || typeof step !== 'string' || !steps.has(step) || typeof at !== 'string' || !Number.isFinite(Date.parse(at))) return [];
    return [{ taskId, step: step as FlowStep, at }];
  });
  return marks.length > 0 ? marks : undefined;
}
