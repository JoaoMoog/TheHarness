import type { Settings, Task, WorkSpan } from '../model';
import type { PipelineRun } from '../delivery/model';
import { ownedRuns } from '../tasks/trail';
import type { ChatRequestDraft } from '../chat/model';
import { parseLocalDate } from '../../kernel/time';
import { spansOf, workWindow } from '../tasks/work-log';
import type { Snapshot } from '../snapshot';
import { workdaysOf } from '../tasks/workdays';
import type { LinkedCodeSession } from './sessions';

/**
 * O tempo real em cada tarefa (16/12): o Maestro junta o que já vê neste PC
 * (os pedidos ao Copilot nas sessões do VS Code e do CLI, os commits, as
 * pipelines da tarefa, a tarefa atual e, se a pessoa ligar, as conversas do
 * Teams do pedido) e monta os blocos de trabalho do dia, por tarefa, só dentro
 * do horário de trabalho. Nada é lançado sozinho: no fim do dia, as horas
 * viram um lote em "Para aprovar".
 *
 * Fica de fora: teclado, tela e apps (nada é vigiado), o texto dos pedidos, e
 * o tempo de pipeline rodando ou de espera (não é esforço da pessoa).
 */

/** De onde veio um pedaço de tempo. */
export type RealSource = 'session' | 'commit' | 'teams';

export interface RealBlock {
  /** Ausente: uma sessão sem tarefa ligada (fica em "sem tarefa"). */
  taskId?: string;
  start: string;
  end: string;
  sources: RealSource[];
  /** Logo depois de uma pipeline da tarefa falhar: corrigindo o build. */
  fixing?: true;
}

export interface RealPipeline {
  runId: string;
  taskId: string;
  at: string;
  finishedAt?: string;
  status: 'ok' | 'failed' | 'running';
  url?: string;
}

export interface RealTaskDay {
  taskId: string;
  minutes: number;
  blocks: RealBlock[];
  sessions: number;
  commits: number;
  pipelines: RealPipeline[];
}

export interface RealDay {
  day: string;
  tasks: RealTaskDay[];
  /** Os minutos de sessões sem tarefa, e quais são. */
  loose: { minutes: number; blocks: RealBlock[]; sessions: Array<{ id: string; title: string }> };
}

/** Uma pausa maior que esta encerra o bloco (o almoço não conta). */
export const GAP_MINUTES = 30;
/** Antes do primeiro pedido de um bloco: ler, pensar no que pedir. */
const LEAD_MINUTES = 5;
/** Depois do último pedido: conferir o que o Copilot fez, rodar, ajustar. */
const TAIL_MINUTES = 15;
/** Uma conversa do Teams sobre a tarefa conta como um bloco curto. */
export const TEAMS_MINUTES = 15;
/** Um bloco que começa até este tempo depois de uma pipeline falhar é "corrigindo o build". */
const FIX_WINDOW_MINUTES = 120;
/** Menos que isto num dia não vira lançamento. */
export const REAL_MIN_MINUTES = 15;

const MINUTE = 60_000;
const iso = (ms: number): string => new Date(ms).toISOString();

interface Interval {
  key: string;
  taskId?: string;
  from: number;
  to: number;
  source: RealSource;
}

/** Os pedidos e commits de uma sessão viram intervalos: eventos a até 30 min um do outro ficam juntos. */
function intervalsOf(key: string, taskId: string | undefined, events: ReadonlyArray<{ at: number; source: RealSource }>): Interval[] {
  const sorted = [...events].sort((a, b) => a.at - b.at);
  const out: Interval[] = [];
  let group: Array<{ at: number; source: RealSource }> = [];
  const close = (): void => {
    if (group.length === 0) return;
    const sources = new Set(group.map((each) => each.source));
    const from = group[0]!.at - LEAD_MINUTES * MINUTE;
    const to = group.at(-1)!.at + TAIL_MINUTES * MINUTE;
    for (const source of sources) out.push({ key, ...(taskId ? { taskId } : {}), from, to, source });
    group = [];
  };
  for (const event of sorted) {
    if (group.length > 0 && event.at - group.at(-1)!.at > GAP_MINUTES * MINUTE) close();
    group.push(event);
  }
  close();
  return out;
}

