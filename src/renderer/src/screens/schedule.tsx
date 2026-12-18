import { CalendarClock, CalendarPlus, Check, CircleSlash, Rocket, ShieldCheck, Snowflake, TriangleAlert, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { firstFree, scheduleCandidates, scheduleWeek, slotAt } from '@shared/domain/delivery/schedule-slots';
import type { ScheduleSlot, ScheduleTarget, SlotReason, SlotState } from '@shared/domain/delivery/schedule-slots';
import { RELEASE_ACTIVE, zonedToIso } from '@shared/domain/delivery/release';
import { upcomingPromotions } from '@shared/domain/tasks/overview';
import { taskRoute } from '@shared/contracts/routes';
import { clock, dayAndTime } from '@shared/presentation/format/dates';
import { freezeRule } from '@shared/presentation/format/freeze';
import { Button, Panel, ScreenHeader, Segmented, TextInput, cx } from '@/components/kit';
import { Checkbox } from '@/components/ui/checkbox';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * Agendar subidas (0.103.0, pedido do João: um lugar próprio no menu, "é bem
 * importante"). Três passos numa tela só: para onde (homologação ou
 * produção), o que sobe e quando. A grade da semana pinta cada horário pelo
 * que o app sabe (avisos do time, outra subida marcada perto, produção
 * fechada, alguém testando os mesmos arquivos) e diz por quê.
 *
 * Agendar abre os modais de sempre já preenchidos: o "Subir para
 * Homologação" (com as conferências e a fila) ou o "Agendar Subida" (com o
 * passo a passo de produção). Nada escreve fora do app sem o ok da pessoa.
 */

const a = t.agendar;

