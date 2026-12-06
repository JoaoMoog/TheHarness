import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { BrainEvent, BrainNote } from '@shared/domain/model';
import { createMemoryBrainStore } from '@shared/application/brain/brain-store';
import { createEngine } from '@shared/application/engine';
import { createMemoryStore } from '@shared/application/memory-store';
import { emptyState, toSnapshot } from '@shared/application/persisted';
import { fileOf } from '@shared/domain/brain/brain-file';
import { canUndo, tendNotes, undoBrain } from '@shared/domain/brain/brain-state';
import { createBrainFolder } from '../../src/main/persistence/brain-store';
import { tendWhenIdle } from '../../src/main/jobs/brain';

vi.mock('electron', () => ({ powerMonitor: { getSystemIdleTime: () => 0 } }));

const NOW = new Date(2026, 10, 25, 9, 0);
const AT = NOW.toISOString();
const daysAgo = (days: number): string => new Date(NOW.getTime() - days * 86_400_000).toISOString();
let sequence = 0;
const context = () => ({ now: AT, newId: (prefix: string) => `${prefix}-g${++sequence}` });

function note(id: string, text: string, extra: Partial<BrainNote> = {}): BrainNote {
  return {
    id,
    text,
    kind: 'how-it-works',
    systemId: 'portal',
    repositoryIds: [],
    paths: [],
    source: { kind: 'taught' },
    trust: 'high',
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    uses: 0,
    ...extra,
  };
}

const picture = (brain: BrainNote[]): Snapshot => ({ ...toSnapshot(emptyState()), brain });
const states = (snapshot: Snapshot): Array<[string, string, string]> => snapshot.brain.map((each) => [each.id, each.status, each.trust]);

describe('o jardineiro, com regras', () => {
  it('confia um pouco mais numa nota dita por outra pessoa que deu certo três vezes', () => {
    const said = note('said', 'A homologação cai às 22h para o backup.', { source: { kind: 'message', by: 'Marina' }, trust: 'low', goodUses: 3 });
    const fresh = note('fresh', 'O lote noturno roda às 23h.', { source: { kind: 'message', by: 'Marina' }, trust: 'low', goodUses: 2 });
    const tended = tendNotes(picture([said, fresh]), context());
    expect(states(tended)).toEqual([
      ['said', 'active', 'medium'],
      ['fresh', 'active', 'low'],
    ]);
    expect(tended.brain[0]!.goodUses).toBe(0);
    expect(tended.brainLog[0]).toMatchObject({ action: 'reinforced', by: 'gardener', noteId: 'said' });
  });

  it('arquiva o que ninguém usou por meses, mais tarde no caso do que a pessoa escreveu, e nunca o que está em uso', () => {
    const notes = [
      note('code-old', 'O cálculo antigo ficava no portal-api.', { source: { kind: 'code' }, trust: 'medium', createdAt: daysAgo(100), updatedAt: daysAgo(100) }),
      note('own-old', 'Marina é a dona do produto.', { createdAt: daysAgo(100), updatedAt: daysAgo(100) }),
      note('own-older', 'Carlos responde pelo Approver.', { createdAt: daysAgo(200), updatedAt: daysAgo(200) }),
      note('used', 'Todo PDF sai do portal-api.', { source: { kind: 'code' }, trust: 'medium', createdAt: daysAgo(200), updatedAt: daysAgo(200), lastUsedAt: daysAgo(10) }),
    ];
    const tended = tendNotes(picture(notes), context());
    expect(states(tended).map(([id, status]) => [id, status])).toEqual([
      ['code-old', 'archived'],
      ['own-old', 'active'],
      ['own-older', 'archived'],
      ['used', 'active'],
    ]);
    expect(tended.brainLog.find((event) => event.noteId === 'code-old')?.why).toBe('Ninguém usou nem confirmou em 90 dias: foi para as arquivadas.');
  });

  it('faz uma nota só de duas que dizem o mesmo, mantendo a mais confiável, e dá para desfazer', () => {
    const notes = [
      note('a', 'Todo PDF do Portal é gerado no portal-api, na pasta Reports.', { source: { kind: 'code' }, trust: 'medium', uses: 9 }),
      note('b', 'Todo PDF do Portal é gerado no portal-api, pasta Reports.'),
      note('c', 'Todo PDF do Approver é gerado no portal-api, pasta Reports.', { systemId: 'approver' }),
    ];
    const tended = tendNotes(picture(notes), context());
    expect(tended.brain.map((each) => [each.id, each.status, each.replacedBy])).toEqual([
      ['a', 'replaced', 'b'],
      ['b', 'active', undefined],
      ['c', 'active', undefined],
    ]);
    const event = tended.brainLog[0]!;
    expect(event).toMatchObject({ action: 'replaced', by: 'gardener', why: 'Dizia o mesmo que outra nota: ficou uma só.' });
    expect(canUndo(tended.brainLog, event)).toBe(true);
    expect(undoBrain(tended, event.id, context()).brain[0]!.status).toBe('active');
  });
});

