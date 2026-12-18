import { CircleCheck, CircleDashed, ClipboardCopy, FilePlus2, FlaskConical, GitCompareArrows, ListChecks, MinusCircle, RefreshCw, Scale, Scissors, TriangleAlert, Users } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { AcceptanceTests, ImpactItem, Task } from '@shared/domain/model';
import { doneListsOf, doneReport } from '@shared/domain/quality/done';
import type { DoneRow } from '@shared/domain/quality/done';
import { gherkin } from '@shared/domain/quality/acceptance';
import { acceptanceModeOf } from '@shared/domain/quality/acceptance';
import { isBig, reviewPlan } from '@shared/domain/quality/size';
import { doneGateOf, prLimitOf, reviewRulesOf } from '@shared/domain/quality/rules';
import { variableValue } from '@shared/domain/connections/variables';
import { pageOf } from '@shared/kernel/page';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Code, Panel, PanelHeader, Pill, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { Pager } from '@/components/pager';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';
import { SecurityAlertsPanel } from '@/components/security-alerts';

/**
 * A aba Qualidade da tarefa: o que garante que a homologação recebe trabalho
 * completo. Em cima, a lista de pronto do tipo do card (o portão); embaixo, o
 * que alimenta a lista: os critérios em testes, o tamanho da mudança com a
 * revisão que o risco pede, e quem pode ser afetado.
 */

const q = t.quality;
const IMPACT_PAGE = 6;

/** Quantos itens faltam na lista de pronto: o número na aba. */
export function useDoneMissing(task: Task): number {
  const { snapshot } = useApp();
  const gate = doneGateOf(snapshot, task);
  return gate && task.stage !== 'done' ? gate.report.missing.length : 0;
}

export function TaskQualityPanels({ task, stacked = false }: { task: Task; stacked?: boolean }): ReactNode {
  // Na aba "Agentes e qualidade" (18/12) a qualidade fica numa coluna só, ao lado dos agentes.
  if (stacked) {
    return (
      <>
        <p className="text-sm text-muted-foreground">{q.intro}</p>
        <DonePanel task={task} />
        <SizePanel task={task} />
        <AcceptancePanel task={task} />
        <ImpactPanel task={task} />
        <SecurityAlertsPanel task={task} />
      </>
    );
  }
  return (
    <>
      <p className="text-sm text-muted-foreground">{q.intro}</p>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <DonePanel task={task} />
          <AcceptancePanel task={task} />
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <SizePanel task={task} />
          <ImpactPanel task={task} />
          <SecurityAlertsPanel task={task} />
        </div>
      </div>
    </>
  );
}

/* --------------------------------------------------- pronto para homologação */

const ROW_ICON: Record<DoneRow['state'], ReactNode> = {
  ok: <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />,
  missing: <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />,
  todo: <CircleDashed aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />,
  na: <MinusCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />,
};

