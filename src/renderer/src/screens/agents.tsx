import { CompareButton } from '@/components/compare-models';
import { BookSearch, ClipboardCheck, CloudCog, Database, FileSearch, FlaskConical, History, ListChecks, PenLine, Pencil, ScanSearch, ShieldCheck, SlidersHorizontal, Workflow, Wrench } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AgentId } from '@shared/domain/model';
import { activityOf } from '@shared/domain/ai/agents';
import { IMPLEMENTED } from '@shared/domain/connections/features';
import type { FeatureId } from '@shared/domain/connections/features';
import { timeAgo } from '@shared/presentation/format/dates';
import { taskRoute } from '@shared/contracts/routes';
import { Button, Panel, PanelHeader, Pill, ScreenHeader } from '@/components/kit';
import { isCustomGuide, rulesOf, agentGuideOf } from '@shared/domain/ai/agent-guides';
import { LiveAgentsPanel } from '@/components/agent-live';
import { AgentQueuePanel } from '@/components/agent-queue';
import { FlowsPanel } from '@/components/flow-editor';
import { AgentModelLine, ModelsPanel } from '@/components/agent-model';
import { Mascot } from '@/components/mascot';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { HelpTip } from '@/components/help';
import { t } from '@/textos';
import { CostSummaryLine } from '@/components/task-cost';
import { AutopilotPanel } from '@/components/autopilot-panel';
import { ScreenTabPanel, ScreenTabs } from '@/components/screen-tabs';
import { useRemembered } from '@/lib/remembered';

/** Os agentes, na ordem em que trabalham numa tarefa, e o recurso de que cada um depende. */
const AGENTS: ReadonlyArray<{ id: AgentId; icon: LucideIcon; feature: FeatureId }> = [
  { id: 'organizer', icon: ListChecks, feature: 'organize' },
  { id: 'prevalidator', icon: FileSearch, feature: 'prevalidate' },
  { id: 'reproducer', icon: FlaskConical, feature: 'prevalidate' },
  { id: 'fixer', icon: Wrench, feature: 'fix' },
  { id: 'tester', icon: ClipboardCheck, feature: 'prevalidate' },
  { id: 'analyst', icon: Database, feature: 'prevalidate' },
  { id: 'cloudformation', icon: CloudCog, feature: 'prevalidate' },
  { id: 'code-reviewer', icon: ScanSearch, feature: 'review' },
  { id: 'release-reviewer', icon: ShieldCheck, feature: 'release' },
  { id: 'pipeline-explainer', icon: Workflow, feature: 'pipelines' },
  { id: 'writer', icon: PenLine, feature: 'writer' },
  { id: 'helper', icon: BookSearch, feature: 'prevalidate' },
];

