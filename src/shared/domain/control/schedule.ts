import type { Snapshot } from '../snapshot';
import type { Release } from '../model';
import { RELEASE_HEADS_UP_MS, isoToZoned, zonedToIso } from '../delivery/release';
import { bestReleaseTime } from '../delivery/release-plan';
import { freezeReason, nextUnfrozen } from '../delivery/freeze';
import { upcomingReleases } from './room';

/**
 * "Agendar Subida" na Sala de controle: as horas para escolher num clique e o
 * que o Maestro faz sozinho até lá. As horas são as de Brasília.
 */

export interface ReleaseSlot {
  id: 'tonight' | 'suggested' | 'same-as';
  /** ISO. */
  at: string;
  /** Quando já existe uma Subida marcada para essa mesma hora. */
  sameAs?: Release;
}

/** A Subida da noite (hoje às 22h, ou amanhã se já passou). */
export function tonightAt(now: Date, hour = 22): string {
  const today = isoToZoned(now).slice(0, 10);
  const at = zonedToIso(`${today}T${String(hour).padStart(2, '0')}:00`)!;
  if (new Date(at).getTime() > now.getTime() + 30 * 60_000) return at;
  const tomorrow = isoToZoned(new Date(new Date(`${today}T12:00:00Z`).getTime() + 86_400_000)).slice(0, 10);
  return zonedToIso(`${tomorrow}T${String(hour).padStart(2, '0')}:00`)!;
}

/**
 * As horas oferecidas: a da Subida que já está marcada (para ir junto, na
 * mesma hora), a da noite e a sugerida pelo app (de manhã, num dia útil, fora
 * do congelamento). Sem repetir a mesma hora.
 */
export function releaseSlots(snapshot: Pick<Snapshot, 'releases' | 'settings'>, now: Date): ReleaseSlot[] {
  const slots: ReleaseSlot[] = [];
  const next = upcomingReleases(snapshot, now)[0];
  if (next?.scheduledFor) slots.push({ id: 'same-as', at: next.scheduledFor, sameAs: next });
  const tonight = tonightAt(now);
  const freeze = snapshot.settings.releaseFreeze;
  const open = freezeReason(tonight, freeze) ? nextUnfrozen(tonight, freeze) : tonight;
  if (open && !slots.some((slot) => slot.at === open)) slots.push({ id: 'tonight', at: open });
  const best = bestReleaseTime(now, freeze);
  if (best && !slots.some((slot) => slot.at === best)) slots.push({ id: 'suggested', at: best });
  return slots;
}

/** Um passo do que o Maestro faz sozinho, com a hora em que acontece. */
export type AutoStep =
  | { kind: 'build-now' }
  | { kind: 'heads-up'; at: string }
  | { kind: 'release'; at: string }
  | { kind: 'health'; at: string; minutes: number }
  | { kind: 'if-worse' };

/** O que acontece sozinho, da hora em que a pessoa agenda até depois de a Subida ficar no ar. */
export function autoSteps(scheduledFor: string, healthMinutes: number | null): AutoStep[] {
  const at = new Date(scheduledFor).getTime();
  const steps: AutoStep[] = [{ kind: 'build-now' }, { kind: 'heads-up', at: new Date(at - RELEASE_HEADS_UP_MS).toISOString() }, { kind: 'release', at: scheduledFor }];
  if (healthMinutes !== null) steps.push({ kind: 'health', at: new Date(at + 20 * 60_000).toISOString(), minutes: healthMinutes });
  steps.push({ kind: 'if-worse' });
  return steps;
}
