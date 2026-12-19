import { AlertTriangle, ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight, Flame, FlaskConical, Hourglass, Megaphone, Rocket, ShieldCheck, Snowflake, Users, XCircle } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { blocksRelease, failingPipelines, homologLines, isStuck, nextRelease, stalledTasks, teamOrder } from '@shared/domain/control/dashboard';
import type { ReleaseIssue } from '@shared/domain/control/dashboard';
import { ownedRuns } from '@shared/domain/tasks/trail';
import { releaseMonth, shiftMonth } from '@shared/domain/delivery/release-board';
import type { BoardEvent, MonthDay } from '@shared/domain/delivery/release-board';
import { dayInZone } from '@shared/domain/delivery/freeze';
import type { TeamMember } from '@shared/domain/delivery/team-view';
import type { BoardRow } from '@shared/domain/delivery/pipeline-board';
import { clock, dayLabel } from '@shared/presentation/format/dates';
import { Avatar, Button, Modal, Panel, cx } from '@/components/kit';
import { ModalButton } from '@/components/modal-row';
import { useReleaseBoard } from '@/components/release-board';
import { TeamPanel, useTeamMembers } from '@/components/team';
import { useApp, useSystemFilter } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

const d = t.clareza.dashboard;
const WEEKDAYS = t.subidas.board.weekdays;
const EVENT_NAME = t.subidas.board.events;

/**
 * O painel da Sala (0.115.0, pedido do João: "a Sala de controle pode ter um
 * controle sobre tudo que está acontecendo nos ambientes... próximas subidas,
 * ter calendário, como se fosse um dashboard"). Os três ambientes, a semana
 * das subidas e o time numa linha por pessoa. O quadro inteiro das subidas
 * continua na tela delas: daqui, um clique leva até lá.
 */

/* ------------------------------------------------------------- o mês */

const EVENT_ICON: Record<BoardEvent['kind'], typeof Rocket> = { release: Rocket, hotfix: Flame, homolog: ShieldCheck, notice: Megaphone };
const EVENT_TONE: Record<BoardEvent['kind'], string> = {
  release: 'text-kind-release',
  hotfix: 'text-destructive',
  homolog: 'text-muted-foreground',
  notice: 'text-warning',
};
/** O fundo de cada coisa no dia: a cor diz o que é antes de ler. */
const EVENT_CHIP: Record<BoardEvent['kind'], string> = {
  release: 'bg-kind-release/12 text-foreground',
  hotfix: 'bg-destructive-soft text-destructive',
  homolog: 'bg-muted text-foreground',
  notice: 'bg-warning-soft text-foreground',
};
const EVENT_DOT: Record<BoardEvent['kind'], string> = { release: 'bg-kind-release', hotfix: 'bg-destructive', homolog: 'bg-muted-foreground', notice: 'bg-warning' };
/** Quantas coisas cada dia mostra; o resto vira "+N". */
const EVENTS = 2;
/** Segunda a domingo, como no calendário do Outlook. */
const MONTH_WEEKDAYS = [1, 2, 3, 4, 5, 6, 0] as const;
const monthName = (month: string): string => {
  const [year, number] = month.split('-').map(Number) as [number, number];
  const name = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(new Date(year, number - 1, 15));
  return name.charAt(0).toUpperCase() + name.slice(1);
};

