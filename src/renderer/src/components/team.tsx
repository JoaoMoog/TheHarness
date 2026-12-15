import { CalendarClock, CircleCheck, ExternalLink, GitBranch, GitPullRequest, LoaderCircle, Lock, RefreshCw, TriangleAlert, Users, X } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { EnvironmentId, Task } from '@shared/domain/model';
import { inHomologation, myFiles, teamOverlaps, teamPeople } from '@shared/domain/delivery/team';
import type { ChangedFile, TeamBranch, TeamOverlap, TeamPerson } from '@shared/domain/delivery/team';
import { currentNotices, noticeState } from '@shared/domain/delivery/homolog-notice';
import type { HomologNotice } from '@shared/domain/delivery/homolog-notice';
import { dayAndTime, timeAgo } from '@shared/presentation/format/dates';
import { matches, pageOf } from '@shared/kernel/page';
import { Avatar, Button, Code, Panel, cx } from '@/components/kit';
import { ListSearch, Pager } from '@/components/pager';
import { useApp } from '@/lib/app';
import { EmptyState, HelpTip } from '@/components/help';
import { t } from '@/textos';
import { Skeleton } from '@/components/motion';

/**
 * O time: o que cada pessoa está fazendo (as branches de cada um, lidas do
 * Azure DevOps), quem mexe nos mesmos arquivos que uma subida e os avisos de
 * homologação.
 */

const m = t.team;
const PAGE = 5;

/* ------------------------------------------------------- pedacinhos */

function PipelineDot({ branch }: { branch: TeamBranch }): ReactNode {
  const pipeline = branch.pipeline;
  if (!pipeline) return null;
  const icon =
    pipeline.status === 'running' ? (
      <LoaderCircle aria-hidden className="size-3 animate-spin text-kind-pipeline" />
    ) : pipeline.status === 'succeeded' ? (
      <CircleCheck aria-hidden className="size-3 text-success" />
    ) : pipeline.status === 'failed' ? (
      <X aria-hidden className="size-3 text-destructive" />
    ) : (
      <X aria-hidden className="size-3 text-muted-foreground" />
    );
  return (
    <span className="inline-flex items-center gap-1 text-[0.6875rem] text-muted-foreground" title={`${pipeline.name} · ${m.pipeline[pipeline.status]}`}>
      {icon}
      {m.pipeline[pipeline.status]}
    </span>
  );
}

function Where({ branch }: { branch: TeamBranch }): ReactNode {
  return (
    <>
      {inHomologation(branch) && branch.reached.includes('hml') ? <span className="rounded bg-kind-release/20 px-1.5 text-[0.6875rem] font-semibold text-kind-release">{m.inHomolog}</span> : null}
      {!branch.reached.includes('hml') && branch.reached.includes('dev') ? <span className="rounded bg-muted px-1.5 text-[0.6875rem] font-medium text-muted-foreground">{m.inDev}</span> : null}
      {branch.pullRequest ? (
        <span className="inline-flex items-center gap-0.5 rounded bg-kind-pr/15 px-1.5 text-[0.6875rem] font-medium text-kind-pr">
          <GitPullRequest aria-hidden className="size-3" />
          {m.prTo(branch.pullRequest.environment ? t.environment[branch.pullRequest.environment] : branch.pullRequest.target)}
        </span>
      ) : null}
    </>
  );
}

/* ----------------------------------------------- o painel da Sala */

/** Quanto cada branch de um colega cruza com o que a própria pessoa está mudando. */
function useCrossings(): Map<string, TeamOverlap> {
  const { snapshot } = useApp();
  return useMemo(() => {
    const team = snapshot.team;
    const mine = myFiles(team);
    return new Map(teamOverlaps(mine, team, { environment: 'hml' }).map((overlap) => [overlap.branch.id, overlap]));
  }, [snapshot.team]);
}

