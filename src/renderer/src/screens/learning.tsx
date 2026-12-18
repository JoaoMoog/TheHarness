import { BookCheck, Bug, Lightbulb, RotateCcw, ShieldCheck, Timer, Undo2 } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { flowReport } from '@shared/domain/tasks/flow-time';
import type { FlowReport } from '@shared/domain/tasks/flow-time';
import { reworkReport } from '@shared/domain/tasks/bug-origin';
import { lessonCandidates, reviewRemarks } from '@shared/domain/review/lessons';
import type { LessonCandidate } from '@shared/domain/review/lessons';
import { pageOf } from '@shared/kernel/page';
import { readyBoard } from '@shared/domain/quality/rules';
import { taskRoute } from '@shared/contracts/routes';
import { workTime } from '@shared/presentation/textos-learning';
import { dayAndTime, shortDate } from '@shared/presentation/format/dates';
import { Button, Disclosure, Panel, PanelHeader, Pill, ScreenHeader, Segmented, TextArea, cx } from '@/components/kit';
import { Pager } from '@/components/pager';
import { StatTile } from '@/components/stat-tile';
import { DeliveryNumbersPanel } from '@/components/delivery-numbers';
import { HelpTip } from '@/components/help';
import { KIND_BAR, KindLegend, OriginGuessRow, TaskLink, kindOf, useHoursPerDay } from '@/components/learning';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { useFold, writeRemembered } from '@/lib/remembered';
import { t } from '@/textos';

/**
 * Aprender: onde o trabalho fica esperando (ideia 15), os bugs que voltaram
 * (ideia 14) e as regras que a revisão aprendeu (ideia 13). Fica em
 * Inteligência, ao lado de Custos: os mesmos números grandes no topo de cada
 * bloco e o detalhe embaixo.
 */

const WAITING_PAGE = 6;
const CASES_PAGE = 6;

type Period = '7' | '30';

export function LearningScreen(): ReactNode {
  const l = t.learning;
  return (
    <div className="flex flex-col gap-6">
      <ScreenHeader title={l.title} intro={l.intro} help={<HelpTip topic="learning" />} />
      <DeliveryNumbersPanel />
      <ReadyPanel />
      <FlowPanel />
      <div className="grid min-w-0 items-start gap-6 xl:grid-cols-2">
        <ReworkPanel />
        <LessonsPanel />
      </div>
    </div>
  );
}

/* ----------------------------------------------- antes da homologação */

/** Quantos itens que faltam aparecem por tarefa; o resto fica na aba Agentes e qualidade dela. */
const READY_SHOWN = 3;
const READY_PAGE = 6;

/** Abre a tarefa já na aba Agentes e qualidade, onde a qualidade mora desde 18/12 (a aba aberta de cada tarefa fica lembrada). */
function openQuality(taskId: string): void {
  writeRemembered(`tarefa-aba:${taskId}`, 'agents');
}

/**
 * A aba Qualidade de cada tarefa, vista de cima: as tarefas abertas com o que
 * falta na lista de pronto, as que mais faltam primeiro. Juntou o antigo
 * Aprender com a Qualidade da tarefa num lugar só (0.29.0).
 */
