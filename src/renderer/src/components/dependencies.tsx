import { Bot, ChevronRight, ExternalLink, PackageCheck, RefreshCw } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Dependency, DependencyReport, RepositoryDef } from '@shared/domain/model';
import { countsOf, defaultBumps, dependencyProjects, needsAttention, projectNeedsAttention, sortDependencies, targetOf, worstOf } from '@shared/domain/delivery/dependencies';
import type { DependencyProject } from '@shared/domain/delivery/dependencies';
import { matches, pageOf } from '@shared/kernel/page';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Code, Disclosure, EmptyNote, Panel, PanelHeader, Pill, Segmented, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { ListSearch, Pager } from '@/components/pager';
import { useApp } from '@/lib/app';
import { setFolds, useFold } from '@/lib/remembered';
import { t } from '@/textos';

const PAGE = 8;
/** Quantos projetos aparecem de cada vez. */
const PROJECTS_PAGE = 8;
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

/** As contagens de um repositório ou projeto, numa linha: falhas, desatualizadas, ou em dia. */
function Counts({ counts, problem, checked }: { counts: { vulnerable: number; outdated: number; critical: number }; problem?: boolean; checked: boolean }): ReactNode {
  const d = t.dependencies;
  if (counts.vulnerable + counts.outdated === 0) {
    if (problem) return <Pill tone="warn">{d.projects.problem}</Pill>;
    return checked ? <Pill tone="ok">{d.projects.allGood}</Pill> : <span className="text-caption text-muted-foreground">{d.projects.notChecked}</span>;
  }
  return (
    <>
      {counts.vulnerable > 0 ? <Pill tone={counts.critical > 0 ? 'danger' : 'warn'}>{d.counts.vulnerable(counts.vulnerable)}</Pill> : null}
      {counts.outdated > 0 ? <Pill tone="neutral">{d.counts.outdated(counts.outdated)}</Pill> : null}
    </>
  );
}

const repoKey = (id: string): string => `dependencias:repositorio:${id}`;
const projectKey = (id: string): string => `dependencias:projeto:${id}`;