function BranchRow({ branch, crossing }: { branch: TeamBranch; crossing?: TeamOverlap }): ReactNode {
  const { open, now } = useApp();
  return (
    <li>
      <button
        type="button"
        onClick={() => open({ kind: 'peek', target: { kind: 'team-branch', branchId: branch.id } })}
        className="flex w-full cursor-pointer flex-col gap-1 rounded-md px-2 py-1.5 text-left hover:bg-muted"
      >
        <span className="flex min-w-0 items-center gap-1.5 text-sm">
          <GitBranch aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate font-medium">{branch.branch}</span>
          <span className="shrink-0 text-xs text-muted-foreground">· {branch.repository}</span>
        </span>
        <span className="truncate pl-5 text-xs text-muted-foreground" title={branch.lastCommit}>
          “{branch.lastCommit}” · {timeAgo(branch.lastCommitAt, now)}
        </span>
        <span className="flex flex-wrap items-center gap-1.5 pl-5">
          <Where branch={branch} />
          <PipelineDot branch={branch} />
          {crossing && crossing.sameFiles.length > 0 ? (
            <span className={cx('inline-flex items-center gap-1 rounded px-1.5 text-[0.6875rem] font-semibold', crossing.level === 'high' ? 'bg-destructive-soft text-destructive' : 'bg-warning-soft text-warning')}>
              <TriangleAlert aria-hidden className="size-3" />
              {m.overlapsYou(crossing.sameFiles.length)}
            </span>
          ) : crossing ? (
            <span className="rounded bg-muted px-1.5 text-[0.6875rem] font-medium text-muted-foreground">{m.sameFolderYou}</span>
          ) : null}
        </span>
      </button>
    </li>
  );
}

function PersonRow({ person, crossings }: { person: TeamPerson; crossings: Map<string, TeamOverlap> }): ReactNode {
  const { now } = useApp();
  return (
    <li className="flex flex-col gap-1 border-b border-border/60 px-4 py-2.5 last:border-b-0">
      <div className="flex items-center gap-2">
        <Avatar name={person.name} size="sm" />
        <span className="truncate text-sm font-semibold">{person.mine ? m.you : person.name}</span>
        <span className="ml-auto shrink-0 text-xs text-muted-foreground">
          {m.branches(person.branches.length)} · {timeAgo(person.lastAt, now)}
        </span>
      </div>
      <ul className="flex flex-col">
        {person.branches.map((branch) => (
          <BranchRow key={branch.id} branch={branch} crossing={crossings.get(branch.id)} />
        ))}
      </ul>
    </li>
  );
}

/** Quem do time está mexendo em quê, agora: uma pessoa por linha, com as branches dela. */
export function TeamPanel(): ReactNode {
  const { api, snapshot, now, features } = useApp();
  const id = useId();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const crossings = useCrossings();
  const team = snapshot.team;
  const people = useMemo(() => teamPeople(team), [team]);
  const shown = people.filter((person) => matches(query, person.name, ...person.branches.flatMap((branch) => [branch.branch, branch.repository, ...branch.files])));
  const current = pageOf(shown, page, PAGE);

  async function refresh(): Promise<void> {
    setBusy(true);
    try {
      await api.refreshTeam();
    } finally {
      setBusy(false);
    }
  }

  const hint = (
    <span className="flex items-center gap-2">
      <span>{team ? m.hint(timeAgo(team.checkedAt, now)) : m.never}</span>
      {features.pipelines ? (
        <button type="button" onClick={() => void refresh()} disabled={busy} className="inline-flex cursor-pointer items-center gap-1 rounded px-1 font-medium text-foreground underline-offset-2 hover:underline disabled:opacity-60">
          <RefreshCw aria-hidden className={cx('size-3', busy && 'animate-spin')} />
          {busy ? m.refreshing : m.refresh}
        </button>
      ) : null}
    </span>
  );

  return (
    <Panel aria-labelledby={id} data-tour="team" className="gap-0 py-0">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 pt-3.5 pb-2">
        <h2 id={id} className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <Users aria-hidden className="size-3.5" />
          {m.title}
        </h2>
        <HelpTip topic="team" className="mr-auto -ml-2" />
        <span className="text-xs font-medium text-muted-foreground">{hint}</span>
      </header>
      {!team ? (
        features.pipelines ? (
          <p className="px-4 pb-4 text-sm text-muted-foreground">{m.never}</p>
        ) : (
          <EmptyState needs={['azure']} connectText={t.help.empty.blocks.team} quietText={m.notConnected} />
        )
      ) : people.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-muted-foreground">{m.empty(team.days)}</p>
      ) : (
        <>
          {people.length > PAGE ? (
            <div className="px-4 pb-2">
              <ListSearch
                label={m.search}
                value={query}
                onChange={(value) => {
                  setQuery(value);
                  setPage(0);
                }}
              />
            </div>
          ) : null}
          <ul>
            {current.items.map((person) => (
              <PersonRow key={person.name} person={person} crossings={crossings} />
            ))}
          </ul>
          {shown.length === 0 ? <p className="px-4 pb-3 text-sm text-muted-foreground">{m.noMatch}</p> : null}
          <div className="px-4 pb-3">
            <Pager label={m.title} page={current} onPage={setPage} />
          </div>
        </>
      )}
      {team && team.problems.length > 0 ? <p className="px-4 pb-3 text-caption text-warning">{m.problems(team.problems.map((problem) => problem.repository).join(', '))}</p> : null}
    </Panel>
  );
}

