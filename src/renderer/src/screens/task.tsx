import { Check, Database, FileText, FolderOpen, GitBranch, MessageSquareText, Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { DocumentKind, Task } from '@shared/domain';
import { dayAndTime, timeAgo } from '@shared/format/dates';
import { stageForEnvironment } from '@shared/rules/pipeline';
import { nextAction } from '@shared/rules/route';
import type { NextAction } from '@shared/rules/route';
import { RouteLine } from '@/components/journey';
import { Button, Code, EmptyNote, Panel, PanelHeader, Pill, ScreenHeader, Tag, ToneIcon } from '@/components/ui';
import type { Tone } from '@/components/ui';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { DuePill } from '@/screens/tasks';
import { t } from '@/textos';

const REVIEW_TONE: Record<Task['review']['status'], Tone> = {
  none: 'neutral',
  approved: 'ok',
  outdated: 'warn',
  'changes-requested': 'danger',
};

const DOCUMENT_ICON: Record<DocumentKind, typeof FileText> = {
  'test-script': FileText,
  'client-message': MessageSquareText,
  'database-package': Database,
};

function AiNote(): ReactNode {
  return (
    <span className="inline-flex items-center gap-1 text-[0.8125rem] text-muted">
      <Sparkles aria-hidden className="size-3.5" />
      {t.common.aiCost}
    </span>
  );
}

/** The single next move on the task, with the button that does it. */
function NextStep({ task, action }: { task: Task; action: NextAction }): ReactNode {
  const { api, snapshot, now, open, notify } = useApp();
  const [busy, setBusy] = useState(false);

  async function work(job: () => Promise<void>, done: string): Promise<void> {
    setBusy(true);
    try {
      await job();
      notify(done);
    } finally {
      setBusy(false);
    }
  }

  const a = t.tasks.action;
  switch (action.kind) {
    case 'start':
      return (
        <>
          <p className="text-muted">{a.startHint}</p>
          <Button variant="primary" onClick={() => notify(t.tasks.toast.started)}>
            {a.start}
          </Button>
        </>
      );
    case 'send-changes':
      return (
        <>
          <p className="text-muted">{t.route.unsentChanges(action.count)}.</p>
          <Button variant="primary" onClick={() => notify(t.tasks.toast.sent)}>
            {a.sendChanges}
          </Button>
        </>
      );
    case 'request-review':
      return (
        <>
          <p className="text-muted">{t.review[task.review.status]}.</p>
          <span className="flex flex-wrap items-center gap-3">
            <AiNote />
            <Button variant="primary" busy={busy} onClick={() => work(() => api.requestReview(task.id), t.tasks.toast.reviewed)}>
              {busy ? a.reviewing : a.requestReview}
            </Button>
          </span>
        </>
      );
    case 'promote': {
      const booked = task.promotions[action.environment].scheduledFor;
      return (
        <>
          <p className="text-muted">
            {booked ? `${t.route.scheduled(dayAndTime(booked, now).toLowerCase())}.` : a.readyFor(t.environment[action.environment])}
          </p>
          <Button variant="primary" onClick={() => open({ kind: 'promote', taskId: task.id, environment: action.environment })}>
            {a.promote(t.environment[action.environment])}
          </Button>
        </>
      );
    }
    case 'run-pipeline': {
      const repositoryIds = new Set(task.repositories.map((repository) => repository.repositoryId));
      const pipeline = snapshot.pipelines.find(
        (candidate) => repositoryIds.has(candidate.repositoryId) && stageForEnvironment(candidate, action.environment),
      );
      return (
        <>
          <p className="text-muted">{t.route.waitingPipeline}.</p>
          <Button
            variant="primary"
            disabled={!pipeline}
            onClick={() =>
              pipeline && open({ kind: 'run', pipelineId: pipeline.id, taskId: task.id, environment: action.environment })
            }
          >
            {a.runPipeline(t.environment[action.environment])}
          </Button>
        </>
      );
    }
    case 'write-test-script':
      return (
        <>
          <p className="text-muted">{t.route.testScriptNotSent}.</p>
          <span className="flex flex-wrap items-center gap-3">
            <AiNote />
            <Button variant="primary" busy={busy} onClick={() => work(() => api.sendTestScript(task.id), t.tasks.toast.testScript)}>
              {a.writeTestScript}
            </Button>
          </span>
        </>
      );
    case 'wait-client':
      return (
        <>
          <p className="text-muted">{a.waitClient}</p>
          <span className="flex flex-wrap gap-2">
            <Button onClick={() => work(() => api.recordClientValidation(task.id, 'rejected'), t.tasks.toast.clientRejected)}>
              {a.clientRejected}
            </Button>
            <Button
              variant="primary"
              onClick={() => work(() => api.recordClientValidation(task.id, 'approved'), t.tasks.toast.clientApproved)}
            >
              {a.clientApproved}
            </Button>
          </span>
        </>
      );
    case 'wait': {
      const running = task.promotions[action.environment].status === 'pipeline-running';
      const environment = t.environment[action.environment];
      return <p className="text-muted">{running ? a.waitPipeline(environment) : a.waitPullRequest(environment)}</p>;
    }
    case 'none':
      return <p className="text-muted">{a.done}</p>;
  }
}

function Journey({ task }: { task: Task }): ReactNode {
  const { now } = useApp();
  return (
    <Panel>
      <PanelHeader title={t.route.title} />
      <div className="px-5 pt-2 pb-6">
        <RouteLine task={task} now={now} />
      </div>
      {task.mixedChanges ? (
        <p className="mx-5 mb-4 flex items-start gap-2.5 rounded-xl bg-danger-soft px-4 py-3">
          <ToneIcon tone="danger" className="mt-0.5" />
          <span>{t.tasks.detail.mixedChanges(task.mixedChanges.count, task.mixedChanges.author)}</span>
        </p>
      ) : null}
      <div className="flex flex-col gap-1.5 border-t border-line px-5 py-4">
        <h3 className="text-sm font-semibold">{t.tasks.detail.nextStep}</h3>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <NextStep task={task} action={nextAction(task)} />
        </div>
      </div>
    </Panel>
  );
}

function WhereIStopped({ task }: { task: Task }): ReactNode {
  const { now, notify } = useApp();
  if (!task.stoppedAt) return null;
  return (
    <section className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl bg-accent-soft px-5 py-4">
      <div className="min-w-0 flex-1 basis-72">
        <h2 className="text-sm font-semibold text-accent-ink">{t.tasks.detail.whereIStopped}</h2>
        <p className="mt-1 text-[1.0625rem] leading-snug">“{task.stoppedAt.note}”</p>
        <p className="mt-1 text-[0.8125rem] text-muted">{timeAgo(task.stoppedAt.at, now)}</p>
      </div>
      <Button icon={<FolderOpen aria-hidden className="size-4" />} onClick={() => notify(t.common.openInEditorHint)}>
        {t.common.openInEditor}
      </Button>
    </section>
  );
}

function Request({ task }: { task: Task }): ReactNode {
  return (
    <Panel>
      <PanelHeader title={t.tasks.detail.whatWasAsked} />
      <div className="flex flex-col gap-4 px-5 pb-5">
        <p>{task.summary}</p>
        {task.acceptance.length > 0 ? (
          <div>
            <h3 className="text-sm font-semibold">{t.tasks.detail.acceptance}</h3>
            <ul className="mt-2 flex flex-col gap-1.5">
              {task.acceptance.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <Check aria-hidden className="mt-1 size-4 shrink-0 text-subtle" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

function Repositories({ task }: { task: Task }): ReactNode {
  return (
    <Panel>
      <PanelHeader title={t.tasks.detail.repositories} />
      {task.repositories.length === 0 ? (
        <EmptyNote>{t.tasks.detail.noRepositories}</EmptyNote>
      ) : (
        <ul className="divide-y divide-line pb-2">
          {task.repositories.map((repository) => (
            <li key={repository.repositoryId} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-3">
              <span className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
                <span className="font-medium">{repository.repositoryId}</span>
                <span className="inline-flex min-w-0 items-center gap-1.5 text-muted">
                  <GitBranch aria-hidden className="size-3.5 shrink-0" />
                  <Code>{repository.branch}</Code>
                </span>
              </span>
              <span className="text-sm text-muted">{t.tasks.detail.changedFiles(repository.changedFiles)}</span>
              {repository.unsentChanges > 0 ? (
                <Pill tone="warn">{t.route.unsentChanges(repository.unsentChanges)}</Pill>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Documents({ task }: { task: Task }): ReactNode {
  const { now } = useApp();
  return (
    <Panel>
      <PanelHeader title={t.tasks.detail.documents} />
      {task.documents.length === 0 ? (
        <EmptyNote>{t.tasks.detail.noDocuments}</EmptyNote>
      ) : (
        <ul className="divide-y divide-line pb-2">
          {task.documents.map((document) => {
            const Icon = DOCUMENT_ICON[document.kind];
            return (
              <li key={document.id} className="flex items-center gap-3 px-5 py-3">
                <Icon aria-hidden className="size-4 shrink-0 text-subtle" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{document.title}</span>
                  <span className="text-[0.8125rem] text-muted">
                    {t.documentKind[document.kind]} · {timeAgo(document.updatedAt, now)}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function History({ task }: { task: Task }): ReactNode {
  const { now } = useApp();
  return (
    <Panel>
      <PanelHeader title={t.tasks.detail.history} />
      <ol className="flex flex-col gap-4 px-5 pb-5">
        {task.history.map((entry) => (
          <li key={`${entry.at}-${entry.text}`} className="relative flex flex-col gap-0.5 pl-5">
            <span aria-hidden className="absolute top-2 left-0 size-2 rounded-full bg-line-strong" />
            <span>{entry.text}</span>
            <span className="text-[0.8125rem] text-muted">{timeAgo(entry.at, now)}</span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function Review({ task }: { task: Task }): ReactNode {
  const { now } = useApp();
  return (
    <Panel>
      <PanelHeader title={t.route.step.review} action={<Pill tone={REVIEW_TONE[task.review.status]}>{t.review[task.review.status]}</Pill>} />
      {task.review.summary ? (
        <div className="flex flex-col gap-1 px-5 pb-5">
          <p>{task.review.summary}</p>
          {task.review.at ? <p className="text-[0.8125rem] text-muted">{timeAgo(task.review.at, now)}</p> : null}
        </div>
      ) : (
        <div className="pb-2" />
      )}
    </Panel>
  );
}

export function TaskScreen({ cardId }: { cardId: number }): ReactNode {
  const { snapshot, now } = useApp();
  const task = snapshot.tasks.find((candidate) => candidate.cardId === cardId);

  const back = (
    <a href={hrefFor({ screen: 'tasks' })} className="text-sm font-medium text-accent hover:underline">
      ← {t.tasks.detail.back}
    </a>
  );

  if (!task) {
    return <ScreenHeader title={t.tasks.detail.notFound} eyebrow={back} />;
  }

  const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);

  return (
    <>
      <ScreenHeader
        eyebrow={
          <p className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            {back}
            <span className="text-sm text-muted">{t.common.card(task.cardId)}</span>
          </p>
        }
        title={task.title}
        intro={
          <span className="flex flex-wrap items-center gap-2">
            <Pill tone="neutral">{t.stage[task.stage]}</Pill>
            {system ? <Tag>{system.name}</Tag> : null}
            {task.dueOn && task.stage !== 'done' ? <DuePill dueOn={task.dueOn} now={now} /> : null}
            <span className="text-sm">{t.common.requestedBy(task.requestedBy)}</span>
          </span>
        }
      />
      <WhereIStopped task={task} />
      <Journey task={task} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Request task={task} />
          <Repositories task={task} />
          <Documents task={task} />
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <Review task={task} />
          <History task={task} />
        </div>
      </div>
    </>
  );
}
