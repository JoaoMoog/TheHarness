import { CalendarClock, CircleCheck, ExternalLink, GitPullRequest, Layers, LoaderCircle, Lock, RefreshCw, TriangleAlert, UserCog, Users, X } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { EnvironmentId, Task } from '@shared/domain/model';
import { inHomologation, myFiles, teamOverlaps } from '@shared/domain/delivery/team';
import type { ChangedFile, TeamBranch, TeamOverlap } from '@shared/domain/delivery/team';
import { teamFeatures, teamMembers, teamOnly } from '@shared/domain/delivery/team-view';
import type { TeamFeature, TeamFront, TeamMember, TeamPulse, TeamWork } from '@shared/domain/delivery/team-view';
import { currentNotices, noticeState } from '@shared/domain/delivery/homolog-notice';
import type { HomologNotice } from '@shared/domain/delivery/homolog-notice';
import { dayAndTime, timeAgo } from '@shared/presentation/format/dates';
import { matches, pageOf } from '@shared/kernel/page';
import { Avatar, Button, Code, Panel, Segmented, cx } from '@/components/kit';
import { useRemembered } from '@/lib/remembered';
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
export function useCrossings(): Map<string, TeamOverlap> {
  const { snapshot } = useApp();
  return useMemo(() => {
    const team = snapshot.team;
    const mine = myFiles(team);
    return new Map(teamOverlaps(mine, team, { environment: 'hml' }).map((overlap) => [overlap.branch.id, overlap]));
  }, [snapshot.team]);
}

/** Lê o time a cada minuto enquanto o bloco está na tela e a janela está à vista: "quase ao vivo". */
const LIVE_MS = 60_000;

function useTeamLive(enabled: boolean): void {
  const { api, snapshot } = useApp();
  const checkedAt = snapshot.team?.checkedAt;
  useEffect(() => {
    if (!enabled) return;
    const read = (): void => {
      if (document.visibilityState === 'visible') void api.refreshTeam().catch(() => undefined);
    };
    // Ao abrir, uma leitura velha (mais de um minuto) é refeita já.
    if (!checkedAt || Date.now() - Date.parse(checkedAt) > LIVE_MS) read();
    const timer = window.setInterval(read, LIVE_MS);
    document.addEventListener('visibilitychange', read);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', read);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, enabled]);
}

/** As pessoas do time, com o que o líder escolheu. */
export function useTeamMembers(): { all: TeamMember[]; shown: TeamMember[] } {
  const { snapshot, now } = useApp();
  const roster = snapshot.settings.teamRoster;
  // O minuto basta: "mexendo agora" não precisa mudar a cada segundo.
  const minute = Math.floor(now.getTime() / 60_000);
  return useMemo(() => {
    const all = teamMembers(snapshot.team, new Date(minute * 60_000), { roster, includeMine: true });
    return { all, shown: teamOnly(all) };
  }, [snapshot.team, roster, minute]);
}

const PULSE_DOT: Record<TeamPulse, string> = {
  now: 'bg-success',
  today: 'bg-primary',
  week: 'bg-muted-foreground/60',
  quiet: 'bg-border-strong',
};

export function PulseLabel({ member }: { member: TeamMember }): ReactNode {
  const { now } = useApp();
  return (
    <span className="inline-flex items-center gap-1.5 text-caption text-muted-foreground">
      <span aria-hidden className={cx('size-2 shrink-0 rounded-full', PULSE_DOT[member.pulse], member.pulse === 'now' && 'motion-safe:animate-pulse')} />
      {m.pulse[member.pulse]}
      {member.lastAt ? <span className="max-sm:hidden">· {timeAgo(member.lastAt, now)}</span> : null}
    </span>
  );
}

export function ReachBadge({ work }: { work: TeamWork }): ReactNode {
  const tone =
    work.reach === 'homolog'
      ? 'bg-kind-release/20 text-kind-release'
      : work.reach === 'toHomolog' || work.reach === 'pr'
        ? 'bg-kind-pr/15 text-kind-pr'
        : work.reach === 'dev'
          ? 'bg-muted text-foreground'
          : 'bg-muted text-muted-foreground';
  return (
    <span className={cx('inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 text-[0.6875rem] font-medium', tone)}>
      {work.reach === 'pr' || work.reach === 'toHomolog' ? <GitPullRequest aria-hidden className="size-3" /> : null}
      {m.reach[work.reach]}
    </span>
  );
}

function WorkFlags({ work, crossings }: { work: TeamWork; crossings: Map<string, TeamOverlap> }): ReactNode {
  const crossing = work.branches.map((branch) => crossings.get(branch.id)).find(Boolean);
  return (
    <>
      <ReachBadge work={work} />
      {work.failed ? (
        <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-destructive-soft px-1.5 text-[0.6875rem] font-semibold text-destructive">
          <X aria-hidden className="size-3" />
          {m.pipeline.failed}
        </span>
      ) : work.running ? (
        <span className="inline-flex shrink-0 items-center gap-1 text-[0.6875rem] text-muted-foreground">
          <LoaderCircle aria-hidden className="size-3 animate-spin text-kind-pipeline" />
          {m.pipeline.running}
        </span>
      ) : null}
      {crossing && crossing.sameFiles.length > 0 ? (
        <span className={cx('inline-flex shrink-0 items-center gap-1 rounded px-1.5 text-[0.6875rem] font-semibold', crossing.level === 'high' ? 'bg-destructive-soft text-destructive' : 'bg-warning-soft text-warning')}>
          <TriangleAlert aria-hidden className="size-3" />
          {m.overlapsYou(crossing.sameFiles.length)}
        </span>
      ) : null}
    </>
  );
}

/** Um card (ou um trabalho sem card) numa linha: o número e o título, e até onde chegou. Clicar abre o card no app. */
export function WorkLine({ work, crossings }: { work: TeamWork; crossings: Map<string, TeamOverlap> }): ReactNode {
  const { open } = useApp();
  const card = work.card;
  const label = card ? (
    <>
      <span className="shrink-0 font-mono text-caption text-muted-foreground">#{card.id}</span>
      <span className="truncate">{card.title}</span>
    </>
  ) : (
    <span className="truncate text-muted-foreground">“{work.title}”</span>
  );
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 py-0.5 pl-5">
      {card ? (
        <button
          type="button"
          onClick={() => open({ kind: 'card-status', cardId: card.id, title: card.title })}
          aria-label={m.openCard(card.id, card.title)}
          className="flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded text-left text-sm hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          {label}
        </button>
      ) : (
        <span className="flex min-w-0 max-w-full items-center gap-1.5 text-sm">{label}</span>
      )}
      <span className="flex flex-wrap items-center gap-1.5">
        <WorkFlags work={work} crossings={crossings} />
      </span>
    </li>
  );
}

function FrontTitle({ front }: { front: Pick<TeamFront, 'feature' | 'key'> }): ReactNode {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-caption font-semibold text-foreground">
      <Layers aria-hidden className="size-3.5 shrink-0 text-kind-card" />
      <span className="truncate" title={front.feature?.title}>
        {front.feature ? front.feature.title : m.noFeature}
      </span>
      {front.feature ? <span className="shrink-0 font-normal text-muted-foreground">· {front.feature.type}</span> : null}
    </span>
  );
}

