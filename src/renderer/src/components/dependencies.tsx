import { Bot, ExternalLink, PackageCheck, RefreshCw } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Dependency, DependencyReport, RepositoryDef, SystemDef } from '@shared/domain/model';
import { countsOf, defaultBumps, needsAttention, sortDependencies, targetOf, worstOf } from '@shared/domain/delivery/dependencies';
import { matches, pageOf } from '@shared/kernel/page';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Code, Disclosure, EmptyNote, Panel, PanelHeader, Pill, Segmented } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { ListSearch, Pager } from '@/components/pager';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const PAGE = 8;
type Filter = 'attention' | 'all';

const SEVERITY_TONE = { critical: 'danger', high: 'danger', medium: 'warn', low: 'warn', unknown: 'warn' } as const satisfies Record<string, Tone>;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** O que a biblioteca pede: a falha mais grave, ou quão atrás ela está. */
function Situation({ item }: { item: Dependency }): ReactNode {
  const d = t.dependencies;
  const worst = worstOf(item.vulnerabilities);
  if (worst) {
    const first = item.vulnerabilities.find((each) => each.severity === worst) ?? item.vulnerabilities[0]!;
    return (
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Pill tone={SEVERITY_TONE[worst]}>{d.severity[worst]}</Pill>
        {first.url ? (
          <a href={first.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-caption underline underline-offset-2">
            {first.id}
            <ExternalLink aria-hidden className="size-3" />
          </a>
        ) : (
          <span className="text-caption text-muted-foreground">{first.id}</span>
        )}
        {item.vulnerabilities.length > 1 ? <span className="text-caption text-muted-foreground">+{item.vulnerabilities.length - 1}</span> : null}
      </span>
    );
  }
  if (item.behind) return <Pill tone={item.behind === 'major' ? 'info' : 'neutral'}>{d.behind[item.behind]}</Pill>;
  return <Pill tone="ok">{d.counts.ok}</Pill>;
}

function DependencyRow({ item, checked, onToggle, locked, inPr }: { item: Dependency; checked: boolean; onToggle: (on: boolean) => void; locked: boolean; inPr: boolean }): ReactNode {
  const d = t.dependencies;
  const to = targetOf(item, true);
  const summary = item.vulnerabilities.find((each) => each.summary)?.summary;
  return (
    <li className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-x-2 gap-y-1 px-5 py-2.5 sm:grid-cols-[1.5rem_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.3fr)]">
      <span className="pt-0.5">
        {to ? (
          <input
            type="checkbox"
            checked={checked}
            disabled={locked}
            onChange={(event) => onToggle(event.target.checked)}
            aria-label={d.pick(item.name)}
            className="size-4 cursor-pointer accent-kind-pr disabled:cursor-default"
          />
        ) : null}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="font-medium break-words">{item.name}</span>
        <span className="truncate text-caption text-muted-foreground">
          {item.manifest}
          {item.dev ? ` · ${d.dev}` : ''}
        </span>
      </span>
      <span className="col-start-2 text-sm tabular-nums sm:col-start-auto">
        <span className="sr-only">{d.columns.now}: </span>
        {item.current}
        {to ? (
          <>
            {' → '}
            <span className="sr-only">{d.columns.to}: </span>
            <span className="font-medium">{to}</span>
          </>
        ) : null}
      </span>
      <span className="col-start-2 flex min-w-0 flex-col gap-1 sm:col-start-auto">
        <Situation item={item} />
        {inPr ? <Pill tone="ok">{d.inPr}</Pill> : null}
        {summary ? <span className="text-caption text-muted-foreground">{summary}</span> : null}
        {item.behind === 'major' && item.vulnerabilities.length === 0 ? <span className="text-caption text-muted-foreground">{d.majorHint}</span> : null}
      </span>
    </li>
  );
}

