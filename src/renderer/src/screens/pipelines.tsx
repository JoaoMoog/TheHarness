import { ChevronRight, GitBranch, Play, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { EnvironmentId, Pipeline, PipelineStage } from '@shared/domain/model';
import { ENVIRONMENT_ORDER } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { pageOf } from '@shared/kernel/page';
import { parseHash } from '@shared/contracts/routes';
import { boardCounts, pipelineBoard } from '@shared/domain/delivery/pipeline-board';
import type { BoardFilter, BoardGroup, BoardRow, BoardState } from '@shared/domain/delivery/pipeline-board';
import { RunRow, StageFlow, StageTrack } from '@/components/pipeline';
import { RunCardChip, RunOwnerPicker } from '@/components/trail';
import { ownedRuns } from '@shared/domain/tasks/trail';
import type { OwnedRun } from '@shared/domain/tasks/trail';
import { Button, Code, Disclosure, Modal, Panel, PanelHeader, Pill, ScreenHeader, Select, Tag, TextInput, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { ListSearch, Pager } from '@/components/pager';
import { useApp, useSystemFilter } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { HelpTip } from '@/components/help';
import { askData } from '@/components/chat/ask-about';
import { t } from '@/textos';
import { Table, TableBody, TableHeader, TableRow } from '@/components/ui/table';

/** A tabela onde a pessoa dá a cada etapa um nome simples e um ambiente. */
function Stages({ pipeline }: { pipeline: Pipeline }): ReactNode {
  const { api, notify } = useApp();
  const [draft, setDraft] = useState<PipelineStage[] | null>(null);
  const editing = draft !== null;
  const stages = draft ?? pipeline.stages;

  const change = (id: string, patch: Partial<PipelineStage>): void =>
    setDraft((current) => (current ?? pipeline.stages).map((stage) => (stage.id === id ? { ...stage, ...patch } : stage)));

  async function save(): Promise<void> {
    if (!draft) return;
    await api.savePipelineStages(pipeline.id, draft);
    setDraft(null);
    notify(t.pipelines.stagesSaved);
  }

  const headingId = `stages-${pipeline.id}`;
  return (
    <Panel>
      <PanelHeader
        title={t.pipelines.stages}
        id={headingId}
        action={
          editing ? (
            <span className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
                {t.common.cancel}
              </Button>
              <Button size="sm" variant="primary" onClick={save}>
                {t.pipelines.saveStages}
              </Button>
            </span>
          ) : (
            <Button size="sm" onClick={() => setDraft(pipeline.stages)}>
              {t.pipelines.editStages}
            </Button>
          )
        }
      />
      <div tabIndex={0} role="region" aria-labelledby={headingId} className="relative overflow-x-auto pb-2">
        <Table className="min-w-[34rem] text-left">
          <TableHeader>
            <TableRow className="text-caption text-muted-foreground hover:bg-transparent">
              <th scope="col" className="px-5 py-2 font-medium">
                {t.pipelines.simpleName}
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                {t.pipelines.technicalName}
              </th>
              <th scope="col" className="px-5 py-2 font-medium">
                {t.pipelines.publishesTo}
              </th>
            </TableRow>
          </TableHeader>
          <TableBody>
            {stages.map((stage) => (
              <TableRow key={stage.id}>
                <th scope="row" className="px-5 py-2.5 font-medium">
                  {editing ? (
                    <TextInput
                      id={`stage-label-${pipeline.id}-${stage.id}`}
                      aria-label={`${t.pipelines.simpleName}: ${stage.technicalName}`}
                      value={stage.label}
                      onChange={(event) => change(stage.id, { label: event.target.value })}
                    />
                  ) : (
                    stage.label
                  )}
                </th>
                <td className="px-3 py-2.5">
                  <Code className="text-muted-foreground">{stage.technicalName}</Code>
                </td>
                <td className="px-5 py-2.5">
                  {editing ? (
                    <Select
                      id={`stage-environment-${pipeline.id}-${stage.id}`}
                      aria-label={`${t.pipelines.publishesTo}: ${stage.technicalName}`}
                      value={stage.environment ?? ''}
                      onChange={(event) =>
                        change(stage.id, { environment: (event.target.value || undefined) as EnvironmentId | undefined })
                      }
                    >
                      <option value="">{t.pipelines.doesNotPublish}</option>
                      {ENVIRONMENT_ORDER.map((environment) => (
                        <option key={environment} value={environment}>
                          {t.environment[environment]}
                        </option>
                      ))}
                    </Select>
                  ) : stage.environment ? (
                    t.environment[stage.environment]
                  ) : (
                    <span className="text-muted-foreground">{t.pipelines.doesNotPublish}</span>
                  )}
                </td>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Panel>
  );
}

function Detail({ pipeline, runs }: { pipeline: Pipeline; runs: readonly OwnedRun[] }): ReactNode {
  const { snapshot, now, open } = useApp();
  const system = snapshot.systems.find((candidate) => candidate.id === pipeline.systemId);
  const mine = runs.filter((run) => run.pipelineId === pipeline.id);
  const last = mine[0];

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {system ? <Tag>{system.name}</Tag> : null}
          {t.connections.project}: {pipeline.azureProject}
        </span>
        <Button
          variant="primary"
          icon={<Play aria-hidden className="size-4" />}
          onClick={() => open({ kind: 'run', pipelineId: pipeline.id })}
        >
          {t.pipelines.run}
        </Button>
      </div>

      <section aria-labelledby={`flow-${pipeline.id}`} className="flex flex-col gap-3">
        <h3 id={`flow-${pipeline.id}`} className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold">
          {last ? t.pipelines.board.lastRun : t.pipelines.howItWorks}
          {last ? (
            <span className="font-normal text-muted-foreground">{t.pipelines.board.lastRunBy(last.branch, last.startedBy, timeAgo(last.startedAt, now))}</span>
          ) : null}
        </h3>
        {pipeline.explanation && !last ? <p className="max-w-[65ch] text-muted-foreground">{pipeline.explanation}</p> : null}
        <StageFlow stages={pipeline.stages} run={last} />
      </section>

      <section aria-labelledby={`runs-${pipeline.id}`} className="flex flex-col gap-1">
        <h3 id={`runs-${pipeline.id}`} className="text-sm font-semibold">
          {t.pipelines.runs}
        </h3>
        {mine.length === 0 ? (
          <p className="text-muted-foreground">{t.pipelines.noRuns}</p>
        ) : (
          <ul className="-mx-5 divide-y divide-border">
            {mine.map((run) => (
              <li key={run.id} data-ask={askData({ kind: 'run', id: run.id, label: `${pipeline.name} · ${run.branch}`, ...(run.failure?.summary ? { detail: run.failure.summary } : {}) })}>
                <RunRow run={run} pipeline={pipeline} now={now} card={run.taskId ? <RunCardChip run={run} /> : <RunOwnerPicker run={run} pipeline={pipeline} />} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Dar nome simples e ambiente às etapas é raro: fica fechado. A key recomeça qualquer edição pela metade. */}
      <Disclosure summary={t.pipelines.board.stagesNames}>
        <Stages key={pipeline.id} pipeline={pipeline} />
      </Disclosure>
    </div>
  );
}

const PAGE_SIZE = 10;
const FILTERS: BoardFilter[] = ['all', 'attention', 'running', 'failed'];

const BOARD_TONE: Record<BoardState, Tone> = {
  running: 'info',
  approval: 'warn',
  failed: 'danger',
  canceled: 'neutral',
  succeeded: 'ok',
  never: 'neutral',
};

/** O que a linha diz de onde a execução parou: "Parou em Abrir H". */
function whereText(row: BoardRow): string {
  const b = t.pipelines.board;
  if (!row.run) return '';
  if (!row.stoppedAt) return Object.keys(row.run.stages).length === 0 ? b.noStages : '';
  const whole = row.state === 'succeeded' && row.done === row.planned && row.stoppedAt.id === row.pipeline.stages[row.pipeline.stages.length - 1]?.id;
  return whole ? `${b.where.succeeded} ${b.whole}` : `${b.where[row.state]} “${row.stoppedAt.label}”`;
}

function BoardLine({ row, onOpen }: { row: BoardRow; onOpen: (id: string) => void }): ReactNode {
  const { now } = useApp();
  const b = t.pipelines.board;
  const { pipeline, run } = row;
  const where = whereText(row);
  const ago = run ? timeAgo(run.startedAt, now) : '';
  return (
    <li data-ask={askData({ kind: 'pipeline', id: pipeline.id, label: pipeline.name })}>
      <button
        type="button"
        onClick={() => onOpen(pipeline.id)}
        className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-2 px-5 py-3 text-left hover:bg-muted focus-visible:bg-muted md:grid-cols-[minmax(12rem,22rem)_minmax(0,1fr)_auto]"
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate font-medium" title={pipeline.name}>
            {pipeline.name}
          </span>
          <span className="flex min-w-0 items-center gap-1 text-caption text-muted-foreground">
            {run ? (
              <>
                <GitBranch aria-hidden className="size-3 shrink-0" />
                <span className="truncate">{[run.branch, run.startedBy].filter(Boolean).join(' · ')}</span>
                {(run as OwnedRun).taskId ? <RunCardChip run={run as OwnedRun} /> : null}
              </>
            ) : (
              b.state.never
            )}
          </span>
        </span>
        <span className="col-span-2 row-start-2 flex min-w-0 flex-col gap-1 md:col-span-1 md:row-start-auto">
          <StageTrack pipeline={pipeline} run={run} stoppedAt={row.stoppedAt?.id} />
          {where ? <span className="truncate text-caption text-muted-foreground">{where}</span> : null}
        </span>
        <span className="col-start-2 row-start-1 flex items-center justify-end gap-3 md:col-start-auto md:row-start-auto">
          {run ? (
            <span className="flex flex-col items-end gap-1">
              <Pill tone={BOARD_TONE[row.state]}>{b.state[row.state]}</Pill>
              <span className="text-caption whitespace-nowrap text-muted-foreground">{ago}</span>
            </span>
          ) : null}
          <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </span>
      </button>
    </li>
  );
}

function ProjectGroup({ group, onOpen }: { group: BoardGroup; onOpen: (id: string) => void }): ReactNode {
  const { now } = useApp();
  const b = t.pipelines.board;
  const [page, setPage] = useState(0);
  const shown = pageOf(group.rows, page, PAGE_SIZE);
  const id = `project-${group.project.replace(/[^a-z0-9]+/gi, '-')}`;
  return (
    <Panel aria-labelledby={id}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 pt-4 pb-2">
        <h2 id={id} className="text-base font-semibold">
          {group.project}
        </h2>
        <span className="text-caption text-muted-foreground">{b.group(group.rows.length + group.never.length, group.lastAt ? timeAgo(group.lastAt, now) : undefined)}</span>
      </header>
      {group.rows.length > 0 ? (
        <ul className="divide-y divide-border border-t border-border">
          {shown.items.map((row) => (
            <BoardLine key={row.pipeline.id} row={row} onOpen={onOpen} />
          ))}
        </ul>
      ) : (
        <p className="px-5 pb-2 text-sm text-muted-foreground">{b.onlyNever}</p>
      )}
      <Pager label={b.pager(group.project)} page={shown} onPage={setPage} className="px-5 pt-2" />
      {group.never.length > 0 ? (
        <div className="border-t border-border px-5 py-3">
          <Disclosure summary={b.never(group.never.length)} defaultOpen={group.rows.length === 0}>
            <ul className="flex flex-wrap gap-2">
              {group.never.map((row) => (
                <li key={row.pipeline.id} data-ask={askData({ kind: 'pipeline', id: row.pipeline.id, label: row.pipeline.name })}>
                  <button
                    type="button"
                    onClick={() => onOpen(row.pipeline.id)}
                    className="cursor-pointer rounded-md border border-border px-2.5 py-1 text-sm hover:bg-muted"
                  >
                    {row.pipeline.name}
                  </button>
                </li>
              ))}
            </ul>
          </Disclosure>
        </div>
      ) : (
        <div className="pb-3" />
      )}
    </Panel>
  );
}

/** Quando as execuções do Azure foram lidas, e o botão de ler de novo. */
function ReadState(): ReactNode {
  const { snapshot, api, now, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const b = t.pipelines.board;
  const azure = snapshot.connections.some((connection) => connection.id === 'azure' && connection.status === 'connected');
  const read = snapshot.pipelineRuns;
  if (!azure && !read) return null;
  async function refresh(): Promise<void> {
    setBusy(true);
    try {
      await api.refreshPipelineRuns();
    } catch (error) {
      notify(String((error as Error)?.message ?? error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="flex flex-wrap items-center gap-3 text-caption text-muted-foreground">
      <span aria-live="polite">{read ? b.readAt(timeAgo(read.checkedAt, now)) : b.notRead}</span>
      {read?.problems?.length ? <span className="text-warning">{b.problem(read.problems.join(', '))}</span> : null}
      <Button size="sm" busy={busy} icon={<RefreshCw aria-hidden className="size-3.5" />} onClick={() => void refresh()}>
        {b.refresh}
      </Button>
    </span>
  );
}

export function PipelinesScreen({ pipelineId }: { pipelineId?: string }): ReactNode {
  const { snapshot } = useApp();
  const inSystem = useSystemFilter();
  const b = t.pipelines.board;
  const pipelines = useMemo(() => snapshot.pipelines.filter((pipeline) => inSystem(pipeline.systemId)), [snapshot.pipelines, inSystem]);
  const runs = useMemo(() => ownedRuns(snapshot), [snapshot]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<BoardFilter>('all');
  const groups = pipelineBoard(pipelines, runs, { query, filter });
  const counts = boardCounts(pipelines, runs);

  // O detalhe abre num modal: pelo clique na linha ou por um link de outra tela (#pipeline-…).
  const [openId, setOpenId] = useState<string | undefined>(pipelineId);
  useEffect(() => setOpenId(pipelineId), [pipelineId]);
  useEffect(() => {
    // Um link para a mesma pipeline depois de fechar o modal: a rota não muda, mas o modal abre de novo.
    const follow = (): void => {
      const route = parseHash(window.location.hash);
      if (route.screen === 'pipelines' && route.pipelineId) setOpenId(route.pipelineId);
    };
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);
  const opened = snapshot.pipelines.find((pipeline) => pipeline.id === openId);
  function close(): void {
    setOpenId(undefined);
    // O endereço volta para a lista sem trocar de tela (o link de outra tela abriu este modal).
    if (window.location.hash !== hrefFor({ screen: 'pipelines' })) window.history.replaceState(null, '', hrefFor({ screen: 'pipelines' }));
  }

  return (
    <>
      <ScreenHeader title={t.pipelines.title} help={<HelpTip topic="pipelines" />} intro={t.pipelines.intro} actions={<ReadState />} />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <ListSearch label={b.search} value={query} onChange={setQuery} className="max-w-80" />
          <div role="group" aria-label={b.show} className="flex flex-wrap gap-1">
            {FILTERS.map((each) => (
              <button
                key={each}
                type="button"
                aria-pressed={filter === each}
                onClick={() => setFilter(each)}
                className={cx(
                  'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-caption',
                  filter === each ? 'border-transparent bg-accent font-semibold text-accent-foreground' : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {b.filter[each]}
                <span className="tabular-nums">{counts[each]}</span>
              </button>
            ))}
          </div>
        </div>
        {groups.length === 0 ? (
          <Panel>
            <p className="px-5 py-5 text-muted-foreground">{b.nothing}</p>
          </Panel>
        ) : (
          groups.map((group) => <ProjectGroup key={`${group.project}-${filter}-${query}`} group={group} onOpen={setOpenId} />)
        )}
      </div>
      {opened ? (
        <Modal key={opened.id} title={opened.name} width="xl" onClose={close}>
          <Detail pipeline={opened} runs={runs} />
        </Modal>
      ) : null}
    </>
  );
}