const FRONTS_SHOWN = 3;

/** Uma pessoa: o pulso, o resumo em números e as Features em que está, com os cards de cada uma. */
function MemberRow({ member, crossings }: { member: TeamMember; crossings: Map<string, TeamOverlap> }): ReactNode {
  const { open } = useApp();
  const counts = [
    member.counts.cards > 0 ? m.cards(member.counts.cards) : '',
    member.counts.prs > 0 ? m.prs(member.counts.prs) : '',
    member.counts.inHomolog > 0 ? m.inHomologCount(member.counts.inHomolog) : '',
  ].filter(Boolean);
  const fronts = member.fronts.slice(0, FRONTS_SHOWN);
  return (
    <li className="flex flex-col gap-1.5 border-b border-border/60 px-4 py-3 last:border-b-0" data-team-member={member.name}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <button
          type="button"
          onClick={() => open({ kind: 'team-person', personKey: member.key })}
          aria-label={m.openPerson(member.name)}
          className="flex min-w-0 cursor-pointer items-center gap-2 rounded text-left hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Avatar name={member.name} size="sm" />
          <span className="truncate text-sm font-semibold">{member.name}</span>
        </button>
        <PulseLabel member={member} />
      </div>
      {counts.length > 0 || member.counts.failed > 0 ? (
        <p className="-mt-1 flex flex-wrap items-center gap-x-2 pl-8 text-caption text-muted-foreground">
          {counts.length > 0 ? <span>{counts.join(' · ')}</span> : null}
          {member.counts.failed > 0 ? <span className="font-semibold text-destructive">{m.failedCount(member.counts.failed)}</span> : null}
        </p>
      ) : null}
      {member.fronts.length === 0 && member.loose.length === 0 ? <p className="pl-8 text-caption text-muted-foreground">{m.nothing}</p> : null}
      {fronts.map((front) => (
        <div key={front.key} className="flex min-w-0 flex-col pl-8">
          <FrontTitle front={front} />
          <ul className="flex flex-col">
            {front.works.slice(0, 3).map((work) => (
              <WorkLine key={work.card?.id ?? work.branches[0]?.id} work={work} crossings={crossings} />
            ))}
          </ul>
        </div>
      ))}
      {member.fronts.length > FRONTS_SHOWN || member.loose.length > 0 ? (
        <p className="flex flex-wrap gap-x-2 pl-8 text-caption text-muted-foreground">
          {member.fronts.length > FRONTS_SHOWN ? <span>{m.moreFronts(member.fronts.length - FRONTS_SHOWN)}</span> : null}
          {member.loose.length > 0 ? (
            <span className="min-w-0 truncate" title={member.loose.map((work) => work.title).join(' · ')}>
              {m.loose(member.loose.length)}: “{member.loose[0]!.title}”
            </span>
          ) : null}
        </p>
      ) : null}
    </li>
  );
}