function DonePanel({ task }: { task: Task }): ReactNode {
  const { api, snapshot } = useApp();
  const gate = doneGateOf(snapshot, task);
  const d = q.done;
  // Desligada, a lista ainda é mostrada (para a pessoa ver o que seria conferido), com o aviso.
  const report = gate?.report ?? doneReport(task, doneListsOf(snapshot.settings), prLimitOf(snapshot.variables));
  const ticks = new Set(task.quality?.doneTicks ?? []);
  const missing = report.missing.length;
  return (
    <Panel aria-labelledby="quality-done-title">
      <PanelHeader
        id="quality-done-title"
        title={d.title}
        action={<Pill tone={!gate ? 'neutral' : missing === 0 ? 'ok' : gate.mode === 'bloquear' ? 'warn' : 'info'}>{missing === 0 ? d.state.ok : d.missing(missing)}</Pill>}
      />
      <div className="flex flex-col gap-3 px-5 pb-5">
        <p className="text-sm text-muted-foreground">
          {d.listFor(d.kind[report.kind])} · {!gate ? d.off : missing === 0 ? d.ready : gate.mode === 'bloquear' ? d.blocks : d.warns}
        </p>
        <ul className="flex flex-col gap-1.5" aria-label={d.listFor(d.kind[report.kind])}>
          {report.rows.map((row) => {
            const manual = row.item.check === 'manual';
            const rollback = row.item.check === 'rollback-script' && row.why === 'no-rollback';
            const ticked = ticks.has(row.item.id);
            return (
              <li key={row.item.id} className={cx('flex flex-wrap items-start gap-x-2.5 gap-y-2 rounded-md px-3 py-2', row.state === 'ok' || row.state === 'na' ? 'bg-muted/60' : 'bg-warning-soft/60')}>
                {ROW_ICON[row.state]}
                <span className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
                  <span className={cx(row.state === 'na' && 'text-muted-foreground')}>{row.item.label}</span>
                  <span className="text-caption text-muted-foreground">
                    {row.state === 'na' ? d.na : row.why && row.state !== 'ok' ? d.why[row.why] : manual ? d.manual : d.auto}
                  </span>
                </span>
                {manual || rollback || (row.item.check === 'rollback-script' && ticked) ? (
                  <Button
                    size="sm"
                    className="ml-auto"
                    variant={ticked ? 'ghost' : 'secondary'}
                    aria-label={ticked ? d.untick(row.item.label) : d.tick(row.item.label)}
                    onClick={() => void api.tickDoneItem(task.id, row.item.id, !ticked)}
                  >
                    {ticked ? d.untick('').replace(/:\s*$/, '') : rollback ? d.rollbackTick : d.state.ok}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
        <div>
          <Button size="sm" variant="ghost" icon={<ListChecks aria-hidden className="size-4" />} onClick={() => navigate({ screen: 'settings' })}>
            {d.edit}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

/* --------------------------------------------------- critérios viram testes */

function AcceptancePanel({ task }: { task: Task }): ReactNode {
  const { api, snapshot, now, notify, features } = useApp();
  const a = q.acceptance;
  const run = task.quality?.acceptance;
  const [busy, setBusy] = useState(false);
  const mode = acceptanceModeOf(variableValue(snapshot.variables, 'CRITERIOS_VIRAM_TESTES'));
  if (mode === 'desligado' && !run) return null;
  const running = run?.status === 'running';
  const canPlace = run?.status === 'done' && run.files.length > 0 && features.branches;

  async function place(): Promise<void> {
    setBusy(true);
    try {
      await api.placeAcceptanceTests(task.id);
      notify(a.toast.placed);
    } catch {
      notify(a.failed);
    } finally {
      setBusy(false);
    }
  }

  async function copy(acceptance: AcceptanceTests): Promise<void> {
    await navigator.clipboard?.writeText(gherkin(acceptance.scenarios, { feature: `${a.feature} ${task.title}`, scenario: a.scenario, given: a.given, when: a.when, then: a.then })).catch(() => undefined);
    notify(a.copied);
  }

  return (
    <Panel aria-labelledby="quality-acceptance-title">
      <PanelHeader
        id="quality-acceptance-title"
        title={a.title}
        action={
          task.acceptance.length === 0 ? null : running ? (
            <Button size="sm" variant="ghost" onClick={() => void api.stopAcceptanceTests(task.id)}>
              {a.stop}
            </Button>
          ) : (
            <Button
              size="sm"
              variant={run?.status === 'done' ? 'ghost' : 'secondary'}
              icon={<FlaskConical aria-hidden className="size-4" />}
              onClick={() => {
                void api.writeAcceptanceTests(task.id);
                notify(a.toast.started);
              }}
            >
              {run?.status === 'done' ? a.again : a.write}
            </Button>
          )
        }
      />
      <div className="flex flex-col gap-3 px-5 pb-5">
        <p className="text-sm text-muted-foreground">{task.acceptance.length === 0 ? a.noCriteria : a.hint}</p>
        {running ? (
          <p className="inline-flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
            <RefreshCw aria-hidden className="size-4 shrink-0 animate-spin" />
            {run.progress ?? a.reading}
          </p>
        ) : null}
        {run && (run.status === 'failed' || run.status === 'cancelled' || run.status === 'interrupted') ? (
          <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm">
            {run.status === 'failed' ? (run.problem ? t.agentWork.problem[run.problem] : a.failed) : run.status === 'cancelled' ? t.agentWork.cancelled : t.agentWork.interrupted}
          </p>
        ) : null}
        {run?.status === 'done' ? (
          <>
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <Pill tone="info">{a.scenarios(run.scenarios.length)}</Pill>
              {run.files.length > 0 ? <Pill tone="neutral">{a.files(run.files.length)}</Pill> : null}
              {run.framework ? <span className="text-caption text-muted-foreground">{a.framework(run.framework)}</span> : null}
              {run.finishedAt ? <span className="text-caption text-muted-foreground">{timeAgo(run.finishedAt, now)}</span> : null}
            </p>
            {run.by === 'rules' ? <p className="rounded-md bg-muted px-3.5 py-2.5 text-sm">{a.byRules}</p> : null}
            <ol className="flex flex-col gap-2" aria-label={a.scenarios(run.scenarios.length)}>
              {run.scenarios.map((scenario, index) => (
                <li key={index} className="rounded-md border border-border px-3.5 py-2.5 text-sm">
                  <p className="font-medium">{scenario.criterion}</p>
                  <p className="mt-1 text-muted-foreground">
                    <span className="font-semibold text-foreground">{a.given}</span> {scenario.given}
                    <br />
                    <span className="font-semibold text-foreground">{a.when}</span> {scenario.when}
                    <br />
                    <span className="font-semibold text-foreground">{a.then}</span> {scenario.then}
                  </p>
                </li>
              ))}
            </ol>
            {run.files.length > 0 ? (
              <ul className="flex flex-col gap-1.5">
                {run.files.map((file) => (
                  <li key={`${file.repository}:${file.path}`}>
                    <details>
                      <summary className="cursor-pointer text-sm text-primary">
                        {a.showFile(`${file.repository}/${file.path}`)}
                      </summary>
                      <pre className="mt-1 max-h-72 overflow-auto rounded-md bg-muted p-2 font-mono text-caption whitespace-pre">{file.content}</pre>
                    </details>
                  </li>
                ))}
              </ul>
            ) : null}
            {run.placed ? (
              <p className="flex flex-col gap-0.5 rounded-md bg-muted px-3.5 py-2.5 text-sm">
                {run.placed.written.length + run.placed.kept.length > 0 ? <span>{a.placed(run.placed.written.length, run.placed.kept.length)}</span> : null}
                {run.placed.notOpen.length > 0 ? <span className="text-warning">{a.notOpen(run.placed.notOpen)}</span> : null}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              {canPlace ? (
                <Button size="sm" variant={run.placed?.written.length ? 'ghost' : 'primary'} busy={busy} icon={<FilePlus2 aria-hidden className="size-4" />} onClick={() => void place()}>
                  {a.place}
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" icon={<ClipboardCopy aria-hidden className="size-4" />} onClick={() => void copy(run)}>
                {a.copy}
              </Button>
            </div>
            {canPlace ? <p className="text-caption text-muted-foreground">{a.placeHint}</p> : null}
          </>
        ) : null}
      </div>
    </Panel>
  );
}

/* ------------------------------------------------ tamanho e revisão pelo risco */

const TIER_TONE: Record<'light' | 'normal' | 'double', Tone> = { light: 'ok', normal: 'neutral', double: 'warn' };

function SizePanel({ task }: { task: Task }): ReactNode {
  const { api, snapshot, now } = useApp();
  const s = q.size;
  const size = task.quality?.size;
  const limit = prLimitOf(snapshot.variables);
  const rules = reviewRulesOf(snapshot.variables);
  const plan = size ? reviewPlan(size, task, rules) : null;
  const split = task.quality?.split;
  const [checking, setChecking] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const big = size ? isBig(size, limit) : false;

  async function check(): Promise<void> {
    setChecking(true);
    try {
      await api.checkChange(task.id);
    } finally {
      setChecking(false);
    }
  }

  async function suggest(): Promise<void> {
    setSplitting(true);
    try {
      await api.suggestSplit(task.id);
    } finally {
      setSplitting(false);
    }
  }

  return (
    <Panel aria-labelledby="quality-size-title">
      <PanelHeader
        id="quality-size-title"
        title={s.title}
        action={
          <Button size="sm" variant="ghost" busy={checking} icon={<GitCompareArrows aria-hidden className="size-4" />} onClick={() => void check()}>
            {size ? q.impact.again : q.impact.check}
          </Button>
        }
      />
      <div className="flex flex-col gap-3 px-5 pb-5">
        {!size ? (
          <p className="text-sm text-muted-foreground">{task.repositories.some((entry) => entry.branch) ? `${s.notMeasured} ${q.impact.notYet}` : q.impact.noBranch}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <Pill tone={big ? 'warn' : 'ok'}>{s.lines(size.lines, size.files)}</Pill>
              <span className="text-caption text-muted-foreground">{s.limit(limit)}</span>
              <span className="text-caption text-muted-foreground">· {s.score(size.score)}</span>
              <span className="text-caption text-muted-foreground">
                · {s.measuredAt} {timeAgo(size.at, now).toLowerCase()}
              </span>
            </div>
            <p className={cx('rounded-md px-3.5 py-2.5 text-sm', big ? 'bg-warning-soft' : 'bg-muted')}>{big ? s.big(size.lines, limit) : s.ok}</p>
            {size.biggest.length > 0 ? (
              <details>
                <summary className="cursor-pointer text-sm text-primary">{s.biggest}</summary>
                <ul className="mt-1.5 flex flex-col gap-1 text-sm">
                  {size.biggest.slice(0, 8).map((file) => (
                    <li key={`${file.repository}:${file.path}`} className="flex items-baseline justify-between gap-3">
                      <Code>{file.path}</Code>
                      <span className="shrink-0 text-caption text-muted-foreground tabular-nums">{s.splitWhy(file.lines)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            {big || split ? (
              <div className="flex flex-col gap-2">
                <div>
                  <Button size="sm" variant={split ? 'ghost' : 'secondary'} busy={splitting} icon={<Scissors aria-hidden className="size-4" />} onClick={() => void suggest()}>
                    {splitting ? s.splitting : split ? s.splitAgain : s.split}
                  </Button>
                </div>
                {split ? (
                  <section aria-label={s.splitTitle} className="flex flex-col gap-2">
                    <h3 className="text-sm font-semibold">{s.splitTitle}</h3>
                    {split.by === 'rules' ? <p className="text-caption text-muted-foreground">{s.splitByRules}</p> : null}
                    <ol className="flex flex-col gap-2">
                      {split.parts.map((part, index) => (
                        <li key={index} className="rounded-md border border-border px-3.5 py-2.5 text-sm">
                          <p className="font-medium">
                            {index + 1}. {part.title}
                          </p>
                          {part.why ? <p className="text-muted-foreground">{part.why}</p> : null}
                          {part.files.length > 0 ? (
                            <details className="mt-1">
                              <summary className="cursor-pointer text-caption text-primary">{s.files(part.files.length)}</summary>
                              <ul className="mt-1 flex flex-col gap-0.5">
                                {part.files.map((file) => (
                                  <li key={file}>
                                    <Code>{file}</Code>
                                  </li>
                                ))}
                              </ul>
                            </details>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  </section>
                ) : null}
              </div>
            ) : null}
          </>
        )}
        <section aria-labelledby="quality-tier-title" className="flex flex-col gap-1.5 border-t border-border pt-3">
          <h3 id="quality-tier-title" className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            <Scale aria-hidden className="size-4 text-muted-foreground" />
            {q.tier.title}
            {plan && rules.on ? <Pill tone={TIER_TONE[plan.tier]}>{q.tier.name[plan.tier]}</Pill> : null}
          </h3>
          {!rules.on ? (
            <p className="text-sm text-muted-foreground">{q.tier.off}</p>
          ) : plan ? (
            <p className="text-sm">
              {q.tier.what[plan.tier]} <span className="text-muted-foreground">{q.tier.because(plan.reasons.map((reason) => q.tier.reason[reason]))}</span>
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">{s.notMeasured}</p>
          )}
          {rules.on ? <p className="text-caption text-muted-foreground">{q.tier.rules(rules.lowUntil, rules.highFrom)}</p> : null}
        </section>
      </div>
    </Panel>
  );
}

/* -------------------------------------------------------- quem é afetado */

function ImpactRow({ item }: { item: ImpactItem }): ReactNode {
  const { snapshot } = useApp();
  const system = snapshot.systems.find((each) => each.id === item.systemId)?.name;
  const where = [system, item.repository].filter((value, index, all) => value && all.indexOf(value) === index).join(' / ');
  return (
    <li className="flex flex-col gap-0.5 rounded-md border border-border px-3.5 py-2.5 text-sm">
      <span className="flex flex-wrap items-center gap-2">
        {item.outside ? <Pill tone="warn">{q.impact.outside}</Pill> : <Pill tone="neutral">{item.kind === 'note' ? q.impact.fromBrain : q.impact.inside}</Pill>}
        {where ? <span className="font-medium">{where}</span> : null}
        {item.kind === 'note' && item.outside ? <span className="text-caption text-muted-foreground">{q.impact.fromBrain}</span> : null}
      </span>
      <span className="[overflow-wrap:anywhere]">{item.kind === 'code' ? item.text : `“${item.text}”`}</span>
    </li>
  );
}

function ImpactPanel({ task }: { task: Task }): ReactNode {
  const { api, now } = useApp();
  const i = q.impact;
  const impact = task.quality?.impact;
  const [page, setPage] = useState(0);
  const shown = pageOf(impact?.items ?? [], page, IMPACT_PAGE);
  return (
    <Panel aria-labelledby="quality-impact-title">
      <PanelHeader
        id="quality-impact-title"
        title={i.title}
        action={impact && impact.items.length > 0 ? <Pill tone={impact.items.some((item) => item.outside) ? 'warn' : 'neutral'}>{i.count(impact.items.length)}</Pill> : null}
      />
      <div className="flex flex-col gap-3 px-5 pb-5">
        <p className="text-sm text-muted-foreground">{i.hint}</p>
        {!impact ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Users aria-hidden className="size-4 shrink-0" />
            {task.repositories.some((entry) => entry.branch) ? i.notYet : i.noBranch}
          </p>
        ) : impact.items.length === 0 ? (
          <p className="rounded-md bg-muted px-3.5 py-2.5 text-sm">{i.none}</p>
        ) : (
          <>
            <ul className="flex flex-col gap-2" aria-label={i.title}>
              {shown.items.map((item, index) => (
                <ImpactRow key={`${item.kind}:${item.repository ?? ''}:${item.path ?? ''}:${item.noteId ?? index}`} item={item} />
              ))}
            </ul>
            <Pager label={i.title} page={shown} onPage={setPage} />
            <div className="flex flex-wrap items-center gap-2">
              {impact.checkedAt ? (
                <>
                  <Pill tone="ok">
                    {i.seenAt} {timeAgo(impact.checkedAt, now).toLowerCase()}
                  </Pill>
                  <Button size="sm" variant="ghost" onClick={() => void api.markImpactChecked(task.id, false)}>
                    {i.undoSeen}
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="secondary" icon={<CircleCheck aria-hidden className="size-4" />} onClick={() => void api.markImpactChecked(task.id, true)}>
                  {i.seen}
                </Button>
              )}
            </div>
            <p className="text-caption text-muted-foreground">{i.toPlan}</p>
          </>
        )}
        {impact && impact.terms.length > 0 ? <p className="text-caption text-muted-foreground [overflow-wrap:anywhere]">{i.searched(impact.terms)}</p> : null}
        {impact && impact.unmeasured.length > 0 ? <p className="text-caption text-muted-foreground">{i.unmeasured(impact.unmeasured)}</p> : null}
      </div>
    </Panel>
  );
}
