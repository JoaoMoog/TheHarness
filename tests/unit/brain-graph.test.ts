import { describe, expect, it } from 'vitest';
import type { BrainEvent, BrainNote, SystemDef, Task } from '@shared/domain/model';
import type { Snapshot } from '@shared/domain/snapshot';
import { HUB_ID, WROTE_RECENTLY_MS, brainActivity, brainGraph, noteNode, pathNode, relatedPairs, repositoryNode, shortPath, systemNode } from '@shared/domain/brain/graph';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const NOW = new Date('2026-12-11T15:00:00.000Z');
const LABELS = { hub: 'Vale para todos' };

function note(id: string, text: string, extra: Partial<BrainNote> = {}): BrainNote {
  return {
    id,
    text,
    kind: 'how-it-works',
    repositoryIds: [],
    paths: [],
    source: { kind: 'taught' },
    trust: 'high',
    status: 'active',
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    uses: 0,
    ...extra,
  };
}

const sample = (): Snapshot => buildSampleSnapshot(NOW);

describe('o mapa do Cérebro', () => {
  it('liga cada repositório ao sistema, cada nota ao repositório dela e cada arquivo citado à nota', () => {
    const snapshot = sample();
    const graph = brainGraph(snapshot, LABELS);
    const ids = new Set(graph.nodes.map((node) => node.id));
    for (const system of snapshot.systems) {
      expect(ids.has(systemNode(system.id))).toBe(true);
      for (const repositoryId of system.repositoryIds) {
        expect(graph.links.some((link) => link.kind === 'part-of' && [link.source, link.target].sort().join() === [systemNode(system.id), repositoryNode(repositoryId)].sort().join())).toBe(true);
      }
    }
    const active = snapshot.brain.filter((each) => each.status === 'active' || each.status === 'review');
    expect(graph.nodes.filter((node) => node.kind === 'note')).toHaveLength(active.length);
    // Toda ponta de ligação é um ponto do mapa, e nenhuma ligação se repete.
    for (const link of graph.links) {
      expect(ids.has(link.source)).toBe(true);
      expect(ids.has(link.target)).toBe(true);
    }
    expect(new Set(graph.links.map((link) => link.id)).size).toBe(graph.links.length);
  });

  it('uma nota de um sistema que não está no mapa (saiu, ou é de outro board) vai para o meio, sem derrubar a tela', () => {
    const snapshot: Snapshot = {
      ...sample(),
      brain: [
        note('a', 'O PDF do extrato é gerado no portal-api.', { systemId: 'portal', repositoryIds: ['portal-api'] }),
        note('b', 'O lote fecha às 18h.', { systemId: 'sistema-que-saiu', repositoryIds: ['repo-que-saiu'] }),
      ],
    };
    const graph = brainGraph(snapshot, LABELS);
    const ids = new Set(graph.nodes.map((node) => node.id));
    expect(ids.has(HUB_ID)).toBe(true);
    expect(graph.links.some((link) => link.kind === 'about' && [link.source, link.target].includes(noteNode('b')) && [link.source, link.target].includes(HUB_ID))).toBe(true);
    for (const link of graph.links) {
      expect(ids.has(link.source)).toBe(true);
      expect(ids.has(link.target)).toBe(true);
    }
  });

  it('deixa as arquivadas de fora, põe no meio o que vale para todos e liga duas notas que discordam', () => {
    const snapshot: Snapshot = {
      ...sample(),
      brain: [
        note('a', 'O PDF do extrato é gerado no portal-api.', { systemId: 'portal', repositoryIds: ['portal-api'], paths: ['src/Reports/Extrato'] }),
        note('b', 'O PDF do extrato agora sai do portal-web.', { systemId: 'portal', status: 'review', review: { why: 'conflict', with: 'a' } }),
        note('c', 'Prefiro pull requests pequenos.', { kind: 'preference' }),
        note('d', 'Uma regra antiga.', { status: 'archived' }),
      ],
    };
    const graph = brainGraph(snapshot, LABELS);
    const ids = graph.nodes.map((node) => node.id);
    expect(ids).not.toContain(noteNode('d'));
    expect(ids).toContain(HUB_ID);
    expect(graph.links.some((link) => link.kind === 'about' && link.source === noteNode('c') && link.target === HUB_ID)).toBe(true);
    expect(graph.links.some((link) => link.kind === 'cites' && link.target === pathNode('portal-api', 'src/Reports/Extrato'))).toBe(true);
    expect(graph.links.some((link) => link.kind === 'conflict')).toBe(true);
    // "portal-web" no texto: a nota fica ligada a esse repositório também.
    expect(graph.links.some((link) => link.kind === 'mentions' && link.source === noteNode('b') && link.target === repositoryNode('portal-web'))).toBe(true);
    expect(graph.nodes.find((node) => node.id === noteNode('b'))?.note?.status).toBe('review');
  });

  it('liga notas do mesmo assunto, no máximo três por nota', () => {
    const notes = [
      note('1', 'O boleto de segunda via usa o layout do banco.'),
      note('2', 'A segunda via do boleto é gerada pelo portal.'),
      note('3', 'O layout do boleto de segunda via mudou em novembro.'),
      note('4', 'A homologação cai às 22h.'),
    ];
    const pairs = relatedPairs(notes);
    expect(pairs.length).toBeGreaterThan(0);
    expect(pairs.flat()).not.toContain('4');
    const count = new Map<string, number>();
    for (const id of pairs.flat()) count.set(id, (count.get(id) ?? 0) + 1);
    expect(Math.max(...count.values())).toBeLessThanOrEqual(3);
  });

  it('encurta o caminho de um arquivo para caber no ponto', () => {
    expect(shortPath('src/Reports/Extrato')).toBe('Extrato');
    expect(shortPath('README.md')).toBe('README.md');
  });
});

