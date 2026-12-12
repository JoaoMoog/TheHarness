import { CalendarClock } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { ENVIRONMENT_ORDER } from '@shared/domain/model';
import type { EnvironmentId, PromotionStatus, Release, ReleaseNotes, ReleaseStatus, Task } from '@shared/domain/model';
import { RELEASE_CANCELABLE, RELEASE_RESCHEDULABLE, releaseCandidates, releaseCounts } from '@shared/domain/delivery/release';
import { freezeReason } from '@shared/domain/delivery/freeze';
import { dayAndTime } from '@shared/presentation/format/dates';
import { upcomingPromotions } from '@shared/domain/tasks/overview';
import { nextAction, routeOptionsOf } from '@shared/domain/tasks/route';
import { taskRoute } from '@shared/contracts/routes';
import { Button, Code, Disclosure, EmptyNote, Panel, PanelHeader, Pill, ScreenHeader } from '@/components/kit';
import { Checkbox } from '@/components/ui/checkbox';
import { ReleaseDiagnosisView } from '@/components/release-diagnosis';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ReleaseHealthView } from '@/components/release-health';
import { Explain } from '@/components/explain';
import { ReleasePlanPanel } from '@/components/release-plan';
import type { Tone } from '@/components/kit';
import { useApp, useSystemFilter } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { EmptyState, HelpTip } from '@/components/help';
import { t } from '@/textos';
import { Table, TableBody, TableHeader, TableRow } from '@/components/ui/table';

const STATUS_TONE: Record<PromotionStatus, Tone> = {
  'not-started': 'neutral',
  scheduled: 'neutral',
  reviewing: 'info',
  'review-blocked': 'danger',
  'pr-open': 'warn',
  'waiting-pipeline': 'warn',
  'pipeline-running': 'info',
  'pipeline-failed': 'danger',
  live: 'ok',
};

/** Como uma tarefa aparece num ambiente. */
function Cell({ task, environment, now }: { task: Task; environment: EnvironmentId; now: Date }): ReactNode {
  const promotion = task.promotions[environment];

  if (promotion.status === 'not-started') {
    return (
      <span className="text-muted-foreground">
        <span aria-hidden>—</span>
        <span className="sr-only">{t.promotionStatus['not-started']}</span>
      </span>
    );
  }
  if (promotion.status === 'scheduled' && promotion.scheduledFor) {
    return (
      <Pill tone="neutral" icon={<CalendarClock aria-hidden className="size-3.5 text-muted-foreground" />}>
        {dayAndTime(promotion.scheduledFor, now)}
      </Pill>
    );
  }

  const client =
    environment === 'hml' && promotion.status === 'live'
      ? { waiting: t.promotions.clientTesting, approved: t.promotions.clientApproved, rejected: t.promotions.clientRejected, 'not-sent': null }[
          task.clientValidation
        ]
      : null;

  // O que a revisão da IA disse, enquanto o pull request está aberto.
  const review =
    promotion.aiReview?.status === 'done' && promotion.aiReview.verdict && (promotion.status === 'pr-open' || promotion.status === 'review-blocked')
      ? `${t.prReview.commentTitle}: ${t.prReview.verdict[promotion.aiReview.verdict].toLowerCase()}`
      : null;

  return (
    <span className="flex flex-col items-start gap-1">
      <Pill tone={STATUS_TONE[promotion.status]}>{t.promotionStatus[promotion.status]}</Pill>
      {review ? <span className="text-caption text-muted-foreground">{review}</span> : null}
      {client ? <span className="text-caption text-muted-foreground">{client}</span> : null}
    </span>
  );
}

