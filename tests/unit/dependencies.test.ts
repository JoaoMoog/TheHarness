import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Dependency, DependencyReport } from '@shared/domain/model';
import {
  behindOf,
  bumpManifest,
  compareVersions,
  countsOf,
  defaultBumps,
  fixedInOf,
  parseCsproj,
  parseGoMod,
  parsePackageJson,
  parseRequirements,
  severityOf,
  sortDependencies,
  targetOf,
  wantsCheck,
} from '@shared/domain/delivery/dependencies';
import { dependencyActions, repositoriesInUse } from '@shared/application/delivery/dependencies';
import type { AzureService, DependencyService, ReposService, Services } from '@shared/application/ports';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { sampleDependencies } from '@shared/adapters/sample/production';
import { migrate, toPersisted } from '@shared/application/persisted';
import { createDependencyService, findManifests } from '../../src/main/adapters/deps/dependencies';
import { findGit, runGit } from '../../src/main/adapters/git/git';
import { createReposService } from '../../src/main/adapters/git/repos';

const NOW = new Date('2026-12-12T10:00:00.000Z');

const dep = (name: string, current: string, latest: string, vulnerabilities: Dependency['vulnerabilities'] = []): Dependency => ({
  name,
  ecosystem: 'npm',
  manifest: 'package.json',
  current,
  latest,
  ...(behindOf(current, latest) ? { behind: behindOf(current, latest)! } : {}),
  vulnerabilities,
});

describe('ler os arquivos de dependências', () => {
  it('package.json: a versão do lock quando há, senão a do arquivo; intervalos que não dá para ler ficam de fora', () => {
    const manifest = JSON.stringify({ dependencies: { axios: '^1.6.0', react: '~18.3.1', local: 'file:../x', git: 'github:a/b' }, devDependencies: { vitest: '2.1.2' } });
    const lock = JSON.stringify({ packages: { 'node_modules/axios': { version: '1.6.8' } } });
    expect(parsePackageJson(manifest, lock)).toEqual([
      { name: 'axios', ecosystem: 'npm', current: '1.6.8' },
      { name: 'react', ecosystem: 'npm', current: '18.3.1' },
      { name: 'vitest', ecosystem: 'npm', current: '2.1.2', dev: true },
    ]);
    expect(parsePackageJson('não é json')).toEqual([]);
  });

  it('.csproj: Version no atributo ou dentro, Include ou Update', () => {
    const csproj = `<Project><ItemGroup>
      <PackageReference Include="Newtonsoft.Json" Version="12.0.1" />
      <PackageReference Include="Dapper"><Version>2.1.24</Version></PackageReference>
      <PackageReference Update="Polly" Version="[8.5.0]" />
      <PackageReference Include="SemVersao" />
    </ItemGroup></Project>`;
    expect(parseCsproj(csproj).map((each) => `${each.name}@${each.current}`)).toEqual(['Newtonsoft.Json@12.0.1', 'Dapper@2.1.24', 'Polly@8.5.0']);
  });

  it('requirements.txt: só as presas com ==; go.mod: sem as indiretas', () => {
    expect(parseRequirements('requests==2.31.0\n# comentário\npandas>=2\nboto3[crt]==1.35.10 ; python_version > "3.8"\n').map((each) => `${each.name}@${each.current}`)).toEqual(['requests@2.31.0', 'boto3@1.35.10']);
    const gomod = 'module x\n\nrequire (\n\tgithub.com/gin-gonic/gin v1.9.1\n\tgolang.org/x/sys v0.10.0 // indirect\n)\nrequire github.com/google/uuid v1.3.0\n';
    expect(parseGoMod(gomod).map((each) => `${each.name}@${each.current}`)).toEqual(['github.com/gin-gonic/gin@v1.9.1', 'github.com/google/uuid@v1.3.0']);
  });
});

