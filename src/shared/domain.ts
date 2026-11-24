/**
 * The words the whole app is built on. Screens, rules and (later) the engine
 * share these types, so a change here is a change everywhere at once.
 */

/* ------------------------------------------------------------ environments */

export type EnvironmentId = 'dev' | 'hml' | 'prod';

/** The order a change travels in. Never reorder: rules rely on it. */
export const ENVIRONMENT_ORDER: readonly EnvironmentId[] = ['dev', 'hml', 'prod'];

/* ----------------------------------------------------------------- systems */

/** One repository on the computer and where its branches lead. */
export interface RepositoryDef {
  id: string;
  name: string;
  azureProject: string;
  localPath: string;
  /** The branch a task branch is created from. */
  baseBranch: string;
  environmentBranches: Record<EnvironmentId, string>;
}

/**
 * A product the person works on (for example a payments portal). Its cards,
 * its code and its pipelines may each live in a different Azure project.
 */
export interface SystemDef {
  id: string;
  name: string;
  cards: { azureProject: string; board: string };
  code: { azureProject: string };
  pipelines: { azureProject: string };
  repositoryIds: string[];
  pipelineIds: string[];
}

/* ------------------------------------------------------------------- tasks */

export type TaskStage = 'todo' | 'doing' | 'homologation' | 'ready' | 'done';

export const TASK_STAGE_ORDER: readonly TaskStage[] = [
  'todo',
  'doing',
  'homologation',
  'ready',
  'done',
];

export type ReviewStatus = 'none' | 'approved' | 'outdated' | 'changes-requested';

export type PromotionStatus =
  | 'not-started'
  | 'scheduled'
  | 'pr-open'
  | 'waiting-pipeline'
  | 'pipeline-running'
  | 'pipeline-failed'
  | 'live';

export type ClientValidation = 'not-sent' | 'waiting' | 'approved' | 'rejected';

export interface TaskRepository {
  repositoryId: string;
  branch: string;
  /** Saved on the computer but not yet sent to the server. */
  unsentChanges: number;
  changedFiles: number;
}

export interface Promotion {
  status: PromotionStatus;
  /** ISO date-time, present when the person booked a time for it. */
  scheduledFor?: string;
  pullRequestId?: number;
  updatedAt?: string;
}

export type DocumentKind = 'test-script' | 'client-message' | 'database-package';

export interface TaskDocument {
  id: string;
  kind: DocumentKind;
  title: string;
  updatedAt: string;
}

export interface HistoryEntry {
  at: string;
  text: string;
}

export interface Task {
  id: string;
  /** The card number in Azure Boards. Absent while the task only exists on this computer. */
  cardId?: number;
  title: string;
  /** Absent when the person has not said which system it belongs to. */
  systemId?: string;
  /** Who asked for it, when that was written down. */
  requestedBy?: string;
  /** Plain-language description, as written on the card. */
  summary: string;
  acceptance: string[];
  /** 1 is the most urgent. */
  priority: 1 | 2 | 3;
  /** ISO date (no time). */
  dueOn?: string;
  stage: TaskStage;
  stoppedAt?: { note: string; at: string };
  lastActivityAt: string;
  repositories: TaskRepository[];
  review: { status: ReviewStatus; at?: string; summary?: string };
  promotions: Record<EnvironmentId, Promotion>;
  clientValidation: ClientValidation;
  clientValidationSince?: string;
  /** Changes that belong to someone else's task and ended up in this branch. */
  mixedChanges?: { count: number; author: string };
  documents: TaskDocument[];
  history: HistoryEntry[];
}

/* ------------------------------------------------------------------- inbox */

export type InboxSource = 'teams' | 'meeting' | 'other';

/**
 * The piece of the screen a request was picked from. `src` is something an
 * image element can show: a file served by the app, or a data URL in the sample.
 */
export interface CapturedImage {
  src: string;
  width: number;
  height: number;
}

export interface TaskDraft {
  title: string;
  summary: string;
  acceptance: string[];
  systemId?: string;
  dueOn?: string;
  /** 1 is the most urgent. Left out, the task is created as normal priority. */
  priority?: 1 | 2 | 3;
}