describe('os agentes sobre o mapa', () => {
  it('sem ninguém trabalhando, o Cérebro está quieto', () => {
    const snapshot = sample();
    expect(brainActivity({ ...snapshot, brainLog: [], brainStudy: [], tasks: snapshot.tasks.map((task) => ({ ...task, prevalidation: undefined, reproduction: undefined, fix: undefined, testPlan: undefined })) }, NOW)).toEqual([]);
  });

  it('um agente numa tarefa lê as notas que vão com o pedido e os repositórios do sistema', () => {
    const snapshot = sample();
    const task = snapshot.tasks.find((each) => each.systemId && snapshot.brain.some((item) => item.systemId === each.systemId))!;
    const busy: Snapshot = {
      ...snapshot,
      brainLog: [],
      brainStudy: [],
      tasks: snapshot.tasks.map((each) =>
        each.id === task.id
          ? { ...each, testPlan: { status: 'running', startedAt: NOW.toISOString() } as never }
          : { ...each, prevalidation: undefined, reproduction: undefined, fix: undefined, testPlan: undefined },
      ),
    };
    const [reading] = brainActivity(busy, NOW);
    expect(reading).toMatchObject({ worker: 'tester', action: 'reading', taskId: task.id });
    const system = snapshot.systems.find((each: SystemDef) => each.id === task.systemId)!;
    for (const repositoryId of system.repositoryIds) expect(reading!.targets).toContain(repositoryNode(repositoryId));
    expect(reading!.targets.some((id) => id.startsWith('note:'))).toBe(true);
  });

  it('o leitor lendo um repositório, e quem acabou de escrever, só por alguns minutos', () => {
    const snapshot = sample();
    const quiet: Task[] = snapshot.tasks.map((task: Task) => ({ ...task, prevalidation: undefined, reproduction: undefined, fix: undefined, testPlan: undefined }));
    const written = snapshot.brain.find((each: BrainNote) => each.status === 'active')!;
    const event = (at: number): BrainEvent => ({ id: `e-${at}`, at: new Date(NOW.getTime() - at).toISOString(), action: 'added', by: 'collector', why: 'Aprendi.', noteId: written.id });
    const activity = brainActivity({ ...snapshot, tasks: quiet, brainStudy: [{ repositoryId: 'portal-api', state: 'reading' }], brainLog: [event(60_000), event(WROTE_RECENTLY_MS + 60_000)] }, NOW);
    expect(activity).toEqual([
      { id: 'study:portal-api', worker: 'reader', action: 'reading', targets: [repositoryNode('portal-api')] },
      { id: 'wrote:collector', worker: 'collector', action: 'writing', targets: [noteNode(written.id)], at: new Date(NOW.getTime() - 60_000).toISOString() },
    ]);
  });
});
