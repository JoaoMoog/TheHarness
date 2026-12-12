import { ArrowUpFromLine, CalendarClock, ClipboardCheck, Lock, NotebookPen, Play, Search, Ellipsis, Keyboard } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { roomStats } from '@shared/domain/control/room';
import { dollarsOf } from '@shared/domain/tasks/cost';
import { clock, dayAndTime, longDate, timeAgo } from '@shared/presentation/format/dates';
import { Button, cx } from '@/components/kit';
import { Kbd } from '@/components/ui/kbd';
import { useNow } from '@/components/now';
import { useApp } from '@/lib/app';
import { FocusModeButton, useFocusMode } from '@/components/focus-mode';
import { navigate } from '@/lib/router';
import { t } from '@/textos';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { openShortcuts, useOpenCheckIn } from '@/components/shortcuts';
import { KIND_EDGE, KIND_TEXT, c } from './shared';
import type { Kind } from './shared';

/**
 * As ações do alto da Sala: a busca (Ctrl K), três ações à vista (Anotar
 * pedido, Check-in, Agendar Subida) e o resto em "Mais ações". Todas estão no
 * Ctrl K, com a tecla de cada uma.
 */
export function ActionBar(): ReactNode {
  const { open, features } = useApp();
  const checkIn = useOpenCheckIn();
  return (
    <div role="group" aria-label={c.actions.label} data-tour="actions" className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => open({ kind: 'search' })}
        aria-keyshortcuts="Control+K"
        className="inline-flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-md border border-border bg-background px-3 text-sm text-muted-foreground hover:border-border-strong hover:text-foreground xl:w-[22rem]"
      >
        <Search aria-hidden className="size-4 shrink-0" />
        <span className="truncate max-xl:sr-only">{c.actions.command}</span>
        <Kbd className="ml-auto whitespace-nowrap max-xl:hidden">Ctrl K</Kbd>
      </button>
      <Button icon={<NotebookPen aria-hidden className="size-4" />} aria-keyshortcuts="N" onClick={() => open({ kind: 'capture' })}>
        {c.actions.capture}
      </Button>
      <Button icon={<ClipboardCheck aria-hidden className="size-4" />} aria-keyshortcuts="C" onClick={checkIn}>
        {c.actions.checkin}
      </Button>
      {features.pipelines ? (
        <Button
          icon={<CalendarClock aria-hidden className="size-4" />}
          onClick={() => open({ kind: 'schedule-release' })}
          className="border-kind-release bg-kind-release text-background hover:bg-kind-release/85 hover:text-background"
        >
          {c.actions.schedule}
        </Button>
      ) : null}
      <MoreActions />
    </div>
  );
}

/** "Mais ações": o que não cabe à vista no alto da Sala, num balão, com a tecla ao lado quando há uma. */
function MoreActions(): ReactNode {
  const { open, features } = useApp();
  const { task } = useNow();
  const { on: focusing } = useFocusMode();
  const [shown, setShown] = useState(false);
  const r = t.organize.room;
  const item = 'flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted disabled:cursor-not-allowed disabled:opacity-50';
  const pick = (action: () => void) => () => {
    setShown(false);
    action();
  };
  return (
    <Popover open={shown} onOpenChange={setShown}>
      <PopoverTrigger asChild>
        <Button icon={<Ellipsis aria-hidden className="size-4" />} aria-label={r.more} title={r.moreHint}>
          <span className="max-sm:sr-only">{r.more}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(20rem,calc(100vw-1.5rem))] p-1.5" aria-label={r.more}>
        <p className="px-2.5 pt-1.5 pb-2 text-caption text-muted-foreground">{r.moreHint}</p>
        {/* O foco com a duração para escolher: o mesmo botão de antes, aqui dentro. */}
        {focusing ? null : (
          // Começar o foco fecha o balão; trocar a duração, não.
          <div className="px-1.5 pb-1.5" onClick={(event) => (event.target as HTMLElement).closest('button') && setShown(false)}>
            <FocusModeButton />
          </div>
        )}
        <ul className="flex flex-col">
          {features.pipelines ? (
            <li>
              <button type="button" className={item} onClick={pick(() => open({ kind: 'pick-pipeline' }))}>
                <Play aria-hidden className="size-4 text-muted-foreground" />
                {c.actions.run}
              </button>
            </li>
          ) : null}
          {features.pipelines ? (
            <li>
              <button
                type="button"
                className={item}
                disabled={!task}
                title={task ? c.actions.toHomologNamed(task.title) : c.actions.toHomologNone}
                onClick={pick(() => task && open({ kind: 'promote', taskId: task.id, environment: 'hml' }))}
              >
                <ArrowUpFromLine aria-hidden className="size-4 text-muted-foreground" />
                {c.actions.toHomolog}
              </button>
            </li>
          ) : null}
          {features.pipelines ? (
            <li>
              <button type="button" className={item} onClick={pick(() => open({ kind: 'homolog-notice' }))}>
                <Lock aria-hidden className="size-4 text-muted-foreground" />
                {t.team.notice.create}
              </button>
            </li>
          ) : null}
          <li>
            <button type="button" className={item} onClick={pick(openShortcuts)}>
              <Keyboard aria-hidden className="size-4 text-muted-foreground" />
              {t.organize.keys.open}
              <Kbd className="ml-auto">?</Kbd>
            </button>
          </li>
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/** "AO VIVO" e o relógio: a tela é o que está acontecendo agora. */
export function LiveClock(): ReactNode {
  const [time, setTime] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-[0.08em] text-success uppercase" title={c.liveHint}>
        <span aria-hidden className="size-2 animate-pulse rounded-full bg-success" />
        {c.live}
      </span>
      <time dateTime={time.toISOString()} className="font-mono text-base font-semibold text-foreground tabular-nums">
        {clock(time)}
      </time>
      <span>{longDate(time)}</span>
    </span>
  );
}

