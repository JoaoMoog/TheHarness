import { ListChecks, PenLine, ScanSearch, ShieldCheck, Workflow } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AgentId } from '@shared/domain';
import { timeAgo } from '@shared/format/dates';
import { taskRoute } from '@shared/routes';
import { Panel, PanelHeader, Pill, ScreenHeader } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

const AGENTS: ReadonlyArray<{ id: AgentId; icon: LucideIcon }> = [
  { id: 'organizer', icon: ListChecks },
  { id: 'code-reviewer', icon: ScanSearch },
  { id: 'release-reviewer', icon: ShieldCheck },
  { id: 'pipeline-explainer', icon: Workflow },
  { id: 'writer', icon: PenLine },
];

function Usage(): ReactNode {
  const { snapshot } = useApp();
  const { used, allowance } = snapshot.aiUsage;
  const share = Math.min(100, Math.round((used / allowance) * 100));
  return (
    <Panel className="flex flex-wrap items-center gap-x-10 gap-y-4 p-5">
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="text-sm text-muted-foreground">{t.agents.usage}</h2>
        <p className="text-[2rem] leading-none font-semibold">{t.agents.usageValue(used, allowance)}</p>
      </div>
      <div className="flex min-w-0 flex-1 basis-64 flex-col gap-2">
        <div
          className="meter"
          role="meter"
          aria-label={t.agents.usage}
          aria-valuemin={0}
          aria-valuemax={allowance}
          aria-valuenow={used}
          aria-valuetext={t.agents.usageValue(used, allowance)}
        >
          <span style={{ inlineSize: `${share}%` }} />
        </div>
        <p className="text-[0.8125rem] text-muted-foreground">{t.agents.usageNote}</p>
      </div>
    </Panel>
  );
}

function Team(): ReactNode {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {AGENTS.map(({ id, icon: Icon }) => (
        <li key={id} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5">
          <span className="grid size-10 place-items-center rounded-xl bg-accent text-accent-foreground">
            <Icon aria-hidden className="size-5" />
          </span>
          <h2 className="text-base font-semibold">{t.agents.names[id]}</h2>
          <p className="flex-1 text-muted-foreground">{t.agents.does[id]}</p>
          <p className="text-[0.8125rem]">
            <span className="text-muted-foreground">{t.agents.whereToUse}: </span>
            {t.agents.where[id]}
          </p>
        </li>
      ))}
    </ul>
  );
}

function Activity(): ReactNode {
  const { snapshot, now } = useApp();
  return (
    <Panel>
      <PanelHeader title={t.agents.activity} />
      <ul className="divide-y divide-border pb-2">
        {snapshot.agentActivity.map((activity) => {
          const task = snapshot.tasks.find((candidate) => candidate.id === activity.taskId);
          return (
            <li key={activity.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-5 py-3">
              <span className="w-40 shrink-0 font-medium">{t.agents.names[activity.agentId]}</span>
              <span className="flex min-w-0 flex-1 basis-64 flex-col gap-0.5">
                <span>{activity.summary}</span>
                <span className="text-[0.8125rem] text-muted-foreground">
                  {timeAgo(activity.at, now)}
                  {task ? (
                    <>
                      {' · '}
                      <a href={hrefFor(taskRoute(task))} className="text-primary hover:underline">
                        {task.title}
                      </a>
                    </>
                  ) : null}
                </span>
              </span>
              {activity.outcome === 'attention' ? <Pill tone="warn">{t.agents.attention}</Pill> : null}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

export function AgentsScreen(): ReactNode {
  return (
    <>
      <ScreenHeader title={t.agents.title} intro={t.agents.intro} />
      <Usage />
      <Team />
      <Activity />
    </>
  );
}