function MonthCell({ day }: { day: MonthDay }): ReactNode {
  const { open } = useApp();
  const weekend = day.weekday === 0 || day.weekday === 6;
  const busy = day.events.length > 0;
  const body = (
    <>
      <span className="flex items-center justify-between gap-1">
        <span className="sr-only">{WEEKDAYS[day.weekday]} </span>
        <span
          className={cx(
            'grid size-5 place-items-center rounded-full text-caption tabular-nums',
            day.today ? 'bg-primary font-semibold text-primary-foreground' : day.past || !day.inMonth ? 'text-muted-foreground' : 'font-medium',
          )}
        >
          {Number(day.day.slice(8, 10))}
        </span>
        {day.frozen ? (
          <span title={d.frozen} className="text-primary">
            <Snowflake aria-hidden className="size-3" />
            <span className="sr-only">{d.frozen}</span>
          </span>
        ) : null}
      </span>
      {busy ? (
        <>
          {/* Larga: cada coisa com o ícone, a hora e o nome. Estreita (celular): só as bolinhas da cor. */}
          <span className="hidden min-w-0 flex-col gap-0.5 @min-[30rem]/cal:flex">
            {day.events.slice(0, EVENTS).map((event) => {
              const Icon = EVENT_ICON[event.kind];
              return (
                <span
                  key={`${event.kind}:${event.at}:${event.title}`}
                  title={`${EVENT_NAME[event.kind]}: ${clock(new Date(event.at))} · ${event.title}`}
                  data-month-event={event.kind}
                  className={cx('flex min-w-0 items-center gap-1 rounded px-1 py-px text-[0.6875rem] leading-4', EVENT_CHIP[event.kind])}
                >
                  <Icon aria-hidden className={cx('size-3 shrink-0', EVENT_TONE[event.kind])} />
                  <span className="shrink-0 font-medium tabular-nums">{clock(new Date(event.at))}</span>
                  <span className="hidden truncate text-muted-foreground @min-[44rem]/cal:inline">{event.title}</span>
                </span>
              );
            })}
            {day.events.length > EVENTS ? <span className="px-1 text-[0.6875rem] text-muted-foreground">{d.more(day.events.length - EVENTS)}</span> : null}
          </span>
          <span className="flex flex-wrap gap-0.5 @min-[30rem]/cal:hidden" aria-hidden>
            {day.events.slice(0, 4).map((event) => (
              <span key={`${event.kind}:${event.at}:${event.title}`} className={cx('size-1.5 rounded-full', EVENT_DOT[event.kind])} />
            ))}
          </span>
          <span className="sr-only">
            {day.events.map((event) => `${EVENT_NAME[event.kind]} ${clock(new Date(event.at))} ${event.title}`).join('; ')}
          </span>
        </>
      ) : null}
    </>
  );
  const look = cx(
    'flex h-full min-h-12 w-full min-w-0 flex-col gap-0.5 rounded-md border p-1 text-left @min-[30rem]/cal:min-h-16',
    day.today ? 'border-primary/60 bg-primary/5' : 'border-border/60',
    weekend && !day.today && 'bg-muted/30',
    day.frozen && !day.today && 'bg-muted/60',
    !day.inMonth && 'border-dashed bg-transparent',
  );
  return (
    <li data-month-day={day.day} data-today={day.today || undefined} className="min-w-0">
      {busy ? (
        <button
          type="button"
          onClick={() => open({ kind: 'release-board' })}
          className={cx(look, 'cursor-pointer hover:border-border-strong hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring')}
        >
          {body}
        </button>
      ) : (
        <div className={look}>
          {body}
        </div>
      )}
    </li>
  );
}

