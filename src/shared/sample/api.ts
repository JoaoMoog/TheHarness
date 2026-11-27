import type { CardPreview, HarnessApi, PromoteInput, RunPipelineInput, Snapshot } from '../api';
import type { AgentActivity, AgentId, PipelineRun, Promotion, Task } from '../domain';
import { autoActions } from '../engine/auto';
import { boardActions } from '../engine/board';
import { localAiActions, localAiRound } from '../engine/local-ai';
import { voiceActions } from '../engine/voice';
import { conversationActions } from '../engine/conversation';
import { cardActions } from '../engine/cards';
import { cardPreviewOf } from '../rules/cards';
import { connectedActions } from '../engine/connected';
import { setSecretPresence } from '../state/connected';
import { featuresOf } from '../rules/features';
import type { FeatureId } from '../rules/features';
import { advanceRun, environmentReached, initialStageStates } from '../rules/pipeline';
import { currentTurn } from '../state/conversation';
import { focusTask } from '../state/focus';
import * as change from '../state/transitions';
import type { ChangeContext, Changed } from '../state/transitions';
import { PRETEND_ANSWERS, PRETEND_LOCAL_AI, createFakeServices } from './fake-services';
import { buildSampleSnapshot, cardOf } from './snapshot';
import { t } from '../textos';

/** The sample can do everything: what it shows depends only on what is connected in it. */
const EVERYTHING = new Proxy({} as Record<FeatureId, boolean>, { get: () => true });

export interface SampleApiOptions {
  now?: () => Date;
  /** How long the pretend work takes. Tests set these to zero. */
  agentDelayMs?: number;
  stageDelayMs?: number;
}

/**
 * Answers the app's contract from memory, so the prototype reacts to clicks
 * the way the real app will: nothing here reaches Azure, git or the AI.
 *
 * What a person does to their own data goes through `state/transitions`, the
 * same functions the real app uses. What would need the outside world (a card
 * number, a review, a pipeline) is pretended here.
 */