describe('comparar e escolher versões', () => {
  it('compara como semver, pré-versão antes da versão', () => {
    expect(compareVersions('1.10.0', '1.9.9')).toBeGreaterThan(0);
    expect(compareVersions('2.0.0-beta.1', '2.0.0')).toBeLessThan(0);
    expect(compareVersions('v1.2.3', '1.2.3')).toBe(0);
    expect(behindOf('1.6.0', '2.0.0')).toBe('major');
    expect(behindOf('1.6.0', '1.7.0')).toBe('minor');
    expect(behindOf('1.6.0', '1.6.3')).toBe('patch');
    expect(behindOf('1.6.0', '1.6.0')).toBeUndefined();
  });

  it('lê a gravidade e a versão que corrige numa resposta da OSV', () => {
    expect(severityOf({ database_specific: { severity: 'MODERATE' } })).toBe('medium');
    expect(severityOf({ severity: [{ type: 'CVSS_V3', score: '9.8' }] })).toBe('critical');
    expect(severityOf({})).toBe('unknown');
    const osv = { affected: [{ package: { name: 'axios' }, ranges: [{ events: [{ introduced: '0' }, { fixed: '0.28.0' }] }, { events: [{ introduced: '1.0.0' }, { fixed: '1.8.2' }] }] }] };
    expect(fixedInOf(osv, 'axios', '1.6.0')).toBe('1.8.2');
  });

  it('com falha vai para a versão que corrige; sem falha, a mais nova; uma major só se a pessoa marcar', () => {
    const vulnerable = dep('axios', '1.6.0', '1.12.2', [{ id: 'GHSA-1', severity: 'high', fixedIn: '1.8.2' }]);
    expect(targetOf(vulnerable, false)).toBe('1.8.2');
    expect(targetOf(dep('react', '18.3.1', '19.2.1'), false)).toBeUndefined();
    expect(targetOf(dep('react', '18.3.1', '19.2.1'), true)).toBe('19.2.1');
    expect(targetOf(dep('zod', '3.23.8', '3.25.76'), false)).toBe('3.25.76');
    const report = { items: [vulnerable, dep('react', '18.3.1', '19.2.1'), dep('zod', '3.23.8', '3.25.76'), dep('clsx', '2.1.1', '2.1.1')] };
    expect(defaultBumps(report).map((each) => `${each.name}@${each.to}`)).toEqual(['axios@1.8.2', 'zod@3.25.76']);
    expect(defaultBumps(report, ['react']).map((each) => `${each.name}@${each.to}`)).toEqual(['react@19.2.1']);
  });

  it('as com falha (da mais grave) vêm primeiro, depois as muito atrás', () => {
    const sorted = sortDependencies([
      dep('zod', '3.23.8', '3.25.76'),
      dep('react', '18.3.1', '19.2.1'),
      dep('vite', '5.4.8', '5.4.21', [{ id: 'G2', severity: 'medium' }]),
      dep('axios', '1.6.0', '1.12.2', [{ id: 'G1', severity: 'critical' }]),
    ]);
    expect(sorted.map((each) => each.name)).toEqual(['axios', 'vite', 'react', 'zod']);
    expect(countsOf([{ repositoryId: 'r', repository: 'r', status: 'done', items: sorted }])).toEqual({ vulnerable: 2, critical: 1, outdated: 2 });
  });
});

describe('reescrever o arquivo com a versão nova', () => {
  it('muda só a biblioteca pedida, e mantém o ^ e o ~', () => {
    const json = '{\n  "dependencies": {\n    "axios": "^1.6.0",\n    "axios-retry": "^1.6.0"\n  }\n}\n';
    expect(bumpManifest(json, 'npm', 'axios', '1.8.2')).toBe('{\n  "dependencies": {\n    "axios": "^1.8.2",\n    "axios-retry": "^1.6.0"\n  }\n}\n');
    const csproj = '<PackageReference Include="Newtonsoft.Json" Version="12.0.1" />\n<PackageReference Version="1.0.0" Include="Dapper" />\n<PackageReference Include="Polly"><Version>8.5.0</Version></PackageReference>';
    expect(bumpManifest(csproj, 'nuget', 'Newtonsoft.Json', '13.0.1')).toContain('Version="13.0.1"');
    expect(bumpManifest(csproj, 'nuget', 'Dapper', '2.1.66')).toContain('<PackageReference Version="2.1.66" Include="Dapper" />');
    expect(bumpManifest(csproj, 'nuget', 'Polly', '8.6.4')).toContain('<Version>8.6.4</Version>');
    expect(bumpManifest('requests==2.31.0\nrequests-mock==1.0.0\n', 'pypi', 'requests', '2.32.5')).toBe('requests==2.32.5\nrequests-mock==1.0.0\n');
    expect(bumpManifest('require (\n\tgithub.com/a/b v1.0.0\n)\n', 'go', 'github.com/a/b', 'v1.2.0')).toContain('github.com/a/b v1.2.0');
  });
});