/** O calendário do mês, com as setas para o mês de antes e o de depois. */
function MonthCalendar({ week = false }: { week?: boolean }): ReactNode {
  const { snapshot, now, systemId } = useApp();
  const current = useMemo(() => dayInZone(now).slice(0, 7), [now]);
  const [month, setMonth] = useState(current);
  const view = useMemo(() => releaseMonth(snapshot, { now, systemId, month }), [snapshot, now, systemId, month]);
  // No Dashboard (0.128.0), só a semana de hoje; o mês inteiro, com as setas e a legenda, abre no modal "Ver o mês".
  const thisWeek = view.weeks.find((each) => each.some((day) => day.today)) ?? view.weeks[0] ?? [];
  if (week)
    return (
      <section aria-label={d.calendar} data-month={view.month} data-week-strip className="@container/cal flex min-w-0 flex-col gap-1.5">
        <div aria-hidden className="grid grid-cols-7 gap-1 text-center text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase">
          {MONTH_WEEKDAYS.map((weekday) => (
            <span key={weekday}>{WEEKDAYS[weekday]}</span>
          ))}
        </div>
        <ol className="grid grid-cols-7 gap-1">
          {thisWeek.map((day) => (
            <MonthCell key={day.day} day={day} />
          ))}
        </ol>
      </section>
    );
  return (
    <section aria-label={d.calendar} data-month={view.month} className="@container/cal flex min-w-0 flex-col gap-1.5">
      <div className="flex items-center gap-1">
        <Button size="sm" variant="ghost" className="w-8 px-0" aria-label={d.monthPrevious} title={d.monthPrevious} onClick={() => setMonth((each) => shiftMonth(each, -1))} icon={<ChevronLeft aria-hidden className="size-4" />} />
        <p className="min-w-0 flex-1 text-center text-sm">
          <span className="font-semibold">{monthName(view.month)}</span>
          <span className="text-muted-foreground"> · {d.monthReleases(view.releases)}</span>
        </p>
        {month === current ? null : (
          <Button size="sm" variant="ghost" onClick={() => setMonth(current)}>
            {d.monthToday}
          </Button>
        )}
        <Button size="sm" variant="ghost" className="w-8 px-0" aria-label={d.monthNext} title={d.monthNext} onClick={() => setMonth((each) => shiftMonth(each, 1))} icon={<ChevronRight aria-hidden className="size-4" />} />
      </div>
      <div aria-hidden className="grid grid-cols-7 gap-1 text-center text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase">
        {MONTH_WEEKDAYS.map((weekday) => (
          <span key={weekday}>{WEEKDAYS[weekday]}</span>
        ))}
      </div>
      <ol className="grid grid-cols-7 gap-1">
        {view.weeks.flat().map((day) => (
          <MonthCell key={day.day} day={day} />
        ))}
      </ol>
      <ul aria-label={d.calendar} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.6875rem] text-muted-foreground">
        {(['release', 'hotfix', 'homolog', 'notice'] as const).map((kind) => {
          const Icon = EVENT_ICON[kind];
          return (
            <li key={kind} className="flex items-center gap-1">
              <Icon aria-hidden className={cx('size-3', EVENT_TONE[kind])} />
              {d.legend[kind]}
            </li>
          );
        })}
        <li className="flex items-center gap-1">
          <Snowflake aria-hidden className="size-3 text-primary" />
          {d.legend.frozen}
        </li>
      </ul>
    </section>
  );
}

function issueText(issue: ReleaseIssue, noConsent: number): string {
  return issue === 'consent' ? d.issue.consent(noConsent) : d.issue[issue];
}

/**
 * O que sobe (0.124.0, item 3 da lista do João): a próxima Subida, se está pronta e o que falta (de acordo, conflito,
 * emergencial), com os próximos dias úteis embaixo. Um clique abre a Gestão de release.
 */
export function ReleasePanel(): ReactNode {
  const { snapshot, now, open } = useApp();
  const board = useReleaseBoard();
  const id = useId();
  const next = useMemo(() => nextRelease(board, snapshot.releases, snapshot.tasks), [board, snapshot.releases, snapshot.tasks]);
  const at = board.next ? new Date(board.next.at) : undefined;
  const blocking = next ? next.issues.filter(blocksRelease) : [];
  return (
    <Panel aria-labelledby={id} data-tour="environments" data-release-panel className="gap-2 px-3 py-3">
      <header className="flex items-center justify-between gap-2">
        <h2 id={id} title={d.releaseHint} className="flex items-center gap-1.5 text-sm font-semibold">
          <Rocket aria-hidden className="size-3.5" />
          {d.release}
        </h2>
        <Button size="sm" variant="ghost" icon={<ArrowUpRight aria-hidden className="size-3.5" />} onClick={() => navigate({ screen: 'promotions' })}>
          {d.openWeek}
        </Button>
      </header>
      {next && at ? (
        <button
          type="button"
          data-next-release
          data-ready={blocking.length === 0 || undefined}
          onClick={() => open({ kind: 'release-board' })}
          className={cx(
            'flex min-w-0 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-2.5 py-2 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring',
            blocking.length > 0 ? 'border-warning/60 bg-warning-soft/40' : 'border-success/40',
          )}
        >
          <span className="flex items-baseline gap-1.5">
            <span className="font-heading text-xl leading-none font-semibold tabular-nums">{clock(at)}</span>
            <span className="text-caption text-muted-foreground">
              {dayLabel(at, now)} · {d.releaseTasks(next.release.taskIds.length)}
            </span>
          </span>
          <span className="flex min-w-0 flex-wrap gap-1">
            {blocking.length === 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-1.5 text-caption font-medium text-success">
                <ShieldCheck aria-hidden className="size-3" />
                {d.releaseReady}
              </span>
            ) : null}
            {next.issues.map((issue) => (
              <span
                key={issue}
                data-release-issue={issue}
                className={cx(
                  'inline-flex items-center gap-1 rounded-full px-1.5 text-caption font-medium',
                  issue === 'emergency' ? 'bg-destructive-soft text-destructive' : 'bg-warning-soft text-warning',
                )}
              >
                {issue === 'emergency' ? <Flame aria-hidden className="size-3" /> : <AlertTriangle aria-hidden className="size-3" />}
                {issueText(issue, next.noConsent)}
              </span>
            ))}
          </span>
        </button>
      ) : null}
      {/* A semana de hoje (0.128.0); o mês inteiro abre no modal. */}
      <MonthCalendar week />
      <ModalButton
        id="month"
        title={d.calendar}
        width="xl"
        trigger={(show) => (
          <Button size="sm" variant="ghost" className="self-start" icon={<CalendarDays aria-hidden className="size-3.5" />} onClick={show} data-month-open>
            {d.monthOpen}
          </Button>
        )}
      >
        <MonthCalendar />
      </ModalButton>
    </Panel>
  );
}

