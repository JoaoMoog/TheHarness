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
  /** Where it is cloned on this computer; empty while it is not. */
  localPath: string;
  /** The branch checked out there, as last seen. */
  localBranch?: string;
  /** When the code there was last brought from the server (git fetch or pull). */
  fetchedAt?: string;
  /** The address of the repository in Azure, used to recognize its clones. */
  remoteUrl?: string;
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
  /** Whether the AI may read this system's code. Off until the person says so: a client's contract may forbid it. */
  aiAllowed: boolean;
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
  /**
   * Where the person stopped. `cardHeld`: said in a Conversa still open, its
   * comment on the card waits for the Conversa to end (so "Desfazer" is exact).
   */
  stoppedAt?: { note: string; at: string; cardHeld?: true };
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
  /** The card in Azure, as last read. Present when the task follows a card. */
  card?: CardInfo;
  /**
   * A card being created for the task: written down before Azure is asked,
   * so a creation cut short (the app closed, the network fell) is looked for
   * and linked, never made twice.
   */
  cardCreation?: { startedAt: string; project: string; title: string };
  /** What the AI found when it read the request against the code. */
  prevalidation?: Prevalidation;
  /** The request the task came from, and how it was made. Absent for tasks older than 0.5.0 and for cards. */
  origin?: TaskOrigin;
  /** What still has to reach the task's card in Azure, and what already did. */
  board?: CardSync;
}

/* -------------------------------------------------------------- right now */

/** How a task became the one the person is on: a click, or the branch they checked out. */
export type FocusHow = 'click' | 'branch';

/**
 * The one task the person is on. Nothing is timed: it only says what the
 * person is doing, so the app (and the card) can keep up without a click.
 */
export interface Focus {
  taskId: string;
  /** When it became the one. */
  since: string;
  how: FocusHow;
}

/**
 * What the app writes on the person's own card, written down before it is
 * sent: a change cut short (the app closed, the network fell) is finished
 * later, and never made twice.
 */
export interface CardSync {
  /** A change of state still to be made. `state` is absent when starting: the card's own "in progress" state is used. */
  move?: { why: 'start' | 'done' | 'undo'; from: string; state?: string; at: string };
  /** The last state the app set by itself, so "Desfazer" can take it back while the card is still there. */
  moved?: { from: string; to: string; at: string };
  /** "Onde parei" as comments on the card: one a day, the latest days only. */
  notes?: CardNote[];
  /** The last time Azure refused, in its own words. Cleared when the same thing works. */
  problem?: { what: 'move' | 'note'; said: string; at: string };
}

/** One day of "onde parei" on the card: a single comment, made once and then changed. */
export interface CardNote {
  /** The local day, "2026-11-25". */
  day: string;
  /** The comment's number in Azure, once it exists. */
  id?: number;
  lines: Array<{ at: string; note: string }>;
  /** How many of the lines the comment on the card already shows. */
  sent: number;
}

/** Why a pre-validation did not start on its own, said on the task until it does. */
export type PrevalidationWait = 'system' | 'not-allowed' | 'no-code' | 'daily-limit' | 'ai-off';

/**
 * Where a task came from. The request is kept as it was, with its prints, so
 * they stay with the task and "Desfazer" can put the request back exactly.
 */
export interface TaskOrigin {
  request: {
    id: string;
    text: string;
    from?: string;
    source: InboxSource;
    receivedAt: string;
    systemId?: string;
    images?: CapturedImage[];
    /** The chat messages it was made of, so the same message is not filed twice. */
    messageIds?: string[];
  };
  /** Who wrote the title, description and the rest: the AI, simple rules, or the person. */
  draftBy: 'ai' | 'rules' | 'person';
  /** Made by Automático, with no click. */
  automatic: boolean;
  createdAt: string;
  waiting?: PrevalidationWait;
}

/** Where a card is, whatever its process calls the state. */
export type CardCategory = 'proposed' | 'in-progress' | 'resolved' | 'completed' | 'removed';

