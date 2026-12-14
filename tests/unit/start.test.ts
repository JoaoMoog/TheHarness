import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import { startActions } from '@shared/application/tasks/start';
import type { Services } from '@shared/application/ports';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const NOW = new Date(2026, 10, 25, 9, 30);

function host(services: Services, start: Snapshot = buildSampleSnapshot(NOW)) {
  let snapshot = start;
  const actions = startActions({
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

describe('começar uma tarefa', () => {
  it('cria a branch a partir de produção em cada repositório marcado, começa a tarefa e abre o VS Code neles', async () => {
    const services = fakes();
    const branch = vi.spyOn(services.repos!, 'startBranch');
    const editor = vi.spyOn(services.repos!, 'openEditor');
    const app = host(services);
    const result = await app.actions.startTask({ taskId: 't-5133', repositoryIds: ['approver-web', 'approver-api'], branch: ' feature/5133-filtro ' });
    expect(result).toEqual({ keptChanges: [], editor: 'vscode' });
    expect(branch.mock.calls.map(([input]) => [input.branch, input.base])).toEqual([
      ['feature/5133-filtro', 'master'],
      ['feature/5133-filtro', 'master'],
    ]);
    const task = app.get().tasks.find((candidate) => candidate.id === 't-5133')!;
    expect(task.stage).toBe('doing');
    expect(task.repositories.map((entry) => [entry.repositoryId, entry.branch, entry.from])).toEqual([
      ['approver-web', 'feature/5133-filtro', 'master'],
      ['approver-api', 'feature/5133-filtro', 'master'],
    ]);
    expect(editor).toHaveBeenCalledWith([expect.stringMatching(/approver-web$/), expect.stringMatching(/approver-api$/)]);
  });

  it('parte da branch escolhida na hora: a de um ambiente em cada repositório, ou outra com o mesmo nome', async () => {
    const services = fakes();
    const branch = vi.spyOn(services.repos!, 'startBranch');
    const app = host(services);
    await app.actions.startTask({ taskId: 't-5133', repositoryIds: ['approver-web'], branch: 'feature/a', from: { environment: 'dev' } });
    await app.actions.startTask({ taskId: 't-5133', repositoryIds: ['approver-api'], branch: 'feature/b', from: { branch: ' release/2026-12 ' } });
    expect(branch.mock.calls.map(([input]) => input.base)).toEqual(['develop', 'release/2026-12']);
    expect(app.get().tasks.find((candidate) => candidate.id === 't-5133')!.repositories[0]?.from).toBe('release/2026-12');
  });

  it('diz onde o checkout ficou para a pessoa; um erro do Git não começa a tarefa', async () => {
    const services = fakes();
    vi.spyOn(services.repos!, 'startBranch').mockResolvedValueOnce({ result: 'kept-changes' });
    const app = host(services);
    expect((await app.actions.startTask({ taskId: 't-5133', repositoryIds: ['approver-web'], branch: 'feature/x' })).keptChanges).toEqual(['approver-web']);

    const broken = fakes();
    vi.spyOn(broken.repos!, 'startBranch').mockRejectedValue(new Error('git'));
    const other = host(broken);
    await expect(other.actions.startTask({ taskId: 't-5133', repositoryIds: ['approver-web'], branch: 'feature/x' })).rejects.toThrow();
    expect(other.get().tasks.find((candidate) => candidate.id === 't-5133')!.stage).toBe('todo');
  });

  it('"Abrir no VS Code" abre os repositórios da tarefa; sem nenhum aqui, não abre nada', async () => {
    const services = fakes();
    const editor = vi.spyOn(services.repos!, 'openEditor');
    const app = host(services);
    expect(await app.actions.openTaskInEditor('t-4540')).toBe('vscode');
    expect(editor).toHaveBeenCalledWith([expect.stringMatching(/portal-conciliacao$/)]);
    const noRepos = app.get().tasks.find((task) => task.repositories.length === 0)!;
    expect(await app.actions.openTaskInEditor(noRepos.id)).toBe('none');
  });
});
