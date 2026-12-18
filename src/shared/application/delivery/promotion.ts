import type { MaestroApi, PromoteInput, Snapshot } from '../../contracts/api';
import { withLogLeaks } from '../../domain/delivery/log-secrets';
import { reviewerRules } from '../../domain/ai/agent-guides';
import type { EnvironmentId, FixProblem, Pipeline, PipelineRun, PipelineStage, Promotion, PromotionReview, RepositoryDef, Task } from '../../domain/model';
import { aiTarget, modelFor } from '../../domain/ai/ai-provider';
import { withTaskSpend } from '../../domain/tasks/cost';
import type { AiSpendKind } from '../../domain/tasks/cost';
import { fixTitle } from '../../domain/ai/agents';
import { autoPromoteModeOf, readyForHomologation } from '../../domain/delivery/auto-promote';
import { autoModeOf } from '../../domain/ai/autopilot';
import { readFailureAnswer } from '../../domain/delivery/build-failure';
import { SUGGESTED_REVIEWERS, plainPullRequestText, readPullRequestText } from '../../domain/delivery/pr-text';
import type { PullRequestText } from '../../domain/delivery/pr-text';
import { noteLabel, pickNotes, systemSummary } from '../../domain/brain/brain-search';
import { guessEnvironmentBranches, guessStage, stageForEnvironment, stagesSkipped, stagesToSkipFor } from '../../domain/delivery/pipeline';
import { lastChosenStage, pickFor, pipelineFor, skipNamesOf } from '../../domain/delivery/release-desk';
import { reviewComment, reviewHolds, reviewModeOf } from '../../domain/review/pr-review';
import type { ReviewMode } from '../../domain/review/pr-review';
import { variableValue } from '../../domain/connections/variables';
import { withBoard } from '../../domain/tasks/board-state';
import { changeTask } from '../../domain/connections/connected-state';
import * as change from '../../domain/tasks/transitions';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { recordDone } from '../../domain/control/done';
import { t } from '../../presentation/textos';
import { dayAndTime } from '../../presentation/format/dates';
import { noticeForTask } from '../../domain/delivery/homolog-notice';
import { prQuality } from '../../domain/quality/pr-note';
import { doneGateOf } from '../../domain/quality/rules';
import type { HomologNotice } from '../../domain/delivery/homolog-notice';
import { aiOf } from '../ai/ai';
import { allowedOf, checkSecrets, secretAlert, withSecretScan } from '../review/secret-guard';
import { addAlerts } from '../../domain/control/alerts';
import { ConnectError, FixError, NotAvailableError, PrevalidationError, isAbort } from '../ports';
import type { AiService, AzureService, ReviewInput, Services } from '../ports';
import { queueAhead } from '../../domain/delivery/rehearsal';
import { rehearsalActions } from './rehearsal';

/**
 * A subida de uma tarefa pelos ambientes, no Azure DevOps de verdade:
 *
 * - **Desenvolvimento**: um pull request da branch da tarefa para a branch de
 *   dev, que se junta sozinho quando as regras do repositório deixam; juntado,
 *   a pipeline roda só o build e o deploy em dev.
 * - **Homologação**: o mesmo para a branch de homologação; juntado, a pipeline
 *   roda o fluxo todo até o deploy em homologação (testes inclusive).
 * - **Produção** é a Subida (release), com o de acordo do cliente: fica para
 *   ela, não para cá.
 *
 * Antes de um pull request de subida juntar, a IA revisa o que ele muda
 * (`REVISAO_IA`): o pull request abre sem juntar sozinho, a IA lê o diff e o
 * código da branch, o resultado vai como comentário no Azure DevOps, e só
 * então o "juntar sozinho" é ligado. Um problema sério segura o pull request
 * até a pessoa corrigir e pedir de novo, ou mandar subir mesmo assim.
 *
 * Uma subida agendada começa sozinha na hora marcada. O app confere de tempos
 * em tempos os pull requests e as execuções em andamento (`tick`), e cada
 * mudança vai para a tarefa e para a tela.
 */

export interface PromotionHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Quanto tempo a revisão da IA pode levar antes de ser parada. */
  reviewTimeoutMs?: number;
  /** A IA terminou de explicar uma execução que falhou: o agente pode começar a corrigir. */
  failureExplained?(runId: string): void;
}

export type PromotionActions = Pick<MaestroApi, 'promote' | 'runPipeline' | 'savePipelineStages' | 'recordClientValidation' | 'promoteAnyway' | 'reviewPromotionAgain' | 'retryFlakyRun'> & {
  /** Começa a revisão da IA do pull request de uma subida; resolve quando ela termina, de qualquer jeito. */
  beginReview(taskId: string, environment: EnvironmentId): { done: Promise<void> };
  /** Espera as revisões em andamento terminarem. */
  idle(): Promise<void>;
  /** Acha as pipelines dos sistemas e as branches de cada ambiente dos repositórios. */
  findPipelines(): Promise<void>;
  /** Uma conferida: subidas agendadas, pull requests e execuções em andamento. */
  tick(): Promise<void>;
  /** Atualiza uma execução com o que o Azure diz. */
  refreshRun(runId: string): Promise<PipelineRun | undefined>;
  dispose(): void;
};

/** O id de uma execução do Azure no retrato, e de volta. */
const runIdOf = (azureRunId: number): string => `azr-${azureRunId}`;
const azureRunOf = (runId: string): number | null => (/^azr-(\d+)$/.exec(runId) ? Number(runId.slice(4)) : null);

const REVIEW_TIMEOUT_MS = 10 * 60_000;
/** Ler o fim de um log é rápido: mais do que isto, a IA não está respondendo. */
const EXPLAIN_TIMEOUT_MS = 2 * 60_000;
/** Quanto o texto do pull request pode esperar pela IA antes de ir com o texto da própria tarefa. */
const DESCRIBE_TIMEOUT_MS = 90_000;
const DEFAULT_CREDITS = 50;
/** A revisão lê o diff e o código em volta: o teto é o da pré-validação vezes isto. */
const REVIEW_CREDITS_FACTOR = 2;