export interface CardInfo {
  url: string;
  /** The state's name, as Azure shows it ("Active", "Em andamento"…). */
  state: string;
  category: CardCategory;
  /** "User Story", "Product Backlog Item", "Bug"… */
  type: string;
  /** Azure's revision number, to notice a change. */
  rev?: number;
  /** When the card first came in; present until the person has seen it. */
  arrivedAt?: string;
}

/* ------------------------------------------------------------------- inbox */

/** Where a request came from. `conversation`: said in a Conversa (an older version reads it as `other`). */
export type InboxSource = 'teams' | 'meeting' | 'other' | 'conversation';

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
  /** The chat messages it was made of, when the reader recognized them. */
  messageIds?: string[];
  /** Present while the app is turning it into a task, or when it decided not to. */
  auto?: InboxAuto;
}

/** Where the app is with a request it is turning into a task by itself. */
export type InboxAutoStep = 'queued' | 'organizing' | 'not-a-request' | 'failed';

export interface InboxAuto {
  step: InboxAutoStep;
  /** `click`: the person asked for a task. `auto`: Automático took it on its own. */
  trigger: 'auto' | 'click';
  /** In plain words: why it is not a request, or what went wrong. */
  why?: string;
  attempts: number;
  at: string;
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
  /** The chat messages it was made of, so the same message is not filed twice. */
  messageIds?: string[];
  /** Present once the person ticked it off. */
  doneAt?: string;
}

/* ------------------------------------------------------------ conversation */

/**
 * What a question of the Conversa is about. The app's rules choose them, by
 * the time of the day; only a follow-up comes from the AI.
 */
export type QuestionKind =
  /** A card that just arrived: start with it? */
  | 'new-card'
  /** "Por onde começo?": start with this task? */
  | 'start'
  /** A task due today: how is it going? */
  | 'due'
  /** Questions from the pre-validation, still to send to whoever asked. */
  | 'questions'
  /** The open follow-ups of a task: was any of them solved? */
  | 'pending'
  /** Where the person stopped on a task. */
  | 'stopped'
  /** Always the last one: anything else, a new request? */
  | 'news'
  /** The AI's question back, when something essential was missing. */
  | 'follow-up';

export interface Question {
  id: string;
  kind: QuestionKind;
  /** Only task titles and card numbers: never a meeting's name. */
  text: string;
  /** "Sim" or "não" are enough, or it takes words. */
  expects: 'yes-no' | 'text';
  taskId?: string;
  pendingIds?: string[];
  findingIds?: string[];
}

/**
 * How an answer is being understood: by the rules alone, waiting its turn for
 * the AI, being read by it, done, failed, or with no AI to read it.
 */
export type TurnReading = 'rules' | 'waiting' | 'reading' | 'done' | 'failed' | 'no-ai';

/** One question and what the person said, by voice or typed. */
export interface Turn {
  id: string;
  question: Question;
  askedAt: string;
  answer?: { text: string; by: 'voice' | 'typed'; at: string };
  /** "Pular". */
  skipped?: true;
  reading?: TurnReading;
  /** What the AI understood, in one short sentence ("Entendi: …"). */
  heard?: string;
}

/** One change the Conversa can make, from a closed list. */
export type ConversationUpdate =
  | { kind: 'stopped'; taskId: string; text: string }
  | { kind: 'focus'; taskId: string }
  | { kind: 'conclude'; taskId: string }
  | { kind: 'pending-add'; taskId: string; text: string }
  | { kind: 'pending-done'; pendingId: string }
  | { kind: 'request'; text: string; from?: string; systemId?: string }
  | { kind: 'due'; taskId: string; dueOn: string | null }
  | { kind: 'priority'; taskId: string; priority: 1 | 2 | 3 }
  | { kind: 'remember'; text: string; systemId?: string; noteKind: NoteKind }
  | { kind: 'questions-sent'; taskId: string; findingIds: string[] }
  | { kind: 'seen-card'; taskId: string };

export type ConversationUpdateKind = ConversationUpdate['kind'];