/** Uma Feature e quem está nela. */
function FeatureRow({ feature, crossings }: { feature: TeamFeature; crossings: Map<string, TeamOverlap> }): ReactNode {
  const { open } = useApp();
  return (
    <li className="flex flex-col gap-1.5 border-b border-border/60 px-4 py-3 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        <FrontTitle front={feature} />
        <span className="ml-auto text-caption text-muted-foreground">{m.people(feature.people.length)}</span>
      </div>
      {feature.people.map(({ member, works }) => (
        <div key={member.key} className="flex min-w-0 flex-col pl-5">
          <span className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => open({ kind: 'team-person', personKey: member.key })}
              aria-label={m.openPerson(member.name)}
              className="flex cursor-pointer items-center gap-1.5 rounded text-sm font-medium hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              <Avatar name={member.name} size="sm" />
              {member.name}
            </button>
            <PulseLabel member={member} />
          </span>
          <ul className="flex flex-col">
            {works.slice(0, 3).map((work) => (
              <WorkLine key={work.card?.id ?? work.branches[0]?.id} work={work} crossings={crossings} />
            ))}
          </ul>
        </div>
      ))}
    </li>
  );
}

type TeamView = 'people' | 'features';
const TEAM_VIEWS: readonly TeamView[] = ['people', 'features'];

/**
 * A visão do líder: quem do time está em quê, agora. Uma pessoa por linha,
 * com as Features e os cards dela (ou uma Feature por linha, com as pessoas),
 * em vez da lista de branches. Lido a cada minuto enquanto está na tela.
 */
export function TeamPanel(): ReactNode {
  const { api, snapshot, now, features, open } = useApp();
  const id = useId();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useRemembered<TeamView>('time-visao', TEAM_VIEWS);
  const crossings = useCrossings();
  const team = snapshot.team;
  const { all, shown: members } = useTeamMembers();
  useTeamLive(Boolean(team) && features.pipelines);
  const out = all.filter((member) => !member.mine && !member.member).length;
  const featureList = useMemo(() => teamFeatures(members), [members]);
  const workText = (work: TeamWork): string[] => [work.title, ...(work.card ? [String(work.card.id)] : []), ...work.branches.map((branch) => branch.branch)];
  const shownPeople = members.filter((member) =>
    matches(query, member.name, ...member.fronts.flatMap((front) => [front.feature?.title ?? '', ...front.works.flatMap(workText)]), ...member.loose.flatMap(workText)),
  );
  const shownFeatures = featureList.filter((feature) => matches(query, feature.feature?.title ?? m.noFeature, ...feature.people.flatMap(({ member, works }) => [member.name, ...works.flatMap(workText)])));
  const list = view === 'people' ? shownPeople : shownFeatures;
  const current = pageOf<TeamMember | TeamFeature>(list, page, PAGE);

  async function refresh(): Promise<void> {
    setBusy(true);
    try {
      await api.refreshTeam();
    } finally {
      setBusy(false);
    }
  }

  const hint = (
    <span className="flex flex-wrap items-center gap-2">
      <span title={m.liveHint}>{team ? m.live(timeAgo(team.checkedAt, now)) : m.never}</span>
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
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 px-4 pb-2">
            <Segmented
              size="sm"
              label={m.view.label}
              value={view}
              onChange={(next) => {
                setView(next);
                setPage(0);
              }}
              options={[
                { value: 'people', label: m.view.people, icon: <Users aria-hidden /> },
                { value: 'features', label: m.view.features, icon: <Layers aria-hidden /> },
              ]}
            />
            {members.length > PAGE || featureList.length > PAGE ? (
              <ListSearch
                label={m.searchMembers}
                value={query}
                onChange={(value) => {
                  setQuery(value);
                  setPage(0);
                }}
              />
            ) : null}
            <Button size="sm" variant="ghost" className="ml-auto" icon={<UserCog aria-hidden className="size-3.5" />} onClick={() => open({ kind: 'team-roster' })}>
              {m.roster.open}
            </Button>
          </div>
          {members.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-muted-foreground">{all.some((member) => !member.mine) ? m.allOut : m.emptyMembers(team.days)}</p>
          ) : (
            <>
              <ul aria-label={view === 'people' ? m.view.people : m.view.features}>
                {current.items.map((item) =>
                  view === 'people' ? (
                    <MemberRow key={(item as TeamMember).key} member={item as TeamMember} crossings={crossings} />
                  ) : (
                    <FeatureRow key={(item as TeamFeature).key} feature={item as TeamFeature} crossings={crossings} />
                  ),
                )}
              </ul>
              {list.length === 0 ? <p className="px-4 pb-3 text-sm text-muted-foreground">{m.noMatchMembers}</p> : null}
              <div className="px-4 pb-3">
                <Pager label={m.title} page={current} onPage={setPage} />
              </div>
            </>
          )}
          {out > 0 ? (
            <p className="px-4 pb-3 text-caption text-muted-foreground">
              <button type="button" onClick={() => open({ kind: 'team-roster' })} className="cursor-pointer underline-offset-2 hover:underline">
                {m.roster.out(out)}
              </button>
            </p>
          ) : null}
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