function RepositoryDependencies({ repository, report, single }: { repository: RepositoryDef; report: DependencyReport | undefined; single: boolean }): ReactNode {
  const { api, features, notify, now } = useApp();
  const d = t.dependencies;
  const [open, setOpen] = useFold(repoKey(repository.id), single);
  const [filter, setFilter] = useState<Filter>('attention');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [checking, setChecking] = useState(false);
  const [sending, setSending] = useState(false);
  const items = useMemo(() => sortDependencies(report?.items ?? []), [report?.items]);
  // O que o agente já levou a um pull request (ainda não mesclado) não vem marcado de novo.
  const inPr = useMemo(() => new Set(report?.update?.status === 'done' && report.update.pullRequest ? report.update.applied.map((each) => each.name) : []), [report?.update]);
  const preset = useMemo(
    () =>
      new Set(
        defaultBumps({ items })
          .map((each) => each.name)
          .filter((name) => !inPr.has(name)),
      ),
    [items, inPr],
  );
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
  const bodyId = useId();
  const busy = checking || report?.status === 'checking';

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
    <li className="border-t border-border first:border-t-0">
      <section aria-labelledby={headingId} data-testid="dependency-repository">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1.5 pr-3 pl-5 sm:pl-9">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h4 id={headingId} className="text-sm font-medium break-all">
              <button
                type="button"
                aria-expanded={open}
                aria-controls={bodyId}
                onClick={() => setOpen(!open)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-sm text-left hover:underline"
              >
                <ChevronRight aria-hidden className={cx('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
                {repository.name}
              </button>
            </h4>
            <Counts counts={counts} problem={report?.status === 'failed' || report?.status === 'not-cloned'} checked={Boolean(report?.checkedAt)} />
            {running ? (
              <Pill tone="info" icon={<Bot aria-hidden className="size-3.5 animate-pulse" />}>
                {d.running}
              </Pill>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden text-caption text-muted-foreground sm:inline">{report?.checkedAt ? d.checkedAt(timeAgo(report.checkedAt, now)) : d.never}</span>
            <Button size="sm" variant="ghost" icon={<RefreshCw aria-hidden />} busy={busy} disabled={busy} onClick={() => void check()} aria-label={`${d.check}: ${repository.name}`}>
              {busy ? d.checking : d.check}
            </Button>
          </div>
        </div>
        {open ? (
          <div id={bodyId} className="pb-2 pl-4">
            {report?.status === 'not-cloned' ? <p className="px-5 pb-3 text-sm text-muted-foreground">{d.notCloned(repository.name)}</p> : null}
            {report?.status === 'failed' && report.problem ? <p className="px-5 pb-3 text-sm text-destructive">{d.failed(report.problem)}</p> : null}
            {report?.status === 'done' && (report.manifests?.length ?? 0) === 0 && items.length === 0 ? <p className="px-5 pb-3 text-sm text-muted-foreground">{d.noManifests}</p> : null}
            {report?.status === 'done' && items.length > 0 && attention === 0 ? (
              <p className="flex items-center gap-2 px-5 pb-3 text-sm text-muted-foreground">
                <PackageCheck aria-hidden className="size-4 text-success" />
                {d.allGood}
              </p>
            ) : null}
            {!report ? <p className="px-5 pb-3 text-sm text-muted-foreground">{d.never}</p> : null}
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
                      {
                        value: 'attention',
                        label: `${d.filter.attention} (${attention})`,
                      },
                      {
                        value: 'all',
                        label: `${d.filter.all} (${items.length})`,
                      },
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
                <div
                  className="hidden grid-cols-[1.5rem_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.3fr)] gap-x-2 px-5 pb-1 text-[0.6875rem] font-semibold tracking-[0.06em] text-muted-foreground uppercase sm:grid"
                  aria-hidden
                >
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
                      <DependencyRow
                        key={`${item.manifest}:${item.name}`}
                        item={item}
                        checked={chosen.has(item.name)}
                        locked={running}
                        inPr={inPr.has(item.name)}
                        onToggle={(on) => toggle(item.name, on)}
                      />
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
          </div>
        ) : null}
      </section>
    </li>
  );
}

/** Um projeto: uma linha que abre os repositórios dele. Recolhido, diz só o que soma. */
function ProjectDependencies({ project, single, searching }: { project: DependencyProject; single: boolean; searching: boolean }): ReactNode {
  const { now } = useApp();
  const d = t.dependencies;
  const [remembered, setOpen] = useFold(projectKey(project.system.id), single);
  // Procurando, o projeto achado vem aberto: o repositório que bateu já aparece.
  const open = remembered || searching;
  const headingId = useId();
  const bodyId = useId();
  return (
    <section aria-labelledby={headingId} className="border-t border-border" data-testid="dependency-project">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <h3 id={headingId} className="font-heading text-sm font-semibold">
            <button
              type="button"
              aria-expanded={open}
              aria-controls={bodyId}
              onClick={() => setOpen(!open)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm text-left hover:underline"
            >
              <ChevronRight aria-hidden className={cx('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
              {project.system.name}
            </button>
          </h3>
          <span className="text-caption text-muted-foreground">{d.projects.repos(project.rows.length)}</span>
          <Counts counts={project.counts} problem={project.problem} checked={Boolean(project.checkedAt)} />
        </div>
        <span className="text-caption text-muted-foreground">{project.checkedAt ? d.checkedAt(timeAgo(project.checkedAt, now)) : d.never}</span>
      </div>
      {open ? (
        <ul id={bodyId} className="pb-1" aria-label={d.projects.repos(project.rows.length)}>
          {project.rows.map((row) => (
            <RepositoryDependencies key={row.repository.id} repository={row.repository} report={row.report} single={project.rows.length === 1} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/**
 * Bibliotecas e falhas de segurança, por projeto: cada projeto é uma linha que
 * abre os repositórios dele, e cada repositório abre a lista de bibliotecas e
 * o agente que atualiza testando uma por vez. O que fica aberto é lembrado.
 */
export function DependenciesPanel(): ReactNode {
  const { api, snapshot, systemId, notify, now } = useApp();
  const d = t.dependencies;
  const [open, setOpen] = useFold('dependencias:painel', true);
  const [checking, setChecking] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const projects = useMemo(() => dependencyProjects(snapshot, systemId), [snapshot, systemId]);
  const attention = projects.filter(projectNeedsAttention);
  const found = projects
    .filter((project) => filter === 'all' || projectNeedsAttention(project))
    .flatMap((project): DependencyProject[] => {
      if (matches(query, project.system.name)) return [project];
      const rows = project.rows.filter((row) => matches(query, row.repository.name));
      return rows.length > 0 ? [{ ...project, rows }] : [];
    });
  const shown = pageOf(found, page, PROJECTS_PAGE);
  const repositories = projects.flatMap((project) => project.rows);
  const totals = countsOf(repositories.flatMap((row) => (row.report ? [row.report] : [])));
  const checkedAt = repositories
    .map((row) => row.report?.checkedAt)
    .filter((each): each is string => Boolean(each))
    .sort()
    .at(-1);
  const single = projects.length === 1;
  const bodyId = useId();

  return (
    <Panel aria-labelledby="dependencies-title">
      <PanelHeader
        id="dependencies-title"
        title={d.title}
        fold={{ open, onToggle: setOpen, controls: bodyId }}
        summary={
          totals.vulnerable + totals.outdated > 0 ? (
            <span className="flex flex-wrap gap-2">
              {totals.vulnerable > 0 ? <Pill tone={totals.critical > 0 ? 'danger' : 'warn'}>{d.counts.vulnerable(totals.vulnerable)}</Pill> : null}
              {totals.outdated > 0 ? <Pill tone="neutral">{d.counts.outdated(totals.outdated)}</Pill> : null}
            </span>
          ) : null
        }
        action={
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-caption text-muted-foreground">{checkedAt ? d.checkedAt(timeAgo(checkedAt, now)) : d.never}</span>
            <Button
              size="sm"
              variant="ghost"
              busy={checking}
              disabled={repositories.length === 0}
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
      {open ? (
        <div id={bodyId}>
          <p className="max-w-prose px-5 pb-3 text-sm text-muted-foreground">{d.intro}</p>
          {projects.length === 0 ? (
            <EmptyNote>{d.noSystems}</EmptyNote>
          ) : (
            <>
              {projects.length > 1 ? (
                <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
                  <Segmented<Filter>
                    size="sm"
                    label={d.projects.show}
                    value={filter}
                    onChange={(value) => {
                      setFilter(value);
                      setPage(0);
                    }}
                    options={[
                      {
                        value: 'all',
                        label: `${d.projects.all} (${projects.length})`,
                      },
                      {
                        value: 'attention',
                        label: `${d.projects.attention} (${attention.length})`,
                      },
                    ]}
                  />
                  <ListSearch
                    label={d.projects.search}
                    value={query}
                    onChange={(value) => {
                      setQuery(value);
                      setPage(0);
                    }}
                    className="max-w-72"
                  />
                  <span className="ml-auto flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setFolds(
                          found.map((project) => projectKey(project.system.id)),
                          true,
                        )
                      }
                    >
                      {d.projects.openAll}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setFolds(
                          found.map((project) => projectKey(project.system.id)),
                          false,
                        )
                      }
                    >
                      {d.projects.closeAll}
                    </Button>
                  </span>
                </div>
              ) : null}
              {found.length === 0 ? (
                <EmptyNote>{query.trim() ? d.projects.noMatch : d.projects.noProblems(projects.length)}</EmptyNote>
              ) : (
                <>
                  {shown.items.map((project) => (
                    <ProjectDependencies key={project.system.id} project={project} single={single} searching={query.trim().length > 0} />
                  ))}
                  <Pager label={d.projects.page} page={shown} onPage={setPage} className="border-t border-border px-5 py-2" />
                </>
              )}
            </>
          )}
        </div>
      ) : null}
    </Panel>
  );
}
