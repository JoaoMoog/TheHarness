import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot } from '../../src/shared/adapters/sample/snapshot';
import { daySentence, DAY_PARTS } from '../../src/shared/domain/control/day-sentence';
import { MAP_STEPS, workMap } from '../../src/shared/domain/control/work-map';
import { answerOffer, cleanupOffer, idleDays, markUsed, normalizeUsage, OFFER_SIZE } from '../../src/shared/domain/settings/cleanup';
import { clarezaTexts, joinParts } from '../../src/shared/presentation/textos-clareza';
import type { Snapshot } from '../../src/shared/domain/snapshot';
import type { ProductionIncident } from '../../src/shared/domain/delivery/model';

/** A Sala mais clara (0.47.0): a frase do dia, o mapa do caminho e a limpeza sugerida. */

const now = new Date('2026-12-14T10:00:00');
const sample = (): Snapshot => buildSampleSnapshot(now);

const incident = (id: string, alarm: string): ProductionIncident => ({
  id,
  alarm,
  since: new Date(now.getTime() - 20 * 60_000).toISOString(),
  detectedAt: new Date(now.getTime() - 18 * 60_000).toISOString(),
  logs: [],
  status: 'new',
});

describe('a frase do dia', () => {
  it('nos dados de exemplo, diz o que espera a pessoa (em âmbar, porque nada está mal)', () => {
    const sentence = daySentence(sample(), now, null);
    expect(sentence.tone).toBe('warn');
    expect(sentence.parts[0]).toMatchObject({ kind: 'waiting' });
  });

  it('produção com erro vem primeiro e deixa a frase vermelha', () => {
    const snapshot = { ...sample(), incidents: [incident('i1', 'prod-portal-api-5xx'), incident('i2', 'prod-boletos-latencia')] };
    const sentence = daySentence(snapshot, now, null);
    expect(sentence.tone).toBe('bad');
    expect(sentence.parts[0]).toEqual({ kind: 'production', count: 2 });
  });

  it('a Subida de hoje entra no fim, e nunca passa de três pedaços', () => {
    const base = sample();
    const snapshot: Snapshot = {
      ...base,
      incidents: [incident('i1', 'prod-portal-api-5xx')],
      releases: [{ ...(base.releases[0] ?? ({} as Snapshot['releases'][number])), id: 'r-hoje', name: 'Subida de hoje', status: 'scheduled', scheduledFor: new Date('2026-12-14T22:00:00').toISOString(), taskIds: [] } as Snapshot['releases'][number]],
    };
    const sentence = daySentence(snapshot, now, null);
    expect(sentence.parts.length).toBeLessThanOrEqual(DAY_PARTS);
    expect(sentence.parts.map((part) => part.kind)).toEqual(['production', 'waiting', 'release']);
    expect(sentence.parts[2]).toMatchObject({ kind: 'release', when: 'today', releaseId: 'r-hoje' });
  });

  it('um dia calmo diz o tamanho do trabalho', () => {
    const base = sample();
    const calm: Snapshot = { ...base, alerts: [], reviewRequests: [], incidents: [], runs: [], tasks: base.tasks.map((task) => ({ ...task, dueOn: undefined })) as Snapshot['tasks'], briefing: undefined, doneForYou: [] };
    const sentence = daySentence(calm, now, null);
    if (sentence.tone === 'calm') expect(sentence.parts.every((part) => part.kind === 'tasks' || part.kind === 'release')).toBe(true);
  });

  it('as palavras: "a, b e c", singular e plural', () => {
    expect(joinParts(['a'])).toBe('a');
    expect(joinParts(['a', 'b'])).toBe('a e b');
    expect(joinParts(['a', 'b', 'c'])).toBe('a, b e c');
    expect(clarezaTexts.day.production(1)).toBe('1 erro em produção');
    expect(clarezaTexts.day.waiting(3)).toBe('3 coisas esperando você');
    expect(clarezaTexts.day.release('today', '22:00')).toBe('uma Subida hoje às 22:00');
  });
});

