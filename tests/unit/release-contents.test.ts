import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allPackageChanges, contentTotals, isManifest, packageChanges, releaseOutline, releaseScheduledBy } from '@shared/domain/delivery/release-contents';
import { releaseContentsActions } from '@shared/application/delivery/release-contents';
import { releaseSheet } from '@shared/presentation/release-sheet';
import type { AuditEntry, Release } from '@shared/domain/model';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { findGit, runGit } from '../../src/main/adapters/git/git';
import { createReposService } from '../../src/main/adapters/git/repos';

describe('os pacotes que mudam numa Subida', () => {
  it('package.json: o que entra, muda de versão e sai, com os de desenvolvimento por último', () => {
    const before = JSON.stringify({ dependencies: { axios: '1.7.7', lodash: '4.17.21' }, devDependencies: { vitest: '3.2.0' } });
    const after = JSON.stringify({ dependencies: { axios: '1.7.9', zod: '4.1.0' }, devDependencies: { vitest: '3.2.4' } });
    expect(packageChanges({ path: 'web/package.json', before, after })).toEqual([
      { manifest: 'web/package.json', name: 'axios', change: 'updated', from: '1.7.7', to: '1.7.9' },
      { manifest: 'web/package.json', name: 'zod', change: 'added', to: '4.1.0' },
      { manifest: 'web/package.json', name: 'lodash', change: 'removed', from: '4.17.21' },
      { manifest: 'web/package.json', name: 'vitest', change: 'updated', from: '3.2.0', to: '3.2.4', dev: true },
    ]);
  });

  it('.csproj: PackageReference com a versão no atributo ou dentro, e um arquivo novo traz todos como novos', () => {
    const before = '<Project><ItemGroup><PackageReference Include="Npgsql" Version="8.0.4" /><PackageReference Include="Dapper"><Version>2.1.35</Version></PackageReference></ItemGroup></Project>';
    const after = '<Project><ItemGroup><PackageReference Include="Npgsql" Version="8.0.6" /><PackageReference Include="Dapper"><Version>2.1.35</Version></PackageReference><PackageReference Include="Polly" Version="8.5.0" /></ItemGroup></Project>';
    expect(packageChanges({ path: 'src/Api/Api.csproj', before, after })).toEqual([
      { manifest: 'src/Api/Api.csproj', name: 'Npgsql', change: 'updated', from: '8.0.4', to: '8.0.6' },
      { manifest: 'src/Api/Api.csproj', name: 'Polly', change: 'added', to: '8.5.0' },
    ]);
    expect(packageChanges({ path: 'Novo.csproj', after }).map((change) => change.change)).toEqual(['added', 'added', 'added']);
  });

  it('Directory.Packages.props, packages.config, requirements.txt e go.mod', () => {
    expect(packageChanges({ path: 'Directory.Packages.props', before: '<PackageVersion Include="Serilog" Version="4.0.0" />', after: '<PackageVersion Include="Serilog" Version="4.1.0" />' })).toEqual([
      { manifest: 'Directory.Packages.props', name: 'Serilog', change: 'updated', from: '4.0.0', to: '4.1.0' },
    ]);
    expect(packageChanges({ path: 'packages.config', before: '<package id="Newtonsoft.Json" version="12.0.3" />', after: '<package id="Newtonsoft.Json" version="13.0.3" />' })[0]).toMatchObject({ name: 'Newtonsoft.Json', from: '12.0.3', to: '13.0.3' });
    expect(packageChanges({ path: 'requirements.txt', before: 'boto3==1.35.0\n# comentário\nrequests>=2.31\n', after: 'boto3==1.35.10\nrequests>=2.31\nPyJWT\n' })).toEqual([
      { manifest: 'requirements.txt', name: 'boto3', change: 'updated', from: '1.35.0', to: '1.35.10' },
      { manifest: 'requirements.txt', name: 'pyjwt', change: 'added' },
    ]);
    expect(packageChanges({ path: 'go.mod', before: 'module x\n\nrequire (\n\tgithub.com/aws/aws-sdk-go-v2 v1.30.0\n)\n', after: 'module x\n\nrequire (\n\tgithub.com/aws/aws-sdk-go-v2 v1.32.0\n)\nrequire golang.org/x/text v0.20.0\n' })).toEqual([
      { manifest: 'go.mod', name: 'github.com/aws/aws-sdk-go-v2', change: 'updated', from: 'v1.30.0', to: 'v1.32.0' },
      { manifest: 'go.mod', name: 'golang.org/x/text', change: 'added', to: 'v0.20.0' },
    ]);
  });

  it('um arquivo quebrado não inventa pacote, e o mesmo pacote em dois arquivos aparece uma vez', () => {
    expect(packageChanges({ path: 'package.json', before: '{', after: '{ "dependencies": ' })).toEqual([]);
    const pair = (path: string) => ({ path, before: '<PackageReference Include="Npgsql" Version="8.0.4" />', after: '<PackageReference Include="Npgsql" Version="8.0.6" />' });
    expect(allPackageChanges([pair('a/A.csproj'), pair('b/B.csproj')])).toHaveLength(1);
  });

  it('só os arquivos de dependências são lidos (os de lock e os de node_modules ficam de fora)', () => {
    expect(['package.json', 'src/Api/Api.csproj', 'Directory.Packages.props', 'requirements-dev.txt', 'go.mod'].every(isManifest)).toBe(true);
    expect(['package-lock.json', 'node_modules/x/package.json', 'src/Program.cs', 'yarn.lock'].some(isManifest)).toBe(false);
  });
});

