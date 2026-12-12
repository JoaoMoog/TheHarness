import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import { driftActions } from '@shared/application/delivery/drift';
import type { Services } from '@shared/application/ports';
import { driftBranches, driftPairs, mergeDrift } from '@shared/domain/delivery/drift';
import { buildOverview } from '@shared/domain/tasks/overview';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { findGit, runGit } from '../../src/main/adapters/git/git';
import { createReposService } from '../../src/main/adapters/git/repos';

const NOW = new Date(2026, 11, 9, 9, 30);

describe('quais ambientes comparar', () => {
  it('pula as branches vazias e as repetidas, e compara cada ambiente com todos os de antes', () => {
    expect(driftBranches({ environmentBranches: { dev: 'develop', hml: 'homolog', prod: 'main' } })).toEqual({ dev: 'develop', hml: 'homolog', prod: 'main' });
    expect(driftBranches({ environmentBranches: { dev: 'develop', hml: '', prod: 'develop' } })).toEqual({ dev: 'develop' });
    expect(driftPairs({ dev: 'develop', hml: 'homolog', prod: 'main' })).toEqual([
      { upper: 'prod', lower: 'hml' },
      { upper: 'prod', lower: 'dev' },
      { upper: 'hml', lower: 'dev' },
    ]);
    expect(driftPairs({ dev: 'develop', prod: 'main' })).toEqual([{ upper: 'prod', lower: 'dev' }]);
    expect(driftPairs({ dev: 'develop' })).toEqual([]);
  });

  it('junta o que cada par achou num commit só, do mais novo para o mais antigo', () => {
    const hotfix = { sha: 'a1', subject: 'hotfix', author: 'Rafa', at: '2026-12-08T10:00:00Z' };
    const direto = { sha: 'b2', subject: 'direto em homologação', author: 'Ana', at: '2026-12-01T10:00:00Z' };
    const merged = mergeDrift(
      [
        { upper: 'prod', lower: 'hml', commits: [hotfix] },
        { upper: 'prod', lower: 'dev', commits: [hotfix, direto] },
        { upper: 'hml', lower: 'dev', commits: [direto] },
      ],
      (sha) => (sha === 'a1' ? ['prod'] : ['hml', 'prod']),
    );
    expect(merged).toEqual([
      { ...hotfix, foundIn: ['prod'], missingIn: ['dev', 'hml'] },
      { ...direto, foundIn: ['prod', 'hml'], missingIn: ['dev'] },
    ]);
  });
});

/** O exemplo sem o que já se sabia: o motor é que tem de descobrir. */
const fresh = (): Snapshot => ({ ...buildSampleSnapshot(NOW), drift: [] });

