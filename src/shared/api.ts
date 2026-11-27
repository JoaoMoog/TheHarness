import type {
  AgentActivity,
  AiUsage,
  AppProblem,
  AzureProject,
  BrainEvent,
  BrainNote,
  CapturedImage,
  ConnectableId,
  Connection,
  Conversation,
  EnvironmentId,
  FindingVerdict,
  Focus,
  FocusHow,
  Heard,
  InboxItem,
  InboxSource,
  LocalAiPurpose,
  LocalAiState,
  Meetings,
  NoteKind,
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
  Variable,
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
  /** Ajustes › Administração: what the app uses to connect. Secrets only say whether they are set. */
  variables: Variable[];
  /** The second brain: what the person taught the AI, and what it learned by itself. */
  brain: BrainNote[];
  /** What changed in the second brain in the last days, newest first: what it learned, and how to undo it. */
  brainLog: BrainEvent[];
  /** Usually empty. What is here is shown until it is fixed. */
  problems: AppProblem[];
  /** What the app can do right now; see `rules/features`. */
  features: Features;
  /** The task the person is on right now, when there is one. */
  focus?: Focus;
  /** The person's meetings, once the Microsoft 365 calendar is connected and read. Kept only in memory. */
  meetings?: Meetings;
  /** The local AI, where this app can have one (the desktop app, and the prototype pretending). */
  localAi?: LocalAiState;
  /** The Conversa open now, or the last one, for its summary. Kept only in memory: never in the data file. */
  conversation?: Conversation;
}

export interface NewInboxItem {
  text: string;
  from?: string;
  source: InboxSource;
  systemId?: string;
  images?: CapturedImage[];
  /** The chat messages it was made of, when the reader recognized them. */
  messageIds?: string[];
}

/** A correction to a task, made on the task itself. An empty value clears what it is about. */
export interface TaskPatch {
  title?: string;
  summary?: string;
  acceptance?: string[];
  systemId?: string | null;
  priority?: 1 | 2 | 3;
  dueOn?: string | null;
  requestedBy?: string;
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

export interface ConnectInput {
  /** The organization's address, typed in the Azure card. */
  org?: string;
  /** The answer to "which projects do you work on?" */
  projects?: string[];
  /** Copilot and Microsoft 365: sign in with a code typed on the site, instead of in the browser. */
  deviceCode?: boolean;
  /** Microsoft 365: the ID of the app the company's IT registered, typed in the card. */
  clientId?: string;
}

/** How the person settles a note waiting for them. */
export type ReviewChoice = 'keep' | 'drop' | 'both';

export interface NoteInput {
  /** Present to change a note that exists. */
  id?: string;
  text: string;
  /** What the note says; a new note without one says how something works. */
  kind?: NoteKind;
  systemId?: string;
  repositoryIds?: string[];
  paths?: string[];
}

/** How the card will look in Azure, shown before it is created. */
export interface CardPreview {
  project: string;
  board: string;
  type: string;
  /** What the card will say, field by field, with the names Azure shows. */
  fields: Array<{ label: string; value: string }>;
  /** The exact change sent to Azure, for whoever wants to see it. */
  technical: string;
}

export interface ImportedConfiguration {
  applied: number;
  /** Names left out: unknown, secret, or with a value that does not fit. */
  skipped: string[];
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
  /** A request becomes a task written by the person, from `draft`. */
  convertInboxItem(id: string, draft: TaskDraft): Promise<Task>;
  /**
   * "Virar tarefa": the AI writes the task from the request (simple rules with
   * `withoutAi`, or when the AI is not there), and the task's code is read
   * when it can be. `null` when the request is gone.
   */
  makeTask(inboxId: string, options?: { withoutAi?: boolean }): Promise<Task | null>;
  /** "Desfazer" on a task the app made: it goes away, and the request comes back to the inbox as it was. */
  undoTask(taskId: string): Promise<void>;
  /** A correction made on the task itself. */
  editTask(taskId: string, patch: TaskPatch): Promise<void>;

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

  /* The task the person is on right now. */

  /** "Fazer agora": the task the person is on from now. Nothing is timed. */
  focusTask(taskId: string, how?: FocusHow): Promise<void>;
  /** How "Concluir" moves the task's card ("Active" to "Resolved"), shown before. `null` when there is no card to move. */
  previewConclude(taskId: string): Promise<{ from: string; to: string } | null>;
  /** "Concluir": the task is done. Its card moves as shown, and the task follows once Azure took it. */
  concludeTask(taskId: string): Promise<void>;
  /** "Desfazer" after the card moved by itself: it goes back, and the task is no longer the one the person is on. */
  undoCardMove(taskId: string): Promise<void>;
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

  /* Connections. What "Conectar" is doing shows in the connection's `step`; a problem, in its `problem`. */

