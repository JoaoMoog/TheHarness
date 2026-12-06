import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import { freshnessActions } from '@shared/application/tasks/freshness';
import type { Services } from '@shared/application/ports';
import { BEHIND_AFTER_COMMITS, buildOverview } from '@shared/domain/tasks/overview';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const NOW = new Date(2026, 10, 25, 9, 30);

/** O exemplo sem o que já se sabia das branches: o motor é que tem de descobrir. */
function fresh(): Snapshot {
  const snapshot = buildSampleSnapshot(NOW);
  return {
    ...snapshot,
    tasks: snapshot.tasks.map((task) => ({
      ...task,
      repositories: task.repositories.map(({ freshness: _known, ...entry }) => entry),
    })),
  };
}

function host(services: Services, start: Snapshot) {
  let snapshot = start;
  const actions = freshnessActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix) => `${prefix}-new` }),
    services,
  });
  return { actions, get: () => snapshot };
}

const fakes = (): Services => createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects });
const entryOf = (snapshot: Snapshot, taskId: string) => snapshot.tasks.find((task) => task.id === taskId)!.repositories[0]!;
const branchAlerts = (snapshot: Snapshot) => buildOverview(snapshot, NOW, null).attention.filter((item) => item.kind === 'branch-behind');

describe('a branch da tarefa atrás da de desenvolvimento', () => {
  it('confere só as tarefas em andamento, contra a branch dev do repositório, e guarda o que achou', async () => {
    const services = fakes();
    const check = vi.spyOn(services.repos!, 'branchFreshness');
    const app = host(services, fresh());
    await app.actions.tick(true);
    const doing = app.get().tasks.filter((task) => task.stage === 'doing' && task.repositories.length > 0);
    expect(check).toHaveBeenCalled();
    expect(check.mock.calls.every(([input]) => input.base === 'develop')).toBe(true);
    expect(entryOf(app.get(), 't-4498').freshness).toMatchObject({ base: 'develop', behind: 3, conflicts: ['src/Boletos/Juros.cs', 'src/Boletos/SegundaVia.cs'] });
    expect(entryOf(app.get(), 't-4540').freshness).toMatchObject({ behind: 8, conflicts: [] });
    expect(doing.length).toBeGreaterThan(0);
    const todo = app.get().tasks.filter((task) => task.stage !== 'doing');
    expect(todo.every((task) => task.repositories.every((entry) => entry.freshness === undefined))).toBe(true);
  });

  it('não confere de novo antes do tempo, a não ser que peçam', async () => {
    const services = fakes();
    const check = vi.spyOn(services.repos!, 'branchFreshness');
    const app = host(services, fresh());
    await app.actions.tick();
    const calls = check.mock.calls.length;
    await app.actions.tick();
    expect(check.mock.calls.length).toBe(calls);
    await app.actions.tick(true);
    expect(check.mock.calls.length).toBe(calls * 2);
  });

  it('avisa do conflito sempre, e de branch atrasada só a partir de alguns commits', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const alerts = branchAlerts(snapshot);
    expect(alerts).toContainEqual(expect.objectContaining({ taskId: 't-4498', repository: 'portal-api', conflicts: ['src/Boletos/Juros.cs', 'src/Boletos/SegundaVia.cs'] }));
    expect(alerts).toContainEqual(expect.objectContaining({ taskId: 't-4540', repository: 'portal-conciliacao', base: 'develop', behind: 8, conflicts: [] }));

    const little: Snapshot = {
      ...snapshot,
      tasks: snapshot.tasks.map((task) =>
        task.id === 't-4540'
          ? { ...task, repositories: task.repositories.map((entry) => ({ ...entry, freshness: { ...entry.freshness!, behind: BEHIND_AFTER_COMMITS - 1 } })) }
          : task,
      ),
    };
    expect(branchAlerts(little).map((item) => item.taskId)).not.toContain('t-4540');
  });

  it('"Atualizar com a dev" junta, confere de novo e o aviso some; com conflito, não mexe', async () => {
    const services = fakes();
    const app = host(services, buildSampleSnapshot(NOW));
    expect(await app.actions.updateTaskBranch('t-4540')).toEqual([{ repository: 'portal-conciliacao', result: 'merged', conflicts: [] }]);
    expect(entryOf(app.get(), 't-4540').freshness).toMatchObject({ behind: 0, conflicts: [] });
    expect(branchAlerts(app.get()).map((item) => item.taskId)).not.toContain('t-4540');

    const [conflict] = await app.actions.updateTaskBranch('t-4498');
    expect(conflict).toMatchObject({ repository: 'portal-api', result: 'conflict' });
    expect(branchAlerts(app.get()).map((item) => item.taskId)).toContain('t-4498');
  });
});
