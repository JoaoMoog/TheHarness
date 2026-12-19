import { BadgeCheck, CircleCheck, ExternalLink, GitBranch, GitPullRequest, OctagonAlert, Rocket, ShieldCheck, SquareKanban, Workflow } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Pipeline, Release, Task } from '@shared/domain/model';
import type { BoardColumn, BoardItem, GateId } from '@shared/domain/delivery/release-board';
import { chosenStages, defaultPick, deskGuardLine, guardHolds, pickProblem } from '@shared/domain/delivery/release-desk';
import type { GuardFinding, PipelinePick } from '@shared/domain/delivery/release-desk';
import type { ScheduleTarget } from '@shared/domain/delivery/schedule-slots';
import { hasConsent } from '@shared/domain/delivery/release';
import { taskRoute } from '@shared/contracts/routes';
import { Button, Select, TextInput, cx } from '@/components/kit';
import { COLUMN_ICON, CheckReachButton, ItemRow, ReachBadges, useReleaseBoard } from '@/components/release-board';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * A Gestão de release (18/12, plano aprovado pelo João): o quadro de bater o
 * olho (entrando, homologando, pronto, vai subir) com a linha vermelha do que
 * fica fora de produção; o caminho do card escolhido (card, branch, PR,
 * pipeline, ambiente) com o próximo passo; a escolha da pipeline e das
 * etapas; e a conferência do que vai, que segura a Subida.
 */

const a = t.agendar;
const d = a.desk;
const s = t.subidas;

export const DESK_LANES = ['queue', 'testing', 'consent', 'scheduled'] as const satisfies readonly BoardColumn[];
type Lane = (typeof DESK_LANES)[number];

/** Quantos cards cada coluna mostra antes do "Ver mais". */
const LANE_ROWS = 5;

/* ------------------------------------------------------------ a linha vermelha */

export function DeskGuard(): ReactNode {
  const board = useReleaseBoard();
  const line = deskGuardLine([...board.columns.queue, ...board.columns.testing]);
  const out = line.waiting + line.noCard;
  return (
    <p
      data-desk-guard={out > 0 ? 'out' : 'ok'}
      className={cx(
        // Uma linha fina (0.128.0), não mais uma caixa vermelha: o ícone já diz se é aviso.
        'flex items-start gap-2 px-1 text-sm',
        out > 0 ? 'text-foreground' : 'text-muted-foreground',
      )}
    >
      {out > 0 ? <OctagonAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" /> : <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />}
      <span>
        {out > 0 ? (
          <>
            <strong className="font-semibold">{[line.waiting > 0 ? d.guardWaiting(line.waiting) : '', line.noCard > 0 ? d.guardNoCard(line.noCard) : ''].filter(Boolean).join(' e ')}</strong> {d.guardTail}
          </>
        ) : (
          d.guardOk
        )}
      </span>
    </p>
  );
}

/* --------------------------------------------------------------------- quadro */

function DeskLane({ lane, items, selected, onSelect }: { lane: Lane; items: readonly BoardItem[]; selected: string | null; onSelect: (item: BoardItem) => void }): ReactNode {
  const [all, setAll] = useState(false);
  const Icon = COLUMN_ICON[lane];
  const shown = all ? items : items.slice(0, LANE_ROWS);
  return (
    <section aria-labelledby={`desk-${lane}`} data-desk-lane={lane} className="flex min-w-0 flex-col gap-1.5 rounded-lg bg-muted/40 p-2">
      <h3 id={`desk-${lane}`} title={d.laneHint[lane]} className="flex items-center gap-1.5 px-0.5 text-caption font-semibold">
        <Icon aria-hidden className="size-3.5 text-muted-foreground" />
        {d.lanes[lane]}
        <span className="ml-auto rounded-full bg-card px-1.5 font-normal tabular-nums text-muted-foreground">{items.length}</span>
      </h3>
      {items.length === 0 ? (
        <p className="px-0.5 text-caption text-muted-foreground">{s.board.empty}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {shown.map((item) => (
            <ItemRow key={item.key} item={item} onSelect={onSelect} selected={selected === item.key} />
          ))}
        </ul>
      )}
      {items.length > LANE_ROWS ? (
        <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>
          {all ? s.board.less : s.board.more(items.length - LANE_ROWS)}
        </Button>
      ) : null}
    </section>
  );
}

/** As quatro colunas, com a escolhida marcada. */
export function DeskBoard({ selected, onSelect }: { selected: string | null; onSelect: (item: BoardItem) => void }): ReactNode {
  const board = useReleaseBoard();
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4" data-desk-board>
      {DESK_LANES.map((lane) => (
        <DeskLane key={lane} lane={lane} items={board.columns[lane]} selected={selected} onSelect={onSelect} />
      ))}
    </div>
  );
}

