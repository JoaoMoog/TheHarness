import { readPremortem } from '../../domain/delivery/premortem';
import { readRunbook, reflow, runbookStaged, stepReady, validRunbook } from '../../domain/delivery/runbook';
import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { Pipeline, PipelineRun, Promotion, Release, ReleaseBranch, ReleaseConsent, ReleaseNotes, ReleaseRollback, ReleaseSchedulerRun, RepositoryDef, Task } from '../../domain/model';
import { mainSuspect } from '../../domain/delivery/diagnosis';
import { productionBranch } from '../../domain/delivery/team';
import { aiTarget, modelFor } from '../../domain/ai/ai-provider';
import { withSpendSplit } from '../../domain/tasks/cost';
import { NOTES_COMMITS_PER_TASK, plainNotesTexts, readReleaseNotesAnswer } from '../../domain/delivery/release-notes';
import { aiOf } from '../ai/ai';
import type { SchedulerPlan } from '../../domain/delivery/scheduler';
import { SCHEDULER_MAX_DAYS, delayMinutes, encodePlan, schedulerOutcome } from '../../domain/delivery/scheduler';
import { dayInZone, freezeReason } from '../../domain/delivery/freeze';
import { freezeRule } from '../../presentation/format/freeze';
import { projectOfCard, releaseEvidenceText } from '../../domain/tasks/cards';
import { stageForEnvironment, stagesToSkipFor } from '../../domain/delivery/pipeline';
import { lastChosenStage, pickFor, pipelineFor, releaseFindings, skipNamesOf } from '../../domain/delivery/release-desk';
import { RELEASE_CANCELABLE, RELEASE_GRACE_MS, RELEASE_RESCHEDULABLE, consentCommentText, hasConsent, releaseCandidates, releaseName } from '../../domain/delivery/release';
import { variableValue } from '../../domain/connections/variables';
import { withBoard } from '../../domain/tasks/board-state';
import { changeTask } from '../../domain/connections/connected-state';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { NotAvailableError } from '../ports';
import { heldScripts, releaseDbScripts } from './db-revert';
import { dbRollbackText, rollbackScripts } from '../../domain/delivery/db-revert';
import type { AzureService, PullRequestInfo, ReleaseNotesInput, Services } from '../ports';

/** Quanto a IA tem para escrever as notas de versão: sem resposta, a Subida segue com a lista das tarefas. */
const NOTES_TIMEOUT_MS = 90_000;

/**
 * A Subida para produção, no Azure DevOps de verdade:
 *
 * 1. O de acordo: o do cliente (a conversa do Teams colada) ou uma
 *    autorização do dev, com a evidência, fica na tarefa e vira um comentário
 *    no card.
 * 2. As tarefas aprovadas, juntas: para cada repositório, uma branch
 *    `release/AAAA-MM-DD-HHmm` sai de produção e recebe só os commits delas
 *    (cherry-pick). O que está em homologação e é de outras tarefas fica de
 *    fora, e a tela diz o quê. Um commit que não entra limpo para tudo.
 * 3. Um pull request da release para produção, ligado aos cards, que se junta
 *    sozinho quando as regras do repositório deixam; juntado, a pipeline roda o
 *    fluxo todo (build e testes) até o deploy em produção, sem os deploys dos
 *    outros ambientes.
 *
 * Uma Subida agendada é montada logo (o conflito aparece na hora, não de
 * madrugada) e o pull request fica aberto sem juntar sozinho, para quem
 * aprova aprovar com calma. Na hora marcada (`tick`), o app liga o "juntar
 * sozinho": ele entra, e a pipeline publica. Se a hora passou com o app
 * fechado há mais de `RELEASE_GRACE_MS`, nada sobe sozinho: a Subida fica
 * perdida e a pessoa escolhe subir agora, outra hora ou cancelar.
 */

export interface ReleaseHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Atualiza uma execução de pipeline com o que o Azure diz (de `promotionActions`). */
  refreshRun(runId: string): Promise<PipelineRun | undefined>;
}

export type ReleaseActions = Pick<MaestroApi, 'recordConsent' | 'createRelease' | 'acceptReleaseGuard' | 'cancelRelease' | 'rescheduleRelease' | 'rollbackRelease'> & {
  /** Uma conferida: Subidas agendadas, pull requests e execuções em andamento. */
  tick(): Promise<void>;
  /** Espera as Subidas que estão sendo montadas agora (para os testes). */
  settled(): Promise<void>;
  dispose(): void;
};