describe('a Subida anotada', () => {
  const NOW = new Date(2026, 11, 10, 9, 30);
  const snapshot = buildSampleSnapshot(NOW);
  const task = snapshot.tasks.find((candidate) => candidate.repositories.length > 0 && candidate.cardId !== undefined)!;
  const repository = snapshot.repositories.find((each) => each.id === task.repositories[0]!.repositoryId)!;
  const release: Release = {
    id: 'rel-1',
    name: 'release/2026-12-11-1000',
    createdAt: '2026-12-10T12:00:00.000Z',
    scheduledFor: '2026-12-11T13:00:00.000Z',
    status: 'armed',
    taskIds: [task.id],
    branches: [
      {
        repository: repository.name,
        branch: 'release/2026-12-11-1000',
        base: repository.environmentBranches.prod,
        picked: [{ taskId: task.id, commits: [{ sha: 'abcdef1234567890', subject: 'Juros diários' }], head: '1111111122222222' }],
        commit: '9999999988888888',
        leftOut: [{ sha: '7777777766666666', subject: 'De outra tarefa' }],
        pullRequest: { id: 12, url: 'https://dev.azure.com/x/_git/y/pullrequest/12' },
      },
    ],
  };

  it('junta os cards, os repositórios (de onde para onde, commit guardado, pipeline) e o que fica de fora', () => {
    const outline = releaseOutline(snapshot, release);
    expect(outline.cards).toEqual([expect.objectContaining({ taskId: task.id, cardId: task.cardId, title: task.title })]);
    expect(outline.repositories[0]).toMatchObject({ repository: repository.name, branch: 'release/2026-12-11-1000', base: repository.environmentBranches.prod, commit: '9999999988888888', pullRequestUrl: release.branches[0]!.pullRequest!.url });
    expect(outline.repositories[0]!.picked[0]).toMatchObject({ title: task.title, head: '1111111122222222' });
    expect(outline.leftOut).toEqual([{ sha: '7777777766666666', subject: 'De outra tarefa', repository: repository.name }]);
    expect(outline.commits).toBe(1);
  });

  it('quem agendou é o primeiro registro do histórico com o nome da Subida; sem registro, quem usa o computador', () => {
    const entry = (at: string, by?: string): AuditEntry => ({ id: at, at, kind: 'release', environment: 'prod', status: 'armed', how: 'person', tasks: [], release: release.name, ...(by ? { by } : {}) });
    expect(releaseScheduledBy([entry('2026-12-10T15:00:00Z'), entry('2026-12-10T12:01:00Z', 'Ana Souza')], release)).toEqual({ by: 'Ana Souza', at: '2026-12-10T12:01:00Z' });
    expect(releaseScheduledBy([], release)).toEqual({ at: release.createdAt });
  });

  it('lê o Git de cada repositório pelo serviço; sem clone, diz o motivo e segue', async () => {
    const services = createFakeServices({ delayMs: 0, projects: () => snapshot.azureProjects });
    const withRelease = { ...snapshot, releases: [release] };
    const found = await releaseContentsActions({ read: () => withRelease, services, now: () => NOW.toISOString() }).releaseContents('rel-1');
    expect(found.repositories).toHaveLength(1);
    const contents = found.repositories[0]!;
    expect(contents.files.length).toBeGreaterThan(0);
    expect(contents.packages.length).toBeGreaterThan(0);

    const noClone = { ...withRelease, repositories: withRelease.repositories.map((each) => ({ ...each, localPath: '' })) };
    const missing = await releaseContentsActions({ read: () => noClone, services, now: () => NOW.toISOString() }).releaseContents('rel-1');
    expect(missing.repositories).toEqual([{ repository: repository.name, files: [], packages: [], problem: 'no-clone' }]);
    expect((await releaseContentsActions({ read: () => withRelease, services: {}, now: () => NOW.toISOString() }).releaseContents('rel-1')).repositories[0]!.problem).toBe('no-git');
  });

  it('"Copiar tudo" leva cards, pacotes, scripts de banco, commits e o que fica de fora', () => {
    const contents = {
      repositories: [
        {
          repository: repository.name,
          files: [
            { repository: repository.name, path: 'db/migrations/1.sql', added: 3, removed: 0 },
            { repository: repository.name, path: 'src/Api/appsettings.json', added: 1, removed: 1 },
          ],
          packages: [{ manifest: 'Api.csproj', name: 'Npgsql', change: 'updated' as const, from: '8.0.4', to: '8.0.6' }],
        },
      ],
    };
    expect(contentTotals(contents)).toEqual({ repositories: 1, files: 2, added: 4, removed: 1, packages: 1, database: 1 });
    const text = releaseSheet({ release, outline: releaseOutline(snapshot, release, contents), scheduledBy: { at: release.createdAt } });
    expect(text).toContain('## Subida release/2026-12-11-1000');
    expect(text).toContain('Quando: 11/12/2026 10:00 (Brasília)');
    expect(text).toContain(`#${task.cardId}`);
    expect(text).toContain('Npgsql 8.0.4 → 8.0.6 (nova versão)');
    expect(text).toContain('Scripts de banco: `db/migrations/1.sql`');
    expect(text).toContain('Configuração e infraestrutura: `src/Api/appsettings.json`');
    expect(text).toContain('`abcdef12` Juros diários');
    expect(text).toContain('### Fica de fora');
  });
});