/** As pipelines da tarefa que começaram no dia, do jeito que a linha do tempo mostra. */
export function pipelinesOfDay(runs: readonly PipelineRun[], from: number, to: number): RealPipeline[] {
  return runs
    .filter((run) => run.taskId && Date.parse(run.startedAt) >= from && Date.parse(run.startedAt) < to)
    .map((run) => ({
      runId: run.id,
      taskId: run.taskId!,
      at: run.startedAt,
      ...(run.finishedAt ? { finishedAt: run.finishedAt } : {}),
      status: run.status === 'succeeded' ? ('ok' as const) : run.status === 'failed' ? ('failed' as const) : ('running' as const),
      ...(run.url ? { url: run.url } : {}),
    }))
    .sort((a, b) => a.at.localeCompare(b.at));
}

export interface RealDayInput {
  day: string;
  sessions: readonly LinkedCodeSession[];
  /** A tarefa atual ao longo do dia: desempata quando duas sessões se sobrepõem. */
  focus: readonly WorkSpan[];
  /** As conversas do Teams sobre cada tarefa (só quando a pessoa ligou). */
  teams?: ReadonlyArray<{ taskId: string; at: string }>;
  runs: readonly PipelineRun[];
  settings: Pick<Settings, 'workday' | 'workdays'>;
  now: Date;
}

