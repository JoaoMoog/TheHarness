import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { AlertTriangle, ChartColumn, CheckCircle2, ChevronRight, Cloud, TrendingUp } from 'lucide-react';
import { useRemembered } from '@/lib/remembered';
import { costDashboard, COST_PERIODS } from '@shared/domain/costs/dashboard';
import type { CostDashboard, CostPeriod, BudgetState } from '@shared/domain/costs/dashboard';
import { taskRoute } from '@shared/contracts/routes';
import { pageOf } from '@shared/kernel/page';
import { usd } from '@shared/presentation/textos-costs';
import { whenWas } from '@shared/presentation/format/dates';
import { Disclosure, Panel, PanelHeader, ScreenHeader, Segmented, Tag, cx } from '@/components/kit';
import { HelpTip } from '@/components/help';
import { Pager } from '@/components/pager';
import { StatTile, Meter } from '@/components/stat-tile';
import type { StatDelta } from '@/components/stat-tile';
import { BarList, ChartOrTable, CumulativeLine, Legend, PROVIDER_COLOR, PROVIDER_ORDER, SpendColumns } from '@/components/cost-charts';
import { useApp } from '@/lib/app';
import { AwsWeekPanel } from '@/components/aws-cost';
import { CostByWorkPanel, TaskCostLines } from '@/components/task-cost';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';
import { ModalButton, ModalRow } from '@/components/modal-row';

/**
 * Inteligência › Custos: o painel para quem decide, e o lugar único do custo
 * desde a 0.29.0 (os Gastos dos Agentes, o custo por sistema da AWS e o
 * detalhe de cada tarefa vieram para cá; nos outros lugares fica só um número
 * com o link). Em cima, quatro números
 * (gasto, previsão, orçamento, custo por entrega); depois o acumulado do mês
 * contra o orçamento, o gasto dia a dia, e para onde o dinheiro foi.
 */

const c = t.costs;
const TASKS_PER_PAGE = 8;
const BREAKDOWN_ROWS = 6;

function deltaOf(board: CostDashboard): StatDelta | undefined {
  if (board.previous === undefined) return undefined;
  if (board.previous === 0) return board.total === 0 ? { change: 0, text: c.same } : undefined;
  const change = (board.total - board.previous) / board.previous;
  const pct = `${Math.round(Math.abs(change) * 100).toLocaleString('pt-BR')}%`;
  const text = Math.abs(change) < 0.005 ? c.same : `${change > 0 ? c.up(pct) : c.down(pct)} ${c.vsPrevious(board.period)}`;
  return { change, text };
}

const budgetTone = (state: BudgetState | undefined): 'warn' | 'danger' | undefined =>
  state === 'over' ? 'danger' : state === 'heading-over' || state === 'near' ? 'warn' : undefined;

function Tiles({ board }: { board: CostDashboard }): ReactNode {
  const days = board.period === 'month' ? (board.forecastDays ?? 1) : Math.max(1, board.buckets.reduce((sum, bucket) => sum + (bucket.future ? 0 : 1), 0) * (board.period === 'quarter' ? 7 : 1));
  const tone = budgetTone(board.budget?.state);
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" data-tour="costs-tiles">
      <StatTile label={c.tiles.total} value={usd(board.total)} delta={deltaOf(board)} hint={<CopilotUsage fallback={board.previous === undefined ? c.noPrevious : undefined} />} />
      {board.forecast !== undefined ? (
        <StatTile
          label={c.tiles.forecast}
          value={usd(board.forecast)}
          tone={board.budget?.state === 'heading-over' ? 'warn' : undefined}
          hint={(board.forecastDays ?? 0) < 5 ? c.forecastFewDays : c.forecastHow(board.forecastDays ?? 0)}
        />
      ) : (
        <StatTile label={c.tiles.average} value={usd(board.total / days)} hint={c.averageHow(days)} />
      )}
      {board.budget ? (
        <StatTile label={c.tiles.budget} value={c.budgetState[board.budget.state]} tone={tone}>
          <Meter value={board.budget.used} label={c.budgetUsed(board.budget.used)} tone={tone} />
          <p className="text-caption text-muted-foreground tabular-nums">{c.budgetOf(board.budget.spent, board.budget.limit)}</p>
          {/* O aviso que era uma faixa em cima dos números (0.128.0): abre daqui. */}
          {board.budget.state !== 'ok' && board.period === 'month' ? (
            <ModalButton
              id="budget"
              title={c.tiles.budget}
              trigger={(show) => (
                <button type="button" onClick={show} data-budget-open className="cursor-pointer self-start text-caption font-medium text-foreground underline underline-offset-2">
                  {c.where.budgetOpen}
                </button>
              )}
            >
              <BudgetBanner board={board} />
            </ModalButton>
          ) : null}
        </StatTile>
      ) : (
        <StatTile
          label={c.tiles.budget}
          value={c.noBudget}
          hint={
            <a href={hrefFor({ screen: 'settings' })} className="font-medium text-foreground underline underline-offset-2">
              {c.setBudget}
            </a>
          }
        />
      )}
      <StatTile
        label={c.tiles.perDelivery}
        value={board.deliveries.perDelivery !== undefined ? usd(board.deliveries.perDelivery) : '—'}
        hint={c.deliveries(board.deliveries.count)}
      />
    </div>
  );
}