export interface InboxItem {
  id: string;
  text: string;
  /** Who asked. Optional, so a request can be jotted down in a hurry. */
  from?: string;
  source: InboxSource;
  receivedAt: string;
  systemId?: string;
  /** Filled in when the organizer agent has already read the request. */
  suggestion?: TaskDraft;
  /** Present when the request was picked from the screen. */
  images?: CapturedImage[];
}

/* ---------------------------------------------------------------- follow-ups */

/**
 * Something still to do on a task ("pendência"): usually an adjustment
 * somebody asked for while the task was already under way. It starts life as
 * a request and keeps the same id, so moving it back is an exact undo.
 */
export interface PendingItem {
  id: string;
  taskId: string;
  text: string;
  from?: string;
  source: InboxSource;
  createdAt: string;
  images?: CapturedImage[];
  /** Present once the person ticked it off. */
  doneAt?: string;
}

/* --------------------------------------------------------------- pipelines */

export type StageKind = 'build' | 'test' | 'deploy';

export interface PipelineStage {
  id: string;
  /** The name as written in the pipeline definition. */
  technicalName: string;
  /** The plain-language name the person gave it. */
  label: string;
  kind: StageKind;
  environment?: EnvironmentId;
}

export interface Pipeline {
  id: string;
  name: string;
  systemId: string;
  repositoryId: string;
  azureProject: string;
  stages: PipelineStage[];
  /** How the pipeline works, in plain language. */
  explanation: string;
}

export type StageRunState = 'done' | 'running' | 'waiting' | 'failed' | 'skipped';
export type RunStatus = 'running' | 'succeeded' | 'failed';

export interface PipelineRun {
  id: string;
  pipelineId: string;
  branch: string;
  /** The last stage the person asked for; everything after it is skipped. */
  upToStageId: string;
  startedAt: string;
  startedBy: string;
  status: RunStatus;
  stages: Record<string, StageRunState>;
  taskId?: string;
}

/* ------------------------------------------------------------------ agents */

export type AgentId =
  | 'organizer'
  | 'code-reviewer'
  | 'release-reviewer'
  | 'pipeline-explainer'
  | 'writer';

export interface AgentActivity {
  id: string;
  agentId: AgentId;
  at: string;
  taskId?: string;
  summary: string;
  outcome: 'ok' | 'attention';
}

export interface AiUsage {
  /** Requests used in the current month. */
  used: number;
  allowance: number;
}

/* ------------------------------------------------------------- connections */

export type ConnectionId = 'copilot' | 'azure' | 'folders' | 'teams';
/** `unavailable` is a connection this version of the app does not offer yet. */
export type ConnectionStatus = 'connected' | 'attention' | 'disconnected' | 'manual' | 'unavailable';

export interface Connection {
  id: ConnectionId;
  status: ConnectionStatus;
  account?: string;
  detail: string;
}

/** A project the signed-in person can see in Azure DevOps. */
export interface AzureProject {
  name: string;
  boards: string[];
  repositories: string[];
  pipelines: string[];
}

/* ---------------------------------------------------------------- settings */

/** Something wrong with the app itself that the person should know about. */
export type AppProblem =
  | { kind: 'shortcut-taken'; shortcut: 'capture' | 'pick' }
  /** The data file could not be read; an earlier copy was used, so the latest changes may be missing. */
  | { kind: 'data-restored' }
  /** The data file could not be read and there was no copy; the app started empty. The file was set aside. */
  | { kind: 'data-unreadable' }
  /** Writing the data file is failing: what is on the screen may not be there tomorrow. */
  | { kind: 'data-not-kept' }
  | { kind: 'reader-blocked' }
  /** An error nobody expected happened inside the app. It was written down and the app carried on. */
  | { kind: 'app-error' };

export interface Settings {
  /** Opens "Anotar pedido" from any window. */
  captureShortcut: string;
  /** Starts picking a message from the screen. */
  pickShortcut: string;
  startWithSystem: boolean;
  maxTasksInProgress: number;
  tasksFolder: string;
}
