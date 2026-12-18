import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { RepositoryDef, Task } from '@shared/domain/model';
import { solveActions } from '@shared/application/ai/agent-solve';
import { beforeStart, cleanPending, openQuestionsOf, pendingStateIn, readAgentSolve, solveBaseOf, solveQuestionText } from '@shared/domain/ai/agent-solve';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const NOW = new Date(2026, 11, 16, 15, 0);
const TASK = 't-4521';

function app(change: (snapshot: Snapshot) => Snapshot = (snapshot) => snapshot) {
  let snapshot = change(buildSampleSnapshot(NOW));
  let sequence = 0;
  const ran: Array<{ taskId: string; flowId?: string }> = [];
  const actions = solveActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix) => `${prefix}-${++sequence}` }),
    runAgentFlow: async (taskId, flowId) => {
      ran.push({ taskId, ...(flowId ? { flowId } : {}) });
    },
  });
  return { actions, ran, get: () => snapshot, task: (id = TASK): Task => snapshot.tasks.find((task) => task.id === id)! };
}

const repo = (over: Partial<RepositoryDef> = {}): Pick<RepositoryDef, 'id' | 'environmentBranches' | 'baseBranch'> => ({
  id: 'r1',
  baseBranch: 'main',
  environmentBranches: { dev: 'develop', hml: 'homolog', prod: 'master' },
  ...over,
});

describe('Resolver com o agente: as regras', () => {
  it('acha o estado de pendente do board, se houver', () => {
    expect(pendingStateIn([{ name: 'Active' }, { name: 'Pendente' }, { name: 'Closed' }])).toBe('Pendente');
    expect(pendingStateIn([{ name: 'Active' }, { name: 'Blocked' }])).toBe('Blocked');
    expect(pendingStateIn([{ name: 'Aguardando cliente' }])).toBe('Aguardando cliente');
    expect(pendingStateIn([{ name: 'Active' }, { name: 'Resolved' }, { name: 'Closed' }])).toBeUndefined();
  });

  it('parte da branch que a tarefa já usa; senão, da escolhida (produção por padrão)', () => {
    const base = { repositories: [] as Task['repositories'] };
    expect(solveBaseOf({ ...base, solve: { from: { environment: 'prod' }, at: '', status: 'started' } }, repo())).toBe('master');
    expect(solveBaseOf({ ...base, solve: { from: { environment: 'dev' }, at: '', status: 'started' } }, repo())).toBe('develop');
    expect(solveBaseOf({ ...base, solve: { from: { branch: 'release/2.3' }, at: '', status: 'started' } }, repo())).toBe('release/2.3');
    expect(solveBaseOf({ ...base, solve: undefined }, repo())).toBeUndefined();
    expect(solveBaseOf({ repositories: [{ repositoryId: 'r1', branch: 'feature/x', from: 'hotfix/base' } as Task['repositories'][number]], solve: { from: { environment: 'prod' }, at: '', status: 'started' } }, repo())).toBe('hotfix/base');
  });

  it('a pendência vazia não conta, e o que vem do disco é conferido', () => {
    expect(cleanPending({ what: '   ' })).toBeUndefined();
    expect(cleanPending({ who: '  Ana   Souza ', what: 'confirmar desconto ' })).toEqual({ who: 'Ana Souza', what: 'confirmar desconto' });
    expect(readAgentSolve({ from: { environment: 'hml' }, at: 'x', status: 'waiting', pending: { what: 'a' }, flowId: 'bug' })).toEqual({ from: { environment: 'hml' }, at: 'x', status: 'waiting', pending: { what: 'a' }, flowId: 'bug' });
    expect(readAgentSolve({ from: { environment: 'qa' }, at: 'x', status: 'waiting' })).toBeUndefined();
    expect(readAgentSolve({ from: { branch: 'main' }, at: 'x', status: 'whatever' })).toBeUndefined();
  });

  it('as dúvidas da leitura do card viram a pendência sugerida', () => {
    const task = {
      prevalidation: {
        runId: 'p',
        status: 'done',
        startedAt: '',
        findings: [
          { section: 'questions', text: 'O desconto vale para boleto vencido?' },
          { section: 'where', text: 'src/boleto.ts' },
        ],
        usedNoteIds: [],
      },
    } as unknown as Pick<Task, 'prevalidation'>;
    expect(openQuestionsOf(task)).toEqual(['O desconto vale para boleto vencido?']);
  });

  it('a pergunta pronta para copiar cumprimenta quem responde', () => {
    expect(solveQuestionText({ title: 'Boleto', cardId: 12 }, { who: 'Ana Souza', what: 'Vale para vencido?' })).toBe('Oi, Ana! Antes de começar #12 Boleto, preciso de uma resposta:\nVale para vencido?');
  });
});