describe('o Git de verdade', () => {
  it('lista os arquivos de produção até o commit guardado e os pacotes que mudam', async () => {
    const git = findGit();
    if (!git) return;
    const root = await mkdtemp(join(tmpdir(), 'harness-release-contents-'));
    const origin = join(root, 'origem.git');
    const mine = join(root, 'meu', 'portal-api');
    const run = async (args: string[], cwd?: string) => {
      const ran = await runGit(git, ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd });
      expect(ran.code, ran.stderr).toBe(0);
      return ran;
    };
    const commit = async (path: string, text: string, message: string) => {
      await mkdir(join(mine, path, '..'), { recursive: true });
      await writeFile(join(mine, path), text);
      await run(['add', '-A'], mine);
      await run(['commit', '--quiet', '-m', message], mine);
    };
    await run(['init', '--quiet', '--bare', '-b', 'main', origin]);
    await mkdir(mine, { recursive: true });
    await run(['clone', '--quiet', origin, mine]);
    await commit('web/package.json', JSON.stringify({ dependencies: { axios: '1.7.7' } }), 'primeiro');
    await run(['push', '--quiet', 'origin', 'HEAD:main'], mine);
    await run(['checkout', '--quiet', '-b', 'release/2026-12-11-1000'], mine);
    await commit('web/package.json', JSON.stringify({ dependencies: { axios: '1.7.9', zod: '4.1.0' } }), 'sobe o axios');
    await commit('db/migrations/1.sql', 'alter table x;\n', 'migração');
    const saved = (await run(['rev-parse', 'HEAD'], mine)).stdout.trim();
    await run(['push', '--quiet', 'origin', 'HEAD:release/2026-12-11-1000'], mine);
    // Depois de guardado, a branch recebe outro commit: o que sobe continua sendo o guardado.
    await commit('src/Depois.cs', 'x\n', 'depois');
    await run(['push', '--quiet', 'origin', 'HEAD:release/2026-12-11-1000'], mine);

    const service = createReposService({ home: root, git: () => git, worktrees: join(root, 'pastas') });
    const found = await service.releaseContents!({ path: mine, repository: 'portal-api', base: 'main', branch: 'release/2026-12-11-1000', head: saved });
    expect(found.files.map((file) => file.path)).toEqual(['db/migrations/1.sql', 'web/package.json']);
    expect(allPackageChanges(found.manifests)).toEqual([
      { manifest: 'web/package.json', name: 'axios', change: 'updated', from: '1.7.7', to: '1.7.9' },
      { manifest: 'web/package.json', name: 'zod', change: 'added', to: '4.1.0' },
    ]);
  }, 30_000);
});
