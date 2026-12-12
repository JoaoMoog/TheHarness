import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Task } from '@shared/domain/model';
import { agentActions } from '@shared/application/ai/agents';
import { autopilotActions } from '@shared/application/ai/autopilot';
import type { Services } from '@shared/application/ports';
import { AUTO_AGENT_ORDER } from '@shared/domain/ai/autopilot';
import { PARALLEL_DEFAULT, PARALLEL_MAX, freeSlots, parallelLimitOf, readParallelAgents, sortWaiting } from '@shared/domain/ai/parallel';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { changeTask } from '@shared/domain/connections/connected-state';

const NOW = new Date(2026, 10, 25, 9, 30);

const fakes = (): Services => createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects });

/** Três cards de bug pré-validados, "A fazer": trabalho para três agentes. */
const BUGS = ['t-5133', 't-4533'];

function host(limit: number | undefined, extraBugs: readonly string[] = []) {
  let snapshot = buildSampleSnapshot(NOW);
  const model = snapshot.tasks.find((task) => task.id === 't-5133')!;
  for (const id of [...BUGS, ...extraBugs]) {
    snapshot = changeTask(snapshot, id, (task): Task => ({
      ...task,
      stage: 'todo',
      title: `Erro ao salvar (${id})`,
      prevalidation: task.prevalidation ?? model.prevalidation,
      systemId: model.systemId,
    }));
  }
  const modes = Object.fromEntries(AUTO_AGENT_ORDER.map((each) => [each, each === 'bug' ? 'propor' : 'desligado']));
  snapshot = { ...snapshot, settings: { ...snapshot.settings, agents: modes as Snapshot['settings']['agents'], ...(limit !== undefined ? { parallelAgents: limit } : {}) } };
  let most = 0;
  let sequence = 0;
  const base = {
    read: () => snapshot,
    write: (next: Snapshot) => {
      snapshot = next;
      most = Math.max(most, next.agentQueue?.running.length ?? 0);
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-p-${++sequence}` }),
    services: fakes(),
  };
  const agents = agentActions({ ...base, progressEveryMs: 0 });
  const autopilot = autopilotActions({ ...base, agents, cardEveryMs: 0, prEveryMs: 0 });
  return { autopilot, get: () => snapshot, most: () => most, task: (id: string) => snapshot.tasks.find((task) => task.id === id)! };
}

describe('o limite de agentes ao mesmo tempo', () => {
  it('vale 3 sem escolha, fica entre 1 e 6 e o arquivo só aceita inteiros nesse intervalo', () => {
    expect(parallelLimitOf(undefined)).toBe(PARALLEL_DEFAULT);
    expect(parallelLimitOf({ parallelAgents: 0 })).toBe(1);
    expect(parallelLimitOf({ parallelAgents: 40 })).toBe(PARALLEL_MAX);
    expect(readParallelAgents(2)).toBe(2);
    expect(readParallelAgents(7)).toBeUndefined();
    expect(readParallelAgents('3')).toBeUndefined();
    expect(freeSlots({ limit: 3, running: [{ id: 'bug:a', kind: 'bug', taskId: 'a', since: '' }] })).toBe(2);
  });

  it('a fila põe a revisão antes do bug, e quem chegou antes primeiro', () => {
    const sorted = sortWaiting([
      { id: 'bug:a', kind: 'bug', taskId: 'a', since: '2026-01-01T10:00:00Z' },
      { id: 'testPlan:b', kind: 'testPlan', taskId: 'b', since: '2026-01-01T09:00:00Z' },
      { id: 'review:c', kind: 'review', taskId: 'c', since: '2026-01-01T11:00:00Z' },
      { id: 'bug:d', kind: 'bug', taskId: 'd', since: '2026-01-01T08:00:00Z' },
    ]);
    expect(sorted.map((job) => job.id)).toEqual(['review:c', 'bug:d', 'bug:a', 'testPlan:b']);
  });

  it('o limite escolhido volta ao abrir o app', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const kept = migrate(JSON.parse(JSON.stringify(toPersisted({ ...snapshot, settings: { ...snapshot.settings, parallelAgents: 5 } }, NOW))));
    expect(toSnapshot(kept, [], new Set(), NOW).settings.parallelAgents).toBe(5);
  });
});

describe('vários agentes ao mesmo tempo', () => {
  it('dois bugs andam juntos numa conferida (antes era um por vez)', async () => {
    const app = host(undefined);
    await app.autopilot.tick();
    expect(app.most()).toBe(2);
    for (const id of BUGS) expect(app.task(id).reproduction?.status).toBe('done');
    // Terminou: as vagas se soltam e a fila fica vazia.
    expect(app.get().agentQueue).toMatchObject({ limit: PARALLEL_DEFAULT, running: [], waiting: [] });
  });

  it('com limite 1, o segundo espera na fila e entra na próxima conferida', async () => {
    const app = host(1);
    const first = app.autopilot.tick();
    // Enquanto o primeiro trabalha, o outro aparece esperando vaga.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const queue = app.get().agentQueue;
    expect(queue?.running).toHaveLength(1);
    expect(queue?.waiting.map((job) => job.kind)).toEqual(['bug']);
    await first;
    const done = BUGS.filter((id) => app.task(id).reproduction?.status === 'done');
    expect(done).toHaveLength(1);
    await app.autopilot.tick();
    expect(BUGS.every((id) => app.task(id).reproduction?.status === 'done')).toBe(true);
    expect(app.most()).toBe(1);
  });

  it('nunca dois trabalhos longos na mesma tarefa, e nada é feito duas vezes', async () => {
    const app = host(4);
    await Promise.all([app.autopilot.tick(), app.autopilot.tick()]);
    await app.autopilot.idle();
    for (const id of BUGS) expect(app.task(id).history.filter((entry) => /reproduz|segu/i.test(entry.text))).toHaveLength(1);
    const history = BUGS.map((id) => app.task(id).history.length);
    await app.autopilot.tick();
    expect(BUGS.map((id) => app.task(id).history.length)).toEqual(history);
  });
});
