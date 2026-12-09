import { ExternalLink, FlaskConical, RefreshCw, Wrench } from 'lucide-react';
import type { ReactNode } from 'react';
import type { FixWork, Reproduction, Task } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { fixBranchName } from '@shared/domain/ai/agents';
import { Button, Panel, PanelHeader, Pill } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { readableCode } from '@/components/prevalidation';
import { VERDICT_TONE as REVIEW_TONE } from '@/components/pr-review';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * Os dois agentes da tarefa, depois da pré-validação: "Validar com IA" (segue
 * o cenário pelo código) e "Pode iniciar" (corrige numa branch própria e abre
 * o pull request). Cada um mostra em que pé está, pode ser parado, e deixa o
 * resultado na tarefa.
 */

const VERDICT_TONE: Record<NonNullable<Reproduction['verdict']>, Tone> = {
  reproduced: 'warn',
  'not-reproduced': 'ok',
  unclear: 'info',
};

function Running({ progress, onStop }: { progress?: string; onStop: () => void }): ReactNode {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground" aria-live="polite">
      <span className="inline-flex items-center gap-2">
        <RefreshCw aria-hidden className="size-4 shrink-0 animate-spin" />
        {progress ?? t.agentWork.starting}
      </span>
      <Button size="sm" variant="ghost" onClick={onStop}>
        {t.agentWork.stop}
      </Button>
    </p>
  );
}

function Ended({ status, problem }: { status: string; problem?: string }): ReactNode {
  const said = status === 'cancelled' ? t.agentWork.cancelled : status === 'interrupted' ? t.agentWork.interrupted : problem;
  return said ? <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm">{said}</p> : null;
}

