import { BellOff, CalendarCheck2, CalendarX2, Check, Focus, Play, Square } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { FOCUS_CHOICES, countByKind, focusArrivals, focusMinutesLeft, focusModeOn } from '@shared/domain/control/focus-mode';
import type { FocusArrival, FocusArrivalKind } from '@shared/domain/control/focus-mode';
import { workTasks } from '@shared/domain/tasks/card-tree';
import { pageOf } from '@shared/kernel/page';
import { clock, timeAgo } from '@shared/presentation/format/dates';
import { Button, Panel, Select, cx } from '@/components/kit';
import { Pager } from '@/components/pager';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * O modo foco na tela: o botão "Foco por 1h" (com a duração ao lado), a Sala
 * só com a tarefa atual enquanto ele vale, o selo "Foco até 15:30" no topo
 * do app e, no fim, "Enquanto você estava em foco" com o que chegou.
 */

const m = t.focusMode;

/** Se o modo foco vale agora, revisto a cada minuto junto com o relógio do app. */
export function useFocusMode(): { on: boolean; until?: Date; left: number } {
  const { snapshot, now } = useApp();
  const on = focusModeOn(snapshot, now);
  return on && snapshot.focusMode ? { on, until: new Date(snapshot.focusMode.until), left: focusMinutesLeft(snapshot, now) } : { on: false, left: 0 };
}

/** Liga o foco pela duração mais curta, ou termina o que está valendo: o atalho F. */
export function useToggleFocus(): () => void {
  const { api, notify } = useApp();
  const focus = useFocusMode();
  return () => {
    if (focus.on) {
      void api.endFocusMode().then(() => notify(m.ended));
      return;
    }
    void api.startFocusMode(FOCUS_CHOICES[0]).then(() => {
      const until = api.getSnapshot().focusMode?.until;
      if (until) notify(m.started(clock(new Date(until))));
    });
  };
}

/** "Foco por 1h", com a duração escolhida ao lado. Enquanto o foco vale, vira "Terminar foco". */
export function FocusModeButton(): ReactNode {
  const { api, notify } = useApp();
  const focus = useFocusMode();
  const [minutes, setMinutes] = useState<number>(FOCUS_CHOICES[0]);
  const id = useId();
  if (focus.on) {
    return (
      <Button icon={<Square aria-hidden className="size-4" />} onClick={() => void api.endFocusMode().then(() => notify(m.ended))}>
        {m.end}
      </Button>
    );
  }
  const label = m.minutes(minutes);
  return (
    <span role="group" aria-label={m.startFor(label)} className="inline-flex items-stretch">
      <Button
        icon={<Focus aria-hidden className="size-4" />}
        title={m.startHint}
        className="rounded-r-none"
        onClick={() =>
          void api.startFocusMode(minutes).then(() => {
            const until = api.getSnapshot().focusMode?.until;
            if (until) notify(m.started(clock(new Date(until))));
          })
        }
      >
        {m.startFor(label)}
      </Button>
      <label htmlFor={id} className="sr-only">
        {m.choose}
      </label>
      <Select
        id={id}
        value={String(minutes)}
        onChange={(event) => setMinutes(Number(event.target.value))}
        wrapperClassName="-ml-px w-[5.5rem]"
        className="h-9 rounded-l-none"
      >
        {[...FOCUS_CHOICES].sort((a, b) => a - b).map((choice) => (
          <option key={choice} value={choice}>
            {m.minutes(choice)}
          </option>
        ))}
      </Select>
    </span>
  );
}

/** No topo do app, em qualquer tela: "Foco até 15:30". */
export function FocusModeBadge(): ReactNode {
  const focus = useFocusMode();
  if (!focus.on || !focus.until) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-kind-agent/50 bg-kind-agent/10 px-2.5 py-1 text-sm font-medium text-kind-agent" title={m.left(focus.left)}>
      <BellOff aria-hidden className="size-3.5" />
      <span>{m.badge(clock(focus.until))}</span>
    </span>
  );
}

/**
 * A Sala no modo foco: o bloco (quanto falta, o calendário, quantos avisos
 * esperam) e só a tarefa atual. Sem tarefa atual, as que estão em andamento
 * para escolher uma.
 */