/** Why the app did not make a change the Conversa asked for. Said in plain words, with "Abrir no Azure" when the card owns it. */
export type ChangeRefusal =
  /** The task is done, or no longer exists. */
  | 'task-gone'
  /** The follow-up is not one of the task's. */
  | 'unknown-pending'
  /** Due date and urgency of a task with a card are the card's, in Azure. */
  | 'card-owns-it'
  /** The same request is already in the inbox. */
  | 'already-there'
  /** Nothing to do: it is already so. */
  | 'nothing-to-do'
  /** The second brain's judge would not keep it. */
  | 'judge'
  /** More changes than one answer can make. */
  | 'too-many';

/** What it takes to put a change back, while the Conversa is open. */
export type ChangeUndo =
  | { kind: 'stopped'; taskId: string; before?: { note: string; at: string }; written: string }
  | { kind: 'focus'; before?: Focus; taskId: string; stageBefore: TaskStage; cardMoved: boolean }
  | { kind: 'pending-add'; pendingId: string }
  | { kind: 'pending-done'; pendingId: string }
  | { kind: 'request'; inboxId: string }
  | { kind: 'due'; taskId: string; before: string | null; written: string | null }
  | { kind: 'priority'; taskId: string; before: 1 | 2 | 3; written: 1 | 2 | 3 }
  | { kind: 'remember'; eventIds: string[] }
  | { kind: 'questions-sent'; taskId: string; findingIds: string[] }
  | { kind: 'seen-card'; taskId: string; arrivedAt: string };

export interface ConversationChange {
  id: string;
  turnId: string;
  update: ConversationUpdate;
  /** Understood by the rules ("sim" to a new card) or by the AI. */
  by: 'rules' | 'ai';
  /** Made; waiting for the person's click (concluding); clicked; refused; or undone. */
  state: 'applied' | 'proposed' | 'accepted' | 'refused' | 'undone';
  refused?: ChangeRefusal;
  undo?: ChangeUndo;
  at: string;
}

/**
 * A Conversa the person opened. Kept only in memory: never in the data file,
 * the diagnostics or the error log. What it changed is kept where it belongs
 * (the task, the follow-ups, the inbox, the second brain).
 */
export interface Conversation {
  id: string;
  startedAt: string;
  turns: Turn[];
  /** The turn on the screen, while a question waits for its answer. */
  current?: string;
  /** Questions still to ask, in order. */
  next: Question[];
  changes: ConversationChange[];
  /** AI credits the Conversa used. They count in the month, never in Automático's day. */
  credits: number;
  endedAt?: string;
}

/* ---------------------------------------------------------- pre-validation */

/** Where a finding goes on the screen. */
export type FindingSection = 'where' | 'changes' | 'questions' | 'risks';

/**
 * What the person said about a finding. `wrong` and `answered` carry the
 * person's own words, which become a note in the second brain.
 */
export type FindingVerdict =
  | { kind: 'right' }
  | { kind: 'wrong'; correction: string }
  | { kind: 'asked' }
  | { kind: 'answered'; answer: string };

export interface Finding {
  id: string;
  section: FindingSection;
  text: string;
  /** For "where": the repository and the file or folder. */
  repository?: string;
  path?: string;
  verdict?: FindingVerdict;
  /** The note the person's words became. */
  noteId?: string;
}

/** `queued`: Automático will start it when the one before it is done. */
export type PrevalidationStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted' | 'stale';

/** Why a pre-validation did not finish. Said in plain words. */
export type PrevalidationProblem =
  | 'not-allowed'
  | 'no-code'
  | 'over-limit'
  | 'policy'
  | 'unreadable-answer'
  | 'timeout'
  | 'offline'
  | 'unexpected';

