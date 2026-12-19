import { describe, expect, it } from 'vitest';
import { kpiTone, roomKpis } from '@shared/domain/control/kpis';
import { daySentence } from '@shared/domain/control/day-sentence';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

/** Os indicadores do alto da Sala (0.109.0): os mesmos números que a frase do dia contava, agora um por coisa. */
describe('indicadores do Dashboard', () => {
  const now = new Date('2026-12-18T14:00:00-03:00');
  const sample = buildSampleSnapshot(now);

  it('contam as tarefas, o que espera você, os erros em produção e as pipelines que falharam', () => {
    const kpis = roomKpis(sample, now, null);
    expect(kpis.tasks.count).toBeGreaterThan(0);
    expect(kpis.tasks.urgent).toBeLessThanOrEqual(kpis.tasks.count);
    expect(kpis.waiting.urgent).toBeLessThanOrEqual(kpis.waiting.count);
    // Os mesmos números da frase do dia (que continua no ícone da barra de tarefas).
    const parts = daySentence(sample, now, null).parts;
    const production = parts.find((part) => part.kind === 'production');
    expect(kpis.production).toBe(production ? production.count : 0);
    const waiting = parts.find((part) => part.kind === 'waiting');
    if (waiting) expect(kpis.waiting.count).toBe(waiting.count);
  });

  it('o sistema escolhido filtra as tarefas', () => {
    const all = roomKpis(sample, now, null).tasks.count;
    const one = roomKpis(sample, now, sample.systems[0]!.id).tasks.count;
    expect(one).toBeLessThanOrEqual(all);
  });

  it('a cor diz se está mal, se algo urgente espera ou se zerou', () => {
    const calm = { tasks: { count: 3, urgent: 0 }, waiting: { count: 0, urgent: 0 }, production: 0, failed: 0 };
    expect(kpiTone('production', calm)).toBe('ok');
    expect(kpiTone('failed', calm)).toBe('ok');
    expect(kpiTone('waiting', calm)).toBe('ok');
    expect(kpiTone('tasks', calm)).toBe('neutral');
    const bad = { tasks: { count: 3, urgent: 1 }, waiting: { count: 4, urgent: 2 }, production: 2, failed: 1 };
    expect(kpiTone('production', bad)).toBe('bad');
    expect(kpiTone('failed', bad)).toBe('bad');
    expect(kpiTone('waiting', bad)).toBe('warn');
    expect(kpiTone('tasks', bad)).toBe('warn');
    expect(kpiTone('clashes', bad, 2)).toBe('warn');
    expect(kpiTone('clashes', bad, 0)).toBe('neutral');
  });
});