  /** Starts "Conectar", or answers the step it is waiting on. */
  connect(id: ConnectableId, input?: ConnectInput): Promise<void>;
  /** Stops a "Conectar" under way, or ends a connection. What was set up (systems, notes) stays. */
  disconnect(id: ConnectableId): Promise<void>;
  /** Proves the connection works: a cheap call to Azure; a tiny question to the AI ("Testar IA"). */
  testConnection(id: ConnectableId): Promise<void>;
  /** Looks for the repositories on this computer again. */
  findRepositories(): Promise<void>;
  /**
   * Writes down what Azure and the AI answered, without secrets and with the
   * words replaced by x and 9, and opens the folder. Only in the desktop app.
   */
  saveDiagnostics?(): Promise<void>;
  /** Opens the second brain's folder, where each note is a Markdown file. Only in the desktop app. */
  openBrainFolder?(): Promise<void>;
  /**
   * One round of the local AI now, without waiting for the computer to rest.
   * Only in the prototype: the app does it by itself while the computer rests.
   */
  pretendLocalAiRound?(): Promise<void>;
  removeSystem(id: string): Promise<void>;

  /* Ajustes › Administração. */

  /** Keeps a value that is not secret; `null` goes back to the default. */
  setVariable(name: string, value: string | null): Promise<void>;
  /**
   * Keeps a secret. The value goes one way: it never comes back in the
   * snapshot. Only where secrets can be kept safely (the desktop app).
   */
  setSecret?(name: string, value: string | null): Promise<void>;
  /** The configuration to hand to a colleague, without secrets. */
  exportVariables(): Promise<string>;
  importVariables(text: string): Promise<ImportedConfiguration>;

  /* Pre-validation and the second brain. */

  /** Starts the AI reading the task's request against its code. Returns at once; the result shows on the task. */
  prevalidateTask(taskId: string): Promise<void>;
  cancelPrevalidation(taskId: string): Promise<void>;
  /** What the person says about a finding. A correction or an answer becomes a note; `null` takes it back. */
  judgeFinding(taskId: string, findingId: string, verdict: FindingVerdict | null): Promise<void>;
  saveNote(input: NoteInput): Promise<BrainNote>;
  removeNote(id: string): Promise<void>;
  /** Undoes a change of the second brain (and the ones made with it): each note goes back to what it was. */
  undoBrainEvent(eventId: string): Promise<void>;
  /**
   * Settles a note waiting for the person. For one that disagrees with
   * another: `keep` it (the other gives it its place), `drop` it, or keep
   * `both`. For one whose file is gone: `keep` it without the file, or `drop` it.
   */
  resolveReview(noteId: string, choice: ReviewChoice): Promise<void>;
  /** Brings a note that was archived, or replaced, back into use. */
  restoreNote(noteId: string): Promise<void>;

  /* The local AI. */

  /**
   * "Escolher arquivos": the person chooses the local AI's files; each is
   * recognized by its contents, checked and kept. Progress and the outcome
   * show in `localAi`.
   */
  chooseLocalAiFiles(): Promise<void>;
  /** Stops a check or a "Testar" under way. */
  cancelLocalAi(): Promise<void>;
  /** Deletes the model kept for this purpose, to free the disk. */
  removeLocalAi(purpose: LocalAiPurpose): Promise<void>;
  /** "Testar": loads each model that is there and says how long it took and how fast it works. */
  testLocalAi(): Promise<void>;

  /* The voice: what the person said, as text, on this computer. */

  /**
   * Turns what the person said (16,000 samples a second, one channel, at most
   * a minute) into text, with the voice's model. The sound is never kept.
   * When it cannot, the answer says why, in a few words the screens know.
   */
  transcribe(samples: Float32Array): Promise<Heard>;
  /** Stops the transcription under way. */
  cancelTranscription(): Promise<void>;

  /* The Conversa: questions about the day, the cards and the tasks, answered by voice or typed. */

  /** Opens a Conversa: the questions of this time of the day, one at a time. The voice's model loads ahead. */
  startConversation(): Promise<void>;
  /** The answer to the question on the screen, said or typed. The next question comes at once. */
  answerConversation(text: string, by: 'voice' | 'typed'): Promise<void>;
  /** "Pular": the next question. */
  skipQuestion(): Promise<void>;
  /** "Desfazer" one change the Conversa made, while it is open and nothing changed it since. */
  undoConversationChange(changeId: string): Promise<void>;
  /** The click a change waited for: "Começar", "Virar pedido", "Guardar como onde parou". */
  acceptConversationChange(changeId: string): Promise<void>;
  /** "Encerrar": the answers still being read get a minute, and what was said reaches the cards. */
  endConversation(): Promise<void>;

  /* Cards. */

  /** Reads the person's cards from Azure now, instead of waiting for the next check. */
  refreshCards(): Promise<void>;

  /* Meetings. */

  /** Reads the person's meetings from the Microsoft 365 calendar now. The calendar is only read. */
  refreshMeetings(): Promise<void>;
  /** The person saw a card that just arrived. */
  seenCard(taskId: string): Promise<void>;
  /** How the task's card will look in Azure, shown on the task before it is created. */
  previewCard(taskId: string): Promise<CardPreview>;
  /** "Criar card": one click, the card the task shows. Nothing is written to Azure without it. */
  createCard(taskId: string): Promise<void>;
  /** "Ligar a um card": a task made before its card existed follows that card from now on. */
  linkCard(taskId: string, cardId: number): Promise<void>;

  /**
   * Lets the person click something on the screen and files it as a request.
   * Only exists where the app can see the screen; without it the interface
   * shows a simulation instead.
   */
  pickFromScreen?(): Promise<void>;
}
