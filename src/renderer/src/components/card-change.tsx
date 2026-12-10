import { Check, LoaderCircle, Sparkles } from 'lucide-react';
import { useEffect } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { cardChangeOf } from '@shared/domain/tasks/card-change';
import { parseLocalDate } from '@shared/kernel/time';
import { timeAgo, whenWas } from '@shared/presentation/format/dates';
import { Button, Disclosure, Pill } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * "O card mudou": alguém mexeu no card no Azure desde que a pessoa viu. Na
 * tarefa, o que mudou (critérios que entraram e saíram, prazo, descrição) e o
 * que a IA diz disso; no quadro, uma etiqueta. Fica até a pessoa dizer "Entendi".
 */

/** A etiqueta do quadro: o card desta tarefa mudou e a pessoa ainda não viu. */
export function CardChangedPill({ task }: { task: Task }): ReactNode {
  if (!cardChangeOf(task)) return null;
  return <Pill tone="warn">{t.cardChange.pill}</Pill>;
}

const day = (iso: string | undefined, now: Date): string => (iso ? whenWas(parseLocalDate(iso), now) : t.cardChange.noDue);

export function CardChangePanel({ task }: { task: Task }): ReactNode {
  const { api, features, now } = useApp();
  const diff = cardChangeOf(task);
  const change = task.cardChange;
  const c = t.cardChange;
  const waiting = Boolean(diff && change && !change.ai && features.ai);
  // Aberta a tarefa, a IA lê a mudança sozinha (quando está ligada e ainda não leu).
  useEffect(() => {
    if (waiting) void api.refreshNews(null);
  }, [api, waiting, task.id]);
  if (!diff || !change) return null;

  const ai = change.ai;
  return (
    <section aria-labelledby={`card-change-${task.id}`} className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-warning-soft/40 px-5 py-4">
      <header className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 id={`card-change-${task.id}`} className="font-heading text-base font-semibold">
            {c.title}
          </h2>
          <p className="text-sm text-muted-foreground">{c.when(timeAgo(change.at, now))}</p>
        </div>
        <Button size="sm" variant="primary" icon={<Check aria-hidden className="size-4" />} aria-label={c.okNamed(task.title)} onClick={() => void api.seenCardChange(task.id)}>
          {c.ok}
        </Button>
      </header>

      <div aria-live="polite">
        {ai?.status === 'running' ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle aria-hidden className="size-4 animate-spin" />
            {c.reading}
          </p>
        ) : ai?.status === 'done' && ai.summary ? (
          <div className="flex items-start gap-2.5 rounded-md bg-card px-3.5 py-2.5">
            <Sparkles aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
            <div className="flex flex-col gap-1 text-sm">
              <p>{ai.summary}</p>
              {ai.action ? (
                <p>
                  <span className="font-medium">{c.whatToDo}: </span>
                  {ai.action}
                </p>
              ) : null}
            </div>
          </div>
        ) : ai?.status === 'failed' && ai.problem ? (
          <p className="text-sm text-muted-foreground">{ai.problem}</p>
        ) : null}
      </div>

      <ul className="flex flex-col gap-2 text-sm">
        {diff.added.length > 0 ? (
          <li>
            <span className="font-medium">{c.added}</span>
            <ul className="mt-1 flex flex-col gap-1">
              {diff.added.map((line) => (
                <li key={`+${line}`} className="rounded bg-success-soft px-2 py-1">
                  + {line}
                </li>
              ))}
            </ul>
          </li>
        ) : null}
        {diff.removed.length > 0 ? (
          <li>
            <span className="font-medium">{c.removed}</span>
            <ul className="mt-1 flex flex-col gap-1">
              {diff.removed.map((line) => (
                <li key={`-${line}`} className="rounded bg-destructive-soft px-2 py-1 line-through decoration-muted-foreground">
                  − {line}
                </li>
              ))}
            </ul>
          </li>
        ) : null}
        {diff.dueOn ? <li>{c.due(day(diff.dueOn.from, now), day(diff.dueOn.to, now))}</li> : null}
        {diff.priority ? <li>{c.priority(c.priorities[diff.priority.from], c.priorities[diff.priority.to])}</li> : null}
        {diff.state ? <li>{c.state(diff.state.from, diff.state.to)}</li> : null}
        {diff.title ? (
          <li>
            <span className="font-medium">{c.titleChanged}: </span>
            <span className="text-muted-foreground line-through">{diff.title.from}</span> → {diff.title.to}
          </li>
        ) : null}
      </ul>
      {diff.summary ? (
        <Disclosure summary={c.description}>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="flex flex-col gap-1">
              <span className="text-caption font-medium text-muted-foreground">{c.before}</span>
              <p className="whitespace-pre-line rounded bg-card px-3 py-2">{diff.summary.from || '—'}</p>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-caption font-medium text-muted-foreground">{c.after}</span>
              <p className="whitespace-pre-line rounded bg-card px-3 py-2">{diff.summary.to || '—'}</p>
            </div>
          </div>
        </Disclosure>
      ) : null}
    </section>
  );
}
