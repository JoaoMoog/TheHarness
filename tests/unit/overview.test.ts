import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildOverview, upcomingPromotions } from '@shared/rules/overview';
import { openPending, openPendingCount, pendingOf, tasksToOffer } from '@shared/rules/pending';
import { nextAction } from '@shared/rules/route';
import { createSampleApi } from '@shared/sample/api';
import { buildSampleSnapshot } from '@shared/sample/snapshot';

/** A fixed Wednesday morning, so "today", "yesterday" and "in 2 days" are stable. */
const NOW = new Date(2026, 10, 25, 9, 30);

describe('overview of the sample day', () => {
  const snapshot = buildSampleSnapshot(NOW);
  const overview = buildOverview(snapshot, NOW, null);

  it('puts what blocks a delivery first, then what is booked for today, then what is merely late', () => {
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

  it('brings a promotion booked for today to the top of the day', () => {
    expect(overview.attention.find((item) => item.kind === 'promotion-today')).toMatchObject({
      taskId: 't-4521',
      environment: 'hml',
    });
    // One booked for another day waits its turn on the promotions screen.
    expect(overview.attention.filter((item) => item.kind === 'promotion-today')).toHaveLength(1);
  });

  it('lists booked promotions soonest first', () => {
    expect(upcomingPromotions(snapshot, null).map((item) => [item.taskId, item.environment])).toEqual([
      ['t-4521', 'hml'],
      ['t-4467', 'prod'],
    ]);
    expect(upcomingPromotions(snapshot, 'approver')).toEqual([]);
  });

  it('shows the follow-ups still open, newest first', () => {
    expect(overview.pending.map((item) => item.id)).toEqual(['pe-1', 'pe-3', 'pe-2', 'pe-4']);
  });

  it('shows the tasks in hand, most recently touched first, with where each one stopped', () => {
    expect(overview.doing.map((item) => item.taskId)).toEqual(['t-4521', 't-4540', 't-5120', 't-4498']);
    expect(overview.doing[0]?.note).toContain('Falta subir para homologação');
    expect(overview.overLimit).toBe(true);
  });

  it('counts what is waiting to become a task and to be started', () => {
    expect(overview).toMatchObject({ newRequests: 3, toStart: 2 });
  });

  it('narrows everything to one system when asked', () => {
    const approver = buildOverview(snapshot, NOW, 'approver');
    expect(approver.doing.map((item) => item.taskId)).toEqual(['t-5120']);
    expect(approver.overLimit).toBe(false);
    expect(approver.pending.map((item) => item.id)).toEqual(['pe-2']);
    expect(approver.attention.every((item) => item.kind !== 'promotion-today')).toBe(true);
    // A request not yet filed under a system shows in every view.
    expect(approver.newRequests).toBe(2);
    expect(approver.toStart).toBe(1);
  });

  it('ignores a failure that a newer run already fixed', () => {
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

describe('follow-ups', () => {
  const snapshot = buildSampleSnapshot(NOW);

  it('lists a task\'s own follow-ups, open before done', () => {
    expect(pendingOf(snapshot, 't-4467').map((item) => item.id)).toEqual(['pe-4', 'pe-5']);
    expect(openPendingCount(snapshot, 't-4467')).toBe(1);
    expect(openPendingCount(snapshot, 't-4521')).toBe(2);
    expect(openPendingCount(snapshot, 't-5133')).toBe(0);
  });

  it('stops asking for the follow-ups of a finished task', () => {
    const finished = { ...snapshot, tasks: snapshot.tasks.map((task) => (task.id === 't-4521' ? { ...task, stage: 'done' as const } : task)) };
    expect(openPending(finished, null).map((item) => item.id)).toEqual(['pe-2', 'pe-4']);
  });

  it('offers the tasks in hand, the requester\'s own first, then the most recently touched', () => {
    expect(tasksToOffer(snapshot, 'Carlos Lima').map((task) => task.id)).toEqual(['t-5120', 't-4498', 't-4521', 't-4540']);
    expect(tasksToOffer(snapshot, 'carlos lima ', 2).map((task) => task.id)).toEqual(['t-5120', 't-4498']);
    // Nobody named: just the most recently touched. Tasks not started are not offered.
    const offered = tasksToOffer(snapshot, undefined, 10).map((task) => task.id);
    expect(offered).toEqual(['t-4521', 't-4540', 't-5120', 't-5098', 't-4467', 't-4498']);
    expect(offered).not.toContain('t-5133');
  });
});

describe('sample app behaviour', () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW }));
  afterEach(() => vi.useRealTimers());

  const api = () => createSampleApi({ now: () => new Date(), agentDelayMs: 10, stageDelayMs: 10 });

  it('keeps the same snapshot until something changes, then tells listeners', async () => {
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

  it('turns a request into a card and removes it from the inbox', async () => {
    const sample = api();
    const item = sample.getSnapshot().inbox.find((candidate) => candidate.suggestion)!;
    const created = await sample.convertInboxItem(item.id, item.suggestion!);

    const after = sample.getSnapshot();
    expect(after.inbox.some((candidate) => candidate.id === item.id)).toBe(false);
    expect(after.tasks[0]).toMatchObject({ id: created.id, stage: 'todo', title: item.suggestion!.title });
    expect(created.cardId).toBeGreaterThan(5133);
  });

  it('takes a request with only its text, and a card with its priority', async () => {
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

  it('starts a task: the chosen repositories get the branch and the task moves to "doing"', async () => {
    const sample = api();
    await sample.startTask({
      taskId: 't-5133',
      repositoryIds: ['approver-api', 'approver-web'],
      branch: 'feature/5133-filtro-centro-custo',
    });

    const task = sample.getSnapshot().tasks.find((candidate) => candidate.id === 't-5133')!;
    expect(task.stage).toBe('doing');
    expect(task.repositories).toEqual([
      { repositoryId: 'approver-api', branch: 'feature/5133-filtro-centro-custo', unsentChanges: 0, changedFiles: 0 },
      { repositoryId: 'approver-web', branch: 'feature/5133-filtro-centro-custo', unsentChanges: 0, changedFiles: 0 },
    ]);
    expect(task.history[0]?.text).toBe('Tarefa iniciada. Pasta criada com approver-api e approver-web.');
    expect(nextAction(task)).toEqual({ kind: 'code' });
    await expect(sample.startTask({ taskId: 'nope', repositoryIds: [], branch: 'x' })).rejects.toThrow(/Unknown task/);
  });

  it('keeps the note of where the person stopped, and offers the task to resume', async () => {
    const sample = api();
    await sample.saveStoppedNote('t-5120', 'Falta só o teste do lote grande.');

    const after = sample.getSnapshot();
    const task = after.tasks.find((candidate) => candidate.id === 't-5120')!;
    expect(task.stoppedAt).toEqual({ note: 'Falta só o teste do lote grande.', at: NOW.toISOString() });
    expect(task.history[0]?.text).toBe('Você anotou onde parou.');
    expect(buildOverview(after, NOW, null).doing[0]).toMatchObject({ taskId: 't-5120', note: 'Falta só o teste do lote grande.' });
  });

  it('"Virar tarefa": the organizer writes the task, the AI use counts, and it shows on the Agentes screen', async () => {
    const sample = api();
    const usedBefore = sample.getSnapshot().aiUsage.used;
    const making = sample.makeTask('in-2');
    await vi.advanceTimersByTimeAsync(12);
    const task = await making;

    const after = sample.getSnapshot();
    expect(task).toMatchObject({ systemId: 'approver', requestedBy: 'Carlos Lima', origin: { draftBy: 'ai' } });
    expect(after.inbox.some((item) => item.id === 'in-2')).toBe(false);
    // Reading the request cost under a credit; reading the code comes later.
    expect(after.aiUsage.used).toBe(usedBefore + 1);
    expect(after.agentActivity[0]).toMatchObject({ agentId: 'organizer', summary: expect.stringContaining('Carlos Lima') });
  });

  it('"Criar card" makes the card the task shows, with one click', async () => {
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
    // The next number after the cards the sample already has.
    expect(after.cardId).toBe(Math.max(...sample.getSnapshot().tasks.map((candidate) => candidate.cardId ?? 0)));
    expect(after.card).toBeDefined();
    expect(after.history[0]?.text).toBe(`Card ${after.cardId} criado no Azure.`);
    // A second click creates nothing more.
    const again = sample.createCard(task.id);
    await vi.advanceTimersByTimeAsync(10);
    await again;
    expect(sample.getSnapshot().tasks.find((candidate) => candidate.id === task.id)!.cardId).toBe(after.cardId);
  });

  it('publishes the task when the pipeline it was waiting for finishes', async () => {
    const sample = api();
    const run = await sample.runPipeline({ pipelineId: 'portal-conciliacao', branch: 'develop', upToStageId: 'dev', taskId: 't-4540' });
    const task = () => sample.getSnapshot().tasks.find((candidate) => candidate.id === 't-4540')!;
    expect(task().promotions.dev.status).toBe('pipeline-running');

    await vi.advanceTimersByTimeAsync(200);
    expect(sample.getSnapshot().runs.find((candidate) => candidate.id === run.id)?.status).toBe('succeeded');
    expect(task().promotions.dev.status).toBe('live');
    expect(task().history[0]?.text).toBe('Publicado em Desenvolvimento.');
  });

  it('books a promotion without opening a pull request', async () => {
    const sample = api();
    const at = new Date(2026, 10, 26, 10, 0).toISOString();
    await sample.promote({ taskId: 't-4540', environment: 'hml', scheduledFor: at });
    const promotion = sample.getSnapshot().tasks.find((candidate) => candidate.id === 't-4540')!.promotions.hml;
    expect(promotion).toEqual({ status: 'scheduled', scheduledFor: at });
  });

  it('moves the task along when the client answers', async () => {
    const sample = api();
    await sample.recordClientValidation('t-4467', 'approved');
    expect(sample.getSnapshot().tasks.find((candidate) => candidate.id === 't-4467')).toMatchObject({
      stage: 'ready',
      clientValidation: 'approved',
    });
  });
});
