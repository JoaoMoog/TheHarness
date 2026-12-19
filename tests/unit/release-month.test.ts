import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { releaseBoard, releaseMonth, shiftMonth } from '@shared/domain/delivery/release-board';

/** O calendário do mês no "O que sobe" (0.126.0): semanas de segunda a domingo, com o que já estava na semana. */

const NOW = new Date(2026, 11, 18, 14, 0);

describe('o calendário do mês', () => {
  it('monta as semanas de segunda a domingo e completa com os dias de fora', () => {
    const month = releaseMonth(buildSampleSnapshot(NOW), { now: NOW, month: '2026-12' });
    expect(month.month).toBe('2026-12');
    expect(month.weeks.every((week) => week.length === 7)).toBe(true);
    // Dezembro de 2026 começa numa terça: a primeira semana abre na segunda, 30 de novembro.
    expect(month.weeks[0]![0]).toMatchObject({ day: '2026-11-30', inMonth: false, weekday: 1 });
    expect(month.weeks.at(-1)!.at(-1)).toMatchObject({ day: '2027-01-03', weekday: 0 });
    expect(month.weeks.flat().filter((day) => day.today).map((day) => day.day)).toEqual(['2026-12-18']);
    expect(month.weeks.flat().find((day) => day.day === '2026-12-17')?.past).toBe(true);
  });

  it('traz o mesmo que a semana do quadro, nos mesmos dias', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const week = releaseBoard(snapshot, { now: NOW }).days;
    const days = new Map(releaseMonth(snapshot, { now: NOW }).weeks.flat().map((day) => [day.day, day]));
    for (const day of week) expect(days.get(day.day)?.events).toEqual(day.events);
  });

  it('anda de mês em mês, virando o ano', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
    expect(shiftMonth('2026-03', -14)).toBe('2025-01');
  });
});