describe('o jardineiro, no app', () => {
  it('confere os arquivos que as notas citam, cuida das notas, tira as palavras antigas do diário e escreve as páginas', async () => {
    const old: BrainEvent = { id: 'be-old', at: daysAgo(40), action: 'added', by: 'person', why: 'Você ensinou.', noteId: 'nt-1', after: fileOf(note('nt-1', 'Palavras antigas.')) };
    const brain = createMemoryBrainStore({
      notes: [
        fileOf(note('nt-1', 'Os limites ficam em src/limites.', { repositoryIds: ['pix-api'], paths: ['src/limites'] })),
        fileOf(note('nt-2', 'O lote ficava numa pasta apagada.', { repositoryIds: ['pix-api'], paths: ['src/apagado'] })),
      ],
      journal: [old],
    });
    const state = emptyState();
    state.repositories = [{ id: 'pix-api', name: 'pix-api', azureProject: 'PIX', localPath: 'D:\\pix-api', baseBranch: 'main', environmentBranches: { dev: '', hml: '', prod: '' } }];
    state.systems = [{ id: 'portal', name: 'Portal', cards: { azureProject: '', board: '' }, code: { azureProject: '' }, pipelines: { azureProject: '' }, repositoryIds: ['pix-api'], pipelineIds: [], aiAllowed: true }];
    const engine = await createEngine({
      store: createMemoryStore(state),
      brain,
      now: () => NOW,
      newId: (prefix) => `${prefix}-${++sequence}`,
      services: { repos: { find: async () => ({ searched: [], found: [] }), pathExists: async (_root, path) => !path.includes('apagado') } },
    });
    await engine.tendBrain();
    const notes = engine.getSnapshot().brain;
    expect(notes.find((each) => each.id === 'nt-1')).toMatchObject({ status: 'active', checkedAt: AT });
    expect(notes.find((each) => each.id === 'nt-2')).toMatchObject({ status: 'review', review: { why: 'missing-path', path: 'src/apagado' } });
    expect(engine.getSnapshot().brainLog.find((event) => event.noteId === 'nt-2')).toMatchObject({ by: 'gardener' });
    expect(brain.journal.find((event) => event.id === 'be-old')).not.toHaveProperty('after');
    expect(brain.pages.get('sistemas/portal.md')).toContain('Os limites ficam em src/limites.');
  });

  it('tira dos arquivos do diário as palavras com mais de um mês', async () => {
    const dir = join(await mkdtemp(join(tmpdir(), 'cerebro-')), 'cerebro');
    const folder = createBrainFolder({ dir, backups: join(dir, '..', 'backups'), now: () => NOW });
    await folder.load(AT);
    const old: BrainEvent = { id: 'be-1', at: daysAgo(40), action: 'added', by: 'person', why: 'Você ensinou.', noteId: 'nt-1', after: fileOf(note('nt-1', 'Palavras antigas.')) };
    const recent: BrainEvent = { ...old, id: 'be-2', at: daysAgo(2), after: fileOf(note('nt-2', 'Palavras novas.')), noteId: 'nt-2' };
    await folder.save({ notes: [], removed: [], events: [old, recent] });
    await folder.compact!(daysAgo(30));
    const all = (await Promise.all(['2026-10.jsonl', '2026-11.jsonl'].map((month) => readFile(join(dir, 'diario', month), 'utf8').catch(() => '')))).join('');
    expect(all).not.toContain('Palavras antigas.');
    expect(all).toContain('Palavras novas.');
    expect(all).toContain('"id":"be-1"');
  });

  it('roda só enquanto o computador está ocioso, e no máximo de tempos em tempos', async () => {
    vi.useFakeTimers();
    try {
      let idle = 0;
      const tend = vi.fn(async () => undefined);
      const stop = tendWhenIdle({ tend, idleSeconds: () => idle, lookEveryMs: 1000, idleFor: 300, atMostEveryMs: 60_000 });
      await vi.advanceTimersByTimeAsync(5000);
      expect(tend).not.toHaveBeenCalled();
      idle = 400;
      await vi.advanceTimersByTimeAsync(1000);
      expect(tend).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(tend).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(31_000);
      expect(tend).toHaveBeenCalledTimes(2);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
