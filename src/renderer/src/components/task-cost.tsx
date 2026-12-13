import { ChevronRight } from 'lucide-react';
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { costDashboard } from '@shared/domain/costs/dashboard';
import { isScreenAvailable } from '@shared/domain/connections/features';
import { isScreenHidden } from '@shared/domain/settings/functions';
import { usd } from '@shared/presentation/textos-costs';
import { useHiddenFunctions } from '@/lib/functions';
import type { SpendProviderId, Task } from '@shared/domain/model';
import { costLines, costOverview, dollarsOf, totalCredits } from '@shared/domain/tasks/cost';
import type { CostLine } from '@shared/domain/tasks/cost';
import { whenWas } from '@shared/presentation/format/dates';
import { Disclosure, Panel, PanelHeader, Tag } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/** Custo por tarefa: o que a IA gastou, por trabalho e por IA (`domain/tasks/cost`). */

const money = (credits: number): string => t.cost.money(dollarsOf(credits));

function Providers({ byProvider }: { byProvider: Partial<Record<SpendProviderId, number>> }): ReactNode {
  const used = (Object.entries(byProvider) as Array<[SpendProviderId, number | undefined]>).filter(([, credits]) => (credits ?? 0) > 0);
  if (used.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-2">
      {used.map(([provider, credits]) => (
        <Tag key={provider}>
          {t.cost.providers[provider]} · {money(credits ?? 0)}
        </Tag>
      ))}
    </span>
  );
}

function Lines({ lines, average }: { lines: CostLine[]; average: boolean }): ReactNode {
  return (
    <ul className="divide-y divide-border">
      {lines.map((line) => (
        <li key={line.kind} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2">
          <span className="min-w-0">{t.cost.kinds[line.kind]}</span>
          <span className="flex items-baseline gap-3 text-sm">
            <span className="text-muted-foreground">
              {t.cost.runs(line.runs)}
              {average && line.runs >= 1 ? ` · ${t.cost.average(money(line.average))}` : ''}
            </span>
            <span className="font-medium tabular-nums">{money(line.credits)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function How({ oldBedrock }: { oldBedrock: boolean }): ReactNode {
  return (
    <Disclosure summary={t.cost.how}>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-caption text-muted-foreground">
        <li>{t.cost.howCopilot}</li>
        {oldBedrock ? <li>{t.cost.howBedrock}</li> : null}
        <li>{t.cost.howAws}</li>
      </ul>
    </Disclosure>
  );
}

/**
 * Na tela da tarefa, desde a 0.29.0: só quanto ela já custou e com qual IA, e o
 * caminho para Custos, onde fica todo o custo do app (inclusive em que trabalho
 * o dinheiro desta tarefa foi).
 */
export function TaskCostPanel({ task }: { task: Task }): ReactNode {
  const { now } = useApp();
  const spend = task.aiSpend;
  const credits = totalCredits(spend);
  return (
    <Panel aria-labelledby="task-cost-title">
      <PanelHeader title={t.cost.taskTitle} id="task-cost-title" action={credits > 0 ? <span className="font-semibold tabular-nums">{money(credits)}</span> : null} />
      <div className="flex flex-col gap-3 px-5 pb-5">
        {spend && credits > 0 ? (
          <span className="flex flex-wrap items-center gap-2">
            <Providers byProvider={spend.byProvider} />
            <span className="text-caption text-muted-foreground">{t.cost.since(whenWas(new Date(spend.firstAt), now))}</span>
          </span>
        ) : (
          <p className="text-sm text-muted-foreground">{t.cost.nothingYet}</p>
        )}
        <CostsLink />
      </div>
    </Panel>
  );
}

/** "Ver em Custos": o caminho para o lugar único do custo. Some se a pessoa escondeu Custos em Ajustes › Funções. */
export function CostsLink({ label = t.cost.seeAll }: { label?: string }): ReactNode {
  const hidden = useHiddenFunctions();
  const { features } = useApp();
  if (isScreenHidden('costs', hidden) || !isScreenAvailable('costs', features)) return null;
  return (
    <a href={hrefFor({ screen: 'costs' })} className="inline-flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline">
      {label}
      <ChevronRight aria-hidden className="size-3.5" />
    </a>
  );
}

/**
 * O resumo do gasto da IA no mês, numa linha, com o caminho para Custos: o que
 * ficou dos antigos "Gastos" da tela de Agentes.
 */
export function CostSummaryLine(): ReactNode {
  const { snapshot, now } = useApp();
  const board = useMemo(() => costDashboard(snapshot, 'month', now), [snapshot, now]);
  const { used, allowance } = snapshot.aiUsage;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-card px-4 py-2.5 text-sm" data-testid="cost-summary">
      <span className="text-muted-foreground">{t.cost.monthLine}</span>
      <span className="font-semibold tabular-nums">{usd(board.total)}</span>
      {allowance > 0 ? <span className="text-caption text-muted-foreground">{t.agents.usageValue(used, allowance)}</span> : null}
      <span className="ml-auto">
        <CostsLink />
      </span>
    </p>
  );
}

/** Em Custos: cada trabalho da IA, com quantas vezes rodou e a média por vez. */
export function CostByWorkPanel(): ReactNode {
  const { snapshot } = useApp();
  const overview = costOverview(snapshot.tasks);
  if (overview.counted === 0) return null;
  return (
    <Panel aria-labelledby="cost-by-work-title">
      <PanelHeader title={t.cost.byWork} id="cost-by-work-title" action={<Providers byProvider={overview.byProvider} />} />
      <div className="flex flex-col gap-2 px-5 pb-5">
        <p className="text-caption text-muted-foreground">{t.cost.byWorkHint}</p>
        <Lines lines={overview.lines} average />
        <How oldBedrock={(overview.byProvider.bedrock ?? 0) > 0} />
      </div>
    </Panel>
  );
}

/** Em que trabalho foi o gasto de uma tarefa: a linha da tarefa em Custos abre isto. */
export function TaskCostLines({ task }: { task: Task }): ReactNode {
  return task.aiSpend ? <Lines lines={costLines(task.aiSpend.byKind)} average={false} /> : null;
}
