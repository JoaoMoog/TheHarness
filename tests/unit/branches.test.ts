import { describe, expect, it } from 'vitest';
import { createSampleApi } from '@shared/adapters/sample/api';
import { deadBranches, reachOf, readTaskReach } from '@shared/domain/delivery/branch-health';
import type { RemoteBranch } from '@shared/domain/delivery/branch-health';
import { readChatRequests } from '@shared/domain/chat/requests';
import { t } from '@shared/presentation/textos';

const NOW = new Date(2026, 11, 18, 14, 0);
const ago = (days: number): string => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const branch = (name: string, days: number, merged: boolean): RemoteBranch => ({ name, sha: `${name}-sha`, lastCommitAt: ago(days), author: 'Ana', merged });

describe('onde está a subida', () => {
  it('só diz "já está" quando todos os repositórios conferidos estão', () => {
    const repos = [
      { repository: 'api', branch: 'feature/1', hml: true, prod: false },
      { repository: 'web', branch: 'feature/1', hml: true, prod: true },
    ];
    expect(reachOf({ at: ago(0), status: 'done', repos }, 'hml')).toBe(true);
    expect(reachOf({ at: ago(0), status: 'done', repos }, 'prod')).toBe(false);
    expect(reachOf({ at: ago(0), status: 'done', repos: [{ repository: 'api', branch: 'x', problem: 'sem clone' }] }, 'hml')).toBeUndefined();
    expect(reachOf(undefined, 'hml')).toBeUndefined();
  });

  it('uma conferência que estava rodando ao fechar volta do arquivo como falha', () => {
    const read = readTaskReach({ at: ago(0), status: 'running', repos: [{ repository: 'api', branch: 'b', hml: true }] });
    expect(read?.status).toBe('failed');
    expect(readTaskReach('lixo')).toBeUndefined();
  });

  it('o agente confere pelo git e guarda na tarefa', async () => {
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0 });
    const task = api.getSnapshot().tasks.find((each) => each.repositories.some((entry) => entry.branch))!;
    await api.checkReach([task.id]);
    const after = api.getSnapshot().tasks.find((each) => each.id === task.id)!;
    expect(after.reach?.status).toBe('done');
    expect(after.reach?.repos.length).toBeGreaterThan(0);
  });
});

describe('branches mortas', () => {
  const repository = { id: 'r1', environmentBranches: { dev: 'develop', hml: 'homolog', prod: 'main' } };

  it('acha as que já foram para produção e as paradas, sem ambientes, releases nem tarefas abertas', () => {
    const list = [
      branch('main', 1, true),
      branch('homolog', 1, true),
      branch('release/2026-12-01', 20, true),
      branch('feature/aberta', 90, true),
      branch('feature/subiu', 10, true),
      branch('feature/velha', 90, false),
      branch('feature/nova', 5, false),
    ];
    const tasks = [{ stage: 'doing', repositories: [{ repositoryId: 'r1', branch: 'feature/aberta' }] }] as never;
    const dead = deadBranches(list, { repository: repository as never, tasks, now: NOW });
    expect(dead.map((each) => [each.name, each.why])).toEqual([
      ['feature/subiu', 'merged'],
      ['feature/velha', 'old'],
    ]);
    expect(dead[1]!.days).toBe(90);
  });

  it('procurar e pedir para apagar vira um pedido em "Para aprovar", nada é apagado antes', async () => {
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0 });
    const repos = await api.findDeadBranches();
    const repo = repos.find((each) => each.branches.length > 0)!;
    expect(repo).toBeDefined();
    expect(repo.branches.some((each) => each.name === 'develop' || each.name === 'main')).toBe(false);
    const pick = repo.branches.slice(0, 2).map(({ name, sha, why }) => ({ name, sha, why }));
    await api.askDeleteBranches({ repositoryId: repo.repositoryId, branches: pick });
    const request = (api.getSnapshot().chatRequests ?? []).find((each) => each.origin === 'dead-branches')!;
    expect(request.status).toBe('waiting');
    expect(request.kind).toBe('branch-delete');
    expect(readChatRequests([request])).toHaveLength(1);
    expect(t.branches.request.title(repo.repository, pick.map((each) => each.name))).toContain(repo.repository);
  });
});
