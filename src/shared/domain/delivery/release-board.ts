import type { Release, Settings, Task } from '../model';
import type { HomologNotice } from './homolog-notice';
import type { TeamActivity, TeamBranch } from './team';
import type { FreezeReason } from './freeze';
import { RELEASE_ACTIVE, hasConsent, zonedToIso } from './release';
import { dayInZone, freezeReason } from './freeze';
import { cardRefs, inHomologation, myFiles } from './team';
import { defectTone } from '../quality/defects';

/**
 * As subidas numa visão só (18/12, plano aprovado pelo João): o que entra na
 * homologação, o que está sendo testado, o que tem o de acordo, o que está
 * agendado para produção e o que acabou de subir, do time todo, com um
 * calendário dos próximos dias úteis em cima. Continua a esteira (que termina
 * na homologação): o mesmo quadro mostra o caminho até produção.
 *
 * Só lê o que o app já tem (as tarefas, as Subidas, as branches do time
 * lidas do Azure a cada minuto): nada aqui escreve em lugar nenhum.
 */

export const BOARD_COLUMNS = ['queue', 'testing', 'consent', 'scheduled', 'live'] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

/** Os portões de uma tarefa, sempre nesta ordem. */
export const BOARD_GATES = ['fresh', 'tests', 'rehearsal', 'review', 'consent'] as const;
export type GateId = (typeof BOARD_GATES)[number];
/** `run`: rodando agora. `none`: ainda não dá para dizer. */
export type GateState = 'ok' | 'warn' | 'fail' | 'run' | 'none';

export interface BoardGate {
  id: GateId;
  state: GateState;
}

export interface BoardItem {
  key: string;
  column: BoardColumn;
  title: string;
  cardId?: number;
  /** A tarefa da pessoa (abre o assistente). */
  taskId?: string;
  /** A Subida (agendada ou que acabou de subir). */
  releaseId?: string;
  /** De quem é: o nome do colega; ausente quando é da própria pessoa. */
  owner?: string;
  mine: boolean;
  /** ISO: desde quando está ali. */
  since?: string;
  /** ISO: a hora da Subida. */
  at?: string;
  /** Na Subida: quantas tarefas vão. */
  count?: number;
  gates: BoardGate[];
  /** Mexe nos mesmos arquivos que outra que também está entrando ou em teste na homologação. */
  clash?: { with: string; files: string[] };
  /** Em homologação há mais de `STALE_DAYS` dias sem mudar: talvez esquecida. */
  stale?: boolean;
  hotfix?: boolean;
  url?: string;
  /** Do colega: a branch e o repositório (o título é o card, não a branch). */
  branch?: string;
  repository?: string;
  /** O tipo do card ("User Story", "Bug") e a página dele no Azure, quando se sabe. */
  cardType?: string;
  cardUrl?: string;
}

export interface BoardEvent {
  at: string;
  kind: 'release' | 'hotfix' | 'homolog' | 'notice';
  title: string;
  releaseId?: string;
  taskId?: string;
}

export interface BoardDay {
  /** "2026-12-21", em Brasília. */
  day: string;
  /** 0 = domingo, 1 = segunda ... 6 = sábado. */
  weekday: number;
  today: boolean;
  frozen?: FreezeReason;
  events: BoardEvent[];
}

export interface ReleaseBoard {
  columns: Record<BoardColumn, BoardItem[]>;
  days: BoardDay[];
  counts: { queue: number; testing: number; consent: number; clashes: number };
  /** A próxima Subida: quando e quantas tarefas. */
  next?: { at: string; count: number; releaseId: string; hotfix?: boolean };
}

/** Dias parados em homologação para avisar que talvez esteja esquecida. */
export const STALE_DAYS = 15;
/** Quantos dias úteis o calendário mostra. */
export const BOARD_DAYS = 5;
/** Quanto tempo uma Subida que subiu fica na última coluna. */
const LIVE_HOURS = 24;

/** Os estados de uma subida para homologação que ainda estão entrando (a fila). */
const ENTERING = new Set(['scheduled', 'reviewing', 'review-blocked', 'pr-open', 'waiting-pipeline', 'pipeline-running', 'pipeline-failed']);

