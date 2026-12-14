import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildOverview, upcomingPromotions } from '@shared/domain/tasks/overview';
import { openPending, openPendingCount, pendingOf, tasksToOffer } from '@shared/domain/tasks/pending';
import { nextAction } from '@shared/domain/tasks/route';
import { createSampleApi } from '@shared/adapters/sample/api';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

/** Uma manhã de quarta-feira fixa, para que "hoje", "ontem" e "em 2 dias" fiquem estáveis. */
const NOW = new Date(2026, 10, 25, 9, 30);

describe('a visão geral do dia de exemplo', () => {
  const snapshot = buildSampleSnapshot(NOW);
  const overview = buildOverview(snapshot, NOW, null);

  it('põe primeiro o que trava uma entrega, depois o que está marcado para hoje, depois o que só está atrasado', () => {
    const kinds = overview.attention.map((item) => item.kind);
    expect(kinds.slice(0, 2).sort()).toEqual(['mixed-changes', 'pipeline-failed']);
    expect(kinds[2]).toBe('promotion-today');
    expect(kinds).toContain('stalled');
    expect(kinds).toContain('client-waiting');
    expect(kinds).toContain('review-outdated');
    const severities = overview.attention.map((item) => item.severity);
    expect(severities.lastIndexOf('danger')).toBeLessThan(severities.indexOf('today'));
    expect(severities.lastIndexOf('today')).toBeLessThan(severities.indexOf('warning'));
  });

  it('leva ao topo do dia uma subida marcada para hoje', () => {
    expect(overview.attention.find((item) => item.kind === 'promotion-today')).toMatchObject({
      taskId: 't-4521',
      environment: 'hml',
    });
    // Uma marcada para outro dia espera a vez na tela de subidas.
    expect(overview.attention.filter((item) => item.kind === 'promotion-today')).toHaveLength(1);
  });

  it('lista as subidas marcadas, a mais próxima primeiro', () => {
    expect(upcomingPromotions(snapshot, null).map((item) => [item.taskId, item.environment])).toEqual([
      ['t-4521', 'hml'],
      ['t-4467', 'prod'],
    ]);
    expect(upcomingPromotions(snapshot, 'approver')).toEqual([]);
  });

  it('mostra as pendências ainda abertas, a mais nova primeiro', () => {
    expect(overview.pending.map((item) => item.id)).toEqual(['pe-1', 'pe-3', 'pe-2', 'pe-4']);
  });

  it('mostra as tarefas em mãos, a mexida mais recentemente primeiro, com onde cada uma parou', () => {
    expect(overview.doing.map((item) => item.taskId)).toEqual(['t-4521', 't-4540', 't-5120', 't-4498']);
    expect(overview.doing[0]?.note).toContain('Falta subir para homologação');
    expect(overview.overLimit).toBe(true);
  });

  it('conta o que espera para virar tarefa e para ser começado', () => {
    expect(overview).toMatchObject({ newRequests: 3, toStart: 2 });
  });

  it('restringe tudo a um sistema quando pedem', () => {
    const approver = buildOverview(snapshot, NOW, 'approver');
    expect(approver.doing.map((item) => item.taskId)).toEqual(['t-5120']);
    expect(approver.overLimit).toBe(false);
    expect(approver.pending.map((item) => item.id)).toEqual(['pe-2']);
    expect(approver.attention.every((item) => item.kind !== 'promotion-today')).toBe(true);
    // Um pedido ainda sem sistema aparece em todas as visões.
    expect(approver.newRequests).toBe(2);
    expect(approver.toStart).toBe(1);
  });

  it('ignora uma falha que uma execução mais nova já corrigiu', () => {
    const fixed = {
      ...snapshot,
      runs: [
        ...snapshot.runs,
        { ...snapshot.runs.find((run) => run.id === 'run-4')!, id: 'run-6', status: 'succeeded' as const, startedAt: NOW.toISOString() },
      ],
    };
    expect(buildOverview(fixed, NOW, null).attention.some((item) => item.kind === 'pipeline-failed')).toBe(false);
  });
});

