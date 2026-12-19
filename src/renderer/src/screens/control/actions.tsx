import { ArrowLeft, ArrowUpFromLine, Bot, SlidersHorizontal, CalendarClock, Code2, CalendarRange, Flame, GitPullRequest, History, ListChecks, Lock, PartyPopper, Play, Presentation, Rewind, Rocket, Ellipsis, Keyboard, ShieldCheck } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { dayAndTime, longDate } from '@shared/presentation/format/dates';
import { roomStats } from '@shared/domain/control/room';
import { hiddenCount } from '@shared/domain/control/layout';
import { matchesRole } from '@shared/domain/control/roles';
import { useRoomLayout } from '@/lib/room-layout';
import { Button } from '@/components/kit';
import { Kbd } from '@/components/ui/kbd';
import { useNow } from '@/components/now';
import { useOneThing, useWholeRoom } from '@/components/thread';
import { useApp } from '@/lib/app';
import { FocusModeButton, useFocusMode } from '@/components/focus-mode';
import { navigate } from '@/lib/router';
import { t } from '@/textos';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { openShortcuts } from '@/components/shortcuts';
import { useModalShown } from '@/lib/functions';
import { c } from './shared';

/**
 * As ações do alto da Sala: "Novo pedido ou card" à vista e o resto em "Mais
 * ações". Todas estão no Ctrl K, com a tecla de cada uma.
 */
export function ActionBar(): ReactNode {
  // "Novo pedido ou card" mora no alto da janela, em toda tela (0.128.0): aqui ficava repetido.
  return (
    <div role="group" aria-label={c.actions.label} data-tour="actions" className="flex flex-wrap items-center gap-2">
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
  const { open, features, snapshot, now, systemId } = useApp();
  const next = useMemo(() => roomStats(snapshot, now, systemId).nextRelease, [snapshot, now, systemId]);
  const { task } = useNow();
  const { on: focusing } = useFocusMode();
  const [shown, setShown] = useState(false);
  const planShown = useModalShown('week-plan');
  const oneThing = useOneThing();
  const [whole, setWhole] = useWholeRoom();
  // O que a faixa "O que eu vejo" dizia no alto do Dashboard (até a 0.127.0): o perfil e quantos blocos estão desligados.
  const [layout] = useRoomLayout();
  const hidden = hiddenCount(layout);
  const lookNote = [
    layout.role ? t.roles.current(layout.role, !matchesRole(layout)) : '',
    hidden > 0 && layout.mode === 'custom' ? t.whatISee.barHidden(hidden) : '',
  ]
    .filter(Boolean)
    .join(' · ');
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
                {/* "O que sobe" da próxima Subida: antes era o número "Próxima Subida" (saiu na 0.64.0). */}
                {next ? (
                  <li>
                    <button type="button" className={item} onClick={pick(() => open({ kind: 'peek', target: { kind: 'release', releaseId: next.releaseId } }))}>
                      <Rocket aria-hidden className="size-4 text-kind-release" />
                      <span className="min-w-0 truncate">
                        {c.stats.release}
                        <span className="text-muted-foreground"> · {dayAndTime(next.at, now).toLowerCase()}</span>
                      </span>
                    </button>
                  </li>
                ) : null}
                <li>
                  <button type="button" data-guide="schedule-release" className={item} onClick={pick(() => open({ kind: 'schedule-release' }))}>
                    <CalendarClock aria-hidden className="size-4 text-kind-release" />
                    {c.actions.schedule}
                  </button>
                </li>
                <li>
                  <button type="button" data-schedule-hml className={item} onClick={pick(() => navigate({ screen: 'schedule' }))}>
                    <ShieldCheck aria-hidden className="size-4 text-muted-foreground" />
                    {t.agendar.hmlLink}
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
              {/* Saíram do alto do Dashboard (0.128.0): o jeito de ver a tela. */}
              <li>
                <button type="button" className={item} data-tour="roomMode" onClick={pick(() => open({ kind: 'room-layout' }))}>
                  <SlidersHorizontal aria-hidden className="size-4 text-muted-foreground" />
                  <span className="flex min-w-0 flex-col">
                    {t.whatISee.open}
                    {lookNote ? <span className="text-caption text-muted-foreground">{lookNote}</span> : null}
                  </span>
                </button>
              </li>
              {oneThing && whole ? (
                <li>
                  <button type="button" className={item} onClick={pick(() => setWhole(false))}>
                    <ArrowLeft aria-hidden className="size-4 text-muted-foreground" />
                    {t.foco.room.back}
                  </button>
                </li>
              ) : null}
              {/* Os números da Sala saíram (0.64.0); as duas listas que só eles abriam moram aqui. */}
              {features.repos ? (
                <li>
                  <button type="button" className={item} onClick={pick(() => open({ kind: 'peek-list', list: 'reviews' }))}>
                    <GitPullRequest aria-hidden className="size-4 text-kind-pr" />
                    {c.stats.reviews}
                  </button>
                </li>
              ) : null}
              <li>
                <button type="button" className={item} onClick={pick(() => open({ kind: 'peek-list', list: 'agents' }))}>
                  <Bot aria-hidden className="size-4 text-kind-agent" />
                  {c.stats.agents}
                </button>
              </li>
              {snapshot.codeSessions ? (
                <li>
                  <button type="button" className={item} data-code-sessions-open onClick={pick(() => open({ kind: 'code-sessions' }))}>
                    <Code2 aria-hidden className="size-4 text-kind-agent" />
                    {t.sessions.open}
                  </button>
                </li>
              ) : null}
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
      {/* Só a data (0.61.0): o "AO VIVO" e o relógio repetiam o relógio do Windows. */}
      <time dateTime={time.toISOString()}>{longDate(time)}</time>
    </span>
  );
}

