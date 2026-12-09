import { GitCommitHorizontal, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { EnvironmentId } from '@shared/domain/model';
import type { DriftBringBack, DriftCommit, RepositoryDrift } from '@shared/domain/delivery/drift';
import { driftCandidates, driftOf, needsBringBack } from '@shared/domain/delivery/drift';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Code, EmptyNote, Panel, PanelHeader, Pill } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const BRING_BACK_TONE: Record<DriftBringBack['status'], Tone> = { preparing: 'info', 'pr-open': 'ok', failed: 'danger' };

const listOf = (environments: EnvironmentId[]): string => new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(environments.map((each) => t.environment[each]));

function CommitItem({ drift, commit, now }: { drift: RepositoryDrift; commit: DriftCommit; now: Date }): ReactNode {
  const { api, notify, features } = useApp();
  const d = t.drift;
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const back = drift.bringBack?.[commit.sha];
  const dev = drift.branches.dev ?? t.environment.dev;
  const canBringBack = needsBringBack(commit) && features.azure && (!back || back.status === 'failed');

  return (
    <li className="flex flex-col gap-1.5 px-5 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <GitCommitHorizontal aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <Code>{commit.sha.slice(0, 8)}</Code>
        <span className="min-w-0 font-medium">{commit.subject}</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm sm:pl-6">
        <Pill tone={needsBringBack(commit) ? 'warn' : 'neutral'}>
          {d.foundIn(listOf(commit.foundIn))}, {d.missingIn(listOf(commit.missingIn))}
        </Pill>
        <span className="text-caption text-muted-foreground">{d.by(commit.author, timeAgo(commit.at, now))}</span>
      </div>
      {needsBringBack(commit) ? null : <p className="text-caption text-muted-foreground sm:pl-6">{d.onTheWay}</p>}
      {back ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm sm:pl-6">
          <Pill tone={BRING_BACK_TONE[back.status]}>{d.status[back.status]}</Pill>
          {back.pullRequest ? (
            <a href={back.pullRequest.url} target="_blank" rel="noreferrer" className="underline">
              {d.openPr}
            </a>
          ) : null}
          {back.problem ? <span className="text-destructive">{back.problem}</span> : null}
        </div>
      ) : null}
      {canBringBack && !confirming ? (
        <div className="sm:pl-6">
          <Button size="sm" variant="secondary" onClick={() => setConfirming(true)}>
            {d.bringBack}
          </Button>
        </div>
      ) : null}
      {confirming ? (
        <div role="alertdialog" aria-label={d.bringBackTitle} className="flex flex-col gap-2 rounded-md border border-border bg-muted/50 p-3 sm:ml-6">
          <p className="text-sm font-medium">{d.bringBackTitle}</p>
          <p className="text-sm text-muted-foreground">{d.bringBackConfirm(commit.subject, dev)}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="primary"
              busy={sending}
              onClick={async () => {
                setSending(true);
                try {
                  await api.bringBackDrift({ repositoryId: drift.repositoryId, sha: commit.sha });
                } catch (error) {
                  notify(error instanceof Error ? error.message : String(error));
                } finally {
                  setSending(false);
                  setConfirming(false);
                }
              }}
            >
              {d.bringBackButton}
            </Button>
            <Button size="sm" variant="ghost" disabled={sending} onClick={() => setConfirming(false)}>
              {t.common.cancel}
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

/**
 * O painel da divergência entre os ambientes: por repositório, os commits que
 * estão adiante (homologação, produção) e faltam antes, com "Levar para a dev".
 */
export function EnvironmentDrift(): ReactNode {
  const { api, snapshot, now, systemId, notify } = useApp();
  const d = t.drift;
  const [checking, setChecking] = useState(false);
  const found = driftOf(snapshot, systemId);
  const ready = driftCandidates(snapshot).length > 0;
  const checkedAt = (snapshot.drift ?? []).map((each) => each.checkedAt).sort().at(-1);
  const problems = (snapshot.drift ?? []).filter((each) => each.problem);
  if (!ready && found.length === 0) return null;

  return (
    <Panel aria-labelledby="drift-title">
      <PanelHeader
        id="drift-title"
        title={d.title}
        action={
          <div className="flex items-center gap-3">
            <span className="text-caption text-muted-foreground">{checkedAt ? d.checked(timeAgo(checkedAt, now)) : d.never}</span>
            <Button
              size="sm"
              variant="ghost"
              busy={checking}
              disabled={!ready}
              icon={<RefreshCw aria-hidden />}
              onClick={async () => {
                setChecking(true);
                try {
                  await api.checkDrift();
                } catch (error) {
                  notify(error instanceof Error ? error.message : String(error));
                } finally {
                  setChecking(false);
                }
              }}
            >
              {checking ? d.checking : d.check}
            </Button>
          </div>
        }
      />
      <p className="px-5 pb-3 text-muted-foreground">{d.intro}</p>
      {problems.map((each) => (
        <p key={each.repositoryId} className="px-5 pb-2 text-sm text-destructive">
          {snapshot.repositories.find((repository) => repository.id === each.repositoryId)?.name ?? each.repositoryId}: {d.problem(each.problem!)}
        </p>
      ))}
      {found.length === 0 ? (
        <EmptyNote>{checkedAt ? d.clean : d.notReady}</EmptyNote>
      ) : (
        found.map((drift) => (
          <section key={drift.repositoryId} aria-label={drift.repository.name} className="border-t border-border">
            <header className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 pt-3">
              <h3 className="font-heading text-sm font-semibold">{drift.repository.name}</h3>
              <span className="text-caption text-muted-foreground">{d.count(drift.commits.length)}</span>
            </header>
            <ul className="divide-y divide-border">
              {drift.commits.map((commit) => (
                <CommitItem key={commit.sha} drift={drift} commit={commit} now={now} />
              ))}
            </ul>
          </section>
        ))
      )}
    </Panel>
  );
}
