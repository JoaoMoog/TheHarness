import { describe, expect, it } from 'vitest';
import type { Pipeline, PipelineRun, Task } from '@shared/domain';
import { allChecksPassed, promotionChecks } from '@shared/rules/checks';
import {
  advanceRun,
  environmentReached,
  initialStageStates,
  runProgress,
  stageForEnvironment,
  stagesSkipped,
  stagesUpTo,
} from '@shared/rules/pipeline';
import { buildRoute, currentStop, furthestLiveEnvironment, nextAction } from '@shared/rules/route';
import { calendarDaysBetween, parseLocalDate, toLocalDateString } from '@shared/rules/time';

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 't-1',
    cardId: 1,
    title: 'Example',
    systemId: 'portal',
    requestedBy: 'Someone',
    summary: '',
    acceptance: [],
    priority: 2,
    stage: 'doing',
    lastActivityAt: '2026-11-20T12:00:00.000Z',
    repositories: [{ repositoryId: 'api', branch: 'feature/1', unsentChanges: 0, changedFiles: 2 }],
    review: { status: 'approved' },
    promotions: { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } },
    clientValidation: 'not-sent',
    documents: [],
    history: [],
    ...overrides,
  };
}

const pipeline: Pipeline = {
  id: 'api',
  name: 'api',
  systemId: 'portal',
  repositoryId: 'api',
  azureProject: 'Code',
  explanation: '',
  stages: [
    { id: 'build', technicalName: 'Build', label: 'Compilar', kind: 'build' },
    { id: 'test', technicalName: 'Tests', label: 'Testar', kind: 'test' },
    { id: 'dev', technicalName: 'Deploy_DEV', label: 'DEV', kind: 'deploy', environment: 'dev' },
    { id: 'hml', technicalName: 'Deploy_UAT', label: 'HML', kind: 'deploy', environment: 'hml' },
    { id: 'prod', technicalName: 'Deploy_PRD', label: 'PROD', kind: 'deploy', environment: 'prod' },
  ],
};

describe('time', () => {
  it('counts calendar days, not 24-hour blocks', () => {
    const lateEvening = new Date(2026, 10, 20, 23, 50);
    const earlyMorning = new Date(2026, 10, 21, 0, 10);
    expect(calendarDaysBetween(lateEvening, earlyMorning)).toBe(1);
    expect(calendarDaysBetween(earlyMorning, lateEvening)).toBe(-1);
  });

  it('reads a date-only value as a local day', () => {
    const parsed = parseLocalDate('2026-11-27');
    expect([parsed.getFullYear(), parsed.getMonth(), parsed.getDate()]).toEqual([2026, 10, 27]);
    expect(toLocalDateString(parsed)).toBe('2026-11-27');
  });
});

describe('route to production', () => {
  it('always has the same five stops, in order', () => {
    expect(buildRoute(task()).map((step) => step.id)).toEqual(['code', 'review', 'dev', 'hml', 'prod']);
  });

  it('keeps the code stop open while changes are not sent', () => {
    const route = buildRoute(task({ repositories: [{ repositoryId: 'api', branch: 'f', unsentChanges: 3, changedFiles: 4 }] }));
    expect(route[0]).toEqual({ id: 'code', state: 'current', detail: { kind: 'unsent-changes', count: 3 } });
  });

  it('keeps the code stop open while a started task has nothing written yet', () => {
    const justStarted = task({
      review: { status: 'none' },
      repositories: [{ repositoryId: 'api', branch: 'f', unsentChanges: 0, changedFiles: 0 }],
    });
    const route = buildRoute(justStarted);
    expect(route[0]).toEqual({ id: 'code', state: 'current', detail: { kind: 'nothing-yet' } });
    expect(currentStop(route)?.id).toBe('code');
    // A task not started at all has not reached the first stop.
    expect(buildRoute(task({ stage: 'todo', repositories: [] }))[0]).toEqual({ id: 'code', state: 'pending' });
  });

  it('flags a review made before the latest changes as a problem', () => {
    const route = buildRoute(task({ review: { status: 'outdated' } }));
    expect(route[1]).toEqual({ id: 'review', state: 'problem', detail: { kind: 'review-outdated' } });
  });

  it('treats homologation as finished only after the client approves', () => {
    const live = { dev: { status: 'live' as const }, hml: { status: 'live' as const }, prod: { status: 'not-started' as const } };
    const waiting = buildRoute(task({ promotions: live, clientValidation: 'waiting' }));
    const approved = buildRoute(task({ promotions: live, clientValidation: 'approved' }));
    const rejected = buildRoute(task({ promotions: live, clientValidation: 'rejected' }));
    expect(waiting[3]?.state).toBe('current');
    expect(approved[3]?.state).toBe('done');
    expect(rejected[3]?.state).toBe('problem');
    expect(currentStop(waiting)?.id).toBe('hml');
    expect(currentStop(approved)?.id).toBe('prod');
  });

  it('reports the furthest environment already live', () => {
    expect(furthestLiveEnvironment(task())).toBeUndefined();
    const promotions = { dev: { status: 'live' as const }, hml: { status: 'live' as const }, prod: { status: 'pr-open' as const } };
    expect(furthestLiveEnvironment(task({ promotions }))).toBe('hml');
  });
});

