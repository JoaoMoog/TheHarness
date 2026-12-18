import type { Release, Settings, SystemDef, RepositoryDef, Task } from '../model';
import type { HomologNotice } from './homolog-notice';
import type { TeamActivity } from './team';
import type { FreezeReason } from './freeze';
import { noticeForTask } from './homolog-notice';
import { dayInZone, freezeReason } from './freeze';
import { RELEASE_ACTIVE, hasConsent, zonedToIso } from './release';
import { inHomologation, myFiles, teamOverlaps } from './team';

/**
 * Agendar subidas (18/12, pedido do João: "ficar no menu à esquerda... o
 * usuário escolhe se quer subir para homologação ou produção... se consegue
 * subir ou se não tem alguém homologando esse horário"). Uma tela só para
 * marcar: o destino, as tarefas e um horário da semana, cada horário com a
 * resposta "dá" ou "não dá, por quê".
 *
 * Só lê o que o app já tem. Agendar de verdade continua nos modais de sempre
 * (Subir para Homologação e Agendar Subida), com as conferências deles.
 */

export type ScheduleTarget = 'hml' | 'prod';

/** `free`: dá. `warn`: dá, mas olhe isto. `busy`: alguém já está ali. `closed`: não pode (congelamento ou passou). */
export type SlotState = 'free' | 'warn' | 'busy' | 'closed';

export type SlotReason =
  /** O horário já passou. */
  | { kind: 'past' }
  /** Produção congelada nesse horário. */
  | { kind: 'freeze'; reason: FreezeReason }
  /** Um aviso de homologação do time trava a homologação nesse horário. */
  | { kind: 'notice'; by: string; reason: string; until: string }
  /** Outra subida marcada perto desse horário (no mesmo destino). */
  | { kind: 'near'; title: string; at: string; mine: boolean }
  /** Alguém está testando agora na homologação algo que mexe nos mesmos arquivos. */
  | { kind: 'testing'; title: string; owner?: string; files: string[] };

export interface ScheduleSlot {
  /** ISO. */
  at: string;
  state: SlotState;
  reasons: SlotReason[];
}

export interface ScheduleDay {
  /** "2026-12-21", em Brasília. */
  day: string;
  /** 0 = domingo ... 6 = sábado. */
  weekday: number;
  today: boolean;
  slots: ScheduleSlot[];
}

/** As horas da grade, no relógio de Brasília. Produção costuma subir à noite; homologação, no expediente. */
export const SLOT_HOURS: Readonly<Record<ScheduleTarget, readonly number[]>> = {
  hml: [9, 10, 11, 14, 15, 16, 17],
  prod: [18, 19, 20, 21, 22, 23],
};
/** Quantos dias úteis a grade mostra. */
export const SCHEDULE_DAYS = 5;
/** Outra subida a menos disto do horário conta como "perto": a homologação fica ocupada, a produção também. */
const NEAR_MS: Readonly<Record<ScheduleTarget, number>> = { hml: 60 * 60_000, prod: 2 * 60 * 60_000 };

type ScheduleState = {
  tasks: readonly Task[];
  releases: readonly Release[];
  systems: readonly SystemDef[];
  repositories: readonly RepositoryDef[];
  team?: TeamActivity;
  homologNotices?: readonly HomologNotice[];
  settings: Pick<Settings, 'releaseFreeze'>;
};

/* -------------------------------------------------------- o que pode subir */

/** Por que uma tarefa ainda não pode ser marcada para esse destino. */
export type NotReady = 'no-branch' | 'not-in-homologation' | 'needs-consent' | 'in-release' | 'already-scheduled' | 'on-the-way';

export interface ScheduleCandidate {
  task: Task;
  /** Ausente: pode marcar. */
  blocked?: NotReady;
  /** Já marcada: quando. */
  at?: string;
}

/** As tarefas que podem ir para o destino, as prontas primeiro. Para homologação, as que ainda não entraram; para produção, as que estão em homologação. */
export function scheduleCandidates(state: Pick<ScheduleState, 'tasks' | 'releases'>, target: ScheduleTarget, systemId: string | null = null): ScheduleCandidate[] {
  const open = state.tasks.filter((task) => task.stage !== 'done' && !task.archivedAt && (systemId === null || task.systemId === systemId));
  const out: ScheduleCandidate[] = [];
  for (const task of open) {
    const hml = task.promotions.hml;
    const branch = task.repositories.some((entry) => entry.branch);
    if (target === 'hml') {
      if (hml.status === 'live') continue;
      if (!branch) out.push({ task, blocked: 'no-branch' });
      else if (hml.status === 'scheduled') out.push({ task, blocked: 'already-scheduled', ...(hml.scheduledFor ? { at: hml.scheduledFor } : {}) });
      else if (hml.status !== 'not-started' && hml.status !== 'pipeline-failed') out.push({ task, blocked: 'on-the-way' });
      else out.push({ task });
      continue;
    }
    if (task.promotions.prod.status === 'live') continue;
    if (hml.status !== 'live') continue;
    const release = state.releases.find((each) => RELEASE_ACTIVE.includes(each.status) && each.taskIds.includes(task.id));
    if (release) out.push({ task, blocked: 'in-release', ...(release.scheduledFor ? { at: release.scheduledFor } : {}) });
    else if (!branch) out.push({ task, blocked: 'no-branch' });
    else if (!hasConsent(task)) out.push({ task, blocked: 'needs-consent' });
    else out.push({ task });
  }
  return out.sort((a, b) => Number(Boolean(a.blocked)) - Number(Boolean(b.blocked)));
}