export function releaseActions(host: ReleaseHost): ReleaseActions {
  const { read, write, services } = host;
  const building = new Map<string, Promise<void>>();
  let ticking: Promise<void> | null = null;
  let disposed = false;

  const orgOf = (): string | undefined => variableValue(read().variables, 'AZURE_DEVOPS_ORG');
  function needAzure<K extends keyof AzureService>(what: K): { org: string; azure: AzureService & Required<Pick<AzureService, K>> } {
    const azure = services.azure;
    const org = orgOf();
    if (!azure || !azure[what] || !org) throw new NotAvailableError(String(what));
    return { org, azure: azure as AzureService & Required<Pick<AzureService, K>> };
  }

  const releaseOf = (id: string): Release | undefined => (read().releases ?? []).find((release) => release.id === id);

  /**
   * Um congelamento (dia, janela da semana ou período) recusa a Subida, a não
   * ser que venha o motivo para subir mesmo assim: a exceção fica registrada na
   * Subida, com quem decidiu e a regra que valia.
   */
  function frozen(at: string, override: string | undefined): Release['freezeOverride'] {
    const reason = freezeReason(at, read().settings.releaseFreeze);
    if (!reason) return undefined;
    if (!override?.trim()) throw new FrozenError(dayInZone(at));
    const by = read().connections.find((connection) => connection.id === 'azure')?.account ?? '';
    return { reason: override.trim(), by, at: host.context().now, rule: freezeRule(reason) };
  }

  /**
   * O congelamento pode ter mudado depois de agendar (uma data crítica nova, uma
   * janela da semana). Uma Subida que espera a hora e agora cai num
   * congelamento, sem exceção registrada, não sobe: o agendador no Azure é
   * parado e a pessoa escolhe outro horário, uma exceção ou cancelar.
   */
  async function holdIfFrozen(release: Release): Promise<boolean> {
    if (release.freezeOverride || !release.scheduledFor) return false;
    // Com o agendador no Azure, depois da hora quem sabe o que aconteceu é ele (`followScheduler`).
    if (release.scheduler && new Date(host.context().now).getTime() >= new Date(release.scheduledFor).getTime()) return false;
    const reason = freezeReason(release.scheduledFor, read().settings.releaseFreeze);
    if (!reason) return false;
    await takeBack(release);
    const problem = t.release.freeze.heldNow(freezeRule(reason));
    const held = setRelease(release.id, { status: 'missed', problem });
    if (held) setProd(held, { problem }, t.release.freeze.heldHistory(held.name));
    return true;
  }

  /** Uma hora para agendar: no futuro, e dentro do que o agendador no Azure aguenta. */
  function laterOk(scheduledFor: string): void {
    const ms = new Date(scheduledFor).getTime() - new Date(host.context().now).getTime();
    if (!(ms > 0)) throw new Error('A release can only be scheduled for later.');
    if (ms > SCHEDULER_MAX_DAYS * 86_400_000) throw new Error(`A release can be scheduled at most ${SCHEDULER_MAX_DAYS} days ahead.`);
  }

  function setRelease(id: string, patch: Partial<Release>): Release | undefined {
    const now = host.context().now;
    const snapshot = read();
    const releases = (snapshot.releases ?? []).map((release) => (release.id === id ? { ...release, ...patch, updatedAt: now } : release));
    write({ ...snapshot, releases });
    return releases.find((release) => release.id === id);
  }

  /** O que a tela de cada tarefa mostra em Produção, acompanhando a Subida. */
  function setProd(release: Release, patch: Partial<Promotion>, history?: string): void {
    const now = host.context().now;
    let snapshot = read();
    for (const taskId of release.taskIds) {
      snapshot = changeTask(snapshot, taskId, (task) => ({
        ...task,
        promotions: { ...task.promotions, prod: { ...task.promotions.prod, ...patch, updatedAt: now } },
        ...(history ? { history: [{ at: now, text: history }, ...task.history] } : {}),
      }));
    }
    write(snapshot);
  }

  function fail(id: string, problem: string, status: Release['status'] = 'failed'): void {
    const release = setRelease(id, { status, problem });
    if (release) setProd(release, { status: 'not-started', problem, scheduledFor: undefined }, t.releaseWork.history.failed(release.name));
  }

  /** Os repositórios das tarefas da Subida, e as branches de cada tarefa neles, na ordem da Subida. */
  function plan(snapshot: Snapshot, release: Release): Array<{ repository: RepositoryDef; tasks: Array<{ taskId: string; branch: string }> }> {
    const plans: Array<{ repository: RepositoryDef; tasks: Array<{ taskId: string; branch: string }> }> = [];
    for (const taskId of release.taskIds) {
      const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
      for (const entry of task?.repositories ?? []) {
        const repository = snapshot.repositories.find((candidate) => candidate.id === entry.repositoryId);
        if (!repository || !entry.branch) continue;
        let each = plans.find((candidate) => candidate.repository.id === repository.id);
        if (!each) plans.push((each = { repository, tasks: [] }));
        each.tasks.push({ taskId, branch: entry.branch });
      }
    }
    return plans;
  }

  /**
   * As notas de versão: a IA lê as tarefas e os assuntos dos commits (nunca o
   * código) e escreve o que muda para quem usa. Sem IA, sem resposta a tempo
   * ou com uma resposta que não vale, ficam as tarefas em lista. Montada de
   * novo, uma Subida que já tem as notas da IA não pede outras.
   */
  /** Os pull requests que levaram a tarefa até homologação: os da correção da IA e os das promoções, sem repetir. */
  function taskPullRequests(task: Task): Array<{ repository: string; id: number }> {
    const all = [
      ...(task.fix?.branches ?? []).flatMap((branch) => (branch.pullRequest ? [{ repository: branch.repository, id: branch.pullRequest.id }] : [])),
      ...(['dev', 'hml'] as const).flatMap((env) => (task.promotions[env]?.pullRequests ?? []).map((pr) => ({ repository: pr.repository, id: pr.id }))),
    ];
    return all.filter((pr, index) => all.findIndex((other) => other.repository === pr.repository && other.id === pr.id) === index);
  }

  async function writeNotes(release: Release, tasks: Task[], branches: ReleaseBranch[]): Promise<ReleaseNotes> {
    if (release.notes?.by === 'ai' && release.notes.technical) return release.notes;
    const snapshot = read();
    const input: ReleaseNotesInput = {
      name: release.name,
      tasks: tasks.map((task) => {
        const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
        // Os assuntos dos commits vêm do repositório: só vão de um sistema em que a pessoa deixou a IA ler.
        const commits = system?.aiAllowed === false ? [] : branches.flatMap((branch) => branch.picked.filter((entry) => entry.taskId === task.id).flatMap((entry) => entry.commits.map((commit) => commit.subject)));
        return {
          cardId: task.cardId ?? null,
          title: task.title,
          kind: task.card?.type ?? null,
          summary: task.summary,
          acceptance: task.acceptance,
          system: system?.name ?? null,
          repositories: branches.filter((branch) => branch.picked.some((entry) => entry.taskId === task.id && entry.commits.length > 0)).map((branch) => branch.repository),
          pullRequests: taskPullRequests(task),
          review: task.promotions.hml?.aiReview?.summary ?? task.promotions.dev?.aiReview?.summary ?? null,
          commits: commits.slice(0, NOTES_COMMITS_PER_TASK),
        };
      }),
      model: modelFor(snapshot, 'writer'),
    };
    const plain = (): ReleaseNotes => ({ ...plainNotesTexts(input), by: 'plain', at: host.context().now });
    const ai = aiOf(services, snapshot)?.service;
    if (!ai?.writeReleaseNotes) return plain();
    try {
      const asked = await ai.writeReleaseNotes(input, AbortSignal.timeout(NOTES_TIMEOUT_MS));
      if (asked.credits > 0) {
        const now = read();
        const counted = { ...now, aiUsage: { ...now.aiUsage, used: now.aiUsage.used + Math.ceil(asked.credits) } };
        // As notas são de todas as tarefas da Subida: o gasto é dividido entre elas.
        const at = host.context().now;
        write(withSpendSplit(counted, tasks.map((task) => task.id), { provider: aiTarget(snapshot), kind: 'release-notes', credits: asked.credits, at }));
      }
      const texts = readReleaseNotesAnswer(asked.answer, input);
      return texts ? { ...texts, by: 'ai', at: host.context().now, model: asked.model, credits: asked.credits } : plain();
    } catch {
      return plain();
    }
  }

  async function build(id: string): Promise<void> {
    const release = setRelease(id, { status: 'preparing', problem: undefined });
    if (!release) return;
    const buildRelease = services.repos?.buildRelease;
    if (!buildRelease) return fail(id, t.releaseWork.noGit);
    let org: string;
    let azure: AzureService & Required<Pick<AzureService, 'createPullRequest'>>;
    try {
      ({ org, azure } = needAzure('createPullRequest'));
    } catch {
      return fail(id, t.releaseWork.noAzure);
    }
    const snapshot = read();
    const plans = plan(snapshot, release);
    if (plans.length === 0) return fail(id, t.promotionWork.noBranch);

    const branches: ReleaseBranch[] = [];
    // Montada de novo (o app fechou no meio): sobe só até as pontas guardadas da primeira vez.
    const pinned = new Map(release.branches.flatMap((branch) => branch.picked.flatMap((entry) => (entry.head ? [[`${branch.repository}\n${entry.taskId}`, entry.head] as const] : []))));
    for (const { repository, tasks: planned } of plans) {
      if (disposed) return;
      const tasks = planned.map((task) => {
        const head = pinned.get(`${repository.name}\n${task.taskId}`);
        return head ? { ...task, head } : task;
      });
      // A branch que a pessoa escolheu ao agendar; senão, a de produção (descoberta sozinha, ou a padrão do repositório).
      const prod = release.target || productionBranch(repository);
      if (!prod) return fail(id, t.promotionWork.noEnvironmentBranch(repository.name, t.environment.prod));
      if (!repository.localPath) return fail(id, t.releaseWork.notCloned(repository.name));
      try {
        const built = await buildRelease({
          path: repository.localPath,
          name: release.name,
          prod,
          ...(repository.environmentBranches.hml ? { hml: repository.environmentBranches.hml } : {}),
          base: repository.baseBranch,
          tasks,
        });
        const branch: ReleaseBranch = {
          repository: repository.name,
          branch: release.name,
          base: prod,
          picked: built.picked,
          leftOut: built.leftOut,
          ...(built.commit ? { commit: built.commit } : {}),
        };
        if (built.conflict) {
          branches.push({ ...branch, conflict: built.conflict });
          const title = snapshot.tasks.find((task) => task.id === built.conflict?.taskId)?.title ?? '';
          setRelease(id, { branches: [...branches] });
          return fail(id, t.releaseWork.conflict(title, repository.name, built.conflict.files), 'conflict');
        }
        branches.push(branch);
      } catch (error) {
        return fail(id, said(error));
      }
    }
    setRelease(id, { branches: [...branches] });
    const toOpen = branches.filter((branch) => branch.picked.some((entry) => entry.commits.length > 0));
    if (toOpen.length === 0) return fail(id, t.releaseWork.nothing);

    // A conferência do que vai (Gestão de release, fase 2): um commit que traz a homologação junto, ou de outro
    // card, segura a Subida até a pessoa decidir. As tarefas continuam marcadas; nada abre no Azure.
    const current = releaseOf(id) ?? release;
    const findings = releaseFindings(read(), { taskIds: current.taskIds, branches }, hasConsent);
    const accepted = current.guard?.accepted;
    setRelease(id, { guard: { at: host.context().now, findings, ...(accepted ? { accepted } : {}) } });
    if (findings.length > 0 && !accepted) {
      setRelease(id, { status: 'conflict', problem: t.agendar.guard.held(findings.length) });
      return;
    }

    const tasks = release.taskIds.flatMap((taskId) => snapshot.tasks.filter((task) => task.id === taskId));
    const cards = tasks.flatMap((task) => (task.cardId === undefined ? [] : [task.cardId]));
    const notes = await writeNotes(releaseOf(id) ?? release, tasks, toOpen);
    if (disposed) return;
    setRelease(id, { notes });
    // Agendada para depois: o pull request abre agora, mas só junta sozinho na hora marcada.
    const scheduledFor = releaseOf(id)?.scheduledFor;
    const waits = scheduledFor !== undefined && new Date(scheduledFor).getTime() > new Date(host.context().now).getTime();
    // Script de banco sem o script que desfaz (BANCO_VOLTA em "exigir"): o pull request abre, mas não junta sozinho até ter a volta.
    const missing = await heldScripts(read(), services, { branches: toOpen, dbReverts: releaseOf(id)?.dbReverts }).catch(() => []);
    if (missing.length > 0) setRelease(id, { dbHold: { missing, at: host.context().now } });
    try {
      for (const branch of toOpen) {
        const repository = snapshot.repositories.find((candidate) => candidate.name === branch.repository)!;
        const pr = await azure.createPullRequest(org, repository.azureProject, repository.name, {
          source: release.name,
          target: branch.base,
          title: t.releaseWork.prTitle(release.name),
          description: `${t.releaseWork.prDescription(tasks.map((task) => task.title), branch.leftOut.length, waits ? scheduledFor : undefined, releaseOf(id)?.freezeOverride, branch.commit)}\n\n${t.releaseWork.notesInPr(notes.text, notes.technical, notes.by === 'ai')}`,
          workItemIds: cards,
          // Com o passo a passo, cada repositório junta na hora dele: quem liga o "juntar sozinho" é a conferida.
          autoComplete: !waits && missing.length === 0 && !runbookStaged(release.runbook),
        });
        branch.pullRequest = pr;
      }
    } catch (error) {
      setRelease(id, { branches: [...branches] });
      return fail(id, said(error));
    }
    const pullRequests = toOpen.map((branch) => ({ repository: branch.repository, ...branch.pullRequest! }));
    if (waits) {
      const armed = setRelease(id, { status: 'armed', branches: [...branches] });
      if (armed) setProd(armed, { status: 'scheduled', scheduledFor, problem: undefined, pullRequests }, t.releaseWork.history.armed(release.name));
      // O agendador no Azure sobe tudo de uma vez: um passo a passo em etapas fica com o app.
      if (!runbookStaged(release.runbook)) await handOver(id);
      return;
    }
    const opened = setRelease(id, { status: 'pr-open', branches: [...branches] });
    if (opened) setProd(opened, { status: 'pr-open', scheduledFor: undefined, problem: undefined, pullRequests }, t.releaseWork.history.prOpen(release.name));
  }

  /** Como está um pull request, com os commits quando o Azure diz. */
  async function prInfo(org: string, azure: AzureService, project: string, repository: string, id: number): Promise<PullRequestInfo> {
    if (azure.pullRequestInfo) return azure.pullRequestInfo(org, project, repository, id);
    return { status: azure.pullRequestStatus ? await azure.pullRequestStatus(org, project, repository, id) : 'active' };
  }

  /** A branch de release não está mais no commit guardado: alguém mudou depois de agendar. */
  const movedFrom = (branch: ReleaseBranch, info: PullRequestInfo): boolean =>
    info.status === 'active' && branch.commit !== undefined && info.sourceCommit !== undefined && info.sourceCommit.toLowerCase() !== branch.commit.toLowerCase();

  /** Nada sobe: o que está na branch não é o que foi guardado. O "juntar sozinho" sai, se estava ligado. */
  async function refuseMoved(id: string, branch: ReleaseBranch, info: PullRequestInfo, org: string, azure: AzureService, project: string): Promise<void> {
    if (branch.pullRequest && azure.clearAutoComplete) await azure.clearAutoComplete(org, project, branch.repository, branch.pullRequest.id).catch(() => undefined);
    fail(id, t.releaseWork.moved(branch.branch, branch.repository, branch.commit ?? '', info.sourceCommit ?? ''));
  }

  /** A hora chegou: o "juntar sozinho" de cada pull request da Subida. Juntado, a conferida segue como numa Subida de agora. */
  async function letItMerge(id: string): Promise<void> {
    const armed = releaseOf(id);
    if (!armed) return;
    const { org, azure } = needAzure('setAutoComplete');
    const projectOf = (repository: string): string => read().repositories.find((each) => each.name === repository)?.azureProject ?? '';
    // Primeiro confere todos: a branch de cada repositório tem de estar no commit guardado, senão nenhum sobe.
    const states: Array<{ branch: ReleaseBranch; info: PullRequestInfo }> = [];
    for (const branch of armed.branches) {
      const pr = branch.pullRequest;
      if (!pr || pr.done) continue;
      const info = await prInfo(org, azure, projectOf(branch.repository), branch.repository, pr.id);
      if (info.status === 'abandoned') return fail(id, t.promotionWork.abandoned);
      if (movedFrom(branch, info)) return refuseMoved(id, branch, info, org, azure, projectOf(branch.repository));
      states.push({ branch, info });
    }
    // Falta a volta de um script de banco (BANCO_VOLTA em "exigir"): o pull request espera por ela.
    const held = Boolean(armed.dbHold?.missing.length);
    const staged = runbookStaged(armed.runbook);
    const branches = armed.branches.map((branch) => ({ ...branch, ...(branch.pullRequest ? { pullRequest: { ...branch.pullRequest } } : {}) }));
    for (const { branch, info } of states) {
      // Com o passo a passo, só o repositório cuja vez chegou; os outros esperam a conferida.
      if (staged && !repoReady(armed, branch.repository)) continue;
      // Alguém já juntou à mão: a pipeline espera a hora marcada, que é agora.
      if (info.status === 'active' && !held) {
        await azure.setAutoComplete(org, projectOf(branch.repository), branch.repository, branch.pullRequest!.id);
        const mine = branches.find((each) => each.repository === branch.repository)?.pullRequest;
        if (mine) mine.armed = true;
      }
    }
    const opened = setRelease(id, { status: 'pr-open', problem: undefined, branches });
    if (opened) {
      const pullRequests = opened.branches.flatMap((branch) => (branch.pullRequest ? [{ repository: branch.repository, ...branch.pullRequest }] : []));
      setProd(opened, { status: 'pr-open', scheduledFor: undefined, problem: undefined, pullRequests }, t.releaseWork.history.released(opened.name));
    }
  }

  /** A hora passou sem o app: nada sobe sozinho fora da hora. */
  function miss(id: string): void {
    const missed = setRelease(id, { status: 'missed', problem: t.releaseWork.missed });
    if (missed) setProd(missed, { problem: t.releaseWork.missed }, t.releaseWork.history.missed(missed.name));
  }

  function startBuild(id: string): Promise<void> {
    const running = building.get(id);
    if (running) return running;
    const started = build(id)
      .catch((error) => fail(id, said(error)))
      .finally(() => building.delete(id));
    building.set(id, started);
    return started;
  }

  /** A pipeline de produção de cada repositório da Subida, e os repositórios sem uma. */
  function prodPipelines(release: Release): { each: Array<{ branch: ReleaseBranch; pipeline: Pipeline; deployId: string; skip: string[] }>; without: string[] } {
    const snapshot = read();
    const each: Array<{ branch: ReleaseBranch; pipeline: Pipeline; deployId: string; skip: string[] }> = [];
    const without: string[] = [];
    for (const branch of release.branches.filter((candidate) => candidate.pullRequest)) {
      const repository = snapshot.repositories.find((candidate) => candidate.name === branch.repository);
      const pipeline = repository ? pipelineFor(snapshot.pipelines.filter((candidate) => candidate.azureId !== undefined), repository.id, release.pipelines) : undefined;
      const pick = pipeline ? pickFor(release.pipelines, pipeline) : undefined;
      const deploy = pipeline ? (pick ? lastChosenStage(pipeline, pick) : stageForEnvironment(pipeline, 'prod')) : undefined;
      const skip = pipeline ? (pick ? skipNamesOf(pipeline, pick) : stagesToSkipFor(pipeline, 'prod', { skipOtherDeploys: true })) : null;
      if (!pipeline || !deploy || !skip) without.push(branch.repository);
      else each.push({ branch, pipeline, deployId: deploy.id, skip });
    }
    return { each, without };
  }

  /** As execuções que começaram (pelo app ou pelo agendador) ficam com a Subida, e ela passa a publicar. */
  function recordRuns(release: Release, started: Array<{ pipeline: Pipeline; branch: string; deployId: string; skip: string[]; runId: number; url: string }>, without: string[]): void {
    const runIds: string[] = [];
    for (const each of started) {
      const id = `azr-${each.runId}`;
      runIds.push(id);
      const run: PipelineRun = {
        id,
        pipelineId: each.pipeline.id,
        branch: each.branch,
        upToStageId: each.deployId,
        startedAt: host.context().now,
        startedBy: t.promotionWork.startedBy,
        status: 'running',
        stages: Object.fromEntries(each.pipeline.stages.map((stage) => [stage.id, each.skip.includes(stage.technicalName) ? 'skipped' : 'waiting'] as const)),
        // A execução fica com a primeira tarefa: a conferida das subidas comuns não a pega duas vezes.
        taskId: release.taskIds[0],
        azureRunId: each.runId,
        url: each.url,
      };
      write({ ...read(), runs: [run, ...read().runs.filter((candidate) => candidate.id !== id)] });
    }
    const where = t.environment.prod;
    if (runIds.length === 0) {
      const problem = t.promotionWork.noPipeline(without.join(', '), where);
      const waiting = setRelease(release.id, { status: 'waiting-pipeline', problem });
      if (waiting) setProd(waiting, { status: 'waiting-pipeline', problem });
      return;
    }
    const problem = without.length > 0 ? t.promotionWork.noPipeline(without.join(', '), where) : undefined;
    const running = setRelease(release.id, { status: 'pipeline-running', runIds, problem });
    if (running) setProd(running, { status: 'pipeline-running', runIds, problem }, t.promotionWork.history.pipelineStarted(where));
  }

  /** Os pull requests entraram: a pipeline de cada repositório roda o fluxo todo até produção. */
  async function startPipelines(release: Release): Promise<void> {
    const { org, azure } = needAzure('runPipeline');
    const { each, without } = prodPipelines(release);
    const started = [];
    for (const { branch, pipeline, deployId, skip } of each) {
      // Roda no commit que o pull request criou em produção: é ele que sobe, mesmo que produção receba outro depois.
      const commit = branch.pullRequest?.mergeCommit;
      const run = await azure.runPipeline(org, pipeline.azureProject, pipeline.azureId!, { branch: branch.base, stagesToSkip: skip, ...(commit ? { commit } : {}) });
      started.push({ pipeline, branch: branch.base, deployId, skip, runId: run.id, url: run.url });
    }
    recordRuns(release, started, without);
  }

  /* ------------------------------------------------ o agendador no Azure */

  const projectOfRepository = (repository: string): string => read().repositories.find((each) => each.name === repository)?.azureProject ?? '';

  /**
   * Entrega a Subida ao agendador no Azure DevOps: ele espera a hora num job
   * sem agente e sobe sem o app. Sem ele (desligado, sem permissão), a Subida
   * fica com o app, que precisa estar aberto na hora; o motivo fica escrito.
   */
  async function handOver(id: string): Promise<void> {
    const release = releaseOf(id);
    if (!release?.scheduledFor) return;
    const settings = read().settings.releaseScheduler;
    if (!settings?.enabled) return;
    const azure = services.azure;
    const org = orgOf();
    if (!azure?.ensureScheduler || !azure.queueScheduler || !org) return;
    const { each, without } = prodPipelines(release);
    const project = settings.project.trim() || projectOfRepository(release.branches.find((branch) => branch.pullRequest)?.repository ?? '');
    try {
      if (!project) throw new Error(t.releaseWork.schedulerNoProject);
      const { pipelineId } = await azure.ensureScheduler(org, project);
      const open = release.branches.filter((branch) => branch.pullRequest && !branch.pullRequest.done);
      const plan: SchedulerPlan = {
        deadline: new Date(new Date(release.scheduledFor).getTime() + RELEASE_GRACE_MS).toISOString(),
        mergeWaitMinutes: settings.mergeWaitMinutes,
        // Com o commit guardado de cada um: se a branch mudou, o agendador não sobe nada.
        pullRequests: open.map((branch) => ({
          project: projectOfRepository(branch.repository),
          repository: branch.repository,
          id: branch.pullRequest!.id,
          ...(branch.commit ? { commit: branch.commit } : {}),
        })),
        // Cada pipeline roda no commit que o pull request do repositório dela criou em produção.
        pipelines: each.map(({ branch, pipeline, skip }) => {
          const pullRequest = open.findIndex((candidate) => candidate.repository === branch.repository);
          return { project: pipeline.azureProject, id: pipeline.azureId!, branch: branch.base, stagesToSkip: skip, ...(pullRequest >= 0 ? { pullRequest } : {}) };
        }),
      };
      const run = await azure.queueScheduler(org, project, pipelineId, { delayMinutes: delayMinutes(release.scheduledFor, host.context().now), plan: encodePlan(plan), pool: settings.pool.trim() });
      const scheduler: ReleaseSchedulerRun = { project, pipelineId, runId: run.id, url: run.url, pipelines: each.map(({ pipeline }) => pipeline.id) };
      const problem = without.length > 0 ? t.promotionWork.noPipeline(without.join(', '), t.environment.prod) : undefined;
      const handed = setRelease(id, { scheduler, problem });
      if (handed) setProd(handed, {}, t.releaseWork.history.handedOver(handed.name));
    } catch (error) {
      setRelease(id, { scheduler: undefined, problem: t.releaseWork.schedulerFailed(said(error)) });
    }
  }

  /** Para a execução do agendador de uma Subida, quando há uma. */
  async function takeBack(release: Release): Promise<void> {
    const scheduler = release.scheduler;
    const org = orgOf();
    if (!scheduler || !org || !services.azure?.cancelRun) return;
    await services.azure.cancelRun(org, scheduler.project, scheduler.runId).catch(() => undefined);
    setRelease(release.id, { scheduler: undefined });
  }

  /** O que o agendador fez, quando ele terminou. */
  async function followScheduler(release: Release): Promise<void> {
    const scheduler = release.scheduler!;
    const { org, azure } = needAzure('schedulerRun');
    const run = await azure.schedulerRun(org, scheduler.project, scheduler.runId);
    if (run.state === 'waiting') return;
    const outcome = schedulerOutcome(run.tags);
    const branches = release.branches.map((branch) => (branch.pullRequest ? { ...branch, pullRequest: { ...branch.pullRequest, done: true } } : branch));
    if (outcome.kind === 'done' || outcome.kind === 'merged') {
      // O commit que cada pull request criou em produção, para a tela mostrar o que subiu.
      for (const branch of branches) {
        if (!branch.pullRequest || branch.pullRequest.mergeCommit) continue;
        const info = await prInfo(org, azure, projectOfRepository(branch.repository), branch.repository, branch.pullRequest.id).catch(() => undefined);
        if (info?.mergeCommit) branch.pullRequest.mergeCommit = info.mergeCommit;
      }
      const merged = setRelease(release.id, { branches, scheduledFor: undefined });
      if (!merged) return;
      setProd(merged, {}, t.promotionWork.history.merged(t.environment.prod));
      const { each, without } = prodPipelines(merged);
      const started = scheduler.pipelines.flatMap((pipelineId, index) => {
        const found = each.find((candidate) => candidate.pipeline.id === pipelineId);
        const runId = outcome.runs.get(index);
        if (!found || runId === undefined) return [];
        return [{ pipeline: found.pipeline, branch: found.branch.base, deployId: found.deployId, skip: found.skip, runId, url: `${scheduler.url.split('/_build/')[0]}/_build/results?buildId=${runId}` }];
      });
      // Juntou, mas uma pipeline não começou: o app a roda (a conferida de "pull request aberto" faz isso).
      if (started.length < scheduler.pipelines.length) {
        const opened = setRelease(release.id, { status: 'pr-open', problem: t.releaseWork.schedulerStopped });
        if (opened) setProd(opened, { status: 'pr-open', scheduledFor: undefined });
        return;
      }
      recordRuns(merged, started, without);
      return;
    }
    if (outcome.kind === 'late' || (outcome.kind === 'unknown' && run.state === 'canceled')) {
      setRelease(release.id, { scheduler: undefined });
      return miss(release.id);
    }
    if (outcome.kind === 'abandoned') return fail(release.id, t.promotionWork.abandoned);
    if (outcome.kind === 'moved') {
      setRelease(release.id, { scheduler: undefined });
      const branch = release.branches.find((candidate) => candidate.pullRequest && candidate.commit) ?? release.branches[0]!;
      return fail(release.id, t.releaseWork.movedOnAzure(branch.branch));
    }
    // Não entrou a tempo (falta aprovação), ou o agendador parou: o "juntar sozinho" já pode estar ligado; o app acompanha daqui.
    const problem = outcome.kind === 'not-merged' ? t.releaseWork.schedulerNotMerged : t.releaseWork.schedulerStopped;
    const opened = setRelease(release.id, { status: 'pr-open', scheduledFor: undefined, problem });
    if (opened) setProd(opened, { status: 'pr-open', scheduledFor: undefined, problem });
  }

  /* ------------------------------------------------------- a reversão */

  /** A provável causa no pull request da reversão, quando o diagnóstico aponta para um commit deste repositório. */
  function suspectLine(release: Release, repository: string): string | undefined {
    const suspect = mainSuspect(release.diagnosis);
    return suspect && suspect.repository === repository ? t.diagnosis.pullRequest(suspect.sha, suspect.subject, t.diagnosis.why(suspect.clues)) : undefined;
  }

  function setRollback(id: string, patch: Partial<ReleaseRollback>, history?: string): void {
    const release = releaseOf(id);
    if (!release?.rollback) return;
    const next = setRelease(id, { rollback: { ...release.rollback, ...patch } });
    if (next && history) {
      const at = host.context().now;
      let snapshot = read();
      for (const taskId of next.taskIds) snapshot = changeTask(snapshot, taskId, (task) => ({ ...task, history: [{ at, text: history }, ...task.history] }));
      write(snapshot);
    }
  }

  /** O pull request da reversão entrou: produção sobe de novo, no commit que ele criou, como a própria Subida subiu. */
  async function followRollback(release: Release, org: string, azure: AzureService): Promise<void> {
    const rollback = release.rollback;
    if (!rollback) return;
    if (rollback.status === 'pr-open') {
      const branches = rollback.branches.map((branch) => ({ ...branch, ...(branch.pullRequest ? { pullRequest: { ...branch.pullRequest } } : {}) }));
      let abandoned = false;
      for (const branch of branches) {
        const pr = branch.pullRequest;
        if (!pr || pr.done) continue;
        const info = await prInfo(org, azure, projectOfRepository(branch.repository), branch.repository, pr.id);
        if (info.status === 'completed') {
          pr.done = true;
          if (info.mergeCommit) pr.mergeCommit = info.mergeCommit;
        }
        if (info.status === 'abandoned') abandoned = true;
      }
      if (abandoned) return setRollback(release.id, { branches, status: 'failed', problem: t.rollback.abandoned }, t.rollback.history.abandoned(release.name));
      if (!branches.every((branch) => !branch.pullRequest || branch.pullRequest.done)) return setRollback(release.id, { branches });
      setRollback(release.id, { branches }, t.rollback.history.merged(release.name));
      const { each } = prodPipelines(release);
      if (!azure.runPipeline || each.length === 0) return setRollback(release.id, { status: 'done' });
      const runIds: string[] = [];
      for (const { branch, pipeline, deployId, skip } of each) {
        const commit = branches.find((candidate) => candidate.repository === branch.repository)?.pullRequest?.mergeCommit;
        const run = await azure.runPipeline(org, pipeline.azureProject, pipeline.azureId!, { branch: branch.base, stagesToSkip: skip, ...(commit ? { commit } : {}) });
        const id = `azr-${run.id}`;
        runIds.push(id);
        const started: PipelineRun = { id, pipelineId: pipeline.id, branch: branch.base, upToStageId: deployId, status: 'running', startedAt: host.context().now, startedBy: t.promotionWork.startedBy, taskId: release.taskIds[0], azureRunId: run.id, stages: Object.fromEntries(pipeline.stages.map((stage) => [stage.id, skip.includes(stage.technicalName) ? 'skipped' : 'waiting'] as const)), url: run.url };
        write({ ...read(), runs: [started, ...read().runs.filter((each) => each.id !== id)] });
      }
      setRollback(release.id, { status: 'pipeline-running', runIds });
    } else if (rollback.status === 'pipeline-running') {
      const runs = await Promise.all((rollback.runIds ?? []).map(host.refreshRun));
      if (runs.some((run) => run?.status === 'failed')) setRollback(release.id, { status: 'failed', problem: t.rollback.pipelineFailed }, t.rollback.history.failed(release.name));
      else if (runs.length > 0 && runs.every((run) => run?.status === 'succeeded')) setRollback(release.id, { status: 'done' }, t.rollback.history.done(release.name));
    }
  }

  /* ------------------------------------------- o passo a passo, na hora */

  /** O passo do repositório pode começar: a hora dele chegou e os de antes terminaram. Sem passo no roteiro, sobe com o primeiro. */
  function repoReady(release: Release, repository: string): boolean {
    const steps = release.runbook?.steps ?? [];
    const index = steps.findIndex((step) => step.kind === 'deploy' && step.repository === repository);
    if (index < 0) return true;
    return stepReady({ ...release, scheduledFor: release.scheduledFor ?? release.createdAt }, index, new Date(host.context().now), read().runs);
  }

  /** Roda a pipeline de produção de um repositório da Subida, no commit que o pull request dele criou. Sem pipeline, nada. */
  async function runOne(release: Release, branch: ReleaseBranch, org: string, azure: AzureService): Promise<string | undefined> {
    if (!azure.runPipeline) return undefined;
    const found = prodPipelines(release).each.find((each) => each.branch.repository === branch.repository);
    if (!found) return undefined;
    const commit = branch.pullRequest?.mergeCommit;
    const run = await azure.runPipeline(org, found.pipeline.azureProject, found.pipeline.azureId!, { branch: branch.base, stagesToSkip: found.skip, ...(commit ? { commit } : {}) });
    const id = `azr-${run.id}`;
    const started: PipelineRun = {
      id,
      pipelineId: found.pipeline.id,
      branch: branch.base,
      upToStageId: found.deployId,
      startedAt: host.context().now,
      startedBy: t.promotionWork.startedBy,
      status: 'running',
      stages: Object.fromEntries(found.pipeline.stages.map((stage) => [stage.id, found.skip.includes(stage.technicalName) ? 'skipped' : 'waiting'] as const)),
      taskId: release.taskIds[0],
      azureRunId: run.id,
      url: run.url,
    };
    write({ ...read(), runs: [started, ...read().runs.filter((each) => each.id !== id)] });
    return id;
  }

  /**
   * A Subida em etapas, pelo passo a passo: a cada conferida, o repositório
   * cuja vez chegou (hora e passos de antes feitos) ganha o "juntar sozinho";
   * o que juntou já roda a pipeline dele; uma pipeline que falha para tudo o
   * que vem depois. Quando todos juntaram, segue como a Subida de sempre.
   */
  async function conduct(release: Release, org: string, azure: AzureService): Promise<void> {
    const id = release.id;
    const branches = release.branches.map((branch) => ({ ...branch, ...(branch.pullRequest ? { pullRequest: { ...branch.pullRequest } } : {}) }));
    for (const branch of branches) if (branch.runId) await host.refreshRun(branch.runId);
    const runs = read().runs;
    const runIds = (): string[] => branches.flatMap((branch) => (branch.runId ? [branch.runId] : []));
    const broken = branches.find((branch) => branch.runId && runs.find((run) => run.id === branch.runId)?.status === 'failed');
    if (broken) {
      const problem = t.runbook.stoppedAfterFailure(broken.repository);
      const failed = setRelease(id, { branches, runIds: runIds(), status: 'pipeline-failed', problem });
      if (failed) setProd(failed, { status: 'pipeline-failed', problem }, t.promotionWork.history.pipelineFailed(t.environment.prod));
      return;
    }
    let abandoned = false;
    let moved: { branch: ReleaseBranch; info: PullRequestInfo; project: string } | undefined;
    for (const branch of branches) {
      const pr = branch.pullRequest;
      if (!pr || pr.done) continue;
      const project = projectOfRepository(branch.repository);
      const info = await prInfo(org, azure, project, branch.repository, pr.id);
      if (info.status === 'completed') {
        pr.done = true;
        if (info.mergeCommit) pr.mergeCommit = info.mergeCommit;
      }
      if (info.status === 'abandoned') abandoned = true;
      if (movedFrom(branch, info)) moved ??= { branch, info, project };
    }
    if (moved) {
      setRelease(id, { branches });
      return refuseMoved(id, moved.branch, moved.info, org, azure, moved.project);
    }
    if (abandoned) {
      setRelease(id, { branches });
      return fail(id, t.promotionWork.abandoned);
    }
    // O que juntou publica já: o próximo repositório espera ele ficar no ar.
    for (const branch of branches) {
      if (branch.pullRequest?.done && !branch.runId) {
        const runId = await runOne(release, branch, org, azure);
        if (runId) branch.runId = runId;
      }
    }
    const view = setRelease(id, { branches, runIds: runIds() }) ?? release;
    const held = Boolean(view.dbHold?.missing.length);
    for (const branch of branches) {
      const pr = branch.pullRequest;
      if (!pr || pr.done || pr.armed || held || !azure.setAutoComplete) continue;
      if (!repoReady(view, branch.repository)) continue;
      await azure.setAutoComplete(org, projectOfRepository(branch.repository), branch.repository, pr.id);
      pr.armed = true;
    }
    const all = branches.every((branch) => !branch.pullRequest || branch.pullRequest.done);
    if (!all) {
      setRelease(id, { branches });
      return;
    }
    const merged = setRelease(id, { branches, runIds: runIds() });
    if (!merged) return;
    setProd(merged, {}, t.promotionWork.history.merged(t.environment.prod));
    if (runIds().length === 0) return recordRuns(merged, [], prodPipelines(merged).without);
    const running = setRelease(id, { status: 'pipeline-running', runIds: runIds() });
    if (running) setProd(running, { status: 'pipeline-running', runIds: runIds() }, t.promotionWork.history.pipelineStarted(t.environment.prod));
  }

  async function checkOnce(): Promise<void> {
    const azure = services.azure;
    const org = orgOf();
    if (!azure || !org) return;
    const now = new Date(host.context().now).getTime();
    for (const { id } of read().releases ?? []) {
      if (disposed) return;
      const release = releaseOf(id);
      if (!release) continue;
      try {
        if (release.rollback && (release.rollback.status === 'pr-open' || release.rollback.status === 'pipeline-running')) await followRollback(release, org, azure);
        const late = release.scheduledFor !== undefined && now > new Date(release.scheduledFor).getTime() + RELEASE_GRACE_MS;
        const due = release.scheduledFor === undefined || now >= new Date(release.scheduledFor).getTime();
        if ((release.status === 'scheduled' || release.status === 'armed') && (await holdIfFrozen(release))) continue;
        if (release.status === 'scheduled') {
          // Ainda não montada (o app fechou no meio, ou veio de antes): monta agora, se ainda dá tempo.
          if (late) miss(id);
          else await startBuild(id);
        } else if (release.status === 'armed' && release.scheduler) {
          // O agendador no Azure cuida da hora; o app só acompanha o que ele fez.
          await followScheduler(release);
        } else if (release.status === 'armed') {
          if (late) miss(id);
          else if (due) await letItMerge(id);
        } else if (release.status === 'pr-open' && runbookStaged(release.runbook) && (azure.pullRequestInfo || azure.pullRequestStatus)) {
          await conduct(release, org, azure);
        } else if (release.status === 'pr-open' && (azure.pullRequestInfo || azure.pullRequestStatus)) {
          const branches = release.branches.map((branch) => ({ ...branch, ...(branch.pullRequest ? { pullRequest: { ...branch.pullRequest } } : {}) }));
          let abandoned = false;
          let moved: { branch: ReleaseBranch; info: PullRequestInfo; project: string } | undefined;
          for (const branch of branches) {
            const pr = branch.pullRequest;
            if (!pr || pr.done) continue;
            const project = projectOfRepository(branch.repository);
            const info = await prInfo(org, azure, project, branch.repository, pr.id);
            if (info.status === 'completed') {
              pr.done = true;
              if (info.mergeCommit) pr.mergeCommit = info.mergeCommit;
            }
            if (info.status === 'abandoned') abandoned = true;
            // Ainda esperando aprovação, e a branch mudou: o "juntar sozinho" sai antes de levar o que não foi guardado.
            if (movedFrom(branch, info)) moved ??= { branch, info, project };
          }
          if (moved) {
            setRelease(id, { branches });
            await refuseMoved(id, moved.branch, moved.info, org, azure, moved.project);
          } else if (abandoned) {
            setRelease(id, { branches });
            fail(id, t.promotionWork.abandoned);
          } else if (branches.every((branch) => !branch.pullRequest || branch.pullRequest.done)) {
            const merged = setRelease(id, { branches });
            if (merged) {
              setProd(merged, {}, t.promotionWork.history.merged(t.environment.prod));
              await startPipelines(merged);
            }
          } else {
            setRelease(id, { branches });
          }
        } else if (release.status === 'pipeline-running') {
          const runs = await Promise.all((release.runIds ?? []).map(host.refreshRun));
          if (runs.some((run) => run?.status === 'failed')) {
            const failed = setRelease(id, { status: 'pipeline-failed' });
            if (failed) setProd(failed, { status: 'pipeline-failed' }, t.promotionWork.history.pipelineFailed(t.environment.prod));
          } else if (runs.length > 0 && runs.every((run) => run?.status === 'succeeded')) {
            const live = setRelease(id, { status: 'live', problem: undefined });
            if (live) {
              setProd(live, { status: 'live', problem: undefined }, t.promotionWork.history.live(t.environment.prod));
              let next = read();
              const moves = next.features.cardsMove;
              for (const taskId of live.taskIds) {
                next = changeTask(next, taskId, (task) => {
                  const done: typeof task = { ...task, stage: 'done' };
                  // Em produção: o card vai para resolvido sozinho, como se a pessoa tivesse concluído.
                  const category = task.card?.category;
                  return moves && task.card && !task.board?.move && category !== 'resolved' && category !== 'completed'
                    ? withBoard(done, (board) => ({ ...board, move: { why: 'done', from: task.card?.state ?? '', at: host.context().now } }))
                    : done;
                });
              }
              write(next);
              await postEvidence(live);
            }
          }
        }
      } catch {
        // Uma conferida que não deu (rede, Azure fora) espera a próxima.
      }
    }
  }

  /** A evidência de que cada tarefa chegou em produção, como comentário no card dela. Um que não der fica no histórico. */
  async function postEvidence(release: Release): Promise<void> {
    const azure = services.azure;
    const org = orgOf();
    if (!azure || !org) return;
    for (const taskId of release.taskIds) {
      const task = read().tasks.find((candidate) => candidate.id === taskId);
      const project = task?.card ? projectOfCard(task.card.url) : undefined;
      if (!task || !project || task.cardId === undefined) continue;
      const text = releaseEvidenceText(
        {
          release: release.name,
          at: host.context().now,
          pullRequests: release.branches.flatMap((branch) =>
            branch.pullRequest && branch.picked.some((entry) => entry.taskId === taskId)
              ? [{ repository: branch.repository, url: branch.pullRequest.url, ...(branch.pullRequest.mergeCommit ? { commit: branch.pullRequest.mergeCommit } : {}) }]
              : [],
          ),
          commits: release.branches.flatMap((branch) => branch.picked.filter((entry) => entry.taskId === taskId).flatMap((entry) => entry.commits.map((commit) => commit.sha))),
          ...(task.consent ? { consent: { by: task.consent.by, kind: task.consent.kind } } : {}),
        },
        t.releaseWork.evidence,
      );
      try {
        await azure.saveComment(org, project, task.cardId, text);
        write(changeTask(read(), taskId, (current) => ({ ...current, history: [{ at: host.context().now, text: t.releaseWork.history.evidence }, ...current.history] })));
      } catch {
        write(changeTask(read(), taskId, (current) => ({ ...current, history: [{ at: host.context().now, text: t.releaseWork.history.evidenceFailed }, ...current.history] })));
      }
    }
  }

  return {
    async rollbackRelease(releaseId) {
      const release = releaseOf(releaseId);
      if (!release) throw new Error(`Unknown release "${releaseId}".`);
      if (release.status !== 'live') throw new Error('Only a release in production can be rolled back.');
      if (release.rollback && release.rollback.status !== 'failed') return;
      const { org, azure } = needAzure('createPullRequest');
      const prepare = services.repos?.prepareRevert?.bind(services.repos);
      if (!prepare) throw new NotAvailableError('rollbackRelease');
      const went = release.branches.filter((branch) => branch.pullRequest?.mergeCommit);
      const at = host.context().now;
      const branches: ReleaseRollback['branches'] = went.map((branch) => ({ repository: branch.repository, branch: `revert/${release.name.replace(/^release\//, '')}`, base: branch.base }));
      // O banco também volta: os scripts que desfazem os da Subida, na ordem contrária. Sem Git para ler, fica só o código.
      const db = await releaseDbScripts(read(), services, release).catch(() => null);
      const scripts = db ? rollbackScripts(db.scripts) : [];
      const database = scripts.length > 0 ? { scripts } : undefined;
      setRelease(releaseId, { rollback: { status: 'preparing', at, branches, ...(database ? { database } : {}) } });
      const dbSection = scripts.length > 0 ? `\n\n${dbRollbackText(scripts)}` : '';
      try {
        if (went.length === 0) throw new Error(t.rollback.nothingToRevert);
        for (const [index, branch] of went.entries()) {
          const repository = read().repositories.find((candidate) => candidate.name === branch.repository);
          if (!repository?.localPath) throw new Error(t.releaseWork.notCloned(branch.repository));
          const target = branches[index]!;
          await prepare({ path: repository.localPath, base: branch.base, commit: branch.pullRequest!.mergeCommit!, branch: target.branch, message: t.rollback.commit(release.name) });
          const tasks = read().tasks.filter((task) => release.taskIds.includes(task.id));
          const pr = await azure.createPullRequest(org, repository.azureProject, repository.name, {
            source: target.branch,
            target: branch.base,
            title: t.rollback.title(release.name),
            description: `${t.rollback.description(release.name, tasks.map((task) => task.title), release.health?.worst === 'bad', suspectLine(release, branch.repository))}${dbSection}`,
            workItemIds: tasks.flatMap((task) => (task.cardId ? [task.cardId] : [])),
            autoComplete: true,
          });
          target.pullRequest = pr;
        }
        setRollback(releaseId, { status: 'pr-open', branches }, t.rollback.history.opened(release.name));
      } catch (error) {
        setRollback(releaseId, { status: 'failed', branches, problem: error instanceof Error ? error.message : String(error) }, t.rollback.history.failed(release.name));
      }
    },

    async recordConsent({ taskId, kind, by, evidence }) {
      if (!by.trim() || !evidence.trim()) throw new Error('A consent needs who gave it and the evidence.');
      const now = host.context().now;
      const before = read().tasks.find((task) => task.id === taskId);
      if (!before) throw new Error(`Unknown task "${taskId}".`);
      const consent: ReleaseConsent = { kind, by: by.trim(), evidence: evidence.trim(), at: now };
      write(
        changeTask(read(), taskId, (task) => ({
          ...task,
          consent,
          ...(kind === 'client' ? { clientValidation: 'approved' as const, clientValidationSince: now } : {}),
          stage: task.stage === 'homologation' ? 'ready' : task.stage,
          history: [{ at: now, text: t.releaseWork.history.consent(kind, consent.by) }, ...task.history],
        })),
      );
      // A evidência vai para o card, como comentário: quem olhar o card vê quem deu o de acordo e o que disse.
      const azure = services.azure;
      const org = orgOf();
      const project = before.card ? projectOfCard(before.card.url) : undefined;
      if (!azure || !org || !project || before.cardId === undefined) return;
      try {
        const commentId = await azure.saveComment(org, project, before.cardId, consentCommentText(consent, t.releaseWork.comment), before.consent?.commentId);
        write(changeTask(read(), taskId, (task) => (task.consent ? { ...task, consent: { ...task.consent, commentId } } : task)));
      } catch {
        write(changeTask(read(), taskId, (task) => ({ ...task, history: [{ at: host.context().now, text: t.releaseWork.history.commentFailed }, ...task.history] })));
      }
    },

    async createRelease({ taskIds, scheduledFor, freezeOverride, target, premortem, runbook, pipelines, emergency }) {
      needAzure('createPullRequest');
      if (!services.repos?.buildRelease) throw new NotAvailableError('buildRelease');
      const snapshot = read();
      const candidates = releaseCandidates(snapshot);
      const chosen = [...new Set(taskIds)];
      if (chosen.length === 0) throw new Error('A release needs at least one task.');
      for (const taskId of chosen) {
        const candidate = candidates.find((each) => each.task.id === taskId);
        if (!candidate || candidate.blocked) throw new Error(`Task "${taskId}" cannot go to production now (${candidate?.blocked ?? 'not in homologation'}).`);
      }
      const now = host.context().now;
      if (scheduledFor !== undefined) laterOk(scheduledFor);
      const override = frozen(scheduledFor ?? now, freezeOverride);
      const taken = new Set((snapshot.releases ?? []).map((release) => release.name));
      const base = releaseName(new Date(scheduledFor ?? now));
      let name = base;
      for (let n = 2; taken.has(name); n += 1) name = `${base}-${n}`;
      const release: Release = {
        id: `rel-${new Date(now).getTime().toString(36)}-${(snapshot.releases ?? []).length + 1}`,
        name,
        createdAt: now,
        ...(scheduledFor ? { scheduledFor } : {}),
        ...(target?.trim() ? { target: target.trim() } : {}),
        status: scheduledFor ? 'scheduled' : 'preparing',
        taskIds: chosen,
        branches: [],
        ...(override ? { freezeOverride: override } : {}),
        ...(pipelines?.length ? { pipelines } : {}),
        ...(emergency?.trim() ? { emergency: { reason: emergency.trim(), at: now } } : {}),
        ...(premortem ? { premortem: readPremortem(premortem) ?? premortem } : {}),
        ...checkedRunbook(runbook, now),
      };
      write({ ...read(), releases: [release, ...(read().releases ?? [])] });
      setProd(
        release,
        { status: 'scheduled', ...(scheduledFor ? { scheduledFor } : { scheduledFor: undefined }), problem: undefined, pullRequests: undefined, runIds: undefined },
        emergency?.trim() ? t.agendar.history.emergency(name, emergency.trim()) : scheduledFor ? t.releaseWork.history.scheduled(name) : t.releaseWork.history.started(name),
      );
      // Agendada ou não, a branch é montada já: um conflito aparece agora, com gente olhando.
      void startBuild(release.id);
      return release;
    },

    async acceptReleaseGuard(releaseId, reason) {
      const release = releaseOf(releaseId);
      if (!release?.guard || !reason.trim()) return;
      const now = host.context().now;
      const kept = setRelease(releaseId, { guard: { ...release.guard, accepted: { at: now, reason: reason.trim() } }, status: 'scheduled', problem: undefined });
      if (kept) setProd(kept, {}, t.agendar.guard.history(kept.name, reason.trim()));
      void startBuild(releaseId);
    },

    async cancelRelease(releaseId) {
      const release = releaseOf(releaseId);
      if (!release) throw new Error(`Unknown release "${releaseId}".`);
      if (!RELEASE_CANCELABLE.includes(release.status)) throw new Error(`Release "${releaseId}" cannot be canceled now (${release.status}).`);
      await takeBack(release);
      const canceled = setRelease(releaseId, { status: 'canceled' });
      if (canceled) setProd(canceled, { status: 'not-started', scheduledFor: undefined, problem: undefined, pullRequests: undefined }, t.releaseWork.history.canceled(release.name));
      // Um pull request que esperava a hora não fica aberto para produção sem dono.
      const azure = services.azure;
      const org = orgOf();
      if (!azure?.abandonPullRequest || !org) return;
      for (const branch of release.branches) {
        const pr = branch.pullRequest;
        if (!pr || pr.done) continue;
        const project = read().repositories.find((repository) => repository.name === branch.repository)?.azureProject ?? '';
        await azure.abandonPullRequest(org, project, branch.repository, pr.id).catch(() => undefined);
      }
    },

    async rescheduleRelease({ releaseId, scheduledFor, freezeOverride }) {
      const release = releaseOf(releaseId);
      if (!release) throw new Error(`Unknown release "${releaseId}".`);
      if (!RELEASE_RESCHEDULABLE.includes(release.status)) throw new Error(`Release "${releaseId}" cannot be rescheduled now (${release.status}).`);
      const now = host.context().now;
      if (scheduledFor !== undefined) laterOk(scheduledFor);
      const override = frozen(scheduledFor ?? now, freezeOverride);
      // A execução que esperava a hora antiga sai; uma nova espera a hora nova.
      await takeBack(release);
      const built = release.branches.some((branch) => branch.pullRequest);
      if (scheduledFor !== undefined) {
        const moved = setRelease(releaseId, { scheduledFor, status: built ? 'armed' : 'scheduled', problem: undefined, freezeOverride: override });
        if (moved) setProd(moved, { status: 'scheduled', scheduledFor, problem: undefined }, t.releaseWork.history.rescheduled(moved.name));
        if (built && !runbookStaged(moved?.runbook)) await handOver(releaseId);
        else if (!built) void startBuild(releaseId);
        return;
      }
      // Agora: sem hora marcada, ela segue como uma Subida de agora.
      const moved = setRelease(releaseId, { scheduledFor: undefined, problem: undefined, freezeOverride: override });
      if (!moved) return;
      if (built) await letItMerge(releaseId);
      else void startBuild(releaseId);
    },

    async tick() {
      if (ticking) return ticking;
      ticking = checkOnce().finally(() => {
        ticking = null;
      });
      return ticking;
    },

    async settled() {
      while (building.size > 0) await Promise.all([...building.values()]);
    },

    dispose() {
      disposed = true;
    },
  };
}

/** O passo a passo conferido pela pessoa, pronto para guardar; um que não vale fica de fora (a Subida sobe tudo de uma vez). */
function checkedRunbook(value: unknown, now: string): { runbook?: Release['runbook'] } {
  const read = readRunbook(value);
  if (!read) return {};
  const steps = reflow(read.steps.map(({ done: _done, ...step }) => step));
  return validRunbook(steps) ? {} : { runbook: { ...read, steps, checkedAt: now } };
}

/** Produção está congelada naquele dia, e ninguém disse por que subir mesmo assim. */
export class FrozenError extends Error {
  constructor(readonly day: string) {
    super(`Production is frozen on ${day}.`);
    this.name = 'FrozenError';
  }
}

function said(error: unknown): string {
  return String((error as Error)?.message ?? error).slice(0, 300);
}

