import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { FlowRun, Task } from '@shared/domain/model';
import { agentActions } from '@shared/application/ai/agents';
import { autopilotActions } from '@shared/application/ai/autopilot';
import { cloudCheckActions } from '@shared/application/cloudformation/cloud-check';
import { resumeActions } from '@shared/application/ai/resume';
import { driftActions } from '@shared/application/delivery/drift';
import { freshnessActions } from '@shared/application/tasks/freshness';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { AUTO_AGENT_ORDER, needsTestPlan, nextBugStep } from '@shared/domain/ai/autopilot';
import { autoResumes, interruptedOf, interruptedWork, leaveInterrupted } from '@shared/domain/ai/resume';
import { agentRowState, agentSpent, mentionsData, taskAgentOrder } from '@shared/domain/ai/task-agents';
import { changeTask, interruptAll } from '@shared/domain/connections/connected-state';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const NOW = new Date(2026, 10, 25, 9, 30);
const CONTEXT = { now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-x` };
const only = (id: string, mode = 'fazer'): Snapshot['settings']['agents'] =>
  Object.fromEntries(AUTO_AGENT_ORDER.map((each) => [each, each === id ? mode : 'desligado'])) as Snapshot['settings']['agents'];

/** Grava e abre de novo, como o app faz ao fechar e abrir. */
function reopen(snapshot: Snapshot): Snapshot {
  const file = JSON.parse(JSON.stringify(toPersisted(snapshot, NOW)));
  return interruptAll(toSnapshot(migrate(file), [], new Set(), NOW, []), CONTEXT);
}

const running = { status: 'running' as const, startedAt: '2026-11-25T09:00:00.000Z', progress: 'Lendo o código…' };

function withWork(snapshot: Snapshot, taskId: string, patch: Partial<Task>): Snapshot {
  return changeTask(snapshot, taskId, (task) => ({ ...task, ...patch }));
}

describe('o trabalho dos agentes fica guardado', () => {
  it('reprodução, correção, roteiro e fluxo voltam do arquivo; o que rodava vira "parou quando o app fechou"', () => {
    const flow: FlowRun = {
      runId: 'fl-1',
      flowId: 'bug',
      name: 'Fluxo de bug',
      kind: 'bug',
      status: 'running',
      startedAt: running.startedAt,
      steps: [
        { agent: 'prevalidator', status: 'done' },
        { agent: 'reproducer', status: 'running' },
        { agent: 'fixer', status: 'pending' },
      ],
    };
    const before = withWork(buildSampleSnapshot(NOW), 't-4521', {
      reproduction: { runId: 'rp-1', ...running },
      fix: { runId: 'fx-1', status: 'done', startedAt: running.startedAt, branches: [{ repository: 'portal-api', branch: 'fix/4521', base: 'develop', changedFiles: ['a.cs'] }], summary: 'Corrigido.', review: { status: 'running', at: running.startedAt, findings: [] } },
      testPlan: { runId: 'tp-1', ...running },
      flowRun: flow,
    });
    const task = reopen(before).tasks.find((each) => each.id === 't-4521')!;
    expect(task.reproduction).toMatchObject({ runId: 'rp-1', status: 'interrupted', finishedAt: CONTEXT.now });
    expect(task.reproduction?.progress).toBeUndefined();
    // A correção terminou; só a revisão dela ficou no meio.
    expect(task.fix).toMatchObject({ status: 'done', summary: 'Corrigido.', review: { status: 'failed' } });
    expect(task.testPlan?.status).toBe('interrupted');
    expect(task.flowRun).toMatchObject({ status: 'failed', interruptedAt: CONTEXT.now });
    expect(task.flowRun?.steps.map((step) => step.status)).toEqual(['done', 'failed', 'pending']);
  });

  it('o que estava pronto volta como estava', () => {
    const before = withWork(buildSampleSnapshot(NOW), 't-4521', {
      reproduction: { runId: 'rp-2', status: 'done', startedAt: running.startedAt, verdict: 'reproduced', explanation: 'Acontece.', steps: ['Abrir', 'Pagar'], credits: 2 },
    });
    expect(reopen(before).tasks.find((each) => each.id === 't-4521')!.reproduction).toEqual(before.tasks.find((each) => each.id === 't-4521')!.reproduction);
  });

  it('o que veio estragado no arquivo fica de fora, sem derrubar a tarefa', () => {
    const file = JSON.parse(JSON.stringify(toPersisted(buildSampleSnapshot(NOW), NOW)));
    file.tasks[0].reproduction = { status: 'running' };
    file.tasks[0].fix = { runId: 'f', status: 'done', startedAt: 'x' };
    file.tasks[0].flowRun = { runId: 'f', status: 'andando' };
    const task = migrate(file).tasks[0]!;
    expect(task.reproduction).toBeUndefined();
    expect(task.fix).toBeUndefined();
    expect(task.flowRun).toBeUndefined();
    expect(task.title).toBeTruthy();
  });
});

describe('o que parou quando o app fechou', () => {
  const bugTask = (patch: Partial<Task>): Task => {
    const base = buildSampleSnapshot(NOW).tasks.find((each) => each.id === 't-5133')!;
    return {
      ...base,
      title: 'Erro ao aprovar pedidos em lote',
      stage: 'todo',
      prevalidation: base.prevalidation ?? { runId: 'pv', status: 'done', startedAt: 'x', findings: [], usedNoteIds: [], codeRead: [] },
      ...patch,
    };
  };

  it('o agente de bug retoma a validação uma vez só', () => {
    const task = bugTask({ reproduction: { runId: 'rp', status: 'interrupted', startedAt: 'x' }, autopilot: { reproducedAt: 'x' } });
    expect(nextBugStep(task, 'fazer')).toBe('reproduce');
    expect(nextBugStep({ ...task, resume: { auto: { reproduction: 'y' } } }, 'fazer')).toBeUndefined();
    // Parado pela pessoa não volta.
    expect(nextBugStep({ ...task, reproduction: { runId: 'rp', status: 'cancelled', startedAt: 'x' } }, 'fazer')).toBeUndefined();
    // Desligado, não.
    expect(nextBugStep(task, 'desligado')).toBeUndefined();
  });

  it('a correção que o próprio agente de bug abriu volta uma vez; a pedida pelo botão vai para o Agora', () => {
    const reproduced = { runId: 'rp', status: 'done' as const, startedAt: 'x', verdict: 'reproduced' as const };
    const mine = bugTask({ reproduction: reproduced, fix: { runId: 'fx', status: 'interrupted', startedAt: 'x', branches: [], auto: true, draft: true }, autopilot: { fixedAt: 'x' } });
    expect(nextBugStep(mine, 'fazer')).toBe('fix');
    expect(nextBugStep(mine, 'propor')).toBeUndefined();
    const clicked = bugTask({ reproduction: reproduced, fix: { runId: 'fx', status: 'interrupted', startedAt: 'x', branches: [] } });
    expect(nextBugStep(clicked, 'fazer')).toBeUndefined();
    const settings = { ...buildSampleSnapshot(NOW).settings, agents: only('bug') };
    expect(autoResumes(mine, 'fix', settings)).toBe(true);
    expect(autoResumes(clicked, 'fix', settings)).toBe(false);
    expect(interruptedWork({ tasks: [mine, clicked].map((task, index) => ({ ...task, id: `t${index}` })), settings }).map((each) => each.taskId)).toEqual(['t1']);
  });

  it('o roteiro em homologação volta uma vez só', () => {
    const base = buildSampleSnapshot(NOW).tasks.find((each) => each.id === 't-4467')!;
    const task: Task = { ...base, stage: 'homologation', testPlan: { runId: 'tp', status: 'interrupted', startedAt: 'x' }, autopilot: { testPlanAt: 'x' } };
    expect(needsTestPlan(task, 'propor')).toBe(true);
    expect(needsTestPlan({ ...task, resume: { auto: { testPlan: 'y' } } }, 'propor')).toBe(false);
    expect(needsTestPlan({ ...task, stage: 'doing', promotions: { ...task.promotions, hml: { ...task.promotions.hml, status: 'not-started' } } }, 'propor')).toBe(false);
  });

  it('um fluxo interrompido leva junto os trabalhos dos agentes dele; "Deixar assim" tira do Agora', () => {
    const base = buildSampleSnapshot(NOW).tasks[0]!;
    const task: Task = {
      ...base,
      stage: 'doing',
      reproduction: { runId: 'rp', status: 'interrupted', startedAt: 'x', finishedAt: 'y' },
      cloudCheck: { runId: 'cc', status: 'interrupted', startedAt: 'x', ask: { stack: 'portal-api-hml' }, evidence: [] },
      flowRun: { runId: 'fl', flowId: 'bug', name: 'Fluxo de bug', kind: 'bug', status: 'failed', startedAt: 'x', interruptedAt: 'y', steps: [{ agent: 'reproducer', status: 'failed' }] },
    };
    expect(interruptedOf(task).map((each) => each.kind)).toEqual(['flow', 'cloudCheck']);
    expect(nextBugStep(task, 'fazer')).toBeUndefined();
    const left = leaveInterrupted(task, ['fl']);
    expect(interruptedOf(left).map((each) => each.kind)).toEqual(['cloudCheck']);
    // Concluída, nada aparece.
    expect(interruptedOf({ ...task, stage: 'done' })).toEqual([]);
  });
});

describe('"Retomar" e "Deixar assim"', () => {
  function app(change: (snapshot: Snapshot) => Snapshot) {
    let snapshot = change(buildSampleSnapshot(NOW));
    const base = {
      read: () => snapshot,
      write: (next: Snapshot) => {
        snapshot = next;
      },
      context: () => CONTEXT,
    };
    const services = createFakeServices({ delayMs: 0, projects: () => [] });
    const cloud = cloudCheckActions({ ...base, services });
    const started: string[] = [];
    const resume = resumeActions({
      ...base,
      begin: {
        flow: async (taskId) => void started.push(`flow:${taskId}`),
        prevalidation: (taskId) => started.push(`prevalidation:${taskId}`),
        reproduction: (taskId) => started.push(`reproduction:${taskId}`),
        fix: (taskId, options) => started.push(`fix:${taskId}:${options.draft ? 'draft' : 'open'}`),
        testPlan: (taskId) => started.push(`testPlan:${taskId}`),
        cloudCheck: (taskId, ask) => {
          started.push(`cloudCheck:${taskId}:${ask.stack}`);
          return cloud.beginCloudCheck(taskId, ask);
        },
        dataAnalysis: (taskId, ask) => started.push(`dataAnalysis:${taskId}:${ask.question}:${ask.databaseIds.join(',')}`),
      },
    });
    return { resume, started, get: () => snapshot };
  }

  const interrupted = (snapshot: Snapshot): Snapshot =>
    withWork(withWork(snapshot, 't-4521', { stage: 'doing', cloudCheck: { runId: 'cc', status: 'interrupted', startedAt: 'x', ask: { stack: 'portal-api-hml', region: 'sa-east-1' }, evidence: [] } }), 't-4498', {
      stage: 'doing',
      dataAnalysis: { runId: 'da', status: 'interrupted', startedAt: 'x', question: 'Quantos boletos falharam?', databaseIds: ['pagamentos-hml'] },
    });

  it('retoma cada trabalho com o que a pessoa tinha pedido e conta na tarefa', async () => {
    const it_ = app(interrupted);
    expect(interruptedWork(it_.get())).toHaveLength(2);
    expect(await it_.resume.resumeInterrupted()).toBe(2);
    expect(it_.started).toEqual(['cloudCheck:t-4521:portal-api-hml', 'dataAnalysis:t-4498:Quantos boletos falharam?:pagamentos-hml']);
    const task = it_.get().tasks.find((each) => each.id === 't-4521')!;
    expect(task.cloudCheck?.runId).not.toBe('cc');
    expect(task.history[0]?.text).toBe('Conferir CloudFormation: retomado depois que o app fechou.');
  });

  it('só os de uma tarefa, quando pedida', async () => {
    const it_ = app(interrupted);
    expect(await it_.resume.resumeInterrupted('t-4498')).toBe(1);
    expect(it_.started).toEqual(['dataAnalysis:t-4498:Quantos boletos falharam?:pagamentos-hml']);
  });

  it('"Deixar assim" tira do Agora e o resultado parcial continua na tarefa', async () => {
    const it_ = app(interrupted);
    await it_.resume.leaveInterrupted();
    expect(interruptedWork(it_.get())).toEqual([]);
    expect(it_.get().tasks.find((each) => each.id === 't-4498')!.dataAnalysis?.question).toBe('Quantos boletos falharam?');
    // E continua assim depois de fechar e abrir.
    expect(interruptedWork(reopen(it_.get()))).toEqual([]);
  });
});

describe('o Automático retoma sozinho', () => {
  it('a validação interrompida volta uma vez, e o histórico diz por quê', async () => {
    let snapshot = withWork({ ...buildSampleSnapshot(NOW), settings: { ...buildSampleSnapshot(NOW).settings, agents: only('bug') } }, 't-5133', {
      title: 'Erro ao aprovar pedidos em lote',
      reproduction: { runId: 'rp-old', status: 'interrupted', startedAt: 'x' },
      autopilot: { reproducedAt: 'x' },
    });
    let sequence = 0;
    const base = {
      read: () => snapshot,
      write: (next: Snapshot) => {
        snapshot = next;
      },
      context: () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-n-${++sequence}` }),
      services: createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects }),
    };
    const agents = agentActions({ ...base, progressEveryMs: 0 });
    const autopilot = autopilotActions({ ...base, agents, drift: driftActions(base), freshness: freshnessActions(base), sendToCards: () => undefined, cardEveryMs: 0, prEveryMs: 0 });
    // Antes de rodar, o Agora não mostra: é o Automático que vai pegar.
    expect(interruptedWork(snapshot).some((each) => each.taskId === 't-5133')).toBe(false);
    await autopilot.tick();
    const task = snapshot.tasks.find((each) => each.id === 't-5133')!;
    expect(task.reproduction).toMatchObject({ status: 'done' });
    expect(task.resume?.auto?.reproduction).toBeTruthy();
    expect(task.history.some((entry) => entry.text === 'O app tinha fechado no meio: o agente de bug retomou a validação.')).toBe(true);
    // Interrompido de novo: não volta sozinho, vai para o Agora.
    snapshot = withWork(snapshot, 't-5133', { reproduction: { runId: 'rp-again', status: 'interrupted', startedAt: 'x' } });
    expect(nextBugStep(snapshot.tasks.find((each) => each.id === 't-5133')!, 'fazer')).toBeUndefined();
    expect(interruptedWork(snapshot).map((each) => [each.taskId, each.kind])).toContainEqual(['t-5133', 'reproduction']);
    autopilot.dispose?.();
  });
});