export interface Prevalidation {
  /** The run this result belongs to; a newer run replaces it. */
  runId: string;
  status: PrevalidationStatus;
  startedAt: string;
  finishedAt?: string;
  /** While running: what it is reading now. */
  progress?: string;
  understanding?: string;
  size?: 'small' | 'medium' | 'large';
  sizeWhy?: string;
  confidence?: 'low' | 'medium' | 'high';
  findings: Finding[];
  /** The notes from the second brain that went with the request. */
  usedNoteIds: string[];
  /** Finished tasks like this one that went with the request. */
  similarTaskIds?: string[];
  /** AI credits it used. */
  credits?: number;
  model?: string;
  /** Which code was read: the branch, and when it was last brought from the server. */
  codeRead: Array<{ repository: string; branch: string; fetchedAt?: string }>;
  problem?: PrevalidationProblem;
  /** Started by Automático; its credits count against the daily limit. */
  automatic?: boolean;
}

/* ------------------------------------------------------------ second brain */

/** What a note says. */
export type NoteKind =
  /** Where to change things for a kind of request: a repository, a file, a folder. */
  | 'where'
  /** A rule of the system or of the business. */
  | 'how-it-works'
  /** How to test, release, or ask for something. */
  | 'how-to'
  /** A known trap. */
  | 'careful'
  /** Who takes care of what. Only about work. */
  | 'who'
  /** How the person, or the client, likes things done. */
  | 'preference';

/**
 * Where a note came from. How far it can be trusted depends on this, never on
 * how sure its words sound.
 */
export type NoteSourceKind =
  /** Written by hand in the app ("Ensinar algo novo"). */
  | 'taught'
  /** "Não é isso" on a finding of a pre-validation. */
  | 'correction'
  /** The answer to one of the AI's questions. */
  | 'answer'
  /** The person changed what the AI drafted: the system of a task, who asked for it. */
  | 'edit'
  /** The person wrote or changed the note's file, outside the app. */
  | 'file'
  /** The AI found it while reading the code. */
  | 'code'
  /** Someone else said it in a message. */
  | 'message'
  /** The person said it in a Conversa (spoken or typed): the microphone may have caught someone else. */
  | 'conversation';

export interface NoteSource {
  kind: NoteSourceKind;
  /** Who said it, for a note that came in a message. */
  by?: string;
  /** The task it came from. */
  taskId?: string;
  findingId?: string;
  /** What the AI had said, for a note that corrects it. */
  said?: string;
}

/** How far a note can be trusted: never more than its source allows, until the person confirms it. */
export type NoteTrust = 'high' | 'medium' | 'low';

/**
 * Only an `active` note goes with requests. `review` waits for the person (two
 * notes disagree, or a file it names is gone); `archived` was not used for a
 * long time; `replaced` gave its place to a newer note. None is lost.
 */
export type NoteStatus = 'active' | 'review' | 'archived' | 'replaced';

/** Why a note waits for the person. */
/**
 * Why a note waits for the person: it disagrees with another (and, when the
 * local AI looked at both, its reason in its own words), or a file it names is
 * gone.
 */
export type NoteReview = { why: 'conflict'; with: string; ai?: string } | { why: 'missing-path'; path: string };

/**
 * Something the second brain knows: taught by the person, corrected by them,
 * found by the AI in the code, or said by someone in a message. Kept on this
 * computer; only the notes that match a request go with it to the AI.
 */
export interface BrainNote {
  id: string;
  text: string;
  kind: NoteKind;
  systemId?: string;
  /** Repositories the note is about (ids of `RepositoryDef`). */
  repositoryIds: string[];
  /** Files or folders the note is about, relative to the repository. */
  paths: string[];
  source: NoteSource;
  trust: NoteTrust;
  status: NoteStatus;
  review?: NoteReview;
  /** The note that took this one's place. */
  replacedBy?: string;
  createdAt: string;
  updatedAt: string;
  /** What the note's file says that the app does not use: written back as it was. */
  extra?: Record<string, string>;
  /* What follows changes all the time: it is kept with the app's data, not in the note's file. */
  /** How many requests it went with. */
  uses: number;
  lastUsedAt?: string;
  /** The last time it was found to still hold: its files are there, or it went with a request nobody corrected. */
  checkedAt?: string;
  /** Uses in a row nobody corrected, for a note not yet trusted: three of them lift it. */
  goodUses?: number;
  /**
   * Notes kept apart from this one (by id): the person undid what the gardener
   * did to the two, or said both hold. The gardener never makes them one again,
   * nor sets them against each other.
   */
  apart?: string[];
}