describe('o leitor de verdade, com a internet de mentira', () => {
  it('acha os arquivos (sem node_modules), pergunta a versão mais nova e as falhas', async () => {
    const root = await mkdtemp(join(tmpdir(), 'maestro-deps-'));
    await writeFile(join(root, 'package.json'), JSON.stringify({ dependencies: { axios: '^1.6.0' } }));
    await mkdir(join(root, 'node_modules', 'x'), { recursive: true });
    await writeFile(join(root, 'node_modules', 'x', 'package.json'), '{}');
    await mkdir(join(root, 'src', 'Api'), { recursive: true });
    await writeFile(join(root, 'src', 'Api', 'Api.csproj'), '<PackageReference Include="Dapper" Version="2.1.24" />');
    expect(await findManifests(root)).toEqual(['package.json', 'src/Api/Api.csproj']);

    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
      if (url.endsWith('/axios/latest')) return json({ version: '1.12.2' });
      if (url.endsWith('/dapper/index.json')) return json({ versions: ['2.1.24', '2.1.66', '3.0.0-preview'] });
      if (url.endsWith('/querybatch')) {
        const queries = (JSON.parse(String(init?.body)) as { queries: Array<{ package: { name: string; ecosystem: string } }> }).queries;
        expect(queries.map((each) => each.package.ecosystem)).toEqual(['npm', 'NuGet']);
        return json({ results: [{ vulns: [{ id: 'GHSA-axios' }] }, {}] });
      }
      if (url.endsWith('/vulns/GHSA-axios')) return json({ id: 'GHSA-axios', summary: 'SSRF', database_specific: { severity: 'HIGH' }, affected: [{ package: { name: 'axios' }, ranges: [{ events: [{ introduced: '1.0.0' }, { fixed: '1.8.2' }] }] }] });
      return new Response('', { status: 404 });
    });
    const service = createDependencyService({ fetch: fetch as unknown as typeof globalThis.fetch });
    const found = await service.check({ path: root });
    expect(found.manifests).toEqual(['package.json', 'src/Api/Api.csproj']);
    expect(found.items).toEqual([
      expect.objectContaining({ name: 'axios', current: '1.6.0', latest: '1.12.2', behind: 'minor', vulnerabilities: [expect.objectContaining({ id: 'GHSA-axios', severity: 'high', fixedIn: '1.8.2' })] }),
      // A pré-versão não conta como a mais nova.
      expect.objectContaining({ name: 'Dapper', current: '2.1.24', latest: '2.1.66', behind: 'patch', vulnerabilities: [] }),
    ]);
  });
});

describe('o agente de dependências, com um repositório de verdade', () => {
  it('testa antes, aplica uma por vez, guarda só o que passa e envia a branch', async () => {
    const git = findGit();
    if (!git) return;
    const root = await mkdtemp(join(tmpdir(), 'maestro-deps-agent-'));
    const origin = join(root, 'origem.git');
    const mine = join(root, 'meu', 'conciliacao');
    const run = async (args: string[], cwd?: string) => {
      const ran = await runGit(git, ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd });
      expect(ran.code, ran.stderr).toBe(0);
      return ran;
    };
    await run(['init', '--quiet', '--bare', '-b', 'main', origin]);
    await mkdir(mine, { recursive: true });
    await run(['clone', '--quiet', origin, mine]);
    await writeFile(join(mine, 'requirements.txt'), 'requests==2.31.0\npandas==2.2.2\n');
    await run(['add', '-A'], mine);
    await run(['commit', '--quiet', '-m', 'primeiro'], mine);
    await run(['push', '--quiet', 'origin', 'HEAD:main'], mine);

    // O "teste" quebra com o pandas 3: é o que o agente tem que perceber.
    const testCommand = `node -e "process.exit(require('fs').readFileSync('requirements.txt','utf8').includes('pandas==3') ? 1 : 0)"`;
    const service = createReposService({ home: root, git: () => git, worktrees: join(root, 'pastas') });
    const progress = vi.fn();
    const result = await service.updateDependencies!({
      path: mine,
      base: 'main',
      branch: 'maestro/dependencias-teste',
      testCommand,
      progress,
      bumps: [
        { name: 'requests', ecosystem: 'pypi', manifest: 'requirements.txt', from: '2.31.0', to: '2.32.5' },
        { name: 'pandas', ecosystem: 'pypi', manifest: 'requirements.txt', from: '2.2.2', to: '3.0.0' },
      ],
    });
    expect(result.applied.map((each) => each.name)).toEqual(['requests']);
    expect(result.leftOut.map((each) => each.name)).toEqual(['pandas']);
    expect(result.pushed).toBe(true);
    const onServer = await run(['show', 'maestro/dependencias-teste:requirements.txt'], origin);
    expect(onServer.stdout).toBe('requests==2.32.5\npandas==2.2.2\n');
    expect(progress).toHaveBeenCalledWith('Testando pandas 3.0.0…');

    // Testes que já falham antes: nada muda, e isso é dito.
    const broken = await service.updateDependencies!({ path: mine, base: 'main', branch: 'maestro/dependencias-2', testCommand: 'node -e "process.exit(1)"', progress, bumps: [{ name: 'requests', ecosystem: 'pypi', manifest: 'requirements.txt', from: '2.31.0', to: '2.32.5' }] });
    expect(broken).toMatchObject({ problem: 'tests-fail-before', pushed: false });
  }, 60_000);
});

