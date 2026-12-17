import { Activity, Copy, Database, ExternalLink, FileCog, GitBranch, Package, PartyPopper, ShieldCheck, TriangleAlert, Workflow } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Release, ReleaseStatus } from '@shared/domain/model';
import { configFiles, contentTotals, databaseFiles, releaseOutline, releaseScheduledBy } from '@shared/domain/delivery/release-contents';
import type { OutlineRepository, PackageChange, ReleaseContents } from '@shared/domain/delivery/release-contents';
import { RELEASE_ACTIVE } from '@shared/domain/delivery/release';
import { dayAndTime, timeAgo } from '@shared/presentation/format/dates';
import { releaseSheet } from '@shared/presentation/release-sheet';
import { Button, Code, Disclosure, Pill } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { Explain } from '@/components/explain';
import { DbRevertSection } from '@/components/db-revert';
import { ReleaseHealthView } from '@/components/release-health';
import { ReleaseNotesView } from '@/components/release-notes';
import { RunRecipeButton } from '@/components/habits';
import { cardReleases } from '@shared/domain/rituals/delivery-card';
import { releaseForRecipe } from '@shared/domain/habits/recipes';
import { ReleaseRisk } from '@/components/release-risk';
import { PremortemView } from '@/components/premortem';
import { RunbookView } from '@/components/runbook';
import { Skeleton } from '@/components/motion';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * "O que sobe": a Subida inteira anotada num lugar só. Os cards (com o de
 * acordo e os anexos, como o pacote de banco), e por repositório: de onde
 * para onde, o commit guardado, a pipeline que publica, os pacotes de
 * dependência que mudam, os scripts de banco, a configuração e os commits.
 * Mais a nota de risco, as notas de versão e o que fica de fora. O Git é lido
 * uma vez quando o detalhe abre; o resto já está no app.
 */

const d = t.releaseDetail;

export const releaseTone = (status: ReleaseStatus): Tone =>
  status === 'live' ? 'ok' : status === 'failed' || status === 'pipeline-failed' || status === 'conflict' ? 'danger' : status === 'missed' || status === 'waiting-pipeline' ? 'warn' : 'info';

function OutLink({ href, children }: { href: string; children: ReactNode }): ReactNode {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
      {children}
      <ExternalLink aria-hidden className="size-3.5" />
    </a>
  );
}

function Section({ title, icon, children, hint }: { title: string; icon?: ReactNode; children: ReactNode; hint?: string }): ReactNode {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold" title={hint}>
        {icon}
        {title}
      </h3>
      {children}
    </section>
  );
}

const CHANGE_TONE: Record<PackageChange['change'], Tone> = { added: 'ok', updated: 'info', removed: 'warn' };

