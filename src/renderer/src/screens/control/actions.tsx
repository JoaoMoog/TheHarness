import { ArrowUpFromLine, CalendarClock, CalendarRange, ClipboardCheck, Flame, History, ListChecks, Lock, NotebookPen, PartyPopper, Play, Presentation, Rewind, Ellipsis, Keyboard } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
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
import { useHiddenFunctions, useModalShown } from '@/lib/functions';
import { c } from './shared';
import { KindIcon } from '@/components/kind';
import { useNeedsMe } from '@/components/needs-me';
import { SlideNumber } from '@/components/motion';
import type { Kind } from './shared';

/**
 * As ações do alto da Sala: a busca (Ctrl K), três ações à vista (Anotar
 * pedido, Check-in, Agendar Subida) e o resto em "Mais ações". Todas estão no
 * Ctrl K, com a tecla de cada uma.
 */
export function ActionBar(): ReactNode {
  const { open, snapshot } = useApp();
  const checkIn = useOpenCheckIn();
  const checkInOff = useHiddenFunctions().includes('checkin');
  // Um check-in que ficou no meio: o botão mostra um ponto e diz que continua de onde parou.
  const waiting = Boolean(snapshot.conversation && !snapshot.conversation.endedAt);
  return (
    <div role="group" aria-label={c.actions.label} data-tour="actions" className="flex flex-wrap items-center gap-2">
      <Button data-guide="capture" icon={<NotebookPen aria-hidden className="size-4" />} aria-keyshortcuts="N" onClick={() => open({ kind: 'capture' })}>
        {c.actions.capture}
      </Button>
      {checkInOff ? null : (
        <Button
          data-guide="checkin"
          icon={<ClipboardCheck aria-hidden className="size-4" />}
          aria-keyshortcuts="C"
          title={waiting ? t.conversation.continue : undefined}
          onClick={checkIn}
          className="relative"
        >
          {c.actions.checkin}
          {waiting ? (
            <>
              <span aria-hidden className="absolute -top-1 -right-1 size-2.5 rounded-full border-2 border-background bg-kind-request" />
              <span className="sr-only"> · {t.conversation.continue}</span>
            </>
          ) : null}
        </Button>
      )}
      <MoreActions />
    </div>
  );
}

/** As receitas moram nos Ajustes: abre lá, já no cartão delas. */
function openRecipes(): void {
  navigate({ screen: 'settings' });
  window.setTimeout(() => document.getElementById('recipes-title')?.scrollIntoView({ block: 'start' }), 200);
}

