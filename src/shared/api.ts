import type {
  AgentActivity,
  AiUsage,
  AppProblem,
  AzureProject,
  CapturedImage,
  Connection,
  EnvironmentId,
  InboxItem,
  InboxSource,
  PendingItem,
  Pipeline,
  PipelineRun,
  PipelineStage,
  RepositoryDef,
  Settings,
  SystemDef,
  Task,
  TaskDraft,
  TaskStage,
} from './domain';
import type { Features } from './rules/features';

/** Everything the screens read, as one consistent picture. */
export interface Snapshot {
  /** True while the app shows made-up data instead of the person's own. */
  isSampleData: boolean;
  systems: SystemDef[];
  repositories: RepositoryDef[];
  tasks: Task[];
  inbox: InboxItem[];
  /** Follow-ups of every task, open and done. */
  pending: PendingItem[];
  pipelines: Pipeline[];
  runs: PipelineRun[];
  agentActivity: AgentActivity[];
  aiUsage: AiUsage;
  connections: Connection[];
  azureProjects: AzureProject[];
  settings: Settings;
  /** Usually empty. What is here is shown until it is fixed. */
  problems: AppProblem[];
  /** What the app can do right now; see `rules/features`. */
  features: Features;
}

export interface NewInboxItem {
  text: string;
  from?: string;
  source: InboxSource;
  systemId?: string;
  images?: CapturedImage[];
}

export interface InboxItemPatch {
  text?: string;
  from?: string;
}

export interface NewPendingItem {
  text: string;
  from?: string;
  source: InboxSource;
}

export interface RunPipelineInput {
  pipelineId: string;
  branch: string;
  upToStageId: string;
  taskId?: string;
}

export interface StartTaskInput {
  taskId: string;
  /** The repositories this task changes; each one gets the task's branch. */
  repositoryIds: string[];
  /** The branch to create, the same name in every repository. */
  branch: string;
}

export interface PromoteInput {
  taskId: string;
  environment: EnvironmentId;
  /** ISO date-time. When present the promotion is only booked. */
  scheduledFor?: string;
}

/**
 * The single contract between the screens and whatever feeds them. The
 * prototype answers it from memory; the engine will answer it over IPC.
 * The screens never know which one they are talking to.
 */
export interface HarnessApi {
  /** Must return the same object until something changes. */
  getSnapshot(): Snapshot;
  subscribe(listener: () => void): () => void;

  addInboxItem(input: NewInboxItem): Promise<InboxItem>;
  /** Corrects what a request says or who asked, for when it was picked from the screen without its text. */
  editInboxItem(id: string, patch: InboxItemPatch): Promise<void>;
  discardInboxItem(id: string): Promise<void>;
  /** Asks the organizer agent to turn a raw request into a card draft. */
  organizeInboxItem(id: string): Promise<void>;
  convertInboxItem(id: string, draft: TaskDraft): Promise<Task>;

  /** Files a request under a task as something still to do there. */
  attachRequestToTask(inboxId: string, taskId: string): Promise<PendingItem>;
  /** The exact undo of `attachRequestToTask`: the follow-up goes back to the inbox. */
  detachPending(pendingId: string): Promise<InboxItem>;
  addPending(taskId: string, input: NewPendingItem): Promise<PendingItem>;
  setPendingDone(pendingId: string, done: boolean): Promise<void>;
  removePending(pendingId: string): Promise<void>;

  /** Moves a task by hand, for when nothing is connected to tell where it is. */
  moveTask(taskId: string, stage: TaskStage): Promise<void>;
  /** Creates the task's branch in each repository and its folder on the computer. */
  startTask(input: StartTaskInput): Promise<void>;
  /** Records where the person stopped, so the task can be picked up again later. */
  saveStoppedNote(taskId: string, note: string): Promise<void>;
  requestReview(taskId: string): Promise<void>;
  promote(input: PromoteInput): Promise<void>;
  /** Asks the writer agent for the client's test script and marks it as sent. */
  sendTestScript(taskId: string): Promise<void>;
  recordClientValidation(taskId: string, result: 'approved' | 'rejected'): Promise<void>;

  runPipeline(input: RunPipelineInput): Promise<PipelineRun>;
  /** Stores the plain names and environments the person gave to a pipeline's stages. */
  savePipelineStages(pipelineId: string, stages: PipelineStage[]): Promise<void>;

  saveSystem(system: SystemDef): Promise<void>;
  saveRepository(repository: RepositoryDef): Promise<void>;
  saveSettings(patch: Partial<Settings>): Promise<void>;

  /**
   * Lets the person click something on the screen and files it as a request.
   * Only exists where the app can see the screen; without it the interface
   * shows a simulation instead.
   */
  pickFromScreen?(): Promise<void>;
}
