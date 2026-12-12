import { describe, expect, it, vi } from 'vitest';
import type { Task } from '@shared/domain/model';
import { DEFAULT_DONE_LISTS, doneListsOf, doneModeOf, doneReport, newDoneItemId, readDoneLists } from '@shared/domain/quality/done';
import { changeSize, isBig, reviewPlan, readSplitAnswer, splitByFolder } from '@shared/domain/quality/size';
import { acceptanceModeOf, gherkin, readAcceptanceAnswer, safeTestPath, scenariosFromCriteria } from '@shared/domain/quality/acceptance';
import { impactItems, impactTerms } from '@shared/domain/quality/impact';
import { quickTestCommand } from '@shared/domain/quality/quick-tests';
import { doneGateOf, reviewRulesOf } from '@shared/domain/quality/rules';
import { prQuality } from '@shared/domain/quality/pr-note';
import { allChecksPassed, promotionChecks } from '@shared/domain/tasks/checks';
import { createSampleApi } from '@shared/adapters/sample/api';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const NOW = new Date('2026-12-12T12:00:00Z');
const AT = NOW.toISOString();

function sampleTask(id = 't-4521'): Task {
  const task = buildSampleSnapshot(NOW).tasks.find((each) => each.id === id);
  if (!task) throw new Error(`sem a tarefa ${id}`);
  return task;
}


describe('pronto de verdade (lista por tipo de card)', () => {
  it('lê as listas guardadas e joga fora o que não presta', () => {
    expect(readDoneLists(undefined)).toBeUndefined();
    expect(readDoneLists([])).toBeUndefined();
    const read = readDoneLists({
      bug: [
        { id: 'a', label: '  Testes  ', check: 'tests-passed' },
        { id: 'a', label: 'repetido', check: 'manual' },
        { id: 'b', label: '', check: 'manual' },
        { id: 'c', label: 'Não conheço', check: 'magia' },
      ],
      nada: [],
    });
    expect(read).toEqual({ bug: [{ id: 'a', label: 'Testes', check: 'tests-passed' }] });
    expect(doneListsOf({ doneLists: read }).feature).toBe(DEFAULT_DONE_LISTS.feature);
  });

  it('o modo padrão é bloquear', () => {
    expect(doneModeOf(undefined)).toBe('bloquear');
    expect(doneModeOf(' Avisar ')).toBe('avisar');
    expect(doneModeOf('desligado')).toBe('desligado');
    expect(doneModeOf('qualquer')).toBe('bloquear');
  });

  it('confere sozinho o que dá e deixa o manual para a pessoa marcar', () => {
    const task = sampleTask();
    const lists = {
      ...DEFAULT_DONE_LISTS,
      bug: [
        { id: 'testes', label: 'Testes', check: 'tests-passed' as const },
        { id: 'manual', label: 'Avisei o suporte', check: 'manual' as const },
        { id: 'volta', label: 'Script de volta', check: 'rollback-script' as const },
      ],
      feature: [
        { id: 'testes', label: 'Testes', check: 'tests-passed' as const },
        { id: 'manual', label: 'Avisei o suporte', check: 'manual' as const },
        { id: 'volta', label: 'Script de volta', check: 'rollback-script' as const },
      ],
      other: [
        { id: 'testes', label: 'Testes', check: 'tests-passed' as const },
        { id: 'manual', label: 'Avisei o suporte', check: 'manual' as const },
        { id: 'volta', label: 'Script de volta', check: 'rollback-script' as const },
      ],
    };
    const red: Task = { ...task, review: { ...task.review, tests: [{ repository: 'portal-api', status: 'failed' }] } };
    const before = doneReport(red, lists, 400);
    expect(before.ready).toBe(false);
    expect(before.rows.map((row) => row.state)).toEqual(['missing', 'todo', 'missing']);
    expect(before.rows[0]?.why).toBe('tests-failed');

    const green: Task = {
      ...task,
      review: { ...task.review, tests: [{ repository: 'portal-api', status: 'passed' }] },
      quality: {
        doneTicks: ['manual'],
        size: { at: AT, lines: 120, files: 3, sensitive: [], score: 20, onlyTextOrConfig: false, biggest: [] },
      },
    };
    const after = doneReport(green, lists, 400);
    // Sem banco na mudança, o script de volta não se aplica.
    expect(after.rows.map((row) => row.state)).toEqual(['ok', 'ok', 'na']);
    expect(after.ready).toBe(true);
  });

  it('um item novo ganha um id que ninguém usa', () => {
    expect(newDoneItemId('bug', [{ id: 'bug-2', label: 'x', check: 'manual' }])).toBe('bug-3');
    expect(newDoneItemId('bug', [{ id: 'bug-1', label: 'x', check: 'manual' }])).toBe('bug-2');
  });

  it('segura a homologação quando bloqueia; só avisa quando a pessoa pediu', () => {
    const sample = buildSampleSnapshot(NOW);
    const snapshot = { ...sample, variables: sample.variables.filter((v) => v.name !== 'PRONTO_ANTES_HML') };
    const task = sampleTask();
    const block = doneGateOf(snapshot, task);
    expect(block?.mode).toBe('bloquear');
    const held = promotionChecks(task, 'hml', block);
    expect(held.find((check) => check.id === 'done-list')?.passed).toBe(false);
    expect(allChecksPassed(held)).toBe(false);

    const warn = doneGateOf({ ...snapshot, variables: [...snapshot.variables.filter((v) => v.name !== 'PRONTO_ANTES_HML'), { name: 'PRONTO_ANTES_HML', value: 'avisar', set: true, source: 'you' }] }, task);
    const warned = promotionChecks(task, 'hml', warn).find((check) => check.id === 'done-list');
    expect(warned).toMatchObject({ passed: true, warnOnly: true });

    const off = doneGateOf({ ...snapshot, variables: [...snapshot.variables.filter((v) => v.name !== 'PRONTO_ANTES_HML'), { name: 'PRONTO_ANTES_HML', value: 'desligado', set: true, source: 'you' }] }, task);
    expect(off).toBeUndefined();
    // Para desenvolvimento, a lista não entra.
    expect(promotionChecks(task, 'dev', block).some((check) => check.id === 'done-list')).toBe(false);
  });
});

