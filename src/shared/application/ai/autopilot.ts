import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { BranchResolution, CardMessage, PrReplies, PrReply, RepositoryDef, Task } from '../../domain/model';
import type { AutoAgentId, AutoMode } from '../../domain/ai/autopilot';
import { autoModeOf, autopilotCanSpend, needsTestPlan, needsTestPlanAttached, nextBugStep } from '../../domain/ai/autopilot';
import { resumedByAutomatic } from '../../domain/ai/resume';
import { readCardMessagesAnswer, readCommitMessageAnswer, readStoppedNoteAnswer } from '../../domain/ai/assist';
import { prevalidationBlocker } from '../../domain/tasks/auto';
import { needsBringBack } from '../../domain/delivery/drift';
import { escapeHtml, projectOfCard } from '../../domain/tasks/cards';
import { aiTarget, modelFor } from '../../domain/ai/ai-provider';
import { withTaskSpend } from '../../domain/tasks/cost';
import type { AiSpendKind } from '../../domain/tasks/cost';
import { withAutomaticCredits } from '../../domain/tasks/usage';
import { noteLabel, pickNotes, systemSummary } from '../../domain/brain/brain-search';
import { variableValue } from '../../domain/connections/variables';
import { changeTask } from '../../domain/connections/connected-state';
import * as change from '../../domain/tasks/transitions';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { recordDone } from '../../domain/control/done';
import type { DoneDraft } from '../../domain/control/done';
import { t } from '../../presentation/textos';
import { allowedOf, checkSecrets, secretAlert, withSecretScan } from '../review/secret-guard';
import { addAlerts } from '../../domain/control/alerts';
import { aiOf } from './ai';
import type { AgentActions } from './agents';
import type { DriftActions } from '../delivery/drift';
import type { FreshnessActions } from '../tasks/freshness';
import { PrevalidationError } from '../ports';
import type { AiService, AssistInput, FixInput, Services } from '../ports';
import { guideText } from '../../domain/ai/agent-guides';
import { jobIdOf, parallelLimitOf, sameQueue, sortWaiting } from '../../domain/ai/parallel';
import type { AgentJob, AgentJobKind, AgentQueue } from '../../domain/ai/parallel';

/** As regras escritas pela pessoa na tela Agentes, quando há alguma. */
const withInstructions = (instructions: string | undefined): { instructions?: string } => (instructions ? { instructions } : {});

/**
 * Os agentes automáticos (`domain/ai/autopilot`): o que o app faz sozinho, de
 * tempos em tempos e quando algo acontece, sem esperar um clique. Cada um
 * respeita o modo escolhido na tela Agentes e o limite de créditos do dia, e
 * nunca faz duas vezes a mesma coisa.
 *
 * Os trabalhos longos da IA (seguir um bug, ajustar uma revisão, resolver um
 * conflito, escrever o roteiro) andam juntos até o limite escolhido na tela
 * Agentes (`domain/ai/parallel`), cada um na sua cópia do repositório e nunca
 * dois na mesma tarefa; o que passa do limite espera na fila. Os curtos (ler
 * os recados do card, abrir um pull request de volta para a dev) vão em toda
 * conferida.
 */

export interface AutopilotHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  agents: Pick<AgentActions, 'beginReproduction' | 'beginFix' | 'beginTestPlan' | 'attachTestPlan'>;
  drift?: Pick<DriftActions, 'bringBackDrift'>;
  freshness?: Pick<FreshnessActions, 'updateTaskBranch'>;
  /** O que espera para ir aos cards ("onde parei") vai agora. */
  sendToCards?(): void;
  /** De quanto em quanto tempo os comentários de cada card são lidos. */
  cardEveryMs?: number;
  /** De quanto em quanto tempo os pull requests de cada tarefa são lidos. */
  prEveryMs?: number;
  /** Quanto tempo um trabalho da IA que muda código pode levar. */
  timeoutMs?: number;
  /** Quando um trabalho longo termina, a vaga é ocupada logo (sem esperar a próxima conferida). Ligado no app; os testes conferem uma a uma. */
  refill?: boolean;
}

export type AutopilotActions = Pick<MaestroApi, 'cardMessageAction' | 'useBranchResolution' | 'sendReviewReplies'> & {
  /** Uma conferida de todos os agentes; não começa outra enquanto uma estiver em andamento. */
  tick(): Promise<void>;
  /** A pessoa saiu de uma tarefa (para outra): sem "onde parei", a IA escreve. */
  leftTask(taskId: string): Promise<void>;
  /** Antes de "Enviar alterações": o que está sem commit vira um commit com a mensagem da IA. */
  commitBeforeSend(taskId: string): Promise<void>;
  /** Espera o que está em andamento terminar (para os testes). */
  idle(): Promise<void>;
  dispose(): void;
};

const CARD_EVERY_MS = 10 * 60_000;
const PR_EVERY_MS = 5 * 60_000;
const ASSIST_TIMEOUT_MS = 2 * 60_000;
const CODE_TIMEOUT_MS = 20 * 60_000;
/** Na primeira leitura de um card, só os comentários destes últimos dias contam como novos. */
const FIRST_LOOK_DAYS = 3;
const DEFAULT_CREDITS = 50;
/**
 * Um sinal do app no texto: o que o próprio Maestro escreveu não é recado de
 * ninguém. Vale o nome antigo (mharness), dos comentários de antes da troca, e
 * as assinaturas do nome novo, "(respondido pelo Maestro)", "(Maestro)": a
 * palavra solta não basta, porque uma pessoa pode falar do Maestro num recado.
 */
