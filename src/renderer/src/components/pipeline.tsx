import { ChevronRight, GitBranch } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Pipeline, PipelineRun, PipelineStage, RunStatus } from '@shared/domain';
import { timeAgo } from '@shared/format/dates';
import { Code, Pill, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { t } from '@/textos';

const RUN_TONE: Record<RunStatus, Tone> = { running: 'info', succeeded: 'ok', failed: 'danger' };

export function RunStatusPill({ status }: { status: RunStatus }): ReactNode {
  return <Pill tone={RUN_TONE[status]}>{t.pipelines.status[status]}</Pill>;
}

/** Como uma pipeline funciona: as etapas em ordem, cada uma com o seu nome simples. */
export function StageFlow({ stages }: { stages: readonly PipelineStage[] }): ReactNode {
  return (
    <ol className="flex flex-wrap items-stretch gap-y-2">
      {stages.map((stage, index) => (
        <li key={stage.id} className="flex items-center">
          {index > 0 ? <ChevronRight aria-hidden className="mx-1 size-4 shrink-0 text-muted-foreground" /> : null}
          <div
            className={cx(
              'flex flex-col gap-0.5 rounded-md border px-3 py-2',
              stage.environment ? 'border-border-strong bg-card' : 'border-border bg-muted',
            )}
          >
            <span className="text-sm font-medium">{stage.label}</span>
            <Code className="text-muted-foreground">{stage.technicalName}</Code>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Uma execução como uma faixa de segmentos, um por etapa. */
export function StageBar({ pipeline, run }: { pipeline: Pipeline; run: PipelineRun }): ReactNode {
  const summary = pipeline.stages
    .map((stage) => `${stage.label}: ${t.pipelines.stageState[run.stages[stage.id] ?? 'skipped']}`)
    .join(', ');
  return (
    <span className="stage-bar" role="img" aria-label={summary}>
      {pipeline.stages.map((stage) => {
        const state = run.stages[stage.id] ?? 'skipped';
        return <span key={stage.id} data-state={state} title={`${stage.label}: ${t.pipelines.stageState[state]}`} />;
      })}
    </span>
  );
}

export function RunRow({
  run,
  pipeline,
  now,
  showName = false,
}: {
  run: PipelineRun;
  pipeline: Pipeline;
  now: Date;
  showName?: boolean;
}): ReactNode {
  const upTo = pipeline.stages.find((stage) => stage.id === run.upToStageId);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-5 py-3.5">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {showName ? <span className="font-medium">{pipeline.name}</span> : null}
          <span className="inline-flex min-w-0 items-center gap-1 text-muted-foreground">
            <GitBranch aria-hidden className="size-3.5 shrink-0" />
            <Code>{run.branch}</Code>
          </span>
          {upTo ? <span className="text-sm text-muted-foreground">{t.pipelines.upTo(upTo.label)}</span> : null}
        </div>
        <span className="text-caption text-muted-foreground">
          {timeAgo(run.startedAt, now)} · {t.pipelines.by(run.startedBy)}
        </span>
      </div>
      <RunStatusPill status={run.status} />
      <div className="col-span-2">
        <StageBar pipeline={pipeline} run={run} />
      </div>
    </div>
  );
}
