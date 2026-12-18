import { ExternalLink, GitBranch, Layers, Lock, UserMinus, UserPlus } from 'lucide-react';
import { useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { noticeProjects, noticeState } from '@shared/domain/delivery/homolog-notice';
import { dayAndTime, toDateTimeInputValue } from '@shared/presentation/format/dates';
import { Avatar, Button, CancelButton, Field, Modal, Select, Switch, TextInput } from '@/components/kit';
import { ListSearch, Pager } from '@/components/pager';
import { PulseLabel, TeamPanel, WorkLine, useCrossings, useTeamMembers } from '@/components/team';
import { setInTeam, setOnlyChosen } from '@shared/domain/delivery/team-view';
import type { TeamRoster } from '@shared/domain/delivery/team-view';
import { timeAgo } from '@shared/presentation/format/dates';
import { matches, pageOf } from '@shared/kernel/page';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const n = t.team.notice;

/** O começo sugerido: a próxima hora cheia. */
function nextHour(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1, 0);
}

/** "Avisar homologação": a janela em que ninguém sobe nada, para o time todo (um card no Azure DevOps). */
export function HomologNoticeDialog(): ReactNode {
  const { api, snapshot, now, close, notify } = useApp();
  const projects = noticeProjects(snapshot.systems);
  const [project, setProject] = useState(projects[0]?.project ?? '');
  const [start, setStart] = useState(() => toDateTimeInputValue(nextHour(now)));
  const [end, setEnd] = useState(() => toDateTimeInputValue(new Date(nextHour(now).getTime() + 4 * 3_600_000)));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const startAt = new Date(start);
  const endAt = new Date(end);
  const valid = Boolean(project) && !Number.isNaN(startAt.getTime()) && !Number.isNaN(endAt.getTime()) && endAt > startAt;
  const systems = projects.find((each) => each.project === project)?.systems ?? [];

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!valid) return;
    setBusy(true);
    try {
      await api.createHomologNotice({ project, start: startAt.toISOString(), end: endAt.toISOString(), reason });
      notify(n.created);
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={n.createTitle}
      onClose={close}
      footer={
        <>
          <CancelButton />
          <Button variant="primary" type="submit" form="homolog-notice-form" busy={busy} disabled={!valid} data-autofocus>
            {n.confirm}
          </Button>
        </>
      }
    >
      <form id="homolog-notice-form" onSubmit={submit} className="flex flex-col gap-5">
        <p className="text-sm text-muted-foreground">{n.createIntro}</p>
        {projects.length > 1 ? (
          <Field label={n.project} htmlFor="notice-project" hint={systems.length > 0 ? n.projectHint(systems.join(', ')) : undefined}>
            <Select id="notice-project" value={project} onChange={(event) => setProject(event.target.value)}>
              {projects.map((each) => (
                <option key={each.project} value={each.project}>
                  {each.project}
                </option>
              ))}
            </Select>
          </Field>
        ) : systems.length > 0 ? (
          <p className="text-sm">{n.projectHint(systems.join(', '))}</p>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={n.start} htmlFor="notice-start">
            <TextInput id="notice-start" type="datetime-local" required value={start} onChange={(event) => setStart(event.target.value)} />
          </Field>
          <Field label={n.end} htmlFor="notice-end">
            <TextInput id="notice-end" type="datetime-local" required value={end} onChange={(event) => setEnd(event.target.value)} />
          </Field>
        </div>
        {!Number.isNaN(startAt.getTime()) && !Number.isNaN(endAt.getTime()) && endAt <= startAt ? <p className="text-sm text-destructive">{n.badWindow}</p> : null}
        <Field label={n.reason} htmlFor="notice-reason">
          <TextInput id="notice-reason" value={reason} placeholder={n.reasonPlaceholder} onChange={(event) => setReason(event.target.value)} />
        </Field>
        <p className="rounded-md bg-muted px-3.5 py-2.5 text-sm">{n.whoSees}</p>
      </form>
    </Modal>
  );
}

/** Um aviso de homologação, numa janela da Sala. */
export function NoticePeek({ noticeId }: { noticeId: string }): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const notice = snapshot.homologNotices?.find((each) => each.id === noticeId);
  if (!notice) return null;
  const state = noticeState(notice, now);
  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-center gap-2 font-semibold">
        <Lock aria-hidden className="size-4 text-destructive" />
        {state === 'active' ? n.active(dayAndTime(notice.end, now).toLowerCase()) : n.window(dayAndTime(notice.start, now).toLowerCase(), dayAndTime(notice.end, now).toLowerCase())}
      </p>
      {notice.reason ? <blockquote className="rounded-md border-l-[3px] border-border-strong bg-muted px-3 py-2 text-sm">{notice.reason}</blockquote> : null}
      <p className="text-sm text-muted-foreground">
        {n.by(notice.by)} · {notice.project}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <a href={notice.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium underline underline-offset-2">
          <ExternalLink aria-hidden className="size-3.5" />
          {n.openCard}
        </a>
        {state !== 'past' ? (
          <Button
            size="sm"
            busy={busy}
            onClick={() => {
              setBusy(true);
              void api
                .endHomologNotice(notice.id)
                .then(() => notify(n.ended))
                .finally(() => setBusy(false));
            }}
          >
            {n.finish}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/* --------------------------------------------- a visão do líder: a pessoa */

const v = t.team;

/** Tudo de uma pessoa do time: as Features e os cards, e as branches, commits, PRs e pipelines de cada um. */
export function TeamPersonDialog({ personKey }: { personKey: string }): ReactNode {
  const { api, snapshot, now, close, open, notify } = useApp();
  const { all } = useTeamMembers();
  const crossings = useCrossings();
  const member = all.find((each) => each.key === personKey);
  const [busy, setBusy] = useState(false);
  if (!member) {
    return (
      <Modal title={v.title} onClose={close} footer={<CancelButton />}>
        <p className="text-sm text-muted-foreground">{v.never}</p>
      </Modal>
    );
  }
  const works = [...member.fronts.flatMap((front) => front.works), ...member.loose];

  async function toggle(): Promise<void> {
    if (!member) return;
    setBusy(true);
    try {
      await api.saveSettings({ teamRoster: setInTeam(snapshot.settings.teamRoster, member.key, !member.member) });
      notify(member.member ? v.person.tookOut(member.name) : v.person.putBack(member.name));
      if (member.member) close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={v.person.title(member.name)}
      onClose={close}
      width="lg"
      footer={
        <>
          {!member.mine ? (
            <Button variant="ghost" busy={busy} onClick={() => void toggle()} icon={member.member ? <UserMinus aria-hidden className="size-4" /> : <UserPlus aria-hidden className="size-4" />}>
              {member.member ? v.person.takeOut : v.person.putIn}
            </Button>
          ) : null}
          <CancelButton />
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Avatar name={member.name} />
          <div className="flex min-w-0 flex-col">
            <span className="font-semibold">{member.name}</span>
            {member.email ? <span className="truncate text-caption text-muted-foreground">{member.email}</span> : null}
          </div>
          <span className="ml-auto">
            <PulseLabel member={member} />
          </span>
        </div>
        {works.length === 0 ? <p className="text-sm text-muted-foreground">{v.nothing}</p> : null}
        {[...member.fronts, ...(member.loose.length > 0 ? [{ key: 'loose', works: member.loose }] : [])].map((front) => (
          <section key={front.key} className="flex flex-col gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <Layers aria-hidden className="size-4 text-kind-card" />
              {front.key === 'loose' ? v.loose(member.loose.length) : 'feature' in front && front.feature ? front.feature.title : v.noFeature}
              {'feature' in front && front.feature ? (
                <button
                  type="button"
                  onClick={() => open({ kind: 'card-status', cardId: front.feature!.id, title: front.feature!.title })}
                  className="cursor-pointer text-caption font-normal text-muted-foreground underline-offset-2 hover:underline"
                >
                  {front.feature.type} #{front.feature.id}
                </button>
              ) : null}
            </h3>
            <ul className="flex flex-col gap-2">
              {front.works.map((work) => (
                <li key={work.card?.id ?? work.branches[0]?.id} className="flex flex-col gap-1 rounded-md border border-border px-3 py-2">
                  <ul className="-ml-5">
                    <WorkLine work={work} crossings={crossings} />
                  </ul>
                  {work.card ? <p className="text-caption text-muted-foreground">{`${work.card.type} · ${work.card.state} · ${timeAgo(work.card.changedAt, now)}`}</p> : null}
                  {work.branches.length === 0 ? <p className="text-caption text-muted-foreground">{v.person.noBranch}</p> : null}
                  {work.branches.map((branch) => (
                    <button
                      key={branch.id}
                      type="button"
                      onClick={() => open({ kind: 'peek', target: { kind: 'team-branch', branchId: branch.id } })}
                      className="flex min-w-0 cursor-pointer flex-col items-start gap-0.5 rounded px-1 py-0.5 text-left hover:bg-muted"
                    >
                      <span className="flex min-w-0 max-w-full items-center gap-1.5 text-caption">
                        <GitBranch aria-hidden className="size-3 shrink-0 text-muted-foreground" />
                        <span className="truncate font-medium">{v.person.branchLine(branch.repository, branch.branch)}</span>
                      </span>
                      <span className="max-w-full truncate pl-4.5 text-caption text-muted-foreground" title={branch.lastCommit}>
                        “{branch.lastCommit}” · {timeAgo(branch.lastCommitAt, now)}
                      </span>
                    </button>
                  ))}
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p className="text-caption text-muted-foreground">{v.sessionsNote}</p>
      </div>
    </Modal>
  );
}

/* -------------------------------------- a visão do líder: quem é do time */

const ROSTER_PAGE = 10;

/** O time inteiro num modal (0.115.0): na Sala fica uma linha por pessoa, e aqui as frentes, os cards e as branches. */
export function TeamDialog(): ReactNode {
  const { close } = useApp();
  return (
    <Modal title={t.clareza.dashboard.team} width="lg" onClose={close}>
      <TeamPanel />
    </Modal>
  );
}

/** "Quem é do time": marcar e desmarcar cada pessoa que apareceu no Azure, ou ficar só com quem foi marcado. */
export function TeamRosterDialog(): ReactNode {
  const { api, snapshot, now, close } = useApp();
  const { all } = useTeamMembers();
  const roster = snapshot.settings.teamRoster;
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const onlyId = useId();
  const people = all.filter((member) => !member.mine);
  const shown = people.filter((member) => matches(query, member.name, member.email ?? ''));
  const current = pageOf(shown, page, ROSTER_PAGE);
  const save = (teamRoster: TeamRoster): void => void api.saveSettings({ teamRoster });

  return (
    <Modal title={v.roster.title} onClose={close} footer={<Button variant="primary" onClick={close}>{v.roster.done}</Button>}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{v.roster.intro}</p>
        <div className="flex items-start justify-between gap-3 rounded-md bg-muted px-3 py-2.5">
          <div className="flex flex-col">
            <span id={onlyId} className="text-sm font-medium">
              {v.roster.onlyChosen}
            </span>
            <span className="text-caption text-muted-foreground">{roster?.onlyChosen ? v.roster.onlyChosenHint : v.roster.everyone}</span>
          </div>
          <Switch labelledBy={onlyId} checked={Boolean(roster?.onlyChosen)} onChange={(only) => save(setOnlyChosen(roster, only, people.filter((member) => member.member).map((member) => member.key)))} />
        </div>
        {people.length > ROSTER_PAGE ? (
          <ListSearch
            label={v.roster.search}
            value={query}
            onChange={(value) => {
              setQuery(value);
              setPage(0);
            }}
          />
        ) : null}
        {people.length === 0 ? <p className="text-sm text-muted-foreground">{v.emptyMembers(snapshot.team?.days ?? 14)}</p> : null}
        <ul className="flex flex-col divide-y divide-border/60" aria-label={v.roster.title}>
          {current.items.map((member) => (
            <li key={member.key}>
              <label className="flex cursor-pointer items-center gap-3 py-2">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={member.member}
                  onChange={(event) => save(setInTeam(roster, member.key, event.target.checked))}
                />
                <Avatar name={member.name} size="sm" />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-medium">{member.name}</span>
                  <span className="truncate text-caption text-muted-foreground">
                    {[member.email, member.lastAt ? v.roster.seen(timeAgo(member.lastAt, now)) : v.roster.never].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <Pager label={v.roster.title} page={current} onPage={setPage} />
      </div>
    </Modal>
  );
}