const STATE_STYLE: Record<SlotState, string> = {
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

/** Passo 1: para onde. */
function TargetStep({ target, onTarget }: { target: ScheduleTarget; onTarget: (next: ScheduleTarget) => void }): ReactNode {
  return (
    <section className="flex flex-col gap-2" aria-labelledby="schedule-target">
      <h2 id="schedule-target" className="flex items-center gap-2 text-sm font-semibold">
        <span className="grid size-5 place-items-center rounded-full bg-primary text-xs text-primary-foreground">1</span>
        {a.steps.target}
      </h2>
      <Segmented<ScheduleTarget>
        label={a.steps.target}
        value={target}
        onChange={onTarget}
        options={[
          { value: 'hml', label: a.targets.hml, icon: <ShieldCheck aria-hidden /> },
          { value: 'prod', label: a.targets.prod, icon: <Rocket aria-hidden /> },
        ]}
      />
      <p className="text-caption text-muted-foreground">{a.targetHint[target]}</p>
    </section>
  );
}

/** Quantas tarefas a lista mostra antes do "Mostrar mais". */
const PAGE = 8;

/** Passo 2: o que sobe. Homologação, uma por vez; produção, várias (viram uma Subida). */
function WhatStep({ target, chosen, onChosen }: { target: ScheduleTarget; chosen: string[]; onChosen: (next: string[]) => void }): ReactNode {
  const { snapshot, systemId, now, open } = useApp();
  const [all, setAll] = useState(false);
  const candidates = useMemo(() => scheduleCandidates(snapshot, target, systemId), [snapshot, target, systemId]);
  const shown = all ? candidates : candidates.slice(0, PAGE);
  const toggle = (id: string, on: boolean): void => {
    if (target === 'hml') onChosen(on ? [id] : []);
    else onChosen(on ? [...chosen, id] : chosen.filter((each) => each !== id));
  };
  return (
    <section className="flex flex-col gap-2" aria-labelledby="schedule-what">
      <h2 id="schedule-what" className="flex items-center gap-2 text-sm font-semibold">
        <span className="grid size-5 place-items-center rounded-full bg-primary text-xs text-primary-foreground">2</span>
        {a.steps.what}
      </h2>
      {candidates.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-3 py-3 text-sm text-muted-foreground">{a.none[target]}</p>
      ) : (
        <ul className="flex flex-col gap-1" data-schedule-candidates>
          {shown.map(({ task, blocked, at }) => {
            const on = chosen.includes(task.id);
            return (
              <li key={task.id}>
                <label
                  data-schedule-task={task.id}
                  className={cx(
                    'flex items-center gap-2.5 rounded-md border px-3 py-2 text-sm',
                    blocked ? 'cursor-default border-transparent bg-muted/40' : 'cursor-pointer border-border hover:border-border-strong',
                    on && 'border-primary bg-primary/5',
                  )}
                >
                  <Checkbox checked={on} disabled={Boolean(blocked)} onCheckedChange={(value) => toggle(task.id, value === true)} aria-label={task.title} />
                  <span className={cx('min-w-0 flex-1 truncate font-medium', blocked && 'text-muted-foreground')}>{task.title}</span>
                  {task.cardId !== undefined ? <span className="shrink-0 text-caption text-muted-foreground">#{task.cardId}</span> : null}
                  {blocked ? (
                    <span className="shrink-0 text-caption text-muted-foreground">
                      {a.notReady[blocked]}
                      {at ? ` ${a.at(dayAndTime(at, now).toLowerCase())}` : ''}
                    </span>
                  ) : null}
                  {blocked === 'needs-consent' ? (
                    <Button size="sm" variant="ghost" onClick={() => open({ kind: 'consent', taskId: task.id })}>
                      {a.consent}
                    </Button>
                  ) : null}
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {candidates.length > PAGE ? (
        <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>
          {all ? a.less : a.more(candidates.length - PAGE)}
        </Button>
      ) : null}
    </section>
  );
}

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
function WhenStep({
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
    <section className="flex flex-col gap-3" aria-labelledby="schedule-when">
      <h2 id="schedule-when" className="flex items-center gap-2 text-sm font-semibold">
        <span className="grid size-5 place-items-center rounded-full bg-primary text-xs text-primary-foreground">3</span>
        {a.steps.when}
      </h2>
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

/** O que já está marcado, para não marcar em cima. */
function Upcoming(): ReactNode {
  const { snapshot, systemId, now, open } = useApp();
  const promotions = upcomingPromotions(snapshot, systemId).filter((item) => item.environment === 'hml');
  const releases = snapshot.releases.filter((release) => RELEASE_ACTIVE.includes(release.status) && release.scheduledFor);
  const rows = [
    ...promotions.flatMap((item) => {
      const task = snapshot.tasks.find((each) => each.id === item.taskId);
      return task ? [{ key: `hml:${task.id}`, at: item.at, target: 'hml' as const, title: task.title, href: hrefFor(taskRoute(task)), run: undefined }] : [];
    }),
    ...releases.map((release) => ({
      key: `release:${release.id}`,
      at: release.scheduledFor!,
      target: 'prod' as const,
      title: snapshot.tasks.find((task) => release.taskIds.includes(task.id))?.title ?? release.name,
      href: undefined,
      run: () => open({ kind: 'reschedule-release', releaseId: release.id }),
      count: release.taskIds.length,
    })),
  ].sort((x, y) => x.at.localeCompare(y.at));
  return (
    <Panel>
      <div className="flex flex-col gap-2 p-4 sm:p-5" data-schedule-upcoming>
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <CalendarClock aria-hidden className="size-4 text-muted-foreground" />
          {a.upcoming}
        </h2>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{a.upcomingNone}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {rows.map((row) => (
              <li key={row.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                <span className="w-28 shrink-0 font-semibold tabular-nums">{dayAndTime(row.at, now)}</span>
                <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption', row.target === 'prod' ? 'bg-kind-release/10 text-kind-release' : 'bg-muted text-muted-foreground')}>
                  {row.target === 'prod' ? <Rocket aria-hidden className="size-3" /> : <ShieldCheck aria-hidden className="size-3" />}
                  {a.targets[row.target]}
                </span>
                {row.href ? (
                  <a href={row.href} className="min-w-0 flex-1 truncate hover:underline">
                    {row.title}
                  </a>
                ) : (
                  <button type="button" onClick={row.run} className="min-w-0 flex-1 truncate text-left hover:underline">
                    {row.title}
                    {'count' in row && row.count ? <span className="text-caption text-muted-foreground"> · {a.upcomingRelease(row.count)}</span> : null}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

export function ScheduleScreen(): ReactNode {
  const { open } = useApp();
  const [target, setTarget] = useState<ScheduleTarget>('hml');
  const [chosen, setChosen] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const changeTarget = (next: ScheduleTarget): void => {
    setTarget(next);
    setChosen([]);
    setPicked(null);
  };
  const ready = chosen.length > 0 && picked !== null && new Date(picked).getTime() > Date.now();
  const go = (): void => {
    if (!ready || !picked) return;
    if (target === 'hml') open({ kind: 'promote', taskId: chosen[0]!, environment: 'hml', scheduledFor: picked });
    else open({ kind: 'schedule-release', taskIds: chosen, scheduledFor: picked });
  };
  return (
    <>
      <ScreenHeader title={a.title} intro={a.intro} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <Panel>
          <div className="flex flex-col gap-5 p-4 sm:p-5">
            <TargetStep target={target} onTarget={changeTarget} />
            <WhatStep target={target} chosen={chosen} onChosen={setChosen} />
          </div>
        </Panel>
        <Panel>
          <div className="flex flex-col gap-4 p-4 sm:p-5">
            <WhenStep target={target} chosen={chosen} picked={picked} onPick={setPicked} />
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-3">
              {!ready ? <span className="text-caption text-muted-foreground">{a.needChoice}</span> : null}
              <Button variant="primary" icon={<CalendarPlus aria-hidden className="size-4" />} disabled={!ready} onClick={go} data-testid="schedule-go">
                {target === 'prod' && chosen.length > 0 ? a.scheduleCount(chosen.length) : a.schedule}
              </Button>
            </div>
          </div>
        </Panel>
      </div>
      <Upcoming />
    </>
  );
}