/** O dia, por tarefa: os blocos, os minutos, as sessões, os commits e as pipelines. */
export function realDayOf(input: RealDayInput): RealDay {
  const empty: RealDay = { day: input.day, tasks: [], loose: { minutes: 0, blocks: [], sessions: [] } };
  if (!workdaysOf(input.settings).includes(parseLocalDate(input.day).getDay())) return empty;
  const [start, end0] = workWindow(input.day, input.settings.workday);
  const end = Math.min(end0, input.now.getTime());
  if (end <= start) return empty;

  const intervals: Interval[] = [];
  const counted = new Map<string, { sessions: Set<string>; commits: Set<string> }>();
  const looseSessions = new Map<string, string>();
  for (const session of input.sessions) {
    const key = session.taskId ?? `solta:${session.id}`;
    const turns = (session.turnsAt?.length ? session.turnsAt : [session.startedAt, session.lastAt]).map((at) => ({ at: Date.parse(at), source: 'session' as const }));
    const commits = session.commits.map((commit) => ({ at: Date.parse(commit.at), source: 'commit' as const, sha: commit.sha }));
    const events = [...turns, ...commits].filter((event) => Number.isFinite(event.at) && event.at >= start - GAP_MINUTES * MINUTE && event.at <= end + GAP_MINUTES * MINUTE);
    if (events.length === 0) continue;
    intervals.push(...intervalsOf(key, session.taskId, events));
    const inDay = events.filter((event) => event.at >= start && event.at <= end);
    if (inDay.length === 0) continue;
    if (!session.taskId) {
      looseSessions.set(session.id, session.title);
      continue;
    }
    const entry = counted.get(session.taskId) ?? { sessions: new Set<string>(), commits: new Set<string>() };
    entry.sessions.add(session.id);
    for (const event of inDay) if ('sha' in event) entry.commits.add(event.sha);
    counted.set(session.taskId, entry);
  }
  for (const talk of input.teams ?? []) {
    const at = Date.parse(talk.at);
    if (Number.isFinite(at) && at >= start && at < end) intervals.push({ key: talk.taskId, taskId: talk.taskId, from: at, to: at + TEAMS_MINUTES * MINUTE, source: 'teams' });
  }

  // Minuto a minuto, no horário de trabalho: cada minuto vai para uma tarefa só.
  const slots = Math.floor((end - start) / MINUTE);
  const owner: Array<string | undefined> = new Array(slots);
  const sourcesAt: Array<Set<RealSource> | undefined> = new Array(slots);
  const focusAt = (ms: number): string | undefined => input.focus.find((span) => Date.parse(span.from) <= ms && ms < Date.parse(span.to))?.taskId;
  for (let slot = 0; slot < slots; slot++) {
    const ms = start + slot * MINUTE;
    const here = intervals.filter((each) => each.from <= ms && ms < each.to);
    if (here.length === 0) continue;
    const focused = focusAt(ms);
    // A tarefa atual ganha; senão, a que começou por último (a pessoa trocou para ela).
    const chosen = here.find((each) => each.taskId && each.taskId === focused) ?? [...here].sort((a, b) => b.from - a.from)[0]!;
    owner[slot] = chosen.key;
    sourcesAt[slot] = new Set(here.filter((each) => each.key === chosen.key).map((each) => each.source));
  }

  const tasks = new Map<string, RealTaskDay>();
  const loose: RealBlock[] = [];
  const pipelines = pipelinesOfDay(input.runs, start, end0);
  for (let slot = 0; slot < slots; ) {
    const key = owner[slot];
    if (!key) {
      slot++;
      continue;
    }
    const first = slot;
    const sources = new Set<RealSource>();
    while (slot < slots && owner[slot] === key) {
      for (const source of sourcesAt[slot] ?? []) sources.add(source);
      slot++;
    }
    const from = start + first * MINUTE;
    const block: RealBlock = { start: iso(from), end: iso(start + slot * MINUTE), sources: [...sources].sort() };
    if (key.startsWith('solta:')) {
      loose.push(block);
      continue;
    }
    const failed = pipelines.find((run) => run.taskId === key && run.status === 'failed' && run.finishedAt && from >= Date.parse(run.finishedAt) && from - Date.parse(run.finishedAt) <= FIX_WINDOW_MINUTES * MINUTE);
    const day = tasks.get(key) ?? { taskId: key, minutes: 0, blocks: [], sessions: counted.get(key)?.sessions.size ?? 0, commits: counted.get(key)?.commits.size ?? 0, pipelines: [] };
    day.blocks.push({ taskId: key, ...block, ...(failed ? { fixing: true as const } : {}) });
    day.minutes += slot - first;
    tasks.set(key, day);
  }
  for (const run of pipelines) {
    const day = tasks.get(run.taskId);
    if (day) day.pipelines.push(run);
  }
  return {
    day: input.day,
    tasks: [...tasks.values()].sort((a, b) => b.minutes - a.minutes),
    loose: { minutes: loose.reduce((sum, block) => sum + (Date.parse(block.end) - Date.parse(block.start)) / MINUTE, 0), blocks: loose, sessions: [...looseSessions].map(([id, title]) => ({ id, title })) },
  };
}

/**
 * O dia de trabalho em tempo real, pelo que o Maestro já leu: as sessões
 * ligadas, a tarefa atual ao longo do dia, as pipelines e, se a pessoa ligou,
 * as conversas do Teams do pedido de cada tarefa.
 */
export function realDayFrom(snapshot: Pick<Snapshot, 'settings' | 'tasks' | 'inbox' | 'codeSessions' | 'runs' | 'workLog' | 'focus'> & Partial<Pick<Snapshot, 'pipelineRuns' | 'pipelines' | 'repositories'>>, day: string, now: Date): RealDay {
  const teams = snapshot.settings.realTimeTeams
    ? snapshot.tasks.flatMap((task) => {
        const chat = task.origin?.request.chat?.name;
        if (!chat || task.origin?.request.source !== 'teams') return [];
        const talks = [task.origin.request.receivedAt, ...snapshot.inbox.filter((item) => item.source === 'teams' && item.chat?.name === chat).map((item) => item.receivedAt)];
        return talks.map((at) => ({ taskId: task.id, at }));
      })
    : undefined;
  return realDayOf({
    day,
    sessions: snapshot.codeSessions?.sessions ?? [],
    focus: spansOf(snapshot, now),
    ...(teams ? { teams } : {}),
    // As execuções do Maestro e as rodadas no Azure que são de algum card (caminho do card).
    runs: ownedRuns({ ...snapshot, pipelineRuns: snapshot.pipelineRuns, pipelines: snapshot.pipelines ?? [], repositories: snapshot.repositories ?? [] }),
    settings: snapshot.settings,
    now,
  });
}