/* -------------------------------------------------------- o caminho do card */

const GATE_ORDER: readonly GateId[] = ['rehearsal', 'tests', 'review', 'fresh', 'consent'];

const GATE_DOT: Record<string, string> = {
  ok: 'bg-success text-background',
  warn: 'bg-warning text-background',
  fail: 'bg-destructive text-background',
  run: 'bg-kind-agent text-background motion-safe:animate-pulse',
  none: 'bg-muted text-muted-foreground',
};

function Chip({ icon, children, href }: { icon: ReactNode; children: ReactNode; href?: string }): ReactNode {
  const cls = 'inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-caption';
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className={cx(cls, 'hover:border-border-strong')}>
      {icon}
      <span className="truncate">{children}</span>
      <ExternalLink aria-hidden className="size-3 text-muted-foreground" />
    </a>
  ) : (
    <span className={cls}>
      {icon}
      <span className="truncate">{children}</span>
    </span>
  );
}

/** A pipeline de cada repositório da tarefa, e a última execução dela para a tarefa. */
function pipelinesOf(task: Task, pipelines: readonly Pipeline[]): Pipeline[] {
  return task.repositories.flatMap((entry) => pipelines.filter((pipeline) => pipeline.repositoryId === entry.repositoryId).slice(0, 1));
}

