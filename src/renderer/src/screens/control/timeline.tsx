import { CalendarClock, ChevronLeft, ChevronRight, CircleCheck, LoaderCircle, X, ChartGantt } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { LANES, buildTimeline, bundleByDay } from '@shared/domain/control/room';
import type { DayBundle, LaneId, MarkState, TimelineMark, TimelinePeriod } from '@shared/domain/control/room';
import { calendarDaysBetween } from '@shared/kernel/time';
import { clock, dayLabel, shortDate, shortWeekday } from '@shared/presentation/format/dates';
import { Panel, Segmented, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { EmptyState } from '@/components/help';
import { t } from '@/textos';
import { KIND_DOT, LANE_BLOCK, LANE_KIND, RoomHeader, c, usePeek } from './shared';

/* ----------------------------------------------------------- linha do tempo */

const STATE_ICON: Partial<Record<MarkState, ReactNode>> = {
  ok: <CircleCheck aria-hidden className="size-3 shrink-0" />,
  failed: <X aria-hidden className="size-3 shrink-0" />,
  running: <LoaderCircle aria-hidden className="size-3 shrink-0 animate-spin" />,
  scheduled: <CalendarClock aria-hidden className="size-3 shrink-0" />,
};

const DAY_MS = 86_400_000;
/** Quantas linhas uma raia mostra antes do "+N". */
const MAX_ROWS = 3;

/** Um item da régua: uma marca só, ou (na semana) as marcas de uma raia num dia. */
type Block = { kind: 'mark'; mark: TimelineMark } | { kind: 'bundle'; bundle: DayBundle };

export function TimelineView({ switcher }: { switcher?: ReactNode } = {}): ReactNode {
  const { snapshot, now, systemId } = useApp();
  const [period, setPeriod] = useState<TimelinePeriod>('day');
  const [offset, setOffset] = useState(0);
  const [openLanes, setOpenLanes] = useState<LaneId[]>([]);
  const timeline = useMemo(() => buildTimeline(snapshot, now, systemId, period, offset), [snapshot, now, systemId, period, offset]);
  const peek = usePeek();
  const id = useId();
  const week = period === 'week';
  const from = new Date(timeline.from).getTime();
  const to = new Date(timeline.to).getTime();
  const span = to - from;
  const at = (iso: string): number => Math.min(100, Math.max(0, ((new Date(iso).getTime() - from) / span) * 100));
  const nowAt = at(now.toISOString());
  const start = new Date(to - (week ? 7 : 1) * DAY_MS);

  const ticks: Array<{ key: string; left: number; label: string }> = week
    ? Array.from({ length: 7 }, (_, index) => {
        const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
        return { key: String(index), left: ((index + 0.5) / 7) * 100, label: `${shortWeekday(day)} ${String(day.getDate()).padStart(2, '0')}` };
      })
    : Array.from({ length: Math.floor((24 - new Date(from).getHours()) / 2) + 1 }, (_, index) => {
        const hour = new Date(from).getHours() + index * 2;
        return { key: String(hour), left: ((hour - new Date(from).getHours()) / (24 - new Date(from).getHours())) * 100, label: `${String(hour).padStart(2, '0')}h` };
      });

  const blocks: Block[] = week
    ? bundleByDay(timeline.marks).map((bundle) => (bundle.marks.length === 1 ? { kind: 'mark', mark: bundle.marks[0]! } : { kind: 'bundle', bundle }))
    : timeline.marks.map((mark) => ({ kind: 'mark', mark }));
  const dayWidth = 100 / 7;
  const startOf = (block: Block): string => (block.kind === 'mark' ? block.mark.start : block.bundle.day);
  const leftOf = (block: Block): number => (week ? Math.floor(at(startOf(block)) / dayWidth) * dayWidth + 0.4 : at(startOf(block)));
  const widthOf = (block: Block): number => (week ? dayWidth - 0.8 : block.kind === 'mark' && block.mark.end ? Math.max(3, at(block.mark.end) - at(block.mark.start)) : 4.5);
  const laneOf = (block: Block): LaneId => (block.kind === 'mark' ? block.mark.lane : block.bundle.lane);

  /**
   * Os itens de uma raia, em linhas: um item que cobriria outro desce para a linha de baixo.
   * Com muita coisa (um time grande tem dezenas de PRs), a raia para em MAX_ROWS linhas e o
   * resto vira "+N" ao lado do nome, que abre a raia inteira.
   */
  function rows(lane: LaneId): { lines: Block[][]; hidden: Block[] } {
    const placed: Block[][] = [];
    const hidden: Block[] = [];
    const cap = openLanes.includes(lane) ? Number.POSITIVE_INFINITY : MAX_ROWS;
    for (const block of blocks.filter((each) => laneOf(each) === lane)) {
      const left = leftOf(block);
      const row = placed.find((line) => line.every((other) => leftOf(other) + widthOf(other) <= left || left + widthOf(block) <= leftOf(other)));
      if (row) row.push(block);
      else if (placed.length < cap) placed.push([block]);
      else hidden.push(block);
    }
    return { lines: placed.length > 0 ? placed : [[]], hidden };
  }

  /** Da semana, abre o dia de um item. */
  function openDay(day: string): void {
    setPeriod('day');
    setOffset(calendarDaysBetween(now, new Date(day)));
  }

  function Item({ block, row }: { block: Block; row: number }): ReactNode {
    const left = leftOf(block);
    const width = widthOf(block);
    const laneName = c.timeline.lanes[laneOf(block)];
    const state = block.kind === 'mark' ? block.mark.state : block.bundle.state;
    const when = (iso: string): string => (week ? `${shortWeekday(new Date(iso))} ${clock(new Date(iso))}` : clock(new Date(iso)));
    const props =
      block.kind === 'mark'
        ? {
            onClick: () => (block.mark.target ? peek(block.mark.target) : undefined),
            'aria-label': c.timeline.mark(laneName, block.mark.label || laneName, when(block.mark.start)),
            title: `${block.mark.label} · ${when(block.mark.start)}`,
            label: block.mark.label || laneName,
          }
        : {
            onClick: () => openDay(block.bundle.day),
            'aria-label': c.timeline.bundleLabel(laneName, block.bundle.marks.length, dayLabel(new Date(block.bundle.day), now)),
            title: block.bundle.marks.map((mark) => `${clock(new Date(mark.start))} ${mark.label}`).join('\n'),
            label: c.timeline.bundle(block.bundle.marks.length),
          };
    return (
      <button
        type="button"
        onClick={props.onClick}
        aria-label={props['aria-label']}
        title={props.title}
        style={{ left: `${Math.min(left, 100 - width)}%`, width: `${width}%`, top: `${6 + row * 24}px` }}
        className={cx(
          'absolute flex h-5 cursor-pointer items-center gap-1 overflow-hidden rounded-sm border px-1 text-[0.6875rem] leading-none font-semibold whitespace-nowrap hover:brightness-125',
          state === 'failed' ? 'border-destructive/70 bg-destructive/30 text-foreground' : LANE_BLOCK[laneOf(block)],
        )}
      >
        {STATE_ICON[state] ?? null}
        <span className="truncate">{props.label}</span>
      </button>
    );
  }

  const end = new Date(to - DAY_MS);
  const rangeLabel = week
    ? c.timeline.weekRange(offset, shortDate(start), shortDate(end))
    : c.timeline.dayRange(dayLabel(start, now).replace(/^./, (first) => first.toUpperCase()), shortDate(start));

  const controls = (
    <span className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-1">
        <button type="button" onClick={() => setOffset(offset - 1)} aria-label={c.timeline.previous(week)} title={c.timeline.previous(week)} className="grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
          <ChevronLeft aria-hidden className="size-4" />
        </button>
        <span className="min-w-28 text-center text-caption font-semibold text-foreground" aria-live="polite">
          {rangeLabel}
        </span>
        <button type="button" onClick={() => setOffset(offset + 1)} aria-label={c.timeline.next(week)} title={c.timeline.next(week)} className="grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
          <ChevronRight aria-hidden className="size-4" />
        </button>
        {offset !== 0 ? (
          <button type="button" onClick={() => setOffset(0)} className="cursor-pointer px-1 text-caption font-medium underline underline-offset-2">
            {c.timeline.backToNow}
          </button>
        ) : null}
      </span>
      <Segmented
        size="sm"
        label={c.timeline.period}
        value={period}
        options={[
          { value: 'day', label: c.timeline.periods.day },
          { value: 'week', label: c.timeline.periods.week },
        ]}
        onChange={(value) => {
          setPeriod(value);
          setOffset(0);
        }}
      />
    </span>
  );

  return (
    <Panel aria-labelledby={id} data-tour="timeline" className="gap-0 py-0">
      <RoomHeader id={id} icon={<ChartGantt aria-hidden className="size-3.5 text-kind-card" />} title={c.timeline.title} hint={controls} action={switcher} help="timeline" />
      <div className="overflow-x-auto px-4 pb-3">
        <div className="min-w-[40rem]">
          <div className="relative ml-36 h-5 text-[0.6875rem] text-muted-foreground" aria-hidden>
            {ticks.map((tick) => (
              <span key={tick.key} className="absolute -translate-x-1/2 font-mono" style={{ left: `${tick.left}%` }}>
                {tick.label}
              </span>
            ))}
          </div>
          <ul className="relative">
            {LANES.map((lane) => {
              const { lines, hidden } = rows(lane);
              const open = openLanes.includes(lane);
              return (
                <li key={lane} className="flex items-stretch border-b border-border/60 last:border-b-0" style={{ height: `${8 + lines.length * 24}px` }}>
                  <span className="flex w-36 shrink-0 items-center gap-1.5 text-caption whitespace-nowrap text-muted-foreground">
                    <span aria-hidden className={cx('size-2 rounded-[2px]', KIND_DOT[LANE_KIND[lane]])} />
                    {c.timeline.lanes[lane]}
                    {hidden.length > 0 || open ? (
                      <button
                        type="button"
                        onClick={() => setOpenLanes(open ? openLanes.filter((each) => each !== lane) : [...openLanes, lane])}
                        aria-expanded={open}
                        aria-label={open ? c.timeline.lessLane(c.timeline.lanes[lane]) : c.timeline.moreLane(c.timeline.lanes[lane], hidden.length)}
                        title={open ? undefined : hidden.map((block) => (block.kind === 'mark' ? `${clock(new Date(block.mark.start))} ${block.mark.label}` : c.timeline.bundle(block.bundle.marks.length))).join('\n')}
                        className="cursor-pointer rounded-sm border border-border px-1 font-semibold text-foreground tabular-nums hover:bg-muted"
                      >
                        {open ? '−' : `+${hidden.length}`}
                      </button>
                    ) : null}
                  </span>
                  <span className="relative flex-1">
                    {lines.flatMap((line, row) => line.map((block) => <Item key={block.kind === 'mark' ? block.mark.id : block.bundle.id} block={block} row={row} />))}
                  </span>
                </li>
              );
            })}
            <span aria-hidden className="pointer-events-none absolute inset-y-0 left-36 right-0">
              {week
                ? Array.from({ length: 6 }, (_, index) => <span key={index} className="absolute inset-y-0 w-px bg-border/60" style={{ left: `${((index + 1) / 7) * 100}%` }} />)
                : null}
              {timeline.hasNow ? <span className="absolute inset-y-0 w-0.5 rounded-full bg-kind-card shadow-[0_0_8px_var(--kind-card)]" style={{ left: `${nowAt}%` }} /> : null}
            </span>
          </ul>
          {timeline.marks.length === 0 && (period !== 'day' || offset !== 0) ? <p className="mt-2 text-caption text-muted-foreground">{c.timeline.emptyPeriod}</p> : null}
        </div>
      </div>
      {timeline.marks.length === 0 && period === 'day' && offset === 0 ? (
        <EmptyState needs={['azure']} connectText={t.help.empty.blocks.timeline} quietText={t.help.empty.quiet.timeline} />
      ) : null}
    </Panel>
  );
}