/* ------------------------------------------------------------- os horários */

/** O que vale para qualquer horário: quem está testando agora na homologação os mesmos arquivos das tarefas escolhidas. */
function testingNow(state: ScheduleState, chosen: readonly Task[]): SlotReason[] {
  if (chosen.length === 0) return [];
  const nameOf = (id: string): string => state.repositories.find((repository) => repository.id === id)?.name ?? id;
  const branches = chosen.flatMap((task) => task.repositories.map((entry) => ({ repository: nameOf(entry.repositoryId), branch: entry.branch })));
  const files = myFiles(state.team, branches);
  const found = teamOverlaps(files, state.team ? { ...state.team, branches: state.team.branches.filter((branch) => inHomologation(branch)) } : undefined, { skip: branches, environment: 'hml' });
  return found
    .filter((overlap) => overlap.sameFiles.length > 0)
    .slice(0, 3)
    .map((overlap) => ({ kind: 'testing' as const, title: overlap.branch.pullRequest?.title || overlap.branch.branch, owner: overlap.branch.author, files: overlap.sameFiles.slice(0, 3) }));
}

/** As outras subidas marcadas no mesmo destino: as entradas em homologação, ou as Subidas para produção. */
function scheduledOf(state: ScheduleState, target: ScheduleTarget, chosen: ReadonlySet<string>): Array<{ at: string; title: string; mine: boolean }> {
  if (target === 'hml') {
    return state.tasks
      .filter((task) => !chosen.has(task.id) && task.promotions.hml.status === 'scheduled' && task.promotions.hml.scheduledFor)
      .map((task) => ({ at: task.promotions.hml.scheduledFor!, title: task.title, mine: true }));
  }
  return state.releases
    .filter((release) => RELEASE_ACTIVE.includes(release.status) && release.scheduledFor && !release.taskIds.every((id) => chosen.has(id)))
    .map((release) => ({ at: release.scheduledFor!, title: state.tasks.find((task) => release.taskIds.includes(task.id))?.title ?? release.name, mine: true }));
}

/** Como fica um horário para as tarefas escolhidas (ou, sem nenhuma, para o destino em geral). */
export function slotAt(state: ScheduleState, input: { target: ScheduleTarget; at: string; taskIds: readonly string[]; now: Date }): ScheduleSlot {
  const { target, at, now } = input;
  const chosen = state.tasks.filter((task) => input.taskIds.includes(task.id));
  const reasons: SlotReason[] = [];
  const time = new Date(at).getTime();
  if (Number.isNaN(time) || time <= now.getTime()) return { at, state: 'closed', reasons: [{ kind: 'past' }] };
  if (target === 'prod') {
    const frozen = freezeReason(at, state.settings.releaseFreeze);
    if (frozen) reasons.push({ kind: 'freeze', reason: frozen });
  } else {
    // O aviso vale pelo projeto da tarefa; sem tarefa escolhida, qualquer aviso valendo nesse horário conta.
    const notices = chosen.length > 0 ? chosen.map((task) => noticeForTask(state, task, at)) : (state.homologNotices ?? []).filter((notice) => new Date(notice.start).getTime() <= time && time < new Date(notice.end).getTime());
    for (const notice of notices) {
      if (notice && !reasons.some((reason) => reason.kind === 'notice' && reason.until === notice.end)) reasons.push({ kind: 'notice', by: notice.by, reason: notice.reason, until: notice.end });
    }
  }
  const ids = new Set(input.taskIds);
  for (const other of scheduledOf(state, target, ids)) {
    if (Math.abs(new Date(other.at).getTime() - time) < NEAR_MS[target]) reasons.push({ kind: 'near', title: other.title, at: other.at, mine: other.mine });
  }
  if (target === 'hml') reasons.push(...testingNow(state, chosen));
  const stateOf = (): SlotState => {
    if (reasons.some((reason) => reason.kind === 'freeze')) return 'closed';
    if (reasons.some((reason) => reason.kind === 'notice' || reason.kind === 'near')) return 'busy';
    return reasons.length > 0 ? 'warn' : 'free';
  };
  return { at, state: stateOf(), reasons };
}

/** O dia seguinte de "2026-12-18". */
const nextDay = (day: string): string => new Date(Date.parse(`${day}T12:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);

/** A grade da semana: os próximos dias úteis (hoje incluído), com os horários do destino. */
export function scheduleWeek(state: ScheduleState, input: { target: ScheduleTarget; taskIds: readonly string[]; now: Date; days?: number }): ScheduleDay[] {
  const today = dayInZone(input.now);
  const out: ScheduleDay[] = [];
  let day = today;
  for (let guard = 0; out.length < (input.days ?? SCHEDULE_DAYS) && guard < 21; guard += 1, day = nextDay(day)) {
    const weekday = new Date(`${day}T12:00:00.000Z`).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const slots = SLOT_HOURS[input.target].flatMap((hour) => {
      const at = zonedToIso(`${day}T${String(hour).padStart(2, '0')}:00`);
      return at ? [slotAt(state, { target: input.target, at, taskIds: input.taskIds, now: input.now })] : [];
    });
    out.push({ day, weekday, today: day === today, slots });
  }
  return out;
}

/** O primeiro horário livre da grade: o que o app sugere. */
export function firstFree(days: readonly ScheduleDay[]): ScheduleSlot | undefined {
  for (const day of days) for (const slot of day.slots) if (slot.state === 'free') return slot;
  return undefined;
}