/** "Mais ações": o que não cabe à vista no alto da Sala, num balão, com a tecla ao lado quando há uma. */
function MoreActions(): ReactNode {
  const { open, features } = useApp();
  const { task } = useNow();
  const { on: focusing } = useFocusMode();
  const [shown, setShown] = useState(false);
  const planShown = useModalShown('week-plan');
  const r = t.organize.room;
  const item = 'flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted disabled:cursor-not-allowed disabled:opacity-50';
  const pick = (action: () => void) => () => {
    setShown(false);
    action();
  };
  return (
    <Popover open={shown} onOpenChange={setShown}>
      <PopoverTrigger asChild>
        <Button data-guide="more-actions" icon={<Ellipsis aria-hidden className="size-4" />} aria-label={r.more} title={r.moreHint}>
          <span className="max-sm:sr-only">{r.more}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(36rem,calc(100vw-1.5rem))] p-2" aria-label={r.more}>
        <p className="px-2.5 pt-1 pb-2 text-caption text-muted-foreground">{r.moreHint}</p>
        {/* Em grupos pelo assunto, em duas colunas na tela larga: dá para achar sem ler tudo. */}
        <div className="grid gap-x-2 gap-y-1 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col">
            {features.pipelines ? (
              <MoreGroup title={r.moreGroups.release}>
                <li>
                  <button type="button" data-guide="schedule-release" className={item} onClick={pick(() => open({ kind: 'schedule-release' }))}>
                    <CalendarClock aria-hidden className="size-4 text-kind-release" />
                    {c.actions.schedule}
                  </button>
                </li>
                <li>
                  <button type="button" className={item} onClick={pick(() => open({ kind: 'pick-pipeline' }))}>
                    <Play aria-hidden className="size-4 text-kind-pipeline" />
                    {c.actions.run}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className={item}
                    disabled={!task}
                    title={task ? c.actions.toHomologNamed(task.title) : c.actions.toHomologNone}
                    onClick={pick(() => task && open({ kind: 'promote', taskId: task.id, environment: 'hml' }))}
                  >
                    <ArrowUpFromLine aria-hidden className="size-4 text-kind-release" />
                    {c.actions.toHomolog}
                  </button>
                </li>
                <li>
                  <button type="button" className={item} onClick={pick(() => open({ kind: 'homolog-notice' }))}>
                    <Lock aria-hidden className="size-4 text-muted-foreground" />
                    {t.team.notice.create}
                  </button>
                </li>
              </MoreGroup>
            ) : null}
            {focusing && !planShown ? null : (
              <MoreGroup title={r.moreGroups.time}>
                {/* O foco com a duração para escolher: o mesmo botão de antes, aqui dentro. */}
                {focusing ? null : (
                  // Começar o foco fecha o balão; trocar a duração, não.
                  <li className="px-1 py-0.5" onClick={(event) => (event.target as HTMLElement).closest('button') && setShown(false)}>
                    <FocusModeButton />
                  </li>
                )}
                {planShown ? (
                  <li>
                    <button type="button" className={item} onClick={pick(() => open({ kind: 'week-plan' }))}>
                      <CalendarRange aria-hidden className="size-4 text-kind-card" />
                      {t.nav.plan}
                    </button>
                  </li>
                ) : null}
              </MoreGroup>
            )}
          </div>
          <div className="flex min-w-0 flex-col">
            <MoreGroup title={t.rituals.forTeam}>
              <li>
                <button type="button" className={item} data-open-team-daily onClick={pick(() => open({ kind: 'team-daily' }))}>
                  <Presentation aria-hidden className="size-4 text-kind-card" />
                  {t.rituals.daily.open}
                </button>
              </li>
              <li>
                <button type="button" className={item} onClick={pick(() => open({ kind: 'retro' }))}>
                  <History aria-hidden className="size-4 text-muted-foreground" />
                  {t.rituals.retro.open}
                </button>
              </li>
              <li>
                <button type="button" className={item} onClick={pick(() => open({ kind: 'delivery-card' }))}>
                  <PartyPopper aria-hidden className="size-4 text-kind-release" />
                  {t.rituals.card.open}
                </button>
              </li>
              <li>
                <button type="button" className={item} onClick={pick(openRecipes)}>
                  <ListChecks aria-hidden className="size-4 text-kind-request" />
                  {t.habits.recipes.title}
                </button>
              </li>
            </MoreGroup>
            <MoreGroup title={r.moreGroups.look}>
              <li>
                <button type="button" className={item} onClick={pick(() => open({ kind: 'time-machine' }))} data-time-machine-open>
                  <Rewind aria-hidden className="size-4 text-muted-foreground" />
                  {t.timeMachine.open}
                </button>
              </li>
              {features.repos ? (
                <li>
                  <button type="button" className={item} onClick={pick(() => open({ kind: 'hotspots' }))}>
                    <Flame aria-hidden className="size-4 text-warning" />
                    {t.hotspots.open}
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
            </MoreGroup>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Um grupo de "Mais ações": o nome do assunto e as ações dele. */
function MoreGroup({ title, children }: { title: string; children: ReactNode }): ReactNode {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col py-1">
      <h3 id={id} className="px-2.5 pb-0.5 text-caption font-semibold text-muted-foreground">
        {title}
      </h3>
      <ul className="flex flex-col">{children}</ul>
    </section>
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

function Stat({ label, value, sub, kind, alarm = false, onOpen }: { label: string; value: ReactNode; sub: string; kind: Kind; alarm?: boolean; onOpen: () => void }): ReactNode {
  // O número fica na cor do texto: a cor só aparece quando ele pede ação (alarm). O tipo de coisa vem num ponto ao lado do nome.
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        title={c.stats.open(label)}
        className={cx(
          'flex h-full w-full cursor-pointer flex-col items-start gap-0.5 rounded-lg border border-border bg-card px-3.5 py-2 text-left shadow-xs hover:border-border-strong hover:bg-accent/40',
          alarm && 'border-l-4 border-l-destructive',
        )}
      >
        <span className="inline-flex items-center gap-1.5 text-caption font-medium text-muted-foreground">
          <KindIcon kind={kind} />
          {label}
        </span>
        {/* O número e o que ele quer dizer na mesma linha: o bloco fica baixo e se lê de uma vez. */}
        <span className="flex w-full min-w-0 items-baseline gap-2">
          <span className={cx('font-heading text-2xl leading-8 font-semibold tabular-nums', alarm ? 'text-destructive' : 'text-foreground')}>
            <SlideNumber value={value} />
          </span>
          <span className="min-w-0 truncate text-caption text-muted-foreground" title={sub}>
            {sub}
          </span>
        </span>
      </button>
    </li>
  );
}

export function Stats(): ReactNode {
  const { snapshot, now, systemId, open } = useApp();
  const stats = useMemo(() => roomStats(snapshot, now, systemId), [snapshot, now, systemId]);
  const needs = useNeedsMe();
  const urgent = needs.filter((each) => each.tone === 'danger').length;
  const s = c.stats;
  const next = stats.nextRelease;
  const left = next ? Math.max(0, new Date(next.at).getTime() - now.getTime()) : 0;
  const hours = Math.floor(left / 3_600_000);
  const nextValue = next ? (hours < 24 ? s.releaseSoon(hours, Math.floor((left % 3_600_000) / 60_000)) : dayAndTime(next.at, now).split(' ')[0]!) : '—';
  return (
    <ul aria-label={s.label} data-tour="stats" className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
      {/* O mesmo número do sino, do "Agora" e do menu (0.60.0): tudo o que espera você, num lugar só. */}
      <Stat label={s.attention} value={needs.length} sub={s.attentionSub(urgent)} kind="danger" alarm={urgent > 0} onOpen={() => open({ kind: 'alerts', tab: 'needs' })} />
      <Stat label={s.tasks} value={stats.tasks.count} sub={s.tasksSub(stats.tasks.dueSoon)} kind="card" onOpen={() => open({ kind: 'my-tasks' })} />
      <Stat label={s.pipelines} value={stats.pipelines.running} sub={s.pipelinesSub(stats.pipelines.failedToday)} kind="pipeline" alarm={stats.pipelines.failedToday > 0} onOpen={() => navigate({ screen: 'pipelines' })} />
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
