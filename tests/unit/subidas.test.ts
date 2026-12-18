import { describe, expect, it } from 'vitest';
import type { Task } from '@shared/domain/model';
import { createSampleApi } from '@shared/adapters/sample/api';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { releaseBoard, gatesOf } from '@shared/domain/delivery/release-board';
import { queueAhead, rehearsalStatus, readRehearsals } from '@shared/domain/delivery/rehearsal';
import { changedLines, defectTone, planDefects, readDefectScore } from '@shared/domain/quality/defects';
import { AGENT_ROLE, agentModelOf, defaultRoleModel, roleModelOf, withRoleModel } from '@shared/domain/ai/agent-models';
import { t } from '@shared/presentation/textos';

const NOW = new Date(2026, 11, 18, 14, 0);

describe('as subidas numa visão só: o quadro', () => {
  it('põe cada tarefa na coluna certa, com os portões, e o calendário tem cinco dias úteis', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const board = releaseBoard(snapshot, { now: NOW });
    expect(board.days).toHaveLength(5);
    expect(board.days.every((day) => day.weekday >= 1 && day.weekday <= 5)).toBe(true);
    expect(board.days[0]!.today).toBe(true);
    // O exemplo tem tarefas em homologação: elas estão em "Testando", com os cinco portões.
    expect(board.columns.testing.length).toBeGreaterThan(0);
    const mine = board.columns.testing.find((item) => item.mine)!;
    expect(mine.gates.map((gate) => gate.id)).toEqual(['fresh', 'tests', 'rehearsal', 'review', 'consent']);
    expect(board.counts.testing).toBe(board.columns.testing.length);
  });

  it('um colega na homologação vai para o quadro, e quem mexe nos mesmos arquivos marca choque', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const task = snapshot.tasks.find((each) => each.promotions.hml.status === 'live' && each.repositories.length > 0)!;
    const repository = snapshot.repositories.find((each) => each.id === task.repositories[0]!.repositoryId)!;
    const team = {
      ...snapshot.team!,
      branches: [
        ...(snapshot.team?.branches ?? []).map((branch) => (branch.repository === repository.name && branch.branch === task.repositories[0]!.branch ? { ...branch, mine: true, files: ['src/Boletos/Juros.cs'] } : branch)),
        {
          id: 'colega-1',
          repository: repository.name,
          branch: 'feature/9999-multa',
          author: 'Ana Souza',
          mine: false,
          lastCommit: '#9999 multa',
          lastCommitAt: new Date(NOW.getTime() - 86_400_000).toISOString(),
          files: ['src/Boletos/Juros.cs'],
          reached: ['dev', 'hml'] as Array<'dev' | 'hml'>,
        },
      ],
    };
    // A branch da tarefa também mexe no arquivo.
    const own = { ...team, branches: [...team.branches.filter((branch) => !(branch.repository === repository.name && branch.branch === task.repositories[0]!.branch)), { id: 'eu', repository: repository.name, branch: task.repositories[0]!.branch, author: 'Eu', mine: true, lastCommit: '', lastCommitAt: NOW.toISOString(), files: ['src/Boletos/Juros.cs'], reached: ['dev', 'hml'] as Array<'dev' | 'hml'> }] };
    const board = releaseBoard({ ...snapshot, team: own as typeof snapshot.team }, { now: NOW });
    const colleague = board.columns.testing.find((item) => item.owner === 'Ana Souza');
    expect(colleague).toMatchObject({ mine: false, cardId: 9999 });
    expect(colleague?.clash?.files).toEqual(['src/Boletos/Juros.cs']);
    expect(board.counts.clashes).toBeGreaterThan(0);
  });

  it('em homologação há mais de 15 dias sem mudar aparece como talvez esquecida', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const old = new Date(NOW.getTime() - 20 * 86_400_000).toISOString();
    const tasks = snapshot.tasks.map((task): Task => (task.promotions.hml.status === 'live' ? { ...task, promotions: { ...task.promotions, hml: { ...task.promotions.hml, updatedAt: old } } } : task));
    const board = releaseBoard({ ...snapshot, tasks }, { now: NOW });
    expect(board.columns.testing.filter((item) => item.mine).every((item) => item.stale)).toBe(true);
  });

  it('os portões leem o ensaio, a nota dos testes e a revisão', () => {
    const task = buildSampleSnapshot(NOW).tasks.find((each) => each.repositories.length > 0)!;
    const withChecks: Task = {
      ...task,
      rehearsal: { hml: { environment: 'hml', at: NOW.toISOString(), status: 'conflict', repos: [] } },
      defects: { at: NOW.toISOString(), status: 'done', runs: [{ repository: 'r', baseline: 'passed', defects: [{ file: 'a.ts', line: 1, before: 'a > b', after: 'a >= b', label: '>', caught: true }] }] },
    };
    const gates = Object.fromEntries(gatesOf(withChecks).map((gate) => [gate.id, gate.state]));
    expect(gates.rehearsal).toBe('fail');
    expect(gates.tests).toBe('ok');
  });
});