describe('Resolver com o agente: as ações', () => {
  it('sem pendência, guarda a branch e o fluxo começa', async () => {
    const it = app();
    const result = await it.actions.solveWithAgent(TASK, { from: { environment: 'prod' } });
    expect(result).toEqual({ started: true });
    expect(it.ran).toEqual([{ taskId: TASK }]);
    expect(it.task().solve).toMatchObject({ from: { environment: 'prod' }, status: 'started', startedAt: NOW.toISOString() });
    expect(beforeStart(it.get())).toHaveLength(0);
  });

  it('com pendência, espera: entra em "Esperando alguém", aparece em "Antes de começar" e o card vai para "Para aprovar"', async () => {
    const it = app();
    const cardId = it.task().cardId!;
    const result = await it.actions.solveWithAgent(TASK, { from: { branch: 'release/2.3' }, pending: { who: 'Ana', what: 'O desconto vale para vencido?' }, cardState: { from: 'Active', to: 'Pendente' } });
    expect(result.started).toBe(false);
    expect(it.ran).toEqual([]);
    expect(it.task().waitingOn).toMatchObject({ who: 'Ana', what: 'O desconto vale para vencido?' });
    expect(beforeStart(it.get()).map((each) => each.task.id)).toEqual([TASK]);
    const request = (it.get().chatRequests ?? []).find((each) => each.id === result.requestId);
    expect(request).toMatchObject({ kind: 'card-state', cardId, to: 'Pendente', status: 'waiting', origin: 'agent-solve' });

    await it.actions.startSolve(TASK);
    expect(it.ran).toEqual([{ taskId: TASK }]);
    expect(it.task().waitingOn).toBeUndefined();
    expect(it.task().solve).toMatchObject({ status: 'started', from: { branch: 'release/2.3' } });
    expect(it.task().solve?.pending).toBeUndefined();
    expect(beforeStart(it.get())).toHaveLength(0);
  });

  it('a resposta que destrava vira memória do Maestro (pelo juiz) e vai no histórico; coisa do dia não', async () => {
    const it = app();
    await it.actions.solveWithAgent(TASK, { from: { environment: 'prod' }, pending: { who: 'Ana', what: 'Como o SAP recebe as baixas?' } });
    await it.actions.startSolve(TASK, 'O Pagamentos manda as baixas para o SAP por arquivo toda noite.');
    const kept = it.get().brain.find((note) => note.text === 'O Pagamentos manda as baixas para o SAP por arquivo toda noite.');
    expect(kept).toMatchObject({ source: { kind: 'answer', taskId: TASK, said: 'Como o SAP recebe as baixas?' }, trust: 'high', systemId: it.task().systemId });
    expect(it.task().history.some((entry) => entry.text.includes('O Pagamentos manda as baixas'))).toBe(true);
    expect(it.ran).toEqual([{ taskId: TASK }]);

    const other = app();
    await other.actions.solveWithAgent(TASK, { from: { environment: 'prod' }, pending: { what: 'falta o ok' } });
    const before = other.get().brain.length;
    await other.actions.startSolve(TASK, 'Ana disse que hoje pode.');
    expect(other.get().brain).toHaveLength(before);
    expect(other.ran).toEqual([{ taskId: TASK }]);
  });

  it('o fluxo escolhido no modal é o que roda depois de "Pode começar"', async () => {
    const it = app();
    await it.actions.solveWithAgent(TASK, { from: { environment: 'prod' }, pending: { what: 'falta o layout' }, flowId: 'other' });
    expect(it.task().waitingOn).toBeUndefined();
    await it.actions.startSolve(TASK);
    expect(it.ran).toEqual([{ taskId: TASK, flowId: 'other' }]);
  });

  it('"Tirar pendência": a tarefa não espera mais, o pedido do card é recusado e o agente não começa', async () => {
    const it = app();
    const { requestId } = await it.actions.solveWithAgent(TASK, { from: { environment: 'prod' }, pending: { who: 'Ana', what: 'x' }, cardState: { from: 'Active', to: 'Pendente' } });
    await it.actions.dropSolve(TASK);
    expect(it.task().solve).toBeUndefined();
    expect(it.task().waitingOn).toBeUndefined();
    expect((it.get().chatRequests ?? []).find((each) => each.id === requestId)?.status).toBe('refused');
    expect(it.ran).toEqual([]);
  });

  it('uma espera de outro card continua quando o agente começa', async () => {
    const it = app();
    await it.actions.solveWithAgent(TASK, { from: { environment: 'prod' }, pending: { what: 'x' } });
    const card = { id: 9, project: 'Outro', type: 'Bug', title: 'API', url: '', state: 'Active', category: 'in-progress' as const, checkedAt: NOW.toISOString() };
    const snapshot = it.get();
    const withCard = { ...snapshot, tasks: snapshot.tasks.map((task) => (task.id === TASK ? { ...task, waitingOn: { who: 'Time B', since: NOW.toISOString(), card } } : task)) };
    const again = app(() => withCard);
    await again.actions.startSolve(TASK);
    expect(again.task().waitingOn?.who).toBe('Time B');
  });
});