export function createSampleApi(options: SampleApiOptions = {}): HarnessApi {
  const now = options.now ?? (() => new Date());
  const agentDelayMs = options.agentDelayMs ?? 1400;
  const stageDelayMs = options.stageDelayMs ?? 1600;

  let snapshot: Snapshot = buildSampleSnapshot(now());
  let sequence = 0;
  const listeners = new Set<() => void>();

  const nextId = (prefix: string): string => `${prefix}-new-${++sequence}`;
  const stamp = (): string => now().toISOString();
  const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

  function update(patch: Partial<Snapshot>): void {
    const before = snapshot;
    const next = { ...snapshot, ...patch };
    snapshot = patch.connections ? { ...next, features: featuresOf(next.connections, EVERYTHING) } : next;
    // Here what the organizer writes also shows on the Agentes screen.
    if (snapshot.tasks !== before.tasks) {
      const known = new Set(before.tasks.map((task) => task.id));
      const written = snapshot.tasks.filter((task) => !known.has(task.id) && task.origin?.draftBy === 'ai');
      if (written.length > 0) snapshot = { ...snapshot, agentActivity: [...written.map(organizerDid), ...snapshot.agentActivity] };
    }
    for (const listener of listeners) listener();
    // Turned on, or a connection came back: what waits in Automático's line may go on.
    if (snapshot.settings.automatic !== before.settings.automatic || snapshot.features.organize !== before.features.organize) {
      queueMicrotask(() => automatic.kick());
    }
  }

  const context = (): ChangeContext => ({ now: stamp(), newId: nextId });

  // Connecting, the pre-validation, the second brain and Automático run the same code as the real app, with stand-ins outside.
  const services = createFakeServices({ delayMs: options.agentDelayMs ?? 900, projects: () => snapshot.azureProjects });
  const { dispose: _stop, ...connected } = connectedActions({
    read: () => snapshot,
    write: (next) => update(next),
    context,
    services,
    progressEveryMs: 0,
  });
  const automatic = autoActions({ read: () => snapshot, write: (next) => update(next), context, services, connected });
  // Cards come in the same way as in the app, from the pretend Azure.
  const cards = cardActions({
    read: () => snapshot,
    write: (next) => update(next),
    context,
    services,
    arrived: (taskIds) => automatic.cardsArrived(taskIds),
    // The sample keeps nothing on disk.
    kept: async () => undefined,
  });

  // The local AI, pretending: its files and "Testar" behave as in the app.
  const localAi = localAiActions({ read: () => snapshot, write: (next) => update(next), services });
  // Known from the start: nothing changes the picture until something happens.
  snapshot = { ...snapshot, localAi: PRETEND_LOCAL_AI };

  // The pretend card takes the same writes as a real one: its state, hours and "onde parei".
  const board = boardActions({ read: () => snapshot, write: (next) => update(next), context, services, kept: async () => undefined });
  const sendToCards = (): void => void board.send();
  const voice = voiceActions({ services });
  // The Conversa runs the same code as the app, with the pretend voice and AI.
  const { dispose: _end, ...conversation } = conversationActions({
    read: () => snapshot,
    write: (next) => update(next),
    context,
    services,
    sendToCards,
    received: (inboxId) => automatic.received(inboxId),
    undoTask: (taskId) => automatic.undoTask(taskId),
    undoCardMove: (taskId) => board.undoCardMove(taskId),
  });

  /** What the organizer did, for the Agentes screen. */
  function organizerDid(task: Task): AgentActivity {
    const whose = task.requestedBy ? `o pedido de ${task.requestedBy}` : 'um pedido';
    return { id: nextId('act'), agentId: 'organizer', at: stamp(), summary: `Leu ${whose} e escreveu a tarefa “${task.title}”.`, outcome: 'ok' };
  }

  /** How the task's card would look in Azure: the same rule as the app, with the board's area for a target. */
  function previewOf(task: Pick<Task, 'title' | 'summary' | 'acceptance' | 'systemId' | 'priority'>): CardPreview {
    const system = snapshot.systems.find((candidate) => candidate.id === task.systemId) ?? snapshot.systems[0];
    const project = system?.cards.azureProject ?? '';
    const board = system?.cards.board ?? '';
    const account = snapshot.connections.find((connection) => connection.id === 'azure')?.account;
    return cardPreviewOf(task, { type: 'User Story', areaPath: `${project}\\${board}` }, account, { project, board });
  }

  /** Takes the next picture of the app from a transition and hands back what it made. */
  function apply<T>(changed: Changed<T>): T {
    update(changed.snapshot);
    return changed.result;
  }

  function updateTask(taskId: string, change: (task: Task) => Task): void {
    update({ tasks: snapshot.tasks.map((task) => (task.id === taskId ? change(task) : task)) });
  }

  function findTask(taskId: string): Task {
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    return task;
  }

  const withHistory = (task: Task, text: string): Task => ({
    ...task,
    lastActivityAt: stamp(),
    history: [{ at: stamp(), text }, ...task.history],
  });

  function recordAgentWork(agentId: AgentId, summary: string, taskId?: string, outcome: 'ok' | 'attention' = 'ok'): void {
    const activity: AgentActivity = { id: nextId('act'), agentId, at: stamp(), summary, outcome, taskId };
    update({
      agentActivity: [activity, ...snapshot.agentActivity],
      aiUsage: { ...snapshot.aiUsage, used: snapshot.aiUsage.used + 1 },
    });
  }

  function setPromotion(taskId: string, environment: PromoteInput['environment'], promotion: Promotion): void {
    updateTask(taskId, (task) => ({ ...task, promotions: { ...task.promotions, [environment]: promotion } }));
  }

  async function simulateRun(runId: string): Promise<void> {
    for (;;) {
      await wait(stageDelayMs);
      const run = snapshot.runs.find((candidate) => candidate.id === runId);
      const pipeline = run && snapshot.pipelines.find((candidate) => candidate.id === run.pipelineId);
      if (!run || !pipeline || run.status !== 'running') return;

      const advanced = advanceRun(run, pipeline);
      update({ runs: snapshot.runs.map((candidate) => (candidate.id === runId ? advanced : candidate)) });
      if (advanced.status !== 'succeeded') continue;

      const environment = environmentReached(pipeline, advanced.upToStageId);
      if (advanced.taskId && environment) {
        updateTask(advanced.taskId, (task) => {
          if (task.promotions[environment].status !== 'pipeline-running') return task;
          const published: Task = {
            ...task,
            promotions: { ...task.promotions, [environment]: { ...task.promotions[environment], status: 'live', updatedAt: stamp() } },
            stage: environment === 'hml' ? 'homologation' : environment === 'prod' ? 'done' : task.stage,
          };
          const where = { dev: 'Desenvolvimento', hml: 'Homologação', prod: 'Produção' }[environment];
          return withHistory(published, `Publicado em ${where}.`);
        });
      }
      return;
    }
  }

  return {
    getSnapshot: () => snapshot,

    chooseLocalAiFiles: localAi.chooseLocalAiFiles,
    cancelLocalAi: localAi.cancelLocalAi,
    removeLocalAi: localAi.removeLocalAi,
    testLocalAi: localAi.testLocalAi,
    ...voice,
    // In a Conversa, the prototype "hears" a likely answer to the question on the screen.
    async transcribe(samples) {
      const kind = currentTurn(snapshot)?.question.kind;
      const heard = await voice.transcribe(samples);
      return kind && !('problem' in heard) ? { ...heard, text: PRETEND_ANSWERS[kind] } : heard;
    },
    ...conversation,
    // The app does this by itself while the computer rests; the prototype, when asked.
    async pretendLocalAiRound() {
      await localAiRound({ read: () => snapshot, write: (next) => update(next), services, context, now }, AbortSignal.timeout(60_000));
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async addInboxItem(input) {
      const item = apply(change.addInboxItem(snapshot, input, context()));
      automatic.received(item.id);
      return item;
    },

    async editInboxItem(id, patch) {
      const before = snapshot.inbox.find((item) => item.id === id);
      update(change.editInboxItem(snapshot, id, patch));
      automatic.edited(id, before);
    },

    makeTask: automatic.makeTask,
    undoTask: automatic.undoTask,
    editTask: automatic.editTask,

    async discardInboxItem(id) {
      update(change.discardInboxItem(snapshot, id));
    },

    async convertInboxItem(id, draft) {
      // The sample pretends Azure answered with the next card number.
      const cardId = Math.max(0, ...snapshot.tasks.map((task) => task.cardId ?? 0)) + 1;
      const task = apply(change.convertInboxItem(snapshot, id, draft, context(), { cardId }));
      const withCard: Task = { ...task, card: cardOf(cardId, task.stage) };
      updateTask(task.id, () => withCard);
      return withCard;
    },

    async attachRequestToTask(inboxId, taskId) {
      return apply(change.attachRequestToTask(snapshot, inboxId, taskId, context()));
    },

    async detachPending(pendingId) {
      return apply(change.detachPending(snapshot, pendingId));
    },

    async addPending(taskId, input) {
      return apply(change.addPending(snapshot, taskId, input, context()));
    },

    async setPendingDone(pendingId, done) {
      update(change.setPendingDone(snapshot, pendingId, done, context()));
    },

    async removePending(pendingId) {
      update(change.removePending(snapshot, pendingId));
    },

    async moveTask(taskId, stage) {
      update(change.moveTask(snapshot, taskId, stage, context()));
    },

    async startTask(input) {
      update(change.startTask(snapshot, input, context()));
    },

    async saveStoppedNote(taskId, note) {
      update(change.saveStoppedNote(snapshot, taskId, note, context()));
      sendToCards();
    },

    async focusTask(taskId, how = 'click') {
      update(focusTask(snapshot, taskId, how, context()));
      sendToCards();
    },

    previewConclude: board.previewConclude,
    concludeTask: board.concludeTask,
    undoCardMove: board.undoCardMove,

    async requestReview(taskId) {
      const files = findTask(taskId).repositories.reduce((total, repository) => total + repository.changedFiles, 0);
      await wait(agentDelayMs);
      const summary = `Revisados ${files} arquivos. Nada que impeça a subida.`;
      updateTask(taskId, (task) =>
        withHistory({ ...task, review: { status: 'approved', at: stamp(), summary } }, 'Revisão concluída sem pendências.'),
      );
      recordAgentWork('code-reviewer', summary, taskId);
    },

    async promote({ taskId, environment, scheduledFor }: PromoteInput) {
      const where = { dev: 'Desenvolvimento', hml: 'Homologação', prod: 'Produção' }[environment];
      if (scheduledFor) {
        setPromotion(taskId, environment, { status: 'scheduled', scheduledFor });
        updateTask(taskId, (task) => withHistory(task, `Subida para ${where} agendada.`));
        return;
      }
      const pullRequestId = 9900 + snapshot.tasks.length + ++sequence;
      setPromotion(taskId, environment, { status: 'pr-open', pullRequestId, updatedAt: stamp() });
      updateTask(taskId, (task) => withHistory(task, `Pull Request para ${where} aberto.`));
    },

    async sendTestScript(taskId) {
      const { title } = findTask(taskId);
      await wait(agentDelayMs);
      updateTask(taskId, (task) =>
        withHistory(
          {
            ...task,
            clientValidation: 'waiting',
            clientValidationSince: stamp(),
            documents: [
              { id: nextId('doc'), kind: 'test-script', title: `Roteiro de teste — ${title}`, updatedAt: stamp() },
              { id: nextId('doc'), kind: 'client-message', title: 'Mensagem para o grupo de homologação', updatedAt: stamp() },
              ...task.documents,
            ],
          },
          'Roteiro de teste enviado ao cliente.',
        ),
      );
      recordAgentWork('writer', 'Escreveu o roteiro de teste e a mensagem para o cliente.', taskId);
    },

    async recordClientValidation(taskId, result) {
      updateTask(taskId, (task) =>
        withHistory(
          {
            ...task,
            clientValidation: result,
            clientValidationSince: stamp(),
            stage: result === 'approved' ? 'ready' : 'doing',
          },
          result === 'approved' ? 'Cliente aprovou o teste em homologação.' : 'Cliente reprovou o teste em homologação.',
        ),
      );
    },

    async runPipeline({ pipelineId, branch, upToStageId, taskId }: RunPipelineInput) {
      const pipeline = snapshot.pipelines.find((candidate) => candidate.id === pipelineId);
      if (!pipeline) throw new Error(`Unknown pipeline "${pipelineId}".`);
      const run: PipelineRun = {
        id: nextId('run'),
        pipelineId,
        branch,
        upToStageId,
        startedAt: stamp(),
        startedBy: 'Você',
        status: 'running',
        stages: initialStageStates(pipeline, upToStageId),
        taskId,
      };
      update({ runs: [run, ...snapshot.runs] });

      const environment = environmentReached(pipeline, upToStageId);
      if (taskId && environment) {
        const current = findTask(taskId).promotions[environment];
        if (current.status === 'waiting-pipeline' || current.status === 'pipeline-failed') {
          setPromotion(taskId, environment, { ...current, status: 'pipeline-running', updatedAt: stamp() });
        }
      }
      void simulateRun(run.id);
      return run;
    },

    async savePipelineStages(pipelineId, stages) {
      update(change.savePipelineStages(snapshot, pipelineId, stages));
    },

    async saveRepository(repository) {
      update(change.saveRepository(snapshot, repository));
    },

    async saveSystem(system) {
      update(change.saveSystem(snapshot, system));
    },

    async saveSettings(patch) {
      update(change.saveSettings(snapshot, patch));
    },

    ...connected,

    refreshCards: () => cards.refreshCards().finally(sendToCards),
    linkCard: cards.linkCard,

    async setSecret(name, value) {
      // The sample keeps nothing: it only notes that a value was given.
      update(setSecretPresence(snapshot, name, value !== null && value.trim() !== ''));
    },

    async previewCard(taskId) {
      const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
      if (!task) throw new Error(`Unknown task "${taskId}".`);
      await wait(agentDelayMs / 3);
      return previewOf(task);
    },

    async createCard(taskId) {
      const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
      if (!task || task.cardId !== undefined) return;
      await wait(agentDelayMs / 3);
      // The sample pretends Azure answered with the next card number.
      const cardId = Math.max(0, ...snapshot.tasks.map((each) => each.cardId ?? 0)) + 1;
      updateTask(taskId, (current) => ({
        ...current,
        cardId,
        card: cardOf(cardId, current.stage),
        history: [{ at: stamp(), text: t.cardBlock.created(cardId) }, ...current.history],
      }));
    },
  };
}
