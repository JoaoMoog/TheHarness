import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Task } from '@shared/domain/model';
import { agentActions } from '@shared/application/ai/agents';
import { flowActions } from '@shared/application/ai/flows';
import type { FlowsHost } from '@shared/application/ai/flows';
import type { Services } from '@shared/application/ports';
import { DEFAULT_FLOWS, flowFor, readAgentFlows, resumeRun, shouldAskFlow, workKindOf } from '@shared/domain/ai/flows';
import { DEFAULT_AGENT_GUIDES, DEFAULT_BASE_GUIDE, guideRules, guideText, readAgentGuides, rulesOf, withGuide } from '@shared/domain/ai/agent-guides';
import { nextBugStep } from '@shared/domain/ai/autopilot';
import { changeTask } from '@shared/domain/connections/connected-state';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { reproducePrompt } from '../../src/main/adapters/ai/agent-prompts';
import { migrate } from '@shared/application/persisted';

const NOW = new Date(2026, 10, 25, 9, 30);
const TASK = 't-4521';

const fakes = (): Services => createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects });

/** O app com os agentes de verdade (IA, Git e Azure de mentira) e o pré-validador fingido. */
function app(change: (snapshot: Snapshot) => Snapshot = (snapshot) => snapshot, override: Partial<FlowsHost['begin']> = {}) {
  let snapshot = change(buildSampleSnapshot(NOW));
  let sequence = 0;
  const read = (): Snapshot => snapshot;
  const write = (next: Snapshot): void => {
    snapshot = next;
  };
  const context = () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-${++sequence}` });
  const agents = agentActions({ read, write, context, services: fakes(), progressEveryMs: 0 });
  const begun: string[] = [];
  const flows = flowActions({
    read,
    write,
    context,
    wait: async () => undefined,
    begin: {
      prevalidator: (taskId) => {
        begun.push('prevalidator');
        write(
          changeTask(read(), taskId, (task) => ({
            ...task,
            prevalidation: { runId: 'pv-x', status: 'done', startedAt: NOW.toISOString(), finishedAt: NOW.toISOString(), understanding: 'Entendi o pedido.', findings: [], usedNoteIds: [], codeRead: [] },
          })),
        );
        return { done: Promise.resolve() };
      },
      reproducer: (taskId) => (begun.push('reproducer'), agents.beginReproduction(taskId)),
      fixer: (taskId, run) => (begun.push('fixer'), agents.beginFix(taskId, { draft: true, ...(run.kind === 'bug' ? { why: 'bug' as const } : {}) })),
      tester: (taskId) => (begun.push('tester'), agents.beginTestPlan(taskId)),
      cloudformation: () => (begun.push('cloudformation'), { done: Promise.resolve() }),
      ...override,
    },
    stop: async (taskId, agent) => {
      if (agent !== 'prevalidator' && agent !== 'code-reviewer') await agents.stopAgentWork(taskId, agent === 'reproducer' ? 'reproduction' : agent === 'tester' ? 'testPlan' : 'fix');
    },
  });
  return { flows, begun, get: read, set: write, task: (id = TASK): Task => snapshot.tasks.find((task) => task.id === id)! };
}

const PREVALIDATED: Task['prevalidation'] = { runId: 'pv-0', status: 'done', startedAt: NOW.toISOString(), finishedAt: NOW.toISOString(), understanding: 'Já lido.', findings: [], usedNoteIds: [], codeRead: [] };
const prevalidated = (snapshot: Snapshot): Snapshot => changeTask(snapshot, TASK, (task) => ({ ...task, prevalidation: PREVALIDATED }));
const withoutPrevalidation = (snapshot: Snapshot): Snapshot => changeTask(snapshot, TASK, ({ prevalidation: _gone, flowRun: _run, ...task }) => task as Task);

describe('o tipo do trabalho e o fluxo de cada card', () => {
  it('separa bug, feature e o resto pelo tipo do card e pelas palavras do pedido', () => {
    expect(workKindOf({ title: 'Erro ao salvar pedido', summary: '', card: undefined })).toBe('bug');
    expect(workKindOf({ title: 'Tela', summary: '', card: { type: 'Bug' } as Task['card'] })).toBe('bug');
    expect(workKindOf({ title: 'Exportar boletos', summary: '', card: { type: 'User Story' } as Task['card'] })).toBe('feature');
    expect(workKindOf({ title: 'Criar relatório de vendas', summary: '', card: undefined })).toBe('feature');
    expect(workKindOf({ title: 'Atualizar documentação', summary: '', card: undefined })).toBe('other');
  });

  it('usa o primeiro fluxo do tipo, os da pessoa no lugar dos de fábrica', () => {
    expect(flowFor({}, { title: 'Erro no login', summary: '' }).id).toBe('bug');
    const mine = [{ id: 'meu', name: 'Só ler', kind: 'bug' as const, steps: [{ agent: 'prevalidator' as const }] }];
    expect(flowFor({ agentFlows: mine }, { title: 'Erro no login', summary: '' }).id).toBe('meu');
    // Sem fluxo do tipo: o primeiro que houver.
    expect(flowFor({ agentFlows: mine }, { title: 'Criar tela nova', summary: '' }).id).toBe('meu');
  });

  it('lê do arquivo só fluxos com passos conhecidos, e "Fazer agora" só pergunta quando faz sentido', () => {
    expect(readAgentFlows([{ id: 'x', name: ' Meu ', kind: 'bug', steps: [{ agent: 'fixer', waitForMe: true }, { agent: 'hacker' }] }, { id: 'y', kind: 'nada', steps: [] }])).toEqual([
      { id: 'x', name: 'Meu', kind: 'bug', steps: [{ agent: 'fixer', waitForMe: true }] },
    ]);
    expect(readAgentFlows([])).toBeUndefined();
    const open = { stage: 'todo' as const, flowRun: undefined };
    expect(shouldAskFlow({}, true, open)).toBe(true);
    expect(shouldAskFlow({ askFlowOnFocus: false }, true, open)).toBe(false);
    expect(shouldAskFlow({}, false, open)).toBe(false);
    expect(shouldAskFlow({}, true, { stage: 'done', flowRun: undefined })).toBe(false);
  });
});

describe('o jeito de cada agente', () => {
  it('junta o modelo padrão e o texto do agente, uma regra por linha', () => {
    expect(rulesOf('- Faça A\n\n2) Faça B\n• C')).toEqual(['Faça A', 'Faça B', 'C']);
    const settings = { agentGuides: { base: { does: 'Fale simples', avoid: '' }, agents: { fixer: { does: 'Use o padrão Result', avoid: 'Nada de reflection' } } } };
    expect(guideRules(settings, 'fixer')).toEqual({ does: ['Fale simples', 'Use o padrão Result'], avoid: ['Nada de reflection'] });
    expect(guideText(settings, 'fixer')).toBe('Faça:\n- Fale simples\n- Use o padrão Result\nNão faça:\n- Nada de reflection');
    // Sem nada escrito pela pessoa: os textos de fábrica.
    expect(guideRules({}, 'tester').does).toEqual([...rulesOf(DEFAULT_BASE_GUIDE.does), ...rulesOf(DEFAULT_AGENT_GUIDES.tester.does)]);
  });

  it('guarda só o que mudou: voltar ao texto de fábrica tira do arquivo', () => {
    const changed = withGuide(undefined, 'fixer', { does: 'Outra coisa', avoid: '' });
    expect(changed).toEqual({ agents: { fixer: { does: 'Outra coisa', avoid: '' } } });
    expect(withGuide(changed, 'fixer', DEFAULT_AGENT_GUIDES.fixer)).toEqual({});
    expect(withGuide({}, 'base', { does: 'x', avoid: 'y' })).toEqual({ base: { does: 'x', avoid: 'y' } });
    expect(readAgentGuides({ base: { does: 'a', avoid: 'b' }, agents: { fixer: { does: 'c', avoid: 'd' }, intruso: { does: 'e', avoid: 'f' } } })).toEqual({
      base: { does: 'a', avoid: 'b' },
      agents: { fixer: { does: 'c', avoid: 'd' } },
    });
  });

  it('as regras vão para a IA num bloco próprio, como dado escapado', () => {
    const prompt = reproducePrompt({
      task: { title: 'T', summary: 'S', acceptance: [], followUps: [] },
      repositories: [{ name: 'api', path: '/c/api' }],
      notes: [],
      model: 'auto',
      maxCredits: 10,
      instructions: 'Faça:\n- Olhe <Validacao>',
    });
    expect(prompt).toContain('<regras-da-pessoa>\nFaça:\n- Olhe &lt;Validacao&gt;\n</regras-da-pessoa>');
    expect(prompt.indexOf('<regras-da-pessoa>')).toBeLessThan(prompt.indexOf('<pedido'));
  });

  it('o arquivo de dados guarda os textos, os fluxos e a pergunta do "Fazer agora"', () => {
    const state = migrate({
      version: 5,
      settings: { agentGuides: { base: { does: 'a', avoid: '' } }, agentFlows: [{ id: 'f', name: 'F', kind: 'feature', steps: [{ agent: 'fixer' }] }], askFlowOnFocus: false },
    });
    expect(state.settings).toMatchObject({ agentGuides: { base: { does: 'a', avoid: '' } }, agentFlows: [{ id: 'f' }], askFlowOnFocus: false });
    expect(migrate({ version: 5, settings: {} }).settings).not.toHaveProperty('agentFlows');
  });
});

describe('"Deixar os agentes fazerem"', () => {
  it('roda o fluxo de bug do começo ao fim: lê, reproduz, corrige (rascunho), revisa e escreve o roteiro', async () => {
    const it = app(withoutPrevalidation);
    await it.flows.runAgentFlow(TASK, 'bug');
    await it.flows.idle();
    const run = it.task().flowRun!;
    expect(run.status).toBe('done');
    expect(run.steps.map((step) => [step.agent, step.status])).toEqual([
      ['prevalidator', 'done'],
      ['reproducer', 'done'],
      ['fixer', 'done'],
      ['code-reviewer', expect.stringMatching(/done|skipped/)],
      ['tester', 'done'],
    ]);
    expect(it.begun).toEqual(['prevalidator', 'reproducer', 'fixer', 'tester']);
    expect(it.task().fix).toMatchObject({ status: 'done', draft: true });
    expect(it.task().testPlan?.status).toBe('done');
    expect(it.task().history.map((line) => line.text)).toContain('Agentes começaram: Fluxo de bug.');
    expect(it.task().history[0]?.text).toBe('Fluxo de bug terminou.');
  });

  it('aproveita o que já está pronto na tarefa em vez de pagar a IA de novo', async () => {
    const it = app(prevalidated);
    expect(it.task().prevalidation?.status).toBe('done');
    await it.flows.runAgentFlow(TASK, 'other');
    await it.flows.idle();
    expect(it.begun[0]).toBe('fixer');
    expect(it.task().flowRun?.steps[0]).toMatchObject({ agent: 'prevalidator', status: 'done', reused: true });
  });

  it('para no passo "esperar meu ok" e segue com "Pode seguir"', async () => {
    const it = app();
    await it.flows.runAgentFlow(TASK, 'feature');
    await it.flows.idle();
    expect(it.task().flowRun).toMatchObject({ status: 'waiting' });
    expect(it.task().flowRun?.steps[1]).toMatchObject({ agent: 'fixer', status: 'waiting' });
    expect(it.begun).not.toContain('fixer');
    await it.flows.continueAgentFlow(TASK);
    await it.flows.idle();
    expect(it.task().flowRun?.status).toBe('done');
    expect(it.begun).toContain('fixer');
  });

  it('um passo que não deixa resultado não terminou: o fluxo para e pode ser tentado de novo', async () => {
    const it = app(withoutPrevalidation, { reproducer: () => ({ done: Promise.resolve() }) });
    await it.flows.runAgentFlow(TASK, 'bug');
    await it.flows.idle();
    const run = it.task().flowRun!;
    expect(run).toMatchObject({ status: 'failed', note: 'Não terminou de seguir o cenário.' });
    expect(run.steps[1]).toMatchObject({ agent: 'reproducer', status: 'failed' });
    expect(resumeRun(run).steps[1]).toEqual({ agent: 'reproducer', status: 'pending' });
  });

  it('quando o validador diz que o problema não acontece, para antes de corrigir', async () => {
    const box: { set?: (next: Snapshot) => void; get?: () => Snapshot } = {};
    const it = app(withoutPrevalidation, {
      reproducer: (taskId) => {
        box.set!(changeTask(box.get!(), taskId, (task) => ({ ...task, reproduction: { runId: 'rp-x', status: 'done', startedAt: NOW.toISOString(), verdict: 'not-reproduced', explanation: 'Já funciona.' } })));
        return { done: Promise.resolve() };
      },
    });
    box.set = it.set;
    box.get = it.get;
    await it.flows.runAgentFlow(TASK, 'bug');
    await it.flows.idle();
    expect(it.task().flowRun).toMatchObject({ status: 'waiting', note: expect.stringContaining('Parei antes de corrigir') });
    expect(it.task().flowRun?.steps[1]).toMatchObject({ agent: 'reproducer', status: 'done' });
    expect(it.task().flowRun?.steps[2]).toMatchObject({ agent: 'fixer', status: 'pending' });
    expect(it.begun).not.toContain('fixer');
  });

  it('"Parar fluxo" para o agente da vez e o fluxo', async () => {
    const it = app(withoutPrevalidation, { reproducer: () => ({ done: new Promise<void>(() => undefined) }) });
    await it.flows.runAgentFlow(TASK, 'bug');
    await Promise.resolve();
    await Promise.resolve();
    expect(it.task().flowRun?.steps[1]?.status).toBe('running');
    await it.flows.stopAgentFlow(TASK);
    expect(it.task().flowRun).toMatchObject({ status: 'stopped', note: 'Você parou o fluxo.' });
    expect(it.task().flowRun?.steps[1]).toMatchObject({ status: 'skipped' });
    expect(it.task().history[0]?.text).toBe('Fluxo de bug parado.');
  });

  it('o agente de bug automático não entra numa tarefa que um fluxo está cuidando', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const base = snapshot.tasks.find((task) => task.id === TASK)!;
    const bug: Task = { ...base, title: 'Erro ao pagar', stage: 'todo', reproduction: undefined, prevalidation: PREVALIDATED };
    expect(nextBugStep(bug, 'fazer')).toBe('reproduce');
    const flowing: Task = { ...bug, flowRun: { runId: 'f', flowId: 'bug', name: 'Fluxo de bug', kind: 'bug', status: 'running', startedAt: NOW.toISOString(), steps: [] } };
    expect(nextBugStep(flowing, 'fazer')).toBeUndefined();
  });

  it('os fluxos de fábrica: bug reproduz antes de corrigir, feature espera o ok antes de desenvolver', () => {
    expect(DEFAULT_FLOWS.find((flow) => flow.kind === 'bug')?.steps.map((step) => step.agent)).toEqual(['prevalidator', 'reproducer', 'fixer', 'code-reviewer', 'tester']);
    expect(DEFAULT_FLOWS.find((flow) => flow.kind === 'feature')?.steps[1]).toEqual({ agent: 'fixer', waitForMe: true });
  });
});