describe('pendências', () => {
  const snapshot = buildSampleSnapshot(NOW);

  it('lista as pendências da própria tarefa, as abertas antes das feitas', () => {
    expect(pendingOf(snapshot, 't-4467').map((item) => item.id)).toEqual(['pe-4', 'pe-5']);
    expect(openPendingCount(snapshot, 't-4467')).toBe(1);
    expect(openPendingCount(snapshot, 't-4521')).toBe(2);
    expect(openPendingCount(snapshot, 't-5133')).toBe(0);
  });

  it('para de cobrar as pendências de uma tarefa concluída', () => {
    const finished = { ...snapshot, tasks: snapshot.tasks.map((task) => (task.id === 't-4521' ? { ...task, stage: 'done' as const } : task)) };
    expect(openPending(finished, null).map((item) => item.id)).toEqual(['pe-2', 'pe-4']);
  });

  it('oferece as tarefas em mãos, primeiro as de quem pediu, depois as mexidas mais recentemente', () => {
    expect(tasksToOffer(snapshot, 'Carlos Lima').map((task) => task.id)).toEqual(['t-5120', 't-4498', 't-4521', 't-4540']);
    expect(tasksToOffer(snapshot, 'carlos lima ', 2).map((task) => task.id)).toEqual(['t-5120', 't-4498']);
    // Sem ninguém citado: só as mexidas mais recentemente. Tarefas não começadas não são oferecidas.
    const offered = tasksToOffer(snapshot, undefined, 10).map((task) => task.id);
    expect(offered).toEqual(['t-4521', 't-4540', 't-3260', 't-5120', 't-5098', 't-4467', 't-4498']);
    expect(offered).not.toContain('t-5133');
  });
});

