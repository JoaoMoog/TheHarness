import { describe, expect, it } from 'vitest';
import { blocksRelease, homologLines, isStuck, nextRelease, teamOrder, worseAfterRelease } from '@shared/domain/control/dashboard';
import type { Release, Task } from '@shared/domain/model';
import type { BoardItem, ReleaseBoard } from '@shared/domain/delivery/release-board';

/** O Dashboard (0.124.0): o que responde às perguntas de quem abre o app, só lendo. */

const now = new Date('2026-12-19T10:00:00');
const release = (over: object): Release => ({ id: 'r1', status: 'scheduled', taskIds: [], ...over }) as unknown as Release;
const task = (id: string, consent?: boolean): Task => ({ id, ...(consent ? { consent: { evidence: 'ok no Teams', by: 'Ana' } } : {}) }) as unknown as Task;

describe('produção depois da última subida', () => {
  it('avisa quando a última subida das últimas 72 horas deixou produção pior', () => {
    const bad = release({ status: 'live', health: { verdict: 'bad', startedAt: '2026-12-18T20:00:00' } });
    expect(worseAfterRelease([bad], now)?.id).toBe('r1');
    const old = release({ status: 'live', health: { verdict: 'bad', startedAt: '2026-12-10T20:00:00' } });
    expect(worseAfterRelease([old], now)).toBeUndefined();
    const good = release({ status: 'live', health: { verdict: 'good', startedAt: '2026-12-18T20:00:00' } });
    expect(worseAfterRelease([good], now)).toBeUndefined();
  });
});

describe('o que sobe hoje', () => {
  it('diz o que falta: de acordo, conflito; a emergencial só avisa', () => {
    const board = { next: { releaseId: 'r1' } } as Pick<ReleaseBoard, 'next'>;
    const next = nextRelease(board, [release({ status: 'conflict', taskIds: ['a', 'b'], emergency: true })], [task('a', true), task('b')]);
    expect(next?.noConsent).toBe(1);
    expect(next?.issues).toEqual(['conflict', 'consent', 'emergency']);
    expect(next?.issues.filter(blocksRelease)).toEqual(['conflict', 'consent']);
    expect(nextRelease({ next: undefined } as Pick<ReleaseBoard, 'next'>, [], [])).toBeUndefined();
  });

  it('pronta quando nada falta', () => {
    const next = nextRelease({ next: { releaseId: 'r1' } } as Pick<ReleaseBoard, 'next'>, [release({ taskIds: ['a'] })], [task('a', true)]);
    expect(next?.issues).toEqual([]);
  });
});

describe('homologação', () => {
  it('a esquecida primeiro, com os dias desde que entrou', () => {
    const items = [
      { id: 'x', title: 'Nova', since: '2026-12-18T10:00:00' },
      { id: 'y', title: 'Esquecida', since: '2026-12-10T10:00:00', stale: true },
    ] as unknown as BoardItem[];
    const lines = homologLines({ columns: { testing: items } } as unknown as Pick<ReleaseBoard, 'columns'>, [], now);
    expect(lines.map((line) => (line.item as unknown as { id: string }).id)).toEqual(['y', 'x']);
    expect(lines.map((line) => line.days)).toEqual([9, 1]);
  });
});

describe('o time', () => {
  const member = (name: string, over: object) => ({ name, counts: { failed: 0 }, pulse: 'active', fronts: [], loose: [], lastAt: '2026-12-19T09:00:00', ...over });
  it('quem está travado vem primeiro', () => {
    const ana = member('Ana', { lastAt: '2026-12-19T09:50:00' });
    const bia = member('Bia', { counts: { failed: 1 } });
    const caio = member('Caio', { pulse: 'quiet', fronts: [{}] });
    expect(isStuck(bia as never)).toBe(true);
    expect(isStuck(caio as never)).toBe(true);
    expect(isStuck(ana as never)).toBe(false);
    expect(teamOrder([ana, bia, caio] as never[]).map((each: { name: string }) => each.name)).toEqual(['Bia', 'Caio', 'Ana']);
  });
});