/* ----------------------------------------------------------------- os números */

function Stat({ label, value, sub, kind, onOpen }: { label: string; value: ReactNode; sub: string; kind: Kind; onOpen: () => void }): ReactNode {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${label}: ${typeof value === 'string' || typeof value === 'number' ? value : ''}, ${sub}. ${c.stats.open(label)}`}
        className={cx(
          'flex h-full w-full cursor-pointer flex-col items-start gap-0.5 rounded-lg border border-b-[3px] border-border bg-card px-4 py-3 text-left shadow-xs hover:border-border-strong',
          KIND_EDGE[kind],
        )}
      >
        <span className="text-[0.6875rem] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{label}</span>
        <span className={cx('font-mono text-[1.75rem] leading-9 font-semibold tabular-nums', KIND_TEXT[kind])}>{value}</span>
        <span className="text-caption text-muted-foreground">{sub}</span>
      </button>
    </li>
  );
}

export function Stats(): ReactNode {
  const { snapshot, now, systemId, open } = useApp();
  const stats = useMemo(() => roomStats(snapshot, now, systemId), [snapshot, now, systemId]);
  const s = c.stats;
  const next = stats.nextRelease;
  const left = next ? Math.max(0, new Date(next.at).getTime() - now.getTime()) : 0;
  const hours = Math.floor(left / 3_600_000);
  const nextValue = next ? (hours < 24 ? s.releaseSoon(hours, Math.floor((left % 3_600_000) / 60_000)) : dayAndTime(next.at, now).split(' ')[0]!) : '—';
  return (
    <ul aria-label={s.label} data-tour="stats" className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
      <Stat label={s.attention} value={stats.attention.count} sub={s.attentionSub(stats.attention.urgent)} kind="danger" onOpen={() => open({ kind: 'peek-list', list: 'attention' })} />
      <Stat label={s.tasks} value={stats.tasks.count} sub={s.tasksSub(stats.tasks.dueSoon)} kind="card" onOpen={() => open({ kind: 'my-tasks' })} />
      <Stat label={s.pipelines} value={stats.pipelines.running} sub={s.pipelinesSub(stats.pipelines.failedToday)} kind="pipeline" onOpen={() => navigate({ screen: 'pipelines' })} />
      <Stat
        label={s.release}
        value={nextValue}
        sub={next ? s.releaseSub(dayAndTime(next.at, now).toLowerCase(), next.tasks) : s.releaseNone}
        kind="release"
        onOpen={() => (next ? open({ kind: 'peek', target: { kind: 'release', releaseId: next.releaseId } }) : open({ kind: 'schedule-release' }))}
      />
      <Stat label={s.reviews} value={stats.reviews.count} sub={s.reviewsSub(stats.reviews.oldest ? timeAgo(stats.reviews.oldest, now).replace(/^há /, '') : null)} kind="pr" onOpen={() => open({ kind: 'peek-list', list: 'reviews' })} />
      <Stat label={s.agents} value={stats.agents.busy} sub={s.agentsSub(t.cost.money(dollarsOf(stats.agents.creditsToday)))} kind="agent" onOpen={() => open({ kind: 'peek-list', list: 'agents' })} />
    </ul>
  );
}