type BoardState = {
  tasks: readonly Task[];
  releases: readonly Release[];
  repositories: ReadonlyArray<{ id: string; name: string }>;
  team?: TeamActivity;
  /** Os cards do board (todas as colunas), para dar nome às branches dos colegas. */
  boardCards?: { cards: ReadonlyArray<{ id: number; title: string; type?: string; url?: string }> };
  homologNotices?: readonly HomologNotice[];
  settings: Pick<Settings, 'releaseFreeze'>;
};

/* --------------------------------------------------------------- portões */

/** Os portões de uma tarefa, para o quadro (e para o assistente). */
export function gatesOf(task: Task, environment: 'hml' | 'prod' = 'hml'): BoardGate[] {
  const fresh = (): GateState => {
    const known = task.repositories.map((entry) => entry.freshness).filter((each) => each !== undefined);
    if (known.length === 0) return 'none';
    if (known.some((each) => each.conflicts.length > 0)) return 'fail';
    return known.some((each) => each.behind > 0) ? 'warn' : 'ok';
  };
  const tests = (): GateState => {
    if (task.defects?.status === 'running') return 'run';
    return defectTone(task.defects);
  };
  const rehearsal = (): GateState => {
    const done = task.rehearsal?.[environment];
    if (!done) return 'none';
    if (done.status === 'running') return 'run';
    if (done.status === 'passed') return 'ok';
    return done.status === 'not-run' ? 'warn' : 'fail';
  };
  const review = (): GateState => {
    const promotion = task.promotions.hml;
    if (promotion.status === 'review-blocked') return 'fail';
    if (promotion.status === 'reviewing') return 'run';
    return promotion.aiReview ? 'ok' : 'none';
  };
  const consent = (): GateState => {
    if (hasConsent(task)) return 'ok';
    if (task.homologPost?.status === 'rejected') return 'fail';
    return task.homologPost?.status === 'waiting' ? 'warn' : 'none';
  };
  const states: Record<GateId, () => GateState> = { fresh, tests, rehearsal, review, consent };
  return BOARD_GATES.map((id) => ({ id, state: states[id]() }));
}

/* ----------------------------------------------------------------- quadro */

const inActiveRelease = (releases: readonly Release[], taskId: string): boolean => releases.some((release) => RELEASE_ACTIVE.includes(release.status) && release.taskIds.includes(taskId));