function Packages({ packages }: { packages: PackageChange[] }): ReactNode {
  if (packages.length === 0) return <p className="text-sm text-muted-foreground">{d.noPackages}</p>;
  return (
    <ul aria-label={d.packages} className="flex flex-col divide-y divide-border rounded-md border border-border text-sm">
      {packages.map((change) => (
        <li key={`${change.manifest}-${change.name}-${change.change}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5">
          <Code className="font-medium">{change.name}</Code>
          <span className="tabular-nums text-muted-foreground">
            {change.change === 'updated' ? d.packageFrom(change.from ?? '?', change.to ?? '?') : (change.to ?? change.from ?? '')}
          </span>
          <span className="flex-1" />
          {change.dev ? <span className="text-caption text-muted-foreground">{d.dev}</span> : null}
          <Pill tone={CHANGE_TONE[change.change]}>{d.change[change.change]}</Pill>
          <span className="w-full truncate text-caption text-muted-foreground">{change.manifest}</span>
        </li>
      ))}
    </ul>
  );
}

function FileList({ files }: { files: Array<{ path: string; added: number; removed: number }> }): ReactNode {
  return (
    <ul className="flex flex-col gap-0.5 text-sm">
      {files.map((file) => (
        <li key={file.path} className="flex items-center gap-2">
          <Code className="min-w-0 truncate">{file.path}</Code>
          <span className="shrink-0 tabular-nums text-caption">
            <span className="text-success">+{file.added}</span> <span className="text-destructive">−{file.removed}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function RepositoryBlock({ repository, reading }: { repository: OutlineRepository; reading: boolean }): ReactNode {
  const contents = repository.contents;
  const database = contents ? databaseFiles(contents.files) : [];
  const config = contents ? configFiles(contents.files) : [];
  return (
    <li aria-label={repository.repository} className="flex flex-col gap-3 rounded-lg border border-border p-3.5">
      <div className="flex flex-col gap-1">
        <p className="font-heading font-semibold">{repository.repository}</p>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          <GitBranch aria-hidden className="size-3.5" />
          <Code>{d.route(repository.branch, repository.base)}</Code>
          {repository.commit ? (
            <>
              · {d.savedCommit} <Code>{repository.commit.slice(0, 8)}</Code>
            </>
          ) : null}
          {repository.mergeCommit ? (
            <>
              · {d.mergeCommit} <Code>{repository.mergeCommit.slice(0, 8)}</Code>
            </>
          ) : null}
        </p>
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Workflow aria-hidden className="size-3.5" />
          {repository.pipeline ? d.pipeline(repository.pipeline.name, repository.pipeline.stage) : d.noPipeline}
        </p>
        {repository.pullRequestUrl ? <OutLink href={repository.pullRequestUrl}>{d.pullRequest}</OutLink> : null}
      </div>

      {contents?.problem ? <p className="text-sm text-muted-foreground">{d.problem[contents.problem]}</p> : null}
      {reading && !contents ? (
        <Skeleton lines={3} label={d.reading} />
      ) : null}
      {contents && !contents.problem ? (
        <Section title={d.packages} hint={d.packagesHint} icon={<Package aria-hidden className="size-4 text-muted-foreground" />}>
          <Packages packages={contents.packages} />
        </Section>
      ) : null}
      {database.length > 0 ? (
        <Section title={d.database} icon={<Database aria-hidden className="size-4 text-muted-foreground" />}>
          <FileList files={database} />
        </Section>
      ) : null}
      {config.length > 0 ? (
        <Section title={d.config} icon={<FileCog aria-hidden className="size-4 text-muted-foreground" />}>
          <FileList files={config} />
        </Section>
      ) : null}

      <Section title={d.commits}>
        <ul className="flex flex-col gap-2 text-sm">
          {repository.picked.map((entry) => (
            <li key={entry.taskId} className="flex flex-col gap-0.5">
              <span className="font-medium">{entry.title}</span>
              {entry.head && entry.taskBranch ? <span className="text-caption text-muted-foreground">{d.upTo(entry.taskBranch, entry.head.slice(0, 8))}</span> : null}
              <ul className="flex flex-col gap-0.5">
                {entry.commits.map((commit) => (
                  <li key={commit.sha} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Code className="text-muted-foreground">{commit.sha.slice(0, 8)}</Code>
                    <span>{commit.subject}</span>
                    <Explain target={{ kind: 'commit', repository: repository.repository, sha: commit.sha, subject: commit.subject }} />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </Section>
      {contents && contents.files.length > 0 ? (
        <Disclosure summary={d.files(contents.files.length)}>
          <FileList files={contents.files} />
        </Disclosure>
      ) : null}
    </li>
  );
}

/** Depois que a Subida foi ao ar: o cartão de entrega e as receitas que valem para ela. */
function AfterRelease({ release }: { release: Release }): ReactNode {
  const { snapshot, now, open } = useApp();
  const card = cardReleases(snapshot, now).some((each) => each.id === release.id);
  const recipes = (snapshot.settings.recipes ?? []).filter((recipe) => releaseForRecipe(snapshot, recipe, now)?.id === release.id);
  if (!card && recipes.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1" data-after-release>
      {card ? (
        <Button size="sm" variant="secondary" icon={<PartyPopper aria-hidden className="size-3.5" />} onClick={() => open({ kind: 'delivery-card', releaseId: release.id })}>
          {t.rituals.card.open}
        </Button>
      ) : null}
      {recipes.map((recipe) => (
        <RunRecipeButton key={recipe.id} recipe={recipe} big={false} />
      ))}
    </div>
  );
}

export function ReleaseDetail({ release }: { release: Release }): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const [contents, setContents] = useState<ReleaseContents | null>(null);
  const [reading, setReading] = useState(true);
  // A Subida recém-agendada ainda monta as branches: lê de novo quando elas (ou o commit guardado) mudam.
  const built = release.branches.map((branch) => `${branch.repository}@${branch.pullRequest?.mergeCommit ?? branch.commit ?? ''}`).join(',');

  useEffect(() => {
    let current = true;
    setReading(true);
    api.releaseContents(release.id).then(
      (found) => current && setContents(found),
      () => undefined,
    ).finally(() => current && setReading(false));
    return () => {
      current = false;
    };
  }, [api, release.id, built]);

  const outline = useMemo(() => releaseOutline(snapshot, release, contents ?? undefined), [snapshot, release, contents]);
  const scheduledBy = releaseScheduledBy(snapshot.audit ?? [], release);
  const totals = contents ? contentTotals(contents) : null;
  const waiting = RELEASE_ACTIVE.includes(release.status) && release.status !== 'live';
  const when = release.scheduledFor ?? release.createdAt;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Code className="text-base font-semibold">{release.name}</Code>
          <Pill tone={releaseTone(release.status)}>{t.release.status[release.status]}</Pill>
          <span className="flex-1" />
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              await navigator.clipboard?.writeText(releaseSheet({ release, outline, scheduledBy })).catch(() => undefined);
              notify(d.copied);
            }}
          >
            <Copy aria-hidden className="size-3.5" />
            {d.copy}
          </Button>
        </div>
        <p className="text-sm font-medium">{release.status === 'live' ? d.wentUp(dayAndTime(release.updatedAt ?? when, now).toLowerCase()) : d.when(dayAndTime(when, now).toLowerCase())}</p>
        <p className="text-sm text-muted-foreground">{d.scheduledBy(scheduledBy.by ?? d.you, timeAgo(scheduledBy.at, now))}</p>
        {waiting ? <p className="text-sm text-muted-foreground">{release.scheduler ? d.trigger.azure : d.trigger.app}</p> : null}
        {release.scheduler ? <OutLink href={release.scheduler.url}>{d.trigger.openScheduler}</OutLink> : null}
        {release.freezeOverride ? <p className="text-sm text-muted-foreground">{d.freeze(release.freezeOverride.reason)}</p> : null}
        {release.problem ? <p className="text-sm text-destructive">{release.problem}</p> : null}
        <ProdCheckChip release={release} />
        <AfterRelease release={release} />
      </div>

      <ul aria-label={d.totals.label} className="flex flex-wrap gap-2 text-sm">
        {[
          d.totals.cards(outline.cards.length),
          d.totals.repositories(outline.repositories.length),
          d.totals.commits(outline.commits),
          ...(totals ? [d.totals.files(totals.files, totals.added, totals.removed), d.totals.packages(totals.packages)] : []),
          ...(totals && totals.database > 0 ? [d.totals.database(totals.database)] : []),
        ].map((label) => (
          <li key={label} className="rounded-full border border-border bg-muted/40 px-2.5 py-0.5">
            {label}
          </li>
        ))}
      </ul>

      {release.health ? <ReleaseHealthView health={release.health} /> : null}
      {release.runbook ? <RunbookView release={release} /> : null}
      {release.premortem ? <PremortemView premortem={release.premortem} /> : null}

      <Section title={d.cards}>
        <ul className="flex flex-col gap-2">
          {outline.cards.map((card) => (
            <li key={card.taskId} className="flex flex-col gap-1 rounded-lg border border-border px-3.5 py-2.5 text-sm">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {card.cardId !== undefined ? <span className="font-mono text-muted-foreground">#{card.cardId}</span> : null}
                {card.type ? <Pill tone="neutral">{card.type}</Pill> : null}
                <span className="font-medium">{card.title}</span>
              </div>
              <p className={card.consent ? 'text-muted-foreground' : 'text-warning'}>
                {card.consent ? (card.consent.kind === 'client' ? d.consent.client(card.consent.by) : d.consent.developer(card.consent.by)) : d.consent.none}
              </p>
              {card.documents.length > 0 ? (
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
                  <span>{d.documents}:</span>
                  {card.documents.map((document, index) => (
                    <span key={document.id} title={t.documentKind[document.kind]} className="inline-flex items-center gap-1 text-foreground">
                      {index > 0 ? <span className="text-muted-foreground">·</span> : null}
                      {document.kind === 'database-package' ? <Database aria-hidden className="size-3.5" /> : null}
                      {document.title}
                    </span>
                  ))}
                </p>
              ) : null}
              {card.url ? <OutLink href={card.url}>{d.openCard}</OutLink> : null}
            </li>
          ))}
        </ul>
      </Section>

      <Section title={d.byRepository}>
        <ul className="flex flex-col gap-3">
          {outline.repositories.map((repository) => (
            <RepositoryBlock key={repository.repository} repository={repository} reading={reading} />
          ))}
        </ul>
      </Section>

      <DbRevertSection release={release} contents={contents} />

      {/* A nota de risco já vem com o seu título ("Risco da subida"). */}
      {waiting && release.taskIds.length > 0 ? <ReleaseRisk taskIds={release.taskIds} environment="prod" at={when} /> : null}

      <Section title={d.notes}>{release.notes ? <ReleaseNotesView notes={release.notes} notify={notify} {...(release.status === 'live' ? { release: { id: release.id, name: release.name } } : {})} /> : <p className="text-sm text-muted-foreground">{d.noNotes}</p>}</Section>

      {outline.leftOut.length > 0 ? (
        <Disclosure summary={d.leftOut}>
          <ul className="flex flex-col gap-0.5 text-sm text-muted-foreground">
            {outline.leftOut.map((commit) => (
              <li key={`${commit.repository}-${commit.sha}`} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Code>{commit.sha.slice(0, 8)}</Code>
                <span>
                  {commit.subject} ({commit.repository})
                </span>
              </li>
            ))}
          </ul>
        </Disclosure>
      ) : null}
    </div>
  );
}

/** A conferência de produção nas 24 horas depois da Subida: vigiando, limpa ou com erro novo. */
function ProdCheckChip({ release }: { release: Release }): ReactNode {
  const check = release.prodCheck;
  if (release.status !== 'live' || !check) return null;
  const c = t.trail;
  const [Icon, tone, label] =
    check.status === 'clean'
      ? [ShieldCheck, 'text-success', c.prodCleanShort]
      : check.status === 'errors'
        ? [TriangleAlert, 'text-destructive', c.prodErrors(check.incidentIds.length)]
        : [Activity, 'text-primary', c.prodWatching(check.until)];
  return (
    <p className={`inline-flex items-center gap-1.5 text-sm font-medium ${tone}`} data-prod-check={check.status}>
      <Icon aria-hidden className="size-4" />
      {label}
    </p>
  );
}
