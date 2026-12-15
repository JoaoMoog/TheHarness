import { Play } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { EnvironmentId, Pipeline, PipelineRun, PipelineStage } from '@shared/domain/model';
import { ENVIRONMENT_ORDER } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { RunRow, RunStatusPill, StageFlow } from '@/components/pipeline';
import { Button, Code, EmptyNote, Panel, PanelHeader, ScreenHeader, Select, Tag, TextInput, cx } from '@/components/kit';
import { useApp, useSystemFilter } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { HelpTip } from '@/components/help';
import { askData } from '@/components/chat/ask-about';
import { t } from '@/textos';
import { Table, TableBody, TableHeader, TableRow } from '@/components/ui/table';

function latestRun(runs: readonly PipelineRun[], pipelineId: string): PipelineRun | undefined {
  return runs
    .filter((run) => run.pipelineId === pipelineId)
    .reduce<PipelineRun | undefined>((latest, run) => (!latest || run.startedAt > latest.startedAt ? run : latest), undefined);
}

function PipelineList({ pipelines, selectedId }: { pipelines: Pipeline[]; selectedId: string | undefined }): ReactNode {
  const { snapshot, now, systemId } = useApp();
  return (
    <Panel className="p-2">
      <ul className="flex flex-col gap-0.5">
        {pipelines.map((pipeline) => {
          const run = latestRun(snapshot.runs, pipeline.id);
          const system = snapshot.systems.find((candidate) => candidate.id === pipeline.systemId);
          const selected = pipeline.id === selectedId;
          return (
            <li key={pipeline.id} data-ask={askData({ kind: 'pipeline', id: pipeline.id, label: pipeline.name })}>
              <a
                href={hrefFor({ screen: 'pipelines', pipelineId: pipeline.id })}
                aria-current={selected ? 'true' : undefined}
                className={cx(
                  'flex flex-col gap-1 rounded-md px-3 py-2.5',
                  selected ? 'bg-accent' : 'hover:bg-muted',
                )}
              >
                <span className={cx('[overflow-wrap:anywhere]', selected ? 'font-semibold text-accent-foreground' : 'font-medium')}>
                  {pipeline.name}
                </span>
                {systemId === null && system ? <span className="text-caption text-muted-foreground">{system.name}</span> : null}
                <span className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
                  {run ? <RunStatusPill status={run.status} /> : null}
                  {run ? timeAgo(run.startedAt, now) : t.pipelines.neverRan}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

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

function Detail({ pipeline }: { pipeline: Pipeline }): ReactNode {
  const { snapshot, now, open } = useApp();
  const system = snapshot.systems.find((candidate) => candidate.id === pipeline.systemId);
  const runs = snapshot.runs
    .filter((run) => run.pipelineId === pipeline.id)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Panel>
        <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 pt-5">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h2 className="text-xl font-semibold">{pipeline.name}</h2>
            <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              {system ? <Tag>{system.name}</Tag> : null}
              {t.connections.project}: {pipeline.azureProject}
            </span>
          </div>
          <Button
            variant="primary"
            icon={<Play aria-hidden className="size-4" />}
            onClick={() => open({ kind: 'run', pipelineId: pipeline.id })}
          >
            {t.pipelines.run}
          </Button>
        </header>
        <div className="flex flex-col gap-3 px-5 pt-5 pb-5">
          <h3 className="text-sm font-semibold">{t.pipelines.howItWorks}</h3>
          <p className="max-w-[65ch] text-muted-foreground">{pipeline.explanation}</p>
          <StageFlow stages={pipeline.stages} />
        </div>
      </Panel>

      {/* A key recomeça qualquer edição pela metade quando outra pipeline é aberta. */}
      <Stages key={pipeline.id} pipeline={pipeline} />

      <Panel>
        <PanelHeader title={t.pipelines.runs} />
        {runs.length === 0 ? (
          <EmptyNote>{t.pipelines.noRuns}</EmptyNote>
        ) : (
          <ul className="divide-y divide-border pb-2">
            {runs.map((run) => (
              <li key={run.id} data-ask={askData({ kind: 'run', id: run.id, label: `${pipeline.name} · ${run.branch}`, ...(run.failure?.summary ? { detail: run.failure.summary } : {}) })}>
                <RunRow run={run} pipeline={pipeline} now={now} />
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

export function PipelinesScreen({ pipelineId }: { pipelineId?: string }): ReactNode {
  const { snapshot } = useApp();
  const inSystem = useSystemFilter();
  const pipelines = snapshot.pipelines.filter((pipeline) => inSystem(pipeline.systemId));
  const selected = pipelines.find((pipeline) => pipeline.id === pipelineId) ?? pipelines[0];

  return (
    <>
      <ScreenHeader title={t.pipelines.title} help={<HelpTip topic="pipelines" />} intro={t.pipelines.intro} />
      <div className="grid items-start gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <PipelineList pipelines={pipelines} selectedId={selected?.id} />
        {selected ? <Detail pipeline={selected} /> : null}
      </div>
    </>
  );
}
