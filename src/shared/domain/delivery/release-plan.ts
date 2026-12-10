import type { Snapshot } from '../snapshot';
import type { Task } from '../model';
import { releaseCandidates } from './release';
import { freezeReason } from './freeze';
import { scoreRisk } from './risk';

/**
 * "Subida sugerida": a próxima Subida para produção montada pelo app, para a
 * pessoa só confirmar. Entram as tarefas aprovadas em homologação com o de
 * acordo registrado; a hora é a primeira boa: dia útil, de manhã, fora do
 * congelamento e sem nenhum peso de horário na nota de risco.
 */

export interface ReleasePlan {
  /** As tarefas que podem subir já. */
  taskIds: string[];
  /** As que estão prontas, mas esperam o de acordo. */
  waitingConsent: string[];
  /** A hora sugerida (ISO), ou ausente quando nada cabe nos próximos dias. */
  scheduledFor?: string;
}

/** As horas boas, em Brasília: de manhã, com o time por perto se algo der errado. */
const GOOD_HOURS = [10, 11, 9, 14, 15];
const DAYS_AHEAD = 7;
/** Pelo menos isto de antecedência: dá tempo de conferir e avisar. */
const LEAD_MS = 60 * 60_000;

/** A hora (ISO) de um dia de Brasília ("2026-12-10") às `hour` horas. Brasília não tem horário de verão desde 2019: UTC−3. */
const brasiliaAt = (day: string, hour: number): string => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00-03:00`).toISOString();

/** O primeiro horário bom a partir de agora, fora do congelamento e sem peso de horário. */
export function bestReleaseTime(now: Date, freeze: Snapshot['settings']['releaseFreeze'] | undefined): string | undefined {
  const empty = { files: [], bugFixes: {}, historyDays: 0, unmeasured: [] };
  for (let offset = 0; offset <= DAYS_AHEAD; offset += 1) {
    const day = new Date(now.getTime() - 3 * 3600_000 + offset * 86_400_000).toISOString().slice(0, 10);
    // Primeiro as manhãs, depois o começo da tarde: na ordem de preferência, não do relógio.
    for (const at of GOOD_HOURS.map((hour) => brasiliaAt(day, hour))) {
      if (new Date(at).getTime() < now.getTime() + LEAD_MS) continue;
      if (freezeReason(at, freeze)) continue;
      if (scoreRisk(empty, { at, environment: 'prod', freeze }).score > 0) continue;
      return at;
    }
  }
  return undefined;
}

/** A Subida sugerida agora, ou nada quando não há tarefa pronta para produção. */
export function planRelease(snapshot: Pick<Snapshot, 'tasks' | 'releases' | 'settings'>, now: Date, systemId: string | null = null): ReleasePlan | null {
  const candidates = releaseCandidates(snapshot, systemId);
  const ready = candidates.filter((candidate) => !candidate.blocked).map((candidate) => candidate.task);
  const waiting = candidates.filter((candidate) => candidate.blocked === 'needs-consent').map((candidate) => candidate.task);
  if (ready.length === 0 && waiting.length === 0) return null;
  const byOrder = (tasks: Task[]): string[] => [...tasks].sort((a, b) => a.priority - b.priority || a.title.localeCompare(b.title)).map((task) => task.id);
  const scheduledFor = ready.length > 0 ? bestReleaseTime(now, snapshot.settings.releaseFreeze) : undefined;
  return { taskIds: byOrder(ready), waitingConsent: byOrder(waiting), ...(scheduledFor ? { scheduledFor } : {}) };
}