function Team(): ReactNode {
  const { snapshot, open } = useApp();
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {AGENTS.map(({ id, feature }) => (
        <li key={id} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-5">
          <span className="flex items-start justify-between gap-2">
            <Mascot id={id} size="lg" />
            <span className="flex flex-wrap items-center justify-end gap-1.5">
              {isCustomGuide(snapshot.settings, id) ? <Pill tone="info">{t.flows.guide.custom}</Pill> : null}
              {IMPLEMENTED[feature] ? null : <Pill tone="neutral">{t.agents.soon}</Pill>}
            </span>
          </span>
          <h2 className="flex flex-wrap items-baseline gap-x-2 text-base font-semibold">
            {t.mascots.names[id]}
            <span className="text-sm font-normal text-muted-foreground">{t.agents.names[id]}</span>
          </h2>
          <p className="flex-1 text-muted-foreground">{t.agents.does[id]}</p>
          <p className="text-caption">
            <span className="text-muted-foreground">{t.agents.whereToUse}: </span>
            {t.agents.where[id]}
          </p>
          <AgentModelLine agent={id} />
          <span className="flex items-center justify-between gap-2 border-t border-border pt-3">
            <span className="text-caption text-muted-foreground">
              {t.flows.guide.rules(rulesOf(agentGuideOf(snapshot.settings, id).does).length + rulesOf(agentGuideOf(snapshot.settings, id).avoid).length)}
            </span>
            <span className="flex flex-wrap items-center justify-end gap-1.5">
              <CompareButton agent={id} />
              <Button size="sm" icon={<Pencil aria-hidden className="size-4" />} aria-label={t.flows.guide.edit(t.agents.names[id])} onClick={() => open({ kind: 'agent-guide', agent: id })}>
                {t.flows.guide.editShort}
              </Button>
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function Activity(): ReactNode {
  const { snapshot, now } = useApp();
  const activities = activityOf(snapshot);
  return (
    <Panel>
      <PanelHeader title={t.agents.activity} />
      {activities.length === 0 ? <p className="px-5 pb-5 text-sm text-muted-foreground">{t.agents.noActivity}</p> : null}
      <ul className="divide-y divide-border pb-2">
        {activities.map((activity) => {
          const task = snapshot.tasks.find((candidate) => candidate.id === activity.taskId);
          return (
            <li key={activity.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-5 py-3">
              <span className="w-40 shrink-0 font-medium">{t.agents.names[activity.agentId]}</span>
              <span className="flex min-w-0 flex-1 basis-64 flex-col gap-0.5">
                <span>{activity.summary}</span>
                <span className="text-caption text-muted-foreground">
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
  const { open, snapshot } = useApp();
  return (
    <>
      <ScreenHeader
        title={t.agents.title}
        help={<HelpTip topic="agents" />}
        intro={t.agents.intro}
        actions={
          <>
            {/* Tudo o que os agentes fizeram sozinhos, com "Desfazer": a outra aba da caixa de avisos. */}
            <Button icon={<History aria-hidden className="size-4" />} onClick={() => open({ kind: 'alerts', tab: 'done' })}>
              {t.done.title}
            </Button>
            <Button icon={<SlidersHorizontal aria-hidden className="size-4" />} onClick={() => open({ kind: 'agent-guide', agent: 'base' })}>
              {t.flows.guide.baseButton}
              {isCustomGuide(snapshot.settings) ? <span className="sr-only"> ({t.flows.guide.custom})</span> : null}
            </Button>
          </>
        }
      />
      <CostSummaryLine />
      <AgentTabs />
    </>
  );
}

type AgentsTab = 'now' | 'flows' | 'team' | 'alone';
const AGENTS_TABS: readonly AgentsTab[] = ['now', 'flows', 'team', 'alone'];

/**
 * A tela de Agentes em abas curtas, em vez de uma página só: Agora (quem está
 * trabalhando e o que fizeram), Fluxos, Agentes e modelos, O que fazem
 * sozinhos. A aba aberta fica lembrada. Os Gastos foram para Custos (0.29.0):
 * aqui fica só o resumo do mês, com o link.
 */
function AgentTabs(): ReactNode {
  const { snapshot } = useApp();
  const [tab, setTab] = useRemembered('agentes-aba', AGENTS_TABS);
  const o = t.organize.agents;
  const working = snapshot.tasks.filter((task) => task.flowRun?.status === 'running' || task.flowRun?.status === 'waiting').length + (snapshot.agentQueue?.running.length ?? 0);
  return (
    <ScreenTabs
      label={o.label}
      value={tab}
      onChange={setTab}
      tabs={[
        { value: 'now', label: o.now, badge: working > 0 ? working : undefined, badgeLabel: o.working(working) },
        { value: 'flows', label: o.flows },
        { value: 'team', label: o.team },
        { value: 'alone', label: o.alone },
      ]}
    >
      <ScreenTabPanel value="now">
        <AgentQueuePanel />
        <LiveAgentsPanel />
        <Activity />
      </ScreenTabPanel>
      <ScreenTabPanel value="flows">
        <FlowsPanel />
      </ScreenTabPanel>
      <ScreenTabPanel value="team">
        <Team />
        <ModelsPanel />
      </ScreenTabPanel>
      <ScreenTabPanel value="alone">
        <AutopilotPanel />
      </ScreenTabPanel>
    </ScreenTabs>
  );
}