/* ------------------------------------------- a branch, numa janela */

const SHOWN_FILES = 12;

export function TeamBranchPeek({ branchId }: { branchId: string }): ReactNode {
  const { snapshot, now } = useApp();
  const branch = snapshot.team?.branches.find((each) => each.id === branchId);
  const crossing = useCrossings().get(branchId);
  if (!branch) return <p className="text-sm text-muted-foreground">{m.never}</p>;
  const same = new Set(crossing?.sameFiles ?? []);
  const files = [...branch.files].sort((a, b) => Number(same.has(b)) - Number(same.has(a)) || a.localeCompare(b));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2">
          <Avatar name={branch.author} size="sm" />
          <span className="font-semibold">{branch.mine ? m.you : branch.author}</span>
          <span className="text-sm text-muted-foreground">· {branch.repository}</span>
        </p>
        <p className="text-sm text-muted-foreground">{m.lastCommit(branch.author, timeAgo(branch.lastCommitAt, now))}</p>
        <blockquote className="rounded-md border-l-[3px] border-border-strong bg-muted px-3 py-2 text-sm">{branch.lastCommit}</blockquote>
        <p className="flex flex-wrap items-center gap-1.5">
          <Where branch={branch} />
          <PipelineDot branch={branch} />
        </p>
      </div>
      {crossing && crossing.sameFiles.length > 0 ? (
        <section className="flex flex-col gap-1.5 rounded-md bg-warning-soft px-3.5 py-2.5">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <TriangleAlert aria-hidden className="size-4 text-warning" />
            {m.sameAsYou}
          </h3>
          <ul className="flex flex-wrap gap-1">
            {crossing.sameFiles.map((path) => (
              <li key={path}>
                <Code className="text-xs">{path}</Code>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="flex flex-col gap-1.5">
        <h3 className="text-sm font-semibold">{m.allFiles}</h3>
        <p className="text-caption text-muted-foreground">{m.files(branch.files.length, Boolean(branch.filesCut))}</p>
        <ul className="flex flex-col gap-0.5">
          {files.slice(0, SHOWN_FILES).map((path) => (
            <li key={path}>
              <Code className={cx('text-xs', same.has(path) && 'text-warning')}>{path}</Code>
            </li>
          ))}
        </ul>
        {files.length > SHOWN_FILES ? <p className="text-caption text-muted-foreground">{m.moreFiles(files.length - SHOWN_FILES)}</p> : null}
      </section>
      <div className="flex flex-wrap gap-2">
        {branch.pullRequest ? (
          <a href={branch.pullRequest.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium underline underline-offset-2">
            <ExternalLink aria-hidden className="size-3.5" />
            {m.openPr} #{branch.pullRequest.id}
          </a>
        ) : null}
        {branch.pipeline?.url ? (
          <a href={branch.pipeline.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium underline underline-offset-2">
            <ExternalLink aria-hidden className="size-3.5" />
            {m.openPipeline}
          </a>
        ) : null}
      </div>
      <p className="text-caption text-muted-foreground">{m.how}</p>
    </div>
  );
}

/* ------------------------------------ quem mais mexe, antes de subir */

/**
 * Antes de subir: quem do time mexe nos mesmos arquivos (ou na mesma pasta)
 * que a tarefa. Os arquivos da tarefa vêm do Git deste computador, quando o
 * repositório está clonado, ou do que o Azure diz da branch dela.
 */
export function TeamOverlapSection({ task, environment }: { task: Task; environment: EnvironmentId }): ReactNode {
  const { api, snapshot } = useApp();
  const team = snapshot.team;
  const branches = useMemo(
    () =>
      task.repositories.flatMap((entry) => {
        const repository = snapshot.repositories.find((candidate) => candidate.id === entry.repositoryId);
        return repository && entry.branch ? [{ repository: repository.name, branch: entry.branch }] : [];
      }),
    [task.repositories, snapshot.repositories],
  );
  const fromAzure = useMemo(() => myFiles(team, branches), [team, branches]);
  const [fromGit, setFromGit] = useState<ChangedFile[] | null>(null);
  const key = `${task.id}:${environment}`;

  useEffect(() => {
    let current = true;
    setFromGit(null);
    api.assessRisk({ taskIds: [task.id], environment }).then(
      (facts) => current && setFromGit(facts.files.map((file) => ({ repository: file.repository, path: file.path }))),
      () => current && setFromGit([]),
    );
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, key]);

  if (!team) return null;
  const files = fromGit && fromGit.length > 0 ? fromGit : fromAzure;
  const overlaps = teamOverlaps(files, team, { skip: branches, environment });
  const loading = fromGit === null && fromAzure.length === 0;

  return (
    <section className="flex flex-col gap-2.5" aria-live="polite">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        <Users aria-hidden className="size-4 text-muted-foreground" />
        {m.overlap.title}
      </h3>
      {loading ? (
        <Skeleton lines={2} label={m.overlap.loading} />
      ) : overlaps.length === 0 ? (
        <p className="flex items-start gap-2 rounded-md bg-muted px-3.5 py-2.5 text-sm">
          <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
          {m.overlap.none}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {overlaps.slice(0, 4).map((overlap) => (
            <li
              key={overlap.branch.id}
              className={cx('flex flex-col gap-1 rounded-md px-3.5 py-2.5', overlap.level === 'high' ? 'bg-destructive-soft' : overlap.level === 'medium' ? 'bg-warning-soft' : 'bg-muted')}
            >
              <span className="flex flex-wrap items-center gap-2 text-sm">
                <TriangleAlert aria-hidden className={cx('size-4 shrink-0', overlap.level === 'high' ? 'text-destructive' : overlap.level === 'medium' ? 'text-warning' : 'text-muted-foreground')} />
                <span className="font-semibold">{m.overlap.who(overlap.branch.author, overlap.branch.branch)}</span>
                <Where branch={overlap.branch} />
              </span>
              <span className="text-sm">{m.overlap.level[overlap.level]}</span>
              <span className="flex flex-wrap gap-1">
                {(overlap.sameFiles.length > 0 ? overlap.sameFiles : overlap.sameFolder).slice(0, 4).map((path) => (
                  <Code key={path} className="text-xs">
                    {path.split('/').slice(-2).join('/')}
                  </Code>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
      {overlaps.length > 0 ? <p className="text-caption text-muted-foreground">{environment === 'hml' && overlaps.some((overlap) => overlap.level === 'high') ? m.overlap.adviceHomolog : m.overlap.advice}</p> : null}
    </section>
  );
}

/* ----------------------------------------------- avisos de homologação */

/** Os avisos que estão valendo ou começam nos próximos dias, no alto da Sala. */
export function NoticeBanner(): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const [ending, setEnding] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const notices = currentNotices(snapshot.homologNotices, now);
  if (notices.length === 0) return null;

  async function finish(notice: HomologNotice): Promise<void> {
    setEnding(notice.id);
    try {
      await api.endHomologNotice(notice.id);
      notify(m.notice.ended);
    } finally {
      setEnding(null);
      setAsking(null);
    }
  }

  return (
    <ul className="flex flex-col gap-2" aria-label={m.notice.tag}>
      {notices.map((notice) => {
        const active = noticeState(notice, now) === 'active';
        const until = dayAndTime(notice.end, now).toLowerCase();
        return (
          <li
            key={notice.id}
            className={cx(
              // Uma faixa fina, numa linha: o que dizer cabe nela, e o resto aparece ao passar o mouse.
              'flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-1',
              active ? 'border-destructive/60 bg-destructive/10' : 'border-warning/60 bg-warning/10',
            )}
          >
            {active ? <Lock aria-hidden className="size-4 shrink-0 text-destructive" /> : <CalendarClock aria-hidden className="size-4 shrink-0 text-warning" />}
            <span className="text-sm font-semibold">{active ? m.notice.active(until) : m.notice.upcoming(dayAndTime(notice.start, now).toLowerCase())}</span>
            {(() => {
              const detail = `${notice.reason ? `“${notice.reason}” · ` : ''}${!active ? `${m.notice.window(dayAndTime(notice.start, now).toLowerCase(), until)} · ` : ''}${m.notice.by(notice.by)}`;
              return (
                <span title={detail} className="min-w-0 flex-1 truncate text-sm text-muted-foreground max-md:basis-full">
                  {detail}
                </span>
              );
            })()}
            <span className="ml-auto flex shrink-0 items-center gap-2">
              <a href={notice.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium underline underline-offset-2">
                <ExternalLink aria-hidden className="size-3.5" />
                {m.notice.openCard}
              </a>
              {asking === notice.id ? (
                <>
                  <span className="text-sm">{m.notice.endAsk}</span>
                  <Button size="sm" variant="primary" busy={ending === notice.id} onClick={() => void finish(notice)}>
                    {m.notice.endYes}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>
                    {m.notice.endNo}
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setAsking(notice.id)}>
                  {m.notice.finish}
                </Button>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
