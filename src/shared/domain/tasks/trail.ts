import type { Snapshot } from '../snapshot';
import type { EnvironmentId, Pipeline, PipelineRun, Release, RepositoryDef, Task } from '../model';
import type { ChatRequestDraft } from '../chat/model';
import type { TeamBranch } from '../delivery/team';
import { cardRefs } from '../delivery/team';
import { sessionsOfTask } from '../vscode/sessions';
import { knownRuns } from '../delivery/pipeline-board';
import { liveAtOf, requesterOf } from '../delivery/tell-requester';

/**
 * O caminho do card (17/12): o card ligado a cada etapa do trabalho, inclusive
 * ao que a pessoa faz fora do Maestro. Uma pipeline rodada direto no Azure, uma
 * branch criada no VS Code ou um PR aberto no Azure passam a ser do card pela
 * branch, pelo número do card ou porque a pessoa disse. O que não dá para
 * saber vira um "elo solto": a pessoa liga, cria o card ou diz que não é
 * trabalho. Aqui só ficam as regras: nada escreve fora do app.
 *
 * As decisões da pessoa ficam em `Settings.trailLinks`, por chave:
 * `run:<número no Azure>`, `branch:<repositório>:<branch>`. O valor é o id da
 * tarefa, ou `none` ("não é trabalho").
 */

export type TrailLinks = Readonly<Record<string, string>>;
export const NOT_WORK = 'none';
/** Quantas decisões ficam guardadas: as mais novas. */
export const TRAIL_LINKS_KEPT = 400;

export const runKey = (azureRunId: number): string => `run:${azureRunId}`;
export const branchKey = (repositoryId: string, branch: string): string => `branch:${repositoryId}:${branch}`;

/** Por que a execução, a branch ou o PR é desta tarefa. */
export type LinkedBy = 'maestro' | 'person' | 'branch' | 'card';

export interface Owner {
  taskId: string;
  by: LinkedBy;
}

/** As branches de ambiente (dev, homologação, produção) e a base de um repositório: elas não são de nenhum card. */
export function sharedBranches(repository: Pick<RepositoryDef, 'baseBranch' | 'environmentBranches'> | undefined): Set<string> {
  const names = new Set<string>(['main', 'master', 'develop', 'dev', 'homologation', 'homologacao', 'release', 'hml', 'production', 'producao', 'prod']);
  if (!repository) return names;
  names.add(repository.baseBranch);
  for (const name of Object.values(repository.environmentBranches)) if (name) names.add(name);
  return names;
}

const isShared = (branch: string, repository: Pick<RepositoryDef, 'baseBranch' | 'environmentBranches'> | undefined): boolean =>
  !branch || sharedBranches(repository).has(branch) || /^release\//i.test(branch);

const liveTasks = (tasks: readonly Task[]): Task[] => tasks.filter((task) => !task.archivedAt);

/**
 * A decisão guardada, em tarefa: o id dela, ou `card:<número>` (o card criado
 * agora, cuja tarefa chega na próxima leitura do Azure).
 */
function decidedTask(decided: string | undefined, tasks: readonly Task[]): string | 'later' | undefined {
  if (!decided || decided === NOT_WORK) return undefined;
  const card = /^card:(\d+)$/.exec(decided)?.[1];
  if (card) return tasks.find((task) => task.cardId === Number(card) && !task.archivedAt)?.id ?? 'later';
  return tasks.some((task) => task.id === decided && !task.archivedAt) ? decided : undefined;
}

/** De quem é uma branch: a decisão da pessoa, a branch da tarefa ou o número do card no nome. */
export function ownerOfBranch(repositoryId: string, branch: string, tasks: readonly Task[], links: TrailLinks, repository?: Pick<RepositoryDef, 'baseBranch' | 'environmentBranches'>): Owner | null | { ambiguous: string[] } {
  const decided = links[branchKey(repositoryId, branch)];
  if (decided === NOT_WORK) return null;
  const live = liveTasks(tasks);
  const chosen = decidedTask(decided, live);
  if (chosen === 'later') return null;
  if (chosen) return { taskId: chosen, by: 'person' };
  if (isShared(branch, repository)) return null;
  const byBranch = live.filter((task) => task.repositories.some((entry) => entry.branch === branch && entry.repositoryId === repositoryId));
  if (byBranch.length === 1) return { taskId: byBranch[0]!.id, by: 'branch' };
  if (byBranch.length > 1) return { ambiguous: byBranch.map((task) => task.id) };
  // A mesma branch em outro repositório da tarefa (o card mexe em dois repositórios).
  const sameName = live.filter((task) => task.repositories.some((entry) => entry.branch === branch));
  if (sameName.length === 1) return { taskId: sameName[0]!.id, by: 'branch' };
  const cards = cardRefs(branch);
  const byCard = live.filter((task) => task.cardId !== undefined && cards.includes(task.cardId));
  if (byCard.length === 1) return { taskId: byCard[0]!.id, by: 'card' };
  if (byCard.length > 1) return { ambiguous: byCard.map((task) => task.id) };
  return null;
}