describe('PR pequeno e revisão do tamanho do risco', () => {
  const files = [
    { repository: 'portal-api', path: 'src/Boletos/Juros.cs', added: 300, removed: 50 },
    { repository: 'portal-api', path: 'db/migrations/0042_juros.sql', added: 80, removed: 0 },
    { repository: 'portal-api', path: 'package-lock.json', added: 5000, removed: 4000 },
  ];

  it('conta as linhas sem os arquivos gerados e marca o banco', () => {
    const size = changeSize(files, { score: 45 }, AT);
    expect(size.lines).toBe(430);
    expect(size.files).toBe(2);
    expect(size.sensitive).toContain('database');
    expect(isBig(size, 400)).toBe(true);
    expect(isBig(size, 500)).toBe(false);
  });

  it('risco alto ou banco pede duas pessoas; texto pequeno é leve', () => {
    const rules = reviewRulesOf([]);
    expect(rules).toMatchObject({ on: true, lowUntil: 30, highFrom: 60, limit: 400 });
    const task = sampleTask();
    const db = changeSize(files, { score: 45 }, AT);
    expect(reviewPlan(db, task, rules)).toMatchObject({ tier: 'double', requiredPeople: 2 });

    const text = changeSize([{ repository: 'portal-web', path: 'docs/ajuda.md', added: 10, removed: 2 }], { score: 5 }, AT);
    expect(reviewPlan(text, task, rules).tier).toBe('light');

    const green: Task = { ...task, review: { ...task.review, tests: [{ repository: 'portal-web', status: 'passed' }] } };
    const small = changeSize([{ repository: 'portal-web', path: 'src/tela.tsx', added: 20, removed: 2 }], { score: 10 }, AT);
    expect(reviewPlan(small, green, rules).tier).toBe('light');
    expect(reviewPlan(small, task, rules).tier).toBe('normal');

    expect(reviewPlan(db, task, { ...rules, on: false })).toMatchObject({ tier: 'normal', requiredPeople: 0 });
  });

  it('sem IA, divide por pasta; a resposta da IA é conferida', () => {
    const size = changeSize(files, { score: 45 }, AT);
    const split = splitByFolder(size, files, AT, { part: (folder) => `Parte ${folder}`, rest: 'O resto', why: (lines) => `${lines} linhas` });
    expect(split.parts.length).toBeGreaterThanOrEqual(2);
    expect(split.parts.flatMap((part) => part.files)).toEqual(expect.arrayContaining(['src/Boletos/Juros.cs', 'db/migrations/0042_juros.sql']));
    const two = { parts: [{ title: 'A', files: ['a.ts'], why: 'porque' }, { title: 'B', files: ['b.ts'], why: 'depois' }] };
    expect(readSplitAnswer(two)).toEqual(two.parts);
    // Uma parte só não é dividir.
    expect(readSplitAnswer({ parts: [two.parts[0]] })).toBeNull();
    expect(readSplitAnswer({ parts: 'nada' })).toBeNull();
  });

  it('a descrição do PR diz quem é afetado, o tamanho e a revisão pedida', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const task: Task = {
      ...sampleTask(),
      quality: {
        size: changeSize(files, { score: 70 }, AT),
        impact: {
          at: AT,
          changedFiles: 1,
          terms: ['CalcularJuros'],
          items: [{ kind: 'code', repository: 'portal-web', path: 'src/boleto.ts', term: 'CalcularJuros', text: 'Usa CalcularJuros em src/boleto.ts', outside: true }],
          unmeasured: [],
        },
      },
    };
    const { plan, note } = prQuality(task, snapshot);
    expect(plan?.tier).toBe('double');
    expect(note).toContain('CalcularJuros');
    expect(note).toContain('430');
  });
});