const BY_APP = /mharness|(?:\bpelo |\bno |\()Maestro\b/i;

export function autopilotActions(host: AutopilotHost): AutopilotActions {
  const { read, write, services } = host;
  let ticking: Promise<void> | null = null;
  let disposed = false;
  const working = new Set<Promise<unknown>>();
  const cardLookedAt = new Map<string, number>();
  const prLookedAt = new Map<string, number>();
  /** O que já foi tentado nesta sessão e não deve ser tentado de novo a cada conferida. */
  const tried = new Set<string>();
  /** Os trabalhos longos rodando agora, por `tipo:tarefa`. */
  const running = new Map<string, AgentJob>();
  /** Os que esperam vaga nesta conferida, e desde quando esperam (fica entre as conferidas). */
  let waiting: AgentJob[] = [];
  const waitingSince = new Map<string, string>();

  const now = (): Date => new Date(host.context().now);
  const modeOf = (id: AutoAgentId): AutoMode => autoModeOf(read().settings, id);
  const orgOf = (): string | undefined => variableValue(read().variables, 'AZURE_DEVOPS_ORG');
  const taskOf = (taskId: string): Task | undefined => read().tasks.find((candidate) => candidate.id === taskId);
  const creditsOf = (snapshot: Snapshot): number => Number(variableValue(snapshot.variables, 'COPILOT_LIMITE_CREDITOS')) || DEFAULT_CREDITS;
  const track = <T>(work: Promise<T>): Promise<T> => {
    working.add(work);
    void work.finally(() => working.delete(work)).catch(() => undefined);
    return work;
  };

  /* ------------------------------------------------ a fila dos agentes */

  const limitOf = (): number => parallelLimitOf(read().settings);
  const busyTask = (taskId: string): boolean => [...running.values()].some((job) => job.taskId === taskId);
  const hasSlot = (): boolean => running.size < limitOf();

  /** A fila como a tela mostra; só escreve quando mudou. */
  function publishQueue(): void {
    const queue: AgentQueue = { limit: limitOf(), running: [...running.values()], waiting: sortWaiting(waiting) };
    const snapshot = read();
    if (sameQueue(snapshot.agentQueue, queue)) return;
    write({ ...snapshot, agentQueue: queue });
  }

  /** Sem vaga: o trabalho espera na fila (e diz desde quando). */
  function wait(kind: AgentJobKind, taskId: string): void {
    const id = jobIdOf(kind, taskId);
    if (waiting.some((job) => job.id === id)) return;
    const since = waitingSince.get(id) ?? host.context().now;
    waitingSince.set(id, since);
    waiting.push({ id, kind, taskId, since });
  }

  /** Ocupa uma vaga com um trabalho longo que já começou; ela se solta quando ele termina. */
  function occupy(kind: AgentJobKind, taskId: string, work: Promise<unknown>, launched: Array<Promise<unknown>>): void {
    const id = jobIdOf(kind, taskId);
    running.set(id, { id, kind, taskId, since: host.context().now });
    waitingSince.delete(id);
    waiting = waiting.filter((job) => job.id !== id);
    publishQueue();
    const done = track(
      work
        .catch(() => undefined)
        .finally(() => {
          running.delete(id);
          publishQueue();
          if (host.refill && !disposed) void api.tick();
        }),
    );
    launched.push(done);
  }

  /** A IA, quando o sistema da tarefa deixa ela ler. */
  function aiFor(task: Task): AiService | undefined {
    const snapshot = read();
    const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
    if (!system?.aiAllowed) return undefined;
    return aiOf(services, snapshot)?.service;
  }

  function spend(taskId: string, kind: AiSpendKind, credits: number): void {
    if (credits <= 0) return;
    const snapshot = read();
    const used = { ...snapshot.aiUsage, used: snapshot.aiUsage.used + Math.ceil(credits) };
    const counted = { ...snapshot, aiUsage: withAutomaticCredits(used, credits, now()) };
    write(withTaskSpend(counted, taskId, { kind, provider: aiTarget(snapshot), credits, at: host.context().now }));
  }

  /** Um pedido curto à IA. `null` quando não deu: quem chamou segue sem ela. */
  async function assist(task: Task, input: AssistInput): Promise<unknown> {
    const ai = aiFor(task);
    if (!ai?.assist) return null;
    try {
      const asked = await ai.assist(input, AbortSignal.timeout(ASSIST_TIMEOUT_MS));
      spend(task.id, 'assist', asked.credits);
      return asked.answer;
    } catch {
      return null;
    }
  }

  /** Vai para "O que o Maestro fez por você". */
  function did(draft: DoneDraft): void {
    write(recordDone(read(), draft, host.context()));
  }

  function history(taskId: string, text: string, patch: (task: Task) => Task = (task) => task): void {
    const at = host.context().now;
    write(changeTask(read(), taskId, (task) => patch({ ...task, history: [{ at, text }, ...task.history] })));
  }

  /** Os repositórios da tarefa que estão neste computador, com a branch dela e a de desenvolvimento. */
  function placesOf(task: Task): Array<{ repository: RepositoryDef; branch: string; base: string }> {
    const snapshot = read();
    return task.repositories.flatMap((entry) => {
      const repository = snapshot.repositories.find((candidate) => candidate.id === entry.repositoryId && candidate.localPath);
      const base = repository ? repository.environmentBranches.dev || repository.baseBranch : '';
      return repository && base && entry.branch && entry.branch !== base ? [{ repository, branch: entry.branch, base }] : [];
    });
  }

  /** O que a IA leva sobre a tarefa quando vai mudar código. */
  function fixBriefing(task: Task, repositories: readonly RepositoryDef[]): Omit<FixInput, 'repositories' | 'maxCredits'> | null {
    const snapshot = read();
    const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
    if (!system) return null;
    const followUps = snapshot.pending.filter((item) => item.taskId === task.id).map((item) => item.text);
    const text = [task.title, task.summary, ...task.acceptance, ...followUps].join('\n');
    const summary = systemSummary(snapshot.brain, system.id);
    const inSummary = new Set(summary.map((note) => note.id));
    const matching = pickNotes(snapshot.brain, { systemId: system.id, repositoryIds: repositories.map((repository) => repository.id), text, exclude: inSummary });
    return {
      task: { title: task.title, summary: task.summary, acceptance: task.acceptance, requestedBy: task.requestedBy, followUps },
      systemName: system.name,
      notes: [...summary, ...matching].map((note) => ({ id: note.id, text: note.text, label: noteLabel(note), ...(inSummary.has(note.id) ? { summary: true } : {}) })),
      model: modelFor(snapshot, 'fixer'),
      ...withInstructions(guideText(snapshot.settings, 'fixer')),
    };
  }

  /* ------------------------------------------------------ o agente de bug */

  async function bugStep(launched: Array<Promise<unknown>>): Promise<void> {
    const mode = modeOf('bug');
    if (mode === 'desligado') return;
    for (const task of read().tasks) {
      const step = nextBugStep(task, mode);
      if (!step || prevalidationBlocker(read(), task.systemId) || busyTask(task.id)) continue;
      if (!hasSlot()) {
        wait('bug', task.id);
        continue;
      }
      if (!autopilotCanSpend(read(), now())) return;
      let started: { done: Promise<void> };
      try {
        started = step === 'reproduce' ? host.agents.beginReproduction(task.id, { auto: true }) : host.agents.beginFix(task.id, { auto: true, draft: true, why: 'bug' });
      } catch {
        // Sem IA que faça isso, ou sem Git: os botões continuam lá.
        continue;
      }
      const at = host.context().now;
      // O app tinha fechado no meio: este é o retorno, e ele acontece uma vez só (`domain/ai/resume`).
      const kind = step === 'reproduce' ? 'reproduction' : 'fix';
      const resumed = task[kind]?.status === 'interrupted';
      const said = resumed ? t.resume.auto[kind] : step === 'reproduce' ? t.autopilot.bug.history.reproduce : t.autopilot.bug.history.fix;
      history(task.id, said, (current) => {
        const marked = { ...current, autopilot: { ...current.autopilot, ...(step === 'reproduce' ? { reproducedAt: at } : { fixedAt: at }) } };
        return resumed ? resumedByAutomatic(marked, kind, at) : marked;
      });
      occupy('bug', task.id, started.done, launched);
    }
  }

  /* ------------------------------------------- o roteiro em homologação */

  async function testPlanStep(launched: Array<Promise<unknown>>): Promise<void> {
    const mode = modeOf('testPlan');
    if (mode === 'desligado') return;
    for (const task of read().tasks) {
      if (needsTestPlanAttached(task, mode) && !tried.has(`attach:${task.id}`)) {
        tried.add(`attach:${task.id}`);
        try {
          await host.agents.attachTestPlan(task.id, { auto: true });
          history(task.id, t.autopilot.testPlan.history.attached, (current) => ({ ...current, autopilot: { ...current.autopilot, attachedAt: host.context().now } }));
        } catch {
          // Sem card, ou o Azure recusou: o botão "Anexar ao card" continua lá.
        }
        continue;
      }
      if (!needsTestPlan(task, mode) || prevalidationBlocker(read(), task.systemId) || busyTask(task.id)) continue;
      if (!hasSlot()) {
        wait('testPlan', task.id);
        continue;
      }
      if (!autopilotCanSpend(read(), now())) return;
      const resumed = task.testPlan?.status === 'interrupted';
      let started: { done: Promise<void> };
      try {
        started = host.agents.beginTestPlan(task.id, { auto: true });
      } catch {
        continue;
      }
      history(task.id, resumed ? t.resume.auto.testPlan : t.autopilot.testPlan.history.auto, (current) => {
        const marked = { ...current, autopilot: { ...current.autopilot, testPlanAt: host.context().now } };
        return resumed ? resumedByAutomatic(marked, 'testPlan', host.context().now) : marked;
      });
      const taskId = task.id;
      occupy(
        'testPlan',
        taskId,
        started.done.then(() => {
          const plan = taskOf(taskId)?.testPlan;
          if (plan?.status === 'done' && plan.cases?.length) did({ kind: 'test-plan', text: t.done.did.testPlan(plan.cases.length), taskId });
        }),
        launched,
      );
    }
  }

  /* ----------------------------------------------- levar para a dev */

  async function driftStep(): Promise<void> {
    if (modeOf('driftBack') !== 'fazer' || !host.drift) return;
    for (const drift of read().drift ?? []) {
      for (const commit of drift.commits) {
        const key = `drift:${drift.repositoryId}:${commit.sha}`;
        if (!needsBringBack(commit) || drift.bringBack?.[commit.sha] || tried.has(key)) continue;
        tried.add(key);
        await host.drift.bringBackDrift({ repositoryId: drift.repositoryId, sha: commit.sha }).catch(() => undefined);
      }
    }
  }

  /* ---------------------------------------------------- recados do card */

  function setMessages(taskId: string, change: (task: Task) => Task['cardMessages']): void {
    write(changeTask(read(), taskId, (task) => ({ ...task, cardMessages: change(task) })));
  }

  /** Aplica um recado: um pedido vira pendência, uma resposta acrescenta critérios. */
  function applyMessage(taskId: string, message: CardMessage, alone = false): void {
    let snapshot = read();
    let pendingId: string | undefined;
    if (message.kind === 'request' && message.pending) {
      const added = change.addPending(snapshot, taskId, { text: message.pending, from: message.by, source: 'other' }, host.context());
      snapshot = added.snapshot;
      pendingId = added.result.id;
    }
    const additions = message.kind === 'answer' ? (message.acceptance ?? []) : [];
    const before = taskOf(taskId)?.acceptance ?? [];
    const fresh = additions.filter((line) => !before.some((known) => known.trim().toLowerCase() === line.trim().toLowerCase()));
    const at = host.context().now;
    write(
      changeTask(snapshot, taskId, (task) => {
        const known = new Set(task.acceptance.map((line) => line.trim().toLowerCase()));
        const fresh = additions.filter((line) => !known.has(line.trim().toLowerCase()));
        return {
          ...task,
          acceptance: [...task.acceptance, ...fresh],
          history: [{ at, text: t.autopilot.cardMessages.history.applied(message.by) }, ...task.history],
          cardMessages: task.cardMessages && {
            ...task.cardMessages,
            items: task.cardMessages.items.map((item) => (item.id === message.id ? { ...item, status: 'applied' } : item)),
          },
        };
      }),
    );
    // Sozinho (modo "Fazer"): vai para "O que o Maestro fez", com "Desfazer".
    if (alone && (pendingId || fresh.length > 0)) {
      did({
        kind: 'card-message',
        text: t.done.did.cardMessage(message.by, Boolean(pendingId), fresh.length),
        taskId,
        undo: { kind: 'card-message', taskId, ...(pendingId ? { pendingId } : {}), acceptance: fresh },
      });
    }
  }

  async function readCard(task: Task): Promise<void> {
    const azure = services.azure;
    const org = orgOf();
    const project = task.card ? projectOfCard(task.card.url) : undefined;
    if (!azure || !org || !project || task.cardId === undefined) return;
    const comments = await azure.comments(org, project, task.cardId);
    const known = task.cardMessages;
    const since = now().getTime() - FIRST_LOOK_DAYS * 86_400_000;
    const fresh = comments
      .filter((comment) => !comment.mine && !BY_APP.test(comment.text) && comment.text.trim())
      .filter((comment) => (known?.lastId !== undefined ? comment.id > known.lastId : !comment.at || new Date(comment.at).getTime() >= since))
      .sort((a, b) => a.id - b.id);
    const lastId = Math.max(known?.lastId ?? 0, ...comments.map((comment) => comment.id));
    const checkedAt = host.context().now;
    if (fresh.length === 0) {
      setMessages(task.id, (current) => ({ items: current.cardMessages?.items ?? [], ...(lastId > 0 ? { lastId } : {}), checkedAt }));
      return;
    }
    const questions = (task.prevalidation?.findings ?? []).filter((finding) => finding.section === 'questions').map((finding) => finding.text);
    const raw = await assist(task, {
      kind: 'card-messages',
      task: { title: task.title, summary: task.summary, acceptance: task.acceptance },
      questions,
      messages: fresh.map((comment) => ({ id: comment.id, by: comment.by ?? '', at: comment.at ?? '', text: comment.text.slice(0, 3000) })),
      model: modelFor(read(), 'writer'),
    });
    const read_ = raw === null ? null : readCardMessagesAnswer(raw, fresh.map((comment) => comment.id));
    const items: CardMessage[] = fresh.map((comment) => {
      const understood = read_?.find((each) => each.id === comment.id);
      return {
        id: comment.id,
        by: comment.by ?? '',
        at: comment.at ?? checkedAt,
        text: comment.text.slice(0, 3000),
        kind: understood?.kind ?? 'info',
        summary: understood?.summary ?? comment.text.replace(/\s+/g, ' ').trim().slice(0, 300),
        ...(understood?.acceptance ? { acceptance: understood.acceptance } : {}),
        ...(understood?.pending ? { pending: understood.pending } : {}),
        ...(understood?.reply ? { reply: understood.reply } : {}),
        status: 'new',
      };
    });
    setMessages(task.id, (current) => ({
      checkedAt,
      lastId,
      items: [...items.reverse(), ...(current.cardMessages?.items ?? [])].slice(0, 30),
      ...(raw === null && aiFor(task) ? { problem: 'ai' } : {}),
    }));
    // "Fazer": o que dá para aplicar sozinho vai para a tarefa. Uma resposta no card nunca vai sem a pessoa.
    if (modeOf('cardMessages') === 'fazer') {
      for (const item of items) if ((item.kind === 'request' && item.pending) || (item.kind === 'answer' && item.acceptance?.length)) applyMessage(task.id, item, true);
    }
  }

  async function cardStep(): Promise<void> {
    if (modeOf('cardMessages') === 'desligado' || !services.azure) return;
    const every = host.cardEveryMs ?? CARD_EVERY_MS;
    for (const task of read().tasks) {
      if (disposed) return;
      if (task.cardId === undefined || !task.card || task.stage === 'done' || task.card.category === 'completed' || task.card.category === 'removed') continue;
      if (Date.now() - (cardLookedAt.get(task.id) ?? 0) < every) continue;
      cardLookedAt.set(task.id, Date.now());
      await readCard(task).catch(() => undefined);
    }
  }

  /* --------------------------------------------------- resposta à revisão */

  const threadKey = (repository: string, pullRequestId: number, threadId: number): string => `${repository}#${pullRequestId}#${threadId}`;

  /** Os pull requests abertos da tarefa, com a branch de onde cada um sai. */
  function openPullRequests(task: Task): Array<{ repository: RepositoryDef; id: number; branch: string }> {
    const snapshot = read();
    const out: Array<{ repository: RepositoryDef; id: number; branch: string }> = [];
    const repositoryNamed = (name: string) => snapshot.repositories.find((candidate) => candidate.name === name && candidate.localPath);
    for (const environment of ['dev', 'hml'] as const) {
      const promotion = task.promotions[environment];
      if (!['pr-open', 'reviewing', 'review-blocked'].includes(promotion.status)) continue;
      for (const pr of promotion.pullRequests ?? []) {
        const repository = repositoryNamed(pr.repository);
        const entry = task.repositories.find((candidate) => candidate.repositoryId === repository?.id);
        // Para homologação, o pull request sai da dev: não é a branch da tarefa, e o agente não mexe nela.
        // Com commits ainda não enviados neste computador, o ajuste esperaria: enviar por cima deixaria a pessoa para trás.
        if (!pr.done && repository && entry?.branch && environment === 'dev' && entry.unsentChanges === 0) out.push({ repository, id: pr.id, branch: entry.branch });
      }
    }
    for (const fixBranch of task.fix?.status === 'done' ? task.fix.branches : []) {
      const repository = repositoryNamed(fixBranch.repository);
      if (repository && fixBranch.pullRequest && !out.some((each) => each.repository.id === repository.id && each.id === fixBranch.pullRequest!.id)) {
        out.push({ repository, id: fixBranch.pullRequest.id, branch: fixBranch.branch });
      }
    }
    return out;
  }

  function setReplies(taskId: string, runId: string, patch: (current: PrReplies) => PrReplies): void {
    write(changeTask(read(), taskId, (task) => (task.prReplies?.runId === runId ? { ...task, prReplies: patch(task.prReplies) } : task)));
  }

  /** Envia os ajustes e escreve as respostas: o que o modo `fazer` faz sozinho, e o botão do `propor`. */
  async function sendReplies(taskId: string): Promise<void> {
    const task = taskOf(taskId);
    const replies = task?.prReplies;
    const azure = services.azure;
    const org = orgOf();
    const publish = services.repos?.publishFix?.bind(services.repos);
    if (!task || !replies || !azure?.pullRequestThread || !org || !publish) return;
    const runId = replies.runId;
    setReplies(taskId, runId, (current) => ({ ...current, status: 'running', progress: t.autopilot.prReplies.sending }));
    try {
      // Antes de enviar, o que a IA ajustou passa pela procura de segredos: no modo "bloquear", nada sai.
      const check = await checkSecrets(services, read(), (replies.places ?? []).map((place) => ({ repository: place.repository, path: place.worktree, worktree: true, branch: place.branch })), allowedOf(task));
      write(changeTask(read(), taskId, (current) => withSecretScan(current, check, 'agent', host.context().now)));
      if (check.findings.length > 0) write(addAlerts(read(), [secretAlert(task, check, t.app.secrets.where.agent)], host.context()));
      if (check.blocked) {
        setReplies(taskId, runId, (current) => ({ ...current, status: 'failed', progress: undefined, problem: t.app.secrets.fixProblem }));
        return;
      }
      // O Git grava e envia só o que mudou; uma pasta sem mudança não manda nada.
      for (const place of replies.places ?? []) {
        await publish({ worktree: place.worktree, branch: place.branch, message: `${task.cardId ? `#${task.cardId} ` : ''}${t.autopilot.prReplies.commit(replies.replies.filter((reply) => reply.changed).length)}` });
      }
      const sent: PrReply[] = [];
      for (const reply of replies.replies) {
        if (reply.sentAt) {
          sent.push(reply);
          continue;
        }
        const project = read().repositories.find((candidate) => candidate.name === reply.repository)?.azureProject ?? '';
        await azure.pullRequestThread(org, project, reply.repository, reply.pullRequestId, {
          threadId: reply.threadId,
          text: `${reply.reply}\n\n${t.autopilot.prReplies.footer}`,
          status: reply.changed ? 'fixed' : 'active',
        });
        sent.push({ ...reply, sentAt: host.context().now });
      }
      const done = sent.length;
      setReplies(taskId, runId, (current) => ({ ...current, status: 'done', progress: undefined, finishedAt: host.context().now, replies: sent }));
      history(taskId, t.autopilot.prReplies.history.done(done));
      if (done > 0) did({ kind: 'pr-replies', text: t.done.did.prReplies(done), taskId });
    } catch (error) {
      setReplies(taskId, runId, (current) => ({ ...current, status: 'failed', progress: undefined, problem: String((error as Error)?.message ?? error).slice(0, 300) }));
    }
  }

  /** Lê as conversas dos pull requests da tarefa e, havendo comentário novo de revisor, ajusta e responde. */
  async function answerReview(task: Task): Promise<boolean> {
    const azure = services.azure;
    const org = orgOf();
    const prepare = services.repos?.prepareOnBranch?.bind(services.repos);
    const ai = aiFor(task);
    if (!azure?.pullRequestThreads || !org || !prepare || !ai?.fix) return false;
    const handled = task.prReplies?.handled ?? {};
    const fresh: Array<{ key: string; repository: RepositoryDef; branch: string; pullRequestId: number; threadId: number; commentId: number; author: string; text: string; path?: string; line?: number; earlier: string[] }> = [];
    for (const pr of openPullRequests(task)) {
      const threads = await azure.pullRequestThreads(org, pr.repository.azureProject, pr.repository.name, pr.id);
      for (const thread of threads) {
        if (thread.status !== 'active' && thread.status !== 'pending') continue;
        const people = thread.comments.filter((comment) => !comment.system);
        const last = people[people.length - 1];
        // Só a última palavra de um revisor pede resposta: se a última é da pessoa (ou do app), já foi respondida.
        if (!last || last.mine || BY_APP.test(last.text)) continue;
        const key = threadKey(pr.repository.name, pr.id, thread.id);
        if ((handled[key] ?? 0) >= last.id) continue;
        fresh.push({
          key,
          repository: pr.repository,
          branch: pr.branch,
          pullRequestId: pr.id,
          threadId: thread.id,
          commentId: last.id,
          author: last.by,
          text: last.text,
          ...(thread.path ? { path: thread.path } : {}),
          ...(thread.line ? { line: thread.line } : {}),
          earlier: people.slice(0, -1).map((comment) => `${comment.by}: ${comment.text}`).slice(-4),
        });
      }
    }
    if (fresh.length === 0) return false;
    if (!autopilotCanSpend(read(), now())) return false;

    const runId = host.context().newId('rr');
    const startedAt = host.context().now;
    const nextHandled = { ...handled, ...Object.fromEntries(fresh.map((each) => [each.key, each.commentId])) };
    write(
      changeTask(read(), task.id, (current) => ({
        ...current,
        prReplies: { runId, status: 'running', startedAt, progress: t.autopilot.prReplies.preparing, replies: [], handled: nextHandled },
      })),
    );
    try {
      // Uma pasta por branch de pull request, a partir do servidor: o que os revisores viram.
      const places = new Map<string, { repository: RepositoryDef; branch: string; worktree: string }>();
      for (const each of fresh) {
        const key = `${each.repository.id}:${each.branch}`;
        if (places.has(key)) continue;
        const { worktree } = await prepare({ path: each.repository.localPath, branch: each.branch });
        places.set(key, { repository: each.repository, branch: each.branch, worktree });
      }
      setReplies(task.id, runId, (current) => ({ ...current, progress: t.autopilot.prReplies.fixing }));
      const briefing = fixBriefing(task, [...places.values()].map((place) => place.repository));
      if (!briefing) throw new Error('no system');
      const answer = await ai.fix(
        {
          ...briefing,
          repositories: [...places.values()].map((place) => ({ name: place.repository.name, path: place.worktree, branch: place.branch })),
          reviewComments: fresh.map((each) => ({
            key: each.key,
            repository: each.repository.name,
            author: each.author,
            text: each.text,
            ...(each.path ? { path: each.path } : {}),
            ...(each.line ? { line: each.line } : {}),
            earlier: each.earlier,
          })),
          maxCredits: creditsOf(read()) * 2,
        },
        (text) => setReplies(task.id, runId, (current) => (current.status === 'running' ? { ...current, progress: text } : current)),
        AbortSignal.timeout(host.timeoutMs ?? CODE_TIMEOUT_MS),
      );
      spend(task.id, 'review-replies', answer.credits);
      const replies: PrReply[] = fresh.map((each) => {
        const said = answer.replies?.find((reply) => reply.key === each.key);
        return {
          repository: each.repository.name,
          pullRequestId: each.pullRequestId,
          threadId: each.threadId,
          commentId: each.commentId,
          author: each.author,
          comment: each.text.slice(0, 2000),
          ...(each.path ? { path: each.path } : {}),
          ...(each.line ? { line: each.line } : {}),
          reply: said?.reply ?? answer.summary,
          changed: said?.changed ?? false,
        };
      });
      setReplies(task.id, runId, (current) => ({
        ...current,
        status: 'ready',
        progress: undefined,
        summary: answer.summary,
        replies,
        credits: answer.credits,
        model: answer.model,
        places: [...places.values()].map((place) => ({
          repository: place.repository.name,
          worktree: place.worktree,
          branch: place.branch,
          changedFiles: [],
        })),
      }));
      history(task.id, t.autopilot.prReplies.history.ready(replies.length));
      if (modeOf('prReplies') === 'fazer') await sendReplies(task.id);
    } catch (error) {
      if (error instanceof PrevalidationError) spend(task.id, 'review-replies', error.credits);
      setReplies(task.id, runId, (current) => ({ ...current, status: 'failed', progress: undefined, finishedAt: host.context().now, problem: String((error as Error)?.message ?? error).slice(0, 300) }));
    }
    return true;
  }

  async function reviewStep(launched: Array<Promise<unknown>>): Promise<void> {
    if (modeOf('prReplies') === 'desligado' || !services.azure?.pullRequestThreads) return;
    const every = host.prEveryMs ?? PR_EVERY_MS;
    for (const task of read().tasks) {
      if (disposed) return;
      if (task.prReplies?.status === 'running' || task.prReplies?.status === 'ready' || busyTask(task.id)) continue;
      if (openPullRequests(task).length === 0) continue;
      if (Date.now() - (prLookedAt.get(task.id) ?? 0) < every) continue;
      if (!hasSlot()) {
        wait('review', task.id);
        continue;
      }
      prLookedAt.set(task.id, Date.now());
      occupy('review', task.id, answerReview(task), launched);
    }
  }

  /* ------------------------------------------------ branch em dia com a dev */

  function setResolution(taskId: string, repositoryId: string, resolution: BranchResolution | undefined): void {
    write(
      changeTask(read(), taskId, (task) => ({
        ...task,
        repositories: task.repositories.map((entry) => {
          if (entry.repositoryId !== repositoryId) return entry;
          const { resolution: _old, ...rest } = entry;
          return resolution ? { ...rest, resolution } : rest;
        }),
      })),
    );
  }

  /** Leva a resolução pronta para a branch da tarefa, só neste computador. */
  async function applyResolution(taskId: string, repositoryId: string): Promise<void> {
    const task = taskOf(taskId);
    const entry = task?.repositories.find((candidate) => candidate.repositoryId === repositoryId);
    const repository = read().repositories.find((candidate) => candidate.id === repositoryId);
    const apply = services.repos?.applyCommit?.bind(services.repos);
    const resolution = entry?.resolution;
    if (!task || !entry || !repository || !apply || resolution?.status !== 'ready' || !resolution.commit) return;
    const result = await apply({ path: repository.localPath, branch: entry.branch, commit: resolution.commit });
    if (result === 'applied') {
      setResolution(taskId, repositoryId, { ...resolution, status: 'applied', at: host.context().now });
      history(taskId, t.autopilot.branchSync.history.applied(repository.name));
      did({ kind: 'branch-updated', text: t.done.did.conflictResolved(repository.name), taskId });
      write(
        changeTask(read(), taskId, (current) => ({
          ...current,
          repositories: current.repositories.map((each) => (each.repositoryId === repositoryId && each.freshness ? { ...each, freshness: { ...each.freshness, behind: 0, conflicts: [] } } : each)),
        })),
      );
      return;
    }
    // A branch andou (resolve de novo depois) ou está com arquivos mudados (espera a pessoa).
    setResolution(taskId, repositoryId, { ...resolution, ...(result === 'moved' ? { status: 'failed' } : {}), problem: result === 'moved' ? t.autopilot.branchSync.problem.moved : t.autopilot.branchSync.problem.dirty });
  }

  async function resolveConflict(task: Task, repository: RepositoryDef, branch: string, base: string): Promise<void> {
    const start = services.repos?.startMerge?.bind(services.repos);
    const finish = services.repos?.finishMerge?.bind(services.repos);
    const ai = aiFor(task);
    if (!start || !finish || !ai?.fix) return;
    const at = host.context().now;
    setResolution(task.id, repository.id, { status: 'running', at, base, files: task.repositories.find((entry) => entry.repositoryId === repository.id)?.freshness?.conflicts ?? [] });
    try {
      const { worktree, conflicts } = await start({ path: repository.localPath, branch, base });
      const briefing = fixBriefing(task, [repository]);
      if (!briefing) throw new Error('no system');
      const answer = await ai.fix(
        { ...briefing, repositories: [{ name: repository.name, path: worktree, branch }], conflicts: { base, files: conflicts }, maxCredits: creditsOf(read()) },
        () => undefined,
        AbortSignal.timeout(host.timeoutMs ?? CODE_TIMEOUT_MS),
      );
      spend(task.id, 'assist', answer.credits);
      const finished = await finish({ worktree, message: t.autopilot.branchSync.message(base) });
      if (!finished.commit) {
        setResolution(task.id, repository.id, { status: 'failed', at: host.context().now, base, files: conflicts, summary: answer.summary, problem: t.autopilot.branchSync.problem.unresolved(finished.unresolved) });
        return;
      }
      setResolution(task.id, repository.id, { status: 'ready', at: host.context().now, base, files: conflicts, commit: finished.commit, summary: answer.summary, credits: answer.credits, model: answer.model });
      history(task.id, t.autopilot.branchSync.history.resolved(repository.name));
      if (modeOf('branchSync') === 'fazer') await applyResolution(task.id, repository.id);
    } catch (error) {
      if (error instanceof PrevalidationError) spend(task.id, 'assist', error.credits);
      setResolution(task.id, repository.id, { status: 'failed', at: host.context().now, base, files: [], problem: String((error as Error)?.message ?? error).slice(0, 300) });
    }
  }

  async function branchStep(launched: Array<Promise<unknown>>): Promise<void> {
    const mode = modeOf('branchSync');
    if (mode === 'desligado') return;
    for (const task of read().tasks.filter((candidate) => candidate.stage === 'doing')) {
      for (const { repository, branch, base } of placesOf(task)) {
        // Um agente já mexe nesta tarefa: a branch espera ele terminar.
        if (busyTask(task.id)) break;
        const entry = taskOf(task.id)?.repositories.find((candidate) => candidate.repositoryId === repository.id);
        const freshness = entry?.freshness;
        if (!freshness || freshness.behind === 0) continue;
        const key = `${task.id}:${repository.id}:${freshness.checkedAt}`;
        if (tried.has(key)) continue;
        const conflict = freshness.conflicts.length > 0 && !(entry.resolution && (entry.resolution.status === 'ready' || entry.resolution.status === 'running') && entry.resolution.base === base);
        if (conflict && !hasSlot()) {
          wait('branch', task.id);
          break;
        }
        tried.add(key);
        if (freshness.conflicts.length === 0) {
          // Sem conflito: junta só neste computador, e só sem arquivos mudados (o `updateBranch` confere).
          if (mode !== 'fazer' || !host.freshness) continue;
          const results = await host.freshness.updateTaskBranch(task.id).catch(() => []);
          for (const result of results) {
            if (result.result !== 'merged') continue;
            history(task.id, t.autopilot.branchSync.history.merged(result.repository, base));
            did({ kind: 'branch-updated', text: t.done.did.branchMerged(result.repository, base), taskId: task.id });
          }
          continue;
        }
        if (entry.resolution && (entry.resolution.status === 'ready' || entry.resolution.status === 'running') && entry.resolution.base === base) {
          if (entry.resolution.status === 'ready' && mode === 'fazer') await applyResolution(task.id, repository.id).catch(() => undefined);
          continue;
        }
        if (!autopilotCanSpend(read(), now())) return;
        occupy('branch', task.id, resolveConflict(task, repository, branch, base), launched);
        break;
      }
    }
  }

  /* ------------------------------------------------------- onde parei */

  async function leftTask(taskId: string): Promise<void> {
    if (modeOf('stoppedNote') !== 'fazer') return;
    const task = taskOf(taskId);
    const focus = read().focus;
    if (!task || task.stage !== 'doing') return;
    // A pessoa já disse onde parou desde que pegou a tarefa: o dela fica.
    if (task.stoppedAt && (!focus || focus.taskId !== taskId || task.stoppedAt.at >= focus.since)) return;
    const changes = services.repos?.workingChanges?.bind(services.repos);
    if (!changes) return;
    const files: string[] = [];
    let diff = '';
    for (const { repository, branch, base } of placesOf(task)) {
      const found = await changes({ path: repository.localPath, branch, base }).catch(() => ({ files: [], diff: '' }));
      files.push(...found.files.map((file) => `${repository.name}/${file}`));
      diff += found.diff ? `${diff ? '\n' : ''}${found.diff}` : '';
    }
    if (files.length === 0) return;
    const raw = await assist(task, { kind: 'stopped-note', task: { title: task.title, summary: task.summary }, files: files.slice(0, 60), diff: diff.slice(0, 20_000), model: modelFor(read(), 'writer') });
    const note = raw === null ? null : readStoppedNoteAnswer(raw);
    // Sem a IA, nada é inventado: a pessoa escreve quando quiser.
    if (!note || taskOf(taskId)?.stoppedAt?.at !== task.stoppedAt?.at) return;
    const saved = change.saveStoppedNote(read(), taskId, note, host.context());
    write(changeTask(saved, taskId, (current) => (current.stoppedAt ? { ...current, stoppedAt: { ...current.stoppedAt, by: 'ai' } } : current)));
    const written = taskOf(taskId)?.stoppedAt;
    if (written) did({ kind: 'stopped-note', text: t.done.did.stoppedNote, taskId, undo: { kind: 'stopped-note', taskId, at: written.at } });
    host.sendToCards?.();
  }

  /* -------------------------------------------------- mensagem de commit */

  async function commitBeforeSend(taskId: string): Promise<void> {
    if (modeOf('commitMessage') !== 'fazer') return;
    const task = taskOf(taskId);
    const changes = services.repos?.workingChanges?.bind(services.repos);
    const commit = services.repos?.commitAll?.bind(services.repos);
    if (!task || !changes || !commit) return;
    for (const { repository, branch } of placesOf(task)) {
      const found = await changes({ path: repository.localPath, branch });
      if (found.files.length === 0) continue;
      const raw = await assist(task, { kind: 'commit-message', task: { title: task.title, ...(task.cardId ? { cardId: task.cardId } : {}) }, files: found.files.slice(0, 60), diff: found.diff.slice(0, 20_000), model: modelFor(read(), 'writer') });
      const message = (raw === null ? null : readCommitMessageAnswer(raw, task.cardId)) ?? `${task.cardId ? `#${task.cardId} ` : ''}${t.autopilot.commitMessage.fallback(task.title)}`;
      const made = await commit({ path: repository.localPath, branch, message });
      if (made.committed > 0) did({ kind: 'commit', text: t.done.did.commit(repository.name, message.split('\n')[0]!.slice(0, 120)), taskId });
    }
  }

  /* ------------------------------------------------------------ a conferida */

  async function tickOnce(launched: Array<Promise<unknown>>): Promise<void> {
    if (disposed) return;
    await driftStep().catch(() => undefined);
    await cardStep().catch(() => undefined);
    // Os trabalhos longos ocupam as vagas na ordem do que mais segura o dev; o resto espera na fila.
    waiting = [];
    await reviewStep(launched).catch(() => undefined);
    await branchStep(launched).catch(() => undefined);
    await bugStep(launched).catch(() => undefined);
    await testPlanStep(launched).catch(() => undefined);
    for (const id of waitingSince.keys()) if (!waiting.some((job) => job.id === id)) waitingSince.delete(id);
    publishQueue();
  }

  const api: AutopilotActions = {
    /**
     * Uma conferida: ocupa as vagas livres. A promessa termina quando os
     * trabalhos que esta conferida começou terminam; outra conferida pode
     * começar antes disso (para ocupar uma vaga que se soltou).
     */
    tick() {
      if (ticking) return ticking;
      const launched: Array<Promise<unknown>> = [];
      const phase = tickOnce(launched);
      const whole = phase.then(() => Promise.allSettled(launched)).then(() => undefined);
      ticking = whole;
      void phase
        .catch(() => undefined)
        .finally(() => {
          if (ticking === whole) ticking = null;
        });
      return whole;
    },
    leftTask: (taskId) => track(leftTask(taskId).catch(() => undefined)),
    commitBeforeSend,

    async cardMessageAction(taskId, messageId, action, text) {
      const task = taskOf(taskId);
      const message = task?.cardMessages?.items.find((item) => item.id === messageId);
      if (!task || !message) throw new Error(`Unknown card message "${messageId}".`);
      if (action === 'apply') {
        applyMessage(taskId, message);
        return;
      }
      if (action === 'dismiss') {
        setMessages(taskId, (current) => current.cardMessages && { ...current.cardMessages, items: current.cardMessages.items.map((item) => (item.id === messageId ? { ...item, status: 'dismissed' } : item)) });
        return;
      }
      const azure = services.azure;
      const org = orgOf();
      const project = task.card ? projectOfCard(task.card.url) : undefined;
      const said = (text ?? message.reply ?? '').trim();
      if (!azure || !org || !project || task.cardId === undefined || !said) throw new Error(t.testPlan.noCard);
      const html = said
        .split(/\r?\n/)
        .map((line) => escapeHtml(line))
        .join('<br>');
      await azure.saveComment(org, project, task.cardId, `<p>${html}</p>`);
      history(taskId, t.autopilot.cardMessages.history.replied(message.by), (current) => ({
        ...current,
        cardMessages: current.cardMessages && { ...current.cardMessages, items: current.cardMessages.items.map((item) => (item.id === messageId ? { ...item, reply: said, status: 'replied' } : item)) },
      }));
    },

    async useBranchResolution(taskId, repositoryId) {
      await applyResolution(taskId, repositoryId);
    },

    async sendReviewReplies(taskId) {
      await sendReplies(taskId);
    },

    async idle() {
      while (ticking || working.size > 0) {
        await ticking;
        await Promise.allSettled([...working]);
      }
    },

    dispose() {
      disposed = true;
    },
  };
  return api;
}
