import { describe, expect, it } from 'vitest';
import { PROD_DAYS, environmentsBoard, furthestLive } from '@shared/domain/control/environments-board';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import type { Task } from '@shared/domain/tasks/model';

/** O painel dos ambientes da Sala (0.115.0): o que está em cada ambiente, o que está subindo e o que parou. */
describe('painel dos ambientes', () => {
  const now = new Date('2026-12-18T14:00:00-03:00');
  const sample = buildSampleSnapshot(now);
  const base = sample.tasks[0]!;

  function task(id: string, promotions: Partial<Record<'dev' | 'hml' | 'prod', Task['promotions']['dev']>>, extra: Partial<Task> = {}): Task {
    return { ...base, id, cardId: undefined, title: id, stage: 'doing', archivedAt: undefined, promotions: { ...base.promotions, dev: { status: 'idle' }, hml: { status: 'idle' }, prod: { status: 'idle' }, ...promotions }, ...extra } as Task;
  }

  it('cada tarefa conta só no ambiente mais adiantado aonde chegou', () => {
    const inHml = task('a', { dev: { status: 'live' }, hml: { status: 'live', updatedAt: '2026-12-17T10:00:00-03:00' } });
    expect(furthestLive(inHml)).toBe('hml');
    const board = environmentsBoard({ tasks: [inHml] }, now, null);
    expect(board.map((env) => env.environment)).toEqual(['dev', 'hml', 'prod']);
    expect(board[0]!.here).toHaveLength(0);
    expect(board[1]!.here.map((each) => each.id)).toEqual(['a']);
    expect(board[1]!.tone).toBe('ok');
    expect(board[2]!.tone).toBe('empty');
  });

  it('o que está subindo e o que parou aparecem, e parar pinta o ambiente de vermelho', () => {
    const moving = task('b', { dev: { status: 'live' }, hml: { status: 'pipeline-running' } });
    const stuck = task('c', { dev: { status: 'live' }, hml: { status: 'pipeline-failed' } });
    const hml = environmentsBoard({ tasks: [moving, stuck] }, now, null)[1]!;
    expect(hml.moving.map((each) => each.id)).toEqual(['b']);
    expect(hml.stuck.map((each) => each.id)).toEqual(['c']);
    expect(hml.tone).toBe('bad');
  });

  it(`produção só mostra o que subiu nos últimos ${PROD_DAYS} dias; concluída sai de dev e homologação`, () => {
    const recent = task('d', { prod: { status: 'live', updatedAt: '2026-12-16T10:00:00-03:00' } });
    const old = task('e', { prod: { status: 'live', updatedAt: '2026-11-01T10:00:00-03:00' } });
    const done = task('f', { dev: { status: 'live' } }, { stage: 'done' });
    const board = environmentsBoard({ tasks: [recent, old, done] }, now, null);
    expect(board[2]!.here.map((each) => each.id)).toEqual(['d']);
    expect(board[0]!.here).toHaveLength(0);
  });

  it('o sistema escolhido filtra, e o exemplo tem o que mostrar', () => {
    const all = environmentsBoard(sample, now, null);
    const total = all.reduce((sum, env) => sum + env.here.length + env.moving.length + env.stuck.length, 0);
    expect(total).toBeGreaterThan(0);
    const none = environmentsBoard(sample, now, 'sistema-que-nao-existe');
    expect(none.every((env) => env.tone === 'empty')).toBe(true);
  });
});
