import { CalendarClock } from 'lucide-react';
import type { ReactNode } from 'react';
import { ENVIRONMENT_ORDER } from '@shared/domain';
import type { EnvironmentId, PromotionStatus, Task } from '@shared/domain';
import { dayAndTime } from '@shared/format/dates';
import { upcomingPromotions } from '@shared/rules/overview';
import { nextAction, routeOptionsOf } from '@shared/rules/route';
import { taskRoute } from '@shared/routes';
import { Button, Code, EmptyNote, Panel, PanelHeader, Pill, ScreenHeader } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { useApp, useSystemFilter } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';
import { Table, TableBody, TableHeader, TableRow } from '@/components/ui/table';

const STATUS_TONE: Record<PromotionStatus, Tone> = {
  'not-started': 'neutral',
  scheduled: 'neutral',
  'pr-open': 'warn',
  'waiting-pipeline': 'warn',
  'pipeline-running': 'info',
  'pipeline-failed': 'danger',
  live: 'ok',
};

/** Como uma tarefa aparece num ambiente. */
function Cell({ task, environment, now }: { task: Task; environment: EnvironmentId; now: Date }): ReactNode {
  const promotion = task.promotions[environment];

  if (promotion.status === 'not-started') {
    return (
      <span className="text-muted-foreground">
        <span aria-hidden>—</span>
        <span className="sr-only">{t.promotionStatus['not-started']}</span>
      </span>
    );
  }
  if (promotion.status === 'scheduled' && promotion.scheduledFor) {
    return (
      <Pill tone="neutral" icon={<CalendarClock aria-hidden className="size-3.5 text-muted-foreground" />}>
        {dayAndTime(promotion.scheduledFor, now)}
      </Pill>
    );
  }

  const client =
    environment === 'hml' && promotion.status === 'live'
      ? { waiting: t.promotions.clientTesting, approved: t.promotions.clientApproved, rejected: t.promotions.clientRejected, 'not-sent': null }[
          task.clientValidation
        ]
      : null;

  return (
    <span className="flex flex-col items-start gap-1">
      <Pill tone={STATUS_TONE[promotion.status]}>{t.promotionStatus[promotion.status]}</Pill>
      {client ? <span className="text-caption text-muted-foreground">{client}</span> : null}
    </span>
  );
}

function Agenda(): ReactNode {
  const { snapshot, now, systemId, open } = useApp();
  const upcoming = upcomingPromotions(snapshot, systemId);
  return (
    <Panel>
      <PanelHeader title={t.promotions.agenda} />
      {upcoming.length === 0 ? (
        <EmptyNote>{t.promotions.agendaEmpty}</EmptyNote>
      ) : (
        <ul className="divide-y divide-border pb-2">
          {upcoming.map((item) => {
            const task = snapshot.tasks.find((candidate) => candidate.id === item.taskId);
            if (!task) return null;
            return (
              <li key={`${item.taskId}-${item.environment}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                <span className="w-[6.5rem] shrink-0 text-sm font-semibold">{dayAndTime(item.at, now)}</span>
                <a href={hrefFor(taskRoute(task))} className="group flex min-w-0 flex-1 basis-56 flex-col">
                  <span className="truncate font-medium group-hover:underline">{task.title}</span>
                  <span className="text-sm text-muted-foreground">→ {t.environment[item.environment]}</span>
                </a>
                <Button size="sm" onClick={() => open({ kind: 'promote', taskId: task.id, environment: item.environment })}>
                  {t.promotions.promoteNow}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function Board(): ReactNode {
  const { snapshot, now, open, features } = useApp();
  const inSystem = useSystemFilter();
  const route = routeOptionsOf(features, snapshot.isSampleData);
  const tasks = snapshot.tasks.filter((task) => inSystem(task.systemId) && task.stage !== 'todo' && task.stage !== 'done');
  const headingId = 'promotions-table';

  return (
    <Panel>
      <PanelHeader title={t.promotions.table} id={headingId} />
      {tasks.length === 0 ? (
        <EmptyNote>{t.promotions.empty}</EmptyNote>
      ) : (
        // Uma tabela larga rola dentro da própria moldura; a página nunca rola para o lado.
        <div tabIndex={0} role="region" aria-labelledby={headingId} className="relative overflow-x-auto pb-2">
          <Table className="min-w-[46rem] text-left">
            <TableHeader>
              <TableRow className="text-caption text-muted-foreground hover:bg-transparent">
                <th scope="col" className="px-5 py-2.5 font-medium">
                  {t.promotions.task}
                </th>
                {ENVIRONMENT_ORDER.map((environment) => (
                  <th key={environment} scope="col" className="px-3 py-2.5 font-medium">
                    {t.environment[environment]}
                  </th>
                ))}
                <td className="px-5 py-2.5" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {tasks.map((task) => {
                const action = nextAction(task, route);
                return (
                  <TableRow key={task.id} className="align-top">
                    <th scope="row" className="px-5 py-3.5 font-normal">
                      <a href={hrefFor(taskRoute(task))} className="group flex flex-col gap-0.5">
                        <span className="font-medium group-hover:underline">{task.title}</span>
                        {task.cardId === undefined ? null : <Code className="text-muted-foreground">{task.cardId}</Code>}
                      </a>
                    </th>
                    {ENVIRONMENT_ORDER.map((environment) => (
                      <td key={environment} className="px-3 py-3.5">
                        <Cell task={task} environment={environment} now={now} />
                      </td>
                    ))}
                    <td className="px-5 py-3 text-right">
                      {action.kind === 'promote' ? (
                        <Button
                          size="sm"
                          onClick={() => open({ kind: 'promote', taskId: task.id, environment: action.environment })}
                        >
                          {t.tasks.action.promote(t.environment[action.environment])}
                        </Button>
                      ) : null}
                    </td>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </Panel>
  );
}

export function PromotionsScreen(): ReactNode {
  return (
    <>
      <ScreenHeader title={t.promotions.title} intro={t.promotions.intro} />
      <Agenda />
      <Board />
    </>
  );
}