describe('o comportamento do app de exemplo', () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW }));
  afterEach(() => vi.useRealTimers());

  const api = () => createSampleApi({ now: () => new Date(), agentDelayMs: 10, stageDelayMs: 10 });

  it('mantém o mesmo snapshot até algo mudar, e então avisa quem está ouvindo', async () => {
    const sample = api();
    const before = sample.getSnapshot();
    expect(sample.getSnapshot()).toBe(before);

    const listener = vi.fn();
    const stop = sample.subscribe(listener);
    await sample.addInboxItem({ text: 'Novo pedido', from: 'Alguém', source: 'other' });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(sample.getSnapshot()).not.toBe(before);
    expect(sample.getSnapshot().inbox[0]?.text).toBe('Novo pedido');

    stop();
    await sample.discardInboxItem(sample.getSnapshot().inbox[0]!.id);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('transforma um pedido num card e o tira da Caixa de entrada', async () => {
    const sample = api();
    const item = sample.getSnapshot().inbox.find((candidate) => candidate.suggestion)!;
    const created = await sample.convertInboxItem(item.id, item.suggestion!);

    const after = sample.getSnapshot();
    expect(after.inbox.some((candidate) => candidate.id === item.id)).toBe(false);
    expect(after.tasks[0]).toMatchObject({ id: created.id, stage: 'todo', title: item.suggestion!.title });
    expect(created.cardId).toBeGreaterThan(5133);
  });

  it('aceita um pedido só com o texto, e um card com a prioridade dele', async () => {
    const sample = api();
    const item = await sample.addInboxItem({ text: 'Bom dia! Trocar o texto do botão de pagar.', source: 'meeting' });
    expect(item.from).toBeUndefined();

    const created = await sample.convertInboxItem(item.id, {
      title: 'Trocar o texto do botão de pagar',
      summary: item.text,
      acceptance: [],
      systemId: 'portal',
      priority: 1,
    });
    expect(created).toMatchObject({ priority: 1, stage: 'todo' });
    expect(created.requestedBy).toBeUndefined();
    expect(created.history[0]?.text).toBe('Card criado.');
  });

  it('começa uma tarefa: os repositórios escolhidos ganham a branch e a tarefa vai para "doing"', async () => {
    const sample = api();
    const started = sample.startTask({
      taskId: 't-5133',
      repositoryIds: ['approver-api', 'approver-web'],
      branch: 'feature/5133-filtro-centro-custo',
    });
    // A branch é criada em cada repositório, um por vez.
    await vi.advanceTimersByTimeAsync(20);
    expect(await started).toEqual({ keptChanges: [], editor: 'vscode' });

    const task = sample.getSnapshot().tasks.find((candidate) => candidate.id === 't-5133')!;
    expect(task.stage).toBe('doing');
    expect(task.repositories).toEqual([
      { repositoryId: 'approver-api', branch: 'feature/5133-filtro-centro-custo', from: 'master', unsentChanges: 0, changedFiles: 0 },
      { repositoryId: 'approver-web', branch: 'feature/5133-filtro-centro-custo', from: 'master', unsentChanges: 0, changedFiles: 0 },
    ]);
    expect(task.history.map((entry) => entry.text)).toContain('Tarefa iniciada. Pasta criada com approver-api e approver-web.');
    expect(nextAction(task)).toEqual({ kind: 'code' });
    await expect(sample.startTask({ taskId: 'nope', repositoryIds: [], branch: 'x' })).rejects.toThrow(/Unknown task/);
  });

  it('guarda a nota de onde a pessoa parou, e oferece a tarefa para retomar', async () => {
    const sample = api();
    await sample.saveStoppedNote('t-5120', 'Falta só o teste do lote grande.');

    const after = sample.getSnapshot();
    const task = after.tasks.find((candidate) => candidate.id === 't-5120')!;
    expect(task.stoppedAt).toEqual({ note: 'Falta só o teste do lote grande.', at: NOW.toISOString() });
    expect(task.history[0]?.text).toBe('Você anotou onde parou.');
    expect(buildOverview(after, NOW, null).doing[0]).toMatchObject({ taskId: 't-5120', note: 'Falta só o teste do lote grande.' });
  });

  it('"Virar tarefa": o organizador escreve a tarefa, o uso da IA conta, e isso aparece na tela Agentes', async () => {
    const sample = api();
    const usedBefore = sample.getSnapshot().aiUsage.used;
    const making = sample.makeTask('in-2');
    await vi.advanceTimersByTimeAsync(12);
    const task = await making;

    const after = sample.getSnapshot();
    expect(task).toMatchObject({ systemId: 'approver', requestedBy: 'Carlos Lima', origin: { draftBy: 'ai' } });
    expect(after.inbox.some((item) => item.id === 'in-2')).toBe(false);
    // Ler o pedido custou menos de um crédito; ler o código vem depois.
    expect(after.aiUsage.used).toBe(usedBefore + 1);
    expect(after.agentActivity[0]).toMatchObject({ agentId: 'organizer', summary: expect.stringContaining('Carlos Lima') });
  });

  it('"Criar card" cria o card que a tarefa mostra, com um clique', async () => {
    const sample = api();
    const task = (await sample.makeTask('in-3', { withoutAi: true }))!;
    expect(task.cardId).toBeUndefined();
    const pending = sample.previewCard(task.id);
    await vi.advanceTimersByTimeAsync(10);
    const preview = await pending;
    expect(preview.type).toBe('User Story');
    expect(preview.fields[0]).toEqual({ label: 'Título', value: task.title });

    const creating = sample.createCard(task.id);
    await vi.advanceTimersByTimeAsync(10);
    await creating;
    const after = sample.getSnapshot().tasks.find((candidate) => candidate.id === task.id)!;
    // O número seguinte aos dos cards que o exemplo já tem.
    expect(after.cardId).toBe(Math.max(...sample.getSnapshot().tasks.map((candidate) => candidate.cardId ?? 0)));
    expect(after.card).toBeDefined();
    expect(after.history[0]?.text).toBe(`Card ${after.cardId} criado no Azure.`);
    // Um segundo clique não cria mais nada.
    const again = sample.createCard(task.id);
    await vi.advanceTimersByTimeAsync(10);
    await again;
    expect(sample.getSnapshot().tasks.find((candidate) => candidate.id === task.id)!.cardId).toBe(after.cardId);
  });

  it('publica a tarefa quando termina o pipeline que ela esperava', async () => {
    const sample = api();
    const run = await sample.runPipeline({ pipelineId: 'portal-conciliacao', branch: 'develop', upToStageId: 'dev', taskId: 't-4540' });
    const task = () => sample.getSnapshot().tasks.find((candidate) => candidate.id === 't-4540')!;
    expect(task().promotions.dev.status).toBe('pipeline-running');

    await vi.advanceTimersByTimeAsync(200);
    expect(sample.getSnapshot().runs.find((candidate) => candidate.id === run.id)?.status).toBe('succeeded');
    expect(task().promotions.dev.status).toBe('live');
    expect(task().history[0]?.text).toBe('Publicado em Desenvolvimento.');
  });

  it('marca uma subida sem abrir um pull request', async () => {
    const sample = api();
    const at = new Date(2026, 10, 26, 10, 0).toISOString();
    await sample.promote({ taskId: 't-4540', environment: 'hml', scheduledFor: at });
    const promotion = sample.getSnapshot().tasks.find((candidate) => candidate.id === 't-4540')!.promotions.hml;
    expect(promotion).toEqual({ status: 'scheduled', scheduledFor: at });
  });

  it('faz a tarefa andar quando o cliente responde', async () => {
    const sample = api();
    await sample.recordClientValidation('t-4467', 'approved');
    expect(sample.getSnapshot().tasks.find((candidate) => candidate.id === 't-4467')).toMatchObject({
      stage: 'ready',
      clientValidation: 'approved',
    });
  });
});

