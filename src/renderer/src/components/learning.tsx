import { Bug, Check, X } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { FLOW_KIND, taskJourney } from '@shared/domain/tasks/flow-time';
import type { FlowKind, FlowStep } from '@shared/domain/tasks/flow-time';
import { confirmedOrigin, isBug, originGuesses } from '@shared/domain/tasks/bug-origin';
import type { OriginGuess } from '@shared/domain/tasks/bug-origin';
import { workTime } from '@shared/presentation/textos-learning';
import { taskRoute } from '@shared/contracts/routes';
import { dayAndTime } from '@shared/presentation/format/dates';
import { Button, Panel, PanelHeader, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * As peças de "Aprender" que aparecem fora da tela dela: o número grande, a
 * barra das etapas, o caminho de uma tarefa e a origem de um bug.
 */

/** A cor de cada tipo de tempo: trabalho, espera e máquina (a espera sempre no tom de atenção). */
export const KIND_BAR: Record<Exclude<FlowKind, 'backlog' | 'done'>, string> = {
  work: 'bg-primary',
  wait: 'bg-warning',
  machine: 'bg-muted-foreground/50',
};

export const kindOf = (step: FlowStep): Exclude<FlowKind, 'backlog' | 'done'> => {
  const kind = FLOW_KIND[step];
  return kind === 'backlog' || kind === 'done' ? 'wait' : kind;
};

/** As horas do dia de trabalho dos Ajustes, para falar em "dias úteis". */
export function useHoursPerDay(): number {
  const { snapshot } = useApp();
  const [sh = 9, sm = 0] = snapshot.settings.workday.start.split(':').map(Number);
  const [eh = 18, em = 0] = snapshot.settings.workday.end.split(':').map(Number);
  const hours = (eh * 60 + em - (sh * 60 + sm)) / 60;
  return hours > 0 ? hours : 8;
}

/** A legenda das cores: trabalho, espera e pipeline. */
export function KindLegend(): ReactNode {
  const f = t.learning.flow;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground">
      {(['work', 'wait', 'machine'] as const).map((kind) => (
        <li key={kind} className="inline-flex items-center gap-1.5">
          <span aria-hidden className={cx('inline-block size-2.5 rounded-sm', KIND_BAR[kind])} />
          {f.kind[kind]}
        </li>
      ))}
    </ul>
  );
}

const taskHref = (task: Pick<Task, 'id' | 'cardId'>): string => hrefFor(taskRoute(task));