function TaskTrail({ task, item }: { task: Task; item: BoardItem }): ReactNode {
  const { snapshot, open } = useApp();
  const promotion = item.column === 'queue' || item.column === 'testing' ? task.promotions.hml : task.promotions.prod;
  const pipelines = pipelinesOf(task, snapshot.pipelines);
  const run = snapshot.runs.find((each) => each.taskId === task.id);
  const consented = hasConsent(task);
  const where = item.column === 'scheduled' ? t.environment.prod : t.environment.hml;
  return (
    <div className="flex flex-col gap-3" data-desk-trail={task.id}>
      <p className="flex flex-wrap items-center gap-1.5" aria-label={item.title}>
        <Chip icon={<SquareKanban aria-hidden className="size-3.5 text-kind-card" />}>{task.cardId !== undefined ? d.trail.card(task.cardId) : d.trail.noCard}</Chip>
        {/* A mesma branch em vários repositórios aparece uma vez só. */}
        {[...new Set(task.repositories.filter((entry) => entry.branch).map((entry) => entry.branch))].slice(0, 2).map((branch) => (
          <Chip key={branch} icon={<GitBranch aria-hidden className="size-3.5 text-muted-foreground" />}>
            {branch}
          </Chip>
        ))}
        {(promotion.pullRequests ?? []).slice(0, 2).map((pr) => (
          <Chip key={`${pr.repository}-${pr.id}`} icon={<GitPullRequest aria-hidden className="size-3.5 text-kind-pr" />} href={pr.url}>
            {d.trail.pr(pr.repository, pr.id)}
          </Chip>
        ))}
        {pipelines.map((pipeline) => (
          <Chip key={pipeline.id} icon={<Workflow aria-hidden className="size-3.5 text-kind-pipeline" />} href={run?.pipelineId === pipeline.id ? run.url : undefined}>
            {d.trail.pipeline(pipeline.name)}
          </Chip>
        ))}
        <Chip icon={item.column === 'scheduled' ? <Rocket aria-hidden className="size-3.5 text-kind-release" /> : <ShieldCheck aria-hidden className="size-3.5 text-muted-foreground" />}>{where}</Chip>
      </p>
      <ul className="grid gap-1 sm:grid-cols-2" aria-label={s.rehearsal.title}>
        {GATE_ORDER.map((id) => {
          const state = item.gates.find((gate) => gate.id === id)?.state ?? 'none';
          return (
            <li key={id} className="flex items-center gap-2 text-sm" data-trail-gate={id} data-state={state}>
              <span aria-hidden className={cx('grid size-4 shrink-0 place-items-center rounded-full text-[0.625rem] font-bold', GATE_DOT[state])}>
                {state === 'ok' ? '✓' : state === 'fail' ? '×' : state === 'warn' ? '!' : ''}
              </span>
              {s.gates.line(s.gates.names[id], s.gates.states[state as keyof typeof s.gates.states])}
            </li>
          );
        })}
      </ul>
      <ReachBadges task={task} />
      <div className="flex flex-wrap items-center gap-2">
        {item.column === 'queue' ? (
          <Button size="sm" variant="primary" icon={<ShieldCheck aria-hidden className="size-4" />} onClick={() => open({ kind: 'promote', taskId: task.id, environment: 'hml' })} data-testid="desk-next">
            {d.next.toHml}
          </Button>
        ) : null}
        {item.column === 'testing' && !consented ? (
          <Button size="sm" variant="primary" icon={<BadgeCheck aria-hidden className="size-4" />} onClick={() => open({ kind: 'consent', taskId: task.id })} data-testid="desk-next">
            {d.next.consent}
          </Button>
        ) : null}
        {(item.column === 'consent' || (item.column === 'testing' && consented)) ? (
          <Button size="sm" variant="primary" icon={<Rocket aria-hidden className="size-4" />} onClick={() => open({ kind: 'release-desk', target: 'prod', taskIds: [task.id] })} data-testid="desk-next">
            {d.next.toProd}
          </Button>
        ) : null}
        <CheckReachButton taskIds={[task.id]} />
        <Button size="sm" variant="ghost" onClick={() => navigate(taskRoute(task))}>
          {d.next.open}
        </Button>
      </div>
    </div>
  );
}

function ReleaseTrail({ release }: { release: Release }): ReactNode {
  const { snapshot, open } = useApp();
  const tasks = snapshot.tasks.filter((task) => release.taskIds.includes(task.id));
  return (
    <div className="flex flex-col gap-3" data-desk-trail={release.id}>
      <p className="flex flex-wrap items-center gap-1.5">
        <Chip icon={<Rocket aria-hidden className="size-3.5 text-kind-release" />}>{release.name}</Chip>
        {release.emergency ? <Chip icon={<OctagonAlert aria-hidden className="size-3.5 text-destructive" />}>{a.emergency.badge}</Chip> : null}
        {release.branches.flatMap((branch) =>
          branch.pullRequest ? [
            <Chip key={branch.repository} icon={<GitPullRequest aria-hidden className="size-3.5 text-kind-pr" />} href={branch.pullRequest.url}>
              {d.trail.pr(branch.repository, branch.pullRequest.id)}
            </Chip>,
          ] : [],
        )}
      </p>
      <ul className="flex flex-col gap-0.5 text-sm">
        {tasks.map((task) => (
          <li key={task.id} className="truncate">
            {task.cardId !== undefined ? <span className="text-muted-foreground">#{task.cardId} · </span> : null}
            {task.title}
          </li>
        ))}
      </ul>
      <GuardFindings release={release} />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => open({ kind: 'peek', target: { kind: 'release', releaseId: release.id } })}>
          {d.next.release}
        </Button>
      </div>
    </div>
  );
}