function BudgetBanner({ board }: { board: CostDashboard }): ReactNode {
  const budget = board.budget;
  if (!budget || budget.state === 'ok' || board.period !== 'month') return null;
  const text =
    budget.state === 'over'
      ? c.budgetBanner.over(budget.spent, budget.limit)
      : budget.state === 'heading-over'
        ? c.budgetBanner['heading-over'](board.forecast ?? budget.spent, budget.limit)
        : c.budgetBanner.near(budget.spent, budget.limit);
  return (
    <div
      role="status"
      className={cx(
        'flex items-start gap-3 rounded-lg border px-4 py-3 text-sm',
        budget.state === 'over' ? 'border-destructive/40 bg-destructive-soft' : 'border-warning/40 bg-warning-soft',
      )}
    >
      <AlertTriangle aria-hidden className={cx('mt-0.5 size-4 shrink-0', budget.state === 'over' ? 'text-destructive' : 'text-warning')} />
      <div className="flex flex-col gap-1">
        <p className="font-medium">{text}</p>
        <p className="text-muted-foreground">
          {c.budgetBanner.tip}{' '}
          <a href={hrefFor({ screen: 'agents' })} className="font-medium text-foreground underline underline-offset-2">
            {t.nav.agents}
          </a>
        </p>
      </div>
    </div>
  );
}