export function FocusRoom({ children }: { children?: ReactNode }): ReactNode {
  const { api, snapshot, now } = useApp();
  const focus = useFocusMode();
  const mode = snapshot.focusMode;
  const held = useMemo(() => focusArrivals(snapshot, now).length, [snapshot, now]);
  const doing = useMemo(() => workTasks(snapshot.tasks.filter((task) => task.stage === 'doing' || task.stage === 'todo')).slice(0, 5), [snapshot.tasks]);
  if (!mode || !focus.until) return null;
  const total = Date.parse(mode.until) - Date.parse(mode.startedAt);
  const gone = Math.min(1, Math.max(0, (now.getTime() - Date.parse(mode.startedAt)) / total));
  const calendar = mode.calendar;
  const linked = snapshot.connections.some((connection) => connection.id === 'calendar' && connection.status === 'connected');
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4" data-testid="focus-room">
      <section aria-label={m.title} className="flex flex-col gap-3 rounded-lg border border-kind-agent/50 bg-kind-agent/[0.07] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-2 font-heading text-lg font-semibold">
            <Focus aria-hidden className="size-5 text-kind-agent" />
            {m.title} <span className="font-normal text-muted-foreground">{m.until(clock(focus.until))}</span>
          </p>
          <FocusModeButton />
        </div>
        <div>
          <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
            <span className="block h-full rounded-full bg-kind-agent transition-[width]" style={{ width: `${Math.round(gone * 100)}%` }} />
          </div>
          <p className="mt-1.5 text-caption text-muted-foreground" aria-live="polite">
            {m.left(focus.left)}
          </p>
        </div>
        <ul className="flex flex-col gap-1.5 text-sm">
          <li className="flex items-start gap-2">
            <BellOff aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span>
              <span data-testid="focus-held">{m.held(held)}</span> <span className="text-muted-foreground">{m.heldHint}</span>
            </span>
          </li>
          <li className="flex items-start gap-2">
            {calendar?.eventId ? (
              <CalendarCheck2 aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
            ) : (
              <CalendarX2 aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            )}
            <span className={cx(calendar?.problem && 'text-warning')}>
              {calendar?.eventId ? m.calendar.marked : calendar?.problem ? m.calendar.failed(calendar.problem) : linked ? m.calendar.marking : m.calendar.none}
            </span>
          </li>
        </ul>
      </section>
      {children ?? (
        <Panel className="gap-0 py-0">
          <p className="px-4 pt-4 pb-2 text-sm text-muted-foreground">{m.noTask}</p>
          <ul className="divide-y divide-border pb-1">
            {doing.map((task: Task) => (
              <li key={task.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1 text-sm font-medium">{task.cardId === undefined ? task.title : `#${task.cardId} ${task.title}`}</span>
                <Button size="sm" icon={<Play aria-hidden className="size-3.5" />} onClick={() => void api.focusTask(task.id)} aria-label={`${m.pick}: ${task.title}`}>
                  {m.pick}
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

/* ------------------------------------------------ o que chegou no foco */

const ARRIVAL_DOT: Record<FocusArrivalKind, string> = {
  request: 'bg-kind-request',
  pending: 'bg-kind-request',
  card: 'bg-kind-card',
  'card-change': 'bg-kind-card',
  'card-message': 'bg-kind-card',
  'waiting-card': 'bg-warning',
  review: 'bg-kind-pr',
  pipeline: 'bg-destructive',
};

/** Quantas coisas cabem numa página do resumo. */
const SUMMARY_PAGE = 6;

function ArrivalRow({ item }: { item: FocusArrival }): ReactNode {
  const { open, now } = useApp();
  const s = m.summary;
  const body = (
    <>
      <span aria-hidden className={cx('mt-1.5 size-2 shrink-0 rounded-full', ARRIVAL_DOT[item.kind])} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-[0.6875rem] font-semibold tracking-[0.04em] text-muted-foreground uppercase">{s.label[item.kind]}</span>
          <span className="line-clamp-2 text-sm font-medium">{item.title}</span>
        </span>
        <span className="block text-caption text-muted-foreground">{[item.from, item.detail, timeAgo(item.at, now)].filter(Boolean).join(' · ')}</span>
      </span>
    </>
  );
  return (
    <li>
      {item.target ? (
        <button type="button" onClick={() => open({ kind: 'peek', target: item.target! })} className="flex w-full cursor-pointer items-start gap-3 px-4 py-2.5 text-left hover:bg-muted/60">
          {body}
        </button>
      ) : (
        <div className="flex items-start gap-3 px-4 py-2.5">{body}</div>
      )}
    </li>
  );
}

/** "Enquanto você estava em foco": o que chegou no bloco que acabou, até "Visto". */
export function FocusSummary(): ReactNode {
  const { api, snapshot, now } = useApp();
  const mode = snapshot.focusMode;
  const items = useMemo(() => (mode?.endedAt ? focusArrivals(snapshot, now) : []), [snapshot, now, mode?.endedAt]);
  const [page, setPage] = useState(0);
  const id = useId();
  if (!mode?.endedAt) return null;
  const s = m.summary;
  const counts = countByKind(items)
    .map(({ kind, count }) => s.kinds[kind](count))
    .join(', ');
  const shown = pageOf(items, page, SUMMARY_PAGE);
  return (
    <Panel aria-labelledby={id} className="gap-0 border-kind-agent/50 py-0">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 pt-3.5 pb-2">
        <span className="min-w-0">
          <h2 id={id} className="flex items-center gap-1.5 text-xs font-semibold tracking-[0.08em] text-kind-agent uppercase">
            <Focus aria-hidden className="size-3.5" />
            {s.title}
          </h2>
          <span className="block text-xs text-muted-foreground">{s.hint(clock(new Date(mode.startedAt)), clock(new Date(mode.endedAt)))}</span>
        </span>
        <Button size="sm" icon={<Check aria-hidden className="size-3.5" />} onClick={() => void api.dismissFocusSummary()}>
          {s.seen}
        </Button>
      </header>
      {items.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-muted-foreground">{s.empty}</p>
      ) : (
        <div className="pb-1">
          <p className="px-4 pb-2 text-sm font-medium">{counts}</p>
          <ul className="divide-y divide-border border-t border-border">
            {shown.items.map((item, index) => (
              <ArrivalRow key={`${item.kind}-${item.at}-${index}`} item={item} />
            ))}
          </ul>
          <div className="px-3 pb-2">
            <Pager label={s.title} page={shown} onPage={setPage} className="pt-1" />
          </div>
        </div>
      )}
    </Panel>
  );
}