/** A especificação da tarefa ao lado do quadro (pedido do João, 18/12): do que se trata o que está sendo homologado. */
function TaskSpecBlock({ task }: { task: Task }): ReactNode {
  const criteria = task.spec?.status === 'approved' && task.spec.done.length > 0 ? task.spec.done : task.acceptance;
  const changes = task.spec?.changes ?? [];
  const empty = !task.summary.trim() && criteria.length === 0 && changes.length === 0;
  return (
    <section className="flex flex-col gap-2 border-b border-border pb-3" aria-label={d.trail.spec} data-desk-spec>
      <h4 className="text-sm font-semibold">{d.trail.spec}</h4>
      {empty ? <p className="text-caption text-muted-foreground">{d.trail.noSpec}</p> : null}
      {task.summary.trim() ? <p className="line-clamp-4 text-sm text-foreground/90">{task.summary}</p> : null}
      {changes.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-caption font-medium text-muted-foreground">{d.trail.changes}</p>
          <ul className="flex list-disc flex-col gap-0.5 pl-5 text-sm">
            {changes.slice(0, 4).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {criteria.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-caption font-medium text-muted-foreground">{d.trail.criteria}</p>
          <ul className="flex flex-col gap-0.5 text-sm">
            {criteria.slice(0, 5).map((line) => (
              <li key={line} className="flex items-start gap-1.5">
                <CircleCheck aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                {line}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/** O que está homologando de um colega: o card (como a tarefa), a branch e o PR, e de quem é. */
function TeamTrail({ item }: { item: BoardItem }): ReactNode {
  return (
    <div className="flex flex-col gap-2" data-desk-trail={item.key}>
      <p className="flex flex-wrap items-center gap-1.5">
        <Chip icon={<SquareKanban aria-hidden className="size-3.5 text-kind-card" />} href={item.cardUrl}>
          {item.cardId !== undefined ? `${item.cardType ? `${item.cardType} · ` : ''}${d.trail.card(item.cardId)}` : d.trail.noCard}
        </Chip>
        {item.branch ? (
          <Chip icon={<GitBranch aria-hidden className="size-3.5 text-muted-foreground" />}>
            {item.repository ? `${item.repository} · ` : ''}
            {item.branch}
          </Chip>
        ) : null}
        {item.url ? (
          <Chip icon={<GitPullRequest aria-hidden className="size-3.5 text-kind-pr" />} href={item.url}>
            {d.trail.prOpen}
          </Chip>
        ) : null}
      </p>
      {item.owner ? <p className="text-sm">{d.trail.by(item.owner)}</p> : null}
      <p className="text-caption text-muted-foreground">{d.trail.teamHint}</p>
    </div>
  );
}

/** O caminho do que foi clicado no quadro, com o próximo passo. */
export function DeskTrail({ item, bare = false }: { item: BoardItem | null; bare?: boolean }): ReactNode {
  const { snapshot } = useApp();
  if (!item) return <p className="text-sm text-muted-foreground">{d.pick}</p>;
  const task = item.taskId ? snapshot.tasks.find((each) => each.id === item.taskId) : undefined;
  const release = item.releaseId ? (snapshot.releases ?? []).find((each) => each.id === item.releaseId) : undefined;
  return (
    <div className="flex flex-col gap-2">
      {/* No modal (0.128.0) o título já é o do card. */}
      {bare ? null : (
        <h3 className="font-heading text-base font-semibold">
          {item.cardId !== undefined ? <span className="text-muted-foreground">#{item.cardId} · </span> : null}
          {item.title}
        </h3>
      )}
      {task ? (
        <>
          <TaskSpecBlock task={task} />
          <TaskTrail task={task} item={item} />
        </>
      ) : release ? (
        <ReleaseTrail release={release} />
      ) : (
        <TeamTrail item={item} />
      )}
    </div>
  );
}

/* ------------------------------------------------- a conferência do que vai */

function findingText(finding: GuardFinding, tasks: readonly Task[]): string {
  if (finding.kind === 'env-merge') return a.guard.finding.envMerge(finding.subject);
  if (finding.kind === 'other-card') return a.guard.finding.otherCard(finding.cardId, finding.subject);
  return a.guard.finding.noConsent(tasks.find((task) => task.id === finding.taskId)?.title ?? finding.taskId);
}

/** O que o agente achou na release; enquanto segura, a pessoa decide seguir com um motivo. */
export function GuardFindings({ release }: { release: Release }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const guard = release.guard;
  if (!guard) return null;
  const holds = guardHolds(guard);
  if (guard.findings.length === 0) {
    return (
      <p className="flex items-center gap-1.5 text-caption text-success" data-release-guard="clean">
        <ShieldCheck aria-hidden className="size-3.5" />
        {a.guard.clean}
      </p>
    );
  }
  return (
    <section className={cx('flex flex-col gap-2 rounded-md border px-3 py-2.5', holds ? 'border-destructive/40 bg-destructive-soft' : 'border-border')} data-release-guard={holds ? 'held' : 'accepted'} title={a.guard.hint}>
      <h4 className="flex items-center gap-1.5 text-sm font-semibold">
        <OctagonAlert aria-hidden className={cx('size-4', holds ? 'text-destructive' : 'text-muted-foreground')} />
        {a.guard.title}
      </h4>
      <ul className="flex flex-col gap-1 text-sm">
        {guard.findings.map((finding, index) => (
          <li key={index} className="[overflow-wrap:anywhere]">
            {'sha' in finding ? <span className="font-mono text-caption text-muted-foreground">{finding.sha.slice(0, 8)} · {finding.repository} · </span> : null}
            {findingText(finding, snapshot.tasks)}
          </li>
        ))}
      </ul>
      {guard.accepted ? <p className="text-caption text-muted-foreground">{a.guard.accepted(guard.accepted.reason)}</p> : null}
      {holds ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-48 flex-1 flex-col gap-1 text-caption font-medium">
            {a.guard.reason}
            <TextInput value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
          <Button
            size="sm"
            busy={busy}
            disabled={!reason.trim()}
            data-testid="guard-accept"
            onClick={async () => {
              setBusy(true);
              try {
                await api.acceptReleaseGuard(release.id, reason);
              } catch (error) {
                notify(error instanceof Error ? error.message : String(error));
              } finally {
                setBusy(false);
              }
            }}
          >
            {a.guard.accept}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------- a pipeline e as etapas */

/** A pipeline de cada repositório e as etapas, clicáveis; o destino escolhe o padrão. */
export function PipelinePicker({
  repositoryIds,
  target,
  picks,
  onPicks,
}: {
  repositoryIds: readonly string[];
  target: ScheduleTarget;
  picks: readonly PipelinePick[];
  onPicks: (next: PipelinePick[]) => void;
}): ReactNode {
  const { snapshot } = useApp();
  const rows = useMemo(
    () =>
      [...new Set(repositoryIds)].map((repositoryId) => ({
        repository: snapshot.repositories.find((each) => each.id === repositoryId),
        options: snapshot.pipelines.filter((pipeline) => pipeline.repositoryId === repositoryId),
      })),
    [repositoryIds, snapshot.repositories, snapshot.pipelines],
  );
  if (rows.length === 0) return <p className="text-caption text-muted-foreground">{a.pipeline.pickBranch}</p>;
  const pickOf = (options: readonly Pipeline[]): { pipeline: Pipeline; pick: PipelinePick } | null => {
    const chosen = options.find((pipeline) => picks.some((pick) => pick.pipelineId === pipeline.id)) ?? options[0];
    if (!chosen) return null;
    return { pipeline: chosen, pick: picks.find((pick) => pick.pipelineId === chosen.id) ?? defaultPick(chosen, target) };
  };
  const replace = (options: readonly Pipeline[], next: PipelinePick): void => {
    const others = picks.filter((pick) => !options.some((pipeline) => pipeline.id === pick.pipelineId));
    onPicks([...others, next]);
  };
  return (
    <div className="flex flex-col gap-3" data-pipeline-picker>
      <p className="text-caption text-muted-foreground">{a.pipeline.hint[target]}</p>
      {rows.map(({ repository, options }) => {
        const current = pickOf(options);
        const problem = current ? pickProblem(current.pipeline, current.pick, target) : null;
        return (
          <div key={repository?.id ?? 'x'} className="flex flex-col gap-1.5" data-pipeline-repo={repository?.name}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{repository?.name}</span>
              {options.length > 1 && current ? (
                <Select
                  aria-label={a.pipeline.label}
                  value={current.pipeline.id}
                  onChange={(event) => {
                    const pipeline = options.find((each) => each.id === event.target.value);
                    if (pipeline) replace(options, defaultPick(pipeline, target));
                  }}
                  wrapperClassName="w-auto"
                  className="h-8 text-caption"
                >
                  {options.map((pipeline) => (
                    <option key={pipeline.id} value={pipeline.id}>
                      {pipeline.name}
                    </option>
                  ))}
                </Select>
              ) : current ? (
                <span className="inline-flex items-center gap-1 text-caption text-muted-foreground">
                  <Workflow aria-hidden className="size-3.5" />
                  {current.pipeline.name}
                </span>
              ) : null}
              {current && JSON.stringify(current.pick) !== JSON.stringify(defaultPick(current.pipeline, target)) ? (
                <Button size="sm" variant="ghost" onClick={() => replace(options, defaultPick(current.pipeline, target))}>
                  {a.pipeline.reset}
                </Button>
              ) : null}
            </div>
            {!current ? (
              <p className="text-caption text-muted-foreground">{a.pipeline.none}</p>
            ) : (
              <ol className="flex flex-wrap gap-1.5">
                {current.pipeline.stages.map((stage) => {
                  const on = chosenStages(current.pipeline, current.pick).some((each) => each.id === stage.id);
                  return (
                    <li key={stage.id}>
                      <button
                        type="button"
                        aria-pressed={on}
                        data-stage={stage.id}
                        title={a.pipeline.stage(stage.label, on ? a.pipeline.on : a.pipeline.off)}
                        onClick={() =>
                          replace(options, {
                            pipelineId: current.pipeline.id,
                            skipStageIds: on ? [...current.pick.skipStageIds, stage.id] : current.pick.skipStageIds.filter((id) => id !== stage.id),
                          })
                        }
                        className={cx(
                          'rounded-md border px-2.5 py-1 text-caption font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          on ? 'border-primary bg-primary/10 text-foreground' : 'border-dashed border-border-strong text-muted-foreground line-through',
                        )}
                      >
                        {stage.label}
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
            {problem === 'empty' ? <p className="text-caption text-destructive">{a.pipeline.empty}</p> : null}
            {problem === 'no-deploy' ? <p className="text-caption text-warning">{a.pipeline.noDeploy(t.environment[target])}</p> : null}
          </div>
        );
      })}
    </div>
  );
}

/** Alguma escolha deixa uma pipeline sem nenhuma etapa: não dá para subir. */
export function picksEmpty(picks: readonly PipelinePick[], pipelines: readonly Pipeline[]): boolean {
  return picks.some((pick) => {
    const pipeline = pipelines.find((each) => each.id === pick.pipelineId);
    return pipeline ? chosenStages(pipeline, pick).length === 0 : false;
  });
}
