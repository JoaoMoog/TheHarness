import { Bug, FileText, GitBranch, GitCommitHorizontal, GitPullRequestArrow, MessageSquareText, MessagesSquare, RefreshCw, Rocket, StickyNote } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { AUTO_AGENTS, AUTO_AGENT_ORDER, autoModeOf } from '@shared/domain/ai/autopilot';
import type { AutoAgentId, AutoMode } from '@shared/domain/ai/autopilot';
import { Panel, PanelHeader, Segmented } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const ICONS: Record<AutoAgentId, LucideIcon> = {
  bug: Bug,
  cardMessages: MessagesSquare,
  stoppedNote: StickyNote,
  branchSync: GitBranch,
  commitMessage: GitCommitHorizontal,
  prReplies: MessageSquareText,
  flaky: RefreshCw,
  testPlan: FileText,
  releasePlan: Rocket,
  driftBack: GitPullRequestArrow,
};

/** "O que os agentes fazem sozinhos": um modo por agente, guardado nos ajustes. */
export function AutopilotPanel(): ReactNode {
  const { api, snapshot } = useApp();
  const p = t.autopilot.panel;
  const choose = (id: AutoAgentId, mode: AutoMode): void => void api.saveSettings({ agents: { ...snapshot.settings.agents, [id]: mode } });
  return (
    <Panel aria-labelledby="autopilot-title">
      <PanelHeader id="autopilot-title" title={p.title} />
      <p className="px-5 text-muted-foreground">{p.intro}</p>
      <p className="px-5 pt-1 pb-3 text-caption text-muted-foreground">{p.budget}</p>
      <ul className="divide-y divide-border border-t border-border">
        {AUTO_AGENT_ORDER.map((id) => {
          const Icon = ICONS[id];
          const mode = autoModeOf(snapshot.settings, id);
          return (
            <li key={id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3" data-agent={id}>
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-primary">
                <Icon aria-hidden className="size-4" />
              </span>
              <span className="flex min-w-0 flex-1 basis-72 flex-col gap-0.5">
                <span className="font-medium">{p.names[id]}</span>
                <span className="text-sm text-muted-foreground">{p.does[id][mode]}</span>
              </span>
              <Segmented<AutoMode>
                size="sm"
                label={p.modeLabel(p.names[id])}
                value={mode}
                onChange={(next) => choose(id, next)}
                options={AUTO_AGENTS[id].modes.map((each) => ({ value: each, label: p.mode[each] }))}
              />
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
