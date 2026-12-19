import { AlertTriangle, ArrowUpRight, CircleDashed, Flame, FlaskConical, Hourglass, Megaphone, Rocket, ShieldCheck, Snowflake, Users, Workflow, XCircle } from 'lucide-react';
import { useId, useMemo } from 'react';
import type { ReactNode } from 'react';
import { blocksRelease, failingPipelines, homologLines, isStuck, nextRelease, stalledTasks, teamOrder } from '@shared/domain/control/dashboard';
import type { ReleaseIssue } from '@shared/domain/control/dashboard';
import { ownedRuns } from '@shared/domain/tasks/trail';
import type { BoardDay, BoardEvent } from '@shared/domain/delivery/release-board';
import type { TeamMember } from '@shared/domain/delivery/team-view';
import type { BoardRow } from '@shared/domain/delivery/pipeline-board';
import { clock, dayLabel } from '@shared/presentation/format/dates';
import { Avatar, Button, Panel, cx } from '@/components/kit';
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

/* ------------------------------------------------------------- a semana */

const EVENT_ICON: Record<BoardEvent['kind'], typeof Rocket> = { release: Rocket, hotfix: Flame, homolog: ShieldCheck, notice: Megaphone };
const EVENT_TONE: Record<BoardEvent['kind'], string> = {
  release: 'text-kind-release',
  hotfix: 'text-destructive',
  homolog: 'text-muted-foreground',
  notice: 'text-warning',
};
/** Quantas coisas cada dia mostra. */
const EVENTS = 3;

function WeekDay({ day }: { day: BoardDay }): ReactNode {
  const label = `${WEEKDAYS[day.weekday]} ${day.day.slice(8, 10)}`;
  return (
    <li
      data-week-day={day.day}
      className={cx('flex min-h-16 min-w-0 flex-col gap-1 rounded-lg border p-1.5', day.today ? 'border-primary/60 bg-primary/5' : 'border-border', day.frozen && 'bg-muted/60')}
    >
      <p className="flex items-center justify-between gap-1 text-caption">
        <span className={cx('font-semibold', day.today && 'text-primary')}>{label}</span>
        {day.frozen ? (
          <span title={d.frozen} className="text-primary">
            <Snowflake aria-hidden className="size-3" />
            <span className="sr-only">{d.frozen}</span>
          </span>
        ) : null}
      </p>
      {day.events.length === 0 ? (
        <p className="flex items-center gap-1 text-caption text-muted-foreground">
          <CircleDashed aria-hidden className="size-3" />
          {day.frozen ? d.frozen : d.free}
        </p>
      ) : (
        <ul className="flex min-w-0 flex-col gap-0.5">
          {day.events.slice(0, EVENTS).map((event) => {
            const Icon = EVENT_ICON[event.kind];
            return (
              <li key={`${event.kind}:${event.at}:${event.title}`} title={`${EVENT_NAME[event.kind]}: ${event.title}`} className="flex min-w-0 items-center gap-1 text-caption">
                <Icon aria-hidden className={cx('size-3 shrink-0', EVENT_TONE[event.kind])} />
                <span className="shrink-0 font-medium tabular-nums">{clock(new Date(event.at))}</span>
                <span className="truncate text-muted-foreground">{event.title}</span>
                <span className="sr-only">· {EVENT_NAME[event.kind]}</span>
              </li>
            );
          })}
          {day.events.length > EVENTS ? <li className="text-caption text-muted-foreground">{d.more(day.events.length - EVENTS)}</li> : null}
        </ul>
      )}
    </li>
  );
}

/** Os nomes do que falta para a Subida. */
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
      ) : (
        <p className="text-sm text-muted-foreground">{d.releaseNone}</p>
      )}
      <ol data-week className="grid grid-cols-1 gap-1.5 sm:grid-cols-5">
        {board.days.map((day) => (
          <WeekDay key={day.day} day={day} />
        ))}
      </ol>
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

const PIPELINES = 4;

/** As pipelines falhando (item 5): só as que quebraram, com a etapa onde pararam. Some quando não há nenhuma. */
/** As pipelines que quebraram, no sistema escolhido: o mesmo número no indicador e no painel. */
export function useFailingPipelines(): BoardRow[] {
  const { snapshot } = useApp();
  const inSystem = useSystemFilter();
  return useMemo(() => failingPipelines(snapshot.pipelines.filter((pipeline) => inSystem(pipeline.systemId)), ownedRuns(snapshot)), [snapshot, inSystem]);
}

export function FailingPipelinesPanel(): ReactNode {
  const id = useId();
  const rows = useFailingPipelines();
  if (rows.length === 0) return null;
  return (
    <Panel aria-labelledby={id} data-pipelines-panel className="gap-1.5 border-destructive/40 px-3 py-3">
      <header className="flex items-center justify-between gap-2">
        <h2 id={id} className="flex items-center gap-1.5 text-sm font-semibold">
          <Workflow aria-hidden className="size-3.5 text-destructive" />
          {d.pipelines}
          <span className="font-normal text-muted-foreground tabular-nums">{rows.length}</span>
        </h2>
      </header>
      <ul className="flex flex-col">
        {rows.slice(0, PIPELINES).map((row) => (
          <li key={row.pipeline.id} data-failing-pipeline={row.pipeline.name} className="min-w-0">
            <button
              type="button"
              onClick={() => navigate({ screen: 'pipelines', pipelineId: row.pipeline.id })}
              className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
            >
              <XCircle aria-hidden className="size-3.5 shrink-0 text-destructive" />
              <span className="min-w-0 flex-1 truncate text-caption font-medium">{row.pipeline.name}</span>
              {row.stoppedAt ? <span className="shrink-0 truncate text-caption text-muted-foreground">{d.pipelinesAt(row.stoppedAt.label || row.stoppedAt.technicalName)}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      {rows.length > PIPELINES ? <MoreLink text={d.pipelinesMore(rows.length - PIPELINES)} onClick={() => navigate({ screen: 'pipelines' })} /> : null}
    </Panel>
  );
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
