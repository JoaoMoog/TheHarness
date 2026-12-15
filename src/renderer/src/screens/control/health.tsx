import { CalendarClock, CircleCheck, LoaderCircle, TriangleAlert, X, HeartPulse } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ENVIRONMENT_ORDER } from '@shared/domain/model';
import { filterRows, healthGrid } from '@shared/domain/control/room';
import type { CellState, HealthCell } from '@shared/domain/control/room';
import { clock, timeAgo } from '@shared/presentation/format/dates';
import { Panel, cx } from '@/components/kit';
import { ListSearch, Pager } from '@/components/pager';
import { pageOf } from '@shared/kernel/page';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { EmptyState } from '@/components/help';
import { t } from '@/textos';
import { RoomHeader, c, usePeek } from './shared';

/* ------------------------------------------------------- saúde por ambiente */

const CELL_STYLE: Record<CellState, string> = {
  ok: 'border-success/40 bg-success-soft text-success',
  running: 'border-kind-pipeline/40 bg-kind-pipeline/10 text-kind-pipeline',
  failed: 'border-destructive/50 bg-destructive-soft text-destructive',
  flaky: 'border-warning/50 bg-warning-soft text-warning',
  diverged: 'border-warning/50 bg-warning-soft text-warning',
  release: 'border-kind-release/50 bg-kind-release/10 text-kind-release',
  unknown: 'border-border bg-muted/50 text-muted-foreground',
};

const CELL_ICON: Record<CellState, ReactNode> = {
  ok: <CircleCheck aria-hidden className="size-3.5 shrink-0" />,
  running: <LoaderCircle aria-hidden className="size-3.5 shrink-0 animate-spin" />,
  failed: <X aria-hidden className="size-3.5 shrink-0" />,
  flaky: <TriangleAlert aria-hidden className="size-3.5 shrink-0" />,
  diverged: <TriangleAlert aria-hidden className="size-3.5 shrink-0" />,
  release: <CalendarClock aria-hidden className="size-3.5 shrink-0" />,
  unknown: null,
};

function Cell({ repository, repositoryId, cell }: { repository: string; repositoryId: string; cell: HealthCell }): ReactNode {
  const { now } = useApp();
  const peek = usePeek();
  const h = c.health;
  const detail = [
    cell.release ? h.release(clock(new Date(cell.release.at)), cell.release.tasks) : null,
    cell.diverged > 0 ? h.diverged(cell.diverged) : null,
    cell.moving > 0 ? h.moving(cell.moving) : null,
    cell.live > 0 && !cell.release ? h.live(cell.live) : null,
    cell.run?.failure?.summary && (cell.state === 'failed' || cell.state === 'flaky') ? cell.run.failure.summary : null,
  ].filter(Boolean);
  const link: { label: string; run: () => void } | null = cell.release
    ? { label: h.viewRelease, run: () => peek({ kind: 'release', releaseId: cell.release!.releaseId }) }
    : cell.canBringBack
      ? { label: h.bringBack, run: () => peek({ kind: 'drift', repositoryId, sha: cell.canBringBack!.sha }) }
      : cell.run && (cell.state === 'failed' || cell.state === 'flaky' || cell.state === 'running')
        ? { label: h.viewLog, run: () => peek({ kind: 'run', pipelineId: cell.run!.pipelineId, runId: cell.run!.id }) }
        : null;
  // Uma linha por célula: o estado e o resumo (cortado); o texto inteiro aparece ao passar o mouse.
  const when = cell.run ? `${cell.branch} · ${timeAgo(cell.run.startedAt, now)}` : cell.branch;
  return (
    <td className="p-0.5 align-middle">
      <div
        className={cx('flex h-8 min-w-0 items-center gap-1.5 rounded-md border px-2', CELL_STYLE[cell.state])}
        aria-label={h.cell(repository, t.environment[cell.environment], h.state[cell.state])}
        title={[when, ...detail].filter(Boolean).join('\n')}
      >
        <span className="flex shrink-0 items-center gap-1 text-caption font-semibold">
          {CELL_ICON[cell.state]}
          {h.state[cell.state]}
        </span>
        {detail.length > 0 ? <span className="min-w-0 flex-1 truncate text-[0.6875rem] text-foreground/70">{detail.join(' · ')}</span> : <span className="flex-1" />}
        {link ? (
          <button type="button" onClick={link.run} className="shrink-0 cursor-pointer text-[0.6875rem] font-medium whitespace-nowrap underline underline-offset-2">
            {link.label}
          </button>
        ) : null}
      </div>
    </td>
  );
}