describe('next action', () => {
  it('walks a task from start to production one move at a time', () => {
    expect(nextAction(task({ stage: 'todo' }))).toEqual({ kind: 'start' });
    // Just started: there is nothing to review yet, so the move is to write the code.
    expect(
      nextAction(
        task({
          review: { status: 'none' },
          repositories: [{ repositoryId: 'api', branch: 'f', unsentChanges: 0, changedFiles: 0 }],
        }),
      ),
    ).toEqual({ kind: 'code' });
    expect(
      nextAction(task({ repositories: [{ repositoryId: 'api', branch: 'f', unsentChanges: 2, changedFiles: 2 }] })),
    ).toEqual({ kind: 'send-changes', count: 2 });
    expect(nextAction(task({ review: { status: 'none' } }))).toEqual({ kind: 'request-review' });
    expect(nextAction(task())).toEqual({ kind: 'promote', environment: 'dev' });

    const waitingPipeline = { dev: { status: 'waiting-pipeline' as const }, hml: { status: 'not-started' as const }, prod: { status: 'not-started' as const } };
    expect(nextAction(task({ promotions: waitingPipeline }))).toEqual({ kind: 'run-pipeline', environment: 'dev' });

    const prOpen = { dev: { status: 'pr-open' as const }, hml: { status: 'not-started' as const }, prod: { status: 'not-started' as const } };
    expect(nextAction(task({ promotions: prOpen }))).toEqual({ kind: 'wait', environment: 'dev' });
  });

  it('does not offer production before the client approves homologation', () => {
    const promotions = { dev: { status: 'live' as const }, hml: { status: 'live' as const }, prod: { status: 'not-started' as const } };
    expect(nextAction(task({ promotions, clientValidation: 'not-sent' }))).toEqual({ kind: 'write-test-script' });
    expect(nextAction(task({ promotions, clientValidation: 'waiting' }))).toEqual({ kind: 'wait-client' });
    expect(nextAction(task({ promotions, clientValidation: 'approved' }))).toEqual({ kind: 'promote', environment: 'prod' });
  });
});

describe('checks before going up', () => {
  it('passes a clean task going to homologation', () => {
    const checks = promotionChecks(task(), 'hml');
    expect(checks.map((check) => check.id)).toEqual(['all-sent', 'review-current', 'no-mixed-changes']);
    expect(allChecksPassed(checks)).toBe(true);
  });

  it('stops a branch that carries someone else’s changes', () => {
    const checks = promotionChecks(task({ mixedChanges: { count: 3, author: 'Rafael' } }), 'dev');
    expect(checks.find((check) => check.id === 'no-mixed-changes')).toMatchObject({ passed: false, count: 3, author: 'Rafael' });
    expect(allChecksPassed(checks)).toBe(false);
  });

  it('only lets production through after homologation is live and approved', () => {
    const live = { dev: { status: 'live' as const }, hml: { status: 'live' as const }, prod: { status: 'not-started' as const } };
    const clientCheck = (candidate: Task): boolean | undefined =>
      promotionChecks(candidate, 'prod').find((check) => check.id === 'client-approved')?.passed;

    expect(clientCheck(task({ promotions: live, clientValidation: 'approved' }))).toBe(true);
    expect(clientCheck(task({ promotions: live, clientValidation: 'waiting' }))).toBe(false);
    // Approval recorded but homologation not live: still not allowed.
    expect(clientCheck(task({ clientValidation: 'approved' }))).toBe(false);
  });
});

describe('pipeline runs', () => {
  it('splits the stages at the one the person picked', () => {
    expect(stagesUpTo(pipeline, 'dev').map((stage) => stage.id)).toEqual(['build', 'test', 'dev']);
    expect(stagesSkipped(pipeline, 'dev').map((stage) => stage.id)).toEqual(['hml', 'prod']);
    expect(stagesSkipped(pipeline, 'prod')).toEqual([]);
  });

  it('knows which environment a run reaches', () => {
    expect(environmentReached(pipeline, 'test')).toBeUndefined();
    expect(environmentReached(pipeline, 'hml')).toBe('hml');
    expect(stageForEnvironment(pipeline, 'prod')?.id).toBe('prod');
  });

  it('refuses a stage that is not in the pipeline', () => {
    expect(() => stagesUpTo(pipeline, 'missing')).toThrow(/not part of pipeline/);
  });

  it('runs stage by stage and finishes at the chosen one', () => {
    let run: PipelineRun = {
      id: 'run',
      pipelineId: 'api',
      branch: 'develop',
      upToStageId: 'dev',
      startedAt: '2026-11-20T12:00:00.000Z',
      startedBy: 'Me',
      status: 'running',
      stages: initialStageStates(pipeline, 'dev'),
    };
    expect(run.stages).toEqual({ build: 'running', test: 'waiting', dev: 'waiting', hml: 'skipped', prod: 'skipped' });

    run = advanceRun(run, pipeline);
    expect(run.stages).toMatchObject({ build: 'done', test: 'running' });
    expect(runProgress(run, pipeline)).toEqual({ done: 1, total: 3 });

    run = advanceRun(advanceRun(run, pipeline), pipeline);
    expect(run.status).toBe('succeeded');
    expect(run.stages).toEqual({ build: 'done', test: 'done', dev: 'done', hml: 'skipped', prod: 'skipped' });
    // A finished run does not change again.
    expect(advanceRun(run, pipeline)).toBe(run);
  });
});