describe('a aba Agentes numa lista só', () => {
  const base = (): Task => ({ ...buildSampleSnapshot(NOW).tasks.find((each) => each.id === 't-4498')! });
  const settings = buildSampleSnapshot(NOW).settings;

  it('segue a ordem do fluxo, e "Pode iniciar" some quando a função está desligada', () => {
    expect(taskAgentOrder(base(), settings, { fix: true, databases: true }).map((row) => row.agent)).toEqual(['prevalidator', 'reproducer', 'fixer', 'tester', 'cloudformation', 'analyst']);
    expect(taskAgentOrder(base(), settings, { fix: false, databases: true }).map((row) => row.agent)).not.toContain('fixer');
  });

  it('o CloudFormation e o analista sobem quando o card fala de AWS ou de dados; "o banco cobra" não conta', () => {
    expect(mentionsData(base())).toBe(false);
    const cloud = { ...base(), summary: 'O API Gateway devolve 502 depois da subida.' };
    expect(taskAgentOrder(cloud, settings, { fix: true, databases: true })[0]).toEqual({ agent: 'cloudformation', first: 'cloud' });
    const data = { ...base(), summary: 'Há registros duplicados na tabela de pedidos.' };
    expect(taskAgentOrder(data, settings, { fix: true, databases: true })[0]).toEqual({ agent: 'analyst', first: 'data' });
    // Sem banco liberado aos agentes, não sobe.
    expect(taskAgentOrder(data, settings, { fix: true, databases: false })[0]?.agent).toBe('prevalidator');
  });

  it('diz em que pé está cada um e quanto gastou', () => {
    const task: Task = {
      ...base(),
      fix: { runId: 'f', status: 'done', startedAt: 'x', branches: [], review: { status: 'running', at: 'x', findings: [] } },
      aiSpend: { byProvider: {}, byKind: { fix: { credits: 120, runs: 1 }, 'cloud-check': { credits: 30, runs: 2 } }, firstAt: 'x', lastAt: 'y' },
    };
    expect(agentRowState(task, 'fixer')).toBe('running');
    expect(agentRowState(task, 'analyst')).toBe('idle');
    expect(agentSpent(task, 'fixer')).toBe(120);
    expect(agentSpent(task, 'cloudformation')).toBe(30);
  });
});