function ReproductionResult({ run }: { run: Reproduction }): ReactNode {
  const { now } = useApp();
  if (!run.verdict) return null;
  return (
    <div className="flex flex-col gap-3">
      <p className="flex flex-wrap items-center gap-2">
        <Pill tone={VERDICT_TONE[run.verdict]}>{t.agentWork.verdict[run.verdict]}</Pill>
        {run.finishedAt ? <span className="text-caption text-muted-foreground">{timeAgo(run.finishedAt, now)}</span> : null}
      </p>
      {run.explanation ? <p>{run.explanation}</p> : null}
      {run.steps && run.steps.length > 0 ? (
        <div className="flex flex-col gap-1">
          <h4 className="text-sm font-semibold">{t.agentWork.steps}</h4>
          <ol className="list-decimal pl-5 text-sm">
            {run.steps.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
        </div>
      ) : null}
      {run.where && run.where.length > 0 ? (
        <div className="flex flex-col gap-1">
          <h4 className="text-sm font-semibold">{t.agentWork.where}</h4>
          <ul className="flex flex-col gap-1 text-sm">
            {run.where.map((point, index) => (
              <li key={index}>
                {point.repository || point.path ? (
                  <code className="mr-1.5 rounded bg-muted px-1 py-0.5 text-caption [overflow-wrap:anywhere]">
                    {[point.repository, point.path].filter(Boolean).join('/')}
                    {point.line ? `:${point.line}` : ''}
                  </code>
                ) : null}
                {point.text}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/** A revisão da IA do pull request que o agente abriu: o mesmo texto está comentado nele. */
function FixReviewResult({ review }: { review: NonNullable<FixWork['review']> }): ReactNode {
  const r = t.prReview;
  return (
    <div className="flex flex-col gap-1.5">
      <h4 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
        {t.agentWork.review.title}
        {review.status === 'done' && review.verdict ? <Pill tone={REVIEW_TONE[review.verdict]}>{r.verdict[review.verdict]}</Pill> : null}
      </h4>
      {review.status === 'running' ? (
        <p className="inline-flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
          <RefreshCw aria-hidden className="size-4 shrink-0 animate-spin" />
          {t.agentWork.review.running}
        </p>
      ) : review.status === 'failed' ? (
        <p className="text-sm text-muted-foreground">{t.agentWork.review.failed}</p>
      ) : (
        <>
          {review.summary ? <p className="text-sm">{review.summary}</p> : null}
          {review.findings.length > 0 ? (
            <ul className="list-disc pl-5 text-sm" aria-label={r.findingsTitle}>
              {review.findings.map((finding, index) => (
                <li key={index}>
                  <span className="font-medium">{r.severity[finding.severity]}:</span> {finding.text}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{r.noFindings}</p>
          )}
        </>
      )}
    </div>
  );
}

function FixResult({ run }: { run: FixWork }): ReactNode {
  return (
    <div className="flex flex-col gap-3">
      {run.auto ? (
        <p>
          <Pill tone="info">{t.agentWork.auto}</Pill>
        </p>
      ) : null}
      {run.summary ? <p>{run.summary}</p> : null}
      {run.branches.length > 0 ? (
        <ul className="flex flex-col gap-1.5 text-sm">
          {run.branches.map((branch) => (
            <li key={branch.repository} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>{t.agentWork.branchOnly(branch.repository, branch.branch)}</span>
              {branch.changedFiles.length > 0 ? <span className="text-muted-foreground">{t.agentWork.changed(branch.changedFiles.length)}</span> : null}
              {branch.pullRequest ? (
                <a
                  href={branch.pullRequest.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                >
                  {t.agentWork.openPr(branch.repository)}
                  <ExternalLink aria-hidden className="size-3.5" />
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {run.check && run.check.length > 0 ? (
        <div className="flex flex-col gap-1">
          <h4 className="text-sm font-semibold">{t.agentWork.checkFirst}</h4>
          <ul className="list-disc pl-5 text-sm">
            {run.check.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {run.review ? <FixReviewResult review={run.review} /> : null}
    </div>
  );
}

export function TaskAgentsPanel({ task }: { task: Task }): ReactNode {
  const { api, snapshot, notify, now, features } = useApp();
  const { why } = readableCode(task.systemId, snapshot);
  const seen = task.reproduction;
  const fix = task.fix;
  const branch = fixBranchName(task, now);

  async function validate(): Promise<void> {
    await api.validateWithAi(task.id);
    notify(t.agentWork.validating);
  }
  async function start(): Promise<void> {
    await api.startFix(task.id);
    notify(t.agentWork.started);
  }

  return (
    <Panel aria-labelledby="task-agents-title">
      <PanelHeader title={t.agentWork.title} id="task-agents-title" />
      <div className="grid gap-6 px-5 pb-5 lg:grid-cols-2">
        <section aria-labelledby="task-validate-title" className="flex min-w-0 flex-col gap-3">
          <h3 id="task-validate-title" className="flex items-center gap-2 font-semibold">
            <FlaskConical aria-hidden className="size-4 text-primary" />
            {t.agentWork.validate}
          </h3>
          {seen?.status === 'running' ? (
            <Running progress={seen.progress} onStop={() => void api.stopAgentWork(task.id, 'reproduction')} />
          ) : (
            <>
              {seen?.status === 'done' ? <ReproductionResult run={seen} /> : <p className="text-sm text-muted-foreground">{t.agentWork.validateIntro}</p>}
              {seen && seen.status !== 'done' ? <Ended status={seen.status} problem={seen.problem ? t.agentWork.problem[seen.problem] : undefined} /> : null}
              {why ? <p className="text-sm text-muted-foreground">{why}</p> : null}
              <p>
                <Button size="sm" disabled={Boolean(why)} icon={<FlaskConical aria-hidden className="size-4" />} onClick={() => void validate()}>
                  {seen ? t.agentWork.validateAgain : t.agentWork.validate}
                </Button>
              </p>
            </>
          )}
        </section>

        {features.fix ? (
          <section aria-labelledby="task-fix-title" className="flex min-w-0 flex-col gap-3">
            <h3 id="task-fix-title" className="flex items-center gap-2 font-semibold">
              <Wrench aria-hidden className="size-4 text-primary" />
              {t.agentWork.start}
            </h3>
            {fix?.status === 'running' ? (
              <Running progress={fix.progress} onStop={() => void api.stopAgentWork(task.id, 'fix')} />
            ) : (
              <>
                {fix && (fix.status === 'done' || fix.summary) ? <FixResult run={fix} /> : <p className="text-sm text-muted-foreground">{t.agentWork.startIntro(branch)}</p>}
                {fix && fix.status !== 'done' ? <Ended status={fix.status} problem={fix.problem ? t.agentWork.problem[fix.problem] : undefined} /> : null}
                <p>
                  <Button size="sm" variant={fix ? 'secondary' : 'primary'} disabled={Boolean(why)} icon={<Wrench aria-hidden className="size-4" />} onClick={() => void start()}>
                    {fix ? t.agentWork.startAgain : t.agentWork.start}
                  </Button>
                </p>
              </>
            )}
          </section>
        ) : null}
      </div>
    </Panel>
  );
}