/** What of a note goes in its file: everything but what the app keeps about it on the side. */
export type BrainNoteFile = Omit<BrainNote, 'uses' | 'lastUsedAt' | 'checkedAt' | 'goodUses' | 'apart'>;

/** What happened to a note. */
export type BrainAction =
  | 'added'
  | 'merged'
  | 'reinforced'
  | 'replaced'
  | 'archived'
  | 'restored'
  | 'review'
  | 'resolved'
  | 'edited'
  | 'removed'
  | 'discarded'
  | 'undone';

/** Who changed the second brain: the person, or one of its agents. */
export type BrainActor = 'person' | 'collector' | 'judge' | 'librarian' | 'gardener';

/**
 * One line of the second brain's journal: what changed, who changed it and
 * why. Changes made together share a `group` and are undone together.
 */
export interface BrainEvent {
  id: string;
  at: string;
  action: BrainAction;
  by: BrainActor;
  /** Why, in plain words. */
  why: string;
  group?: string;
  noteId?: string;
  /** The note before and after the change, to undo it. Left out after 30 days, and when the note is removed. */
  before?: BrainNoteFile;
  after?: BrainNoteFile;
  /** What was not kept, for an idea the judge discarded. */
  text?: string;
  /** For an undo: the change it undid (its group, or its id). */
  undoes?: string;
  /** Decided by the local AI (the gardener's model), not by the rules. */
  ai?: true;
  /** The local AI's reason, in its own words. */
  reason?: string;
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
  /** Credits Automático spent on the day it last worked ("2026-11-25"); a new day starts again from zero. */
  automatic?: { day: string; used: number };
}

/* ------------------------------------------------------------- connections */

export type ConnectionId = 'copilot' | 'azure' | 'calendar' | 'folders' | 'teams';
/** The connections the person connects with a button. */
export type ConnectableId = 'azure' | 'copilot' | 'calendar';
/**
 * `connecting` while "Conectar" is under way; `unavailable` is a connection
 * this version of the app does not offer yet.
 */
export type ConnectionStatus = 'connected' | 'connecting' | 'attention' | 'disconnected' | 'manual' | 'unavailable';

/** How the app got in. */
export type ConnectionMethod = 'az' | 'pat' | 'gh' | 'device' | 'token' | 'github' | 'm365' | 'm365-code';

/** Where "Conectar" is, when the person has something to see or do. */
export type ConnectionStep =
  | { kind: 'starting' }
  /** The engine behind the AI is being fetched; it only happens once. */
  | { kind: 'downloading'; percent: number }
  /** The Microsoft sign-in is open, in the browser or in a Windows window. */
  | { kind: 'waiting-login' }
  /** A sign-in (GitHub's, or Microsoft's for the calendar) is open in the browser; `url` opens it again. */
  | { kind: 'waiting-browser'; url: string }
  /** A code to type on the GitHub (or Microsoft) site. */
  | { kind: 'device-code'; code: string; url: string }
  /** Which Azure projects the person works on; the ones already in use come ticked. */
  | { kind: 'choose-projects'; projects: Array<{ name: string; chosen: boolean }> };

