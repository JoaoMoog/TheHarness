import { solveBaseOf } from '../../domain/ai/agent-solve';
import { laneActive, laneModelOf } from '../../domain/ai/esteira';
import { approvedSpec, criteriaOf, specAsText, specForAgent } from '../../domain/ai/spec';
import { alertForFix, waitingSecurityFix } from '../../domain/quality/security-alerts';
import { screenTestCommand, screenTestOfRun } from '../../domain/quality/screen-test';
import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { FixBranch, FixProblem, FixReview, FixWork, PrevalidationProblem, RepositoryDef, Reproduction, SystemDef, Task, TestPlan } from '../../domain/model';
import { testPlanFileName } from '../../domain/ai/test-plan';
import { impactLines } from '../../domain/quality/impact';
import { acceptanceLines } from '../../domain/quality/acceptance';
import { escapeHtml, projectOfCard } from '../../domain/tasks/cards';
import { testPlanXlsx } from '../../presentation/test-plan-sheet';
import { aiTarget, modelFor } from '../../domain/ai/ai-provider';
import { withTaskSpend } from '../../domain/tasks/cost';
import { withAutomaticCredits } from '../../domain/tasks/usage';
import type { AiSpendKind } from '../../domain/tasks/cost';
import { fixBranchName, fixTitle } from '../../domain/ai/agents';
import { guideText } from '../../domain/ai/agent-guides';
import type { AgentId } from '../../domain/model';
import { autoFixTarget, latestFailureOf } from '../../domain/delivery/build-failure';
import { reviewComment, reviewModeOf } from '../../domain/review/pr-review';
import { noteLabel, pickNotes, systemSummary } from '../../domain/brain/brain-search';
import { variableValue } from '../../domain/connections/variables';
import { changeTask } from '../../domain/connections/connected-state';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { recordDone } from '../../domain/control/done';
import { t } from '../../presentation/textos';
import { aiOf } from './ai';
import { allowedOf, checkSecrets, secretAlert, withSecretScan } from '../review/secret-guard';
import { addAlerts } from '../../domain/control/alerts';
import { ConnectError, FixError, NotAvailableError, PrevalidationError, isAbort } from '../ports';
import type { AiService, PriorReading, ReviewInput, Services } from '../ports';
import type { SpendProviderId } from '../../domain/connections/model';

/**
 * Os dois agentes de uma tarefa, depois da pré-validação:
 *
 * - "Validar com IA" segue o cenário pelo código, só lendo, e diz se ele
 *   acontece, onde e como ver acontecer.
 * - "Pode iniciar" prepara uma branch fix/<card>-<data> a partir da base de
 *   cada repositório, numa pasta à parte (o clone da pessoa fica como está),
 *   deixa a IA corrigir ali, grava, envia e abre o pull request ligado ao card.
 *   A pessoa revisa e aprova: nada é aprovado ou juntado pelo app.
 *
 * Como a pré-validação: o trabalho mostra em que pé está, pode ser parado, e
 * nunca sobrescreve algo mais novo.
 */

/** Por que a correção começou: o build, o bug reproduzido, um alerta de segurança, um teste de tela. */
export type FixWhy = 'build' | 'bug' | 'security' | 'screen-test';

export interface AgentsHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** De quanto em quanto tempo o que a IA está fazendo é escrito no retrato. */
  progressEveryMs?: number;
  /** Quanto tempo cada agente pode levar antes de ser parado. */
  timeoutMs?: { reproduction?: number; fix?: number; testPlan?: number };
}

export type AgentActions = Pick<MaestroApi, 'validateWithAi' | 'startFix' | 'writeTestPlan' | 'stopAgentWork' | 'sendTestScript'> & {
  /** "Anexar ao card"; `auto` quando o especialista em teste anexou sozinho (vai para "O que o Maestro fez"). */
  attachTestPlan(taskId: string, options?: { auto?: boolean }): Promise<void>;
  /** Começa "Validar com IA"; resolve quando o trabalho termina, de qualquer jeito que termine. `auto`: um agente automático pediu, e o gasto conta no limite do dia. */
  beginReproduction(taskId: string, options?: { auto?: boolean }): { done: Promise<void> };
  /**
   * Começa "Pode iniciar"; resolve quando o trabalho termina (a revisão do pull request inclusive).
   * `auto`: começou sozinha (o build quebrou, ou o agente de bug); `draft`: o pull request abre como rascunho.
   */
  beginFix(taskId: string, options?: { auto?: boolean; draft?: boolean; why?: FixWhy; hold?: boolean }): { done: Promise<void> };
  /** A esteira: envia o código que ficou pronto aqui (`hold`), abre o pull request como rascunho e a IA revisa. */
  sendHeldFix(taskId: string): Promise<void>;
  /**
   * A pipeline quebrou e a IA explicou: com BUILD_CORRECAO_IA=fazer, o agente
   * corrige sozinho, abre o pull request e a IA revisa ele. Devolve o trabalho,
   * ou nada quando não é caso (ver `autoFixTarget`).
   */
  fixBrokenBuild(runId: string): { done: Promise<void> } | undefined;
  /** Começa "Escrever roteiro de teste"; resolve quando o trabalho termina. */
  beginTestPlan(taskId: string, options?: { auto?: boolean }): { done: Promise<void> };
  dispose(): void;
};

type Work = 'reproduction' | 'fix' | 'testPlan';

const PROGRESS_EVERY_MS = 700;
const REPRODUCTION_TIMEOUT_MS = 8 * 60_000;
const FIX_TIMEOUT_MS = 20 * 60_000;
const TEST_PLAN_TIMEOUT_MS = 10 * 60_000;
const DEFAULT_CREDITS = 50;
/** Corrigir lê e muda bem mais: o teto é o da pré-validação vezes isto. */
const FIX_CREDITS_FACTOR = 3;
/** A revisão do pull request da correção: o mesmo tempo da revisão de uma subida. */
const REVIEW_TIMEOUT_MS = 15 * 60_000;

