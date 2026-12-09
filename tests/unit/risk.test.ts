import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RISK_HISTORY_DAYS, countBugFixes, isBugFix, mergeRiskFacts, parseNumstat, scoreRisk, sensitiveKindOf } from '@shared/domain/delivery/risk';
import type { RiskFacts } from '@shared/domain/delivery/risk';
import { riskActions } from '@shared/application/delivery/risk';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { findGit, runGit } from '../../src/main/adapters/git/git';
import { createReposService } from '../../src/main/adapters/git/repos';

/** Uma terça às 10h em Brasília (13h UTC): horário que não pesa. */
const TUESDAY_MORNING = '2026-12-08T13:00:00Z';
const facts = (files: RiskFacts['files'], bugFixes: RiskFacts['bugFixes'] = {}): RiskFacts => ({ files, bugFixes, historyDays: RISK_HISTORY_DAYS, unmeasured: [] });
const file = (path: string, added = 5, removed = 0) => ({ repository: 'api', path, added, removed });

describe('a nota de risco', () => {
  it('uma mudança pequena, em código comum, num bom horário, fica perto de zero', () => {
    const risk = scoreRisk(facts([file('src/Pedidos/Validacao.cs', 6, 2)]), { at: TUESDAY_MORNING, environment: 'prod' });
    expect(risk).toEqual({ score: 0, level: 'low', factors: [] });
  });

  it('cresce com o tamanho, devagar, e com muitos arquivos', () => {
    const at = { at: TUESDAY_MORNING, environment: 'hml' as const };
    const points = (lines: number, files = 1) =>
      scoreRisk(facts(Array.from({ length: files }, (_, i) => file(`src/A${i}.cs`, Math.round(lines / files), 0))), at).score;
    expect(points(15)).toBe(0);
    expect(points(100)).toBeGreaterThan(0);
    expect(points(1000)).toBeGreaterThan(points(100));
    expect(points(100000, 40)).toBe(35);
  });

  it('cada tipo de arquivo sensível pesa uma vez, e todos juntos não passam do teto', () => {
    expect(sensitiveKindOf('db/migrations/2026_add.sql')).toBe('database');
    expect(sensitiveKindOf('Migrations/20261201_Juros.cs')).toBe('database');
    expect(sensitiveKindOf('azure-pipelines.yml')).toBe('infra');
    expect(sensitiveKindOf('infra/main.tf')).toBe('infra');
    expect(sensitiveKindOf('src/Api/appsettings.Production.json')).toBe('config');
    expect(sensitiveKindOf('src/Boletos/Juros.cs')).toBe('security');
    expect(sensitiveKindOf('package-lock.json')).toBe('dependencies');
    expect(sensitiveKindOf('src/Pedidos/Validacao.cs')).toBeNull();
    expect(sensitiveKindOf('tests/Boletos/JurosTests.cs')).toBeNull();
    expect(sensitiveKindOf('src/auth/login.spec.ts')).toBeNull();

    const one = scoreRisk(facts([file('db/a.sql'), file('db/b.sql')]), { at: TUESDAY_MORNING, environment: 'prod' });
    expect(one.factors).toEqual([{ kind: 'sensitive', points: 15, sensitive: 'database', paths: ['db/a.sql', 'db/b.sql'] }]);
    const all = scoreRisk(facts([file('db/a.sql'), file('infra/main.tf'), file('appsettings.json'), file('src/Auth/Login.cs'), file('package.json')]), {
      at: TUESDAY_MORNING,
      environment: 'prod',
    });
    expect(all.factors.filter((factor) => factor.kind === 'sensitive').reduce((sum, factor) => sum + factor.points, 0)).toBe(30);
  });

  it('as correções de bug que já passaram pelos arquivos pesam, e os mais remendados vêm primeiro', () => {
    const risk = scoreRisk(facts([file('src/A.cs'), file('src/B.cs')], { 'api:src/A.cs': 1, 'api:src/B.cs': 3 }), { at: TUESDAY_MORNING, environment: 'dev' });
    expect(risk.factors).toEqual([{ kind: 'history', points: 16, fixes: 4, hot: [{ path: 'src/B.cs', fixes: 3 }, { path: 'src/A.cs', fixes: 1 }] }]);
    expect(scoreRisk(facts([file('src/A.cs')], { 'api:src/A.cs': 10 }), { at: TUESDAY_MORNING, environment: 'dev' }).score).toBe(20);
  });

  it('o horário: dia congelado, fim de semana, sexta à tarde e noite pesam em produção; metade em homologação; nada em dev', () => {
    const none = facts([]);
    const timing = (at: string, environment: 'dev' | 'hml' | 'prod' = 'prod') => scoreRisk(none, { at, environment, freeze: { weekdays: [], monthEndDays: 0, dates: ['2026-12-24'] } });
    // Sexta, 11/12, às 16h em Brasília.
    expect(timing('2026-12-11T19:00:00Z').factors).toEqual([{ kind: 'timing', points: 12, timing: 'friday-afternoon' }]);
    expect(timing('2026-12-11T19:00:00Z', 'hml').score).toBe(6);
    expect(timing('2026-12-11T19:00:00Z', 'dev').score).toBe(0);
    // Sexta às 10h não pesa; sábado sim; terça às 21h é fora do expediente.
    expect(timing('2026-12-11T13:00:00Z').score).toBe(0);
    expect(timing('2026-12-12T13:00:00Z').factors[0]).toMatchObject({ timing: 'weekend', points: 12 });
    expect(timing('2026-12-09T00:30:00Z').factors[0]).toMatchObject({ timing: 'night', points: 8 });
    // Véspera de Natal congelada: o teto do horário, só em produção.
    expect(timing('2026-12-24T13:00:00Z').factors[0]).toMatchObject({ timing: 'frozen', points: 15, freeze: { kind: 'date', date: '2026-12-24' } });
    expect(timing('2026-12-24T13:00:00Z', 'hml').score).toBe(0);
  });

  it('soma tudo, com nível baixo, médio e alto', () => {
    const big = facts(
      [file('src/Boletos/Juros.cs', 400, 200), file('db/migrations/x.sql', 30, 0), file('infra/main.tf', 10, 2)],
      { 'api:src/Boletos/Juros.cs': 5 },
    );
    const risk = scoreRisk(big, { at: '2026-12-11T19:00:00Z', environment: 'prod' });
    expect(risk.level).toBe('high');
    expect(risk.score).toBeLessThanOrEqual(100);
    expect(risk.factors.map((factor) => factor.points)).toEqual([...risk.factors.map((factor) => factor.points)].sort((a, b) => b - a));
    expect(scoreRisk(facts([file('src/A.cs', 150, 50), file('appsettings.json', 2, 1)], { 'api:src/A.cs': 1 }), { at: TUESDAY_MORNING, environment: 'prod' }).level).toBe('medium');
    expect(scoreRisk(facts([file('src/A.cs', 150, 50)]), { at: TUESDAY_MORNING, environment: 'prod' }).level).toBe('low');
  });
});