function host(over: Partial<Services> = {}) {
  let snapshot: Snapshot = buildSampleSnapshot(NOW);
  let id = 0;
  const check = vi.fn(async () => ({ items: [dep('axios', '1.6.0', '1.12.2', [{ id: 'GHSA-1', severity: 'high' as const, fixedIn: '1.8.2' }]), dep('zod', '3.23.8', '3.25.76')], manifests: ['package.json'] }));
  const updateDependencies = vi.fn<NonNullable<ReposService['updateDependencies']>>(async (input) => {
    input.progress('Testando axios 1.8.2…');
    return { applied: input.bumps.slice(0, 1), leftOut: input.bumps.slice(1).map((each) => ({ ...each, why: 'npm test: 2 falharam' })), testCommand: 'npm test', pushed: true };
  });
  const createPullRequest = vi.fn(async () => ({ id: 77, url: 'https://dev.azure.com/pr/77' }));
  const services: Services = {
    dependencies: { check } as DependencyService,
    repos: { updateDependencies } as unknown as ReposService,
    azure: { createPullRequest } as unknown as AzureService,
    ...over,
  };
  const actions = dependencyActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-${++id}` }),
    services,
  });
  return { actions, check, updateDependencies, createPullRequest, snapshot: () => snapshot };
}

describe('as bibliotecas por sistema, no motor', () => {
  it('confere sozinho um repositório por vez, o que está há mais tempo sem conferir', async () => {
    const { actions, check, snapshot } = host();
    await actions.tick();
    expect(check).toHaveBeenCalledTimes(1);
    const first = snapshot().dependencies![0]!;
    expect(first).toMatchObject({ status: 'done', manifests: ['package.json'] });
    expect(first.items[0]!.name).toBe('axios');
    expect(repositoriesInUse(snapshot()).length).toBeGreaterThan(1);
    expect(wantsCheck(first, NOW)).toBe(false);
  });

  it('"Atualizar com o agente" leva ao pull request só o que passou, e diz o que ficou de fora', async () => {
    const { actions, updateDependencies, createPullRequest, snapshot } = host();
    const repositoryId = repositoriesInUse(snapshot())[0]!.id;
    await actions.checkDependencies(repositoryId);
    await actions.updateDependencies(repositoryId);
    expect(updateDependencies.mock.calls[0]![0].bumps.map((each) => `${each.name}@${each.to}`)).toEqual(['axios@1.8.2', 'zod@3.25.76']);
    const update = snapshot().dependencies!.find((each) => each.repositoryId === repositoryId)!.update!;
    expect(update).toMatchObject({ status: 'done', applied: [{ name: 'axios', to: '1.8.2' }], leftOut: [{ name: 'zod', why: 'npm test: 2 falharam' }], pullRequest: { id: 77 } });
    const description = (createPullRequest.mock.calls[0] as unknown as [string, string, string, { description: string }])[3].description;
    expect(description).toContain('axios: 1.6.0 → 1.8.2');
    expect(description).toContain('zod');
  });

  it('o que ficou pela metade quando o app fechou volta dito como interrompido', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const running: DependencyReport = { ...sampleDependencies(NOW, snapshot.repositories)[0]!, status: 'checking', update: { runId: 'd', status: 'running', startedAt: NOW.toISOString(), applied: [], leftOut: [] } };
    const again = migrate(JSON.parse(JSON.stringify(toPersisted({ ...snapshot, dependencies: [running] }, NOW))));
    expect(again.dependencies?.[0]).toMatchObject({ status: 'done', update: { status: 'failed' } });
  });
});