describe('critérios viram testes', () => {
  it('o modo padrão é ao começar', () => {
    expect(acceptanceModeOf(undefined)).toBe('ao-comecar');
    expect(acceptanceModeOf('propor')).toBe('propor');
    expect(acceptanceModeOf('desligado')).toBe('desligado');
  });

  it('só aceita caminhos de teste dentro do repositório', () => {
    expect(safeTestPath('tests/Boletos/CriteriosTests.cs')).toBe('tests/Boletos/CriteriosTests.cs');
    expect(safeTestPath('src/juros.test.ts')).toBe('src/juros.test.ts');
    expect(safeTestPath('../fora/teste.test.ts')).toBeNull();
    expect(safeTestPath('/etc/passwd')).toBeNull();
    expect(safeTestPath('src/Juros.cs')).toBeNull();
  });

  it('lê a resposta da IA e descarta arquivos de repositórios que não são da tarefa', () => {
    const answer = readAcceptanceAnswer(
      {
        framework: 'xunit',
        scenarios: [{ criterion: 'Juros do dia', given: 'um boleto vencido', when: 'abro a segunda via', then: 'vejo os juros do dia' }, { criterion: 'sem então', given: 'x' }],
        files: [
          { repository: 'portal-api', path: 'tests/JurosTests.cs', content: 'class JurosTests {}' },
          { repository: 'outro', path: 'tests/X.test.ts', content: 'x' },
          { repository: 'portal-api', path: '../fora.test.ts', content: 'x' },
        ],
      },
      ['portal-api', 'portal-web'],
    );
    expect(answer?.scenarios).toHaveLength(1);
    expect(answer?.files.map((file) => file.path)).toEqual(['tests/JurosTests.cs']);
    expect(readAcceptanceAnswer({ nada: true }, ['portal-api'])).toBeNull();
  });

  it('sem IA, cada critério vira um cenário em Gherkin', () => {
    const scenarios = scenariosFromCriteria(['O limite muda às 20h'], { given: 'o sistema no ar', when: (criterion) => `acontece: ${criterion}` });
    expect(scenarios).toHaveLength(1);
    const text = gherkin(scenarios, { feature: 'Funcionalidade', scenario: 'Cenário', given: 'Dado', when: 'Quando', then: 'Então' });
    expect(text).toContain('Cenário 1: O limite muda às 20h');
    expect(text).toContain('Dado o sistema no ar');
  });
});