/** De quem é uma execução de pipeline: a que o Maestro começou já sabe; a do Azure, pela pessoa, pela branch ou pelo card. */
export function ownerOfRun(run: PipelineRun, pipeline: Pick<Pipeline, 'repositoryId'> | undefined, tasks: readonly Task[], links: TrailLinks, repository?: Pick<RepositoryDef, 'baseBranch' | 'environmentBranches'>): Owner | null | { ambiguous: string[] } {
  if (run.taskId) return { taskId: run.taskId, by: 'maestro' };
  if (run.azureRunId !== undefined) {
    const decided = links[runKey(run.azureRunId)];
    if (decided === NOT_WORK) return null;
    const chosen = decidedTask(decided, liveTasks(tasks));
    if (chosen === 'later') return null;
    if (chosen) return { taskId: chosen, by: 'person' };
  }
  if (!pipeline) return null;
  return ownerOfBranch(pipeline.repositoryId, run.branch, tasks, links, repository);
}

export const isOwner = (value: Owner | null | { ambiguous: string[] }): value is Owner => value !== null && 'taskId' in value;

export interface OwnedRun extends PipelineRun {
  /** Por que esta execução é da tarefa (`taskId`). */
  linkedBy?: LinkedBy;
  /** Mais de um card serve: a pessoa escolhe. */
  candidates?: string[];
}

type RunsView = Pick<Snapshot, 'runs' | 'pipelines' | 'repositories' | 'tasks' | 'settings'> & { pipelineRuns?: Snapshot['pipelineRuns'] };

/** Todas as execuções que o Maestro conhece (as dele e as lidas do Azure), cada uma com o card dela quando se sabe. */
export function ownedRuns(snapshot: RunsView): OwnedRun[] {
  const links = snapshot.settings.trailLinks ?? {};
  return knownRuns(snapshot.runs, snapshot.pipelineRuns?.runs ?? []).map((run): OwnedRun => {
    const pipeline = snapshot.pipelines.find((each) => each.id === run.pipelineId);
    const repository = pipeline ? snapshot.repositories.find((each) => each.id === pipeline.repositoryId) : undefined;
    const owner = ownerOfRun(run, pipeline, snapshot.tasks, links, repository);
    if (isOwner(owner)) return { ...run, taskId: owner.taskId, linkedBy: owner.by };
    if (owner && 'ambiguous' in owner) return { ...run, candidates: owner.ambiguous };
    return run;
  });
}

/** As execuções de uma tarefa, as mais novas primeiro. */
export function runsOfTask(snapshot: RunsView, taskId: string): OwnedRun[] {
  return ownedRuns(snapshot).filter((run) => run.taskId === taskId);
}

/** A execução pede "de qual card é?": não tem dono, não roda numa branch de ambiente e não foi dita como "não é trabalho". */
export function runNeedsOwner(run: OwnedRun, snapshot: Pick<Snapshot, 'pipelines' | 'repositories' | 'settings'>): boolean {
  if (run.taskId || run.azureRunId === undefined) return false;
  if ((snapshot.settings.trailLinks ?? {})[runKey(run.azureRunId)]) return false;
  const pipeline = snapshot.pipelines.find((each) => each.id === run.pipelineId);
  const repository = pipeline ? snapshot.repositories.find((each) => each.id === pipeline.repositoryId) : undefined;
  if (pipeline && (snapshot.settings.trailLinks ?? {})[branchKey(pipeline.repositoryId, run.branch)]) return false;
  return !isShared(run.branch, repository);
}

/** O card que a tela Rodar sugere para uma branch: o dono dela, ou a tarefa em que a pessoa está. */
export function suggestedTaskForRun(snapshot: Pick<Snapshot, 'tasks' | 'settings' | 'focus' | 'repositories'>, pipeline: Pick<Pipeline, 'repositoryId'>, branch: string): string | undefined {
  const repository = snapshot.repositories.find((each) => each.id === pipeline.repositoryId);
  const owner = ownerOfBranch(pipeline.repositoryId, branch, snapshot.tasks, snapshot.settings.trailLinks ?? {}, repository);
  if (isOwner(owner)) return owner.taskId;
  if (isShared(branch, repository)) return undefined;
  const focus = snapshot.focus?.taskId;
  return focus && snapshot.tasks.some((task) => task.id === focus && !task.archivedAt) ? focus : undefined;
}

/* ------------------------------------------------------------ PRs da tarefa */