/** Quantos repositórios cabem numa página da saúde. */
const HEALTH_PAGE = 8;

export function HealthGrid({ switcher }: { switcher?: ReactNode } = {}): ReactNode {
  const { snapshot, now, systemId } = useApp();
  const all = useMemo(() => healthGrid(snapshot, now, systemId), [snapshot, now, systemId]);
  const [query, setQuery] = useState('');
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [page, setPage] = useState(0);
  const shown = useMemo(() => pageOf(filterRows(all, query, onlyProblems), page, HEALTH_PAGE), [all, query, onlyProblems, page]);
  const id = useId();
  const h = c.health;
  const many = all.length > HEALTH_PAGE;
  return (
    <Panel aria-labelledby={id} data-tour="health" className="gap-0 py-0">
      <RoomHeader id={id} icon={<HeartPulse aria-hidden className="size-3.5 text-success" />} title={h.title} hint={switcher ? undefined : h.hint} action={switcher} help="health" />
      {all.length === 0 ? (
        <EmptyState
          needs={['azure']}
          connectText={t.help.empty.blocks.health}
          quietText={t.help.empty.quiet.health}
          action={{ label: t.help.empty.toConnections, run: () => navigate({ screen: 'connections' }) }}
        />
      ) : (
        <div className="px-3 pb-3">
          {many ? (
            <div className="flex flex-wrap items-center gap-2 px-1 pb-2">
              <ListSearch
                label={h.search}
                value={query}
                onChange={(value) => {
                  setQuery(value);
                  setPage(0);
                }}
              />
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-caption font-medium">
                <input
                  type="checkbox"
                  checked={onlyProblems}
                  onChange={(event) => {
                    setOnlyProblems(event.target.checked);
                    setPage(0);
                  }}
                  className="size-3.5 accent-kind-card"
                />
                {h.onlyProblems}
              </label>
            </div>
          ) : null}
          {shown.total === 0 ? (
            <p className="px-1 pb-1 text-sm text-muted-foreground">{onlyProblems && !query.trim() ? h.noProblems : h.noMatch}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="text-[0.6875rem] tracking-[0.06em] text-muted-foreground uppercase">
                    <th scope="col" className="w-[30%] px-1 pb-1 text-left font-semibold">
                      {h.repository}
                    </th>
                    {ENVIRONMENT_ORDER.map((environment) => (
                      <th key={environment} scope="col" className="px-1 pb-1 text-center font-semibold">
                        {t.environment[environment]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.items.map((row) => (
                    <tr key={row.repository.id}>
                      <th scope="row" className="truncate px-1 text-left font-medium" title={row.system ? `${row.repository.name} · ${row.system.name}` : row.repository.name}>
                        <span className="block truncate leading-tight">{row.repository.name}</span>
                        {row.system ? <span className="block truncate text-[0.6875rem] leading-tight font-normal text-muted-foreground">{row.system.name}</span> : null}
                      </th>
                      {row.cells.map((cell) => (
                        <Cell key={cell.environment} repository={row.repository.name} repositoryId={row.repository.id} cell={cell} />
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager label={h.title} page={shown} onPage={setPage} className="px-1 pt-2" />
        </div>
      )}
    </Panel>
  );
}