function Agenda(): ReactNode {
  const { snapshot, now, systemId, open, features } = useApp();
  const upcoming = upcomingPromotions(snapshot, systemId);
  return (
    <Panel>
      <PanelHeader title={t.promotions.agenda} />
      {upcoming.length === 0 ? (
        <EmptyState
          quietText={t.help.empty.quiet.releases}
          action={features.release ? { label: t.help.empty.scheduleRelease, icon: <CalendarClock aria-hidden className="size-4" />, run: () => open({ kind: 'schedule-release' }) } : undefined}
        />
      ) : (
        <ul className="divide-y divide-border pb-2">
          {upcoming.map((item) => {
            const task = snapshot.tasks.find((candidate) => candidate.id === item.taskId);
            if (!task) return null;
            return (
              <li key={`${item.taskId}-${item.environment}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                <span className="w-[6.5rem] shrink-0 text-sm font-semibold">{dayAndTime(item.at, now)}</span>
                <a href={hrefFor(taskRoute(task))} className="group flex min-w-0 flex-1 basis-56 flex-col">
                  <span className="truncate font-medium group-hover:underline">{task.title}</span>
                  <span className="text-sm text-muted-foreground">→ {t.environment[item.environment]}</span>
                </a>
                {item.environment === 'prod' && features.release ? null : (
                  <Button size="sm" onClick={() => open({ kind: 'promote', taskId: task.id, environment: item.environment })}>
                    {t.promotions.promoteNow}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function Board(): ReactNode {
  const { snapshot, now, open, features } = useApp();
  const inSystem = useSystemFilter();
  const route = routeOptionsOf(features);
  const tasks = snapshot.tasks.filter((task) => inSystem(task.systemId) && task.stage !== 'todo' && task.stage !== 'done');
  const headingId = 'promotions-table';

  return (
    <Panel>
      <PanelHeader title={t.promotions.table} id={headingId} />
      {tasks.length === 0 ? (
        <EmptyNote>{t.promotions.empty}</EmptyNote>
      ) : (
        // Uma tabela larga rola dentro da própria moldura; a página nunca rola para o lado.
        <div tabIndex={0} role="region" aria-labelledby={headingId} className="relative overflow-x-auto pb-2">
          <Table className="min-w-[46rem] text-left">
            <TableHeader>
              <TableRow className="text-caption text-muted-foreground hover:bg-transparent">
                <th scope="col" className="px-5 py-2.5 font-medium">
                  {t.promotions.task}
                </th>
                {ENVIRONMENT_ORDER.map((environment) => (
                  <th key={environment} scope="col" className="px-3 py-2.5 font-medium">
                    {t.environment[environment]}
                  </th>
                ))}
                <td className="px-5 py-2.5" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {tasks.map((task) => {
                const action = nextAction(task, route);
                return (
                  <TableRow key={task.id} className="align-top">
                    <th scope="row" className="px-5 py-3.5 font-normal">
                      <a href={hrefFor(taskRoute(task))} className="group flex flex-col gap-0.5">
                        <span className="font-medium group-hover:underline">{task.title}</span>
                        {task.cardId === undefined ? null : <Code className="text-muted-foreground">{task.cardId}</Code>}
                      </a>
                    </th>
                    {ENVIRONMENT_ORDER.map((environment) => (
                      <td key={environment} className="px-3 py-3.5">
                        <Cell task={task} environment={environment} now={now} />
                      </td>
                    ))}
                    <td className="px-5 py-3 text-right">
                      {action.kind === 'promote' ? (
                        <Button
                          size="sm"
                          onClick={() => open({ kind: 'promote', taskId: task.id, environment: action.environment })}
                        >
                          {t.tasks.action.promote(t.environment[action.environment])}
                        </Button>
                      ) : null}
                    </td>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </Panel>
  );
}

const RELEASE_TONE: Record<ReleaseStatus, Tone> = {
  scheduled: 'neutral',
  preparing: 'info',
  armed: 'info',
  missed: 'warn',
  conflict: 'danger',
  'pr-open': 'warn',
  'waiting-pipeline': 'warn',
  'pipeline-running': 'info',
  'pipeline-failed': 'danger',
  live: 'ok',
  failed: 'danger',
  canceled: 'neutral',
};

/** O que pode subir para produção, com o de acordo de cada uma, para montar a Subida. */
function ReleaseCandidates(): ReactNode {
  const { snapshot, systemId, open } = useApp();
  const candidates = releaseCandidates(snapshot, systemId);
  const [chosen, setChosen] = useState<string[]>([]);
  const r = t.release;
  const ready = candidates.filter((candidate) => !candidate.blocked).map((candidate) => candidate.task.id);
  const picked = chosen.filter((id) => ready.includes(id));

  return (
    <Panel>
      <PanelHeader title={r.title} />
      <p className="px-5 pb-3 text-muted-foreground">{r.intro}</p>
      {candidates.length === 0 ? (
        <EmptyNote>{r.empty}</EmptyNote>
      ) : (
        <>
          <ul className="divide-y divide-border border-t border-border">
            {candidates.map(({ task, blocked }) => {
              const id = `release-pick-${task.id}`;
              return (
                <li key={task.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                  <Checkbox
                    id={id}
                    aria-label={r.choose(task.title)}
                    disabled={Boolean(blocked)}
                    checked={picked.includes(task.id)}
                    onCheckedChange={(on) => setChosen((current) => (on === true ? [...current, task.id] : current.filter((each) => each !== task.id)))}
                  />
                  <a href={hrefFor(taskRoute(task))} className="group flex min-w-0 flex-1 basis-56 flex-col">
                    <span className="truncate font-medium group-hover:underline">{task.title}</span>
                    {task.cardId === undefined ? null : <Code className="text-muted-foreground">{task.cardId}</Code>}
                  </a>
                  <span className="flex flex-wrap items-center gap-2">
                    {blocked === 'in-release' ? (
                      <Pill tone="info">{r.inRelease}</Pill>
                    ) : blocked === 'no-branch' ? (
                      <Pill tone="warn">{r.noBranch}</Pill>
                    ) : task.consent ? (
                      <Pill tone="ok">{r.consentBy(task.consent.kind, task.consent.by)}</Pill>
                    ) : (
                      <Pill tone="warn">{r.noConsent}</Pill>
                    )}
                    {blocked === 'in-release' || blocked === 'no-branch' ? null : (
                      <Button size="sm" variant={task.consent ? 'ghost' : 'secondary'} onClick={() => open({ kind: 'consent', taskId: task.id })}>
                        {task.consent ? r.changeConsent : r.recordConsent}
                      </Button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="flex justify-end px-5 py-3">
            <Button variant="primary" disabled={picked.length === 0} onClick={() => open({ kind: 'release', taskIds: picked })}>
              {r.build(picked.length)}
            </Button>
          </div>
        </>
      )}
    </Panel>
  );
}

const ROLLBACK_TONE: Record<NonNullable<Release['rollback']>['status'], Tone> = {
  preparing: 'info',
  'pr-open': 'warn',
  'pipeline-running': 'info',
  done: 'ok',
  failed: 'danger',
};

function ReleaseItem({ release }: { release: Release }): ReactNode {
  const { api, snapshot, now, notify, open } = useApp();
  const r = t.release;
  const counts = releaseCounts(release);
  const titles = release.taskIds.map((id) => snapshot.tasks.find((task) => task.id === id)?.title ?? id);
  const leftOut = release.branches.flatMap((branch) => branch.leftOut.map((commit) => ({ ...commit, repository: branch.repository })));
  const frozenNow = freezeReason(now, snapshot.settings.releaseFreeze) !== null;
  const [confirming, setConfirming] = useState(false);
  const [rolling, setRolling] = useState(false);
  const rb = t.rollback;
  const rollback = release.rollback;
  // Reverter só vale para o que está em produção, e só uma vez (a não ser que a anterior tenha falhado).
  const canRollback = release.status === 'live' && (!rollback || rollback.status === 'failed');
  const worse = release.health?.worst === 'bad';
  return (
    <li className="flex flex-col gap-2 px-5 py-3.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Code>{release.name}</Code>
        <Pill tone={RELEASE_TONE[release.status]}>{r.status[release.status]}</Pill>
        {(release.status === 'scheduled' || release.status === 'armed' || release.status === 'missed') && release.scheduledFor ? (
          <span className="text-sm text-muted-foreground">{r.scheduledFor(dayAndTime(release.scheduledFor, now).toLowerCase())}</span>
        ) : null}
        <span className="flex-1" />
        {RELEASE_RESCHEDULABLE.includes(release.status) ? (
          <>
            <Button size="sm" variant="secondary" onClick={() => open({ kind: 'reschedule-release', releaseId: release.id })}>
              {r.reschedule}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              // Hoje congelado: subir agora não vale; "Mudar horário" pede o motivo.
              disabled={frozenNow}
              onClick={async () => {
                await api.rescheduleRelease({ releaseId: release.id });
                notify(r.wentNow);
              }}
            >
              {r.goNow}
            </Button>
          </>
        ) : null}
        {RELEASE_CANCELABLE.includes(release.status) ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={async () => {
              await api.cancelRelease(release.id);
              notify(r.canceled);
            }}
          >
            {r.cancel}
          </Button>
        ) : null}
        {canRollback && !confirming ? (
          <Button size="sm" variant={worse ? 'primary' : 'ghost'} onClick={() => setConfirming(true)}>
            {rb.action}
          </Button>
        ) : null}
      </div>
      <p className="text-sm">{titles.join(' · ')}</p>
      {release.status === 'armed' ? <p className="text-sm text-muted-foreground">{release.scheduler ? r.armedOnAzure : r.armedHint}</p> : null}
      {release.freezeOverride ? <p className="text-sm text-muted-foreground">{r.frozenOverride(release.freezeOverride.reason)}</p> : null}
      {release.branches.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          {r.picked(counts.picked)}. {counts.leftOut > 0 ? `${r.leftOut(counts.leftOut)}.` : r.nothingLeftOut}
        </p>
      ) : null}
      {release.branches.some((branch) => branch.commit) ? (
        <ul className="flex flex-col gap-0.5 text-sm" title={r.savedCommitHint}>
          {release.branches.flatMap((branch) =>
            branch.commit ? [
              <li key={branch.repository} className="flex flex-wrap items-center gap-x-2">
                <span className="text-muted-foreground">{r.savedCommit(branch.repository)}</span>
                <Code>{branch.commit.slice(0, 8)}</Code>
                {branch.pullRequest?.mergeCommit ? (
                  <>
                    <span className="text-muted-foreground">· {r.wentUp(branch.repository)}</span>
                    <Code>{branch.pullRequest.mergeCommit.slice(0, 8)}</Code>
                  </>
                ) : null}
              </li>,
            ] : [],
          )}
        </ul>
      ) : null}
      {release.problem ? <p className="text-sm text-destructive">{release.problem}</p> : null}
      {release.health ? <ReleaseHealthView health={release.health} /> : null}
      {release.diagnosis ? <ReleaseDiagnosisView diagnosis={release.diagnosis} taskTitle={(id) => snapshot.tasks.find((task) => task.id === id)?.title} /> : null}
      {canRollback && worse && !confirming ? <p className="text-sm text-destructive">{rb.suggested}</p> : null}
      {confirming ? (
        <div role="alertdialog" aria-label={rb.confirmTitle} className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3">
          <p className="text-sm font-medium">{rb.confirmTitle}</p>
          <p className="text-sm text-muted-foreground">{rb.confirm(release.name)}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="primary"
              busy={rolling}
              onClick={async () => {
                setRolling(true);
                try {
                  await api.rollbackRelease(release.id);
                } catch (error) {
                  notify(error instanceof Error ? error.message : String(error));
                } finally {
                  setRolling(false);
                  setConfirming(false);
                }
              }}
            >
              {rb.confirmButton}
            </Button>
            <Button size="sm" variant="ghost" disabled={rolling} onClick={() => setConfirming(false)}>
              {t.common.cancel}
            </Button>
          </div>
        </div>
      ) : null}
      {rollback ? (
        <div className="flex flex-col gap-1 text-sm" aria-label={rb.action}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Pill tone={ROLLBACK_TONE[rollback.status]}>{rb.status[rollback.status]}</Pill>
            {rollback.branches.flatMap((branch) =>
              branch.pullRequest ? [
                <a key={branch.repository} href={branch.pullRequest.url} target="_blank" rel="noreferrer" className="underline">
                  {rb.pullRequest(branch.repository)}
                </a>,
              ] : [],
            )}
          </div>
          {rollback.problem ? <p className="text-destructive">{rollback.problem}</p> : null}
        </div>
      ) : null}
      {release.branches.some((branch) => branch.pullRequest) ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {release.branches.flatMap((branch) =>
            branch.pullRequest ? [
              <li key={branch.repository}>
                <a href={branch.pullRequest.url} target="_blank" rel="noreferrer" className="underline">
                  {r.pullRequest(branch.repository)}
                </a>
              </li>,
            ] : [],
          )}
          {release.scheduler ? (
            <li>
              <a href={release.scheduler.url} target="_blank" rel="noreferrer" className="underline">
                {r.schedulerRun}
              </a>
            </li>
          ) : null}
        </ul>
      ) : null}
      {release.notes ? (
        <Disclosure summary={release.notes.by === 'ai' ? r.notesByAi : r.notes}>
          <ReleaseNotesView notes={release.notes} notify={notify} />
        </Disclosure>
      ) : null}
      {counts.picked > 0 || leftOut.length > 0 ? (
        <Disclosure summary={r.seeCommits}>
          <div className="flex flex-col gap-3 pt-2 text-sm">
            {release.branches.map((branch) => (
              <div key={branch.repository} className="flex flex-col gap-1">
                <span className="font-medium">{branch.repository}</span>
                <ul className="flex flex-col gap-0.5">
                  {branch.picked.flatMap((entry) => {
                    const taskBranch = snapshot.tasks.find((task) => task.id === entry.taskId)?.repositories.find((each) => snapshot.repositories.find((repository) => repository.id === each.repositoryId)?.name === branch.repository)?.branch;
                    return [
                      ...(entry.head && taskBranch
                        ? [
                            <li key={`${entry.taskId}-head`} className="flex gap-2 text-muted-foreground">
                              <span>{r.upTo(taskBranch)}</span>
                              <Code>{entry.head.slice(0, 8)}</Code>
                            </li>,
                          ]
                        : []),
                      ...entry.commits.map((commit) => (
                        <li key={commit.sha} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Code className="text-muted-foreground">{commit.sha.slice(0, 8)}</Code>
                          <span>{commit.subject}</span>
                          <Explain target={{ kind: 'commit', repository: branch.repository, sha: commit.sha, subject: commit.subject }} />
                        </li>
                      )),
                    ];
                  })}
                </ul>
              </div>
            ))}
            {leftOut.length > 0 ? (
              <div className="flex flex-col gap-1">
                <span className="font-medium">{r.leftOutTitle}</span>
                <ul className="flex flex-col gap-0.5 text-muted-foreground">
                  {leftOut.map((commit) => (
                    <li key={`${commit.repository}-${commit.sha}`} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Code>{commit.sha.slice(0, 8)}</Code>
                      <span>
                        {commit.subject} ({commit.repository})
                      </span>
                      <Explain target={{ kind: 'commit', repository: commit.repository, sha: commit.sha, subject: commit.subject }} />
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </Disclosure>
      ) : null}
    </li>
  );
}

function Releases(): ReactNode {
  const { snapshot } = useApp();
  const releases = (snapshot.releases ?? []).slice(0, 10);
  return (
    <Panel>
      <PanelHeader title={t.release.releases} />
      {releases.length === 0 ? (
        <EmptyNote>{t.release.noReleases}</EmptyNote>
      ) : (
        <ul className="divide-y divide-border pb-2">
          {releases.map((release) => (
            <ReleaseItem key={release.id} release={release} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function PromotionsScreen(): ReactNode {
  const { features } = useApp();
  return (
    <>
      <ScreenHeader title={t.promotions.title} help={<HelpTip topic="promotions" />} intro={t.promotions.intro} />
      <Agenda />
      {features.release ? <ReleasePlanPanel /> : null}
      {features.release ? <ReleaseCandidates /> : null}
      {features.release ? <Releases /> : null}
      <Board />
    </>
  );
}

/** As notas de versão em dois textos, cada um com o seu botão de copiar: para o negócio e para o time técnico. */
function ReleaseNotesView({ notes, notify }: { notes: ReleaseNotes; notify: (text: string) => void }) {
  const r = t.release;
  const texts = [
    { id: 'business', label: r.notesBusiness, text: notes.text },
    ...(notes.technical ? [{ id: 'technical', label: r.notesTechnical, text: notes.technical }] : []),
  ];
  const view = (text: string) => (
    <div className="flex flex-col gap-2 pt-2">
      <pre className="whitespace-pre-wrap break-words rounded-md bg-muted/50 p-3 font-sans text-sm">{text}</pre>
      <div>
        <Button
          size="sm"
          variant="secondary"
          onClick={async () => {
            await navigator.clipboard?.writeText(text).catch(() => undefined);
            notify(r.notesCopied);
          }}
        >
          {r.copyNotes}
        </Button>
      </div>
    </div>
  );
  if (texts.length === 1) return view(notes.text);
  return (
    <Tabs defaultValue="business" className="pt-1">
      <TabsList>
        {texts.map((each) => (
          <TabsTrigger key={each.id} value={each.id}>
            {each.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {texts.map((each) => (
        <TabsContent key={each.id} value={each.id}>
          {view(each.text)}
        </TabsContent>
      ))}
    </Tabs>
  );
}
