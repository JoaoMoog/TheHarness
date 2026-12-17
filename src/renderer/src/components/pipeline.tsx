import { ChevronRight, ExternalLink, GitBranch, KeyRound, LoaderCircle, Wrench } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Pipeline, PipelineRun, PipelineStage, RunStatus, StageRunState } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { buildFixModeOf, fixableFailure } from '@shared/domain/delivery/build-failure';
import { screenTestOfRun } from '@shared/domain/quality/screen-test';
import { taskRoute } from '@shared/contracts/routes';
import { Button, Code, Disclosure, Pill, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { Explain } from '@/components/explain';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

const RUN_TONE: Record<RunStatus, Tone> = { running: 'info', succeeded: 'ok', failed: 'danger' };

export function RunStatusPill({ status }: { status: RunStatus }): ReactNode {
  return <Pill tone={RUN_TONE[status]}>{t.pipelines.status[status]}</Pill>;
}

/** O estado de uma etapa numa execução, com "esperando aprovação" separado de "não rodou". */
export function stageStateIn(run: PipelineRun | undefined, stageId: string): StageRunState | 'approval' | undefined {
  if (!run) return undefined;
  if (run.awaitingApproval === stageId && run.status === 'running') return 'approval';
  return run.stages[stageId];
}

const FLOW_STATE: Record<StageRunState | 'approval', string> = {
  done: 'border-success/60 bg-success/10',
  running: 'border-[color:var(--kind-pipeline)] bg-[color-mix(in_oklab,var(--kind-pipeline)_12%,transparent)]',
  failed: 'border-destructive bg-destructive/10',
  approval: 'border-warning bg-warning/10',
  waiting: 'border-border bg-card',
  skipped: 'border-dashed border-border bg-transparent opacity-70',
};

/**
 * Como uma pipeline funciona: as etapas em ordem, cada uma com o seu nome
 * simples. Com `run`, cada etapa mostra como foi nessa execução.
 */
export function StageFlow({ stages, run }: { stages: readonly PipelineStage[]; run?: PipelineRun }): ReactNode {
  return (
    <ol className="flex flex-wrap items-stretch gap-y-2">
      {stages.map((stage, index) => {
        const state = stageStateIn(run, stage.id);
        return (
          <li key={stage.id} className="flex items-center" data-state={state}>
            {index > 0 ? <ChevronRight aria-hidden className="mx-1 size-4 shrink-0 text-muted-foreground" /> : null}
            <div
              className={cx(
                'flex flex-col gap-0.5 rounded-md border px-3 py-2',
                state ? FLOW_STATE[state] : stage.environment ? 'border-border-strong bg-card' : 'border-border bg-muted',
              )}
            >
              <span className="text-sm font-medium">
                {stage.label}
                {state ? <span className="sr-only">: {stateWord(state)}</span> : null}
              </span>
              <Code className="text-muted-foreground">{stage.technicalName}</Code>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function stateWord(state: StageRunState | 'approval'): string {
  return state === 'approval' ? t.pipelines.board.approvalWord : t.pipelines.stageState[state];
}

/**
 * A faixa de etapas de uma linha do quadro: um segmento por etapa, com a
 * etapa onde a execução parou marcada. O nome de cada uma aparece ao passar
 * o mouse; quem lê a tela ouve a frase da linha.
 */
export function StageTrack({ pipeline, run, stoppedAt }: { pipeline: Pipeline; run?: PipelineRun; stoppedAt?: string }): ReactNode {
  return (
    <span className="stage-track" aria-hidden>
      {pipeline.stages.map((stage) => {
        const state = run ? (stageStateIn(run, stage.id) ?? 'skipped') : 'none';
        return (
          <span
            key={stage.id}
            data-state={state}
            data-stop={stage.id === stoppedAt ? 'true' : undefined}
            title={run ? `${stage.label}: ${stateWord(state as StageRunState | 'approval')}` : stage.label}
          />
        );
      })}
    </span>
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
  card,
}: {
  run: PipelineRun;
  pipeline: Pipeline;
  now: Date;
  showName?: boolean;
  /** O card da execução (ou a pergunta "De qual card?"), à direita. */
  card?: ReactNode;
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
          {timeAgo(run.startedAt, now)}
          {run.startedBy ? ` · ${t.pipelines.by(run.startedBy)}` : ''}
        </span>
      </div>
      <span className="flex flex-wrap items-center justify-end gap-2">
        {card}
        {run.canceled ? <Pill tone="neutral">{t.pipelines.board.state.canceled}</Pill> : <RunStatusPill status={run.status} />}
        {run.url ? (
          <a href={run.url} target="_blank" rel="noreferrer" className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={t.pipelines.board.openInAzure} title={t.pipelines.board.openInAzure}>
            <ExternalLink aria-hidden className="size-3.5" />
          </a>
        ) : null}
      </span>
      {Object.keys(run.stages).length > 0 ? (
        <div className="col-span-2">
          <StageBar pipeline={pipeline} run={run} />
        </div>
      ) : null}
      <RunFailure run={run} />
    </div>
  );
}

/**
 * "Senha ou chave no log" (ideia 8, dez/2026): o que a procura de segredos
 * achou no log que o Maestro leu, com o valor escondido, o passo e a linha, e
 * o que fazer. "Já resolvi" fecha o aviso; nada muda no Azure.
 */
export function RunLogLeak({ run }: { run: PipelineRun }): ReactNode {
  const { api, notify } = useApp();
  const leak = run.logLeak;
  if (!leak || leak.resolvedAt) return null;
  const s = t.logSecrets;
  const [first, ...rest] = leak.leaks;
  if (!first) return null;
  return (
    <section aria-label={s.title} className="col-span-2 flex min-w-0 flex-col gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3.5 py-3">
      <p className="flex flex-wrap items-center gap-2 font-semibold text-destructive">
        <KeyRound aria-hidden className="size-4 shrink-0" />
        {s.title}
      </p>
      <p className="text-sm">{s.lead(s.kind[first.kind])}</p>
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-caption text-muted-foreground">{s.where(leak.step, first.line)}</span>
        <pre className="overflow-x-auto rounded-md bg-muted p-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all">{first.excerpt}</pre>
        {rest.length > 0 ? <span className="text-caption text-muted-foreground">{s.more(rest.length)}</span> : null}
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-caption font-semibold">{s.stepsTitle}</span>
        <ol className="list-decimal pl-5 text-sm">
          {s.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {run.url ? (
          <Button size="sm" variant="primary" icon={<ExternalLink aria-hidden className="size-3.5" />} onClick={() => void window.open(run.url, '_blank', 'noreferrer')}>
            {s.open}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            void api.resolveLogLeak(run.id);
            notify(s.resolvedDone);
          }}
        >
          {s.resolved}
        </Button>
        <span className="text-caption text-muted-foreground">{s.local}</span>
      </div>
    </section>
  );
}

/**
 * "Por que quebrou": o que a IA leu no fim do log de uma execução que falhou,
 * com "Corrigir com a IA" quando a falha é do código de uma tarefa. O aviso de
 * segredo no log, quando há, vem antes.
 */
export function RunFailure({ run }: { run: PipelineRun }): ReactNode {
  return (
    <>
      <RunLogLeak run={run} />
      <RunFailureBody run={run} />
    </>
  );
}

function RunFailureBody({ run }: { run: PipelineRun }): ReactNode {
  const { api, snapshot, features, notify } = useApp();
  const failure = run.failure;
  if (run.status !== 'failed') return null;
  // Sem a explicação de "Por que quebrou", ainda dá para pedir a da IA num clique.
  if (!failure || failure.status === 'failed') {
    return (
      <div className="col-span-2 flex flex-wrap items-center gap-2">
        <Explain target={{ kind: 'failure', runId: run.id }} />
      </div>
    );
  }
  const task = run.taskId ? snapshot.tasks.find((candidate) => candidate.id === run.taskId) : undefined;
  const f = t.pipelines.failure;
  const fixing = task?.fix?.status === 'running';
  // O agente pegou esta falha sozinho (BUILD_CORRECAO_IA=fazer): diz em que pé está no lugar do botão.
  const autoFix = task?.fix?.auto && task.fix.fromRunId === run.id ? task.fix : undefined;
  const offerFix = buildFixModeOf(snapshot) !== 'desligada';

  // Um teste de tela do Playwright: o conserto próprio, que roda o teste aqui até passar (ideia 10, dez/2026).
  const screen = screenTestOfRun(run);

  async function fix(): Promise<void> {
    if (!task) return;
    await api.startFix(task.id, screen ? { why: 'screen-test' } : undefined);
    notify(t.agentWork.started);
    navigate(taskRoute(task));
  }

  return (
    <section aria-label={f.title} className="col-span-2 flex flex-col gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3.5 py-3">
      {failure.status === 'running' ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
          <LoaderCircle aria-hidden className="size-4 animate-spin text-primary" />
          {f.reading}
        </p>
      ) : (
        <>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
            <span className="font-semibold text-foreground">{f.title}</span>
            {failure.cause ? <span>· {f.cause[failure.cause]}</span> : null}
            {failure.step ? <span>· {f.step(failure.step)}</span> : null}
          </p>
          <p className="font-medium">{failure.summary}</p>
          {failure.suggestion ? <p className="text-sm text-muted-foreground">{failure.suggestion}</p> : null}
          {screen ? <p className="text-caption text-muted-foreground">{t.screenTest.detected(screen.file)}</p> : null}
          <div className="flex flex-wrap items-center gap-3">
            {autoFix && autoFix.status === 'running' ? (
              <p className="inline-flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
                <LoaderCircle aria-hidden className="size-4 animate-spin text-primary" />
                {f.autoFixing}
              </p>
            ) : autoFix && autoFix.status === 'done' ? (
              <p className="text-sm font-medium">{f.autoFixed}</p>
            ) : task && offerFix && features.fix && screen ? (
              <Button size="sm" variant="primary" busy={fixing} icon={<Wrench aria-hidden className="size-4" />} aria-label={t.screenTest.healNamed(task.title)} title={t.screenTest.healHint} onClick={() => void fix()}>
                {t.screenTest.heal}
              </Button>
            ) : task && offerFix && features.fix && fixableFailure(run) ? (
              <Button size="sm" variant="primary" busy={fixing} icon={<Wrench aria-hidden className="size-4" />} aria-label={f.fixNamed(task.title)} title={f.fixHint} onClick={() => void fix()}>
                {f.fix}
              </Button>
            ) : null}
            <Explain target={{ kind: 'failure', runId: run.id }} />
            {failure.log && failure.log.length > 0 ? (
              <Disclosure summary={f.log}>
                <pre className="max-h-64 overflow-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">{failure.log.join('\n')}</pre>
              </Disclosure>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
