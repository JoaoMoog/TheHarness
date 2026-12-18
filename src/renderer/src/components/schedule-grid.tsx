import { CalendarClock, Check, CircleSlash, Siren, Snowflake, TriangleAlert, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { firstFree, scheduleWeek, slotAt } from '@shared/domain/delivery/schedule-slots';
import type { ScheduleSlot, ScheduleTarget, SlotReason, SlotState } from '@shared/domain/delivery/schedule-slots';
import { isEmergency } from '@shared/domain/delivery/release-desk';
import { zonedToIso } from '@shared/domain/delivery/release';
import { clock, dayAndTime } from '@shared/presentation/format/dates';
import { freezeRule } from '@shared/presentation/format/freeze';
import { Button, TextInput, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * A grade da semana da Gestão de release: cada horário de produção (das 18 h
 * em diante) pintado pelo que o app sabe, e "Outro horário", que antes das
 * 18 h vira subida emergencial.
 */

const a = t.agendar;

export const STATE_STYLE: Record<SlotState, string> = {
  free: 'border-success/40 bg-success/10 text-success hover:bg-success/20',
  warn: 'border-warning/50 bg-warning-soft text-warning hover:brightness-95',
  busy: 'border-destructive/40 bg-destructive-soft text-destructive hover:brightness-95',
  closed: 'border-border bg-muted text-muted-foreground',
};

const STATE_ICON: Record<SlotState, typeof Check> = { free: Check, warn: TriangleAlert, busy: Users, closed: CircleSlash };

function reasonText(reason: SlotReason, now: Date): string {
  if (reason.kind === 'past') return a.reasons.past;
  if (reason.kind === 'freeze') return a.reasons.freeze(freezeRule(reason.reason));
  if (reason.kind === 'notice') return a.reasons.notice(reason.by, reason.reason, dayAndTime(reason.until, now).toLowerCase());
  if (reason.kind === 'near') return a.reasons.near(reason.title, clock(new Date(reason.at)));
  return a.reasons.testing(reason.title, reason.owner, reason.files);
}

const dayName = (day: string, weekday: number): string => `${t.subidas.board.weekdays[weekday]} ${day.slice(8, 10)}/${day.slice(5, 7)}`;

/** Um horário da grade: a cor e o ícone dizem se dá; o texto vai na dica e no leitor de tela. */
function SlotButton({ slot, label, picked, onPick }: { slot: ScheduleSlot; label: string; picked: boolean; onPick: () => void }): ReactNode {
  const Icon = STATE_ICON[slot.state];
  const frozen = slot.reasons.some((reason) => reason.kind === 'freeze');
  const said = a.slotLabel(label, clock(new Date(slot.at)), a.legend[slot.state]);
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={slot.reasons.some((reason) => reason.kind === 'past')}
      aria-pressed={picked}
      title={said}
      aria-label={said}
      data-slot-at={slot.at}
      data-slot-state={slot.state}
      className={cx(
        'flex h-9 w-full items-center justify-center gap-1 rounded-md border text-caption font-medium tabular-nums disabled:cursor-not-allowed disabled:opacity-40',
        STATE_STYLE[slot.state],
        picked && 'ring-2 ring-primary ring-offset-1 ring-offset-background',
      )}
    >
      {frozen ? <Snowflake aria-hidden className="size-3.5" /> : <Icon aria-hidden className="size-3.5" />}
      {clock(new Date(slot.at))}
    </button>
  );
}

/** Passo 3: quando. A grade dos próximos dias úteis e, embaixo, o que o horário escolhido quer dizer. */
export function WhenGrid({
  target,
  chosen,
  picked,
  onPick,
}: {
  target: ScheduleTarget;
  chosen: readonly string[];
  picked: string | null;
  onPick: (at: string | null) => void;
}): ReactNode {
  const { snapshot, now } = useApp();
  const days = useMemo(() => scheduleWeek(snapshot, { target, taskIds: chosen, now }), [snapshot, target, chosen, now]);
  const free = firstFree(days);
  const [other, setOther] = useState('');
  const pickedSlot = picked ? slotAt(snapshot, { target, at: picked, taskIds: chosen, now }) : null;
  return (
    <section className="flex flex-col gap-3" aria-label={a.steps.when}>
      {chosen.length === 0 ? <p className="text-caption text-muted-foreground">{a.pickTask}</p> : null}
      <div className="overflow-x-auto">
        <div className="grid min-w-[36rem] grid-cols-5 gap-2" data-schedule-grid>
          {days.map((day) => (
            <div key={day.day} className="flex flex-col gap-1.5" data-schedule-day={day.day}>
              <p className={cx('text-center text-caption font-semibold', day.today && 'text-primary')}>
                {dayName(day.day, day.weekday)}
                {day.today ? <span className="font-normal text-muted-foreground"> · {t.subidas.board.today}</span> : null}
              </p>
              {day.slots.map((slot) => (
                <SlotButton key={slot.at} slot={slot} label={dayName(day.day, day.weekday)} picked={picked === slot.at} onPick={() => onPick(slot.at)} />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-caption text-muted-foreground" aria-hidden>
        {(Object.keys(STATE_ICON) as SlotState[]).map((state) => {
          const Icon = STATE_ICON[state];
          return (
            <span key={state} className="inline-flex items-center gap-1">
              <span className={cx('grid size-4 place-items-center rounded border', STATE_STYLE[state])}>
                <Icon className="size-3" />
              </span>
              {a.legend[state]}
            </span>
          );
        })}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        {free ? (
          <Button size="sm" variant="ghost" icon={<CalendarClock aria-hidden className="size-4" />} onClick={() => onPick(free.at)} data-testid="schedule-first-free">
            {a.suggest(dayAndTime(free.at, now).toLowerCase())}
          </Button>
        ) : null}
        <label className="flex items-center gap-2 text-caption text-muted-foreground">
          {a.other}
          <TextInput
            type="datetime-local"
            className="h-8 w-auto"
            value={other}
            onChange={(event) => {
              setOther(event.target.value);
              const at = zonedToIso(event.target.value);
              onPick(at);
            }}
          />
        </label>
      </div>
      {pickedSlot ? (
        <div
          aria-live="polite"
          data-schedule-verdict={pickedSlot.state}
          className={cx('flex flex-col gap-1 rounded-md border px-3.5 py-3', STATE_STYLE[pickedSlot.state], 'hover:brightness-100')}
        >
          <p className="flex items-center gap-2 text-sm font-semibold">
            {(() => {
              const Icon = STATE_ICON[pickedSlot.state];
              return <Icon aria-hidden className="size-4" />;
            })()}
            {a.verdict[pickedSlot.state](dayAndTime(pickedSlot.at, now))}
          </p>
          {target === 'prod' && isEmergency(pickedSlot.at) ? (
            <p className="flex items-center gap-1.5 text-sm font-semibold text-destructive" data-emergency-mark>
              <Siren aria-hidden className="size-4" />
              {a.emergency.badge}
            </p>
          ) : null}
          {pickedSlot.reasons.length > 0 ? (
            <ul className="flex flex-col gap-0.5 text-sm text-foreground">
              {pickedSlot.reasons.map((reason, index) => (
                <li key={index}>{reasonText(reason, now)}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

