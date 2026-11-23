import type { HarnessApi, NewInboxItem, PromoteInput, RunPipelineInput, Snapshot, StartTaskInput } from '../api';
import type {
  AgentActivity,
  AgentId,
  InboxItem,
  PipelineRun,
  PipelineStage,
  Promotion,
  RepositoryDef,
  Settings,
  SystemDef,
  Task,
  TaskDraft,
} from '../domain';
import { advanceRun, environmentReached, initialStageStates } from '../rules/pipeline';
import { suggestTitle } from '../rules/request';
import { buildSampleSnapshot } from './snapshot';

export interface SampleApiOptions {
  now?: () => Date;
  /** How long the pretend work takes. Tests set these to zero. */
  agentDelayMs?: number;
  stageDelayMs?: number;
}

/**
 * Answers the app's contract from memory, so the prototype reacts to clicks
 * the way the real app will: nothing here reaches Azure, git or the AI.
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
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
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

  /** A stand-in for what the organizer agent would write from a raw request. */
  function draftFrom(item: InboxItem): TaskDraft {
    return {
      title: suggestTitle(item.text),
      summary: item.text,
      acceptance: ['O pedido funciona como descrito.', 'O que já existia continua funcionando.'],
      systemId: item.systemId ?? snapshot.systems[0]?.id ?? '',
    };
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

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async addInboxItem(input: NewInboxItem) {
      const item: InboxItem = { id: nextId('in'), receivedAt: stamp(), ...input };
      update({ inbox: [item, ...snapshot.inbox] });
      return item;
    },

    async discardInboxItem(id) {
      update({ inbox: snapshot.inbox.filter((item) => item.id !== id) });
    },

    async organizeInboxItem(id) {
      await wait(agentDelayMs);
      const item = snapshot.inbox.find((candidate) => candidate.id === id);
      if (!item || item.suggestion) return;
      const suggestion = draftFrom(item);
      update({ inbox: snapshot.inbox.map((candidate) => (candidate.id === id ? { ...candidate, suggestion } : candidate)) });
      const whose = item.from ? `o pedido de ${item.from}` : 'um pedido';
      recordAgentWork('organizer', `Leu ${whose} e sugeriu o card “${suggestion.title}”.`);
    },

    async convertInboxItem(id, draft) {
      const item = snapshot.inbox.find((candidate) => candidate.id === id);
      if (!item) throw new Error(`Unknown request "${id}".`);
      const cardId = Math.max(0, ...snapshot.tasks.map((task) => task.cardId ?? 0)) + 1;
      const task: Task = {
        id: `t-${cardId}`,
        cardId,
        title: draft.title,
        systemId: draft.systemId,
        requestedBy: item.from,
        summary: draft.summary,
        acceptance: draft.acceptance,
        priority: draft.priority ?? 2,
        dueOn: draft.dueOn,
        stage: 'todo',
        lastActivityAt: stamp(),
        repositories: [],
        review: { status: 'none' },
        promotions: { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } },
        clientValidation: 'not-sent',
        documents: [],
        history: [{ at: stamp(), text: item.from ? `Card criado a partir de um pedido de ${item.from}.` : 'Card criado.' }],
      };
      update({ tasks: [task, ...snapshot.tasks], inbox: snapshot.inbox.filter((candidate) => candidate.id !== id) });
      return task;
    },

    async startTask({ taskId, repositoryIds, branch }: StartTaskInput) {
      findTask(taskId);
      const names = new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(repositoryIds);
      updateTask(taskId, (task) =>
        withHistory(
          {
            ...task,
            stage: 'doing',
            repositories: repositoryIds.map((repositoryId) => ({ repositoryId, branch, unsentChanges: 0, changedFiles: 0 })),
          },
          `Tarefa iniciada. Pasta criada com ${names}.`,
        ),
      );
    },

    async saveStoppedNote(taskId, note) {
      findTask(taskId);
      updateTask(taskId, (task) => withHistory({ ...task, stoppedAt: { note, at: stamp() } }, 'Você anotou onde parou.'));
    },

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

    async savePipelineStages(pipelineId: string, stages: PipelineStage[]) {
      update({
        pipelines: snapshot.pipelines.map((pipeline) => (pipeline.id === pipelineId ? { ...pipeline, stages } : pipeline)),
      });
    },

    async saveRepository(repository: RepositoryDef) {
      update({
        repositories: snapshot.repositories.map((candidate) => (candidate.id === repository.id ? repository : candidate)),
      });
    },

    async saveSystem(system: SystemDef) {
      const known = snapshot.systems.some((candidate) => candidate.id === system.id);
      update({
        systems: known
          ? snapshot.systems.map((candidate) => (candidate.id === system.id ? system : candidate))
          : [...snapshot.systems, system],
      });
    },

    async saveSettings(patch: Partial<Settings>) {
      update({ settings: { ...snapshot.settings, ...patch } });
    },
  };
}