describe('o que os agentes deixam para a pessoa', () => {
  const base = buildSampleSnapshot(NOW);
  const withTask = (id: string, change: (task: (typeof base.tasks)[number]) => (typeof base.tasks)[number]) => ({
    ...base,
    tasks: base.tasks.map((task) => (task.id === id ? change(task) : task)),
  });
  const kindsOf = (snapshot: typeof base, taskId: string) =>
    buildOverview(snapshot, NOW, null).attention.filter((item) => 'taskId' in item && item.taskId === taskId);

  it('pede revisão da correção pronta, com o link do pull request, até a tarefa subir de novo', () => {
    const fixed = withTask('t-4533', (task) => ({
      ...task,
      fix: {
        runId: 'r1',
        status: 'done',
        startedAt: '2026-11-25T08:00:00.000Z',
        finishedAt: '2026-11-25T08:30:00.000Z',
        branches: [{ repository: 'portal-api', branch: 'fix/4533-20261125', base: 'dev', changedFiles: ['a.cs'], pullRequest: { id: 1, url: 'https://dev.azure.com/pr/1' } }],
      },
    }));
    expect(kindsOf(fixed, 't-4533')).toContainEqual({ kind: 'fix-ready', severity: 'today', taskId: 't-4533', url: 'https://dev.azure.com/pr/1' });

    const climbed = withTask('t-4533', (task) => ({
      ...fixed.tasks.find((candidate) => candidate.id === 't-4533')!,
      promotions: { ...task.promotions, dev: { status: 'live', updatedAt: '2026-11-25T09:00:00.000Z' } },
    }));
    expect(kindsOf(climbed, 't-4533').map((item) => item.kind)).not.toContain('fix-ready');
  });

  it('avisa da correção que falhou e do cenário que a IA não soube dizer', () => {
    const snapshot = withTask('t-4533', (task) => ({
      ...task,
      fix: { runId: 'r1', status: 'failed', startedAt: '2026-11-25T08:00:00.000Z', branches: [] },
      reproduction: { runId: 'r2', status: 'done', startedAt: '2026-11-25T08:00:00.000Z', verdict: 'unclear' },
    }));
    expect(kindsOf(snapshot, 't-4533').map((item) => item.kind)).toEqual(expect.arrayContaining(['fix-failed', 'reproduction-unclear']));
  });

  it('a revisão da IA que segura a subida vem com o que quebrou; a que foi liberada pela pessoa some', () => {
    const review = { runId: 'r3', status: 'done' as const, startedAt: '2026-11-25T08:00:00.000Z', verdict: 'blocking' as const, findings: [] };
    const blocked = withTask('t-4533', (task) => ({ ...task, promotions: { ...task.promotions, hml: { status: 'review-blocked', aiReview: review } } }));
    expect(kindsOf(blocked, 't-4533')).toContainEqual({ kind: 'ai-review', severity: 'danger', taskId: 't-4533', environment: 'hml' });

    const overridden = withTask('t-4533', (task) => ({
      ...task,
      promotions: { ...task.promotions, hml: { status: 'pr-open', aiReview: { ...review, overriddenAt: '2026-11-25T09:00:00.000Z' } } },
    }));
    expect(kindsOf(overridden, 't-4533').map((item) => item.kind)).not.toContain('ai-review');
  });
});
