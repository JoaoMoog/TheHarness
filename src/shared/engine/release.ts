import type { HarnessApi, Snapshot } from '../api';
import type { PipelineRun, Promotion, Release, ReleaseBranch, ReleaseConsent, RepositoryDef } from '../domain';
import { projectOfCard } from '../rules/cards';
import { stageForEnvironment, stagesToSkipFor } from '../rules/pipeline';
import { RELEASE_CANCELABLE, RELEASE_GRACE_MS, RELEASE_RESCHEDULABLE, consentCommentText, releaseCandidates, releaseName } from '../rules/release';
import { variableValue } from '../rules/variables';
import { changeTask } from '../state/connected';
import type { ChangeContext } from '../state/transitions';
import { t } from '../textos';
import { NotAvailableError } from './services';
import type { AzureService, Services } from './services';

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

export type ReleaseActions = Pick<HarnessApi, 'recordConsent' | 'createRelease' | 'cancelRelease' | 'rescheduleRelease'> & {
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
    for (const { repository, tasks } of plans) {
      if (disposed) return;
      const prod = repository.environmentBranches.prod;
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
        const branch: ReleaseBranch = { repository: repository.name, branch: release.name, base: prod, picked: built.picked, leftOut: built.leftOut };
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

    const tasks = release.taskIds.flatMap((taskId) => snapshot.tasks.filter((task) => task.id === taskId));
    const cards = tasks.flatMap((task) => (task.cardId === undefined ? [] : [task.cardId]));
    // Agendada para depois: o pull request abre agora, mas só junta sozinho na hora marcada.
    const scheduledFor = releaseOf(id)?.scheduledFor;
    const waits = scheduledFor !== undefined && new Date(scheduledFor).getTime() > new Date(host.context().now).getTime();
    try {
      for (const branch of toOpen) {
        const repository = snapshot.repositories.find((candidate) => candidate.name === branch.repository)!;
        const pr = await azure.createPullRequest(org, repository.azureProject, repository.name, {
          source: release.name,
          target: branch.base,
          title: t.releaseWork.prTitle(release.name),
          description: t.releaseWork.prDescription(tasks.map((task) => task.title), branch.leftOut.length, waits ? scheduledFor : undefined),
          workItemIds: cards,
          autoComplete: !waits,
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
      return;
    }
    const opened = setRelease(id, { status: 'pr-open', branches: [...branches] });
    if (opened) setProd(opened, { status: 'pr-open', scheduledFor: undefined, problem: undefined, pullRequests }, t.releaseWork.history.prOpen(release.name));
  }

  /** A hora chegou: o "juntar sozinho" de cada pull request da Subida. Juntado, a conferida segue como numa Subida de agora. */
  async function letItMerge(id: string): Promise<void> {
    const armed = releaseOf(id);
    if (!armed) return;
    const { org, azure } = needAzure('setAutoComplete');
    const projectOf = (repository: string): string => read().repositories.find((each) => each.name === repository)?.azureProject ?? '';
    for (const branch of armed.branches) {
      const pr = branch.pullRequest;
      if (!pr || pr.done) continue;
      const status = azure.pullRequestStatus ? await azure.pullRequestStatus(org, projectOf(branch.repository), branch.repository, pr.id) : 'active';
      if (status === 'abandoned') return fail(id, t.promotionWork.abandoned);
      // Alguém já juntou à mão: a pipeline espera a hora marcada, que é agora.
      if (status === 'active') await azure.setAutoComplete(org, projectOf(branch.repository), branch.repository, pr.id);
    }
    const opened = setRelease(id, { status: 'pr-open', problem: undefined });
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

  /** Os pull requests entraram: a pipeline de cada repositório roda o fluxo todo até produção. */
  async function startPipelines(release: Release): Promise<void> {
    const { org, azure } = needAzure('runPipeline');
    const snapshot = read();
    const runIds: string[] = [];
    const without: string[] = [];
    for (const branch of release.branches.filter((each) => each.pullRequest)) {
      const repository = snapshot.repositories.find((candidate) => candidate.name === branch.repository);
      const pipeline = repository ? snapshot.pipelines.find((candidate) => candidate.repositoryId === repository.id && candidate.azureId !== undefined) : undefined;
      const deploy = pipeline ? stageForEnvironment(pipeline, 'prod') : undefined;
      const skip = pipeline ? stagesToSkipFor(pipeline, 'prod', { skipOtherDeploys: true }) : null;
      if (!pipeline || !deploy || !skip) {
        without.push(branch.repository);
        continue;
      }
      const run = await azure.runPipeline(org, pipeline.azureProject, pipeline.azureId!, { branch: branch.base, stagesToSkip: skip });
      const id = `azr-${run.id}`;
      runIds.push(id);
      const started: PipelineRun = {
        id,
        pipelineId: pipeline.id,
        branch: branch.base,
        upToStageId: deploy.id,
        startedAt: host.context().now,
        startedBy: t.promotionWork.startedBy,
        status: 'running',
        stages: Object.fromEntries(pipeline.stages.map((stage) => [stage.id, skip.includes(stage.technicalName) ? 'skipped' : 'waiting'] as const)),
        // A execução fica com a primeira tarefa: a conferida das subidas comuns não a pega duas vezes.
        taskId: release.taskIds[0],
        azureRunId: run.id,
        url: run.url,
      };
      write({ ...read(), runs: [started, ...read().runs.filter((each) => each.id !== id)] });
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
        const late = release.scheduledFor !== undefined && now > new Date(release.scheduledFor).getTime() + RELEASE_GRACE_MS;
        const due = release.scheduledFor === undefined || now >= new Date(release.scheduledFor).getTime();
        if (release.status === 'scheduled') {
          // Ainda não montada (o app fechou no meio, ou veio de antes): monta agora, se ainda dá tempo.
          if (late) miss(id);
          else await startBuild(id);
        } else if (release.status === 'armed') {
          if (late) miss(id);
          else if (due) await letItMerge(id);
        } else if (release.status === 'pr-open' && azure.pullRequestStatus) {
          const branches = release.branches.map((branch) => ({ ...branch, ...(branch.pullRequest ? { pullRequest: { ...branch.pullRequest } } : {}) }));
          let abandoned = false;
          for (const branch of branches) {
            const pr = branch.pullRequest;
            if (!pr || pr.done) continue;
            const project = read().repositories.find((repository) => repository.name === branch.repository)?.azureProject ?? '';
            const status = await azure.pullRequestStatus(org, project, branch.repository, pr.id);
            if (status === 'completed') pr.done = true;
            if (status === 'abandoned') abandoned = true;
          }
          if (abandoned) {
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
              for (const taskId of live.taskIds) next = changeTask(next, taskId, (task) => ({ ...task, stage: 'done' }));
              write(next);
            }
          }
        }
      } catch {
        // Uma conferida que não deu (rede, Azure fora) espera a próxima.
      }
    }
  }

  return {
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

    async createRelease({ taskIds, scheduledFor }) {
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
      if (scheduledFor !== undefined && !(new Date(scheduledFor).getTime() > new Date(now).getTime())) throw new Error('A release can only be scheduled for later.');
      const taken = new Set((snapshot.releases ?? []).map((release) => release.name));
      const base = releaseName(new Date(scheduledFor ?? now));
      let name = base;
      for (let n = 2; taken.has(name); n += 1) name = `${base}-${n}`;
      const release: Release = {
        id: `rel-${new Date(now).getTime().toString(36)}-${(snapshot.releases ?? []).length + 1}`,
        name,
        createdAt: now,
        ...(scheduledFor ? { scheduledFor } : {}),
        status: scheduledFor ? 'scheduled' : 'preparing',
        taskIds: chosen,
        branches: [],
      };
      write({ ...read(), releases: [release, ...(read().releases ?? [])] });
      setProd(
        release,
        { status: 'scheduled', ...(scheduledFor ? { scheduledFor } : { scheduledFor: undefined }), problem: undefined, pullRequests: undefined, runIds: undefined },
        scheduledFor ? t.releaseWork.history.scheduled(name) : t.releaseWork.history.started(name),
      );
      // Agendada ou não, a branch é montada já: um conflito aparece agora, com gente olhando.
      void startBuild(release.id);
      return release;
    },

    async cancelRelease(releaseId) {
      const release = releaseOf(releaseId);
      if (!release) throw new Error(`Unknown release "${releaseId}".`);
      if (!RELEASE_CANCELABLE.includes(release.status)) throw new Error(`Release "${releaseId}" cannot be canceled now (${release.status}).`);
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

    async rescheduleRelease({ releaseId, scheduledFor }) {
      const release = releaseOf(releaseId);
      if (!release) throw new Error(`Unknown release "${releaseId}".`);
      if (!RELEASE_RESCHEDULABLE.includes(release.status)) throw new Error(`Release "${releaseId}" cannot be rescheduled now (${release.status}).`);
      const now = host.context().now;
      if (scheduledFor !== undefined && !(new Date(scheduledFor).getTime() > new Date(now).getTime())) throw new Error('A release can only be scheduled for later.');
      const built = release.branches.some((branch) => branch.pullRequest);
      if (scheduledFor !== undefined) {
        const moved = setRelease(releaseId, { scheduledFor, status: built ? 'armed' : 'scheduled', problem: undefined });
        if (moved) setProd(moved, { status: 'scheduled', scheduledFor, problem: undefined }, t.releaseWork.history.rescheduled(moved.name));
        if (!built) void startBuild(releaseId);
        return;
      }
      // Agora: sem hora marcada, ela segue como uma Subida de agora.
      const moved = setRelease(releaseId, { scheduledFor: undefined, problem: undefined });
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

function said(error: unknown): string {
  return String((error as Error)?.message ?? error).slice(0, 300);
}

