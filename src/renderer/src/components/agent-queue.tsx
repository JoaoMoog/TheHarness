import { Bug, ClipboardCheck, GitMerge, Hourglass, MessageSquareText } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useId } from 'react';
import { PARALLEL_MAX, parallelLimitOf } from '@shared/domain/ai/parallel';
import type { AgentJob, AgentJobKind } from '@shared/domain/ai/parallel';
import { timeAgo } from '@shared/presentation/format/dates';
import { taskRoute } from '@shared/contracts/routes';
import { Panel, PanelHeader, Pill, Select, cx } from '@/components/kit';
import { ModalButton } from '@/components/modal-row';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

const ICONS: Record<AgentJobKind, LucideIcon> = { review: MessageSquareText, branch: GitMerge, bug: Bug, testPlan: ClipboardCheck };

/** Uma linha da fila: o agente, a tarefa e há quanto tempo. */
function JobLine({ job, waiting }: { job: AgentJob; waiting?: boolean }): ReactNode {
  const { snapshot, now } = useApp();
  const q = t.parallel.queue;
  const Icon = ICONS[job.kind];
  const task = snapshot.tasks.find((each) => each.id === job.taskId);
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5" data-job={job.id} data-waiting={waiting || undefined}>
      <span className={cx('grid size-8 shrink-0 place-items-center rounded-full', waiting ? 'bg-muted text-muted-foreground' : 'bg-kind-agent/15 text-kind-agent')}>
        {waiting ? <Hourglass aria-hidden className="size-4" /> : <Icon aria-hidden className="size-4" />}
      </span>
      <span className="flex min-w-0 flex-1 basis-56 flex-col">
        <span className="font-medium">{q.kind[job.kind]}</span>
        {task ? (
          <a href={hrefFor(taskRoute(task))} className="truncate text-sm text-primary hover:underline">
            {task.cardId ? `#${task.cardId} ` : ''}
            {task.title}
          </a>
        ) : null}
      </span>
      <span className="text-caption text-muted-foreground">{waiting ? q.waitingSince(timeAgo(job.since, now)) : q.since(timeAgo(job.since, now))}</span>
    </li>
  );
}

/**
 * "Agentes ao mesmo tempo": as vagas (quantas em uso, de quantas), quem está
 * trabalhando e quem espera, e o limite, escolhido aqui mesmo.
 */
export function AgentQueuePanel(): ReactNode {
  const { api, snapshot, notify } = useApp();
  const q = t.parallel.queue;
  const limitId = useId();
  const limit = parallelLimitOf(snapshot.settings);
  const queue = snapshot.agentQueue;
  const running = queue?.running ?? [];
  const waiting = queue?.waiting ?? [];
  const choose = (value: number): void => {
    void api.saveSettings({ parallelAgents: value }).then(() => notify(q.saved(value)));
  };
  return (
    <Panel aria-labelledby="agent-queue-title">
      {/* 0.128.0: o painel é uma linha (as vagas num selo); quantos ao mesmo tempo e a explicação abrem no modal. */}
      <PanelHeader
        id="agent-queue-title"
        title={q.title}
        action={
          <span className="flex flex-wrap items-center justify-end gap-1.5">
            <ModalButton
              id="agent-limit"
              title={q.title}
              trigger={(show) => (
                <button type="button" onClick={show} data-agent-limit aria-label={`${q.limitLabel}: ${q.slots(running.length, limit)}`} className="cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-ring">
                  <Pill tone={running.length > 0 ? 'info' : 'neutral'}>{q.slots(running.length, limit)}</Pill>
                </button>
              )}
            >
              <p className="text-sm text-muted-foreground">{q.intro}</p>
              <div className="flex flex-col gap-1">
                <label htmlFor={limitId} className="text-sm font-medium">
                  {q.limitLabel}
                </label>
                <Select id={limitId} value={String(limit)} onChange={(event) => choose(Number(event.target.value))} aria-describedby={`${limitId}-hint`}>
                  {Array.from({ length: PARALLEL_MAX }, (_, index) => index + 1).map((count) => (
                    <option key={count} value={count}>
                      {q.options(count)}
                    </option>
                  ))}
                </Select>
              </div>
              <p id={`${limitId}-hint`} className="text-caption text-muted-foreground">
                {q.limitHint}
              </p>
              {running.length === 0 && waiting.length === 0 ? <p className="text-sm text-muted-foreground">{q.empty}</p> : null}
            </ModalButton>
            {waiting.length > 0 ? <Pill tone="warn">{q.waitingCount(waiting.length)}</Pill> : null}
          </span>
        }
      />
      {/* As vagas, desenhadas: cheia é um agente trabalhando. */}
      {/* Sem ninguém trabalhando nem esperando, as vagas vazias não dizem nada: fica só a frase. */}
      {running.length === 0 && waiting.length === 0 ? null : (
      <div className="flex gap-1.5 px-5 pb-4" aria-hidden>
        {Array.from({ length: limit }, (_, index) => (
          <span key={index} className={cx('h-2 flex-1 rounded-full', index < running.length ? 'bg-kind-agent motion-safe:animate-pulse' : 'bg-muted')} />
        ))}
      </div>
      )}
      {running.length === 0 && waiting.length === 0 ? null : (
        <div className="grid border-t border-border md:grid-cols-2 md:divide-x md:divide-border">
          <section aria-label={q.running} className="min-w-0">
            <h3 className="px-5 pt-3 text-caption text-muted-foreground">{q.running}</h3>
            <ul className="divide-y divide-border">
              {running.map((job) => (
                <JobLine key={job.id} job={job} />
              ))}
              {running.length === 0 ? <li className="px-5 py-2.5 text-sm text-muted-foreground">{q.free}</li> : null}
            </ul>
          </section>
          <section aria-label={q.waiting} className="min-w-0 border-t border-border md:border-t-0">
            <h3 className="px-5 pt-3 text-caption text-muted-foreground">{q.waiting}</h3>
            <ul className="divide-y divide-border">
              {waiting.map((job) => (
                <JobLine key={job.id} job={job} waiting />
              ))}
              {waiting.length === 0 ? <li className="px-5 py-2.5 text-sm text-muted-foreground">—</li> : null}
            </ul>
          </section>
        </div>
      )}
    </Panel>
  );
}
