import type {
  AgentActivity,
  AiUsage,
  AzureProject,
  Connection,
  EnvironmentId,
  InboxItem,
  InboxSource,
  Pipeline,
  PipelineRun,
  PipelineStage,
  RepositoryDef,
  Settings,
  SystemDef,
  Task,
  TaskDraft,
} from './domain';

/** Everything the screens read, as one consistent picture. */
export interface Snapshot {
  /** True while the app shows made-up data instead of the person's own. */
  isSampleData: boolean;
  systems: SystemDef[];
  repositories: RepositoryDef[];
  tasks: Task[];
  inbox: InboxItem[];
  pipelines: Pipeline[];
  runs: PipelineRun[];
  agentActivity: AgentActivity[];
  aiUsage: AiUsage;
  connections: Connection[];
  azureProjects: AzureProject[];
  settings: Settings;
}

export interface NewInboxItem {
  text: string;
  from?: string;
  source: InboxSource;
  systemId?: string;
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
  discardInboxItem(id: string): Promise<void>;
  /** Asks the organizer agent to turn a raw request into a card draft. */
  organizeInboxItem(id: string): Promise<void>;
  convertInboxItem(id: string, draft: TaskDraft): Promise<Task>;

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
}
