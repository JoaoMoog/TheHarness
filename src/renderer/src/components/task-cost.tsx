import type { ReactNode } from 'react';
import type { AiProviderId, Task } from '@shared/domain/model';
import { costLines, costOverview, dollarsOf, totalCredits } from '@shared/domain/tasks/cost';
import type { CostLine } from '@shared/domain/tasks/cost';
import { whenWas } from '@shared/presentation/format/dates';
import { taskRoute } from '@shared/contracts/routes';
import { Disclosure, Panel, PanelHeader, Tag } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/** Custo por tarefa: o que a IA gastou, por trabalho e por IA (`domain/tasks/cost`). */

const money = (credits: number): string => t.cost.money(dollarsOf(credits));

function Providers({ byProvider }: { byProvider: Partial<Record<AiProviderId, number>> }): ReactNode {
  const used = (Object.entries(byProvider) as Array<[AiProviderId, number | undefined]>).filter(([, credits]) => (credits ?? 0) > 0);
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

function How(): ReactNode {
  return (
    <Disclosure summary={t.cost.how}>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-caption text-muted-foreground">
        <li>{t.cost.howCopilot}</li>
        <li>{t.cost.howBedrock}</li>
        <li>{t.cost.howAws}</li>
      </ul>
    </Disclosure>
  );
}

/** Na tela da tarefa: quanto ela já custou, e em quê. */
export function TaskCostPanel({ task }: { task: Task }): ReactNode {
  const { now } = useApp();
  const spend = task.aiSpend;
  const credits = totalCredits(spend);
  return (
    <Panel aria-labelledby="task-cost-title">
      <PanelHeader title={t.cost.taskTitle} id="task-cost-title" action={credits > 0 ? <span className="font-semibold tabular-nums">{money(credits)}</span> : null} />
      <div className="flex flex-col gap-3 px-5 pb-5">
        {spend && credits > 0 ? (
          <>
            <span className="flex flex-wrap items-center gap-2">
              <Providers byProvider={spend.byProvider} />
              <span className="text-caption text-muted-foreground">{t.cost.since(whenWas(new Date(spend.firstAt), now))}</span>
            </span>
            <Lines lines={costLines(spend.byKind)} average={false} />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{t.cost.nothingYet}</p>
        )}
        <How />
      </div>
    </Panel>
  );
}

/** Na tela dos agentes: o total, cada trabalho com a média por vez, e as tarefas que mais gastaram. */
export function CostOverviewPanel(): ReactNode {
  const { snapshot } = useApp();
  const overview = costOverview(snapshot.tasks);
  return (
    <Panel aria-labelledby="cost-title">
      <PanelHeader title={t.cost.title} id="cost-title" />
      <div className="flex flex-col gap-5 px-5 pb-5">
        {overview.counted === 0 ? (
          <p className="text-sm text-muted-foreground">{t.cost.empty}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
              <div className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">{t.cost.total}</span>
                <span className="text-[2rem] leading-none font-semibold tabular-nums">{money(overview.credits)}</span>
                <span className="text-caption text-muted-foreground">{t.cost.tasks(overview.counted)}</span>
              </div>
              <Providers byProvider={overview.byProvider} />
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <section aria-labelledby="cost-by-work" className="flex min-w-0 flex-col gap-1">
                <h3 id="cost-by-work" className="text-sm font-medium">
                  {t.cost.byWork}
                </h3>
                <Lines lines={overview.lines} average />
              </section>
              <section aria-labelledby="cost-top" className="flex min-w-0 flex-col gap-1">
                <h3 id="cost-top" className="text-sm font-medium">
                  {t.cost.topTasks}
                </h3>
                <ul className="divide-y divide-border">
                  {overview.tasks.map(({ task, credits }) => (
                    <li key={task.id} className="flex items-baseline justify-between gap-4 py-2">
                      <a href={hrefFor(taskRoute(task))} className="min-w-0 truncate text-primary hover:underline">
                        {task.title}
                      </a>
                      <span className="font-medium tabular-nums">{money(credits)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </>
        )}
        <How />
      </div>
    </Panel>
  );
}