/** O que o agente fez (ou está fazendo) neste repositório. */
function UpdateStatus({ report }: { report: DependencyReport }): ReactNode {
  const { now } = useApp();
  const d = t.dependencies;
  const update = report.update;
  if (!update) return null;
  if (update.status === 'running') {
    return (
      <p role="status" className="mx-5 mb-3 flex items-center gap-2 rounded-md border border-border bg-muted/50 px-3 py-2 text-sm">
        <Bot aria-hidden className="size-4 shrink-0 animate-pulse text-kind-agent" />
        <span>
          <span className="font-medium">{d.running}:</span> {update.progress ?? d.progress.preparing}
        </span>
      </p>
    );
  }
  return (
    <div className="mx-5 mb-3 flex flex-col gap-1.5 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">{d.result.title}</span>
        {update.finishedAt ? <span className="text-caption text-muted-foreground">{timeAgo(update.finishedAt, now)}</span> : null}
        {update.pullRequest ? (
          <a href={update.pullRequest.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline underline-offset-2">
            {d.result.pr(update.pullRequest.id)}
            <ExternalLink aria-hidden className="size-3.5" />
          </a>
        ) : null}
      </p>
      {update.problem ? <p className="text-destructive">{update.problem}</p> : null}
      {update.applied.length > 0 ? (
        <p>
          <Pill tone="ok">{d.result.applied(update.applied.length)}</Pill>{' '}
          <span className="text-caption text-muted-foreground">{update.applied.map((each) => `${each.name} ${each.to}`).join(', ')}</span>
        </p>
      ) : update.status === 'done' ? (
        <p className="text-muted-foreground">{d.result.none}</p>
      ) : null}
      {update.leftOut.length > 0 ? (
        <Disclosure summary={d.result.leftOut(update.leftOut.length)}>
          <ul className="flex flex-col gap-2">
            {update.leftOut.map((each) => (
              <li key={each.name} className="flex flex-col gap-1">
                <span className="font-medium">
                  {each.name} {each.from} → {each.to}
                </span>
                {each.why ? <pre className="max-h-28 overflow-auto rounded-md bg-muted/60 px-2 py-1 font-mono text-caption whitespace-pre-wrap break-all">{each.why}</pre> : null}
              </li>
            ))}
          </ul>
        </Disclosure>
      ) : null}
      {update.branch || update.testCommand ? (
        <p className="flex flex-wrap gap-x-3 gap-y-1 text-caption text-muted-foreground">
          {update.branch ? <span>{d.result.branch(update.branch)}</span> : null}
          {update.testCommand ? (
            <span>
              {d.result.testedWith} <Code>{update.testCommand}</Code>
            </span>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

function RepositoryDependencies({ repository, report, system }: { repository: RepositoryDef; report: DependencyReport | undefined; system?: SystemDef }): ReactNode {
  const { api, features, notify, now } = useApp();
  const d = t.dependencies;
  const [filter, setFilter] = useState<Filter>('attention');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [checking, setChecking] = useState(false);
  const [sending, setSending] = useState(false);
  const items = useMemo(() => sortDependencies(report?.items ?? []), [report?.items]);
  // O que o agente já levou a um pull request (ainda não mesclado) não vem marcado de novo.
  const inPr = useMemo(
    () => new Set(report?.update?.status === 'done' && report.update.pullRequest ? report.update.applied.map((each) => each.name) : []),
    [report?.update],
  );
  const preset = useMemo(() => new Set(defaultBumps({ items }).map((each) => each.name).filter((name) => !inPr.has(name))), [items, inPr]);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const chosen = picked ?? preset;
  const shown = pageOf(
    items.filter((item) => (filter === 'all' || needsAttention(item)) && matches(query, item.name, item.manifest)),
    page,
    PAGE,
  );
  const counts = countsOf(report ? [report] : []);
  const running = report?.update?.status === 'running' || sending;
  const attention = items.filter(needsAttention).length;
  const choosable = items.filter((item) => chosen.has(item.name) && targetOf(item, true)).map((each) => each.name);
  const headingId = useId();

  async function check(): Promise<void> {
    setChecking(true);
    try {
      await api.checkDependencies(repository.id);
      setPicked(null);
    } catch (error) {
      notify(errorText(error));
    } finally {
      setChecking(false);
    }
  }

  async function update(): Promise<void> {
    setSending(true);
    try {
      await api.updateDependencies(repository.id, choosable);
      setPicked(null);
    } catch (error) {
      notify(errorText(error));
    } finally {
      setSending(false);
    }
  }

  const toggle = (name: string, on: boolean): void => {
    const next = new Set(chosen);
    if (on) next.add(name);
    else next.delete(name);
    setPicked(next);
  };

  return (
    <section aria-labelledby={headingId} className="border-t border-border">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 pt-3 pb-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <h3 id={headingId} className="font-heading text-sm font-semibold break-all">
            {repository.name}
          </h3>
          {system ? <span className="text-caption text-muted-foreground">{system.name}</span> : null}
          {counts.vulnerable > 0 ? <Pill tone={counts.critical > 0 ? 'danger' : 'warn'}>{d.counts.vulnerable(counts.vulnerable)}</Pill> : null}
          {counts.outdated > 0 ? <Pill tone="neutral">{d.counts.outdated(counts.outdated)}</Pill> : null}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-caption text-muted-foreground">{report?.checkedAt ? d.checkedAt(timeAgo(report.checkedAt, now)) : d.never}</span>
          <Button size="sm" variant="ghost" icon={<RefreshCw aria-hidden />} busy={checking || report?.status === 'checking'} disabled={checking || report?.status === 'checking'} onClick={() => void check()} aria-label={`${d.check}: ${repository.name}`}>
            {checking || report?.status === 'checking' ? d.checking : d.check}
          </Button>
        </div>
      </header>
      {report?.status === 'not-cloned' ? <p className="px-5 pb-3 text-sm text-muted-foreground">{d.notCloned(repository.name)}</p> : null}
      {report?.status === 'failed' && report.problem ? <p className="px-5 pb-3 text-sm text-destructive">{d.failed(report.problem)}</p> : null}
      {report?.status === 'done' && (report.manifests?.length ?? 0) === 0 && items.length === 0 ? <p className="px-5 pb-3 text-sm text-muted-foreground">{d.noManifests}</p> : null}
      {report?.status === 'done' && items.length > 0 && attention === 0 ? (
        <p className="flex items-center gap-2 px-5 pb-3 text-sm text-muted-foreground">
          <PackageCheck aria-hidden className="size-4 text-success" />
          {d.allGood}
        </p>
      ) : null}
      {report ? <UpdateStatus report={report} /> : null}
      {items.length > 0 && (attention > 0 || filter === 'all') ? (
        <>
          <div className="flex flex-wrap items-center gap-2 px-5 pb-2">
            <Segmented<Filter>
              size="sm"
              label={d.filter.label}
              value={filter}
              onChange={(value) => {
                setFilter(value);
                setPage(0);
              }}
              options={[
                { value: 'attention', label: `${d.filter.attention} (${attention})` },
                { value: 'all', label: `${d.filter.all} (${items.length})` },
              ]}
            />
            {items.length > PAGE ? (
              <ListSearch
                label={d.search}
                value={query}
                onChange={(value) => {
                  setQuery(value);
                  setPage(0);
                }}
                className="max-w-64"
              />
            ) : null}
          </div>
          <div className="hidden grid-cols-[1.5rem_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.3fr)] gap-x-2 px-5 pb-1 text-[0.6875rem] font-semibold tracking-[0.06em] text-muted-foreground uppercase sm:grid" aria-hidden>
            <span />
            <span>{d.columns.name}</span>
            <span>
              {d.columns.now} → {d.columns.to}
            </span>
            <span>{d.columns.what}</span>
          </div>
          {shown.total === 0 ? (
            <EmptyNote>{d.noMatch}</EmptyNote>
          ) : (
            <ul className="divide-y divide-border border-y border-border">
              {shown.items.map((item) => (
                <DependencyRow key={`${item.manifest}:${item.name}`} item={item} checked={chosen.has(item.name)} locked={running} inPr={inPr.has(item.name)} onToggle={(on) => toggle(item.name, on)} />
              ))}
            </ul>
          )}
          <Pager label={`${d.page} ${repository.name}`} page={shown} onPage={setPage} className="px-5 pt-2" />
          {features.repos ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3">
              <Button size="sm" variant="primary" icon={<Bot aria-hidden />} busy={running} disabled={running || choosable.length === 0} onClick={() => void update()}>
                {d.update(choosable.length)}
              </Button>
              <span className="text-caption text-muted-foreground">{features.azure ? d.updateHint : d.needsAi}</span>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

/**
 * Bibliotecas e falhas de segurança, por sistema e repositório: o que está
 * velho ou tem falha conhecida, e o agente que atualiza testando uma por vez.
 */
export function DependenciesPanel(): ReactNode {
  const { api, snapshot, systemId, notify, now } = useApp();
  const d = t.dependencies;
  const [checking, setChecking] = useState(false);
  const systems = snapshot.systems.filter((system) => !systemId || system.id === systemId);
  const reports = snapshot.dependencies ?? [];
  const rows = systems.flatMap((system) =>
    system.repositoryIds.flatMap((id) => {
      const repository = snapshot.repositories.find((each) => each.id === id);
      return repository ? [{ repository, system, report: reports.find((each) => each.repositoryId === id) }] : [];
    }),
  );
  const unique = rows.filter((row, index) => rows.findIndex((other) => other.repository.id === row.repository.id) === index);
  const rank = (report: DependencyReport | undefined): number => {
    if (!report) return 5;
    const counts = countsOf([report]);
    return counts.critical > 0 ? 0 : counts.vulnerable > 0 ? 1 : counts.outdated > 0 ? 2 : 3;
  };
  const ordered = [...unique].sort((a, b) => rank(a.report) - rank(b.report) || a.repository.name.localeCompare(b.repository.name));
  const [page, setPage] = useState(0);
  const shown = pageOf(ordered, page, 6);
  const totals = countsOf(unique.flatMap((row) => (row.report ? [row.report] : [])));
  const checkedAt = unique
    .map((row) => row.report?.checkedAt)
    .filter((each): each is string => Boolean(each))
    .sort()
    .at(-1);

  return (
    <Panel aria-labelledby="dependencies-title">
      <PanelHeader
        id="dependencies-title"
        title={d.title}
        action={
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-caption text-muted-foreground">{checkedAt ? d.checkedAt(timeAgo(checkedAt, now)) : d.never}</span>
            <Button
              size="sm"
              variant="ghost"
              busy={checking}
              disabled={unique.length === 0}
              icon={<RefreshCw aria-hidden />}
              onClick={async () => {
                setChecking(true);
                try {
                  await api.checkDependencies();
                } catch (error) {
                  notify(errorText(error));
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
      <p className="px-5 pb-2 text-muted-foreground">{d.intro}</p>
      {totals.vulnerable + totals.outdated > 0 ? (
        <p className="flex flex-wrap gap-2 px-5 pb-3">
          {totals.vulnerable > 0 ? <Pill tone={totals.critical > 0 ? 'danger' : 'warn'}>{d.counts.vulnerable(totals.vulnerable)}</Pill> : null}
          {totals.outdated > 0 ? <Pill tone="neutral">{d.counts.outdated(totals.outdated)}</Pill> : null}
        </p>
      ) : null}
      {unique.length === 0 ? (
        <EmptyNote>{d.noSystems}</EmptyNote>
      ) : (
        <>
          {shown.items.map((row) => (
            <RepositoryDependencies key={row.repository.id} repository={row.repository} report={row.report} system={systemId ? undefined : row.system} />
          ))}
          <Pager label={d.title} page={shown} onPage={setPage} className="border-t border-border px-5 pt-2" />
        </>
      )}
    </Panel>
  );
}