/* ------------------------------------------------- o lote para aprovar */

/** Horas de meia em meia, do jeito que vão para o card. */
export const halfHours = (minutes: number): number => Math.round((minutes / 60) * 2) / 2;

/** O que já foi lançado de uma tarefa num dia (pelo "Meu dia" ou por um lote anterior). */
const sentOn = (task: Task, day: string): number => (task.hours?.sent ?? []).filter((each) => each.day === day).reduce((sum, each) => sum + each.hours, 0);

/** Uma linha do resumo do dia de uma tarefa: horas, sessões, commits, pipelines. */
export function dayFacts(entry: RealTaskDay, hours: number): string {
  const n = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;
  const parts = [`${hours.toLocaleString('pt-BR')} h`];
  if (entry.sessions > 0) parts.push(n(entry.sessions, 'sessão no VS Code', 'sessões no VS Code'));
  if (entry.commits > 0) parts.push(n(entry.commits, 'commit', 'commits'));
  const last = entry.pipelines.at(-1);
  if (last) parts.push(last.status === 'ok' ? 'pipeline verde' : last.status === 'failed' ? 'pipeline falhou' : 'pipeline rodando');
  const fixing = entry.blocks.filter((block) => block.fixing).reduce((sum, block) => sum + (Date.parse(block.end) - Date.parse(block.start)) / MINUTE, 0);
  if (fixing >= REAL_MIN_MINUTES) parts.push(`${halfHours(fixing).toLocaleString('pt-BR')} h corrigindo o build`);
  return parts.join(', ');
}

/** O estado para onde o card de uma tarefa iria, quando o dia sugere: "em andamento" ao começar, "resolvido" quando foi para homologação. */
export type StateHint = { taskId: string; to: 'in-progress' | 'resolved' };

/**
 * As horas de cada tarefa no dia, menos o que já foi lançado: só as que têm
 * card e passam de `REAL_MIN_MINUTES`. Sem nada a lançar, lista vazia.
 */
export function hoursToSend(real: RealDay, tasks: readonly Task[]): Array<{ task: Task; entry: RealTaskDay; hours: number }> {
  return real.tasks.flatMap((entry) => {
    const task = tasks.find((each) => each.id === entry.taskId);
    if (!task || task.cardId === undefined || entry.minutes < REAL_MIN_MINUTES) return [];
    const hours = halfHours(entry.minutes) - sentOn(task, real.day);
    return hours >= 0.5 ? [{ task, entry, hours }] : [];
  });
}

/** O que o dia sugere para o estado de cada card: começou (ainda "proposto") ou foi para homologação (ainda "em andamento"). */
export function stateHints(sent: ReadonlyArray<{ task: Task }>): StateHint[] {
  return sent.flatMap(({ task }): StateHint[] => {
    if (task.card?.category === 'proposed') return [{ taskId: task.id, to: 'in-progress' }];
    if (task.card?.category === 'in-progress' && (task.stage === 'homologation' || task.stage === 'ready')) return [{ taskId: task.id, to: 'resolved' }];
    return [];
  });
}

/** O pedido de lançar as horas no card, com o resumo do dia. */
export function hoursRequest(day: string, item: { task: Task; entry: RealTaskDay; hours: number }): Extract<ChatRequestDraft, { kind: 'card-hours' }> {
  return {
    kind: 'card-hours',
    taskId: item.task.id,
    cardId: item.task.cardId!,
    title: item.task.title,
    day,
    hours: item.hours,
    ...(item.task.card?.estimate ? { estimate: item.task.card.estimate } : {}),
    facts: dayFacts(item.entry, item.hours),
  };
}

/** Os dias propostos guardados: os últimos 30. */
export const REAL_DAYS_KEPT = 30;
