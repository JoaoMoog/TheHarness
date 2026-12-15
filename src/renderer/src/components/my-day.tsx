import { ChartColumn, Handshake, MessageSquareText, Sun, Timer } from 'lucide-react';
import { useId } from 'react';
import type { ReactNode } from 'react';
import { durationText, hoursWaiting, minutesByTask } from '@shared/domain/tasks/work-log';
import { weekReady } from '@shared/domain/tasks/week';
import { dayMoment } from '@shared/domain/control/moment';
import { toLocalDateString } from '@shared/kernel/time';
import { Panel, cx } from '@/components/kit';
import { HelpTip } from '@/components/help';
import { useApp } from '@/lib/app';
import type { Overlay } from '@/lib/app';
import { t } from '@/textos';

const m = t.myDay;

/** Um atalho do painel: o ícone, o nome e uma linha dizendo o que ele faz. */
function Tile({ icon, label, hint, onOpen, highlight, testId }: { icon: ReactNode; label: string; hint: string; onOpen: () => void; highlight?: boolean; testId: string }): ReactNode {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onOpen}
      className={cx(
        'group flex min-w-0 cursor-pointer items-start gap-2 rounded-md border px-2.5 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        highlight ? 'border-primary/50 bg-primary/5' : 'border-border',
      )}
    >
      <span aria-hidden className="mt-0.5 shrink-0 text-muted-foreground group-hover:text-foreground">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-sm leading-snug font-semibold">{label}</span>
        <span className="mt-0.5 block text-caption leading-snug text-muted-foreground">{hint}</span>
      </span>
    </button>
  );
}

/**
 * "Meu dia", na Sala de controle: a daily pronta, as horas para os cards, a
 * semana em números e a passagem de bastão. No fim do dia, lembra das horas
 * por lançar; na sexta à tarde, da semana.
 */
export function MyDayPanel(): ReactNode {
  const { snapshot, now, open } = useApp();
  const id = useId();
  const today = toLocalDateString(now);
  const counted = [...minutesByTask(snapshot, [today], now).values()].reduce((sum, minutes) => sum + minutes, 0);
  const waiting = snapshot.features.cards ? hoursWaiting(snapshot, now) : 0;
  // No fim do dia, as horas que ainda não foram para o card ganham destaque.
  const evening = dayMoment(snapshot.settings, now) === 'evening';
  const friday = weekReady(now, snapshot.settings.workday);
  const go = (overlay: Overlay) => () => open(overlay);

  return (
    <Panel aria-labelledby={id} data-tour="myDay" className="gap-0 py-0">
      <section id="room-my-day" className="flex flex-col gap-3 p-4">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1">
            <h2 id={id} className="flex items-center gap-2 text-sm font-semibold">
              <Sun aria-hidden className="size-4 text-kind-card" />
              {m.title}
            </h2>
            <HelpTip topic="myDay" />
          </span>
          <span className="text-caption text-muted-foreground">{m.hint}</span>
        </header>
        <p className="text-sm text-muted-foreground" data-testid="my-day-today">
          {counted >= 1 ? m.today(durationText(counted)) : m.todayNone}
        </p>
        {waiting > 0 && evening ? (
          <p aria-live="polite" className="rounded-md bg-kind-card/10 px-3 py-2 text-sm">
            {m.hoursWaiting(waiting)}
          </p>
        ) : null}
        {friday ? (
          <p aria-live="polite" className="rounded-md bg-primary/10 px-3 py-2 text-sm">
            {m.weekReady}
          </p>
        ) : null}
        <div className="grid grid-cols-1 gap-2 min-[22rem]:grid-cols-2">
          <Tile testId="open-daily" icon={<MessageSquareText className="size-4" />} label={m.actions.daily} hint={m.actions.dailyHint} onOpen={go({ kind: 'daily' })} />
          <Tile
            testId="open-hours"
            icon={<Timer className="size-4" />}
            label={m.actions.hours}
            hint={m.actions.hoursHint}
            highlight={waiting > 0 && evening}
            onOpen={go({ kind: 'hours' })}
          />
          <Tile testId="open-week" icon={<ChartColumn className="size-4" />} label={m.actions.week} hint={m.actions.weekHint} highlight={friday} onOpen={go({ kind: 'week' })} />
          <Tile testId="open-handoff" icon={<Handshake className="size-4" />} label={m.actions.handoff} hint={m.actions.handoffHint} onOpen={go({ kind: 'handoff' })} />
        </div>
      </section>
    </Panel>
  );
}