function Cumulative({ board, bare = false }: { board: CostDashboard; bare?: boolean }): ReactNode {
  if (board.cumulative.length === 0) return null;
  const hasForecast = board.cumulative.some((point) => point.forecast !== undefined);
  const items = [
    { label: c.cumulative.actual, color: 'var(--cost-copilot)', value: usd(board.total) },
    ...(hasForecast && board.forecast !== undefined ? [{ label: c.cumulative.forecast, color: 'var(--cost-copilot)', value: usd(board.forecast), dashed: true }] : []),
    ...(board.budget ? [{ label: c.cumulative.budget, color: 'var(--muted-foreground)', value: usd(board.budget.limit), dashed: true }] : []),
  ];
  const body = (
      <div className="flex flex-col gap-3 px-5 pb-5">
        <p className="text-caption text-muted-foreground">{c.cumulative.hint}</p>
        <Legend items={items} />
        <ChartOrTable
          chart={<CumulativeLine points={board.cumulative} budget={board.budget?.limit} title={c.cumulative.title} />}
          table={
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-card text-left text-caption text-muted-foreground">
                <tr>
                  <th className="px-3 py-1.5 font-medium">{c.table.when}</th>
                  <th className="px-3 py-1.5 text-right font-medium">{c.cumulative.actual}</th>
                  <th className="px-3 py-1.5 text-right font-medium">{c.cumulative.forecast}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {board.cumulative.map((point) => (
                  <tr key={point.day}>
                    <td className="px-3 py-1 tabular-nums">{c.daily.day(point.day)}</td>
                    <td className="px-3 py-1 text-right tabular-nums">{point.actual !== undefined ? usd(point.actual) : ''}</td>
                    <td className="px-3 py-1 text-right tabular-nums">{point.actual === undefined && point.forecast !== undefined ? usd(point.forecast) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          }
        />
      </div>
  );
  if (bare) return body;
  return (
    <Panel aria-labelledby="costs-cumulative-title">
      <PanelHeader title={c.cumulative.title} id="costs-cumulative-title" />
      {body}
    </Panel>
  );
}

function Daily({ board, bare = false }: { board: CostDashboard; bare?: boolean }): ReactNode {
  const weekly = board.period === 'quarter';
  const title = weekly ? c.daily.titleWeek : c.daily.title;
  const totals = Object.fromEntries(board.byProvider.map((slice) => [slice.key, slice.dollars]));
  // O Bedrock só aparece quando o período tem gasto antigo dele (até a 0.33); a IA hoje é só o Copilot.
  const used = PROVIDER_ORDER.filter((provider) => (totals[provider] ?? 0) > 0);
  const shown = used.length > 0 ? used : (['copilot'] as const);
  const legend = shown.map((provider) => ({ label: c.providers[provider], color: PROVIDER_COLOR[provider], value: usd(totals[provider] ?? 0) }));
  const body = (
      <div className="flex flex-col gap-3 px-5 pb-5">
        <p className="text-caption text-muted-foreground">{weekly ? c.daily.hintWeek : c.daily.hint}</p>
        {board.total === 0 ? (
          <p className="text-sm text-muted-foreground">{c.daily.empty}</p>
        ) : (
          <>
            <Legend items={legend} />
            <ChartOrTable
              chart={<SpendColumns buckets={board.buckets} title={title} />}
              table={
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-card text-left text-caption text-muted-foreground">
                    <tr>
                      <th className="px-3 py-1.5 font-medium">{c.table.when}</th>
                      {shown.map((provider) => (
                        <th key={provider} className="px-3 py-1.5 text-right font-medium">
                          {c.providers[provider]}
                        </th>
                      ))}
                      <th className="px-3 py-1.5 text-right font-medium">{c.table.total}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {board.buckets
                      .filter((bucket) => !bucket.future)
                      .map((bucket) => (
                        <tr key={bucket.from}>
                          <td className="px-3 py-1 tabular-nums">{bucket.from === bucket.to ? c.daily.day(bucket.from) : c.daily.week(bucket.from, bucket.to)}</td>
                          {shown.map((provider) => (
                            <td key={provider} className="px-3 py-1 text-right tabular-nums">
                              {usd(bucket.byProvider[provider])}
                            </td>
                          ))}
                          <td className="px-3 py-1 text-right font-medium tabular-nums">{usd(bucket.total)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              }
            />
          </>
        )}
      </div>
  );
  if (bare) return body;
  return (
    <Panel aria-labelledby="costs-daily-title">
      <PanelHeader title={title} id="costs-daily-title" />
      {body}
    </Panel>
  );
}

function Breakdown({ id, title, hint, rows }: { id: string; title: string; hint: string; rows: ReadonlyArray<{ key: string; label: ReactNode; value: number; share: number }> }): ReactNode {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, BREAKDOWN_ROWS);
  return (
    <section aria-label={title} data-breakdown={id}>
      <div className="flex flex-col gap-3">
        <p className="text-caption text-muted-foreground">{hint}</p>
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">{c.daily.empty}</p> : <BarList rows={shown} label={title} />}
        {rows.length > BREAKDOWN_ROWS ? (
          <button type="button" onClick={() => setAll((value) => !value)} className="self-start text-caption text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
            {all ? c.breakdown.less : c.breakdown.more(rows.length - BREAKDOWN_ROWS)}
          </button>
        ) : null}
      </div>
    </section>
  );
}

type GoesTab = 'area' | 'system' | 'type' | 'tasks';
const GOES_TABS: readonly GoesTab[] = ['area', 'system', 'type', 'tasks'];

/**
 * "Para onde vai" (0.128.0): as três divisões, a média por vez e as tarefas que mais gastaram num bloco só, com
 * abas. Antes eram cinco blocos um embaixo do outro.
 */
function WhereItGoes({ board }: { board: CostDashboard }): ReactNode {
  const [tab, setTab] = useRemembered('custos-para-onde', GOES_TABS);
  return (
    <Panel aria-labelledby="costs-where-title" data-costs-where>
      <PanelHeader
        title={c.where.title}
        id="costs-where-title"
        action={<Segmented label={c.where.title} value={tab} onChange={setTab} options={GOES_TABS.map((value) => ({ value, label: c.where.tabs[value] }))} />}
      />
      <div className="flex flex-col gap-3 px-5 pb-5">
        {tab === 'tasks' ? <Tasks board={board} /> : <Breakdowns board={board} only={tab} />}
        {tab === 'area' ? (
          <ModalRow id="cost-by-work" className="-mx-5 border-t border-border" title={t.cost.byWork} width="xl">
            <CostByWorkPanel />
          </ModalRow>
        ) : null}
      </div>
    </Panel>
  );
}

function Breakdowns({ board, only }: { board: CostDashboard; only: 'area' | 'system' | 'type' }): ReactNode {
  return (
    <div className="flex flex-col">
      {only !== 'area' ? null : <Breakdown
        id="costs-by-area"
        title={c.breakdown.byArea}
        hint={c.breakdown.byAreaHint}
        rows={board.byArea.map((slice) => ({ key: slice.key, label: c.area[slice.key], value: slice.dollars, share: slice.share }))}
      />}
      {only !== 'system' ? null : <Breakdown
        id="costs-by-system"
        title={c.breakdown.bySystem}
        hint={c.breakdown.bySystemHint}
        rows={board.bySystem.map((slice) => ({
          key: slice.key || '-',
          label: slice.key === '' ? c.breakdown.noSystem : (slice.name ?? c.breakdown.unknownSystem),
          value: slice.dollars,
          share: slice.share,
        }))}
      />}
      {only !== 'type' ? null : <Breakdown
        id="costs-by-type"
        title={c.breakdown.byType}
        hint={c.breakdown.byTypeHint}
        rows={board.byType.map((slice) => ({ key: slice.key || '-', label: slice.key || c.breakdown.noType, value: slice.dollars, share: slice.share }))}
      />}
    </div>
  );
}

function Tasks({ board }: { board: CostDashboard }): ReactNode {
  const [page, setPage] = useState(0);
  const shown = pageOf(board.tasks, page, TASKS_PER_PAGE);
  return (
    <section aria-labelledby="costs-tasks-title">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p id="costs-tasks-title" className="text-caption text-muted-foreground">
            <span className="sr-only">{c.tasks.title}: </span>
            {c.tasks.hint}
          </p>
          <Pager label={c.tasks.title} page={shown} onPage={setPage} />
        </div>
        {board.tasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">{c.tasks.empty}</p>
        ) : (
          <ul className="divide-y divide-border">
            {shown.items.map((row) => (
              <li key={row.taskId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  {row.task ? (
                    <a href={hrefFor(taskRoute(row.task))} title={c.tasks.open(row.task.title)} className="min-w-0 truncate hover:underline">
                      {row.task.cardId !== undefined ? <span className="text-muted-foreground tabular-nums">#{row.task.cardId} </span> : null}
                      {row.task.title}
                    </a>
                  ) : (
                    <span className="text-muted-foreground">{c.tasks.gone}</span>
                  )}
                  {row.delivered ? (
                    <Tag>
                      <CheckCircle2 aria-hidden className="mr-1 inline size-3 text-success" />
                      {c.tasks.delivered}
                    </Tag>
                  ) : null}
                </span>
                <span className="font-medium tabular-nums">{usd(row.dollars)}</span>
                {row.task?.aiSpend ? (
                  <Disclosure summary={c.tasks.what} className="basis-full">
                    <TaskCostLines task={row.task} />
                  </Disclosure>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {board.outsideTasks > 0 ? <p className="text-caption text-muted-foreground">{c.outside(usd(board.outsideTasks))}</p> : null}
      </div>
    </section>
  );
}

function Aws({ board }: { board: CostDashboard }): ReactNode {
  const { now } = useApp();
  const aws = board.aws;
  const delta =
    aws.state === 'read' && aws.previous !== undefined && aws.previous > 0
      ? (() => {
          const change = (aws.total - aws.previous) / aws.previous;
          const pct = `${Math.round(Math.abs(change) * 100).toLocaleString('pt-BR')}%`;
          return { change, text: Math.abs(change) < 0.005 ? c.same : `${change > 0 ? c.up(pct) : c.down(pct)} ${c.vsPrevious(board.period)}` };
        })()
      : undefined;
  return (
    <Panel aria-labelledby="costs-aws-title">
      <PanelHeader
        title={c.aws.title}
        id="costs-aws-title"
      />
      <div className="flex flex-col gap-3 px-5 pb-5">
        <p className="text-caption text-muted-foreground">{c.aws.hint}</p>
        {aws.state === 'off' ? (
          <p className="text-sm text-muted-foreground">
            {c.aws.off}{' '}
            <a href={hrefFor({ screen: 'settings', part: 'advanced' })} className="font-medium text-foreground underline underline-offset-2">
              {c.aws.openAdvanced}
            </a>
          </p>
        ) : aws.state === 'waiting' ? (
          <p className="text-sm text-muted-foreground">{aws.problem ? c.aws.problem(aws.problem) : c.aws.waiting}</p>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
            <div className="flex flex-col gap-2">
              <StatTile label={c.aws.total} value={usd(aws.total)} delta={delta} hint={c.aws.read(whenWas(new Date(aws.at), now))} />
              <p className="text-caption font-medium">{c.aws.together(usd(aws.total + board.total))}</p>
              {aws.partialSince ? <p className="text-caption text-muted-foreground">{c.aws.partial(aws.partialSince)}</p> : null}
              {aws.estimated ? <p className="text-caption text-muted-foreground">{c.aws.estimated}</p> : null}
              {aws.problem ? <p className="text-caption text-warning">{c.aws.problem(aws.problem)}</p> : null}
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="text-caption font-medium text-muted-foreground">{c.aws.bySystem}</h3>
              <BarList
                label={c.aws.bySystem}
                rows={aws.bySystem.map((slice) => ({ key: slice.key || '-', label: slice.key === '' ? c.aws.noTag : (slice.name ?? slice.key), value: slice.dollars, share: slice.share }))}
              />
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}

/** O uso do Copilot no mês contra o que o plano dá (estava na tela de Agentes até a 0.29.0). */
/** O uso do Copilot no mês (0.128.0): uma linha no número "Gasto com IA", no lugar de um bloco. */
function CopilotUsage({ fallback }: { fallback?: string }): ReactNode {
  const { snapshot } = useApp();
  const { used, allowance } = snapshot.aiUsage;
  if (allowance <= 0) return fallback ?? null;
  return (
    <span data-copilot-usage title={t.agents.usageNote}>
      {t.agents.usage}: {t.agents.usageValue(used, allowance)}
    </span>
  );
}

function How({ board }: { board: CostDashboard }): ReactNode {
  return (
    <Disclosure summary={c.how.title}>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-caption text-muted-foreground">
        <li>{c.how.copilot}</li>
        {board.cacheShare !== undefined ? <li>{c.how.cache(board.cacheShare)}</li> : null}
        {board.byProvider.some((slice) => slice.key === 'bedrock' && slice.dollars > 0) ? <li>{c.how.bedrock}</li> : null}
        <li>{c.how.forecast}</li>
        <li>{c.deliveriesHow}</li>
        <li>{c.how.aws}</li>
        <li>{c.how.licenses}</li>
      </ul>
    </Disclosure>
  );
}

type ChartView = 'cumulative' | 'daily';
const CHART_VIEWS: readonly ChartView[] = ['cumulative', 'daily'];

/**
 * Um gráfico só (18/12, pedido do João: "compactar"): o acumulado e o gasto
 * por dia viraram duas vistas do mesmo bloco, com a escolha lembrada. Sem
 * acumulado (últimos 3 meses), fica só o por semana.
 */
function SpendChart({ board }: { board: CostDashboard }): ReactNode {
  const [view, setView] = useRemembered<ChartView>('custos-grafico', CHART_VIEWS);
  const weekly = board.period === 'quarter';
  const both = board.cumulative.length > 0;
  const shown: ChartView = both ? view : 'daily';
  const dailyTitle = weekly ? c.daily.titleWeek : c.daily.title;
  const title = shown === 'cumulative' ? c.cumulative.title : dailyTitle;
  return (
    <Panel aria-labelledby="costs-chart-title" data-costs-chart={shown}>
      <PanelHeader
        title={title}
        id="costs-chart-title"
        action={
          both ? (
            <Segmented
              size="sm"
              label={c.chartLabel}
              value={view}
              onChange={setView}
              options={[
                { value: 'cumulative', label: c.chartViews.cumulative, icon: <TrendingUp aria-hidden /> },
                { value: 'daily', label: c.chartViews.daily, icon: <ChartColumn aria-hidden /> },
              ]}
            />
          ) : undefined
        }
      />
      {shown === 'cumulative' ? <Cumulative board={board} bare /> : <Daily board={board} bare />}
    </Panel>
  );
}

/**
 * A AWS recolhida (18/12): fechada, só o total do período numa linha; aberta,
 * o custo por sistema e a semana. A escolha fica lembrada.
 */
function AwsFold({ board }: { board: CostDashboard }): ReactNode {
  const [open, setOpen] = useRemembered<'open' | 'closed'>('custos-aws', ['closed', 'open']);
  const aws = board.aws;
  const shown = open === 'open';
  return (
    <section aria-label={c.aws.fold} className="flex flex-col gap-4" data-aws-fold={open}>
      <button
        type="button"
        aria-expanded={shown}
        onClick={() => setOpen(shown ? 'closed' : 'open')}
        className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-4 py-3 text-left hover:border-border-strong"
      >
        <ChevronRight aria-hidden className={cx('size-4 shrink-0 text-muted-foreground transition-transform', shown && 'rotate-90')} />
        <Cloud aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="font-medium">{c.aws.title}</span>
        <span className="ml-auto text-sm text-muted-foreground tabular-nums">
          {aws.state === 'read' ? c.aws.foldTotal(usd(aws.total), usd(aws.total + board.total)) : aws.state === 'off' ? c.aws.foldOff : c.aws.foldWaiting}
        </span>
      </button>
      {shown ? (
        <>
          <Aws board={board} />
          <AwsWeekPanel />
        </>
      ) : null}
    </section>
  );
}

export function CostsScreen(): ReactNode {
  const { snapshot, now } = useApp();
  const [period, setPeriod] = useState<CostPeriod>('month');
  const board = useMemo(() => costDashboard(snapshot, period, now), [snapshot, period, now]);
  const empty = (snapshot.spendLog ?? []).length === 0;
  return (
    <>
      <ScreenHeader
        title={c.title}
        help={<HelpTip topic="costs" />}
        intro={c.intro}
        actions={
          <Segmented
            label={c.periodLabel}
            value={period}
            onChange={setPeriod}
            options={COST_PERIODS.map((value) => ({ value, label: c.period[value] }))}
          />
        }
      />
      {empty ? (
        <Panel aria-labelledby="costs-empty-title">
          <PanelHeader title={c.empty.title} id="costs-empty-title" />
          <div className="flex flex-col gap-3 px-5 pb-5">
            <p className="text-sm text-muted-foreground">{c.empty.body}</p>
            <How board={board} />
          </div>
        </Panel>
      ) : null}
      {empty ? (
        <AwsFold board={board} />
      ) : (
        <>
          <p className="-mt-2 text-caption text-muted-foreground tabular-nums">
            {c.periodRange(board.from, board.to)}
            {board.since ? ` · ${c.since(board.since)}` : ''}
          </p>
          {/* 0.128.0: o aviso do orçamento abre pelo número do orçamento; o uso do Copilot fica no "Gasto com IA";
              as divisões, a média e as tarefas num bloco com abas. */}
          <Tiles board={board} />
          <SpendChart board={board} />
          <WhereItGoes board={board} />
          <AwsFold board={board} />
          <How board={board} />
        </>
      )}
    </>
  );
}