/* ---------------------------------------------------------- homologação */

/** Quantas linhas a homologação mostra antes do "+N". */
const HOMOLOG = 5;

/** A homologação (item 4): o que está lá, há quanto tempo, e o que está sem de acordo, esquecido ou com choque. */
export function HomologPanel(): ReactNode {
  const { snapshot, now, open } = useApp();
  const board = useReleaseBoard();
  const id = useId();
  const lines = useMemo(() => homologLines(board, snapshot.tasks, now), [board, snapshot.tasks, now]);
  return (
    <Panel aria-labelledby={id} data-homolog-panel className="gap-1.5 px-3 py-3">
      <header className="flex items-center justify-between gap-2">
        <h2 id={id} title={d.homologHint} className="flex items-center gap-1.5 text-sm font-semibold">
          <FlaskConical aria-hidden className="size-3.5" />
          {d.homolog}
          <span className="font-normal text-muted-foreground tabular-nums">{lines.length}</span>
        </h2>
      </header>
      {lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">{d.homologEmpty}</p>
      ) : (
        <ul className="flex flex-col">
          {lines.slice(0, HOMOLOG).map((line) => (
            <li key={line.item.key} data-homolog-line={line.item.title} className="min-w-0">
              <button
                type="button"
                onClick={() => (line.item.taskId ? open({ kind: 'peek', target: { kind: 'task', taskId: line.item.taskId } }) : open({ kind: 'release-board' }))}
                className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className="w-14 shrink-0 text-caption text-muted-foreground tabular-nums">{line.days !== undefined ? d.days(line.days) : ''}</span>
                <span className="min-w-0 flex-1 truncate text-caption text-foreground/80">
                  {line.item.cardId !== undefined ? `#${line.item.cardId} ` : ''}
                  {line.item.title}
                  {line.item.owner ? <span className="text-muted-foreground"> · {line.item.owner}</span> : null}
                </span>
                {line.item.stale ? <Chip tone="warn">{d.stale}</Chip> : null}
                {line.noConsent ? <Chip tone="warn">{d.noConsent}</Chip> : null}
                {line.item.clash ? <Chip tone="bad">{d.clash}</Chip> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
      {lines.length > HOMOLOG ? <MoreLink text={d.homologMore(lines.length - HOMOLOG)} onClick={() => open({ kind: 'release-board' })} /> : null}
    </Panel>
  );
}

function Chip({ tone, children }: { tone: 'warn' | 'bad'; children: ReactNode }): ReactNode {
  return <span className={cx('shrink-0 rounded-full px-1.5 text-caption font-medium', tone === 'bad' ? 'bg-destructive-soft text-destructive' : 'bg-warning-soft text-warning')}>{children}</span>;
}

function MoreLink({ text, onClick }: { text: string; onClick: () => void }): ReactNode {
  return (
    <button type="button" onClick={onClick} className="min-h-6 cursor-pointer self-start rounded px-1.5 text-caption text-muted-foreground underline-offset-2 hover:underline">
      {text}
    </button>
  );
}

/* ------------------------------------------------------------ pipelines */


/** As pipelines falhando (item 5): só as que quebraram, com a etapa onde pararam. Some quando não há nenhuma. */
/** As pipelines que quebraram, no sistema escolhido: o mesmo número no indicador e no painel. */
export function useFailingPipelines(): BoardRow[] {
  const { snapshot } = useApp();
  const inSystem = useSystemFilter();
  return useMemo(() => failingPipelines(snapshot.pipelines.filter((pipeline) => inSystem(pipeline.systemId)), ownedRuns(snapshot)), [snapshot, inSystem]);
}

/**
 * As pipelines falhando, inteiras, num modal (0.128.0): o bloco "Pipelines falhando" saiu do Dashboard porque
 * repetia o indicador do mesmo nome; o clique no indicador abre isto.
 */
export function FailingPipelinesDialog({ onClose }: { onClose: () => void }): ReactNode {
  const rows = useFailingPipelines();
  return (
    <Modal
      title={d.pipelines}
      width="lg"
      onClose={onClose}
      footer={
        <Button variant="ghost" icon={<ArrowUpRight aria-hidden className="size-4" />} onClick={() => closeAnd(onClose, () => navigate({ screen: 'pipelines' }))}>
          {d.pipelinesOpenAll}
        </Button>
      }
    >
      <ul data-pipelines-panel className="-mx-1 flex flex-col">
        {rows.length === 0 ? <li className="px-1.5 text-sm text-muted-foreground">{t.clareza.kpis.allGood}</li> : null}
        {rows.map((row) => (
          <li key={row.pipeline.id} data-failing-pipeline={row.pipeline.name} className="min-w-0">
            <button
              type="button"
              onClick={() => closeAnd(onClose, () => navigate({ screen: 'pipelines', pipelineId: row.pipeline.id }))}
              className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
            >
              <XCircle aria-hidden className="size-4 shrink-0 text-destructive" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{row.pipeline.name}</span>
              {row.stoppedAt ? <span className="shrink-0 truncate text-caption text-muted-foreground">{d.pipelinesAt(row.stoppedAt.label || row.stoppedAt.technicalName)}</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/** Fecha o modal e só então vai para a outra tela. */
function closeAnd(close: () => void, then: () => void): void {
  close();
  window.setTimeout(then, 0);
}

/* ------------------------------------------------------- tarefas paradas */

const STALLED = 4;

/** As tarefas paradas (item 7): as suas que não andam há dias. Some quando não há nenhuma. */
export function StalledPanel(): ReactNode {
  const { snapshot, now, systemId, open } = useApp();
  const id = useId();
  const tasks = useMemo(() => stalledTasks(snapshot, now, systemId), [snapshot, now, systemId]);
  if (tasks.length === 0) return null;
  return (
    <Panel aria-labelledby={id} data-stalled-panel className="gap-1.5 px-3 py-3">
      <header className="flex items-center justify-between gap-2">
        <h2 id={id} title={d.stalledHint} className="flex items-center gap-1.5 text-sm font-semibold">
          <Hourglass aria-hidden className="size-3.5 text-warning" />
          {d.stalled}
          <span className="font-normal text-muted-foreground tabular-nums">{tasks.length}</span>
        </h2>
      </header>
      <ul className="flex flex-col">
        {tasks.slice(0, STALLED).map(({ task, days }) => (
          <li key={task.id} data-stalled-task={task.title} className="min-w-0">
            <button
              type="button"
              onClick={() => open({ kind: 'peek', target: { kind: 'task', taskId: task.id } })}
              className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span className="w-14 shrink-0 text-caption font-medium text-warning tabular-nums">{d.days(days)}</span>
              <span className="min-w-0 flex-1 truncate text-caption text-foreground/80">
                {task.cardId !== undefined ? `#${task.cardId} ` : ''}
                {task.title}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {tasks.length > STALLED ? <MoreLink text={d.stalledMore(tasks.length - STALLED)} onClick={() => navigate({ screen: 'tasks' })} /> : null}
    </Panel>
  );
}

/* ---------------------------------------------------------------- o time */

/** Quantas pessoas a lista mostra antes do "+N no time todo". */
const PEOPLE = 8;

const PULSE_DOT: Record<TeamMember['pulse'], string> = {
  now: 'bg-success motion-safe:animate-pulse',
  today: 'bg-primary',
  week: 'bg-muted-foreground/60',
  quiet: 'bg-border-strong',
};

/** O que a pessoa está fazendo, numa linha: o trabalho mais recente (o card, ou o último commit). */
function doingOf(member: TeamMember): string | undefined {
  const works = [...member.fronts.flatMap((front) => front.works), ...member.loose];
  return works.sort((a, b) => b.lastAt.localeCompare(a.lastAt))[0]?.title;
}

function TeamLine({ member }: { member: TeamMember }): ReactNode {
  const { open } = useApp();
  const doing = doingOf(member);
  const pulse = t.team.pulse[member.pulse];
  // Quem está travado vem primeiro e com destaque (0.124.0, item 6 da lista).
  const stuck = isStuck(member);
  return (
    <li data-team-line={member.name} data-stuck={stuck || undefined} className="min-w-0">
      <button
        type="button"
        onClick={() => open({ kind: 'team-person', personKey: member.key })}
        className={cx(
          'flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring',
          stuck && 'bg-warning-soft/50',
        )}
      >
        <span className="relative shrink-0">
          <Avatar name={member.name} size="sm" />
          <span aria-hidden title={pulse} className={cx('absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-card', PULSE_DOT[member.pulse])} />
        </span>
        <span className="w-24 shrink-0 truncate text-sm font-medium">{member.mine ? t.team.you : member.name}</span>
        <span className={cx('min-w-0 flex-1 truncate text-caption', doing ? 'text-foreground/80' : 'text-muted-foreground')}>{doing ?? d.teamNothing}</span>
        {stuck && member.counts.failed === 0 ? (
          <span title={d.teamStuckHint} className="shrink-0 rounded-full bg-warning-soft px-1.5 text-caption font-medium text-warning">
            {d.teamStuck}
          </span>
        ) : null}
        {member.counts.failed > 0 ? (
          <span className="shrink-0 rounded-full bg-destructive-soft px-1.5 text-caption font-medium text-destructive">{d.teamFailed(member.counts.failed)}</span>
        ) : null}
        <span className="sr-only">
          . {pulse}. {t.team.openPerson(member.name)}
        </span>
      </button>
    </li>
  );
}

/**
 * O time numa linha por pessoa (0.115.0, pedido do João: "para cada pessoa do
 * time saber o que cada um está fazendo"). Um clique abre tudo da pessoa; "Ver
 * o time todo" abre o painel inteiro, com as frentes e as branches, num modal.
 */
export function TeamLines(): ReactNode {
  const { snapshot, open } = useApp();
  const { shown } = useTeamMembers();
  const id = useId();
  // Sem o time lido ainda, o painel inteiro sabe dizer o que falta (conectar, atualizar).
  if (!snapshot.team) return <TeamPanel />;
  const people = teamOrder(shown);
  return (
    <Panel aria-labelledby={id} data-tour="team" className="gap-1.5 px-3 py-3">
      <header className="flex items-center justify-between gap-2">
        <h2 id={id} className="flex items-center gap-1.5 text-sm font-semibold">
          <Users aria-hidden className="size-3.5" />
          {d.team}
        </h2>
        <Button size="sm" variant="ghost" icon={<ArrowUpRight aria-hidden className="size-3.5" />} onClick={() => open({ kind: 'team' })}>
          {d.teamAll}
        </Button>
      </header>
      {people.length === 0 ? (
        <p className="text-sm text-muted-foreground">{d.teamEmpty}</p>
      ) : (
        <ul data-team-lines className="flex flex-col">
          {people.slice(0, PEOPLE).map((member) => (
            <TeamLine key={member.key} member={member} />
          ))}
        </ul>
      )}
      {people.length > PEOPLE ? (
        <button type="button" onClick={() => open({ kind: 'team' })} className="cursor-pointer self-start rounded px-1.5 text-caption text-muted-foreground underline-offset-2 hover:underline">
          {d.teamMore(people.length - PEOPLE)}
        </button>
      ) : null}
    </Panel>
  );
}