describe('quem é afetado pela mudança', () => {
  it('acha rotas, tabelas e nomes públicos no que mudou', () => {
    const diff = [
      '+++ b/src/Boletos/BoletoController.cs',
      '+    [HttpGet("api/boletos/{id}/juros")]',
      '+    public decimal CalcularJurosDiarios(Boleto boleto)',
      '+ALTER TABLE boleto_juros ADD COLUMN taxa decimal;',
    ].join('\n');
    const terms = impactTerms(diff, ['src/Boletos/BoletoController.cs']);
    expect(terms).toEqual(expect.arrayContaining(['api/boletos/{id}/juros', 'CalcularJurosDiarios', 'boleto_juros']));
    expect(terms.length).toBeLessThanOrEqual(14);
  });

  it('lista o que está fora primeiro e ignora os próprios arquivos e os testes', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const items = impactItems(
      {
        changed: [{ repository: 'portal-api', files: ['src/Juros.cs'] }],
        terms: ['CalcularJuros'],
        hits: [
          { repository: 'portal-api', term: 'CalcularJuros', path: 'src/Juros.cs' },
          { repository: 'portal-api', term: 'CalcularJuros', path: 'tests/JurosTests.cs' },
          { repository: 'portal-api', term: 'CalcularJuros', path: 'src/Extrato.cs' },
          { repository: 'portal-web', term: 'CalcularJuros', path: 'src/boleto.ts' },
        ],
        notes: [],
        systems: snapshot.systems,
        repositories: snapshot.repositories,
      },
      { code: (term, path) => `${term} em ${path}` },
    );
    expect(items.map((item) => item.path)).toEqual(['src/boleto.ts', 'src/Extrato.cs']);
    expect(items[0]?.outside).toBe(true);
  });
});

describe('primeiro os testes do que mudou', () => {
  const base = { names: [], changed: ['src/juros.ts'], tracked: ['src/juros.ts', 'src/juros.test.ts'], platform: 'linux' };

  it('vitest e jest seguem os imports', () => {
    const vitest = quickTestCommand({ ...base, names: ['package.json'], packageJson: JSON.stringify({ devDependencies: { vitest: '4' } }) });
    expect(vitest?.command).toContain('vitest related');
    expect(vitest?.command).toContain('src/juros.ts');
    const jest = quickTestCommand({ ...base, names: ['package.json'], packageJson: JSON.stringify({ devDependencies: { jest: '30' } }) });
    expect(jest?.command).toContain('--findRelatedTests');
  });

  it('.NET filtra pelas classes que mudaram', () => {
    const plan = quickTestCommand({ ...base, names: ['Portal.sln'], changed: ['src/Boletos/Juros.cs'], tracked: ['src/Boletos/Juros.cs', 'tests/JurosTests.cs'] });
    expect(plan?.command).toContain('dotnet test');
    expect(plan?.command).toContain('FullyQualifiedName~Juros');
  });

  it('o comando da pessoa vale, com {arquivos}', () => {
    const plan = quickTestCommand({ ...base, custom: 'make test ARQ="{arquivos}"' });
    expect(plan?.command).toContain('src/juros.ts');
  });

  it('nada mudou que tenha teste: sem comando', () => {
    expect(quickTestCommand({ ...base, names: ['README.md'], changed: ['README.md'], tracked: ['README.md'] })).toBeNull();
  });
});

describe('qualidade no app de exemplo', () => {
  it('mede a mudança, escreve os testes dos critérios e marca itens da lista', async () => {
    const sample = createSampleApi({ now: () => new Date(), agentDelayMs: 1, stageDelayMs: 1 });
    const task = () => sample.getSnapshot().tasks.find((each) => each.id === 't-4521')!;

    await sample.checkChange('t-4521');
    expect(task().quality?.size?.lines).toBeGreaterThan(0);
    expect(task().quality?.impact).toBeDefined();

    await sample.markImpactChecked('t-4521', true);
    expect(task().quality?.impact?.checkedAt).toBeDefined();

    await sample.writeAcceptanceTests('t-4521');
    await vi.waitFor(() => expect(task().quality?.acceptance?.status).toBe('done'), { timeout: 3000 });
    const acceptance = task().quality?.acceptance;
    expect(acceptance?.status).toBe('done');
    expect(acceptance?.scenarios.length).toBeGreaterThan(0);

    const manual = doneListsOf(sample.getSnapshot().settings).feature.find((item) => item.check === 'manual')!;
    await sample.tickDoneItem('t-4521', manual.id, true);
    expect(task().quality?.doneTicks).toContain(manual.id);
    await sample.tickDoneItem('t-4521', manual.id, false);
    expect(task().quality?.doneTicks ?? []).not.toContain(manual.id);
  });
});