/** Why a connection needs attention. Each one is said in plain words with what to do. */
export type ConnectionProblemKind =
  | 'org-missing'
  | 'az-missing'
  | 'az-login-failed'
  | 'blocked-by-company'
  | 'token-invalid'
  | 'no-access'
  | 'offline'
  | 'engine-download-failed'
  | 'engine-blocked'
  | 'github-login-failed'
  | 'copilot-policy'
  | 'copilot-no-seat'
  /** Microsoft 365: the ID of the app the company's IT registered is not there yet. */
  | 'm365-app-id-missing'
  /** The company's IT has not approved the app yet (AADSTS65001, 90094). */
  | 'm365-consent'
  /** Microsoft does not know the app in the company's directory (AADSTS700016). */
  | 'm365-app-unknown'
  /** The company's access rules turned the sign-in down (AADSTS53003): another computer or network, say. */
  | 'm365-blocked'
  /** The app was registered as a web app, not a desktop one (AADSTS7000218). */
  | 'm365-public-client'
  /** The app may not read the calendar: neither Calendars.ReadBasic nor Calendars.Read. */
  | 'm365-no-calendar'
  /** The sign-in expired or was taken back: sign in again. */
  | 'm365-login-again'
  /** The sign-in did not finish (closed, turned down, too long). */
  | 'm365-login-failed'
  | 'unexpected';

export interface Connection {
  id: ConnectionId;
  status: ConnectionStatus;
  account?: string;
  detail: string;
  method?: ConnectionMethod;
  /** Present while "Conectar" is under way. */
  step?: ConnectionStep;
  /** Present when the connection needs attention. `detail` is what the other side said, for the diagnostics. */
  problem?: { kind: ConnectionProblemKind; detail?: string };
  /** When the connection last worked. */
  checkedAt?: string;
  /** Azure: when the person's cards were last read. Absent until the first time, which brings them in quietly. */
  cardsReadAt?: string;
}

/* ---------------------------------------------------------------- meetings */

/** How the person shows during a meeting, as the calendar says. */
export type MeetingShowAs = 'free' | 'tentative' | 'busy' | 'oof' | 'elsewhere' | 'unknown';

/**
 * One meeting in the person's Microsoft 365 calendar. The calendar is only
 * read. The subject stays on this computer: it never goes to the AI, and it
 * is not written to the data file.
 */
export interface Meeting {
  id: string;
  subject: string;
  start: string;
  end: string;
  showAs: MeetingShowAs;
  allDay: boolean;
  cancelled: boolean;
  /** The person said no to it. */
  declined: boolean;
}

/** The person's meetings, from the start of today to the end of the day after tomorrow, as last read. */
export interface Meetings {
  readAt: string;
  items: Meeting[];
}

/** A project the signed-in person can see in Azure DevOps. */
export interface AzureProject {
  name: string;
  boards: string[];
  repositories: string[];
  pipelines: string[];
}

/* --------------------------------------------------------------- variables */

/**
 * One value the app uses to connect, shown in Ajustes › Administração. What
 * each one means is in `rules/variables`.
 */
export interface Variable {
  name: string;
  /** Absent for secrets: once kept, they never come back to the screen. */
  value?: string;
  set: boolean;
  /** Who gave the value: the person, the "Conectar" button, or nobody (the default). */
  source: 'you' | 'connect' | 'default';
}

/* ---------------------------------------------------------------- settings */

/** Something wrong with the app itself that the person should know about. */
export type AppProblem =
  | { kind: 'shortcut-taken'; shortcut: 'capture' | 'pick' | 'pause' }
  /** The data file could not be read; an earlier copy was used, so the latest changes may be missing. */
  | { kind: 'data-restored' }
  /** The data file could not be read and there was no copy; the app started empty. The file was set aside. */
  | { kind: 'data-unreadable' }
  /** Writing the data file is failing: what is on the screen may not be there tomorrow. */
  | { kind: 'data-not-kept' }
  /** The data file was written by a newer version of the app: it was opened only to be read, and nothing is written. */
  | { kind: 'data-newer' }
  | { kind: 'reader-blocked' }
  /** The AI engine would not start on this computer (antivirus, company rules). */
  | { kind: 'ai-blocked' }
  /** Files in the second brain's folder the app could not read: they are left alone, never written over. */
  | { kind: 'brain-unreadable'; files: string[] }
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
  /** Automático: what arrives becomes a task, pre-validated when it can be, with no click. Off until the person turns it on. */
  automatic: boolean;
  /** The task the person is on follows the branch they check out. */
  followBranch: boolean;
  /** "Onde parei" becomes a comment on the task's card, one a day. */
  cardNotes: boolean;
  /** A soft sound when the corner notice shows up. Off until the person turns it on. */
  sound: boolean;
  /** Asks where the person stopped on the task they are on ("Fui chamado"), from any window. Nothing stops. */
  pauseShortcut: string;
  /** When the person's working day starts and ends, as "09:00" and "18:00". */
  workday: { start: string; end: string };
  /** The second brain fills itself: from what the person changes, the code the AI reads and finished tasks. */
  learnAlone: boolean;
  /** The second brain also keeps work facts from other people's messages, saying who said them. */
  learnFromMessages: boolean;
  /** Which parts of the local AI may work, once their files are on this computer. */
  localAi: { search: boolean; gardener: boolean; voice: boolean };
  /** The Windows voice that reads aloud, by name; empty for the first Portuguese one on the computer. */
  speechVoice: string;
  /** The Conversa: its questions read aloud, and an answer sent by itself when the person stops talking. */
  conversation: { readAloud: boolean; sendAlone: boolean };
}

