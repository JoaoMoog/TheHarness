import { describe, expect, it } from 'vitest';
import type { Task } from '@shared/domain/model';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { SLOT_HOURS, firstFree, scheduleCandidates, scheduleWeek, slotAt } from '@shared/domain/delivery/schedule-slots';
import { zonedToIso } from '@shared/domain/delivery/release';
import { PLACES, hashFor, parseHash, placeOf } from '@shared/contracts/routes';
import { t } from '@shared/presentation/textos';

const NOW = new Date('2026-12-18T14:00:00.000Z');

describe('Agendar subidas: o lugar no menu', () => {
  it('tem lugar próprio, logo depois de Tarefas, no endereço #agendar', () => {
    expect(PLACES.map((place) => place.id).slice(0, 3)).toEqual(['room', 'tasks', 'schedule']);
    expect(t.nav.place.schedule).toBe('Gestão de release');
    expect(hashFor({ screen: 'schedule' })).toBe('#agendar');
    expect(parseHash('#agendar')).toEqual({ screen: 'schedule' });
    expect(placeOf({ screen: 'schedule' })).toBe('schedule');
  });
});

describe('Agendar subidas: o que pode subir', () => {
  it('homologação: as que ainda não entraram; produção: as que estão em homologação, com o motivo de quem não pode', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const hml = scheduleCandidates(snapshot, 'hml');
    expect(hml.length).toBeGreaterThan(0);
    expect(hml.every((each) => each.task.promotions.hml.status !== 'live')).toBe(true);
    const prod = scheduleCandidates(snapshot, 'prod');
    expect(prod.every((each) => each.task.promotions.hml.status === 'live')).toBe(true);
    // As prontas primeiro.
    const firstBlocked = prod.findIndex((each) => each.blocked);
    if (firstBlocked >= 0) expect(prod.slice(firstBlocked).every((each) => each.blocked)).toBe(true);
  });
});

describe('Agendar subidas: cada horário diz se dá', () => {
  const snapshot = buildSampleSnapshot(NOW);
  const task = snapshot.tasks.find((each) => each.promotions.hml.status === 'not-started' && each.repositories.length > 0)!;

  it('a grade tem cinco dias úteis com as horas do destino', () => {
    const days = scheduleWeek(snapshot, { target: 'hml', taskIds: [], now: NOW });
    expect(days).toHaveLength(5);
    expect(days.every((day) => day.weekday >= 1 && day.weekday <= 5)).toBe(true);
    expect(days[1]!.slots).toHaveLength(SLOT_HOURS.hml.length);
    expect(scheduleWeek(snapshot, { target: 'prod', taskIds: [], now: NOW })[1]!.slots).toHaveLength(SLOT_HOURS.prod.length);
  });

  it('horário que passou fecha', () => {
    expect(slotAt(snapshot, { target: 'hml', at: '2026-12-18T10:00:00.000Z', taskIds: [], now: NOW })).toMatchObject({ state: 'closed', reasons: [{ kind: 'past' }] });
  });

  it('um aviso de homologação do time ocupa o horário e diz quem e até quando', () => {
    const at = zonedToIso('2026-12-21T10:00')!;
    const project = snapshot.repositories.find((each) => each.id === task.repositories[0]!.repositoryId)!.azureProject;
    const notices = [{ id: '1', cardId: 1, project, start: zonedToIso('2026-12-21T08:00')!, end: zonedToIso('2026-12-21T18:00')!, reason: 'Sprint 42 com o financeiro', by: 'Ana', createdAt: NOW.toISOString(), url: '' }];
    const slot = slotAt({ ...snapshot, homologNotices: notices }, { target: 'hml', at, taskIds: [task.id], now: NOW });
    expect(slot.state).toBe('busy');
    expect(slot.reasons[0]).toMatchObject({ kind: 'notice', by: 'Ana' });
  });

  it('outra entrada marcada perto ocupa; longe, não', () => {
    const at = zonedToIso('2026-12-22T14:00')!;
    const other = snapshot.tasks.find((each) => each.id !== task.id)!;
    const marked: Task = { ...other, promotions: { ...other.promotions, hml: { ...other.promotions.hml, status: 'scheduled', scheduledFor: zonedToIso('2026-12-22T14:30')! } } };
    const state = { ...snapshot, homologNotices: [], tasks: snapshot.tasks.map((each) => (each.id === other.id ? marked : each)) };
    expect(slotAt(state, { target: 'hml', at, taskIds: [task.id], now: NOW }).reasons.some((reason) => reason.kind === 'near')).toBe(true);
    expect(slotAt(state, { target: 'hml', at: zonedToIso('2026-12-22T09:00')!, taskIds: [task.id], now: NOW }).reasons.some((reason) => reason.kind === 'near')).toBe(false);
  });

  it('produção num dia congelado fecha, com a regra', () => {
    const settings = { ...snapshot.settings, releaseFreeze: { ...snapshot.settings.releaseFreeze!, weekdays: [1, 2, 3, 4, 5] } };
    const slot = slotAt({ ...snapshot, settings }, { target: 'prod', at: zonedToIso('2026-12-22T20:00')!, taskIds: [], now: NOW });
    expect(slot.state).toBe('closed');
    expect(slot.reasons[0]?.kind).toBe('freeze');
  });

  it('o primeiro livre é sugerido', () => {
    const days = scheduleWeek({ ...snapshot, homologNotices: [] }, { target: 'hml', taskIds: [], now: NOW });
    const free = firstFree(days);
    expect(free?.state).toBe('free');
    expect(new Date(free!.at).getTime()).toBeGreaterThan(NOW.getTime());
  });
});