describe('o que o Git diz', () => {
  it('lê o numstat, com binários sem linhas', () => {
    expect(parseNumstat('api', '12\t3\tsrc/A.cs\n-\t-\tdocs/logo.png\n\n')).toEqual([
      { repository: 'api', path: 'src/A.cs', added: 12, removed: 3 },
      { repository: 'api', path: 'docs/logo.png', added: 0, removed: 0 },
    ]);
  });

  it('reconhece correções de bug pela mensagem, em português e inglês', () => {
    for (const subject of ['fix: juros', 'Fixes #12', 'hotfix boleto', 'Corrige o cálculo', 'correção do limite', 'Revert "x"', 'bugfix/123', 'conserta teste']) expect(isBugFix(subject), subject).toBe(true);
    for (const subject of ['feat: extrato', 'prefixo novo', 'debug log', 'Adiciona tela']) expect(isBugFix(subject), subject).toBe(false);
  });

  it('conta as correções por arquivo, só dos arquivos pedidos', () => {
    const log = '\x1efix: juros\nsrc/A.cs\nsrc/B.cs\n\n\x1efeat: tela\nsrc/A.cs\n\n\x1ecorrige A\nsrc/A.cs\n';
    expect(countBugFixes('api', log, new Set(['src/A.cs']))).toEqual({ 'api:src/A.cs': 2 });
  });

  it('junta os repositórios sem repetir arquivo', () => {
    const merged = mergeRiskFacts([
      { files: [file('a')], bugFixes: { 'api:a': 1 }, historyDays: RISK_HISTORY_DAYS, unmeasured: [] },
      { files: [file('a')], bugFixes: {}, historyDays: RISK_HISTORY_DAYS, unmeasured: ['site'] },
    ]);
    expect(merged).toEqual({ files: [file('a')], bugFixes: { 'api:a': 1 }, historyDays: RISK_HISTORY_DAYS, unmeasured: ['site'] });
  });
});