function host(services: Services, start: Snapshot) {
  let snapshot = start;
  const actions = driftActions({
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

describe('a divergência conferida pelo motor', () => {
  it('confere cada repositório clonado, guarda o que achou e avisa em "Precisa de você"', async () => {
    const services = fakes();
    const look = vi.spyOn(services.repos!, 'environmentDrift');
    const app = host(services, fresh());
    await app.actions.tick(true);
    expect(look).toHaveBeenCalledWith(expect.objectContaining({ branches: { dev: 'develop', hml: 'homologation', prod: 'main' } }));
    const drift = app.get().drift!;
    expect(drift.find((each) => each.repositoryId === 'portal-api')?.commits).toHaveLength(1);
    expect(drift.find((each) => each.repositoryId === 'portal-web')?.commits).toEqual([]);
    const alerts = buildOverview(app.get(), NOW, null).attention.filter((item) => item.kind === 'environment-drift');
    expect(alerts).toEqual([{ kind: 'environment-drift', severity: 'warning', repositoryId: 'portal-api', repository: 'portal-api', count: 1 }]);

    // De novo antes do tempo: nada; com `force`, sim.
    look.mockClear();
    await app.actions.tick();
    expect(look).not.toHaveBeenCalled();
  });

  it('"Levar para a dev" abre o pull request para a develop, e o aviso some', async () => {
    const services = fakes();
    const pr = vi.spyOn(services.azure!, 'createPullRequest');
    const prepare = vi.spyOn(services.repos!, 'prepareBringBack');
    const app = host(services, fresh());
    await app.actions.tick(true);
    const sha = app.get().drift!.find((each) => each.repositoryId === 'portal-api')!.commits[0]!.sha;
    await app.actions.bringBackDrift({ repositoryId: 'portal-api', sha });
    expect(prepare).toHaveBeenCalledWith(expect.objectContaining({ base: 'develop', commit: sha, branch: `volta/${sha.slice(0, 8)}` }));
    expect(pr).toHaveBeenCalledWith(expect.any(String), 'Pagamentos MM', 'portal-api', expect.objectContaining({ source: `volta/${sha.slice(0, 8)}`, target: 'develop' }));
    expect(pr.mock.calls[0]![3]).not.toHaveProperty('autoComplete');
    const back = app.get().drift!.find((each) => each.repositoryId === 'portal-api')!.bringBack![sha]!;
    expect(back.status).toBe('pr-open');
    expect(back.pullRequest?.url).toBeTruthy();
    // Vai para "O que o Maestro fez por você", com "Desfazer" (abandonar o PR).
    expect(app.get().doneForYou?.[0]).toMatchObject({ kind: 'drift-pr', url: back.pullRequest?.url, undo: { kind: 'abandon-pr', repository: 'portal-api', pullRequestId: back.pullRequest?.id } });
    expect(buildOverview(app.get(), NOW, null).attention.some((item) => item.kind === 'environment-drift')).toBe(false);
    // Uma segunda vez não abre outro.
    await app.actions.bringBackDrift({ repositoryId: 'portal-api', sha });
    expect(pr).toHaveBeenCalledTimes(1);
  });

  it('sem rede, fica o que se sabia, com o motivo', async () => {
    const services = fakes();
    const app = host(services, fresh());
    await app.actions.tick(true);
    vi.spyOn(services.repos!, 'environmentDrift').mockRejectedValue(new Error('offline'));
    await app.actions.checkDrift();
    const api = app.get().drift!.find((each) => each.repositoryId === 'portal-api')!;
    expect(api.commits).toHaveLength(1);
    expect(api.problem).toBe('offline');
  });
});

describe('a divergência no Git de verdade', () => {
  it('acha o hotfix que foi direto para produção, ignora o que subiu por cherry-pick, e leva de volta para a dev', async () => {
    const git = findGit();
    if (!git) return;
    const root = await mkdtemp(join(tmpdir(), 'harness-drift-'));
    const origin = join(root, 'origem.git');
    const mine = join(root, 'meu', 'portal-api');
    const run = async (args: string[], cwd?: string) => {
      const ran = await runGit(git, ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd });
      expect(ran.code, ran.stderr).toBe(0);
      return ran;
    };
    const commit = async (file: string, text: string, message: string) => {
      await writeFile(join(mine, file), text);
      await run(['add', '-A'], mine);
      await run(['commit', '--quiet', '-m', message], mine);
      return (await run(['rev-parse', 'HEAD'], mine)).stdout.trim();
    };
    await run(['init', '--quiet', '--bare', '-b', 'main', origin]);
    await mkdir(mine, { recursive: true });
    await run(['clone', '--quiet', origin, mine]);
    await run(['config', 'user.name', 't'], mine);
    await run(['config', 'user.email', 't@t'], mine);
    await commit('Juros.cs', 'taxa = 1;\n', 'primeiro');
    for (const branch of ['develop', 'homolog', 'main']) await run(['push', '--quiet', 'origin', `HEAD:${branch}`], mine);

    // Na develop, uma tarefa nova; ela sobe para produção por cherry-pick (outro hash) e por homologação com merge.
    await run(['checkout', '--quiet', '-b', 'develop', 'origin/develop'], mine);
    const feature = await commit('Extrato.cs', 'extrato\n', 'tarefa: extrato');
    await run(['push', '--quiet', 'origin', 'HEAD:develop'], mine);
    await run(['checkout', '--quiet', '-b', 'homolog', 'origin/homolog'], mine);
    await run(['merge', '--quiet', '--no-ff', '-m', 'promove', 'develop'], mine);
    await run(['push', '--quiet', 'origin', 'HEAD:homolog'], mine);
    // Duas tarefas na develop que chegam a homologação juntas, num squash: o patch é outro, mas a mudança já está na develop.
    await run(['checkout', '--quiet', 'develop'], mine);
    await commit('Taxas.cs', 'a\n', 'taxa a');
    await commit('Taxas.cs', 'a\nb\n', 'taxa b');
    await run(['push', '--quiet', 'origin', 'HEAD:develop'], mine);
    await run(['checkout', '--quiet', 'homolog'], mine);
    await commit('Taxas.cs', 'a\nb\n', 'taxas a e b (squash)');
    await run(['push', '--quiet', 'origin', 'HEAD:homolog'], mine);
    await run(['checkout', '--quiet', '-B', 'main', 'origin/main'], mine);
    await run(['cherry-pick', feature], mine);
    // E um hotfix direto em produção.
    const hotfix = await commit('Juros.cs', 'taxa = 2;\n', 'hotfix: juros');
    await run(['push', '--quiet', 'origin', 'HEAD:main'], mine);

    const service = createReposService({ home: root, git: () => git, worktrees: join(root, 'pastas') });
    const branches = { dev: 'develop', hml: 'homolog', prod: 'main' };
    const found = await service.environmentDrift!({ path: mine, branches });
    expect(found.map((each) => ({ sha: each.sha, subject: each.subject, foundIn: each.foundIn, missingIn: each.missingIn }))).toEqual([
      { sha: hotfix, subject: 'hotfix: juros', foundIn: ['prod'], missingIn: ['dev', 'hml'] },
    ]);

    // Levado de volta: a branch nova sai da develop com o cherry-pick, e o clone da pessoa fica como estava.
    await service.prepareBringBack!({ path: mine, base: 'develop', commit: hotfix, branch: 'volta/teste', message: 'hotfix: juros (trazido)' });
    expect((await run(['rev-parse', '--abbrev-ref', 'HEAD'], mine)).stdout.trim()).toBe('main');
    await run(['fetch', '--quiet', 'origin', '+refs/heads/volta/teste:refs/remotes/origin/volta/teste'], mine);
    expect((await run(['show', 'origin/volta/teste:Juros.cs'], mine)).stdout).toBe('taxa = 2;\n');
    expect((await run(['log', '-1', '--format=%s', 'origin/volta/teste'], mine)).stdout.trim()).toBe('hotfix: juros (trazido)');
    expect((await run(['merge-base', '--is-ancestor', 'origin/develop', 'origin/volta/teste'], mine)).code).toBe(0);

    // Juntado na develop (com outro hash), deixa de faltar lá; em homologação, ainda falta.
    await run(['push', '--quiet', 'origin', 'origin/volta/teste:refs/heads/develop'], mine);
    const after = await service.environmentDrift!({ path: mine, branches });
    expect(after.map((each) => ({ sha: each.sha, missingIn: each.missingIn }))).toEqual([{ sha: hotfix, missingIn: ['hml'] }]);
  }, 30_000);
});