export function promotionActions(host: PromotionHost): PromotionActions {
  const { read, write, services } = host;
  let ticking: Promise<void> | null = null;
  let disposed = false;
  const reviews = new Map<string, { runId: string; controller: AbortController; done: Promise<void> }>();
  const reviewKey = (taskId: string, environment: EnvironmentId): string => `${taskId}:${environment}`;
  const rehearsals = rehearsalActions({ read, write, context: host.context, services });

  const orgOf = (): string | undefined => variableValue(read().variables, 'AZURE_DEVOPS_ORG');
  function needAzure<K extends keyof AzureService>(what: K): { org: string; azure: AzureService & Required<Pick<AzureService, K>> } {
    const azure = services.azure;
    const org = orgOf();
    if (!azure || !azure[what] || !org) throw new NotAvailableError(String(what));
    return { org, azure: azure as AzureService & Required<Pick<AzureService, K>> };
  }

  function setPromotion(taskId: string, environment: EnvironmentId, patch: Partial<Promotion>, history?: string): void {
    const now = host.context().now;
    write(
      changeTask(read(), taskId, (task) => ({
        ...task,
        promotions: { ...task.promotions, [environment]: { ...task.promotions[environment], ...patch, updatedAt: now } },
        ...(history ? { history: [{ at: now, text: history }, ...task.history] } : {}),
      })),
    );
  }

  /** Os repositórios da tarefa que têm uma branch dela. */
  function taskRepositories(snapshot: Snapshot, task: Task): Array<{ repository: RepositoryDef; branch: string }> {
    return task.repositories.flatMap((entry) => {
      const repository = snapshot.repositories.find((candidate) => candidate.id === entry.repositoryId);
      return repository && entry.branch ? [{ repository, branch: entry.branch }] : [];
    });
  }

  /* ------------------------------------------- avisos de homologação */

  /** O aviso de homologação do time que segura agora a subida desta tarefa, quando não há exceção registrada para ele. */
  function heldBy(taskId: string, at: string = host.context().now): HomologNotice | undefined {
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) return undefined;
    const notice = noticeForTask(snapshot, task, at);
    if (!notice || task.promotions.hml.noticeOverride?.noticeId === notice.id) return undefined;
    return notice;
  }

  /** A subida espera o aviso acabar: fica agendada para o fim dele. */
  function waitForNotice(taskId: string, notice: HomologNotice): void {
    const now = host.context().now;
    setPromotion(taskId, 'hml', { status: 'scheduled', scheduledFor: notice.end, problem: undefined }, t.team.notice.history.waiting(dayAndTime(notice.end, new Date(now)).toLowerCase()));
  }

  /** A pessoa sobe mesmo durante o aviso: o motivo fica na tarefa e vai como comentário no card do aviso, para o time saber. */
  function recordOverride(taskId: string, notice: HomologNotice, reason: string): void {
    const task = read().tasks.find((candidate) => candidate.id === taskId);
    if (!task) return;
    setPromotion(taskId, 'hml', { noticeOverride: { noticeId: notice.id, reason, at: host.context().now } }, t.team.notice.history.overridden(reason));
    const azure = services.azure;
    const org = orgOf();
    const who = read().connections.find((connection) => connection.id === 'azure')?.account || t.team.notice.who;
    if (azure && org) void azure.saveComment(org, notice.project, notice.cardId, t.team.notice.overrideComment(task.title, reason, who)).catch(() => undefined);
  }

  /* --------------------------------------------------------------- subir */

  async function promoteNow(taskId: string, environment: EnvironmentId): Promise<void> {
    const { org, azure } = needAzure('createPullRequest');
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    const where = t.environment[environment];
    const sources = taskRepositories(snapshot, task);
    if (sources.length === 0) {
      setPromotion(taskId, environment, { status: 'not-started', problem: t.promotionWork.noBranch });
      return;
    }
    const missing = sources.find(({ repository }) => !repository.environmentBranches[environment]);
    if (missing) {
      setPromotion(taskId, environment, { status: 'not-started', problem: t.promotionWork.noEnvironmentBranch(missing.repository.name, where) });
      return;
    }

    // Antes do pull request, o que ele leva passa pela procura de segredos: no modo "bloquear", nada abre.
    const check = await checkSecrets(
      services,
      snapshot,
      sources.filter(({ repository }) => repository.localPath).map(({ repository, branch }) => ({ repository: repository.name, path: repository.localPath, branch, base: repository.environmentBranches[environment] })),
      allowedOf(task),
    );
    write(changeTask(read(), taskId, (current) => withSecretScan(current, check, 'pr', host.context().now, environment)));
    if (check.findings.length > 0) write(addAlerts(read(), [secretAlert(task, check, t.app.secrets.where.pr)], host.context()));
    if (check.blocked) {
      setPromotion(taskId, environment, { status: 'not-started', problem: t.app.secrets.prBlocked(check.findings.length) }, t.app.secrets.history.blocked(t.app.secrets.where.pr));
      return;
    }

    // Com a revisão da IA, o pull request abre sem juntar sozinho: ela lê antes.
    const reviewed = reviewerFor(snapshot, task) !== null;
    const pullRequests: NonNullable<Promotion['pullRequests']> = [];
    const suggested = new Set<string>();
    try {
      for (const { repository, branch } of sources) {
        const target = repository.environmentBranches[environment];
        // Para desenvolvimento, o primeiro pull request da tarefa: o texto escrito a partir do que muda, e quem costuma revisar ali.
        const first = environment === 'dev';
        const text = first ? await pullRequestText(task, repository, branch, target, where) : { title: `${fixTitle(task)} → ${where}`, description: t.promotionWork.prDescription(task.title, where) };
        // A qualidade no PR para dev: quem pode ser afetado, PR grande e quanta revisão o risco pede (risco alto: duas pessoas obrigatórias).
        const quality = first ? prQuality(task, snapshot) : { plan: null, note: '' };
        const wanted = quality.plan?.tier === 'light' ? 1 : SUGGESTED_REVIEWERS;
        const usual = first ? ((await azure.usualReviewers?.(org, repository.azureProject, repository.name).catch(() => [])) ?? []) : [];
        // Quem a pessoa pediu (quem conhece um arquivo quente) entra primeiro, quando é um dos revisores do repositório.
        const asked = preferAsked(usual, task.wantedReviewers ?? []);
        const reviewers = asked.slice(0, Math.max(wanted, asked.filter((reviewer) => isAsked(reviewer, task.wantedReviewers ?? [])).length));
        const required = quality.plan?.requiredPeople ?? 0;
        const pr = await azure.createPullRequest(org, repository.azureProject, repository.name, {
          source: branch,
          target,
          title: text.title,
          description: quality.note ? `${text.description}\n\n${quality.note}` : text.description,
          ...(task.cardId ? { workItemId: task.cardId } : {}),
          ...(reviewers.length > 0 ? { reviewers: reviewers.map((reviewer) => reviewer.id) } : {}),
          ...(required > 0 && reviewers.length > 0 ? { requiredReviewers: required } : {}),
          autoComplete: !reviewed,
        });
        for (const reviewer of reviewers) if (reviewer.name) suggested.add(reviewer.name);
        pullRequests.push({ repository: repository.name, ...pr });
      }
    } catch (error) {
      setPromotion(taskId, environment, { status: 'not-started', problem: said(error) }, t.promotionWork.history.failed(where));
      return;
    }
    setPromotion(
      taskId,
      environment,
      {
        status: reviewed ? 'reviewing' : 'pr-open',
        pullRequestId: pullRequests[0]?.id,
        pullRequests,
        scheduledFor: undefined,
        problem: undefined,
        runIds: undefined,
        aiReview: undefined,
      },
      [reviewed ? t.prReview.history.started(where) : t.promotionWork.history.prOpen(where), suggested.size > 0 ? t.promotionWork.history.reviewers([...suggested]) : '']
        .filter(Boolean)
        .join(' '),
    );
    if (reviewed) beginReview(taskId, environment);
  }

  /**
   * O texto do pull request: a IA o escreve a partir da tarefa e do diff, num
   * sistema em que ela pode ler o código; sem ela (ou se não responder a
   * tempo), o que a tarefa já diz.
   */
  async function pullRequestText(task: Task, repository: RepositoryDef, source: string, target: string, where: string): Promise<PullRequestText> {
    const plain = plainPullRequestText(task, where, t.promotionWork.prFooter);
    const snapshot = read();
    const ai = aiOf(services, snapshot)?.service;
    const allowed = snapshot.systems.find((candidate) => candidate.id === task.systemId)?.aiAllowed;
    if (!ai?.describePullRequest || !services.repos?.reviewCheckout || !allowed || !repository.localPath) return plain;
    try {
      const signal = AbortSignal.timeout(DESCRIBE_TIMEOUT_MS);
      const checkout = await services.repos.reviewCheckout({ path: repository.localPath, source, target, signal });
      if (checkout.files.length === 0) return plain;
      const asked = await ai.describePullRequest(
        {
          task: { title: task.title, summary: task.summary, acceptance: task.acceptance, ...(task.cardId ? { cardId: task.cardId } : {}) },
          repository: repository.name,
          environment: where,
          source,
          target,
          files: checkout.files,
          diff: checkout.diff,
          model: modelFor(snapshot, 'writer'),
        },
        signal,
      );
      spend(asked.credits, task.id, 'pull-request', snapshot);
      const text = readPullRequestText(asked.answer, task);
      return text ? { title: text.title, description: `${text.description}\n\n${t.promotionWork.prFooterAi}` } : plain;
    } catch {
      return plain;
    }
  }

  /**
   * Marca o card da tarefa para andar; quem envia é o quadro, uma vez, só se o
   * card ainda estiver como foi lido. Um card que já passou dali fica onde está.
   */
  function cardTo(taskId: string, why: 'homologation'): void {
    const snapshot = read();
    if (!snapshot.features.cardsMove) return;
    write(
      changeTask(snapshot, taskId, (task) => {
        const category = task.card?.category;
        if (!task.card || task.board?.move || category === 'resolved' || category === 'completed') return task;
        return withBoard(task, (board) => ({ ...board, move: { why, from: task.card?.state ?? '', at: host.context().now } }));
      }),
    );
  }

  /* ------------------------------------------------- a revisão da IA */

  /** O que a revisão precisa, ou null quando ela não vai rodar (desligada, sem IA, sem o código neste computador). */
  function reviewerFor(snapshot: Snapshot, task: Task): { ai: AiService; mode: ReviewMode } | null {
    const mode = reviewModeOf(variableValue(snapshot.variables, 'REVISAO_IA'));
    if (mode === 'desligada') return null;
    const ai = aiOf(services, snapshot)?.service;
    if (!ai?.reviewChanges || !services.repos?.reviewCheckout || !services.azure?.setAutoComplete) return null;
    const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
    if (!system?.aiAllowed) return null;
    const sources = taskRepositories(snapshot, task);
    if (sources.length === 0 || sources.some(({ repository }) => !repository.localPath)) return null;
    return { ai, mode };
  }

  function setReview(taskId: string, environment: EnvironmentId, runId: string, patch: Partial<PromotionReview>): void {
    write(
      changeTask(read(), taskId, (task) => {
        const promotion = task.promotions[environment];
        if (promotion.aiReview?.runId !== runId) return task;
        return { ...task, promotions: { ...task.promotions, [environment]: { ...promotion, aiReview: { ...promotion.aiReview, ...patch } } } };
      }),
    );
  }

  const creditsOf = (snapshot: Snapshot): number => (Number(variableValue(snapshot.variables, 'COPILOT_LIMITE_CREDITOS')) || DEFAULT_CREDITS) * REVIEW_CREDITS_FACTOR;

  /** No mês e na conta da tarefa, com a IA a que o pedido foi (a do `snapshot` de quando ele saiu). */
  function spend(credits: number, taskId: string | undefined, kind: AiSpendKind, snapshot: Snapshot): void {
    if (credits <= 0) return;
    const now = read();
    const counted = { ...now, aiUsage: { ...now.aiUsage, used: now.aiUsage.used + Math.ceil(credits) } };
    write(withTaskSpend(counted, taskId, { provider: aiTarget(snapshot), kind, credits, at: host.context().now }));
  }

  function reviewProblem(error: unknown, timedOut: boolean): { problem: FixProblem; detail?: string } {
    if (timedOut) return { problem: 'timeout' };
    if (error instanceof FixError) return { problem: error.kind, ...(error.detail ? { detail: error.detail } : {}) };
    if (error instanceof PrevalidationError) return { problem: error.kind, ...(error.detail ? { detail: error.detail } : {}) };
    if (error instanceof ConnectError && error.kind === 'copilot-policy') return { problem: 'policy' };
    if (error instanceof ConnectError && error.kind === 'offline') return { problem: 'offline' };
    return { problem: 'unexpected', detail: said(error) };
  }

  /** Liga o "juntar sozinho" de cada pull request da subida. Devolve o que deu errado, se deu. */
  async function letMerge(promotion: Promotion): Promise<string | undefined> {
    const azure = services.azure;
    const org = orgOf();
    if (!azure?.setAutoComplete || !org) return undefined;
    const project = (name: string): string => read().repositories.find((repository) => repository.name === name)?.azureProject ?? '';
    let problem: string | undefined;
    for (const pr of promotion.pullRequests ?? []) {
      if (pr.done) continue;
      await azure.setAutoComplete(org, project(pr.repository), pr.repository, pr.id).catch((error: unknown) => {
        problem = said(error);
      });
    }
    return problem;
  }

  /**
   * A revisão: traz as branches, a IA lê o diff e o código, o resultado vira
   * um comentário em cada pull request. Quando a subida está esperando por ela
   * ('reviewing'), ela decide se o pull request junta sozinho.
   */
  function beginReview(taskId: string, environment: EnvironmentId): { done: Promise<void> } {
    const key = reviewKey(taskId, environment);
    reviews.get(key)?.controller.abort();
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    const where = t.environment[environment];
    const decides = task.promotions[environment].status === 'reviewing';
    const reviewer = reviewerFor(snapshot, task);
    const org = orgOf();
    const azure = services.azure;
    const repos = services.repos;
    if (!reviewer || !org || !azure || !repos?.reviewCheckout) {
      // Sem como revisar agora (a IA ou o código saíram): a subida segue sem revisão.
      const done = (async () => {
        if (!decides) return;
        const promotion = read().tasks.find((candidate) => candidate.id === taskId)?.promotions[environment];
        if (!promotion || promotion.status !== 'reviewing') return;
        const problem = await letMerge(promotion);
        setPromotion(taskId, environment, { status: 'pr-open', problem }, t.prReview.history.failed(where));
      })();
      return { done };
    }
    const reviewCheckout = repos.reviewCheckout.bind(repos);
    const context = host.context();
    const runId = context.newId('rv');
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, host.reviewTimeoutMs ?? REVIEW_TIMEOUT_MS);
    const signal = controller.signal;
    const previous = task.promotions[environment].aiReview;
    const pullRequests = task.promotions[environment].pullRequests ?? [];
    const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
    write(
      changeTask(read(), taskId, (current) => ({
        ...current,
        promotions: {
          ...current.promotions,
          [environment]: { ...current.promotions[environment], aiReview: { runId, status: 'running', startedAt: context.now, progress: t.prReview.preparing, findings: [] } },
        },
      })),
    );
    const stillMine = (): boolean => read().tasks.find((candidate) => candidate.id === taskId)?.promotions[environment].aiReview?.runId === runId;
    const projectOf = (name: string): string => read().repositories.find((repository) => repository.name === name)?.azureProject ?? '';

    const done = (async () => {
      // A branch da tarefa e a do ambiente, como estão no servidor agora.
      const inputs: ReviewInput['repositories'] = [];
      for (const pr of pullRequests) {
        const repository = snapshot.repositories.find((candidate) => candidate.name === pr.repository);
        const branch = task.repositories.find((entry) => entry.repositoryId === repository?.id)?.branch;
        if (!repository || !branch) continue;
        const target = repository.environmentBranches[environment];
        const checkout = await reviewCheckout({ path: repository.localPath, source: branch, target, signal });
        inputs.push({ name: repository.name, path: checkout.worktree, branch, target, files: checkout.files, diff: checkout.diff, truncated: checkout.truncated });
      }
      if (inputs.length === 0) throw new PrevalidationError('no-code');
      setReview(taskId, environment, runId, { progress: t.prReview.running, changedFiles: inputs.reduce((total, each) => total + each.files.length, 0) });

      const followUps = snapshot.pending.filter((item) => item.taskId === task.id).map((item) => item.text);
      const summaryNotes = system ? systemSummary(snapshot.brain, system.id) : [];
      const inSummary = new Set(summaryNotes.map((note) => note.id));
      const matching = system
        ? pickNotes(snapshot.brain, {
            systemId: system.id, systemName: system.name,
            repositoryIds: snapshot.repositories.filter((repository) => inputs.some((each) => each.name === repository.name)).map((repository) => repository.id),
            text: [task.title, task.summary, ...task.acceptance, ...followUps].join('\n'),
            exclude: inSummary,
          })
        : [];
      let last = 0;
      const answer = await reviewer.ai.reviewChanges!(
        {
          task: { title: task.title, summary: task.summary, acceptance: task.acceptance, requestedBy: task.requestedBy, followUps },
          ...(system ? { systemName: system.name } : {}),
          environment: where,
          repositories: inputs,
          notes: [...summaryNotes, ...matching].map((note) => ({ id: note.id, text: note.text, label: noteLabel(note), ...(inSummary.has(note.id) ? { summary: true } : {}) })),
          model: modelFor(snapshot, 'code-reviewer'),
          maxCredits: creditsOf(snapshot),
          // As regras do revisor (as da pessoa e as do time que a revisão aprendeu) valem aqui também.
          ...reviewerRules(snapshot.settings),
        },
        (text) => {
          const at = Date.now();
          if (at - last < 700) return;
          last = at;
          setReview(taskId, environment, runId, { progress: text });
        },
        signal,
      );
      if (signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      spend(answer.credits, taskId, 'promotion-review', snapshot);
      if (!stillMine()) return;
      const holds = decides && reviewHolds(answer.verdict, reviewer.mode);
      const result: Partial<PromotionReview> = {
        status: 'done',
        progress: undefined,
        finishedAt: host.context().now,
        verdict: answer.verdict,
        summary: answer.summary,
        findings: answer.findings,
        credits: answer.credits,
        model: answer.model,
      };

      // O comentário de cada pull request; o de uma revisão anterior fica fechado.
      const threads: NonNullable<PromotionReview['threads']> = [];
      let commentProblem: string | undefined;
      if (azure.pullRequestThread) {
        for (const pr of pullRequests) {
          const old = previous?.threads?.find((thread) => thread.repository === pr.repository && thread.pullRequestId === pr.id);
          try {
            const threadId = await azure.pullRequestThread(org, projectOf(pr.repository), pr.repository, pr.id, {
              text: reviewComment({ ...result, findings: answer.findings }, pr.repository, where, holds),
              status: holds ? 'active' : 'closed',
            });
            threads.push({ repository: pr.repository, pullRequestId: pr.id, threadId });
            if (old && old.threadId !== threadId && previous?.status === 'done') {
              await azure
                .pullRequestThread(org, projectOf(pr.repository), pr.repository, pr.id, { threadId: old.threadId, text: t.prReview.replaced, status: 'closed' })
                .catch(() => undefined);
            }
          } catch (error) {
            commentProblem = said(error);
          }
        }
      }
      setReview(taskId, environment, runId, { ...result, threads, ...(commentProblem ? { detail: commentProblem } : {}) });
      if (!decides) return;

      const promotion = read().tasks.find((candidate) => candidate.id === taskId)?.promotions[environment];
      if (!promotion || promotion.status !== 'reviewing') return;
      if (holds) {
        setPromotion(taskId, environment, { status: 'review-blocked' }, t.prReview.history.blocked(where));
        return;
      }
      const problem = await letMerge(promotion);
      setPromotion(
        taskId,
        environment,
        { status: 'pr-open', problem },
        answer.verdict === 'approve' ? t.prReview.history.approved(where) : t.prReview.history.attention(where),
      );
    })()
      .catch(async (error: unknown) => {
        if (error instanceof PrevalidationError) spend(error.credits, taskId, 'promotion-review', snapshot);
        if (!timedOut && (signal.aborted || isAbort(error))) {
          // Parada por uma revisão mais nova, pela pessoa ou pelo pull request que entrou antes: quem parou decide o resto.
          // Com o app fechando, ela fica como estava e recomeça na próxima conferida.
          if (!disposed && stillMine()) setReview(taskId, environment, runId, { status: 'failed', progress: undefined, finishedAt: host.context().now });
          return;
        }
        if (!stillMine()) return;
        setReview(taskId, environment, runId, { status: 'failed', progress: undefined, finishedAt: host.context().now, ...reviewProblem(error, timedOut) });
        if (!decides) return;
        // A revisão não rodou: a subida não fica parada por isso.
        const promotion = read().tasks.find((candidate) => candidate.id === taskId)?.promotions[environment];
        if (!promotion || promotion.status !== 'reviewing') return;
        const problem = await letMerge(promotion);
        setPromotion(taskId, environment, { status: 'pr-open', problem }, t.prReview.history.failed(where));
      })
      .finally(() => {
        clearTimeout(timer);
        if (reviews.get(key)?.runId === runId) reviews.delete(key);
      });
    reviews.set(key, { runId, controller, done });
    return { done };
  }

  /** O pull request entrou: a pipeline de cada repositório roda até o ambiente. */
  async function startPipelines(taskId: string, environment: EnvironmentId): Promise<void> {
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) return;
    const where = t.environment[environment];
    const { org, azure } = needAzure('runPipeline');
    const names = new Set((task.promotions[environment].pullRequests ?? []).map((pr) => pr.repository));
    const repositories = snapshot.repositories.filter((repository) => names.has(repository.name));
    const runIds: string[] = [];
    const without: string[] = [];
    for (const repository of repositories) {
      const picks = task.promotions[environment].pipelines;
      const pipeline = pipelineFor(snapshot.pipelines.filter((candidate) => candidate.azureId !== undefined), repository.id, picks);
      const pick = pipeline ? pickFor(picks, pipeline) : undefined;
      const deploy = pipeline ? (pick ? lastChosenStage(pipeline, pick) : stageForEnvironment(pipeline, environment)) : undefined;
      const skip = pipeline ? (pick ? skipNamesOf(pipeline, pick) : stagesToSkipFor(pipeline, environment, { onlyBuildAndDeploy: environment === 'dev' })) : null;
      if (!pipeline || !deploy || !skip) {
        without.push(repository.name);
        continue;
      }
      try {
        const run = await azure.runPipeline(org, pipeline.azureProject, pipeline.azureId!, { branch: repository.environmentBranches[environment], stagesToSkip: skip });
        const id = runIdOf(run.id);
        runIds.push(id);
        const stages = Object.fromEntries(pipeline.stages.map((stage) => [stage.id, skip.includes(stage.technicalName) ? 'skipped' : 'waiting'] as const));
        const started: PipelineRun = {
          id,
          pipelineId: pipeline.id,
          branch: repository.environmentBranches[environment],
          upToStageId: deploy.id,
          startedAt: host.context().now,
          startedBy: t.promotionWork.startedBy,
          status: 'running',
          stages,
          taskId,
          azureRunId: run.id,
          url: run.url,
        };
        write({ ...read(), runs: [started, ...read().runs.filter((each) => each.id !== id)] });
      } catch (error) {
        setPromotion(taskId, environment, { status: 'pipeline-failed', problem: said(error) }, t.promotionWork.history.pipelineFailed(where));
        return;
      }
    }
    if (runIds.length === 0) {
      setPromotion(taskId, environment, { status: 'waiting-pipeline', problem: t.promotionWork.noPipeline(without.join(', '), where) });
      return;
    }
    setPromotion(
      taskId,
      environment,
      { status: 'pipeline-running', runIds, problem: without.length > 0 ? t.promotionWork.noPipeline(without.join(', '), where) : undefined },
      t.promotionWork.history.pipelineStarted(where),
    );
  }

  /** Como está cada execução: a do retrato é atualizada com o que o Azure diz. */
  async function refreshRun(runId: string): Promise<PipelineRun | undefined> {
    const azureRunId = azureRunOf(runId);
    const azure = services.azure;
    const org = orgOf();
    if (azureRunId === null || !azure?.pipelineRun || !org) return read().runs.find((run) => run.id === runId);
    const known = read().runs.find((run) => run.id === runId);
    const pipeline = read().pipelines.find((candidate) => candidate.id === known?.pipelineId);
    const project = pipeline?.azureProject ?? read().systems[0]?.pipelines.azureProject;
    if (!project) return known;
    const state = await azure.pipelineRun(org, project, azureRunId);
    const stages = { ...(known?.stages ?? {}) };
    for (const stage of pipeline?.stages ?? []) {
      const now = state.stages[stage.technicalName];
      if (now) stages[stage.id] = now;
    }
    const next: PipelineRun = known
      ? { ...known, status: state.status, stages, url: state.url }
      : {
          id: runId,
          pipelineId: '',
          branch: '',
          upToStageId: '',
          startedAt: host.context().now,
          startedBy: t.promotionWork.startedBy,
          status: state.status,
          stages,
          azureRunId,
          url: state.url,
        };
    write({ ...read(), runs: [next, ...read().runs.filter((run) => run.id !== runId)] });
    if (next.status === 'failed' && !next.failure) void explainFailure(runId, org, project, azureRunId);
    return next;
  }

  /* -------------------------------------------- por que o build quebrou */

  const explaining = new Set<string>();

  function setFailure(runId: string, failure: PipelineRun['failure']): void {
    write({ ...read(), runs: read().runs.map((run) => (run.id === runId ? { ...run, failure } : run)) });
  }

  /**
   * Uma execução que falhou: a IA lê o fim do log do passo que quebrou e diz o
   * que foi, sozinha, sem ninguém pedir. Sem IA, ou sem o log, a execução fica
   * como estava: a página do Azure continua lá.
   */
  async function explainFailure(runId: string, org: string, project: string, azureRunId: number): Promise<void> {
    const snapshot = read();
    const ai = aiOf(services, snapshot)?.service;
    const azure = services.azure;
    if (!azure?.runFailureLog || explaining.has(runId)) return;
    // O log pode ter trechos do código: só vai para a IA o de um sistema em que a pessoa deixou a IA ler.
    const pipelineId = snapshot.runs.find((candidate) => candidate.id === runId)?.pipelineId;
    const systemId = snapshot.pipelines.find((candidate) => candidate.id === pipelineId)?.systemId;
    const aiAllowed = Boolean(ai?.explainFailure) && Boolean(snapshot.systems.find((candidate) => candidate.id === systemId)?.aiAllowed);
    explaining.add(runId);
    const at = host.context().now;
    if (aiAllowed) setFailure(runId, { status: 'running', at });
    try {
      const found = await azure.runFailureLog(org, project, azureRunId);
      // Segredo no log (ideia 8, dez/2026): procurado neste computador, com ou sem IA.
      if (found?.leaks?.length) write(withLogLeaks(read(), runId, found.step, found.leaks, host.context().now));
      if (!aiAllowed || !ai?.explainFailure) {
        // Sem IA: a execução fica marcada como lida (o log não é pedido de novo a cada atualização); "Explica pra mim" continua lá.
        setFailure(runId, { status: 'failed', at: host.context().now });
        return;
      }
      if (!found || found.lines.length === 0) {
        setFailure(runId, { status: 'failed', at });
        return;
      }
      const run = read().runs.find((candidate) => candidate.id === runId);
      const pipeline = read().pipelines.find((candidate) => candidate.id === run?.pipelineId);
      const task = run?.taskId ? read().tasks.find((candidate) => candidate.id === run.taskId) : undefined;
      const asked = await ai.explainFailure(
        {
          pipeline: pipeline?.name ?? project,
          branch: run?.branch ?? '',
          ...(found.stage ? { stage: found.stage } : {}),
          ...(found.step ? { step: found.step } : {}),
          log: found.lines,
          ...(task ? { task: { title: task.title, summary: task.summary } } : {}),
          model: modelFor(snapshot, 'pipeline-explainer'),
        },
        AbortSignal.timeout(EXPLAIN_TIMEOUT_MS),
      );
      spend(asked.credits, run?.taskId, 'failure', snapshot);
      const answer = readFailureAnswer(asked.answer);
      const base = { at: host.context().now, step: found.step, log: found.lines, credits: asked.credits, model: asked.model };
      setFailure(runId, answer ? { status: 'done', ...base, ...answer } : { status: 'failed', ...base });
      if (answer) {
        host.failureExplained?.(runId);
        await retryFlaky(runId).catch(() => undefined);
      }
    } catch {
      // Sem a explicação, a falha continua à vista como antes: "A última execução falhou", com o link do Azure.
      if (aiAllowed) setFailure(runId, { status: 'failed', at: host.context().now });
    } finally {
      explaining.delete(runId);
    }
  }

  /**
   * A pipeline de uma subida quebrou por instabilidade ou infraestrutura, não
   * pelo código: com o agente "Pipeline instável" ligado, ela roda de novo uma
   * vez, com as mesmas etapas, antes de alguém precisar olhar. Uma repetição
   * que falha de novo fica para a pessoa. Sem "fazer" escolhido pela pessoa,
   * a repetição espera o ok na caixa "Para aprovar" (`byPerson`).
   */
  async function retryFlaky(runId: string, byPerson = false): Promise<void> {
    if (!byPerson && autoModeOf(read().settings, 'flaky') !== 'fazer') return;
    const run = read().runs.find((candidate) => candidate.id === runId);
    const cause = run?.failure?.status === 'done' ? run.failure.cause : undefined;
    if (!run || run.retryOf || run.autoRetryAt || (cause !== 'flaky' && cause !== 'infra')) return;
    const owner = read()
      .tasks.flatMap((task) => (['dev', 'hml'] as const).map((environment) => ({ task, environment })))
      .find(({ task, environment }) => task.promotions[environment].runIds?.includes(runId));
    const pipeline = read().pipelines.find((candidate) => candidate.id === run.pipelineId);
    const azure = services.azure;
    const org = orgOf();
    if (!owner || !pipeline || pipeline.azureId === undefined || !azure?.runPipeline || !org) return;
    const at = host.context().now;
    write({ ...read(), runs: read().runs.map((candidate) => (candidate.id === runId ? { ...candidate, autoRetryAt: at } : candidate)) });
    const skip = pipeline.stages.filter((stage) => run.stages[stage.id] === 'skipped').map((stage) => stage.technicalName);
    const started = await azure.runPipeline(org, pipeline.azureProject, pipeline.azureId, { branch: run.branch, stagesToSkip: skip });
    const id = runIdOf(started.id);
    const again: PipelineRun = {
      id,
      pipelineId: pipeline.id,
      branch: run.branch,
      upToStageId: run.upToStageId,
      startedAt: at,
      startedBy: t.autopilot.flaky.retry,
      status: 'running',
      stages: Object.fromEntries(pipeline.stages.map((stage) => [stage.id, skip.includes(stage.technicalName) ? 'skipped' : 'waiting'] as const)),
      ...(run.taskId ? { taskId: run.taskId } : {}),
      azureRunId: started.id,
      url: started.url,
      retryOf: runId,
    };
    write({ ...read(), runs: [again, ...read().runs.filter((each) => each.id !== id)] });
    write(recordDone(read(), { kind: 'pipeline-rerun', text: t.done.did.rerun(pipeline.name), taskId: owner.task.id, url: started.url, undo: { kind: 'cancel-run', runId: id } }, host.context()));
    const promotion = read().tasks.find((candidate) => candidate.id === owner.task.id)?.promotions[owner.environment];
    setPromotion(
      owner.task.id,
      owner.environment,
      { status: 'pipeline-running', runIds: (promotion?.runIds ?? []).map((each) => (each === runId ? id : each)), problem: undefined },
      t.autopilot.flaky.history(pipeline.name),
    );
  }

  /**
   * A fila de homologação (um por vez por repositório; o Azure DevOps não tem
   * fila de junção): espera quem está na frente, ensaia a junção com a
   * homologação de agora e só então sobe. Conflito ou teste quebrado volta a
   * tarefa, com o motivo, sem abrir nada no Azure.
   */
  async function fromQueue(taskId: string): Promise<void> {
    if (queueAhead(read(), taskId).length > 0) return;
    const rehearsal = await rehearsals.rehearse({ taskIds: [taskId], environment: 'hml' });
    if (rehearsal && (rehearsal.status === 'conflict' || rehearsal.status === 'failed')) {
      setPromotion(taskId, 'hml', { status: 'not-started', queued: undefined, scheduledFor: undefined, problem: t.subidas.queue.stopped(rehearsal.status) }, t.subidas.queue.history.stopped(rehearsal.status));
      return;
    }
    setPromotion(taskId, 'hml', { queued: undefined }, t.subidas.queue.history.turn);
    await promoteNow(taskId, 'hml');
  }

  async function checkOnce(): Promise<void> {
    const azure = services.azure;
    const org = orgOf();
    if (!azure || !org) return;
    const now = new Date(host.context().now).getTime();
    for (const task of read().tasks) {
      for (const environment of ['dev', 'hml'] as const) {
        if (disposed) return;
        const promotion = read().tasks.find((candidate) => candidate.id === task.id)?.promotions[environment];
        if (!promotion) continue;
        const where = t.environment[environment];
        try {
          if (promotion.status === 'scheduled' && promotion.scheduledFor && new Date(promotion.scheduledFor).getTime() <= now) {
            // Na hora marcada, homologação travada por um aviso do time: espera o aviso acabar.
            const notice = environment === 'hml' ? heldBy(task.id) : undefined;
            if (notice) waitForNotice(task.id, notice);
            else if (environment === 'hml' && promotion.queued) await fromQueue(task.id);
            else await promoteNow(task.id, environment);
          } else if (promotion.status === 'reviewing' && !reviews.has(reviewKey(task.id, environment))) {
            // Uma revisão que parou com o app fechado recomeça.
            beginReview(task.id, environment);
          } else if ((promotion.status === 'pr-open' || promotion.status === 'reviewing' || promotion.status === 'review-blocked') && azure.pullRequestStatus) {
            const prs = [...(promotion.pullRequests ?? [])];
            const project = (name: string): string => read().repositories.find((repository) => repository.name === name)?.azureProject ?? '';
            let abandoned = false;
            for (const pr of prs) {
              if (pr.done) continue;
              const status = await azure.pullRequestStatus(org, project(pr.repository), pr.repository, pr.id);
              if (status === 'completed') pr.done = true;
              if (status === 'abandoned') abandoned = true;
            }
            if (abandoned || prs.every((pr) => pr.done)) reviews.get(reviewKey(task.id, environment))?.controller.abort();
            if (abandoned) {
              setPromotion(task.id, environment, { status: 'not-started', pullRequests: prs, problem: t.promotionWork.abandoned }, t.promotionWork.history.abandoned(where));
            } else if (prs.length > 0 && prs.every((pr) => pr.done)) {
              setPromotion(task.id, environment, { pullRequests: prs }, t.promotionWork.history.merged(where));
              // Juntado em desenvolvimento: o card vai para homologação sozinho (quando o tipo dele tem essa coluna).
              if (environment === 'dev') cardTo(task.id, 'homologation');
              await startPipelines(task.id, environment);
            } else if (prs.some((pr, index) => pr.done !== promotion.pullRequests?.[index]?.done)) {
              setPromotion(task.id, environment, { pullRequests: prs });
            }
          } else if (promotion.status === 'pipeline-running') {
            const runs = await Promise.all((promotion.runIds ?? []).map(refreshRun));
            // Uma execução que já foi repetida sozinha (pipeline instável) não conta mais.
            const still = new Set(read().tasks.find((candidate) => candidate.id === task.id)?.promotions[environment].runIds ?? []);
            if (runs.some((run) => run?.status === 'failed' && still.has(run.id))) {
              setPromotion(task.id, environment, { status: 'pipeline-failed' }, t.promotionWork.history.pipelineFailed(where));
            } else if (runs.length > 0 && runs.every((run) => run?.status === 'succeeded')) {
              setPromotion(task.id, environment, { status: 'live', problem: undefined }, t.promotionWork.history.live(where));
              // Verde em dev: com HML_AUTOMATICO=fazer, homologação começa sozinha; com "propor", a Sala oferece.
              const now = read().tasks.find((candidate) => candidate.id === task.id);
              // A lista de pronto (PRONTO_ANTES_HML=bloquear) segura a homologação automática até fechar: a Sala mostra o que falta.
              const gate = now ? doneGateOf(read(), now) : undefined;
              const doneHolds = gate?.mode === 'bloquear' && !gate.report.ready;
              if (environment === 'dev' && now && readyForHomologation(now) && autoPromoteModeOf(read()) === 'fazer' && !doneHolds) {
                const notice = heldBy(task.id);
                if (notice) {
                  waitForNotice(task.id, notice);
                } else {
                  setPromotion(task.id, 'hml', {}, t.promotionWork.history.autoHomologation);
                  await promoteNow(task.id, 'hml');
                }
              } else if (environment === 'dev' && now && gate && doneHolds && readyForHomologation(now) && autoPromoteModeOf(read()) === 'fazer') {
                const at = host.context().now;
                const missing = gate.report.missing.map((item) => item.label);
                write(changeTask(read(), task.id, (each) => ({ ...each, history: [{ at, text: t.quality.promote.autoHeld(missing) }, ...each.history] })));
              }
            }
          }
        } catch {
          // Uma conferida que não deu (rede, Azure fora) espera a próxima: nada muda na tarefa.
        }
      }
    }
    // As execuções começadas à mão, em Pipelines.
    for (const run of read().runs) {
      if (run.status === 'running' && !run.taskId) await refreshRun(run.id).catch(() => undefined);
    }
  }

  return {
    async retryFlakyRun(runId) {
      await retryFlaky(runId, true);
    },

    async promote({ taskId, environment, scheduledFor, noticeOverride, queue, pipelines }: PromoteInput) {
      // Produção sobe pela Subida, com o de acordo do cliente e só os commits da tarefa.
      if (environment === 'prod') throw new NotAvailableError('promote:prod');
      // A pipeline e as etapas escolhidas na Gestão de release valem para esta subida.
      if (pipelines) setPromotion(taskId, environment, { pipelines });
      if (environment === 'hml') {
        // Um aviso de homologação do time vale na hora da subida: com um motivo, sobe assim mesmo; sem, espera o aviso acabar.
        const notice = heldBy(taskId, scheduledFor ?? host.context().now);
        const reason = noticeOverride?.trim();
        if (notice && reason) recordOverride(taskId, notice, reason);
        else if (notice && !scheduledFor) {
          needAzure('createPullRequest');
          waitForNotice(taskId, notice);
          return;
        }
      }
      if (queue && environment === 'hml' && !scheduledFor) {
        needAzure('createPullRequest');
        const at = host.context().now;
        setPromotion(taskId, environment, { status: 'scheduled', scheduledFor: at, queued: at, problem: undefined }, t.subidas.queue.history.joined);
        return;
      }
      if (scheduledFor) {
        needAzure('createPullRequest');
        setPromotion(taskId, environment, { status: 'scheduled', scheduledFor, problem: undefined }, t.promotionWork.history.scheduled(t.environment[environment]));
        return;
      }
      await promoteNow(taskId, environment);
    },

    async runPipeline({ pipelineId, branch, upToStageId, taskId, skipStageIds }) {
      const { org, azure } = needAzure('runPipeline');
      const pipeline = read().pipelines.find((candidate) => candidate.id === pipelineId);
      if (!pipeline || pipeline.azureId === undefined) throw new Error(`Unknown pipeline "${pipelineId}".`);
      const extra = new Set(skipStageIds ?? []);
      const skip = [...pipeline.stages.filter((stage) => extra.has(stage.id)), ...stagesSkipped(pipeline, upToStageId).filter((stage) => !extra.has(stage.id))].map((stage) => stage.technicalName);
      const started = await azure.runPipeline(org, pipeline.azureProject, pipeline.azureId, { branch, stagesToSkip: skip });
      const run: PipelineRun = {
        id: runIdOf(started.id),
        pipelineId,
        branch,
        upToStageId,
        startedAt: host.context().now,
        startedBy: t.promotionWork.startedBy,
        status: 'running',
        stages: Object.fromEntries(pipeline.stages.map((stage) => [stage.id, skip.includes(stage.technicalName) ? 'skipped' : 'waiting'] as const)),
        ...(taskId ? { taskId } : {}),
        azureRunId: started.id,
        url: started.url,
      };
      write({ ...read(), runs: [run, ...read().runs] });
      return run;
    },

    async promoteAnyway(taskId, environment) {
      const task = read().tasks.find((candidate) => candidate.id === taskId);
      const promotion = task?.promotions[environment];
      if (!task || !promotion || (promotion.status !== 'review-blocked' && promotion.status !== 'reviewing')) return;
      reviews.get(reviewKey(taskId, environment))?.controller.abort();
      const where = t.environment[environment];
      const problem = await letMerge(promotion);
      // A conversa que pedia atenção no Azure fica dizendo que a pessoa decidiu seguir.
      const azure = services.azure;
      const org = orgOf();
      if (azure?.pullRequestThread && org) {
        for (const thread of promotion.aiReview?.threads ?? []) {
          const project = read().repositories.find((repository) => repository.name === thread.repository)?.azureProject ?? '';
          await azure
            .pullRequestThread(org, project, thread.repository, thread.pullRequestId, { threadId: thread.threadId, text: t.prReview.overrideComment(t.prReview.who), status: 'wontFix' })
            .catch(() => undefined);
        }
      }
      const now = host.context().now;
      setPromotion(
        taskId,
        environment,
        { status: 'pr-open', problem, ...(promotion.aiReview ? { aiReview: { ...promotion.aiReview, overriddenAt: now } } : {}) },
        t.prReview.history.overridden(where),
      );
    },

    async reviewPromotionAgain(taskId, environment) {
      const promotion = read().tasks.find((candidate) => candidate.id === taskId)?.promotions[environment];
      if (!promotion?.pullRequests?.length) return;
      if (promotion.status === 'review-blocked') setPromotion(taskId, environment, { status: 'reviewing' });
      else if (promotion.status !== 'reviewing' && promotion.status !== 'pr-open') return;
      beginReview(taskId, environment);
    },

    beginReview,

    async idle() {
      while (reviews.size > 0) await Promise.all([...reviews.values()].map((each) => each.done));
    },

    async savePipelineStages(pipelineId, stages) {
      write(change.savePipelineStages(read(), pipelineId, stages));
    },

    async recordClientValidation(taskId, result) {
      const now = host.context().now;
      write(
        changeTask(read(), taskId, (task) => ({
          ...task,
          clientValidation: result,
          clientValidationSince: now,
          stage: result === 'approved' ? 'ready' : 'doing',
          history: [{ at: now, text: result === 'approved' ? t.promotionWork.history.clientApproved : t.promotionWork.history.clientRejected }, ...task.history],
        })),
      );
    },

    async findPipelines() {
      const azure = services.azure;
      const org = orgOf();
      if (!azure?.pipelines || !org) return;
      const snapshot = read();
      const pipelines: Pipeline[] = [];
      const repositories = [...snapshot.repositories];
      const systems = [...snapshot.systems];
      for (const [index, system] of systems.entries()) {
        const mine = repositories.filter((repository) => system.repositoryIds.includes(repository.id));
        // As branches de cada ambiente, quando ninguém disse ainda.
        if (azure.branches) {
          for (const repository of mine) {
            const environments = Object.values(repository.environmentBranches);
            if (environments.every(Boolean)) continue;
            const names = await azure.branches(org, repository.azureProject, repository.name).catch(() => null);
            if (!names) continue;
            const guessed = guessEnvironmentBranches(names, repository.baseBranch, repository.environmentBranches);
            repositories[repositories.indexOf(repository)] = { ...repository, environmentBranches: guessed };
          }
        }
        const found = await azure.pipelines(org, system.pipelines.azureProject).catch(() => []);
        const ids: string[] = [];
        for (const each of found) {
          const repository = repositories.find((candidate) => system.repositoryIds.includes(candidate.id) && candidate.name === each.repository);
          if (!repository || !azure.pipelineStages) continue;
          const id = `az-${each.id}`;
          const before = snapshot.pipelines.find((candidate) => candidate.id === id);
          const raw = await azure
            .pipelineStages(org, each.project, each.id, repository.environmentBranches.dev || repository.baseBranch)
            .catch(() => null);
          if (!raw || raw.length === 0) continue;
          // O que a pessoa já disse de um stage fica; um stage novo é adivinhado pelo nome.
          const stages: PipelineStage[] = raw.map((stage) => {
            const said = before?.stages.find((candidate) => candidate.technicalName === stage.name);
            return said ?? { id: `${id}-${stage.name}`, technicalName: stage.name, label: stage.displayName || stage.name, ...guessStage(stage) };
          });
          pipelines.push({ id, azureId: each.id, name: each.name, systemId: system.id, repositoryId: repository.id, azureProject: each.project, stages, explanation: before?.explanation ?? '' });
          ids.push(id);
        }
        systems[index] = { ...system, pipelineIds: ids };
      }
      write({ ...read(), repositories, systems, pipelines: [...pipelines, ...read().pipelines.filter((pipeline) => pipeline.azureId === undefined && !pipelines.some((each) => each.id === pipeline.id))] });
    },

    refreshRun,

    async tick() {
      if (ticking) return ticking;
      ticking = checkOnce().finally(() => {
        ticking = null;
      });
      return ticking;
    },

    dispose() {
      disposed = true;
      for (const { controller } of reviews.values()) controller.abort();
    },
  };
}

function said(error: unknown): string {
  return String((error as Error)?.message ?? error).slice(0, 300);
}

/** O nome de um revisor bate com um pedido: igual, ou o pedido é o começo do nome ("Ana" e "Ana Souza"). */
function isAsked(reviewer: { name: string }, asked: readonly string[]): boolean {
  const name = reviewer.name.trim().toLowerCase();
  return asked.some((each) => {
    const wanted = each.trim().toLowerCase();
    return wanted.length > 0 && (name === wanted || name.startsWith(`${wanted} `) || wanted.startsWith(`${name} `));
  });
}

/** Os revisores de sempre, com os pedidos pela pessoa na frente. */
function preferAsked<T extends { name: string }>(usual: readonly T[], asked: readonly string[]): T[] {
  return [...usual.filter((reviewer) => isAsked(reviewer, asked)), ...usual.filter((reviewer) => !isAsked(reviewer, asked))];
}