/** Os testes dos critérios de aceite da tarefa, para o agente que programa: só quando foram escritos. */
function acceptanceFor(task: Task): { acceptanceTests?: { scenarios: string[]; files: Array<{ repository: string; path: string; content: string }> } } {
  const acceptance = task.quality?.acceptance;
  if (acceptance?.status !== 'done' || (acceptance.scenarios.length === 0 && acceptance.files.length === 0)) return {};
  return { acceptanceTests: { scenarios: acceptanceLines(task), files: acceptance.files } };
}

export function agentActions(host: AgentsHost): AgentActions {
  const { read, write, services } = host;
  const progressEveryMs = host.progressEveryMs ?? PROGRESS_EVERY_MS;
  const runs = new Map<string, { runId: string; controller: AbortController }>();
  let disposed = false;
  const key = (taskId: string, work: Work): string => `${taskId}:${work}`;

  /** A tarefa, o sistema dela e o código que a IA pode ler. */
  function scope(snapshot: Snapshot, taskId: string): { task: Task; system?: SystemDef; repositories: RepositoryDef[] } {
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
    const repositories = system
      ? snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id) && repository.localPath)
      : [];
    return { task, system, repositories };
  }

  /** O que a IA leva sobre a tarefa: o pedido, as pendências, o que o Cérebro sabe e o que a pré-validação já achou. */
  function briefing(snapshot: Snapshot, task: Task, system: SystemDef, repositories: readonly RepositoryDef[], agent: AgentId) {
    const instructions = guideText(snapshot.settings, agent);
    // Na esteira, o que a dev mostrou que faltou volta para quem codifica.
    const redo = agent === 'fixer' && laneActive(task.lane) ? (task.lane?.redo ?? []).map((line) => t.esteira.redoLine(line)) : [];
    const followUps = [...snapshot.pending.filter((item) => item.taskId === task.id).map((item) => item.text), ...redo];
    const text = [task.title, task.summary, ...task.acceptance, ...followUps].join('\n');
    const summary = systemSummary(snapshot.brain, system.id);
    const inSummary = new Set(summary.map((note) => note.id));
    const matching = pickNotes(snapshot.brain, { systemId: system.id, systemName: system.name, repositoryIds: repositories.map((repository) => repository.id), text, exclude: inSummary });
    const prevalidation = task.prevalidation;
    const prior: PriorReading | undefined =
      prevalidation && (prevalidation.status === 'done' || prevalidation.status === 'stale')
        ? {
            understanding: prevalidation.understanding,
            findings: prevalidation.findings.map(({ section, text: said, repository, path }) => ({ section, text: said, repository, path })),
          }
        : undefined;
    return {
      taskId: task.id,
      task: { title: task.title, summary: task.summary, acceptance: criteriaOf(task), requestedBy: task.requestedBy, followUps },
      systemName: system.name,
      notes: [...summary, ...matching].map((note) => ({ id: note.id, text: note.text, label: noteLabel(note), ...(inSummary.has(note.id) ? { summary: true } : {}) })),
      ...(prior ? { prevalidation: prior } : {}),
      // Na esteira, planejar e codificar usam o modelo escolhido ao pôr a tarefa nela.
      model: (agent === 'fixer' || agent === 'prevalidator' ? laneModelOf(task) : undefined) ?? modelFor(snapshot, agent),
      ...(instructions ? { instructions } : {}),
    };
  }

  const creditsOf = (snapshot: Snapshot): number => Number(variableValue(snapshot.variables, 'COPILOT_LIMITE_CREDITOS')) || DEFAULT_CREDITS;

  /** O que a IA gastou conta, terminando bem ou não: no mês e na conta da tarefa (e no limite do dia, quando foi sozinha). */
  function spend(credits: number, on: { taskId: string; kind: AiSpendKind; provider: SpendProviderId; auto?: boolean }): void {
    if (credits <= 0) return;
    const now = read();
    const used = { ...now.aiUsage, used: now.aiUsage.used + Math.ceil(credits) };
    const counted = { ...now, aiUsage: on.auto ? withAutomaticCredits(used, credits, new Date(host.context().now)) : used };
    write(withTaskSpend(counted, on.taskId, { kind: on.kind, provider: on.provider, credits, at: host.context().now }));
  }

  /** Por que a leitura parou, nas palavras da pré-validação. */
  function readingProblem(error: unknown, timedOut: boolean): PrevalidationProblem {
    if (timedOut) return 'timeout';
    if (error instanceof PrevalidationError) return error.kind;
    if (error instanceof ConnectError && error.kind === 'copilot-policy') return 'policy';
    if (error instanceof ConnectError && error.kind === 'offline') return 'offline';
    return 'unexpected';
  }

  function track(taskId: string, work: Work, runId: string, timeoutMs: number): { controller: AbortController; timedOut: () => boolean; end: () => void } {
    runs.get(key(taskId, work))?.controller.abort();
    const controller = new AbortController();
    runs.set(key(taskId, work), { runId, controller });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    return {
      controller,
      timedOut: () => timedOut,
      end: () => {
        clearTimeout(timer);
        if (runs.get(key(taskId, work))?.runId === runId) runs.delete(key(taskId, work));
      },
    };
  }

  /** Um "a cada tanto" para o progresso: a tela não precisa de cada arquivo. */
  function every(change: (text: string) => void): (text: string) => void {
    let last = 0;
    return (text) => {
      const at = Date.now();
      if (at - last < progressEveryMs) return;
      last = at;
      change(text);
    };
  }

  function needAi(snapshot: Snapshot, what: 'reproduce' | 'fix' | 'writeTestPlan'): AiService {
    const action = what === 'reproduce' ? 'validateWithAi' : what === 'fix' ? 'startFix' : 'writeTestPlan';
    const ai = aiOf(services, snapshot)?.service;
    if (!ai) throw new NotAvailableError(action);
    if (!ai[what]) throw new NotAvailableError(action);
    return ai;
  }

  /* ------------------------------------------------------- Validar com IA */

  function changeReproduction(snapshot: Snapshot, taskId: string, runId: string, change: (run: Reproduction, task: Task) => Task): Snapshot {
    return changeTask(snapshot, taskId, (task) => (task.reproduction?.runId === runId ? change(task.reproduction, task) : task));
  }

  function beginReproduction(taskId: string, options: { auto?: boolean } = {}): { done: Promise<void> } {
    const snapshot = read();
    const ai = needAi(snapshot, 'reproduce');
    const cost = { taskId, kind: 'reproduction', provider: aiTarget(snapshot), ...(options.auto ? { auto: true } : {}) } as const;
    const { task, system, repositories } = scope(snapshot, taskId);
    const context = host.context();
    const runId = context.newId('rp');
    write(changeTask(read(), taskId, (current) => ({ ...current, reproduction: { runId, status: 'running', startedAt: context.now, progress: t.agentWork.starting } })));
    const refuse = (problem: PrevalidationProblem): void =>
      write(
        changeReproduction(read(), taskId, runId, (run, current) => ({
          ...current,
          reproduction: { ...run, status: 'failed', progress: undefined, finishedAt: host.context().now, problem },
        })),
      );
    if (!system?.aiAllowed) {
      refuse('not-allowed');
      return { done: Promise.resolve() };
    }
    if (repositories.length === 0) {
      refuse('no-code');
      return { done: Promise.resolve() };
    }

    const run = track(taskId, 'reproduction', runId, host.timeoutMs?.reproduction ?? REPRODUCTION_TIMEOUT_MS);
    const progress = every((text) =>
      write(changeReproduction(read(), taskId, runId, (current, task) => (current.status === 'running' ? { ...task, reproduction: { ...current, progress: text } } : task))),
    );
    const done = ai.reproduce!(
      {
        ...briefing(snapshot, task, system, repositories, 'reproducer'),
        repositories: repositories.map((repository) => ({ name: repository.name, path: repository.localPath, branch: repository.localBranch })),
        maxCredits: creditsOf(snapshot),
      },
      progress,
      run.controller.signal,
    )
      .then((answer) => {
        if (run.controller.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        const now = host.context().now;
        write(
          changeReproduction(read(), taskId, runId, (current, latest) => ({
            ...latest,
            history: [{ at: now, text: t.agentWork.history.reproduced[answer.verdict] }, ...latest.history],
            reproduction: {
              ...current,
              status: 'done',
              progress: undefined,
              finishedAt: now,
              verdict: answer.verdict,
              explanation: answer.explanation,
              steps: answer.steps,
              where: answer.where,
              credits: answer.credits,
              model: answer.model,
            },
          })),
        );
        spend(answer.credits, cost);
      })
      .catch((error: unknown) => {
        if (error instanceof PrevalidationError) spend(error.credits, cost);
        if (!run.timedOut() && (run.controller.signal.aborted || isAbort(error))) {
          write(
            changeReproduction(read(), taskId, runId, (current, latest) => ({
              ...latest,
              reproduction: { ...current, status: disposed ? 'interrupted' : 'cancelled', progress: undefined, finishedAt: host.context().now },
            })),
          );
          return;
        }
        refuse(readingProblem(error, run.timedOut()));
      })
      .finally(run.end);
    return { done };
  }

  /* --------------------------------------------------------- Pode iniciar */

  function changeFix(snapshot: Snapshot, taskId: string, runId: string, change: (run: FixWork, task: Task) => Task): Snapshot {
    return changeTask(snapshot, taskId, (task) => (task.fix?.runId === runId ? change(task.fix, task) : task));
  }

  /** Os repositórios que a correção deve mudar: os que a pré-validação e a validação citam, ou todos os do sistema. */
  function fixTargets(task: Task, repositories: readonly RepositoryDef[]): RepositoryDef[] {
    const named = new Set(
      [...(task.prevalidation?.findings ?? []).map((finding) => finding.repository), ...(task.reproduction?.where ?? []).map((point) => point.repository)].filter(
        (name): name is string => Boolean(name),
      ),
    );
    const cited = repositories.filter((repository) => named.has(repository.name));
    return cited.length > 0 ? cited : [...repositories];
  }

  function beginFix(taskId: string, options: { auto?: boolean; draft?: boolean; why?: FixWhy; hold?: boolean } = {}): { done: Promise<void> } {
    const snapshot = read();
    const ai = needAi(snapshot, 'fix');
    const cost = { taskId, kind: 'fix', provider: aiTarget(snapshot), ...(options.auto ? { auto: true } : {}) } as const;
    const why = options.why ?? (options.auto ? 'build' : undefined);
    const repos = services.repos;
    if (!repos?.prepareFix || !repos.publishFix) throw new NotAvailableError('startFix');
    const prepareFix = repos.prepareFix.bind(repos);
    const { task, system, repositories } = scope(snapshot, taskId);
    const context = host.context();
    const runId = context.newId('fx');
    const branch = fixBranchName(task, new Date(context.now));
    // A pipeline da tarefa quebrou e a IA já explicou: a correção começa pelo que o log diz.
    const failed = latestFailureOf(snapshot.runs, taskId);
    const pipelineName = failed ? (snapshot.pipelines.find((pipeline) => pipeline.id === failed.pipelineId)?.name ?? failed.pipelineId) : undefined;
    // Um alerta de segurança pedido pela pessoa, ou o teste de tela que quebrou (ideias 9 e 10, dez/2026).
    const alert = why === 'security' ? waitingSecurityFix(task) : undefined;
    if (why === 'security' && !alert) throw new Error(t.security.asked);
    const screen = why === 'screen-test' && failed ? screenTestOfRun(failed) : null;
    if (why === 'screen-test' && !screen) throw new Error(t.screenTest.heal);
    const origin = {
      ...(failed && why !== 'bug' && why !== 'security' ? { fromRunId: failed.id } : {}),
      ...(options.auto ? { auto: true } : {}),
      ...(options.draft ? { draft: true } : {}),
      ...(why === 'security' || why === 'screen-test' ? { why } : {}),
    };
    write(
      changeTask(read(), taskId, (current) => ({
        ...current,
        ...(alert && current.security?.ask ? { security: { ...current.security, ask: { ...current.security.ask, startedAt: context.now } } } : {}),
        history: [
          ...(alert ? [{ at: context.now, text: t.security.history.started(alert.title) }] : []),
          ...(screen ? [{ at: context.now, text: t.screenTest.history(screen.file) }] : []),
          ...current.history,
        ],
        fix: { runId, status: 'running', startedAt: context.now, progress: t.agentWork.preparing, branches: [], ...origin },
      })),
    );
    const fail = (problem: FixProblem, extra: Partial<FixWork> = {}): void =>
      write(
        changeFix(read(), taskId, runId, (run, current) => ({
          ...current,
          history: [{ at: host.context().now, text: t.agentWork.history.fixFailed }, ...current.history],
          fix: { ...run, ...extra, status: 'failed', progress: undefined, finishedAt: host.context().now, problem },
        })),
      );
    if (!system?.aiAllowed) {
      fail('not-allowed');
      return { done: Promise.resolve() };
    }
    if (repositories.length === 0) {
      fail('no-code');
      return { done: Promise.resolve() };
    }

    const targets = alert ? repositories.filter((repository) => repository.name === alert.repository) : fixTargets(task, repositories);
    if (targets.length === 0) {
      fail('no-code');
      return { done: Promise.resolve() };
    }
    const run = track(taskId, 'fix', runId, host.timeoutMs?.fix ?? FIX_TIMEOUT_MS);
    const signal = run.controller.signal;
    const progress = every((text) =>
      write(changeFix(read(), taskId, runId, (current, latest) => (current.status === 'running' ? { ...latest, fix: { ...current, progress: text } } : latest))),
    );
    const buildFailure = failed?.failure?.log && why !== 'bug' && why !== 'security' && why !== 'screen-test'
      ? {
          pipeline: pipelineName ?? failed.pipelineId,
          ...(failed.failure.step ? { step: failed.failure.step } : {}),
          ...(failed.failure.summary ? { summary: failed.failure.summary } : {}),
          log: failed.failure.log,
        }
      : undefined;
    const reproduction =
      task.reproduction?.status === 'done' && task.reproduction.verdict && task.reproduction.explanation
        ? { verdict: task.reproduction.verdict, explanation: task.reproduction.explanation, where: task.reproduction.where ?? [] }
        : undefined;

    const done = (async () => {
      // A branch de cada repositório, numa pasta à parte, a partir da base como está no servidor.
      const prepared: Array<{ repository: RepositoryDef; worktree: string; branch: FixBranch }> = [];
      for (const repository of targets) {
        // Um hotfix corrige a partir de produção, e a correção vai para produção (pelo "Subir agora" do hotfix).
        const prod = task.hotfix?.bases.find((each) => each.repositoryId === repository.id)?.base;
        // A branch que a tarefa já usa, senão a escolhida em "Resolver com o agente" (produção, por padrão).
        const from = solveBaseOf(task, repository);
        const base = prod ?? from ?? repository.baseBranch;
        const target = prod ?? (repository.environmentBranches.dev || base);
        const { worktree } = await prepareFix({ path: repository.localPath, base, branch, signal });
        prepared.push({ repository, worktree, branch: { repository: repository.name, branch, base: target, changedFiles: [] } });
      }
      write(changeFix(read(), taskId, runId, (current, latest) => ({ ...latest, fix: { ...current, progress: t.agentWork.fixing, branches: prepared.map((each) => each.branch) } })));

      // O teste de tela roda na cópia da correção: o app monta o comando (`screenTestCommand`), nunca o log nem a IA.
      const screenRun: { status: 'passed' | 'failed' | 'not-run' } = { status: 'not-run' };
      const runTests = services.repos?.runTests?.bind(services.repos);
      const screenTest =
        screen && runTests
          ? {
              file: screen.file,
              ...(screen.title ? { title: screen.title } : {}),
              error: screen.error,
              async run(name: string, runSignal?: AbortSignal) {
                const each = prepared.find((candidate) => candidate.repository.name === name);
                if (!each) return { status: 'not-run' as const };
                const ran = await runTests({ path: each.worktree, branch, command: screenTestCommand(screen), signal: runSignal ?? signal });
                screenRun.status = ran.status;
                return ran;
              },
            }
          : undefined;

      const answer = await ai.fix!(
        {
          ...briefing(read(), task, system, targets, 'fixer'),
          repositories: prepared.map((each) => ({ name: each.repository.name, path: each.worktree, branch })),
          ...(reproduction ? { reproduction } : {}),
          ...(buildFailure ? { buildFailure } : {}),
          // Os critérios já em teste (aba Qualidade): o agente cria os arquivos e programa até passarem.
          ...acceptanceFor(task),
          // A especificação aprovada antes de começar: o agente a segue (ideia 4, 15/12).
          ...(approvedSpec(task) ? { spec: specForAgent(approvedSpec(task)!) } : {}),
          ...(alert ? { securityAlert: alertForFix(alert) } : {}),
          ...(screenTest ? { screenTest } : {}),
          maxCredits: creditsOf(snapshot) * FIX_CREDITS_FACTOR,
        },
        progress,
        signal,
      );
      if (signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      spend(answer.credits, cost);
      const told = { summary: answer.summary, check: answer.check, credits: answer.credits, model: answer.model, ...(screen && answer.verdict ? { verdict: answer.verdict } : {}) };
      // Teste de tela: a tela quebrou de verdade, ou o teste ainda não passa aqui. Nada sai do computador.
      if (screen && answer.verdict !== 'test-outdated') {
        fail(answer.verdict === 'app-broken' ? 'screen-broken' : 'no-changes', told);
        return;
      }
      if (screen && screenRun.status !== 'passed') {
        fail('screen-not-passing', told);
        return;
      }

      // Grava e envia só o que mudou; um repositório sem mudança fica de fora.
      write(changeFix(read(), taskId, runId, (current, latest) => ({ ...latest, fix: { ...current, ...told, progress: t.agentWork.sending } })));
      // Antes de enviar, o que o agente escreveu passa pela procura de segredos: no modo "bloquear", nada sai.
      const check = await checkSecrets(services, read(), prepared.map((each) => ({ repository: each.repository.name, path: each.worktree, worktree: true, branch })), allowedOf(read().tasks.find((candidate) => candidate.id === taskId)), signal);
      write(changeTask(read(), taskId, (current) => withSecretScan(current, check, 'agent', host.context().now)));
      if (check.findings.length > 0) write(addAlerts(read(), [secretAlert(task, check, t.app.secrets.where.agent)], host.context()));
      if (check.blocked) {
        fail('secret-found', told);
        return;
      }
      if (options.hold) {
        // A esteira: o código fica só aqui, nas pastas à parte, até a pessoa aprovar o envio.
        const diffOf = services.repos?.outgoingDiff?.bind(services.repos);
        const changed: Array<{ repository: RepositoryDef; worktree: string; branch: FixBranch }> = [];
        for (const each of prepared) {
          const diff = diffOf ? await diffOf({ path: each.worktree, worktree: true, signal }).catch(() => 'unknown') : 'unknown';
          const files = [...diff.matchAll(/^diff --git a\/(\S+)/gm)].map((match) => match[1]!);
          if (diff.trim()) changed.push({ ...each, branch: { ...each.branch, changedFiles: files } });
        }
        if (changed.length === 0) {
          fail('no-changes', { ...told, branches: [] });
          return;
        }
        const now = host.context().now;
        write(
          changeFix(read(), taskId, runId, (current, latest) => ({
            ...latest,
            history: [{ at: now, text: t.esteira.history.held(branch) }, ...latest.history],
            fix: {
              ...current,
              ...told,
              branches: changed.map((each) => each.branch),
              held: changed.map((each) => ({ repositoryId: each.repository.id, worktree: each.worktree })),
              progress: undefined,
              finishedAt: now,
              status: 'done',
              draft: true,
            },
          })),
        );
        return;
      }
      const intro = [
        ...(why === 'build' && pipelineName ? [t.agentWork.prBroke(pipelineName, failed?.failure?.summary), ''] : []),
        ...(why === 'bug' && reproduction ? [t.autopilot.bug.prReproduced(reproduction.explanation), ''] : []),
        ...(alert ? [t.security.prIntro(alert.title, t.security.severity[alert.severity]), ''] : []),
        ...(screen ? [t.screenTest.prIntro(screen.file), ''] : []),
      ];
      await publishPrepared({
        taskId,
        runId,
        task,
        prepared,
        branch,
        told,
        summary: answer.summary,
        check: answer.check,
        intro,
        footer: why === 'bug' ? t.autopilot.bug.prFooter : options.auto ? t.agentWork.prFooterAuto : t.agentWork.prFooter,
        draft: Boolean(options.draft),
        pullRequests: !task.hotfix,
        signal,
        fail,
      });
    })()
      .catch((error: unknown) => {
        if (error instanceof PrevalidationError) spend(error.credits, cost);
        if (!run.timedOut() && (signal.aborted || isAbort(error))) {
          write(
            changeFix(read(), taskId, runId, (current, latest) => ({
              ...latest,
              fix: { ...current, status: disposed ? 'interrupted' : 'cancelled', progress: undefined, finishedAt: host.context().now },
            })),
          );
          return;
        }
        if (error instanceof FixError) return fail(error.kind, error.detail ? { detail: error.detail } : {});
        fail(readingProblem(error, run.timedOut()));
      })
      .finally(run.end);
    return { done };
  }

  /**
   * Grava e envia o que o agente mudou em cada pasta à parte, abre o pull
   * request de cada repositório ligado ao card e manda a IA revisar. Um
   * repositório sem mudança fica de fora; nenhum com mudança: a correção falha.
   */
  async function publishPrepared(input: {
    taskId: string;
    runId: string;
    task: Task;
    prepared: ReadonlyArray<{ repository: RepositoryDef; worktree: string; branch: FixBranch }>;
    branch: string;
    told: Partial<FixWork>;
    summary: string;
    check: readonly string[];
    intro: readonly string[];
    footer: string;
    draft: boolean;
    pullRequests: boolean;
    signal: AbortSignal;
    fail: (problem: FixProblem, extra?: Partial<FixWork>) => void;
  }): Promise<void> {
    const { taskId, runId, task, prepared, branch, told, signal, fail } = input;
    const publishFix = services.repos!.publishFix!.bind(services.repos);
    const message = `${fixTitle(task)}\n\n${input.summary}`;
    const sent: Array<{ repository: RepositoryDef; branch: FixBranch }> = [];
    for (const each of prepared) {
      const { changedFiles } = await publishFix({ worktree: each.worktree, branch, message, signal });
      if (changedFiles.length > 0) sent.push({ repository: each.repository, branch: { ...each.branch, changedFiles } });
    }
    if (sent.length === 0) {
      fail('no-changes', { ...told, branches: [] });
      return;
    }

    // O pull request de cada um, ligado ao card. A pessoa revisa e aprova no Azure.
    const org = variableValue(read().variables, 'AZURE_DEVOPS_ORG');
    const createPullRequest = services.azure?.createPullRequest?.bind(services.azure);
    let prProblem: string | undefined;
    // Num hotfix, o pull request para produção é o do "Subir agora", com o motivo: aqui só a branch.
    if (org && createPullRequest && input.pullRequests) {
      const description = [
        ...input.intro,
        input.summary,
        ...(input.check.length > 0 ? ['', t.agentWork.prCheck, ...input.check.map((line) => `- ${line}`)] : []),
        // Quem revisa entende o porquê: a especificação aprovada vai junto no pull request.
        ...(approvedSpec(task) ? ['', specAsText(approvedSpec(task)!, t.spec.prHeading, t.spec.labels)] : []),
        '',
        input.footer,
      ].join('\n');
      for (const each of sent) {
        try {
          each.branch.pullRequest = await createPullRequest(org, each.repository.azureProject, each.repository.name, {
            source: branch,
            target: each.branch.base,
            title: fixTitle(task),
            description,
            ...(task.cardId ? { workItemId: task.cardId } : {}),
            ...(input.draft ? { draft: true } : {}),
          });
        } catch (error) {
          prProblem = String((error as Error)?.message ?? error).slice(0, 300);
        }
      }
    }

    const now = host.context().now;
    const branches = sent.map((each) => each.branch);
    write(
      changeFix(read(), taskId, runId, (current, latest) => {
        const { held: _held, ...rest } = current;
        return {
          ...latest,
          // A branch da correção vira a branch da tarefa nesses repositórios: o resto do app (promoção, subida) a segue.
          repositories: [
            ...latest.repositories.filter((entry) => !sent.some((each) => each.repository.id === entry.repositoryId)),
            ...sent.map((each) => ({ repositoryId: each.repository.id, branch, unsentChanges: 0, changedFiles: each.branch.changedFiles.length })),
          ],
          history: [{ at: now, text: t.agentWork.history.fixed(branch) }, ...latest.history],
          fix: {
            ...rest,
            ...told,
            branches,
            progress: undefined,
            finishedAt: now,
            ...(prProblem ? { status: 'failed', problem: 'pr-failed', detail: prProblem } : { status: 'done' }),
          },
        };
      }),
    );

    // O pull request aberto passa pela revisão da IA antes de alguém olhar.
    const opened = sent.filter((each) => each.branch.pullRequest);
    // Cada PR aberto entra em "O que o Maestro fez por você", com "Desfazer" (abandonar o PR).
    for (const each of opened) {
      const pr = each.branch.pullRequest!;
      write(
        recordDone(
          read(),
          {
            kind: 'fix-pr',
            text: t.done.did.fixPr(pr.id, each.repository.name, input.draft),
            taskId,
            url: pr.url,
            undo: { kind: 'abandon-pr', project: each.repository.azureProject, repository: each.repository.name, pullRequestId: pr.id },
          },
          host.context(),
        ),
      );
    }
    if (org && opened.length > 0) await reviewFix(taskId, runId, opened, org);
  }

  /**
   * A esteira: a pessoa aprovou o envio do código que ficou pronto aqui. Grava,
   * envia, abre o pull request como rascunho e manda a IA revisar. Resolve
   * quando termina; falha com o motivo, para a esteira mostrar.
   */
  async function sendHeldFix(taskId: string): Promise<void> {
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    const fix = task?.fix;
    if (!task || !fix?.held || fix.held.length === 0) throw new Error(t.esteira.nothingToSend);
    if (!services.repos?.publishFix) throw new NotAvailableError('startFix');
    const prepared = fix.held.flatMap((each) => {
      const repository = snapshot.repositories.find((candidate) => candidate.id === each.repositoryId);
      const branch = repository ? fix.branches.find((candidate) => candidate.repository === repository.name) : undefined;
      return repository && branch ? [{ repository, worktree: each.worktree, branch }] : [];
    });
    const branch = prepared[0]?.branch.branch;
    if (!branch) throw new Error(t.esteira.nothingToSend);
    let problem: string | undefined;
    const fail = (kind: FixProblem, extra: Partial<FixWork> = {}): void => {
      problem = kind;
      write(
        changeFix(read(), taskId, fix.runId, (current, latest) => ({
          ...latest,
          history: [{ at: host.context().now, text: t.agentWork.history.fixFailed }, ...latest.history],
          fix: { ...current, ...extra, status: 'failed', progress: undefined, finishedAt: host.context().now, problem: kind },
        })),
      );
    };
    write(changeFix(read(), taskId, fix.runId, (current, latest) => ({ ...latest, fix: { ...current, progress: t.agentWork.sending } })));
    await publishPrepared({
      taskId,
      runId: fix.runId,
      task,
      prepared,
      branch,
      told: {},
      summary: fix.summary ?? fixTitle(task),
      check: fix.check ?? [],
      intro: [],
      footer: t.agentWork.prFooter,
      draft: true,
      pullRequests: !task.hotfix,
      signal: AbortSignal.timeout(REVIEW_TIMEOUT_MS),
      fail,
    });
    const after = read().tasks.find((candidate) => candidate.id === taskId)?.fix;
    if (problem || after?.status === 'failed') throw new Error(after?.detail ?? t.esteira.sendFailed);
  }

  /* ------------------------------------ a revisão do pull request da correção */

  function setFixReview(taskId: string, runId: string, review: FixReview, history?: string): void {
    const at = host.context().now;
    write(
      changeFix(read(), taskId, runId, (current, latest) => ({
        ...latest,
        ...(history ? { history: [{ at, text: history }, ...latest.history] } : {}),
        fix: { ...current, review },
      })),
    );
  }

  /* --------------------------------------------- Escrever roteiro de teste */

  function changeTestPlan(snapshot: Snapshot, taskId: string, runId: string, change: (run: TestPlan, task: Task) => Task): Snapshot {
    return changeTask(snapshot, taskId, (task) => (task.testPlan?.runId === runId ? change(task.testPlan, task) : task));
  }

  function beginTestPlan(taskId: string, options: { auto?: boolean } = {}): { done: Promise<void> } {
    const snapshot = read();
    const ai = needAi(snapshot, 'writeTestPlan');
    const cost = { taskId, kind: 'test-plan', provider: aiTarget(snapshot), ...(options.auto ? { auto: true } : {}) } as const;
    const { task, system, repositories } = scope(snapshot, taskId);
    const context = host.context();
    const runId = context.newId('tp');
    write(changeTask(read(), taskId, (current) => ({ ...current, testPlan: { runId, status: 'running', startedAt: context.now, progress: t.testPlan.reading } })));
    const refuse = (problem: PrevalidationProblem): void =>
      write(
        changeTestPlan(read(), taskId, runId, (run, current) => ({
          ...current,
          history: [{ at: host.context().now, text: t.testPlan.history.failed }, ...current.history],
          testPlan: { ...run, status: 'failed', progress: undefined, finishedAt: host.context().now, problem },
        })),
      );
    if (!system?.aiAllowed) {
      refuse('not-allowed');
      return { done: Promise.resolve() };
    }
    if (repositories.length === 0) {
      refuse('no-code');
      return { done: Promise.resolve() };
    }

    // O que a validação e a correção já disseram ajuda a achar o caminho na tela e o que conferir.
    const seen = task.reproduction;
    const reproduction = seen?.status === 'done' && seen.explanation ? { explanation: seen.explanation, steps: seen.steps ?? [] } : undefined;
    const fixed = task.fix;
    const fix =
      fixed?.summary && (fixed.status === 'done' || fixed.branches.length > 0)
        ? { summary: fixed.summary, check: fixed.check ?? [], changedFiles: fixed.branches.flatMap((branch) => branch.changedFiles.map((file) => `${branch.repository}/${file}`)) }
        : undefined;

    const run = track(taskId, 'testPlan', runId, host.timeoutMs?.testPlan ?? TEST_PLAN_TIMEOUT_MS);
    const progress = every((text) =>
      write(changeTestPlan(read(), taskId, runId, (current, latest) => (current.status === 'running' ? { ...latest, testPlan: { ...current, progress: text } } : latest))),
    );
    const done = ai.writeTestPlan!(
      {
        ...briefing(snapshot, task, system, repositories, 'tester'),
        repositories: repositories.map((repository) => ({ name: repository.name, path: repository.localPath, branch: repository.localBranch })),
        ...(reproduction ? { reproduction } : {}),
        ...(fix ? { fix } : {}),
        // Quem pode ser afetado (aba Qualidade): o roteiro confere que continuam funcionando.
        ...(task.quality?.impact?.items.length ? { impact: impactLines(task.quality.impact.items, snapshot.systems, 12) } : {}),
        maxCredits: creditsOf(snapshot),
      },
      progress,
      run.controller.signal,
    )
      .then((answer) => {
        if (run.controller.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        const now = host.context().now;
        write(
          changeTestPlan(read(), taskId, runId, (current, latest) => ({
            ...latest,
            history: [{ at: now, text: t.testPlan.history.written(answer.cases.length) }, ...latest.history],
            testPlan: {
              runId: current.runId,
              status: 'done',
              startedAt: current.startedAt,
              finishedAt: now,
              intro: answer.intro,
              before: answer.before,
              cases: answer.cases,
              credits: answer.credits,
              model: answer.model,
            },
          })),
        );
        spend(answer.credits, cost);
      })
      .catch((error: unknown) => {
        if (error instanceof PrevalidationError) spend(error.credits, cost);
        if (!run.timedOut() && (run.controller.signal.aborted || isAbort(error))) {
          write(
            changeTestPlan(read(), taskId, runId, (current, latest) => ({
              ...latest,
              testPlan: { ...current, status: disposed ? 'interrupted' : 'cancelled', progress: undefined, finishedAt: host.context().now },
            })),
          );
          return;
        }
        refuse(readingProblem(error, run.timedOut()));
      })
      .finally(run.end);
    return { done };
  }

  /** A planilha do roteiro vai como anexo no card, e um comentário avisa quem acompanha o card. */
  async function attachTestPlan(taskId: string, options: { auto?: boolean } = {}): Promise<void> {
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    const plan = task.testPlan;
    if (plan?.status !== 'done' || !plan.cases?.length) throw new Error('This task has no test plan.');
    const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
    const project = task.card ? projectOfCard(task.card.url) : undefined;
    if (!org || !project || task.cardId === undefined) throw new Error(t.testPlan.noCard);
    const attachFile = services.azure?.attachFile?.bind(services.azure);
    if (!attachFile) throw new NotAvailableError('attachTestPlan');
    const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
    const file = testPlanFileName(task);
    const data = testPlanXlsx({ task, plan, ...(system ? { system: system.name } : {}) });
    const comment = t.testPlan.comment(file, plan.cases.length);
    await attachFile(org, project, task.cardId, { name: file, data, comment });
    const commentId = await services.azure!.saveComment(org, project, task.cardId, `<p>${escapeHtml(comment)} <i>(Maestro)</i></p>`);
    if (options.auto) {
      write(
        recordDone(
          read(),
          {
            kind: 'card-comment',
            text: t.done.did.testPlanAttached(task.cardId),
            taskId,
            ...(task.card?.url ? { url: task.card.url } : {}),
            ...(commentId ? { undo: { kind: 'delete-comment' as const, project, cardId: task.cardId, commentId } } : {}),
          },
          host.context(),
        ),
      );
    }
    const now = host.context().now;
    write(
      changeTestPlan(read(), taskId, plan.runId, (current, latest) => ({
        ...latest,
        history: [{ at: now, text: t.testPlan.history.attached(file) }, ...latest.history],
        testPlan: { ...current, attached: { at: now, file } },
      })),
    );
  }

  /**
   * "Enviar roteiro ao cliente": o roteiro de teste vai anexado ao card, com um
   * comentário para quem valida, e a tarefa passa a esperar o resultado do
   * cliente. Sem roteiro pronto, o especialista em teste escreve antes.
   */
  async function sendTestScript(taskId: string): Promise<void> {
    let task = read().tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    if (task.testPlan?.status !== 'done') {
      await beginTestPlan(taskId).done;
      task = read().tasks.find((candidate) => candidate.id === taskId);
      if (task?.testPlan?.status !== 'done') throw new Error(t.autopilot.testPlan.notWritten);
    }
    if (!task.testPlan.attached) await attachTestPlan(taskId);
    const now = host.context().now;
    write(
      changeTask(read(), taskId, (current) => ({
        ...current,
        clientValidation: 'waiting',
        clientValidationSince: now,
        history: [{ at: now, text: t.autopilot.testPlan.history.sent }, ...current.history],
      })),
    );
  }

  /**
   * A IA lê o que a correção muda sobre a branch de destino, como na revisão
   * de uma subida, e o resultado vira um comentário em cada pull request. Não
   * segura nada: o pull request da correção nunca junta sozinho.
   */
  async function reviewFix(taskId: string, runId: string, opened: ReadonlyArray<{ repository: RepositoryDef; branch: FixBranch }>, org: string): Promise<void> {
    const snapshot = read();
    if (reviewModeOf(variableValue(snapshot.variables, 'REVISAO_IA')) === 'desligada') return;
    const ai = aiOf(services, snapshot)?.service;
    const reviewCheckout = services.repos?.reviewCheckout?.bind(services.repos);
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    const system = snapshot.systems.find((candidate) => candidate.id === task?.systemId);
    if (!ai?.reviewChanges || !reviewCheckout || !task || !system?.aiAllowed) return;
    const where = t.environment.dev;
    const cost = { taskId, kind: 'review', provider: aiTarget(snapshot) } as const;
    setFixReview(taskId, runId, { status: 'running', at: host.context().now, findings: [] });
    const signal = AbortSignal.timeout(host.timeoutMs?.fix ?? REVIEW_TIMEOUT_MS);
    try {
      const inputs: ReviewInput['repositories'] = [];
      for (const { repository, branch } of opened) {
        const checkout = await reviewCheckout({ path: repository.localPath, source: branch.branch, target: branch.base, signal });
        inputs.push({ name: repository.name, path: checkout.worktree, branch: branch.branch, target: branch.base, files: checkout.files, diff: checkout.diff, truncated: checkout.truncated });
      }
      const followUps = snapshot.pending.filter((item) => item.taskId === task.id).map((item) => item.text);
      const { notes, model, instructions } = briefing(snapshot, task, system, opened.map((each) => each.repository), 'code-reviewer');
      const answer = await ai.reviewChanges(
        {
          notes,
          model,
          ...(instructions ? { instructions } : {}),
          task: { title: task.title, summary: task.summary, acceptance: task.acceptance, requestedBy: task.requestedBy, followUps },
          systemName: system.name,
          environment: where,
          repositories: inputs,
          maxCredits: creditsOf(snapshot),
        },
        () => undefined,
        signal,
      );
      spend(answer.credits, cost);
      const review: FixReview = {
        status: 'done',
        at: host.context().now,
        verdict: answer.verdict,
        summary: answer.summary,
        findings: answer.findings,
        credits: answer.credits,
        model: answer.model,
      };
      const thread = services.azure?.pullRequestThread?.bind(services.azure);
      let problem: string | undefined;
      if (thread) {
        for (const { repository, branch } of opened) {
          const pr = branch.pullRequest!;
          await thread(org, repository.azureProject, repository.name, pr.id, {
            text: reviewComment(review, repository.name, where, false, t.agentWork.review.commentFooter(answer.model)),
            status: answer.verdict === 'blocking' ? 'active' : 'closed',
          }).catch((error: unknown) => {
            problem = String((error as Error)?.message ?? error).slice(0, 300);
          });
        }
      }
      setFixReview(taskId, runId, { ...review, ...(problem ? { detail: problem } : {}) }, t.agentWork.history.reviewed(t.prReview.verdict[answer.verdict]));
    } catch (error) {
      if (error instanceof PrevalidationError) spend(error.credits, cost);
      setFixReview(taskId, runId, { status: 'failed', at: host.context().now, findings: [], detail: String((error as Error)?.message ?? error).slice(0, 300) });
    }
  }

  /* ------------------------------------------------- o build quebrou sozinho */

  function fixBrokenBuild(runId: string): { done: Promise<void> } | undefined {
    if (disposed) return undefined;
    const snapshot = read();
    const task = autoFixTarget(snapshot, runId);
    if (!task) return undefined;
    // Sozinho, só quando dá para corrigir: a IA pode ler o código e ele está neste computador.
    const { system, repositories } = scope(snapshot, task.id);
    if (!system?.aiAllowed || repositories.length === 0) return undefined;
    const run = snapshot.runs.find((candidate) => candidate.id === runId)!;
    const pipeline = snapshot.pipelines.find((candidate) => candidate.id === run.pipelineId)?.name ?? run.pipelineId;
    let started: { done: Promise<void> };
    try {
      started = beginFix(task.id, { auto: true, why: 'build' });
    } catch {
      // Sem IA que corrige, sem Git ou sem repositório: o botão continua lá para quando der.
      return undefined;
    }
    const at = host.context().now;
    const now = read();
    write({
      ...changeTask(now, task.id, (current) => ({ ...current, history: [{ at, text: t.agentWork.history.autoFix(pipeline) }, ...current.history] })),
      runs: now.runs.map((candidate) => (candidate.id === runId ? { ...candidate, autoFixAt: at } : candidate)),
    });
    return started;
  }

  return {
    beginReproduction,
    beginFix,
    sendHeldFix,
    fixBrokenBuild,
    beginTestPlan,
    async writeTestPlan(taskId) {
      beginTestPlan(taskId);
    },
    attachTestPlan,
    sendTestScript,
    async validateWithAi(taskId) {
      beginReproduction(taskId);
    },
    async startFix(taskId, options) {
      beginFix(taskId, { ...(options?.draft ? { draft: true } : {}), ...(options?.why ? { why: options.why } : {}) });
    },
    async stopAgentWork(taskId, work) {
      runs.get(key(taskId, work))?.controller.abort();
    },
    dispose() {
      disposed = true;
      for (const { controller } of runs.values()) controller.abort();
    },
  };
}
