import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildOverview } from '@shared/rules/overview';
import { nextAction } from '@shared/rules/route';
import { createSampleApi } from '@shared/sample/api';
import { buildSampleSnapshot } from '@shared/sample/snapshot';

/** A fixed Wednesday morning, so "today", "yesterday" and "in 2 days" are stable. */
const NOW = new Date(2026, 10, 25, 9, 30);

describe('overview of the sample day', () => {
  const snapshot = buildSampleSnapshot(NOW);
  const overview = buildOverview(snapshot, NOW, null);

  it('counts what is in flight', () => {
    expect(overview.counts).toEqual({ doing: 4, homologation: 1, promotionsToday: 1, newRequests: 3 });
  });

  it('puts what blocks a delivery ahead of what is merely late', () => {
    const kinds = overview.attention.map((item) => item.kind);
    expect(kinds.slice(0, 2).sort()).toEqual(['mixed-changes', 'pipeline-failed']);
    expect(kinds).toContain('stalled');
    expect(kinds).toContain('client-waiting');
    expect(kinds).toContain('review-outdated');
    const dangerEnds = overview.attention.findLastIndex((item) => item.severity === 'danger');
    const warningStarts = overview.attention.findIndex((item) => item.severity === 'warning');
    expect(dangerEnds).toBeLessThan(warningStarts);
  });

  it('lists booked promotions soonest first', () => {
    expect(overview.upcoming.map((item) => [item.taskId, item.environment])).toEqual([
      ['t-4521', 'hml'],
      ['t-4467', 'prod'],
    ]);
  });

  it('offers the most recently touched tasks to resume', () => {
    expect(overview.resume[0]?.taskId).toBe('t-4521');
    expect(overview.resume).toHaveLength(3);
  });

  it('offers what is waiting to be started, most urgent first', () => {
    expect(overview.toStart).toEqual(['t-5133', 't-4533']);
    expect(buildOverview(snapshot, NOW, 'portal').toStart).toEqual(['t-4533']);
  });

  it('narrows everything to one system when asked', () => {
    const approver = buildOverview(snapshot, NOW, 'approver');
    expect(approver.counts.doing).toBe(1);
    expect(approver.upcoming).toEqual([]);
    expect(approver.recentRuns.every((run) => run.pipelineId.startsWith('approver'))).toBe(true);
    // A request not yet filed under a system shows in every view.
    expect(approver.counts.newRequests).toBe(2);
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
    expect(buildOverview(after, NOW, null).resume[0]).toMatchObject({ taskId: 't-5120', note: 'Falta só o teste do lote grande.' });
  });

  it('asks the organizer for a draft and counts the AI use', async () => {
    const sample = api();
    const usedBefore = sample.getSnapshot().aiUsage.used;
    const pending = sample.organizeInboxItem('in-2');
    await vi.advanceTimersByTimeAsync(20);
    await pending;

    const after = sample.getSnapshot();
    expect(after.inbox.find((item) => item.id === 'in-2')?.suggestion?.systemId).toBe('approver');
    expect(after.aiUsage.used).toBe(usedBefore + 1);
    expect(after.agentActivity[0]?.agentId).toBe('organizer');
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