/* ------------------------------------------------------------- local AI */

/**
 * The local AI: models that run on this computer, free, and send nothing
 * anywhere. One finds notes by meaning (`search`); one judges pairs of notes
 * for the gardener (`gardener`); one turns what the person says into text
 * (`voice`).
 */
export type LocalAiPurpose = 'search' | 'gardener' | 'voice';

/** Why the local AI's engine could not do what it was asked. */
export type LocalAiEngineProblem = 'missing-runtime' | 'no-memory' | 'bad-file' | 'crashed' | 'timeout';

/** Why what was said did not become text: no speech model here, the engine's trouble, or it was stopped. */
export type HeardProblem = LocalAiEngineProblem | 'no-model' | 'stopped';

/** What the person said, as text, and how long that took; or why it could not be heard. */
export type Heard = { text: string; seconds: number } | { problem: HeardProblem };

/** The last "Testar" of one model: how long it took to load, and how fast it works. */
export interface LocalAiTest {
  at: string;
  ok: boolean;
  loadSeconds?: number;
  /**
   * Pieces of text (tokens) written per second by the gardener's model; texts
   * read per second by the search's; seconds of speech turned into text per
   * second by the voice's.
   */
  perSecond?: number;
  /** The voice's model: how long one short answer took to become text, in seconds. */
  answerSeconds?: number;
  problem?: LocalAiEngineProblem;
}

export interface LocalAiModel {
  /** The model in place: its name and size, and whether it was chosen here or set in Administração. */
  model?: { name: string; bytes: number; from: 'chosen' | 'variable' };
  /** Administração points to a file that is missing, or is not a model: its path. */
  badVariable?: string;
  test?: LocalAiTest;
}

/** What came of "Escolher arquivos". */
export interface LocalAiChoice {
  at: string;
  /** The models now in place. */
  kept: string[];
  /** Chosen files that are none of the local AI's, by name. */
  unknown: string[];
  /** Models with parts still missing: which parts (from 1), of how many. */
  incomplete: Array<{ model: string; missing: number[]; of: number }>;
  /** Not enough free space on the disk: how much the copy needs and how much there is, in bytes. */
  noSpace?: { needed: number; free: number };
}

/** The local AI, as the screens show it. Kept only in memory: the files on the disk are what count. */
export interface LocalAiState {
  search: LocalAiModel;
  gardener: LocalAiModel;
  voice: LocalAiModel;
  /** While chosen files are checked and copied: how far along, from 0 to 100. */
  checking?: number;
  /** While "Testar" runs. */
  testing?: boolean;
  /** What came of the last "Escolher arquivos", until the next one. */
  chosen?: LocalAiChoice;
  /** The last time the gardener's model worked, since the app opened. */
  lastRound?: LocalAiRound;
}

export interface LocalAiRound {
  at: string;
  /** Pairs of notes it looked at for the first time. */
  looked: number;
  /** Of those, the ones that changed something (each one can be undone). */
  changed: number;
}