/** "feature/5098-novo-layout_tela" vira "Novo layout tela": o nome legível, quando não se acha o card. */
export function branchAsTitle(branch: string): string {
  const words = (branch.split('/').pop() ?? branch).replace(/^\d+[-_]?/, '').replace(/[-_]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : branch;
}

/**
 * O título de uma branch de colega é a tarefa (pedido do João, 18/12: "aparecer
 * as tarefas e não o nome das branches"): o card que ela cita, pelo time, pelo
 * board ou por uma tarefa; senão o pull request; senão o nome legível da branch.
 */
function teamTitle(branch: TeamBranch, state: Pick<BoardState, 'team' | 'boardCards' | 'tasks'>): { title: string; cardId?: number; cardType?: string; cardUrl?: string } {
  const refs = cardRefs(branch.branch, branch.lastCommit, branch.pullRequest?.title);
  const fromTeam = state.team?.cards?.find((each) => refs.includes(each.id));
  if (fromTeam) return { title: fromTeam.title, cardId: fromTeam.id };
  const fromBoard = state.boardCards?.cards.find((each) => refs.includes(each.id));
  if (fromBoard) return { title: fromBoard.title, cardId: fromBoard.id, ...(fromBoard.type ? { cardType: fromBoard.type } : {}), ...(fromBoard.url ? { cardUrl: fromBoard.url } : {}) };
  const fromTask = state.tasks.find((task) => task.cardId !== undefined && refs.includes(task.cardId));
  if (fromTask) return { title: fromTask.title, cardId: fromTask.cardId! };
  return { title: branch.pullRequest?.title || branchAsTitle(branch.branch), ...(refs[0] !== undefined ? { cardId: refs[0] } : {}) };
}

/** A coluna de uma tarefa da pessoa, quando ela está no caminho entre a homologação e produção. */
function columnOf(task: Task, releases: readonly Release[]): BoardColumn | undefined {
  if (task.stage === 'done' || task.archivedAt || inActiveRelease(releases, task.id)) return undefined;
  const hml = task.promotions.hml;
  if (hasConsent(task)) return 'consent';
  if (hml.status === 'live') return 'testing';
  if (ENTERING.has(hml.status)) return 'queue';
  return undefined;
}

/** O título de uma Subida no quadro: a primeira tarefa e quantas mais. */
function releaseTitle(release: Release, tasks: readonly Task[]): string {
  const first = tasks.find((task) => release.taskIds.includes(task.id));
  return first?.title ?? release.name;
}

/**
 * O quadro inteiro, do sistema escolhido (`systemId`) ou de todos. As tarefas
 * da pessoa vêm primeiro em cada coluna; as dos colegas, pela data.
 */
export function releaseBoard(state: BoardState, input: { now: Date; systemId?: string | null }): ReleaseBoard {
  const { now } = input;
  const systemId = input.systemId ?? null;
  const tasks = state.tasks.filter((task) => systemId === null || task.systemId === systemId);
  const nameOf = (id: string): string => state.repositories.find((repository) => repository.id === id)?.name ?? id;
  const columns: Record<BoardColumn, BoardItem[]> = { queue: [], testing: [], consent: [], scheduled: [], live: [] };
  const files = new Map<string, Array<{ repository: string; path: string }>>();

  // As tarefas da pessoa.
  for (const task of tasks) {
    const column = columnOf(task, state.releases);
    if (!column) continue;
    const since = column === 'consent' ? task.consent?.at : task.promotions.hml.updatedAt;
    const item: BoardItem = {
      key: `task:${task.id}`,
      column,
      title: task.title,
      ...(task.cardId !== undefined ? { cardId: task.cardId } : {}),
      taskId: task.id,
      mine: true,
      ...(since ? { since } : {}),
      gates: gatesOf(task, column === 'consent' ? 'prod' : 'hml'),
      ...(column === 'testing' && since && now.getTime() - new Date(since).getTime() > STALE_DAYS * 86_400_000 ? { stale: true } : {}),
    };
    columns[column].push(item);
    files.set(item.key, myFiles(state.team, task.repositories.map((entry) => ({ repository: nameOf(entry.repositoryId), branch: entry.branch }))));
  }

  // Os colegas: o que eles juntaram (ou estão juntando) na homologação.
  const ownBranches = new Set(state.tasks.flatMap((task) => task.repositories.map((entry) => `${nameOf(entry.repositoryId)}:${entry.branch}`)));
  const systemRepos = systemId === null ? null : new Set(tasks.flatMap((task) => task.repositories.map((entry) => nameOf(entry.repositoryId))));
  for (const branch of state.team?.branches ?? []) {
    if (branch.mine || ownBranches.has(`${branch.repository}:${branch.branch}`) || !inHomologation(branch)) continue;
    if (systemRepos && !systemRepos.has(branch.repository)) continue;
    const column: BoardColumn = branch.reached.includes('hml') ? 'testing' : 'queue';
    const { title, cardId, cardType, cardUrl } = teamTitle(branch, state);
    const item: BoardItem = {
      key: `team:${branch.id}`,
      column,
      title,
      ...(cardId !== undefined ? { cardId } : {}),
      owner: branch.author,
      mine: false,
      since: branch.lastCommitAt,
      gates: [],
      ...(column === 'testing' && now.getTime() - new Date(branch.lastCommitAt).getTime() > STALE_DAYS * 86_400_000 ? { stale: true } : {}),
      ...(branch.pullRequest?.url ? { url: branch.pullRequest.url } : {}),
      branch: branch.branch,
      repository: nameOf(branch.repository),
      ...(cardType ? { cardType } : {}),
      ...(cardUrl ? { cardUrl } : {}),
    };
    columns[column].push(item);
    files.set(item.key, branch.files.map((path) => ({ repository: branch.repository, path })));
  }

  // As Subidas: as agendadas (ou subindo) e as que subiram nas últimas horas.
  const releases = state.releases.filter((release) => systemId === null || release.taskIds.some((id) => tasks.some((task) => task.id === id)));
  for (const release of releases) {
    const active = RELEASE_ACTIVE.includes(release.status);
    const recent = release.status === 'live' && now.getTime() - new Date(release.updatedAt ?? release.scheduledFor ?? release.createdAt).getTime() < LIVE_HOURS * 3_600_000;
    if (!active && !recent) continue;
    const column: BoardColumn = active ? 'scheduled' : 'live';
    const failing = release.status === 'pipeline-failed' || release.status === 'conflict' || release.status === 'missed';
    columns[column].push({
      key: `release:${release.id}`,
      column,
      title: releaseTitle(release, state.tasks),
      releaseId: release.id,
      mine: true,
      count: release.taskIds.length,
      ...(release.scheduledFor ? { at: release.scheduledFor } : {}),
      ...(release.hotfix ? { hotfix: true } : {}),
      gates: [{ id: 'rehearsal', state: failing ? 'fail' : active ? (release.status === 'scheduled' ? 'none' : 'run') : 'ok' }],
    });
  }

  // Quem mexe nos mesmos arquivos que outra que também está entrando ou em teste na homologação.
  const hot = [...columns.queue, ...columns.testing];
  for (const item of hot) {
    const mine = files.get(item.key) ?? [];
    if (mine.length === 0) continue;
    const keys = new Set(mine.map((file) => `${file.repository}:${file.path.replace(/^\/+/, '')}`));
    for (const other of hot) {
      if (other.key === item.key) continue;
      const same = (files.get(other.key) ?? []).filter((file) => keys.has(`${file.repository}:${file.path.replace(/^\/+/, '')}`)).map((file) => file.path.replace(/^\/+/, ''));
      if (same.length > 0) {
        item.clash = { with: other.cardId !== undefined ? `#${other.cardId}` : other.title, files: [...new Set(same)].slice(0, 3) };
        break;
      }
    }
  }

  const order = (a: BoardItem, b: BoardItem): number => Number(b.mine) - Number(a.mine) || (a.at ?? a.since ?? '').localeCompare(b.at ?? b.since ?? '');
  for (const column of BOARD_COLUMNS) columns[column].sort(column === 'scheduled' ? (a, b) => (a.at ?? '').localeCompare(b.at ?? '') : order);

  const upcoming = columns.scheduled.filter((item) => item.at).sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''));
  const next = upcoming[0];
  return {
    columns,
    days: boardDays(state, tasks, releases, now),
    counts: {
      queue: columns.queue.length,
      testing: columns.testing.length,
      consent: columns.consent.length,
      clashes: hot.filter((item) => item.clash).length,
    },
    ...(next?.at && next.releaseId ? { next: { at: next.at, count: next.count ?? 0, releaseId: next.releaseId, ...(next.hotfix ? { hotfix: true } : {}) } } : {}),
  };
}