describe('o ensaio da junção e a fila', () => {
  it('o ensaio: choque vence, depois teste quebrado, depois "não deu"', () => {
    const repo = { repository: 'r', base: 'homologacao', branches: ['f'], conflicts: [] };
    expect(rehearsalStatus([{ ...repo, tests: { status: 'passed' } }])).toBe('passed');
    expect(rehearsalStatus([{ ...repo, tests: { status: 'failed' } }])).toBe('failed');
    expect(rehearsalStatus([{ ...repo, conflicts: [{ branch: 'f', files: ['x'] }] }, { ...repo, tests: { status: 'failed' } }])).toBe('conflict');
    expect(rehearsalStatus([{ ...repo, problem: 'sem clone' }])).toBe('not-run');
  });

  it('o ensaio e a nota dos testes ficam na tarefa e voltam iguais do arquivo', async () => {
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0 });
    const task = api.getSnapshot().tasks.find((each) => each.repositories.some((entry) => entry.branch))!;
    await api.rehearse({ taskIds: [task.id], environment: 'hml' });
    await api.plantDefects(task.id);
    const after = api.getSnapshot().tasks.find((each) => each.id === task.id)!;
    expect(after.rehearsal?.hml?.status).toBe('passed');
    expect(after.defects?.status).toBe('done');
    expect(defectTone(after.defects)).not.toBe('none');
    expect(after.history.some((entry) => entry.text === t.subidas.rehearsal.history('hml', 'passed'))).toBe(true);
    expect(readRehearsals(JSON.parse(JSON.stringify(after.rehearsal)), 'x')).toEqual(after.rehearsal);
    expect(readDefectScore(JSON.parse(JSON.stringify(after.defects)), 'x')).toEqual(after.defects);
  });

  it('um ensaio que ficou rodando com o app fechado volta como "não deu"', () => {
    const read = readRehearsals({ hml: { environment: 'hml', at: NOW.toISOString(), status: 'running', repos: [] } }, 'O app fechou.');
    expect(read?.hml?.status).toBe('not-run');
  });

  it('a fila: quem entrou antes e quem já está entrando vai na frente', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const [a, b] = snapshot.tasks.filter((each) => each.repositories.length > 0 && each.stage !== 'done');
    const same = { ...b!, repositories: a!.repositories };
    const queued = (task: Task, at: string): Task => ({ ...task, promotions: { ...task.promotions, hml: { ...task.promotions.hml, status: 'scheduled', scheduledFor: at, queued: at } } });
    const first = queued(a!, '2026-12-18T10:00:00.000Z');
    const second = queued(same, '2026-12-18T10:05:00.000Z');
    const state = { ...snapshot, tasks: snapshot.tasks.map((each) => (each.id === a!.id ? first : each.id === b!.id ? second : each)) };
    expect(queueAhead(state, second.id).map((each) => each.title)).toContain(first.title);
    expect(queueAhead(state, first.id).map((each) => each.title)).not.toContain(second.title);
  });

  it('"Entrar na fila" sem ninguém na frente ensaia e sobe', async () => {
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0 });
    const snapshot = api.getSnapshot();
    const task = snapshot.tasks.find((each) => each.promotions.hml.status === 'not-started' && each.repositories.length > 0 && queueAhead(snapshot, each.id).length === 0)!;
    await api.promote({ taskId: task.id, environment: 'hml', queue: true });
    const after = api.getSnapshot().tasks.find((each) => each.id === task.id)!;
    expect(after.rehearsal?.hml?.status).toBe('passed');
    expect(after.promotions.hml.status).toBe('pr-open');
  });
});

describe('os testes pegam defeitos', () => {
  it('lê as linhas acrescentadas do diff e planta um defeito por linha, fora de texto e de arquivo de teste', () => {
    const diff = [
      'diff --git a/src/juros.ts b/src/juros.ts',
      '--- a/src/juros.ts',
      '+++ b/src/juros.ts',
      '@@ -10,2 +10,4 @@',
      ' const a = 1;',
      '+  if (dias > 30) return taxa * 2;',
      "+  log('valor > limite');",
      '+  return pago && vencido;',
      '+++ b/tests/juros.test.ts',
      '@@ -1,1 +1,2 @@',
      '+  expect(a > b).toBe(true);',
    ].join('\n');
    const lines = changedLines(diff);
    expect(lines.map((line) => `${line.file}:${line.line}`)).toEqual(['src/juros.ts:11', 'src/juros.ts:12', 'src/juros.ts:13', 'tests/juros.test.ts:1']);
    const defects = planDefects(lines);
    expect(defects.every((defect) => defect.file === 'src/juros.ts')).toBe(true);
    expect(defects.map((defect) => defect.line)).toContain(11);
    expect(defects.find((defect) => defect.line === 11)?.after).not.toBe(defects.find((defect) => defect.line === 11)?.before);
  });
});

describe('dois modelos: para código e para o resto', () => {
  it('de fábrica, código usa a Fusion no High e o resto o Haiku 5.5; a escolha da pessoa vale nos agentes', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const catalog = snapshot.settings.modelCatalogs?.copilot;
    expect(defaultRoleModel(catalog, 'code')).toMatchObject({ model: 'fusion', tier: 'high' });
    expect(defaultRoleModel(catalog, 'general')?.model).toBe('claude-haiku-5.5');
    expect(AGENT_ROLE.fixer).toBe('code');
    expect(AGENT_ROLE.writer).toBe('general');
    const settings = { ...snapshot.settings, agentModels: undefined };
    const sonnet = catalog!.models.find((model) => model.id.startsWith('claude-sonnet'))!;
    const roleModels = withRoleModel(settings, 'general', { model: sonnet.id });
    expect(roleModelOf({ ...settings, roleModels }, 'general')?.model).toBe(sonnet.id);
    expect(agentModelOf({ ...settings, roleModels }, 'copilot', 'writer')?.choice.model).toBe(sonnet.id);
    // Igual ao de fábrica não guarda nada.
    expect(withRoleModel(settings, 'code', defaultRoleModel(catalog, 'code')!)).toEqual({});
  });
});