/** Um link para a tarefa, com o número do card quando há. */
export function TaskLink({ task, className }: { task: Pick<Task, 'id' | 'cardId' | 'title'>; className?: string }): ReactNode {
  return (
    <a href={taskHref(task)} className={cx('min-w-0 font-medium underline-offset-2 hover:underline [overflow-wrap:anywhere]', className)}>
      {task.cardId ? <span className="mr-1 font-mono text-caption text-muted-foreground">#{task.cardId}</span> : null}
      {task.title}
    </a>
  );
}

/* ------------------------------------------------- na tela da tarefa */

/** "Onde esta tarefa esperou": cada etapa por que ela passou, com as horas úteis, numa barra. */
export function TaskJourneyPanel({ task }: { task: Task }): ReactNode {
  const { snapshot, now } = useApp();
  const l = t.learning;
  const perDay = useHoursPerDay();
  const headingId = useId();
  const journey = useMemo(() => taskJourney(snapshot, task.id, now), [snapshot, task.id, now]);
  const total = journey.reduce((sum, piece) => sum + piece.hours, 0);
  // Uma tarefa que acabou de chegar ainda não tem caminho para mostrar.
  if (total < 0.1) return null;
  const of = (kind: 'work' | 'wait') => journey.filter((piece) => piece.step !== 'queue' && kindOf(piece.step) === kind).reduce((sum, piece) => sum + piece.hours, 0);
  return (
    <Panel aria-labelledby={headingId}>
      <PanelHeader id={headingId} title={l.task.journeyTitle} />
      <div className="flex flex-col gap-3 px-5 pb-5">
        <>
          <p className="text-sm">{l.task.journeyTotal(workTime(of('work'), perDay), workTime(of('wait'), perDay))}</p>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
            {journey.map((piece, index) =>
              piece.hours > 0 ? (
                <span
                  key={index}
                  className={cx('h-full', piece.step === 'queue' ? 'bg-border-strong' : KIND_BAR[kindOf(piece.step)])}
                  style={{ width: `${(piece.hours / total) * 100}%` }}
                />
              ) : null,
            )}
          </div>
          <ol className="flex flex-col gap-1.5 text-sm">
            {journey.map((piece, index) => (
              <li key={index} className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="inline-flex min-w-0 items-center gap-2">
                  <span aria-hidden className={cx('inline-block size-2.5 shrink-0 rounded-sm', piece.step === 'queue' ? 'bg-border-strong' : KIND_BAR[kindOf(piece.step)])} />
                  {l.flow.step[piece.step]}
                </span>
                <span className="text-caption tabular-nums text-muted-foreground">
                  {workTime(piece.hours, perDay)} · {dayAndTime(piece.from, now)}
                  {piece.to ? '' : ` → ${l.task.now}`}
                </span>
              </li>
            ))}
          </ol>
          <KindLegend />
        </>
      </div>
    </Panel>
  );
}

/** Uma origem provável de um bug, com "É dessa entrega" e "Não é". */
export function OriginGuessRow({ bug, guess, compact = false }: { bug: Task; guess: OriginGuess; compact?: boolean }): ReactNode {
  const { api, notify } = useApp();
  const r = t.learning.rework;
  const [busy, setBusy] = useState<'confirmed' | 'dismissed' | null>(null);
  const judge = async (verdict: 'confirmed' | 'dismissed') => {
    setBusy(verdict);
    try {
      await api.judgeBugOrigin(bug.id, guess.task.id, verdict);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="flex flex-col gap-2 rounded-md border border-border bg-background/40 px-3 py-2.5">
      {compact ? null : <TaskLink task={bug} />}
      <span className="text-sm">
        {compact ? null : <Bug aria-hidden className="mr-1 inline size-3.5 align-[-2px] text-muted-foreground" />}
        {r.mayCome} <TaskLink task={guess.task} />
      </span>
      <span className="text-caption text-muted-foreground">{r.why(guess.days, guess.words, guess.sameRepository)}</span>
      <div className="flex flex-wrap gap-2">
        {/* Um só botão principal por tela: o do próximo passo da tarefa. Este é uma resposta, não o caminho. */}
        <Button
          size="sm"
          variant="secondary"
          icon={<Check aria-hidden className="size-4" />}
          busy={busy === 'confirmed'}
          disabled={busy !== null}
          onClick={() => void judge('confirmed')}
        >
          {r.confirm}
        </Button>
        <Button size="sm" variant="ghost" icon={<X aria-hidden className="size-4" />} busy={busy === 'dismissed'} disabled={busy !== null} onClick={() => void judge('dismissed')}>
          {r.dismiss}
        </Button>
      </div>
    </div>
  );
}

/**
 * Na tarefa de um bug: de que entrega ele pode ter vindo (para confirmar), ou
 * a que foi confirmada. Numa entrega: os bugs ligados a ela. Some quando não
 * há nada a dizer.
 */
export function BugOriginPanel({ task }: { task: Task }): ReactNode {
  const { snapshot, api } = useApp();
  const l = t.learning;
  const headingId = useId();
  const confirmed = confirmedOrigin(task);
  const guesses = useMemo(() => (isBug(task) && !confirmed ? originGuesses(task, snapshot) : []), [task, confirmed, snapshot]);
  const returned = useMemo(() => snapshot.tasks.filter((each) => confirmedOrigin(each)?.taskId === task.id), [snapshot.tasks, task.id]);
  const origin = confirmed ? snapshot.tasks.find((each) => each.id === confirmed.taskId) : undefined;

  if (confirmed) {
    return (
      <Panel aria-labelledby={headingId}>
        <PanelHeader id={headingId} title={l.task.originTitle} />
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-5 text-sm">
          <span className="min-w-0">
            {l.rework.confirmed} {origin ? <TaskLink task={origin} /> : <strong>{confirmed.title}</strong>}
          </span>
          <Button size="sm" variant="ghost" onClick={() => void api.judgeBugOrigin(task.id, confirmed.taskId, null)}>
            {l.rework.undo}
          </Button>
        </div>
      </Panel>
    );
  }
  if (guesses.length > 0) {
    return (
      <Panel aria-labelledby={headingId}>
        <PanelHeader id={headingId} title={l.task.originTitle} />
        <div className="flex flex-col gap-2 px-5 pb-5">
          <p className="text-sm text-muted-foreground">{l.task.originIntro}</p>
          {guesses.map((guess) => (
            <OriginGuessRow key={guess.task.id} bug={task} guess={guess} compact />
          ))}
        </div>
      </Panel>
    );
  }
  if (returned.length > 0) {
    return (
      <Panel aria-labelledby={headingId}>
        <PanelHeader id={headingId} title={l.task.returnedTitle} />
        <div className="flex flex-col gap-2 px-5 pb-5 text-sm">
          <p>{l.task.returned(returned.length)}</p>
          <ul className="flex flex-col gap-1">
            {returned.map((bug) => (
              <li key={bug.id} className="inline-flex items-center gap-1.5">
                <Bug aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                <TaskLink task={bug} />
              </li>
            ))}
          </ul>
        </div>
      </Panel>
    );
  }
  return null;
}