/* ------------------------------------------------------------- calendário */

/** O dia seguinte de "2026-12-18". */
const nextDay = (day: string): string => new Date(Date.parse(`${day}T12:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);
const previousDay = (day: string): string => new Date(Date.parse(`${day}T12:00:00.000Z`) - 86_400_000).toISOString().slice(0, 10);
const weekdayOf = (day: string): number => new Date(`${day}T12:00:00.000Z`).getUTCDay();

/** Os próximos dias úteis (o de hoje, se for um), com as Subidas, as entradas marcadas em homologação e o congelamento. */
function boardDays(state: BoardState, tasks: readonly Task[], releases: readonly Release[], now: Date): BoardDay[] {
  const today = dayInZone(now);
  const days: BoardDay[] = [];
  let day = today;
  for (let guard = 0; days.length < BOARD_DAYS && guard < 14; guard += 1, day = nextDay(day)) {
    const weekday = weekdayOf(day);
    if (weekday === 0 || weekday === 6) continue;
    days.push(emptyDay(state, day, today));
  }
  fillDays(days, state, tasks, releases, now);
  return days;
}

/** Um dia sem nada ainda: o dia da semana, se é hoje e se está congelado. */
function emptyDay(state: Pick<BoardState, 'settings'>, day: string, today: string): BoardDay {
  const noon = zonedToIso(`${day}T12:00`);
  const frozen = noon ? freezeReason(noon, state.settings.releaseFreeze) : null;
  return { day, weekday: weekdayOf(day), today: day === today, ...(frozen ? { frozen } : {}), events: [] };
}

/** Põe em cada dia as Subidas, as entradas marcadas em homologação e os avisos de homologação. */
function fillDays(days: BoardDay[], state: BoardState, tasks: readonly Task[], releases: readonly Release[], now: Date): void {
  const byDay = new Map(days.map((each) => [each.day, each]));
  const find = (at: string): BoardDay | undefined => byDay.get(dayInZone(at));
  for (const release of releases) {
    if (!release.scheduledFor || (!RELEASE_ACTIVE.includes(release.status) && release.status !== 'live')) continue;
    find(release.scheduledFor)?.events.push({ at: release.scheduledFor, kind: release.hotfix ? 'hotfix' : 'release', title: releaseTitle(release, state.tasks), releaseId: release.id });
  }
  for (const task of tasks) {
    const promotion = task.promotions.hml;
    if (promotion.status !== 'scheduled' || !promotion.scheduledFor) continue;
    find(promotion.scheduledFor)?.events.push({ at: promotion.scheduledFor, kind: 'homolog', title: task.title, taskId: task.id });
  }
  for (const notice of state.homologNotices ?? []) {
    const end = new Date(notice.end).getTime();
    if (end < now.getTime()) continue;
    find(notice.start)?.events.push({ at: notice.start, kind: 'notice', title: notice.reason });
  }
  for (const each of days) each.events.sort((a, b) => a.at.localeCompare(b.at));
}

/* ---------------------------------------------------------- o mês inteiro */

export interface MonthDay extends BoardDay {
  /** Do mês mostrado (os de fora completam a primeira e a última semana). */
  inMonth: boolean;
  /** Já passou. */
  past: boolean;
}

export interface ReleaseMonth {
  /** "2026-12". */
  month: string;
  /** Semanas de segunda a domingo. */
  weeks: MonthDay[][];
  /** Quantas Subidas (e emergenciais) o mês tem. */
  releases: number;
}

/** "2026-12" mais `delta` meses. */
export function shiftMonth(month: string, delta: number): string {
  const [year, number] = month.split('-').map(Number) as [number, number];
  const index = year * 12 + (number - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/**
 * O calendário de um mês (0.126.0, pedido do João: "um calendário... não só da semana, mas já do mês"): as semanas
 * de segunda a domingo, cada dia com as Subidas, as entradas em homologação, os avisos e o congelamento.
 */
export function releaseMonth(state: BoardState, input: { now: Date; systemId?: string | null; month?: string }): ReleaseMonth {
  const { now } = input;
  const systemId = input.systemId ?? null;
  const today = dayInZone(now);
  const month = input.month ?? today.slice(0, 7);
  const tasks = state.tasks.filter((task) => systemId === null || task.systemId === systemId);
  const releases = state.releases.filter((release) => systemId === null || release.taskIds.some((id) => tasks.some((task) => task.id === id)));
  const first = `${month}-01`;
  // Volta até a segunda-feira da semana do dia 1.
  let day = first;
  while (weekdayOf(day) !== 1) day = previousDay(day);
  const days: MonthDay[] = [];
  const next = shiftMonth(month, 1);
  for (let guard = 0; guard < 42; guard += 1, day = nextDay(day)) {
    if (day >= `${next}-01` && weekdayOf(day) === 1) break;
    days.push({ ...emptyDay(state, day, today), inMonth: day.startsWith(month), past: day < today });
  }
  fillDays(days, state, tasks, releases, now);
  const weeks: MonthDay[][] = [];
  for (let index = 0; index < days.length; index += 7) weeks.push(days.slice(index, index + 7));
  const count = days.filter((each) => each.inMonth).reduce((sum, each) => sum + each.events.filter((event) => event.kind === 'release' || event.kind === 'hotfix').length, 0);
  return { month, weeks, releases: count };
}