export interface TrailPullRequest {
  repository: string;
  id: number;
  url: string;
  title?: string;
  /** Onde ele junta (dev, homologação, produção), quando se sabe. */
  environment?: EnvironmentId;
  done: boolean;
  /** Aberto pelo Maestro, ou achado no Azure (aberto pela pessoa lá). */
  from: 'maestro' | 'azure';
}

/** As branches da tarefa no Azure (lidas no "time"), pela branch, pelo card ou pelo que a pessoa ligou. */
export function teamBranchesOf(snapshot: Pick<Snapshot, 'team' | 'tasks' | 'settings' | 'repositories'>, task: Task): TeamBranch[] {
  const links = snapshot.settings.trailLinks ?? {};
  return (snapshot.team?.branches ?? []).filter((branch) => {
    const repository = snapshot.repositories.find((each) => each.id === branch.repositoryId);
    const owner = ownerOfBranch(branch.repositoryId, branch.branch, snapshot.tasks, links, repository);
    return isOwner(owner) && owner.taskId === task.id;
  });
}

/** Os PRs da tarefa: os que o Maestro abriu e os abertos no Azure nas branches dela. */
export function pullRequestsOfTask(snapshot: Pick<Snapshot, 'team' | 'tasks' | 'settings' | 'repositories'>, task: Task): TrailPullRequest[] {
  const found: TrailPullRequest[] = [];
  for (const environment of ['dev', 'hml', 'prod'] as const) {
    for (const pr of task.promotions[environment].pullRequests ?? []) found.push({ repository: pr.repository, id: pr.id, url: pr.url, environment, done: pr.done === true, from: 'maestro' });
  }
  for (const branch of task.fix?.branches ?? []) {
    if (branch.pullRequest) found.push({ repository: branch.repository, id: branch.pullRequest.id, url: branch.pullRequest.url, done: false, from: 'maestro' });
  }
  for (const branch of teamBranchesOf(snapshot, task)) {
    const pr = branch.pullRequest;
    if (pr) found.push({ repository: branch.repository, id: pr.id, url: pr.url, title: pr.title, ...(pr.environment ? { environment: pr.environment } : {}), done: false, from: 'azure' });
  }
  return found.filter((each, index) => found.findIndex((other) => other.id === each.id && other.repository === each.repository) === index);
}

/* ------------------------------------------------------------- elos soltos */

/** Uma branch da pessoa, com o que aconteceu nela, que ainda não é de nenhum card. */
export interface LooseLink {
  key: string;
  repositoryId: string;
  repository: string;
  branch: string;
  lastAt: string;
  pullRequest?: { id: number; url: string; title: string };
  /** Quantas execuções de pipeline rodaram nela. */
  runs: number;
  /** A última execução falhou. */
  failed: boolean;
  /** Os cards que servem (o número no nome bate com mais de uma tarefa). */
  candidates: string[];
  /** O título para um card novo: o do PR, ou o último commit. */
  title: string;
}

const isMe = (who: string | undefined, me: string | undefined): boolean => {
  if (!who) return false;
  const name = who.trim().toLowerCase();
  return name === 'você' || (me !== undefined && name === me.trim().toLowerCase());
};

/**
 * Os elos soltos: as branches da pessoa (lidas no Azure), com PR ou pipeline,
 * que não são de nenhum card, e as branches onde ela rodou pipeline sem card.
 * Saem quando a pessoa liga, cria o card ou diz que não é trabalho.
 */
