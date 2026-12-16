import { Bot, GitBranch, GitCommitHorizontal, MessageSquare, Terminal } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { sessionsOfTask } from '@shared/domain/vscode/sessions';
import { dayLabel } from '@shared/presentation/format/dates';
import { Button, Code, Panel, PanelHeader } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * As sessões do Copilot no VS Code ligadas a esta tarefa (pelo card citado, pela
 * branch ou porque a pessoa ligou), com os commits de cada uma. Some quando o
 * Maestro não lê as sessões.
 */

const s = t.sessions;
const SHOWN = 5;

export function TaskCodeSessions({ task }: { task: Task }): ReactNode {
  const { snapshot, open } = useApp();
  if (!snapshot.codeSessions) return null;
  const sessions = sessionsOfTask(snapshot.codeSessions, task);
  const now = new Date();
  return (
    <Panel aria-labelledby="task-sessions-title" data-testid="task-sessions">
      <PanelHeader
        title={s.taskTitle}
        id="task-sessions-title"
        action={
          <Button size="sm" variant="ghost" onClick={() => open({ kind: 'code-sessions' })}>
            {s.taskAll}
          </Button>
        }
      />
      <div className="flex flex-col gap-2 px-5 pb-5">
        {sessions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{s.taskEmpty}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {sessions.slice(0, SHOWN).map((session) => {
              const Icon = session.source === 'cli' ? Terminal : session.mode === 'agent' ? Bot : MessageSquare;
              return (
                <li key={session.id} className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0">
                  <p className="flex items-start gap-2 text-sm font-medium">
                    <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-kind-agent" />
                    <span className="min-w-0 break-words">{session.title}</span>
                  </p>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-6 text-caption text-muted-foreground">
                    <span>
                      {dayLabel(new Date(session.startedAt), now)} {s.span(session)}
                    </span>
                    <span aria-hidden>·</span>
                    <span>{s.turns(session.turns)}</span>
                    {session.branchSeen ? (
                      <span className="inline-flex items-center gap-1">
                        <GitBranch aria-hidden className="size-3" />
                        <Code>{session.branchSeen}</Code>
                      </span>
                    ) : null}
                    {session.commits.length > 0 ? (
                      <span className="inline-flex items-center gap-1">
                        <GitCommitHorizontal aria-hidden className="size-3" />
                        {s.commits(session.commits.length)}
                      </span>
                    ) : null}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
        {sessions.length > SHOWN ? (
          <button type="button" className="self-start text-caption font-medium text-primary hover:underline" onClick={() => open({ kind: 'code-sessions' })}>
            {s.more}
          </button>
        ) : null}
      </div>
    </Panel>
  );
}