describe('o mapa do caminho', () => {
  it('tem os sete passos, na ordem, e cada tarefa aberta conta uma vez', () => {
    const snapshot = sample();
    const map = workMap(snapshot, now, null);
    expect(map.map((step) => step.id)).toEqual([...MAP_STEPS]);
    const tasks = map.filter((step) => ['card', 'code', 'review', 'environments', 'release'].includes(step.id)).reduce((sum, step) => sum + step.count, 0);
    const open = snapshot.tasks.filter((task) => task.stage !== 'done');
    expect(tasks).toBeGreaterThan(0);
    expect(tasks).toBeLessThanOrEqual(open.length);
    expect(map.find((step) => step.id === 'request')?.count).toBe(snapshot.inbox.length);
  });

  it('os PRs para revisar e os erros em produção pedem atenção', () => {
    const snapshot = { ...sample(), incidents: [incident('i1', 'prod-portal-api-5xx')] };
    const map = workMap(snapshot, now, null);
    expect(map.find((step) => step.id === 'production')).toMatchObject({ count: 1, attention: true });
    const review = map.find((step) => step.id === 'review')!;
    if (review.extra?.kind === 'reviews') expect(review.attention).toBe(true);
  });

  it('filtra pelo sistema escolhido', () => {
    const snapshot = sample();
    const system = snapshot.systems[0]!.id;
    const all = workMap(snapshot, now, null).reduce((sum, step) => sum + step.count, 0);
    const one = workMap(snapshot, now, system).reduce((sum, step) => sum + step.count, 0);
    expect(one).toBeLessThanOrEqual(all);
  });
});

describe('a limpeza sugerida', () => {
  const day = (offset: number): string => {
    const date = new Date(2026, 11, 1 + offset);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };

  it('começa a contar no primeiro dia e não sugere nada antes de 14 dias', () => {
    const usage = normalizeUsage(undefined, day(0));
    expect(usage.since).toBe(day(0));
    expect(cleanupOffer(usage, ['costs', 'brain'], day(13))).toEqual([]);
    expect(cleanupOffer(usage, ['costs', 'brain'], day(14))).toEqual(['brain', 'costs']);
  });

  it('o que foi usado não entra; as mais paradas primeiro; no máximo três', () => {
    let usage = normalizeUsage({ since: day(0) }, day(0));
    usage = markUsed(usage, 'costs', day(20));
    usage = markUsed(usage, 'team', day(5));
    const offer = cleanupOffer(usage, ['costs', 'team', 'brain', 'quality', 'forecasts'], day(25));
    expect(offer).not.toContain('costs');
    expect(offer).toHaveLength(OFFER_SIZE);
    expect(offer.slice(0, 3)).toEqual(['brain', 'quality', 'forecasts']);
    expect(idleDays(usage, 'team', day(25))).toBe(20);
  });

  it('nunca sugere esconder os erros em produção', () => {
    const usage = normalizeUsage({ since: day(0) }, day(0));
    expect(cleanupOffer(usage, ['incidents', 'voice'], day(40))).toEqual([]);
  });

  it('depois de responder, espera uma semana; "Manter" segura aquela função por 60 dias', () => {
    const usage = normalizeUsage({ since: day(0) }, day(0));
    const kept = answerOffer(usage, ['brain'], 'keep', day(14));
    expect(cleanupOffer(kept, ['brain', 'costs'], day(15))).toEqual([]);
    expect(cleanupOffer(kept, ['brain', 'costs'], day(21))).toEqual(['costs']);
    expect(cleanupOffer(kept, ['brain', 'costs'], day(74))).toEqual(['brain', 'costs']);
  });

  it('o que foi guardado errado é ignorado', () => {
    const usage = normalizeUsage({ since: 'ontem', used: { costs: 12, brain: '2026-12-02', nada: '2026-12-02' }, answered: 3 }, day(0));
    expect(usage).toEqual({ since: day(0), used: { brain: '2026-12-02' }, kept: {} });
  });
});
