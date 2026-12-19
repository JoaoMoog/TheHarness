import { SolveButton, SolveWaitingLine } from "@/components/agent-solve";
import {
  CircleDot,
  Inbox,
  Users,
  Code2,
  Ellipsis,
  SlidersHorizontal,
  ExternalLink,
  FilterX,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Layers,
  ListChecks,
  ListTree,
  Lock,
  Rows3,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { canJoinLane } from "@shared/domain/ai/esteira";
import { EsteiraBoard, LaneStrip } from "@/components/esteira";
import { Checkbox } from "@/components/ui/checkbox";
import { useEffect, useId, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { Task } from "@shared/domain/model";
import { ENVIRONMENT_ORDER } from "@shared/domain/model";
import {
  pathOf,
  boardOnlyGroups,
  isUnder,
  levelOf,
  taskTree,
  visibleRows,
  workTasks,
} from "@shared/domain/tasks/card-tree";
import type { TreeRow } from "@shared/domain/tasks/card-tree";
import { boardCardsFor } from "@shared/domain/tasks/board-cards";
import { GROUP_BYS, groupBy, keepUnder, upperChoices } from "@shared/domain/tasks/uppers";
import type { GroupBy } from "@shared/domain/tasks/uppers";
import { GroupHeader, GroupPick, UppersPick } from "@/components/uppers";
import type { BoardCard } from "@shared/domain/tasks/board-cards";
import {
  EMPTY_FILTER,
  attentionOf,
  branchesOf,
  cardTypesOf,
  doneTasks,
  fitsBoard,
  stageCounts,
  treePage,
} from "@shared/domain/tasks/task-board";
import type {
  AttentionReason,
  BoardFilter,
  BoardStage,
  TaskCommits,
  TaskRepoCommits,
} from "@shared/domain/tasks/task-board";
import { boardStages } from "@shared/domain/connections/features";
import { nextAction, routeOptionsOf } from "@shared/domain/tasks/route";
import { matches, pageOf } from "@shared/kernel/page";
import { dueInfo, timeAgo } from "@shared/presentation/format/dates";
import { taskRoute } from "@shared/contracts/routes";
import {
  Button,
  Code,
  Modal,
  Panel,
  Pill,
  ScreenHeader,
  Select,
  Segmented,
  cx,
} from "@/components/kit";
import { ModalRow, MoreItem, MoreMenu } from "@/components/modal-row";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ListSearch, Pager } from "@/components/pager";
import { HelpTip } from "@/components/help";
import { CardTreePath, CardTypeBadge, levelRow } from "@/components/card-tree";
import { TrailButton } from "@/components/trail";
import { KpiRow, KpiTile } from "@/components/kpi";
import { looseLinks } from "@shared/domain/tasks/trail";
import { bigWithoutCard } from "@shared/domain/vscode/sessions";
import { TaskKind } from "@/components/task-kind";
import { NextStep } from "@/components/next-step";
import { RouteTrail, routeApplies } from "@/components/journey";
import { PilotStrip } from "@/components/pilot";
import { AgentCrew } from "@/components/agent-crew";
import {
  AgentWorking,
  RefreshCards,
  TaskAlerts,
  UrgentMark,
  useTaskAlerts,
} from "@/components/task-signals";
import { WaitingChip } from "@/components/follow-ups";
import { CardChangedPill } from "@/components/card-change";
import { askData } from "@/components/chat/ask-about";
import { useApp, useMediaQuery, useStartTask } from "@/lib/app";
import { AllCardsPanel, useAllCards } from "./tasks-all";
import { unassignedOf } from "@shared/domain/tasks/all-cards";
import { useCardFirst } from "@/lib/card-first";
import { useCollapsed, withClosedByDefault } from "@/lib/collapsed";
import type { Collapsed } from "@/lib/collapsed";
import { useRemembered } from "@/lib/remembered";
import { hrefFor, navigate } from "@/lib/router";
import { withoutCard } from "@shared/domain/tasks/card-required";
import { t } from "@/textos";
import {
  CodeSessionsButton,
  CommentBox,
  EffortFilterButtons,
  ExpandAllButton,
  LooseRequests,
  NoCardNotice,
  PendingChip,
  ReorganizeButton,
  Skipped,
  TreeCardRow,
  TreeGuides,
  TaskRowAction,
  TreeToggle,
  indentOf,
} from "./control/my-tasks";
import { TASK_ROW_ATTRIBUTE } from "@/components/shortcuts";

/**
 * A tela "Tarefas" (0.77.0): a lista inteira do que a pessoa está fazendo, para
 * manejar. Filtra por estado, tipo do card, tamanho e o que precisa de atenção;
 * procura por título, número, branch ou Iniciativa; mostra em árvore
 * (Iniciativa › Épico › Feature) ou em lista, em páginas. Escolhida uma
 * tarefa, o detalhe ao lado mostra o card, a branch, os commits, os PRs e o
 * próximo passo. A Sala continua com o resumo (a tarefa de agora e a árvore).
 */

const s = t.tasksScreen;

/** Quantos grupos de cima (uma Iniciativa com tudo dentro) por página na árvore, e quantas tarefas na lista. */
const TREE_PAGE = 8;
const LIST_PAGE = 20;
const VIEWS = ["tree", "list"] as const;
/** Os lugares que abrem aqui na tela (0.109.0); as sessões do VS Code e o trabalho sem card abrem em modal. */
const PLACES = ["board", "all", "requests"] as const;
type Place = (typeof PLACES)[number];
type View = (typeof VIEWS)[number];

/** Do mais urgente para o mais calmo: prioridade, prazo e o que mexeu por último. */
const byUrgency = (a: Task, b: Task): number =>
  a.priority - b.priority ||
  (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999") ||
  b.lastActivityAt.localeCompare(a.lastActivityAt);

const REASON_TONE: Record<AttentionReason, string> = {
  late: "bg-destructive/10 text-destructive",
  "due-soon": "bg-warning-soft text-warning",
  stalled: "bg-warning-soft text-warning",
  "no-card": "bg-warning-soft text-warning",
  waiting: "bg-muted text-foreground",
};

function ReasonChips({
  reasons,
}: {
  reasons: readonly AttentionReason[];
}): ReactNode {
  // "Sem card" e "Esperando alguém" já têm a marca própria na linha.
  const shown = reasons.filter(
    (reason) => reason !== "no-card" && reason !== "waiting",
  );
  return shown.map((reason) => (
    <span
      key={reason}
      className={cx(
        "inline-flex shrink-0 items-center rounded px-1.5 text-[0.6875rem] font-medium",
        REASON_TONE[reason],
      )}
    >
      {s.reasons[reason]}
    </span>
  ));
}

/** O estado do card como o Azure chama ("Active", "Em andamento"), com a cor do lugar dele no caminho. */
function CardState({ task }: { task: Task }): ReactNode {
  if (!task.card) return null;
  const tone =
    task.card.category === "completed" || task.card.category === "resolved"
      ? "border-success/40 text-success"
      : task.card.category === "in-progress"
        ? "border-kind-card/50 text-kind-card"
        : "border-border text-muted-foreground";
  return (
    <span
      title={s.detail.state}
      className={cx(
        "inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-px text-[0.6875rem] leading-4 font-medium",
        tone,
      )}
    >
      <CircleDot aria-hidden className="size-2.5" />
      {task.card.state}
    </span>
  );
}

/** Uma tarefa na lista: um clique escolhe (o detalhe aparece ao lado); o título também leva à tela dela. */
function BoardRow({
  task,
  selected,
  onSelect,
  depth = 0,
  inside = 0,
  skipped = [],
  rowKey,
  collapsed,
  pick,
}: {
  task: Task;
  selected: boolean;
  onSelect: (id: string) => void;
  /** Tarefas › Várias: a caixinha de escolher para a esteira. */
  pick?: { picked: boolean; toggle: (id: string) => void };
  depth?: number;
  inside?: number;
  skipped?: TreeRow<Task>["skipped"];
  rowKey?: string;
  collapsed?: Collapsed;
}): ReactNode {
  const { snapshot, now } = useApp();
  const cardFirst = useCardFirst();
  const system = snapshot.systems.find((each) => each.id === task.systemId);
  const type = task.card?.type ?? task.cardType;
  const branch = branchesOf(task)[0];
  const current = snapshot.focus?.taskId === task.id;
  const noCard = cardFirst.required && withoutCard(task);
  const reasons = attentionOf(task, now, cardFirst.required);
  const blocked = Math.max(task.card?.openChildren ?? 0, inside);
  const label = `${task.cardId === undefined ? "" : `#${task.cardId} `}${task.title}`;
  // Uma linha por tarefa (0.128.0): número, título e os sinais que pedem olhar; sistema, prazo e branch
  // ficam na dica do título e no detalhe ao lado, que abre com o clique.
  const extra = [
    system?.name,
    task.dueOn ? t.control.tasks.detail.due(dueInfo(task.dueOn, now).day) : null,
    branch ?? null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li
      className={cx(
        "relative flex flex-wrap items-center gap-2 py-2 pr-3 transition-colors sm:flex-nowrap",
        selected ? "bg-accent/60" : cx(levelRow(type), "hover:bg-muted/50"),
      )}
      data-level-row={type}
      style={indentOf(depth, collapsed !== undefined)}
      aria-current={selected || undefined}
      data-board-task={task.id}
      data-ask={askData({ kind: "task", id: task.id, label })}
    >
      {selected ? (
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 w-0.5 bg-primary"
        />
      ) : null}
      <TreeGuides depth={depth} toggles={collapsed !== undefined} />
      <span className="flex shrink-0 items-center">
        <TreeToggle
          rowKey={rowKey ?? task.id}
          title={task.title}
          inside={inside}
          collapsed={collapsed}
        />
      </span>
      {pick ? (
        <span
          className="flex shrink-0 items-center"
          title={canJoinLane(task) ? undefined : t.esteira.pick.already}
        >
          {canJoinLane(task) ? (
            <Checkbox
              checked={pick.picked}
              onCheckedChange={() => pick.toggle(task.id)}
              aria-label={t.esteira.pick.check(task.title)}
              data-pick-task={task.id}
            />
          ) : (
            <Layers
              aria-label={t.esteira.pick.already}
              className="size-4 text-kind-agent"
            />
          )}
        </span>
      ) : null}
      <button
        type="button"
        onClick={() => onSelect(task.id)}
        title={extra ? `${s.detail.select(label)} · ${extra}` : s.detail.select(label)}
        aria-pressed={selected}
        className="flex min-w-0 flex-1 basis-48 cursor-pointer flex-col items-start gap-0.5 rounded-sm text-left"
      >
        <Skipped skipped={skipped} />
        <span className="flex w-full min-w-0 items-center gap-1.5 overflow-hidden text-caption text-muted-foreground">
          <span
            className={cx(
              // O título nunca some: os selos é que ficam de fora quando falta espaço.
              "min-w-32 max-w-full shrink basis-auto truncate text-sm text-foreground",
              inside > 0 ? "font-semibold" : "font-medium",
            )}
          >
            {task.cardId === undefined ? null : (
              <span className="text-muted-foreground tabular-nums">
                #{task.cardId}{" "}
              </span>
            )}
            {task.title}
          </span>
          {/* Os selos ficam numa faixa que some em degradê quando falta espaço: o título vem primeiro. */}
          <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden [mask-image:linear-gradient(to_right,black_85%,transparent)]">
          {current ? (
            <span className="shrink-0 rounded-sm bg-kind-card px-1.5 text-[0.6875rem] font-bold tracking-[0.04em] text-background uppercase">
              {t.control.tasks.youAreIn}
            </span>
          ) : null}
          {noCard ? (
            <span
              title={t.cardRequired.badgeHint}
              className="inline-flex shrink-0 items-center gap-1 rounded bg-warning-soft px-1.5 text-[0.6875rem] font-medium text-warning"
              data-testid="no-card-badge"
            >
              <TriangleAlert aria-hidden className="size-3" />
              {t.cardRequired.badge}
            </span>
          ) : null}
          {type ? <CardTypeBadge type={type} /> : null}
          <CardState task={task} />
          <TaskKind effort={task.effort} />
          {system ? <span className="sr-only">{system.name}</span> : null}
          <ReasonChips reasons={reasons} />
          <WaitingChip task={task} />
          {blocked > 0 ? (
            <span
              title={t.control.tasks.tree.blockedHint}
              className="inline-flex shrink-0 items-center gap-1 rounded bg-warning-soft px-1.5 text-[0.6875rem] font-medium text-warning"
            >
              <Lock aria-hidden className="size-3" />
              {t.control.tasks.tree.blocked(blocked)}
            </span>
          ) : null}
          {task.priority === 1 ? <UrgentMark /> : null}
          {task.card?.arrivedAt ? (
            <Pill tone="info">{t.cards.arrived}</Pill>
          ) : null}
          <CardChangedPill task={task} />
          </span>
        </span>
      </button>
      {/* O próximo passo, pequeno no fim da linha (0.128.0: antes era um botão grande embaixo do título). */}
      <span className="ml-auto flex shrink-0 items-center gap-1 [&_button]:h-7">
        <TaskRowAction task={task} inside={inside} />
        <PendingChip task={task} />
        <a
          href={hrefFor(taskRoute(task))}
          {...{ [TASK_ROW_ATTRIBUTE]: "" }}
          className="rounded-md px-2 py-1 text-caption font-medium text-primary hover:bg-muted hover:underline"
          aria-label={`${s.detail.openTask}: ${task.cardId === undefined ? "" : `#${task.cardId} `}${task.title}`}
        >
          {s.detail.openTask}
        </a>
      </span>
    </li>
  );
}

/** Os commits da branch em cada repositório, lidos do Git deste computador quando a tarefa é escolhida. */
function useTaskCommits(task: Task): {
  found: TaskCommits | null;
  failed: boolean;
} {
  const { api } = useApp();
  const [found, setFound] = useState<TaskCommits | null>(null);
  const [failed, setFailed] = useState(false);
  const branches = task.repositories
    .map((entry) => `${entry.repositoryId}:${entry.branch}`)
    .join("|");
  useEffect(() => {
    let alive = true;
    setFound(null);
    setFailed(false);
    if (!branches) return;
    api.taskCommits(task.id).then(
      (result) => alive && setFound(result),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [api, task.id, branches]);
  return { found, failed };
}

/** Os commits de um repositório da tarefa, logo abaixo da branch dele. */
function RepoCommits({ repo }: { repo: TaskRepoCommits }): ReactNode {
  const { now } = useApp();
  const d = s.detail;
  if (repo.problem)
    return (
      <p className="text-caption text-muted-foreground">
        {d.commitsProblem[repo.problem]}
      </p>
    );
  if (repo.commits.length === 0)
    return (
      <p className="text-caption text-muted-foreground">{d.commitsNone}</p>
    );
  return (
    <>
      <ol
        aria-label={`${d.commits}: ${repo.repository}`}
        className="mt-1 flex flex-col border-l border-border pl-2"
      >
        {repo.commits.map((commit) => (
          <li key={commit.sha} className="flex items-start gap-2 py-1 text-sm">
            <GitCommitHorizontal
              aria-hidden
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2">{commit.subject}</span>
              <span className="block text-caption text-muted-foreground">
                <Code>{commit.sha.slice(0, 7)}</Code> · {commit.author}
                {commit.at ? ` · ${timeAgo(commit.at, now)}` : ""}
              </span>
            </span>
          </li>
        ))}
      </ol>
      {repo.base || repo.more ? (
        <p className="text-caption text-muted-foreground">
          {[
            repo.base ? d.commitsSince(repo.base) : null,
            repo.more ? d.commitsMore : null,
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      ) : null}
    </>
  );
}

/** Os pull requests da tarefa: os das subidas (dev, homologação, produção) e o da correção do agente. */
function pullRequestsOf(
  task: Task,
): Array<{ url: string; label: string; done: boolean }> {
  const found: Array<{ url: string; label: string; done: boolean }> = [];
  for (const environment of ENVIRONMENT_ORDER) {
    for (const pr of task.promotions[environment].pullRequests ?? [])
      found.push({
        url: pr.url,
        label: `${pr.repository} #${pr.id} · ${t.environment[environment]}`,
        done: pr.done === true,
      });
  }
  for (const branch of task.fix?.branches ?? []) {
    if (branch.pullRequest)
      found.push({
        url: branch.pullRequest.url,
        label: `#${branch.pullRequest.id} · ${branch.branch}`,
        done: false,
      });
  }
  return found.filter(
    (each, index) =>
      found.findIndex((other) => other.url === each.url) === index,
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}): ReactNode {
  return (
    <section className="flex flex-col gap-2 border-t border-border pt-3">
      <h3 className="text-caption font-semibold tracking-wide text-muted-foreground uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** O detalhe da tarefa escolhida: card, onde parei, caminho, branch e commits, PRs e o que fazer. */
function TaskDetail({
  task,
  onClose,
}: {
  task: Task;
  onClose?: () => void;
}): ReactNode {
  const { api, snapshot, features, open, notify, now } = useApp();
  const start = useStartTask();
  const cardFirst = useCardFirst();
  const alerts = useTaskAlerts();
  const [commenting, setCommenting] = useState(false);
  const action = nextAction(task, routeOptionsOf(features));
  const routed = routeApplies(task, features);
  const current = snapshot.focus?.taskId === task.id;
  const noCard = cardFirst.required && withoutCard(task);
  const prs = pullRequestsOf(task);
  const type = task.card?.type ?? task.cardType;
  const repoName = (id: string): string =>
    snapshot.repositories.find((each) => each.id === id)?.name ?? id;
  const commits = useTaskCommits(task);
  const system = snapshot.systems.find((each) => each.id === task.systemId);
  const commitCount = commits.found ? commits.found.repositories.reduce((sum, repo) => sum + repo.commits.length, 0) : null;
  const d = s.detail;
  return (
    <div className="flex flex-col gap-3" data-testid="task-detail">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 text-caption text-muted-foreground">
            {type ? <CardTypeBadge type={type} /> : null}
            <CardState task={task} />
            {task.priority === 1 ? <UrgentMark /> : null}
            {/* O sistema e o prazo saíram da linha da árvore (0.128.0) e ficam aqui. */}
            {system ? <span className="font-medium text-foreground/80">{system.name}</span> : null}
            {task.dueOn ? <span>{t.control.tasks.detail.due(dueInfo(task.dueOn, now).day)}</span> : null}
          </p>
          <h2 className="mt-1 font-heading text-base font-semibold">
            {task.cardId === undefined ? "" : `#${task.cardId} · `}
            {task.title}
          </h2>
        </div>
        {onClose ? (
          <Button
            size="sm"
            variant="ghost"
            icon={<X aria-hidden className="size-4" />}
            aria-label={d.close}
            title={d.close}
            onClick={onClose}
          />
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => navigate(taskRoute(task))}>
          {d.openTask}
        </Button>
        <TrailButton task={task} />
        {task.card?.url ? (
          <a
            href={task.card.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-sm hover:bg-muted"
          >
            <ExternalLink aria-hidden className="size-3.5" />
            {d.openInAzure}
          </a>
        ) : null}
      </div>
      <PilotStrip task={task} />
      <LaneStrip task={task} />
      <AgentCrew task={task} />
      <AgentWorking task={task} besideCrew />
      <TaskAlerts task={task} alerts={alerts.get(task.id) ?? []} />

      <Section title={d.card}>
        {task.card ? (
          <>
            <CardTreePath task={task} />
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">{d.state}:</span>
              <span className="font-medium">{task.card.state}</span>
              {task.card.openChildren ? (
                <span className="text-caption text-warning">
                  · {d.openChildren(task.card.openChildren)}
                </span>
              ) : null}
              {task.cardId !== undefined && features.cardsMove ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    open({
                      kind: "card-status",
                      cardId: task.cardId!,
                      title: task.title,
                    })
                  }
                >
                  {d.changeState}
                </Button>
              ) : null}
            </p>
          </>
        ) : (
          <div className="flex flex-col items-start gap-2">
            <p className="text-sm text-muted-foreground">{d.noCard}</p>
            {noCard ? (
              <Button
                size="sm"
                className="border-kind-card/70 text-kind-card"
                onClick={() => cardFirst.forTask(task)}
              >
                {t.cardRequired.makeCard}
              </Button>
            ) : null}
          </div>
        )}
      </Section>

      <Section title={d.stopped}>
        <p className="text-sm">
          {task.stoppedAt ? (
            task.stoppedAt.note
          ) : (
            <span className="text-muted-foreground">{d.noStopped}</span>
          )}
        </p>
      </Section>

      {routed && task.stage !== "todo" ? (
        <Section title={d.path}>
          <RouteTrail task={task} now={now} />
          <div className="flex flex-wrap gap-1.5">
            <NextStep task={task} action={action} compact />
          </div>
        </Section>
      ) : null}

      <Section title={d.code}>
        {task.repositories.length === 0 ? (
          <p className="text-sm text-muted-foreground">{d.noCode}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {task.repositories.map((entry) => (
              <li
                key={entry.repositoryId}
                className="flex flex-col gap-0.5 text-sm"
              >
                <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
                  <GitBranch
                    aria-hidden
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                  <span className="font-medium">
                    {repoName(entry.repositoryId)}
                  </span>
                  <Code className="min-w-0 text-muted-foreground">
                    {entry.branch}
                  </Code>
                </span>
                <span className="text-caption text-muted-foreground">
                  {[
                    entry.from ? d.from(entry.from) : null,
                    entry.unsentChanges > 0
                      ? d.unsent(entry.unsentChanges)
                      : null,
                    entry.changedFiles > 0
                      ? d.changed(entry.changedFiles)
                      : null,
                    entry.freshness && entry.freshness.behind > 0
                      ? d.behind(entry.freshness.behind, entry.freshness.base)
                      : null,
                    entry.freshness && entry.freshness.conflicts.length > 0
                      ? d.conflicts(entry.freshness.conflicts.length)
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        )}
        {task.repositories.length > 0 ? (
          <ModalRow
            id="task-commits"
            className="-mx-2 rounded-md px-2 py-1.5"
            icon={<GitCommitHorizontal aria-hidden className="size-4" />}
            title={d.commits}
            modalTitle={`${d.commits} · ${task.title}`}
            summary={d.commitsRow(task.repositories.length, commitCount)}
          >
            {task.repositories.map((entry) => (
              <section key={entry.repositoryId} className="flex flex-col gap-1">
                <h3 className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-sm">
                  <GitBranch aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="font-medium">{repoName(entry.repositoryId)}</span>
                  <Code className="min-w-0 text-muted-foreground">{entry.branch}</Code>
                </h3>
                {commits.failed ? (
                  <p className="text-caption text-muted-foreground">{d.commitsFailed}</p>
                ) : !commits.found ? (
                  <p className="text-caption text-muted-foreground" aria-live="polite">
                    {d.commitsLoading}
                  </p>
                ) : (
                  (() => {
                    const repo = commits.found.repositories.find((each) => each.repositoryId === entry.repositoryId);
                    return repo ? <RepoCommits repo={repo} /> : null;
                  })()
                )}
              </section>
            ))}
          </ModalRow>
        ) : null}
      </Section>

      {prs.length > 0 ? (
        <Section title={d.prs}>
          <ul className="flex flex-col gap-1">
            {prs.map((pr) => (
              <li key={pr.url}>
                <a
                  href={pr.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm hover:underline"
                >
                  <GitPullRequest
                    aria-hidden
                    className="size-3.5 text-muted-foreground"
                  />
                  {pr.label}
                  <span className="text-caption text-muted-foreground">
                    · {pr.done ? d.prDone : d.prOpen}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <SolveWaitingLine task={task} />
      <Section title={d.actions}>
        <div className="flex flex-wrap gap-2">
          {task.stage === "todo" && !noCard ? (
            <Button size="sm" onClick={() => start(task)}>
              {d.start}
            </Button>
          ) : null}
          {task.stage === "doing" ? (
            current ? (
              <span className="inline-flex h-8 items-center text-caption text-muted-foreground">
                {d.current}
              </span>
            ) : (
              <Button size="sm" onClick={() => void api.focusTask(task.id)}>
                {d.focus}
              </Button>
            )
          ) : null}
          <SolveButton task={task} />
          {/* Abrir no editor, comentar e excluir no "Mais" (0.128.0): quase não se usa daqui. */}
          <MoreMenu id="task-detail">
            {features.branches && task.repositories.length > 0 ? (
              <MoreItem
                icon={<Code2 aria-hidden className="size-4" />}
                onClick={() => void api.openTaskInEditor(task.id).then(() => notify(t.control.tasks.openedEditor))}
              >
                {d.openEditor}
              </MoreItem>
            ) : null}
            <MoreItem pressed={commenting} onClick={() => setCommenting(!commenting)}>
              {t.control.tasks.commentOnCard}
            </MoreItem>
            <MoreItem icon={<Trash2 aria-hidden className="size-4 text-destructive" />} onClick={() => open({ kind: "delete-task", taskId: task.id })}>
              <span className="text-destructive">{d.delete}</span>
            </MoreItem>
          </MoreMenu>
        </div>
        {commenting ? <CommentBox task={task} /> : null}
      </Section>
    </div>
  );
}

/** Os estados como botões, cada um com quantas tarefas tem: um clique filtra. */
function StageChips({
  value,
  counts,
  stages,
  onChange,
}: {
  value: BoardStage;
  counts: Record<BoardStage, number>;
  stages: readonly BoardStage[];
  onChange: (stage: BoardStage) => void;
}): ReactNode {
  return (
    <div
      role="group"
      aria-label={s.stagesLabel}
      className="-mx-1 flex max-w-full gap-1 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0"
    >
      {stages.map((stage) => (
        <button
          key={stage}
          type="button"
          aria-pressed={value === stage}
          onClick={() => onChange(stage)}
          className={cx(
            "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-caption whitespace-nowrap",
            value === stage
              ? "border-primary bg-accent font-medium text-foreground"
              : "border-border text-muted-foreground hover:border-border-strong hover:text-foreground",
          )}
        >
          {s.stages[stage]}
          <span
            className={cx(
              "rounded px-1.5 text-caption tabular-nums",
              value === stage
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-foreground",
            )}
          >
            {counts[stage]}
          </span>
        </button>
      ))}
    </div>
  );
}

export function TasksScreen(): ReactNode {
  const { snapshot, features, systemId, now, open } = useApp();
  const cardFirst = useCardFirst();
  const stored = useCollapsed();
  const wide = useMediaQuery("(min-width: 80rem)");
  const [filter, setFilter] = useState<BoardFilter>(EMPTY_FILTER);
  const [view, setView] = useRemembered<View>("tarefas-vista", VIEWS);
  const [place, setPlace] = useRemembered<Place>("tarefas-lugar", PLACES);
  const [grouping, setGrouping] = useRemembered<GroupBy>("tarefas-agrupar", GROUP_BYS);
  const [page, setPage] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const listId = useId();
  // Tarefas › Várias: escolher algumas para a esteira.
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const togglePick = (id: string): void =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const scoped = useMemo(
    () =>
      snapshot.tasks.filter(
        (task) => systemId === null || task.systemId === systemId,
      ),
    [snapshot.tasks, systemId],
  );
  const pickedIds = [...picked].filter((id) =>
    scoped.some((task) => task.id === id && canJoinLane(task)),
  );
  // Depois de pôr na esteira, a escolha termina sozinha.
  const pickedAllOnLane =
    picked.size > 0 &&
    [...picked].every((id) =>
      scoped.some((task) => task.id === id && !canJoinLane(task)),
    );
  useEffect(() => {
    if (!pickedAllOnLane) return;
    setPicking(false);
    setPicked(new Set());
  }, [pickedAllOnLane]);
  const pickOf = (
    task: Task,
  ): { picked: boolean; toggle: (id: string) => void } | undefined =>
    picking ? { picked: picked.has(task.id), toggle: togglePick } : undefined;
  const counts = useMemo(() => stageCounts(scoped), [scoped]);
  const types = useMemo(
    () => cardTypesOf(scoped.filter((task) => task.stage !== "done")),
    [scoped],
  );
  const stages: BoardStage[] = ["open", ...boardStages(features), "done"];
  const change = (patch: Partial<BoardFilter>): void => {
    setFilter((current) => ({ ...current, ...patch }));
    setPage(0);
  };
  const fits = (task: Task): boolean =>
    fitsBoard(task, filter, now, cardFirst.required);
  const done = filter.stage === "done";
  const asTree = view === "tree" && !done;

  // Todas as Iniciativas e Épicos do board (18/12), não só os de cima das tarefas da pessoa. Com filtro de tarefa
  // (tipo, tamanho, atenção, um estado só), só as tarefas; com busca, os cards de cima cujo título combina (e os pais deles).
  // As Iniciativas e os Épicos para o filtro (18/12): os do board e os do caminho das tarefas.
  const boardInView = useMemo(
    () => boardCardsFor(snapshot.boardCards?.cards ?? [], snapshot.systems, systemId),
    [snapshot.boardCards, snapshot.systems, systemId],
  );
  const uppers = useMemo(
    () => upperChoices(boardInView, scoped.map((task) => pathOf(task))),
    [boardInView, scoped],
  );
  const boardCards = useMemo(() => {
    const all = keepUnder(boardInView, filter.uppers);
    if (
      filter.stage !== "open" ||
      filter.type !== null ||
      filter.effort !== "all" ||
      filter.attention
    )
      return [];
    if (!filter.query.trim()) return all;
    const byId = new Map(all.map((card) => [card.id, card] as const));
    const kept = new Map<number, BoardCard>();
    for (const card of all) {
      if (!matches(filter.query, card.title, String(card.id), card.column))
        continue;
      for (
        let at: BoardCard | undefined = card;
        at && !kept.has(at.id);
        at = at.parentId === undefined ? undefined : byId.get(at.parentId)
      )
        kept.set(at.id, at);
    }
    return [...kept.values()];
  }, [boardInView, filter]);
  const rows = useMemo(
    () => (asTree ? taskTree(scoped, fits, boardCards) : []),
    [asTree, scoped, filter, now, cardFirst.required, boardCards],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const flat = useMemo(
    () =>
      asTree
        ? []
        : done
          ? doneTasks(scoped).filter(fits)
          : workTasks(scoped.filter((task) => task.stage !== "done"))
              .filter(fits)
              .sort(byUrgency),
    [asTree, done, scoped, filter, now, cardFirst.required],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  // O board inteiro é grande: os grupos sem tarefa da pessoa começam recolhidos (abrir um mostra o nível de baixo).
  // Com busca, tudo aberto, para o que combinou aparecer.
  const closedByDefault = useMemo(
    () => (filter.query.trim() ? [] : boardOnlyGroups(rows)),
    [rows, filter.query],
  );
  const collapsed = useMemo(
    () => withClosedByDefault(stored, closedByDefault),
    [stored, closedByDefault],
  );
  const treeShown = asTree
    ? treePage(visibleRows(rows, collapsed.keys), page, TREE_PAGE)
    : null;
  // Agrupado (18/12), cada Iniciativa ou Épico fica junto em todas as páginas.
  const grouped = useMemo(
    () => (grouping === "none" ? flat : groupBy(flat, (task) => pathOf(task), grouping).flatMap((group) => group.items)),
    [flat, grouping],
  );
  const listShown = asTree ? null : pageOf(grouped, page, LIST_PAGE);
  const shownTasks = asTree
    ? rows.filter((row) => row.task && row.inside === 0).length
    : flat.length;
  const total = done ? counts.done : counts.open;
  const filtered =
    filter.query.trim() !== "" ||
    filter.type !== null ||
    filter.effort !== "all" ||
    filter.attention ||
    filter.uppers.length > 0;

  // Os pedidos soltos seguem o tamanho e a busca; os outros filtros são de tarefa.
  const loose = snapshot.inbox
    .filter(
      (item) =>
        item.auto?.step !== "organizing" &&
        (systemId === null ||
          item.systemId === undefined ||
          item.systemId === systemId),
    )
    .filter(
      (item) =>
        (filter.effort === "all" ||
          item.suggestion?.effort === filter.effort) &&
        !filter.attention &&
        filter.type === null,
    )
    .filter((item) =>
      matches(filter.query, item.text, item.suggestion?.title, item.from),
    );
  const allLoose = snapshot.inbox.filter(
    (item) =>
      item.auto?.step !== "organizing" &&
      (systemId === null ||
        item.systemId === undefined ||
        item.systemId === systemId),
  );
  const looseWork = looseLinks(snapshot).length;
  const bigSessions = bigWithoutCard(snapshot.codeSessions).length;
  const onRequests = place === "requests";
  const onAll = place === "all";
  // "Todo o board": lido já ao abrir a tela, para o indicador mostrar quantos estão sem responsável.
  const allCards = useAllCards(features.cards);
  const p = s.places;
  const limit = snapshot.settings.maxTasksInProgress;
  const overLimit =
    workTasks(scoped).filter((each) => each.stage === "doing").length > limit;

  // A escolhida que saiu da lista (concluída, excluída, outro sistema) deixa o detalhe vazio.
  // Na tela larga, sem escolha ainda, o detalhe abre na tarefa de agora.
  const selected =
    scoped.find(
      (task) =>
        task.id === (selectedId ?? (wide ? snapshot.focus?.taskId : undefined)),
    ) ?? null;
  const systemName = (id: string | undefined): string | undefined =>
    snapshot.systems.find((each) => each.id === id)?.name;
  const select = (id: string): void =>
    setSelectedId((current) => (current === id && wide ? current : id));

  return (
    <div className="flex flex-col gap-5">
      <ScreenHeader
        title={s.title}
        help={<HelpTip topic="tasks" />}
        intro={s.intro}
        actions={
          <>
            {done || onAll ? null : (
              <Button
                size="sm"
                variant={picking ? "primary" : "secondary"}
                aria-pressed={picking}
                title={t.esteira.pick.toggleHint}
                icon={<ListChecks aria-hidden className="size-3.5" />}
                onClick={() => {
                  setPicking((on) => !on);
                  setPicked(new Set());
                }}
                data-pick-toggle
              >
                {t.esteira.pick.toggle}
              </Button>
            )}
            <TasksMore />
          </>
        }
      />

      <EsteiraBoard />

      {/* Um lugar para cada coisa (0.109.0, pedido do João): antes era tudo numa lista só, com um scroll gigante. */}
      <KpiRow label={p.label} columns={5}>
        <KpiTile
          id="board"
          icon={<ListTree />}
          label={p.board}
          value={counts.open}
          detail={overLimit ? p.overLimit(limit) : p.boardDetail(counts.doing)}
          tone={overLimit ? "warn" : "neutral"}
          hint={p.show(p.board)}
          selected={place === "board"}
          onClick={() => setPlace("board")}
        />
        <KpiTile
          id="all"
          icon={<Users />}
          label={p.all}
          value={allCards.answer ? allCards.answer.cards.length : "–"}
          detail={
            allCards.answer
              ? p.allDetail(unassignedOf(allCards.answer.cards).length)
              : allCards.enabled
                ? p.allLoading
                : undefined
          }
          tone={
            allCards.answer && unassignedOf(allCards.answer.cards).length > 0
              ? "warn"
              : "neutral"
          }
          hint={p.show(p.all)}
          selected={onAll}
          onClick={() => setPlace("all")}
        />
        <KpiTile
          id="requests"
          icon={<Inbox />}
          label={p.requests}
          value={allLoose.length}
          detail={p.requestsDetail(
            allLoose.filter((item) => item.source === "teams").length,
            allLoose.filter((item) => item.source === "email").length,
            allLoose.length,
          )}
          tone={allLoose.length > 0 ? "warn" : "ok"}
          hint={p.show(p.requests)}
          selected={onRequests}
          onClick={() => setPlace("requests")}
        />
        {snapshot.codeSessions ? (
          <KpiTile
            id="sessions"
            icon={<Code2 />}
            label={p.sessions}
            value={snapshot.codeSessions.sessions.length}
            detail={p.sessionsDetail(bigSessions)}
            tone={bigSessions > 0 ? "warn" : "neutral"}
            hint={p.openModal(p.sessions)}
            onClick={() =>
              open({
                kind: "code-sessions",
                ...(bigSessions > 0 ? { only: "big" as const } : {}),
              })
            }
          />
        ) : null}
        <KpiTile
          id="loose-links"
          icon={<GitBranch />}
          label={p.loose}
          value={looseWork}
          detail={looseWork > 0 ? p.looseDetail : p.looseNone}
          tone={looseWork > 0 ? "warn" : "ok"}
          hint={p.openModal(p.loose)}
          onClick={() => open({ kind: "loose-links" })}
        />
      </KpiRow>

      {/* Estados, busca, filtros e o jeito de mostrar numa linha só (18/12): os filtros que se usam menos ficam no "Filtros". */}
      {onAll ? null : (
        <div className="flex flex-wrap items-center gap-2">
          {onRequests ? null : (
            <StageChips
              value={filter.stage}
              counts={counts}
              stages={stages}
              onChange={(stage) => change({ stage })}
            />
          )}
          <ListSearch
            label={s.search}
            value={filter.query}
            onChange={(query) => change({ query })}
            className="max-w-sm min-w-40 flex-1"
          />
          {onRequests ? null : (
            <UppersPick
              initiatives={uppers.initiatives}
              epics={uppers.epics}
              value={filter.uppers}
              onChange={(ids) => change({ uppers: ids })}
            />
          )}
          <FiltersButton filter={filter} types={types} onChange={change} />
          {filtered ? (
            <Button
              size="sm"
              variant="ghost"
              icon={<FilterX aria-hidden className="size-3.5" />}
              onClick={() =>
                change({
                  query: "",
                  type: null,
                  effort: "all",
                  attention: false,
                  uppers: [],
                })
              }
            >
              {s.clear}
            </Button>
          ) : null}
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,28rem)]">
        {onAll ? (
          <AllCardsPanel board={allCards} uppersOfBoard={boardInView} />
        ) : onRequests ? (
          <Panel
            aria-labelledby={listId}
            className="gap-0 py-0"
            data-tasks-place="requests"
          >
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
              <h2
                id={listId}
                className="text-sm font-medium"
                title={s.looseHint}
              >
                {p.requests}{" "}
                <span className="font-normal text-muted-foreground">
                  · {loose.length}
                </span>
              </h2>
            </div>
            {loose.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                {p.noRequests}
              </p>
            ) : (
              <ul aria-label={s.looseLabel} className="divide-y divide-border">
                <LooseRequests items={loose} />
              </ul>
            )}
          </Panel>
        ) : (
          <Panel
            aria-labelledby={listId}
            className="gap-0 py-0"
            data-tasks-place="board"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
              <h2 id={listId} className="text-sm font-medium">
                {s.stages[filter.stage]}{" "}
                <span className="font-normal text-muted-foreground">
                  · {s.shown(shownTasks, total)}
                </span>
                {asTree && boardCards.length > 0 ? (
                  <span
                    className="font-normal text-muted-foreground"
                    title={s.fromBoardHint}
                    data-board-count
                  >
                    {" "}
                    ·{" "}
                    {s.fromBoard({
                      initiatives: boardCards.filter(
                        (card) => levelOf(card.type) === "initiative",
                      ).length,
                      epics: boardCards.filter(
                        (card) => levelOf(card.type) === "epic",
                      ).length,
                      features: boardCards.filter(
                        (card) => levelOf(card.type) === "feature",
                      ).length,
                      stories: boardCards.filter((card) =>
                        ["story", "bug", "task"].includes(levelOf(card.type)),
                      ).length,
                    })}
                  </span>
                ) : null}
              </h2>
              <span className="ml-auto flex flex-wrap items-center gap-2">
                {asTree && treeShown ? (
                  <ExpandAllButton rows={rows} collapsed={collapsed} />
                ) : null}
                {asTree ? null : (
                  <GroupPick value={grouping} onChange={(by) => { setGrouping(by); setPage(0); }} />
                )}
                {done ? null : (
                  <Segmented
                    size="sm"
                    label={s.view}
                    value={view}
                    onChange={(next) => {
                      setView(next);
                      setPage(0);
                    }}
                    options={[
                      {
                        value: "tree",
                        label: s.views.tree,
                        icon: <ListTree aria-hidden />,
                      },
                      {
                        value: "list",
                        label: s.views.list,
                        icon: <Rows3 aria-hidden />,
                      },
                    ]}
                  />
                )}
              </span>
              {treeShown ? (
                <Pager
                  label={s.pagerTree}
                  page={treeShown.page}
                  onPage={setPage}
                />
              ) : listShown ? (
                <Pager label={s.pagerList} page={listShown} onPage={setPage} />
              ) : null}
            </div>
            <NoCardNotice className="border-b border-border" />
            {(treeShown
              ? treeShown.rows.length
              : (listShown?.items.length ?? 0)) === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                {done ? s.noneDone : s.noneFound}
              </p>
            ) : (
              <ul aria-label={s.listLabel} className="divide-y divide-border">
                {treeShown
                  ? treeShown.rows.map((row) =>
                      row.task ? (
                        <BoardRow
                          key={row.key}
                          task={row.task}
                          selected={row.task.id === selected?.id}
                          onSelect={select}
                          depth={row.depth}
                          inside={row.inside}
                          skipped={row.skipped}
                          rowKey={row.key}
                          collapsed={collapsed}
                          pick={pickOf(row.task)}
                        />
                      ) : (
                        <TreeCardRow
                          key={row.key}
                          row={row}
                          collapsed={collapsed}
                          systemName={systemName(
                            rows.find(
                              (other) =>
                                other.task && isUnder(other.task, row.card!.id),
                            )?.task?.systemId,
                          )}
                        />
                      ),
                    )
                  : groupBy(listShown!.items, (task) => pathOf(task), grouping).flatMap((group) => [
                      ...(grouping === "none"
                        ? []
                        : [<GroupHeader key={`g${group.key}`} upper={group.upper} by={grouping} count={group.items.length} />]),
                      ...group.items.map((task) => (
                        <BoardRow
                          key={task.id}
                          task={task}
                          selected={task.id === selected?.id}
                          onSelect={select}
                          pick={pickOf(task)}
                        />
                      )),
                    ])}
              </ul>
            )}
            {treeShown && treeShown.page.pages > 1 ? (
              <div className="border-t border-border px-4 py-2">
                <Pager
                  label={s.pagerTree}
                  page={treeShown.page}
                  onPage={setPage}
                />
              </div>
            ) : listShown && listShown.pages > 1 ? (
              <div className="border-t border-border px-4 py-2">
                <Pager label={s.pagerList} page={listShown} onPage={setPage} />
              </div>
            ) : null}
            {picking ? (
              <div
                data-pick-bar
                className="sticky bottom-0 z-[2] flex flex-wrap items-center gap-2 border-t border-border bg-card/95 px-4 py-2.5 backdrop-blur-sm"
              >
                <Layers aria-hidden className="size-4 text-kind-agent" />
                <span className="text-sm font-medium">
                  {t.esteira.pick.chosen(pickedIds.length)}
                </span>
                <span className="ml-auto flex items-center gap-1.5">
                  {pickedIds.length > 0 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setPicked(new Set())}
                    >
                      {t.esteira.pick.clear}
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={pickedIds.length === 0}
                    icon={<Layers aria-hidden className="size-3.5" />}
                    onClick={() =>
                      open({ kind: "esteira-start", taskIds: pickedIds })
                    }
                    data-pick-send
                  >
                    {t.esteira.pick.send}
                  </Button>
                </span>
              </div>
            ) : null}
          </Panel>
        )}

        {onAll ? null : wide ? (
          <aside
            aria-label={
              selected ? s.detail.label(selected.title) : s.detail.pick
            }
            className="sticky top-4 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-xl border border-border bg-card p-4"
          >
            {selected ? (
              <TaskDetail task={selected} />
            ) : (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {s.detail.pick}
              </p>
            )}
          </aside>
        ) : selected && !onAll ? (
          <Modal
            title={s.detail.title}
            kind="card"
            onClose={() => setSelectedId(null)}
            width="lg"
          >
            <TaskDetail task={selected} />
          </Modal>
        ) : null}
      </div>
    </div>
  );
}

/**
 * "Filtros", ao lado da busca (18/12): o tipo do card, "Precisam de atenção" e
 * o tamanho ficam num balão, com quantos estão ligados no botão.
 */
function FiltersButton({
  filter,
  types,
  onChange,
}: {
  filter: BoardFilter;
  types: readonly string[];
  onChange: (patch: Partial<BoardFilter>) => void;
}): ReactNode {
  const on =
    (filter.type !== null ? 1 : 0) +
    (filter.effort !== "all" ? 1 : 0) +
    (filter.attention ? 1 : 0);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant={on > 0 ? "secondary" : "ghost"}
          icon={<SlidersHorizontal aria-hidden className="size-3.5" />}
          aria-label={on > 0 ? s.filtersOn(on) : s.filters}
          data-tasks-filters
        >
          {/* Só o ícone no notebook (0.128.0): os estados, a busca e os filtros cabem numa linha. */}
          <span className="2xl:not-sr-only max-2xl:sr-only">{s.filters}</span>
          {on > 0 ? (
            <span
              aria-hidden
              className="rounded bg-primary px-1.5 text-caption text-primary-foreground tabular-nums"
            >
              {on}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="flex w-[min(20rem,calc(100vw-1.5rem))] flex-col gap-3 p-3"
        aria-label={s.filters}
      >
        {types.length > 1 ? (
          <Select
            aria-label={s.type}
            value={filter.type ?? ""}
            onChange={(event) => onChange({ type: event.target.value || null })}
            className="h-8 text-caption"
          >
            <option value="">{s.allTypes}</option>
            {types.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </Select>
        ) : null}
        <button
          type="button"
          aria-pressed={filter.attention}
          title={s.attentionHint}
          onClick={() => onChange({ attention: !filter.attention })}
          className={cx(
            "inline-flex h-8 cursor-pointer items-center gap-1.5 self-start rounded-md border px-2.5 text-caption",
            filter.attention
              ? "border-warning bg-warning-soft font-medium text-warning"
              : "border-border text-muted-foreground hover:border-border-strong",
          )}
        >
          <TriangleAlert aria-hidden className="size-3.5" />
          {s.attention}
        </button>
        <EffortFilterButtons
          value={filter.effort}
          onChange={(effort) => onChange({ effort })}
        />
      </PopoverContent>
    </Popover>
  );
}

/** "Mais", no alto da tela Tarefas (18/12): Reorganizar, Sessões do VS Code e Atualizar cards num balão. */
function TasksMore(): ReactNode {
  const { features, snapshot } = useApp();
  if (!features.cardsMove && !snapshot.codeSessions && !features.cards)
    return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          icon={<Ellipsis aria-hidden className="size-4" />}
          aria-label={s.moreLabel}
          data-tasks-more
        >
          <span className="max-sm:sr-only">{s.more}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="flex w-[min(16rem,calc(100vw-1.5rem))] flex-col p-1.5 [&>button]:w-full [&>button]:justify-start"
        aria-label={s.moreLabel}
      >
        <ReorganizeButton />
        <CodeSessionsButton />
        {features.cards ? <RefreshCards size="sm" /> : null}
      </PopoverContent>
    </Popover>
  );
}
