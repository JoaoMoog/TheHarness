import { Activity, CircleCheckBig, Clock, FlaskConical, GitBranch, GitPullRequest, Rocket, Route as RouteIcon, SquareKanban, Workflow } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Pipeline, Task } from '@shared/domain/model';
import type { OwnedRun, TrailStepId, TrailStepState } from '@shared/domain/tasks/trail';
import { NOT_WORK, buildTrail, looseLinks, runKey, runNeedsOwner, trailGaps } from '@shared/domain/tasks/trail';
import { Button, Select, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * As peças pequenas do "Caminho do card" que aparecem fora do modal: o botão
 * que abre o caminho (com um ponto quando falta ligar algo), a faixa dos elos
 * soltos, o selo do card numa execução de pipeline e a pergunta "de qual card?".
 */

const c = t.trail;

export const TRAIL_ICON: Record<TrailStepId, LucideIcon> = {
  card: SquareKanban,
  code: GitBranch,
  pr: GitPullRequest,
  pipeline: Workflow,
  homolog: FlaskConical,
  release: Rocket,
  prod: Activity,
  hours: Clock,
  closed: CircleCheckBig,
};

/** A cor de cada estado: o anel e o fundo do ícone. */
export const TRAIL_TONE: Record<TrailStepState, string> = {
  done: 'border-success bg-success-soft text-success',
  now: 'border-primary bg-accent text-primary',
  problem: 'border-destructive bg-destructive-soft text-destructive',
  todo: 'border-dashed border-border-strong bg-card text-muted-foreground',
  gap: 'border-dashed border-warning bg-warning-soft text-warning',
};

/** "Caminho do card": abre o modal. Um ponto amarelo diz quantas coisas faltam ligar. */
export function TrailButton({ task, size = 'sm' }: { task: Task; size?: 'sm' | 'md' }): ReactNode {
  const { snapshot, open, now } = useApp();
  const gaps = trailGaps(buildTrail(task, snapshot, now));
  return (
    <Button
      size={size === 'sm' ? 'sm' : undefined}
      variant="ghost"
      data-testid="trail-open"
      icon={<RouteIcon aria-hidden className="size-3.5 text-kind-card" />}
      title={gaps > 0 ? `${c.openHint} · ${c.gaps(gaps)}` : c.openHint}
      onClick={() => open({ kind: 'trail', taskId: task.id })}
    >
      {c.open}
      {gaps > 0 ? (
        <span className="ml-1 inline-flex size-5 items-center justify-center rounded-full bg-warning-soft text-caption font-semibold text-warning" aria-label={c.gaps(gaps)}>
          {gaps}
        </span>
      ) : null}
    </Button>
  );
}

/**
 * Os elos soltos: branch, PR ou pipeline da pessoa sem card. Uma faixa calma em
 * Minhas tarefas que abre o modal "Isso é de qual card?". Some quando tudo foi
 * ligado, virou card ou a pessoa disse que não é trabalho.
 */
export function LooseLinksNotice({ className }: { className?: string }): ReactNode {
  const { snapshot, open } = useApp();
  const count = looseLinks(snapshot).length;
  if (count === 0) return null;
  return (
    <div role="note" className={cx('flex flex-wrap items-center gap-x-2 gap-y-1 bg-muted/60 px-4 py-2.5 text-sm', className)} data-testid="loose-links-notice">
      <GitBranch aria-hidden className="size-4 shrink-0 text-kind-card" />
      <p className="min-w-0 flex-1">
        <span className="font-medium">{c.loose.notice(count)}</span> <span className="text-muted-foreground">· {c.loose.noticeHint}</span>
      </p>
      <Button size="sm" variant="ghost" onClick={() => open({ kind: 'loose-links' })}>
        {c.loose.open}
      </Button>
    </div>
  );
}

/** O nome curto de uma tarefa numa lista de escolha: "#4521 Limite do PIX". */
export const taskOption = (task: Pick<Task, 'cardId' | 'title'>): string => `${task.cardId !== undefined ? `#${task.cardId} ` : ''}${task.title}`;

/** As tarefas que podem receber uma ligação: as abertas, as de agora primeiro. */
export function linkableTasks(tasks: readonly Task[]): Task[] {
  const order: Record<Task['stage'], number> = { doing: 0, homologation: 1, ready: 2, todo: 3, done: 4 };
  return tasks.filter((task) => !task.archivedAt && task.stage !== 'done').sort((a, b) => order[a.stage] - order[b.stage] || b.lastActivityAt.localeCompare(a.lastActivityAt));
}

/** O selo do card numa execução: "#4521", com o porquê no título. */
export function RunCardChip({ run }: { run: OwnedRun }): ReactNode {
  const { snapshot } = useApp();
  const task = run.taskId ? snapshot.tasks.find((each) => each.id === run.taskId) : undefined;
  if (!task) return null;
  return (
    <span
      className="inline-flex max-w-[14rem] items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-caption font-medium"
      title={`${taskOption(task)}${run.linkedBy ? ` · ${c.linkedBy[run.linkedBy]}` : ''}`}
      data-testid="run-card-chip"
    >
      <SquareKanban aria-hidden className="size-3 shrink-0 text-kind-card" />
      <span className="truncate">{task.cardId !== undefined ? `#${task.cardId}` : task.title}</span>
    </span>
  );
}

/**
 * "De qual card?": uma execução do Azure sem dono, numa branch que não é de
 * ambiente. Escolher liga só esta execução; "Não é trabalho" tira da pergunta.
 */
export function RunOwnerPicker({ run, pipeline }: { run: OwnedRun; pipeline: Pick<Pipeline, 'name'> }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const [busy, setBusy] = useState(false);
  if (run.azureRunId === undefined || !runNeedsOwner(run, snapshot)) return null;
  const tasks = linkableTasks(snapshot.tasks);
  const first = run.candidates?.length ? tasks.filter((task) => run.candidates!.includes(task.id)) : [];
  const rest = tasks.filter((task) => !first.includes(task));
  async function pick(value: string): Promise<void> {
    if (!value) return;
    setBusy(true);
    try {
      await api.decideTrailLink(runKey(run.azureRunId!), value);
      const task = snapshot.tasks.find((each) => each.id === value);
      notify(value === NOT_WORK ? c.loose.ignored : c.loose.linked(task ? taskOption(task) : value));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Select
      aria-label={c.run.whoseLabel(pipeline.name)}
      value=""
      disabled={busy}
      onChange={(event) => void pick(event.target.value)}
      wrapperClassName="w-auto"
      className="h-7 border-dashed border-warning py-0 text-caption"
      data-testid="run-owner"
    >
      <option value="">{c.run.whose}</option>
      {first.length > 0 ? (
        <optgroup label={c.run.suggested}>
          {first.map((task) => (
            <option key={task.id} value={task.id}>
              {taskOption(task)}
            </option>
          ))}
        </optgroup>
      ) : null}
      {rest.map((task) => (
        <option key={task.id} value={task.id}>
          {taskOption(task)}
        </option>
      ))}
      <option value={NOT_WORK}>{c.loose.notWork}</option>
    </Select>
  );
}
