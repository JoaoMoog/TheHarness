import { AlertTriangle, ArrowUpRight, CalendarClock, CircleDashed, Code2, Flame, FlaskConical, Loader2, Megaphone, Rocket, Server, ShieldCheck, Snowflake, Users } from 'lucide-react';
import { useId, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { EnvironmentId } from '@shared/domain/model';
import { PROD_DAYS, environmentsBoard } from '@shared/domain/control/environments-board';
import type { EnvironmentSummary, EnvironmentTone } from '@shared/domain/control/environments-board';
import type { BoardDay, BoardEvent } from '@shared/domain/delivery/release-board';
import type { TeamMember } from '@shared/domain/delivery/team-view';
import { clock } from '@shared/presentation/format/dates';
import { Avatar, Button, Panel, cx } from '@/components/kit';
import { useReleaseBoard } from '@/components/release-board';
import { TeamPanel, useTeamMembers } from '@/components/team';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

const d = t.clareza.dashboard;
const ENV_NAME = t.environment;
const WEEKDAYS = t.subidas.board.weekdays;
const EVENT_NAME = t.subidas.board.events;

/**
 * O painel da Sala (0.115.0, pedido do João: "a Sala de controle pode ter um
 * controle sobre tudo que está acontecendo nos ambientes... próximas subidas,
 * ter calendário, como se fosse um dashboard"). Os três ambientes, a semana
 * das subidas e o time numa linha por pessoa. O quadro inteiro das subidas
 * continua na tela delas: daqui, um clique leva até lá.
 */

const ENV_ICON: Record<EnvironmentId, typeof Server> = { dev: Code2, hml: FlaskConical, prod: Rocket };

const TONE_BORDER: Record<EnvironmentTone, string> = {
  bad: 'border-destructive/50',
  moving: 'border-kind-release/50',
  ok: 'border-success/40',
  empty: 'border-border',
};

const TONE_DOT: Record<EnvironmentTone, string> = {
  bad: 'bg-destructive',
  moving: 'bg-kind-release motion-safe:animate-pulse',
  ok: 'bg-success',
  empty: 'bg-border-strong',
};

/** Quantos títulos cada ambiente mostra: o painel cabe na tela. */
const TITLES = 3;

function EnvironmentCard({ summary }: { summary: EnvironmentSummary }): ReactNode {
  const { open } = useApp();
  const Icon = ENV_ICON[summary.environment];
  const name = ENV_NAME[summary.environment];
  const count = summary.here.length;
  // O que pede alguém vem primeiro; depois o que está subindo; depois o que está lá.
  const titles = [...summary.stuck, ...summary.moving, ...summary.here].filter((task, at, all) => all.findIndex((each) => each.id === task.id) === at).slice(0, TITLES);
  return (
    <li data-environment={summary.environment} data-tone={summary.tone} className={cx('flex min-w-0 flex-col gap-1.5 rounded-lg border bg-card p-2.5', TONE_BORDER[summary.tone])}>
      <button
        type="button"
        onClick={() => navigate({ screen: 'promotions' })}
        title={d.openEnvironment(name)}
        className="group flex min-w-0 cursor-pointer flex-col gap-1 rounded text-left focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className="flex items-center gap-1.5 text-caption font-medium text-muted-foreground">
          <Icon aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{name}</span>
          <span aria-hidden className={cx('ml-auto size-2 shrink-0 rounded-full', TONE_DOT[summary.tone])} />
        </span>
        <span className="flex items-baseline gap-1.5">
          <span className="font-heading text-2xl font-semibold tabular-nums leading-none group-hover:underline">{count}</span>
          <span className="truncate text-caption text-muted-foreground">
            {count === 0 ? d.empty : summary.environment === 'prod' ? d.hereProd(count, PROD_DAYS) : d.here(count)}
          </span>
        </span>
        <span className="sr-only">. {d.openEnvironment(name)}</span>
      </button>
      {summary.moving.length > 0 || summary.stuck.length > 0 ? (
        <p className="flex flex-wrap gap-1 text-caption">
          {summary.stuck.length > 0 ? (
            <span data-env-stuck className="inline-flex items-center gap-1 rounded-full bg-destructive-soft px-1.5 font-medium text-destructive">
              <AlertTriangle aria-hidden className="size-3" />
              {d.stuck(summary.stuck.length)}
            </span>
          ) : null}
          {summary.moving.length > 0 ? (
            <span data-env-moving className="inline-flex items-center gap-1 rounded-full bg-kind-release/10 px-1.5 font-medium text-kind-release">
              <Loader2 aria-hidden className="size-3 motion-safe:animate-spin" />
              {d.moving(summary.moving.length)}
            </span>
          ) : null}
        </p>
      ) : null}
      {titles.length > 0 ? (
        <ul className="flex min-w-0 flex-col">
          {titles.map((task) => (
            <li key={task.id} className="min-w-0">
              <button
                type="button"
                onClick={() => open({ kind: 'peek', target: { kind: 'task', taskId: task.id } })}
                title={d.openTask(task.title)}
                className="block min-h-6 w-full cursor-pointer truncate rounded text-left text-caption text-foreground/80 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              >
                {task.title}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function EnvironmentsPanel(): ReactNode {
  const { snapshot, now, systemId } = useApp();
  const id = useId();
  const board = useMemo(() => environmentsBoard(snapshot, now, systemId), [snapshot, now, systemId]);
  return (
    <Panel aria-labelledby={id} data-tour="environments" className="gap-2 px-3 py-3">
      <h2 id={id} title={d.environmentsHint} className="flex items-center gap-1.5 text-sm font-semibold">
        <Server aria-hidden className="size-3.5" />
        {d.environments}
      </h2>
      <ol data-environments className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {board.map((summary) => (
          <EnvironmentCard key={summary.environment} summary={summary} />
        ))}
      </ol>
    </Panel>
  );
}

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

export function WeekPanel(): ReactNode {
  const board = useReleaseBoard();
  const id = useId();
  return (
    <Panel aria-labelledby={id} data-tour="week" className="gap-2 px-3 py-3">
      <header className="flex items-center justify-between gap-2">
        <h2 id={id} title={d.weekHint} className="flex items-center gap-1.5 text-sm font-semibold">
          <CalendarClock aria-hidden className="size-3.5" />
          {d.week}
        </h2>
        <Button
          size="sm"
          variant="ghost"
          icon={<ArrowUpRight aria-hidden className="size-3.5" />}
          onClick={() => navigate({ screen: 'promotions' })}
        >
          {d.openWeek}
        </Button>
      </header>
      <ol data-week className="grid grid-cols-1 gap-1.5 sm:grid-cols-5">
        {board.days.map((day) => (
          <WeekDay key={day.day} day={day} />
        ))}
      </ol>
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
  return (
    <li data-team-line={member.name} className="min-w-0">
      <button
        type="button"
        onClick={() => open({ kind: 'team-person', personKey: member.key })}
        className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className="relative shrink-0">
          <Avatar name={member.name} size="sm" />
          <span aria-hidden title={pulse} className={cx('absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-card', PULSE_DOT[member.pulse])} />
        </span>
        <span className="w-24 shrink-0 truncate text-sm font-medium">{member.mine ? t.team.you : member.name}</span>
        <span className={cx('min-w-0 flex-1 truncate text-caption', doing ? 'text-foreground/80' : 'text-muted-foreground')}>{doing ?? d.teamNothing}</span>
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
  const people = [...shown].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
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