describe('medindo uma subida', () => {
  it('pergunta ao Git de cada repositório da tarefa, contra a branch do ambiente', async () => {
    const NOW = new Date(2026, 10, 25, 9, 30);
    const snapshot = buildSampleSnapshot(NOW);
    const services = createFakeServices({ delayMs: 0, projects: () => snapshot.azureProjects });
    const task = snapshot.tasks.find((candidate) => candidate.repositories.some((entry) => entry.branch))!;
    const found = await riskActions({ read: () => snapshot, services }).assessRisk({ taskIds: [task.id], environment: 'hml' });
    expect(found.files.length).toBeGreaterThan(0);
    expect(found.unmeasured).toEqual([]);
  });

  it('sem o Git, diz quais repositórios ficaram sem medir', async () => {
    const snapshot = buildSampleSnapshot(new Date(2026, 10, 25, 9, 30));
    const task = snapshot.tasks.find((candidate) => candidate.repositories.some((entry) => entry.branch))!;
    const found = await riskActions({ read: () => snapshot, services: {} }).assessRisk({ taskIds: [task.id], environment: 'prod' });
    expect(found.files).toEqual([]);
    expect(found.unmeasured.length).toBeGreaterThan(0);
  });

  it('com o Git de verdade: o que a branch muda sobre o ambiente e as correções que já passaram por ali', async () => {
    const git = findGit();
    if (!git) return;
    const root = await mkdtemp(join(tmpdir(), 'harness-risk-'));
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
    await commit('src/Juros.cs', 'a\n', 'primeiro');
    await commit('src/Juros.cs', 'b\n', 'fix: juros do boleto');
    await commit('src/Outro.cs', 'x\n', 'corrige outro');
    await commit('src/Juros.cs', 'c\n', 'feat: juros diários');
    await run(['push', '--quiet', 'origin', 'HEAD:homolog'], mine);
    await run(['checkout', '--quiet', '-b', 'fix/4521'], mine);
    await commit('src/Juros.cs', 'c\nd\ne\n', 'juros novos');
    await commit('db/migrations/1.sql', 'alter table x;\n', 'migração');
    await run(['push', '--quiet', 'origin', 'HEAD:fix/4521'], mine);

    const service = createReposService({ home: root, git: () => git, worktrees: join(root, 'pastas') });
    const found = await service.riskFacts!({ path: mine, repository: 'portal-api', source: 'fix/4521', target: 'homolog', historyDays: 180 });
    expect(found.files).toEqual([
      { repository: 'portal-api', path: 'db/migrations/1.sql', added: 1, removed: 0 },
      { repository: 'portal-api', path: 'src/Juros.cs', added: 2, removed: 0 },
    ]);
    expect(found.bugFixes).toEqual({ 'portal-api:src/Juros.cs': 1 });
  }, 30_000);
});
