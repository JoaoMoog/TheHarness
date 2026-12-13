import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { commandContextOf, commandFromAi, parseCommand, whenOf } from '@shared/domain/control/command';
import { isoToZoned } from '@shared/domain/delivery/release';

// Quarta-feira, 25/11/2026, 11:00 em Brasília.
const NOW = new Date('2026-11-25T14:00:00Z');
const snapshot = buildSampleSnapshot(NOW);

describe('"Peça ao Maestro" entende dias da semana e datas', () => {
  it('um dia da semana quer dizer o próximo', () => {
    expect(isoToZoned(whenOf('sexta às 22h', NOW)!)).toBe('2026-11-27T22:00');
    expect(isoToZoned(whenOf('na segunda-feira 9:30', NOW)!)).toBe('2026-11-30T09:30');
    expect(isoToZoned(whenOf('terça 10h', NOW)!)).toBe('2026-12-01T10:00');
  });

  it('o dia de hoje vale enquanto a hora não passou; depois, é o da semana que vem', () => {
    expect(isoToZoned(whenOf('quarta às 22h', NOW)!)).toBe('2026-11-25T22:00');
    expect(isoToZoned(whenOf('quarta às 9h', NOW)!)).toBe('2026-12-02T09:00');
    expect(isoToZoned(whenOf('quarta que vem às 22h', NOW)!)).toBe('2026-12-02T22:00');
  });

  it('entende "depois de amanhã" e datas como 18/12, sem virar número de card', () => {
    expect(isoToZoned(whenOf('depois de amanhã 8h', NOW)!)).toBe('2026-11-27T08:00');
    expect(isoToZoned(whenOf('18/12 às 22h', NOW)!)).toBe('2026-12-18T22:00');
    expect(isoToZoned(whenOf('18/12/2026 22:00', NOW)!)).toBe('2026-12-18T22:00');
    expect(isoToZoned(whenOf('10/01 22h', NOW)!)).toBe('2027-01-10T22:00');
    expect(whenOf('31/02 22h', NOW)).toBeNull();
  });

  it('um dia sem hora não vale: o app não adivinha a hora', () => {
    expect(whenOf('sexta', NOW)).toBeNull();
    expect(whenOf('18/12', NOW)).toBeNull();
  });

  it('agenda a Subida pelo dia da semana', () => {
    const command = parseCommand('agenda a Subida do #4521 sexta às 22h', snapshot, NOW);
    expect(command).toMatchObject({ kind: 'release', taskIds: ['t-4521'] });
    expect(command?.kind === 'release' && command.scheduledFor ? isoToZoned(command.scheduledFor) : '').toBe('2026-11-27T22:00');
    expect(parseCommand('sobe o #4521 18/12/2026 22h', snapshot, NOW)).toMatchObject({ kind: 'release', taskIds: ['t-4521'] });
  });
});

describe('quando a regra não entende, o Copilot traduz e o app confere', () => {
  it('manda para a IA só os cards abertos (número e título), as pipelines e hoje com o dia da semana', () => {
    const context = commandContextOf(snapshot, NOW);
    expect(context.today).toBe('quarta-feira, 2026-11-25 11:00 (horário de Brasília)');
    expect(context.cards.some((card) => card.card === 4521)).toBe(true);
    expect(context.cards.length).toBeLessThanOrEqual(40);
    expect(context.pipelines.length).toBe(snapshot.pipelines.length);
  });

  const blank = { cards: [], environment: null, pipeline: null, day: null, time: null, minutes: null, text: null };

  it('aceita uma ordem que confere, também como texto JSON', () => {
    expect(commandFromAi({ ...blank, kind: 'promote', cards: [4521], environment: 'hml' }, snapshot, NOW)).toEqual({ kind: 'promote', taskId: 't-4521', environment: 'hml' });
    expect(commandFromAi(JSON.stringify({ ...blank, kind: 'focus', minutes: 45 }), snapshot, NOW)).toEqual({ kind: 'focus', minutes: 45 });
    const release = commandFromAi({ ...blank, kind: 'release', cards: [4521], environment: 'prod', day: '2026-11-27', time: '22:00' }, snapshot, NOW);
    expect(release?.kind === 'release' && release.scheduledFor ? isoToZoned(release.scheduledFor) : '').toBe('2026-11-27T22:00');
    const pipeline = snapshot.pipelines[0]!;
    expect(commandFromAi({ ...blank, kind: 'run', pipeline: pipeline.name }, snapshot, NOW)).toEqual({ kind: 'run', pipelineId: pipeline.id });
  });

  it('recusa o que não confere: card que não existe, pipeline inventada, hora que passou, ambiente errado, "none"', () => {
    expect(commandFromAi({ ...blank, kind: 'open', cards: [999999] }, snapshot, NOW)).toBeNull();
    expect(commandFromAi({ ...blank, kind: 'run', pipeline: 'pipeline-inventada' }, snapshot, NOW)).toBeNull();
    expect(commandFromAi({ ...blank, kind: 'release', cards: [4521], day: '2026-11-25', time: '08:00' }, snapshot, NOW)).toBeNull();
    expect(commandFromAi({ ...blank, kind: 'release', cards: [4521], day: '2026-11-27', time: null }, snapshot, NOW)).toBeNull();
    expect(commandFromAi({ ...blank, kind: 'promote', cards: [4521], environment: 'prod' }, snapshot, NOW)).toBeNull();
    expect(commandFromAi({ ...blank, kind: 'focus', minutes: 600 }, snapshot, NOW)).toBeNull();
    expect(commandFromAi({ ...blank, kind: 'none' }, snapshot, NOW)).toBeNull();
    expect(commandFromAi({ kind: 'apagar-tudo' }, snapshot, NOW)).toBeNull();
    expect(commandFromAi('não é json', snapshot, NOW)).toBeNull();
  });
});