export function looseLinks(snapshot: Pick<Snapshot, 'team' | 'tasks' | 'settings' | 'repositories' | 'runs' | 'pipelineRuns' | 'pipelines' | 'connections'>): LooseLink[] {
  const links = snapshot.settings.trailLinks ?? {};
  const me = snapshot.connections.find((connection) => connection.id === 'azure')?.account;
  const items = new Map<string, LooseLink>();
  const runs = ownedRuns(snapshot);
  const repositoryOf = (id: string): RepositoryDef | undefined => snapshot.repositories.find((each) => each.id === id);
  const consider = (repositoryId: string, branch: string): LooseLink | null => {
    const key = branchKey(repositoryId, branch);
    // Decidido (ligado, card criado agora, ou "não é trabalho"): não é mais solto.
    if (links[key]) return null;
    const owner = ownerOfBranch(repositoryId, branch, snapshot.tasks, links, repositoryOf(repositoryId));
    if (isOwner(owner) || (owner === null && isShared(branch, repositoryOf(repositoryId)))) return null;
    const known = items.get(key);
    if (known) return known;
    const item: LooseLink = {
      key,
      repositoryId,
      repository: repositoryOf(repositoryId)?.name ?? repositoryId,
      branch,
      lastAt: '',
      runs: 0,
      failed: false,
      candidates: owner && 'ambiguous' in owner ? owner.ambiguous : [],
      title: branch,
    };
    items.set(key, item);
    return item;
  };
  for (const branch of snapshot.team?.branches ?? []) {
    if (!branch.mine) continue;
    const item = consider(branch.repositoryId, branch.branch);
    if (!item) continue;
    if (branch.lastCommitAt > item.lastAt) item.lastAt = branch.lastCommitAt;
    item.title = branch.pullRequest?.title ?? (branch.lastCommit || branch.branch);
    if (branch.pullRequest) item.pullRequest = { id: branch.pullRequest.id, url: branch.pullRequest.url, title: branch.pullRequest.title };
  }
  for (const run of runs) {
    if (run.taskId || run.azureRunId === undefined || links[runKey(run.azureRunId)]) continue;
    const pipeline = snapshot.pipelines.find((each) => each.id === run.pipelineId);
    if (!pipeline) continue;
    const mineBranch = items.has(branchKey(pipeline.repositoryId, run.branch));
    if (!mineBranch && !isMe(run.startedBy, me)) continue;
    const item = consider(pipeline.repositoryId, run.branch);
    if (!item) continue;
    item.runs += 1;
    if (run.startedAt > item.lastAt) {
      item.lastAt = run.startedAt;
      item.failed = run.status === 'failed' && !run.canceled;
    }
  }
  return [...items.values()].filter((item) => item.runs > 0 || item.pullRequest || item.lastAt).sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

/** Guarda uma decisão (ligar, "não é trabalho" ou desfazer), as mais novas primeiro. */
export function decideLink(links: TrailLinks | undefined, key: string, value: string | null): Record<string, string> {
  const next: Record<string, string> = {};
  if (value) next[key] = value;
  for (const [each, decided] of Object.entries(links ?? {})) {
    if (each === key || Object.keys(next).length >= TRAIL_LINKS_KEPT) continue;
    next[each] = decided;
  }
  return next;
}

/** As decisões lidas do disco: só chaves conhecidas e valores curtos. */
export function readTrailLinks(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, decided] of Object.entries(value as Record<string, unknown>)) {
    if (Object.keys(out).length >= TRAIL_LINKS_KEPT) break;
    if (!/^(run|branch):/.test(key) || key.length > 400 || typeof decided !== 'string' || !decided || decided.length > 200) continue;
    out[key] = decided;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/* --------------------------------------------------------- caminho do card */

export type TrailStepId = 'card' | 'code' | 'pr' | 'pipeline' | 'homolog' | 'release' | 'prod' | 'hours' | 'closed';
export const TRAIL_STEPS: readonly TrailStepId[] = ['card', 'code', 'pr', 'pipeline', 'homolog', 'release', 'prod', 'hours', 'closed'];

/** Feito, acontecendo agora, com problema, ainda não, ou faltando ligar (um buraco no caminho). */
export type TrailStepState = 'done' | 'now' | 'problem' | 'todo' | 'gap';

/** O que falta ligar em uma etapa, e o que a tela oferece para resolver. */
export type TrailGap = 'no-card' | 'no-branch' | 'run-owner' | 'no-hours' | 'not-checked' | 'not-closed';

export interface TrailLink {
  label: string;
  url?: string;
  /** Uma linha de cor: verde, vermelho, amarelo. */
  tone?: 'ok' | 'bad' | 'wait';
}

export interface TrailStep {
  id: TrailStepId;
  state: TrailStepState;
  /** Quando a etapa aconteceu (ou começou). */
  at?: string;
  /** Números curtos: "2 sessões", "3 execuções". Ficam como ícone + número. */
  counts: Partial<Record<'branches' | 'sessions' | 'prs' | 'merged' | 'runs' | 'failed' | 'hours' | 'estimate' | 'incidents', number>>;
  links: TrailLink[];
  gap?: TrailGap;
}

export interface Trail {
  steps: TrailStep[];
  /** O que já foi ligado no próprio card do Azure (parte "Desenvolvimento"). */
  inAzure: number;
  /** Quanto tempo o card levou do primeiro registro até produção (ou até agora), em horas. */
  leadHours?: number;
  /** As execuções sem dono que talvez sejam desta tarefa, para perguntar. */
  askRuns: OwnedRun[];
}

type TrailView = Pick<Snapshot, 'tasks' | 'runs' | 'pipelineRuns' | 'pipelines' | 'repositories' | 'settings' | 'team' | 'codeSessions' | 'releases' | 'incidents'>;

const earliest = (dates: ReadonlyArray<string | undefined>): string | undefined => dates.filter((each): each is string => Boolean(each)).sort()[0];
const latest = (dates: ReadonlyArray<string | undefined>): string | undefined => dates.filter((each): each is string => Boolean(each)).sort().at(-1);

/** As Subidas que levam a tarefa, a mais nova primeiro. */
export function releasesOfTask(snapshot: Pick<Snapshot, 'releases'>, taskId: string): Release[] {
  return (snapshot.releases ?? []).filter((release) => release.taskIds.includes(taskId)).sort((a, b) => (b.scheduledFor ?? b.createdAt).localeCompare(a.scheduledFor ?? a.createdAt));
}

/** O caminho inteiro do card, da criação ao fechamento, com o que está ligado e o que falta. */
export function buildTrail(task: Task, snapshot: TrailView, now: Date): Trail {
  const runs = runsOfTask(snapshot, task.id);
  const sessions = sessionsOfTask(snapshot.codeSessions, task);
  const prs = pullRequestsOfTask(snapshot, task);
  const branches = [...new Set([...task.repositories.filter((entry) => entry.branch).map((entry) => `${entry.repositoryId}:${entry.branch}`), ...teamBranchesOf(snapshot, task).map((branch) => `${branch.repositoryId}:${branch.branch}`)])];
  const releases = releasesOfTask(snapshot, task.id);
  const release = releases[0];
  const live = liveAtOf(snapshot, task);
  const started = earliest([...task.history.map((entry) => entry.at), ...sessions.map((session) => session.startedAt), ...runs.map((run) => run.startedAt)]);
  const steps: TrailStep[] = [];

  steps.push({
    id: 'card',
    state: task.cardId !== undefined ? 'done' : 'gap',
    ...(started ? { at: started } : {}),
    counts: {},
    links: task.card?.url ? [{ label: `#${task.cardId}`, url: task.card.url }] : [],
    ...(task.cardId === undefined ? { gap: 'no-card' as const } : {}),
  });

  const codeAt = earliest([...sessions.map((session) => session.startedAt), ...task.history.filter((entry) => /iniciad|branch/i.test(entry.text)).map((entry) => entry.at)]);
  steps.push({
    id: 'code',
    state: branches.length > 0 ? 'done' : task.stage === 'todo' ? 'todo' : 'gap',
    ...(codeAt ? { at: codeAt } : {}),
    counts: { branches: branches.length, sessions: sessions.length },
    links: branches.map((each) => ({ label: each.slice(each.indexOf(':') + 1) })),
    ...(branches.length === 0 && task.stage !== 'todo' ? { gap: 'no-branch' as const } : {}),
  });

  const openPr = prs.some((pr) => !pr.done);
  // PRs já juntados no Azure (a branch chegou em dev ou homologação), mesmo sem o número deles.
  const merged = teamBranchesOf(snapshot, task).filter((branch) => branch.reached.length > 0).length;
  steps.push({
    id: 'pr',
    state: openPr ? 'now' : prs.length > 0 || merged > 0 ? 'done' : 'todo',
    counts: { prs: prs.length, merged },
    links: prs.map((pr) => ({ label: `${pr.repository} #${pr.id}`, url: pr.url, tone: pr.done ? 'ok' : 'wait' })),
  });

  const lastRun = runs[0];
  const failed = runs.filter((run) => run.status === 'failed' && !run.canceled).length;
  const allRuns = ownedRuns(snapshot);
  const askRuns = allRuns.filter((run) => run.candidates?.includes(task.id));
  steps.push({
    id: 'pipeline',
    state: !lastRun ? (askRuns.length > 0 ? 'gap' : 'todo') : lastRun.status === 'running' ? 'now' : lastRun.status === 'failed' && !lastRun.canceled ? 'problem' : 'done',
    ...(lastRun ? { at: lastRun.startedAt } : {}),
    counts: { runs: runs.length, failed },
    links: runs.slice(0, 4).map((run) => ({
      label: `${snapshot.pipelines.find((each) => each.id === run.pipelineId)?.name ?? run.pipelineId}${run.number ? ` ${run.number}` : ''}`,
      ...(run.url ? { url: run.url } : {}),
      tone: run.status === 'succeeded' ? ('ok' as const) : run.status === 'failed' ? ('bad' as const) : ('wait' as const),
    })),
    ...(!lastRun && askRuns.length > 0 ? { gap: 'run-owner' as const } : {}),
  });

  const hml = task.promotions.hml;
  const homologDone = task.clientValidation === 'approved' || Boolean(task.consent) || task.stage === 'ready' || task.stage === 'done';
  steps.push({
    id: 'homolog',
    state: homologDone ? 'done' : task.clientValidation === 'rejected' ? 'problem' : hml.status === 'live' || task.stage === 'homologation' ? 'now' : 'todo',
    ...(hml.updatedAt ? { at: hml.updatedAt } : task.clientValidationSince ? { at: task.clientValidationSince } : {}),
    counts: {},
    links: [],
  });

  steps.push({
    id: 'release',
    state: !release ? (task.promotions.prod.status === 'live' ? 'done' : 'todo') : release.status === 'live' ? 'done' : release.status === 'failed' ? 'problem' : 'now',
    ...(release ? { at: release.scheduledFor ?? release.createdAt } : {}),
    counts: {},
    links: release ? [{ label: release.name, tone: release.status === 'live' ? 'ok' : release.status === 'failed' ? 'bad' : 'wait' }] : [],
  });

  const check = release?.prodCheck;
  const incidents = check?.incidentIds.length ?? 0;
  steps.push({
    id: 'prod',
    state: !live ? 'todo' : incidents > 0 ? 'problem' : check?.status === 'clean' ? 'done' : check?.status === 'watching' ? 'now' : 'gap',
    ...(live ? { at: live.at } : {}),
    counts: { incidents },
    links: [],
    ...(live && !check ? { gap: 'not-checked' as const } : {}),
  });

  const sent = (task.hours?.sent ?? []).reduce((sum, entry) => sum + entry.hours, 0);
  steps.push({
    id: 'hours',
    state: sent > 0 ? 'done' : task.stage === 'todo' ? 'todo' : 'gap',
    counts: { hours: sent, ...(task.card?.estimate ? { estimate: task.card.estimate } : {}) },
    links: [],
    ...(sent === 0 && task.stage !== 'todo' ? { gap: 'no-hours' as const } : {}),
  });

  const closed = task.card?.category === 'completed' || task.card?.category === 'resolved';
  const told = Boolean(task.requesterTold) || !requesterOf(task);
  steps.push({
    id: 'closed',
    state: closed && told ? 'done' : live ? 'gap' : 'todo',
    counts: {},
    links: [],
    ...(live && !(closed && told) ? { gap: 'not-closed' as const } : {}),
  });

  const end = live?.at ?? (closed ? latest(task.history.map((entry) => entry.at)) : undefined) ?? now.toISOString();
  const leadHours = started ? Math.max(0, Math.round((Date.parse(end) - Date.parse(started)) / 3_600_000)) : undefined;
  return { steps, inAzure: task.trailSent?.length ?? 0, ...(leadHours !== undefined ? { leadHours } : {}), askRuns };
}

/** A etapa em que o card está: a primeira que não terminou (ou a última). */
export function currentTrailStep(trail: Trail): TrailStep {
  return trail.steps.find((step) => step.state === 'now' || step.state === 'problem') ?? trail.steps.find((step) => step.state !== 'done') ?? trail.steps.at(-1)!;
}

/** Quantos buracos há no caminho (o que pede um clique da pessoa). */
export const trailGaps = (trail: Trail): number => trail.steps.filter((step) => step.state === 'gap').length;

/* ----------------------------------------------- estado que acompanha o card */

/** O que aconteceu sugere outro estado no board: começou, PR aberto, em homologação, voltou da homologação. */
export type StateCue = 'started' | 'review' | 'homolog' | 'back';

/** Como reconhecer, pelo nome, o estado de cada momento (o nome é do board de cada time). */
export const STATE_NAMES: Record<Exclude<StateCue, 'started' | 'back'>, RegExp> = {
  review: /review|revis|code ?review|pull ?request|\bpr\b/i,
  homolog: /homolog|\bhml\b|\bqa\b|test|valida|uat|oat/i,
};

/** O que o caminho sugere para o estado do card agora, ou nada. Nunca para trás de "resolvido". */
export function stateCue(task: Task, snapshot: Pick<Snapshot, 'team' | 'tasks' | 'settings' | 'repositories' | 'runs' | 'pipelineRuns' | 'pipelines'>): StateCue | null {
  const card = task.card;
  if (!card || task.cardId === undefined || card.category === 'completed' || card.category === 'resolved' || card.category === 'removed') return null;
  if (task.clientValidation === 'rejected' && STATE_NAMES.homolog.test(card.state)) return 'back';
  const branches = teamBranchesOf(snapshot, task);
  const inHomolog = branches.some((branch) => branch.reached.includes('hml')) || task.promotions.hml.status === 'live' || task.stage === 'homologation';
  if (inHomolog && !STATE_NAMES.homolog.test(card.state) && task.clientValidation !== 'approved') return 'homolog';
  const openPr = pullRequestsOfTask(snapshot, task).some((pr) => !pr.done && pr.environment !== 'hml' && pr.environment !== 'prod');
  if (openPr && !inHomolog && !STATE_NAMES.review.test(card.state) && !STATE_NAMES.homolog.test(card.state)) return 'review';
  const worked = task.repositories.some((entry) => entry.branch) || branches.length > 0 || runsOfTask(snapshot, task.id).length > 0;
  if (card.category === 'proposed' && worked) return 'started';
  return null;
}

/** Escolhe, entre os estados para onde o card pode ir, o que serve para o momento. */
export function pickState(cue: StateCue, moves: ReadonlyArray<{ name: string; category: string }>): string | undefined {
  if (cue === 'review' || cue === 'homolog') return moves.find((move) => STATE_NAMES[cue].test(move.name) && move.category !== 'completed' && move.category !== 'removed')?.name;
  const plain = moves.filter((move) => move.category === 'in-progress' && !STATE_NAMES.review.test(move.name) && !STATE_NAMES.homolog.test(move.name));
  return (plain[0] ?? moves.find((move) => move.category === 'in-progress'))?.name;
}

/* ------------------------------------------------ "Desenvolvimento" no Azure */

/** Uma ligação nativa do Azure: branch, commit, execução (build) ou PR, no card. */
export type ArtifactLink =
  | { kind: 'branch'; repository: string; project: string; branch: string }
  | { kind: 'commit'; repository: string; project: string; sha: string }
  | { kind: 'build'; buildId: number; label: string }
  | { kind: 'pr'; repository: string; project: string; id: number };

export const artifactKey = (link: ArtifactLink): string =>
  link.kind === 'branch' ? `branch:${link.repository}:${link.branch}` : link.kind === 'commit' ? `commit:${link.repository}:${link.sha}` : link.kind === 'build' ? `build:${link.buildId}` : `pr:${link.repository}:${link.id}`;

export const ARTIFACT_LINKS_MAX = 60;

/** O que ainda não está no card do Azure: as branches, as execuções, os PRs e os commits que a tela já leu. */
export function artifactLinksFor(task: Task, snapshot: TrailView, commits: ReadonlyArray<{ repositoryId: string; sha: string }> = []): ArtifactLink[] {
  const sent = new Set(task.trailSent ?? []);
  const projectOf = (repositoryId: string): { repository: string; project: string } | null => {
    const repository = snapshot.repositories.find((each) => each.id === repositoryId);
    return repository?.azureProject ? { repository: repository.name, project: repository.azureProject } : null;
  };
  const links: ArtifactLink[] = [];
  const branches = [...task.repositories.filter((entry) => entry.branch).map((entry) => ({ repositoryId: entry.repositoryId, branch: entry.branch })), ...teamBranchesOf(snapshot, task).map((branch) => ({ repositoryId: branch.repositoryId, branch: branch.branch }))];
  for (const each of branches) {
    const where = projectOf(each.repositoryId);
    if (where) links.push({ kind: 'branch', ...where, branch: each.branch });
  }
  for (const commit of commits) {
    const where = projectOf(commit.repositoryId);
    if (where) links.push({ kind: 'commit', ...where, sha: commit.sha });
  }
  for (const run of runsOfTask(snapshot, task.id)) {
    if (run.azureRunId !== undefined) links.push({ kind: 'build', buildId: run.azureRunId, label: `${snapshot.pipelines.find((each) => each.id === run.pipelineId)?.name ?? ''} ${run.number ?? ''}`.trim() });
  }
  for (const pr of pullRequestsOfTask(snapshot, task)) {
    const repository = snapshot.repositories.find((each) => each.name === pr.repository || each.id === pr.repository);
    if (repository?.azureProject) links.push({ kind: 'pr', repository: repository.name, project: repository.azureProject, id: pr.id });
  }
  const seen = new Set<string>();
  return links.filter((link) => {
    const key = artifactKey(link);
    if (seen.has(key) || sent.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, ARTIFACT_LINKS_MAX);
}

/* --------------------------------------------------------- fechar o card */

/** O que o "Fechar o card" pode mandar, de uma vez, para "Para aprovar". */
export type CloseStep = 'summary' | 'done' | 'links' | 'tell';

export interface CloseFacts {
  hours: number;
  estimate?: number;
  leadHours?: number;
  aiCost?: number;
  prs: number;
  runs: number;
  sessions: number;
  release?: string;
  liveAt?: string;
}

const spent = (task: Task): number => Object.values(task.aiSpend?.byKind ?? {}).reduce((sum, line) => sum + (line?.credits ?? 0), 0);

/** Os números que o resumo final leva. */
export function closeFacts(task: Task, snapshot: TrailView, now: Date): CloseFacts {
  const trail = buildTrail(task, snapshot, now);
  const live = liveAtOf(snapshot, task);
  const release = releasesOfTask(snapshot, task.id).find((each) => each.status === 'live');
  return {
    hours: (task.hours?.sent ?? []).reduce((sum, entry) => sum + entry.hours, 0),
    ...(task.card?.estimate ? { estimate: task.card.estimate } : {}),
    ...(trail.leadHours !== undefined ? { leadHours: trail.leadHours } : {}),
    ...(spent(task) > 0 ? { aiCost: spent(task) } : {}),
    prs: pullRequestsOfTask(snapshot, task).length,
    runs: runsOfTask(snapshot, task.id).length,
    sessions: sessionsOfTask(snapshot.codeSessions, task).length,
    ...(release ? { release: release.name } : {}),
    ...(live ? { liveAt: live.at } : {}),
  };
}

/* ------------------------------------------------------ conferir produção */

/** Por quanto tempo o Maestro olha produção depois da Subida. */
export const PROD_CHECK_HOURS = 24;

export interface ProdCheck {
  from: string;
  until: string;
  status: 'watching' | 'clean' | 'errors';
  /** Os erros em produção que apareceram na janela, no sistema da Subida. */
  incidentIds: string[];
  /** Quando o comentário "sem erro novo" foi para "Para aprovar". */
  proposedAt?: string;
}

/** Como fica a conferência de uma Subida no ar, com os erros vistos até agora. */
export function nextProdCheck(release: Release, snapshot: Pick<Snapshot, 'incidents' | 'tasks'>, now: Date): ProdCheck | null {
  if (release.status !== 'live') return null;
  const from = release.prodCheck?.from ?? release.updatedAt ?? now.toISOString();
  const until = release.prodCheck?.until ?? new Date(Date.parse(from) + PROD_CHECK_HOURS * 3_600_000).toISOString();
  const systems = new Set(snapshot.tasks.filter((task) => release.taskIds.includes(task.id)).map((task) => task.systemId).filter(Boolean));
  const incidentIds = (snapshot.incidents ?? [])
    .filter((incident) => incident.status !== 'ignored' && (incident.cause?.releaseId === release.id || (incident.systemId !== undefined && systems.has(incident.systemId) && incident.detectedAt >= from && incident.detectedAt <= until)))
    .map((incident) => incident.id);
  const ended = now.toISOString() >= until;
  const status: ProdCheck['status'] = incidentIds.length > 0 ? 'errors' : ended ? 'clean' : 'watching';
  return { from, until, status, incidentIds, ...(release.prodCheck?.proposedAt ? { proposedAt: release.prodCheck.proposedAt } : {}) };
}

/* --------------------------------------------------- pacote H/N e chamado */

/** O número ou o link que a pessoa colou num passo (pacote H/N, chamado do SRE). */
export interface StepRef {
  text: string;
  url?: string;
  /** Quando o número é de um card do Azure: o Maestro acompanha o estado dele. */
  cardId?: number;
  state?: string;
  /** O card do pacote ou do chamado já foi resolvido. */
  closed?: boolean;
  at: string;
}

/** Lê o que a pessoa colou: um link (do Azure, com o número do card), "#1234" ou um texto curto. */
export function readStepRef(raw: string, at: string): StepRef | null {
  const text = raw.trim().slice(0, 300);
  if (!text) return null;
  const url = /^https?:\/\/\S+$/i.test(text) ? text : undefined;
  const fromUrl = url ? /(?:_workitems\/edit|workitems)\/(\d{2,7})/i.exec(url)?.[1] : undefined;
  const fromText = /(?:^|\s)#(\d{2,7})\b/.exec(text)?.[1] ?? (/^\d{2,7}$/.test(text) ? text : undefined);
  const card = Number(fromUrl ?? fromText);
  return { text, ...(url ? { url } : {}), ...(Number.isInteger(card) && card > 0 ? { cardId: card } : {}), at };
}

/* ------------------------------------------------------- número no commit */

/** A mensagem de commit começa com o número do card ("#4521 ..."), como o Azure liga sozinho. */
export function withCardRef(message: string, cardId: number | undefined): string {
  if (cardId === undefined) return message;
  const [first = '', ...rest] = message.split('\n');
  if (new RegExp(`(?:AB)?#${cardId}\\b`).test(first)) return message;
  return [`#${cardId} ${first.replace(/^#\d+\s*/, '')}`.trimEnd(), ...rest].join('\n');
}

/** Os commits da tarefa que não citam o card (para a tela dizer quantos ficam fora do card no Azure). */
export const commitsWithoutCard = (commits: ReadonlyArray<{ subject: string }>, cardId: number | undefined): number =>
  cardId === undefined ? 0 : commits.filter((commit) => !cardRefs(commit.subject).includes(cardId)).length;

/** Um pedido "Para aprovar" de comentar no card (o resumo final, o pacote, a conferência). */
export const commentDraft = (taskId: string, text: string): ChatRequestDraft => ({ kind: 'card-comment', taskId, text });