function ReadyPanel(): ReactNode {
  const { snapshot, systemId } = useApp();
  const r = t.learning.ready;
  const headingId = useId();
  const [page, setPage] = useState(0);
  const rows = useMemo(() => readyBoard(snapshot, systemId), [snapshot, systemId]);
  const missingRows = rows?.filter((row) => !row.gate.report.ready) ?? [];
  const shown = pageOf(missingRows, page, READY_PAGE);
  const missingItems = missingRows.reduce((sum, row) => sum + row.gate.report.missing.length, 0);
  const [open, setOpen] = useFold('qualidade:pronto', true);
  return (
    <Panel aria-labelledby={headingId} data-tour="ready" className={open ? undefined : 'gap-0 pb-1'}>
      <PanelHeader
        id={headingId}
        title={r.title}
        fold={{ open, onToggle: setOpen }}
        summary={rows && missingItems > 0 ? <Pill tone="warn">{t.learning.folds.missing(missingItems)}</Pill> : rows && rows.length > 0 ? <Pill tone="ok">{t.learning.folds.allReady}</Pill> : null}
        action={open && missingRows.length > READY_PAGE ? <Pager label={r.title} page={shown} onPage={setPage} /> : undefined}
      />
      {open ? (
      <div className="flex flex-col gap-4 px-5 pb-5">
        <p className="max-w-[70ch] text-sm text-muted-foreground">{r.intro}</p>
        {rows === undefined ? (
          <p className="rounded-md border border-dashed border-border-strong px-4 py-3 text-sm text-muted-foreground">{r.off}</p>
        ) : rows.length === 0 ? (
          <p className="rounded-md border border-dashed border-border-strong px-4 py-3 text-sm text-muted-foreground">{r.empty}</p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <StatTile label={r.stats.open} value={String(rows.length)} />
              <StatTile label={r.stats.ready} value={String(rows.length - missingRows.length)} />
              <StatTile label={r.stats.missing} value={String(missingItems)} tone={missingItems > 0 ? 'warn' : undefined} />
            </div>
            {missingRows.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <ShieldCheck aria-hidden className="size-4 text-success" />
                {r.allReady(rows.length)}
              </p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {shown.items.map(({ task, gate }) => (
                  <li key={task.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-3 py-2.5">
                    <span className="flex min-w-0 flex-1 basis-64 flex-col gap-0.5">
                      <a
                        href={hrefFor(taskRoute(task))}
                        onClick={() => openQuality(task.id)}
                        title={r.open(task.title)}
                        className="min-w-0 truncate font-medium hover:underline"
                      >
                        {task.cardId !== undefined ? <span className="text-muted-foreground tabular-nums">#{task.cardId} </span> : null}
                        {task.title}
                      </a>
                      <span className="text-caption text-muted-foreground">{gate.report.missing
                          .slice(0, READY_SHOWN)
                          .map((item) => item.label)
                          .join(' · ')}
                        {gate.report.missing.length > READY_SHOWN ? ` · ${r.andMore(gate.report.missing.length - READY_SHOWN)}` : null}</span>
                    </span>
                    <span className="flex shrink-0 flex-wrap items-center gap-2">
                      <Pill tone={gate.mode === 'bloquear' ? 'warn' : 'neutral'}>{r.missing(gate.report.missing.length, gate.report.rows.length)}</Pill>
                      <span className="text-caption text-muted-foreground">{gate.mode === 'bloquear' ? r.modeBlock : r.modeWarn}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
      ) : null}
    </Panel>
  );
}

/* ----------------------------------------------- onde o trabalho espera */

function FlowPanel(): ReactNode {
  const { snapshot, now } = useApp();
  const f = t.learning.flow;
  const perDay = useHoursPerDay();
  const headingId = useId();
  const [period, setPeriod] = useState<Period>('7');
  const report = useMemo(() => flowReport(snapshot, now, Number(period)), [snapshot, now, period]);
  const [open, setOpen] = useFold('qualidade:espera', false);
  return (
    <Panel aria-labelledby={headingId} className={open ? undefined : 'gap-0 pb-1'}>
      <PanelHeader
        id={headingId}
        title={f.title}
        fold={{ open, onToggle: setOpen }}
        summary={report.hasData ? <Pill tone={report.waitShare >= 0.5 ? 'warn' : 'neutral'}>{t.learning.folds.waiting(Math.round(report.waitShare * 100))}</Pill> : null}
        action={
          !open ? undefined : <Segmented
            size="sm"
            label={t.learning.period.label}
            value={period}
            onChange={setPeriod}
            options={[
              { value: '7', label: t.learning.period.week },
              { value: '30', label: t.learning.period.month },
            ]}
          />
        }
      />
      {open ? (
      <div className="flex flex-col gap-5 px-5 pb-5">
        <p className="max-w-[70ch] text-sm text-muted-foreground">{f.intro}</p>
        {report.hasData ? (
          <FlowBody report={report} perDay={perDay} />
        ) : (
          <p className="rounded-md border border-dashed border-border-strong px-4 py-3 text-sm text-muted-foreground">{f.empty}</p>
        )}
        {report.since ? <p className="text-caption text-muted-foreground">{f.since(shortDate(new Date(report.since)))}</p> : null}
      </div>
      ) : null}
    </Panel>
  );
}

function FlowBody({ report, perDay }: { report: FlowReport; perDay: number }): ReactNode {
  const { snapshot, now } = useApp();
  const f = t.learning.flow;
  const [page, setPage] = useState(0);
  const points = report.waitShareBefore === undefined ? undefined : Math.round(report.waitShare * 100) - Math.round(report.waitShareBefore * 100);
  const biggest = Math.max(...report.steps.map((step) => step.hours), 0.01);
  const waiting = pageOf(report.waitingNow, page, WAITING_PAGE);
  const systemName = (id?: string) => snapshot.systems.find((system) => system.id === id)?.name ?? f.noSystem;
  const bottleneck = report.bottleneck;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label={f.waitShare}
          value={`${Math.round(report.waitShare * 100)}%`}
          hint={f.waitShareHint(workTime(report.work, perDay), workTime(report.wait, perDay))}
          {...(points !== undefined
            ? {
                delta: {
                  change: points,
                  text: f.changeVsBefore(points),
                  upIsGood: false,
                },
              }
            : {})}
          {...(report.waitShare >= 0.5 ? { tone: 'warn' as const } : {})}
        />
        <StatTile
          label={f.bottleneck}
          value={bottleneck ? f.step[bottleneck.step] : f.bottleneckNone}
          hint={bottleneck ? f.bottleneckHint(workTime(bottleneck.hours, perDay), bottleneck.share) : undefined}
        />
        <StatTile
          label={f.lead}
          value={report.leadHours !== undefined ? workTime(report.leadHours, perDay) : '—'}
          hint={report.leadWaitShare !== undefined ? f.leadHint(report.leadWaitShare) : f.leadNone}
        />
        <StatTile label={f.delivered} value={report.delivered} hint={f.deliveredHint} />
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <section aria-label={f.stepsAria} className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-heading text-sm font-semibold">{f.stepsTitle}</h3>
            <KindLegend />
          </div>
          <ul className="flex flex-col gap-2.5">
            {report.steps.map((step) => (
              <li
                key={step.step}
                className="grid grid-cols-[minmax(8rem,14rem)_1fr_auto] items-center gap-3 text-sm max-sm:grid-cols-[1fr_auto]"
                aria-label={f.stepRow(f.step[step.step], workTime(step.hours, perDay), step.tasks)}
              >
                <span className={cx('truncate', bottleneck?.step === step.step && 'font-semibold')}>{f.step[step.step]}</span>
                <span aria-hidden className="h-2.5 overflow-hidden rounded-full bg-muted max-sm:col-span-2 max-sm:row-start-2">
                  <span
                    className={cx('block h-full rounded-full', KIND_BAR[kindOf(step.step)])}
                    style={{
                      width: `${Math.max(2, (step.hours / biggest) * 100)}%`,
                    }}
                  />
                </span>
                <span className="text-caption tabular-nums text-muted-foreground">
                  {workTime(step.hours, perDay)} · {f.tasks(step.tasks)}
                </span>
              </li>
            ))}
          </ul>
        </section>

        {bottleneck ? (
          <section className="flex min-w-0 flex-col gap-3 rounded-md border border-warning/40 bg-warning/5 p-4" aria-label={f.bottleneck}>
            <h3 className="inline-flex items-center gap-2 font-heading text-sm font-semibold">
              <Timer aria-hidden className="size-4 text-warning" />
              {f.bottleneckTitle(f.step[bottleneck.step])}
            </h3>
            <p className="text-sm">
              {f.bottleneckWhat(workTime(bottleneck.hours, perDay), bottleneck.share)}{' '}
              <span className="text-muted-foreground">{f.changeHours(Math.round(bottleneck.hours * 10) / 10, Math.round(bottleneck.before * 10) / 10)}.</span>
            </p>
            {f.tip[bottleneck.step] ? (
              <p className="flex gap-2 text-sm">
                <Lightbulb aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <span>
                  <strong className="font-medium">{f.whatToDo}: </strong>
                  {f.tip[bottleneck.step]}
                </span>
              </p>
            ) : null}
            {bottleneck.worst.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <span className="text-caption font-medium text-muted-foreground">{f.worstTitle}</span>
                <ul className="flex flex-col gap-1 text-sm">
                  {bottleneck.worst.map((item) => (
                    <li key={item.task.id} className="flex items-baseline justify-between gap-3">
                      <TaskLink task={item.task} className="truncate" />
                      <span className="shrink-0 text-caption tabular-nums text-muted-foreground">{workTime(item.hours, perDay)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        ) : null}
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <section className="flex min-w-0 flex-col gap-2" aria-label={f.waitingNowTitle}>
          <h3 className="font-heading text-sm font-semibold">{f.waitingNowTitle}</h3>
          {report.waitingNow.length === 0 ? (
            <p className="text-sm text-muted-foreground">{f.waitingNowEmpty}</p>
          ) : (
            <>
              <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                {waiting.items.map((item) => (
                  <li key={item.task.id} className="flex flex-col gap-1 px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                    <TaskLink task={item.task} />
                    <span className="flex shrink-0 flex-wrap items-center gap-2">
                      <Pill tone={item.hours >= perDay * 2 ? 'warn' : 'neutral'}>{f.step[item.step]}</Pill>
                      <span className="text-caption tabular-nums text-muted-foreground" title={dayAndTime(item.since, now)}>
                        {f.waitingFor(workTime(item.hours, perDay))}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              <Pager label={f.waitingNowTitle} page={waiting} onPage={setPage} />
            </>
          )}
        </section>

        {report.bySystem.length > 0 ? (
          <section className="flex min-w-0 flex-col gap-2" aria-label={f.bySystemTitle}>
            <h3 className="font-heading text-sm font-semibold">{f.bySystemTitle}</h3>
            <div tabIndex={0} className="overflow-x-auto rounded-md border border-border focus-visible:outline-2 focus-visible:outline-ring">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-caption text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">
                      {f.system}
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      {f.waiting}
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      {f.working}
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      {f.worstStep}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {report.bySystem.slice(0, 8).map((system) => (
                    <tr key={system.systemId ?? '-'}>
                      <th scope="row" className="px-3 py-2 text-left font-medium">
                        {systemName(system.systemId)}
                      </th>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{workTime(system.wait, perDay)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{workTime(system.work, perDay)}</td>
                      <td className="px-3 py-2 text-muted-foreground">{system.worst ? f.step[system.worst] : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
      </div>
    </>
  );
}

/* --------------------------------------------------- bugs que voltaram */

function ReworkPanel(): ReactNode {
  const { snapshot, now } = useApp();
  const r = t.learning.rework;
  const headingId = useId();
  const [page, setPage] = useState(0);
  const report = useMemo(() => reworkReport(snapshot, now), [snapshot, now]);
  const cases = pageOf(report.cases, page, CASES_PAGE);
  const systemName = (id?: string) => snapshot.systems.find((system) => system.id === id)?.name ?? t.learning.flow.noSystem;
  const nothing = report.cases.length === 0 && report.bySystem.every((system) => system.delivered === 0);
  const [open, setOpen] = useFold('qualidade:bugs', false);
  const toLook = report.cases.length + report.toConfirm.length;
  return (
    <Panel aria-labelledby={headingId} className={cx('min-w-0', !open && 'gap-0 pb-1')}>
      <PanelHeader
        id={headingId}
        title={r.title}
        fold={{ open, onToggle: setOpen }}
        summary={toLook > 0 ? <Pill tone={report.toConfirm.length > 0 ? 'warn' : 'neutral'}>{t.learning.folds.cases(report.cases.length, report.toConfirm.length)}</Pill> : null}
        action={<HelpTip topic="rework" />}
      />
      {open ? (
      <div className="flex flex-col gap-5 px-5 pb-5">
        <p className="text-sm text-muted-foreground">{r.intro}</p>
        {nothing ? (
          <p className="rounded-md border border-dashed border-border-strong px-4 py-3 text-sm text-muted-foreground">{r.emptyNoData}</p>
        ) : (
          <>
            <section className="flex flex-col gap-2" aria-label={r.toConfirmTitle}>
              <h3 className="font-heading text-sm font-semibold">{r.toConfirmTitle}</h3>
              {report.toConfirm.length === 0 ? (
                <p className="text-sm text-muted-foreground">{r.toConfirmEmpty}</p>
              ) : (
                report.toConfirm.slice(0, 4).map(({ bug, guess }) => <OriginGuessRow key={bug.id} bug={bug} guess={guess} />)
              )}
            </section>

            {report.bySystem.length > 0 ? (
              <section className="flex flex-col gap-2" aria-label={r.bySystemAria}>
                <h3 className="font-heading text-sm font-semibold">{r.bySystemTitle}</h3>
                <div tabIndex={0} className="overflow-x-auto rounded-md border border-border focus-visible:outline-2 focus-visible:outline-ring">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-left text-caption text-muted-foreground">
                      <tr>
                        <th scope="col" className="px-3 py-2 font-medium">
                          {t.learning.flow.system}
                        </th>
                        <th scope="col" className="px-3 py-2 text-right font-medium">
                          {r.delivered}
                        </th>
                        <th scope="col" className="px-3 py-2 text-right font-medium">
                          {r.bugs}
                        </th>
                        <th scope="col" className="px-3 py-2 text-right font-medium">
                          {r.reopened}
                        </th>
                        <th scope="col" className="px-3 py-2 text-right font-medium" title={r.rateHint}>
                          {r.rate}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {report.bySystem.slice(0, 8).map((system) => (
                        <tr key={system.systemId ?? '-'}>
                          <th scope="row" className="px-3 py-2 text-left font-medium">
                            {systemName(system.systemId)}
                          </th>
                          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{system.delivered}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{system.bugs}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{system.reopened}</td>
                          <td className="px-3 py-2 text-right">
                            {system.rate === undefined ? (
                              '—'
                            ) : system.rate > 0.2 ? (
                              <Pill tone="warn">{`${Math.round(system.rate * 100)}%`}</Pill>
                            ) : (
                              <span className="tabular-nums">{`${Math.round(system.rate * 100)}%`}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {report.bySystem.some((system) => (system.rate ?? 0) > 0.2) ? <p className="text-caption text-muted-foreground">{r.tipHigh}</p> : null}
              </section>
            ) : null}

            <section className="flex flex-col gap-2" aria-label={r.casesTitle}>
              <h3 className="font-heading text-sm font-semibold">{r.casesTitle}</h3>
              {report.cases.length === 0 ? (
                <p className="text-sm text-muted-foreground">{r.empty}</p>
              ) : (
                <>
                  <ul className="flex flex-col gap-1.5 text-sm">
                    {cases.items.map((each) => (
                      <li key={`${each.kind}-${each.task.id}-${each.at}`} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        {each.kind === 'bug' ? (
                          <Bug aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                        ) : (
                          <RotateCcw aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                        )}
                        <TaskLink task={each.task} />
                        {each.kind === 'bug' && each.origin ? (
                          <span className="text-muted-foreground">← {each.origin.task ? <TaskLink task={each.origin.task} className="font-normal" /> : each.origin.title}</span>
                        ) : (
                          <span className="text-muted-foreground">{r.wasReopened}</span>
                        )}
                        {each.state === 'suggested' ? <Pill tone="neutral">{r.suggested}</Pill> : null}
                        <span className="ml-auto text-caption text-muted-foreground">{shortDate(new Date(each.at))}</span>
                      </li>
                    ))}
                  </ul>
                  <Pager label={r.casesTitle} page={cases} onPage={setPage} />
                </>
              )}
            </section>
          </>
        )}
      </div>
      ) : null}
    </Panel>
  );
}

/* ------------------------------------------ regras que a revisão aprendeu */

function LessonsPanel(): ReactNode {
  const { snapshot, now } = useApp();
  const s = t.learning.lessons;
  const headingId = useId();
  const candidates = useMemo(() => lessonCandidates(reviewRemarks(snapshot), snapshot.reviewLessons ?? [], now), [snapshot, now]);
  const suggested = candidates.filter((candidate) => !candidate.decided);
  const adopted = candidates.filter((candidate) => candidate.decided?.status === 'adopted');
  const dismissed = candidates.filter((candidate) => candidate.decided?.status === 'dismissed');
  const [open, setOpen] = useFold('qualidade:regras', false);
  return (
    <Panel aria-labelledby={headingId} className={cx('min-w-0', !open && 'gap-0 pb-1')}>
      <PanelHeader
        id={headingId}
        title={s.title}
        fold={{ open, onToggle: setOpen }}
        summary={suggested.length > 0 ? <Pill tone="info">{t.learning.folds.toDecide(suggested.length)}</Pill> : adopted.length > 0 ? <Pill tone="neutral">{t.learning.folds.adopted(adopted.length)}</Pill> : null}
        action={<HelpTip topic="lessons" />}
      />
      {open ? (
      <div className="flex flex-col gap-5 px-5 pb-5">
        <p className="text-sm text-muted-foreground">{s.intro}</p>
        <section className="flex flex-col gap-2" aria-label={s.suggestedTitle}>
          <h3 className="font-heading text-sm font-semibold">{s.suggestedTitle}</h3>
          {suggested.length === 0 ? (
            <p className="text-sm text-muted-foreground">{s.suggestedEmpty}</p>
          ) : (
            suggested.map((candidate) => <SuggestedLesson key={candidate.key} candidate={candidate} />)
          )}
        </section>
        <section className="flex flex-col gap-2" aria-label={s.adoptedTitle}>
          <h3 className="font-heading text-sm font-semibold">{s.adoptedTitle}</h3>
          {adopted.length === 0 ? (
            <p className="text-sm text-muted-foreground">{s.adoptedEmpty}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {adopted.map((candidate) => (
                <AdoptedLesson key={candidate.key} candidate={candidate} />
              ))}
            </ul>
          )}
          <p className="text-caption text-muted-foreground">{s.where}</p>
        </section>
        {dismissed.length > 0 ? (
          <Disclosure summary={s.dismissedTitle(dismissed.length)}>
            <ul className="flex flex-col gap-1.5">
              {dismissed.map((candidate) => (
                <DismissedLesson key={candidate.key} candidate={candidate} />
              ))}
            </ul>
          </Disclosure>
        ) : null}
      </div>
      ) : null}
    </Panel>
  );
}

function SuggestedLesson({ candidate }: { candidate: LessonCandidate }): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const s = t.learning.lessons;
  const ruleId = useId();
  const [rule, setRule] = useState(candidate.rule);
  const [busy, setBusy] = useState<'adopt' | 'dismiss' | null>(null);
  const systems = candidate.systemIds.map((id) => snapshot.systems.find((system) => system.id === id)?.name).filter(Boolean);
  const act = async (what: 'adopt' | 'dismiss') => {
    setBusy(what);
    try {
      if (what === 'adopt') {
        await api.adoptLesson(candidate.key, rule.trim() || candidate.rule);
        notify(s.adoptedToast);
      } else await api.dismissLesson(candidate.key);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };
  return (
    <article className="flex flex-col gap-2.5 rounded-md border border-border bg-background/40 p-3">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h4 className="font-medium">{candidate.label}</h4>
        <span className="text-caption text-muted-foreground">
          {s.seen(candidate.count, candidate.places)}
          {systems.length > 0 ? ` · ${systems.join(', ')}` : ''}
        </span>
      </header>
      <label htmlFor={ruleId} className="text-caption font-medium text-muted-foreground">
        {s.ruleLabel}
      </label>
      <TextArea id={ruleId} rows={2} value={rule} onChange={(event) => setRule(event.target.value)} maxLength={300} />
      {candidate.examples.length > 0 ? (
        <Disclosure summary={s.examples(candidate.examples.length)}>
          <ul className="flex flex-col gap-2">
            {candidate.examples.map((remark, index) => (
              <li key={index} className="flex flex-col gap-0.5 border-l-2 border-border pl-3">
                <q className="text-sm">{remark.text}</q>
                <span className="text-caption text-muted-foreground">
                  {s.source[remark.source]}
                  {remark.by ? ` · ${remark.by}` : ''} · {remark.title} · {dayAndTime(remark.at, now)}
                </span>
              </li>
            ))}
          </ul>
        </Disclosure>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="primary"
          icon={<BookCheck aria-hidden className="size-4" />}
          busy={busy === 'adopt'}
          disabled={busy !== null || !rule.trim()}
          onClick={() => void act('adopt')}
        >
          {s.adopt}
        </Button>
        <Button size="sm" variant="ghost" busy={busy === 'dismiss'} disabled={busy !== null} onClick={() => void act('dismiss')}>
          {s.dismiss}
        </Button>
      </div>
    </article>
  );
}

function AdoptedLesson({ candidate }: { candidate: LessonCandidate }): ReactNode {
  const { api, notify } = useApp();
  const s = t.learning.lessons;
  const [busy, setBusy] = useState(false);
  const drop = async () => {
    setBusy(true);
    try {
      await api.dropLesson(candidate.key);
      notify(s.droppedToast);
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 rounded-md border border-border px-3 py-2.5">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="inline-flex items-start gap-2 text-sm">
          <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
          {candidate.rule}
        </span>
        <span className="flex flex-wrap items-center gap-2 pl-6 text-caption text-muted-foreground">
          {candidate.decided ? s.adoptedSince(shortDate(new Date(candidate.decided.at))) : null}
          {candidate.sinceAdopted ? <Pill tone="warn">{s.stillComing(candidate.sinceAdopted)}</Pill> : null}
        </span>
      </div>
      <Button size="sm" variant="ghost" busy={busy} onClick={() => void drop()}>
        {s.drop}
      </Button>
    </li>
  );
}

function DismissedLesson({ candidate }: { candidate: LessonCandidate }): ReactNode {
  const { api } = useApp();
  const s = t.learning.lessons;
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className="min-w-0 text-muted-foreground">{candidate.label}</span>
      <Button size="sm" variant="ghost" icon={<Undo2 aria-hidden className="size-4" />} onClick={() => void api.dropLesson(candidate.key)}>
        {s.restore}
      </Button>
    </li>
  );
}
