import type { PairVerdict } from '../rules/brain-ai';
import type { SimilarTask } from '../rules/brain-search';
import type {
  AzureProject,
  CardCategory,
  ConnectionMethod,
  ConnectionProblemKind,
  ConnectionStep,
  FindingSection,
  Heard,
  LocalAiChoice,
  LocalAiModel,
  LocalAiPurpose,
  LocalAiTest,
  Meeting,
  NoteKind,
  PrevalidationProblem,
  QuestionKind,
  TaskStage,
} from '../domain';

/**
 * What the engine asks of the outside world: Azure DevOps, the repositories
 * on this computer and the AI. The desktop app hands it the real ones (they
 * live in the main process, next to the secrets, which the engine never sees).
 * The prototype and the tests hand it stand-ins that behave the same way.
 *
 * Every service is optional: without one, the engine says the feature is not
 * available, which is what the screens already expect.
 */

/** Thrown for what this version of the app cannot do yet. The screens should not have asked. */
export class NotAvailableError extends Error {
  constructor(what: string) {
    super(`"${what}" needs a connection this version of the app does not have yet.`);
    this.name = 'NotAvailableError';
  }
}

/** A connection that could not be made. The kind is said to the person in plain words. */
export class ConnectError extends Error {
  constructor(
    readonly kind: ConnectionProblemKind,
    /** What the other side said, kept for the diagnostics. Never a secret. */
    readonly detail?: string,
  ) {
    super(detail ? `${kind}: ${detail}` : kind);
    this.name = 'ConnectError';
  }
}

/** A pre-validation that could not be finished. */
export class PrevalidationError extends Error {
  constructor(
    readonly kind: PrevalidationProblem,
    readonly detail?: string,
    /** What the AI had already spent when it stopped: it counts, like a finished run. */
    readonly credits = 0,
  ) {
    super(detail ? `${kind}: ${detail}` : kind);
    this.name = 'PrevalidationError';
  }
}

/** Azure would not take a card: its rules said no. `reason` is what it said, for the diagnostics and the person. */
export class CardRefusedError extends Error {
  constructor(readonly reason: string) {
    super(`card refused: ${reason}`);
    this.name = 'CardRefusedError';
  }
}

/** The card changed in Azure since it was read, so the change was not made: read it again first. */
export class CardChangedError extends Error {
  constructor() {
    super('card changed in Azure since it was read');
    this.name = 'CardChangedError';
  }
}

/** True for the error a cancelled piece of work ends with. */
export const isAbort = (error: unknown): boolean => (error as { name?: string } | null)?.name === 'AbortError';

/** Shows the person where a "Conectar" is: a code to type, a download under way. */
export type StepReporter = (step: ConnectionStep) => void;

/* ------------------------------------------------------------------- Azure */

export interface AzureSignIn {
  /** Who is signed in, as Azure shows it (usually an e-mail address). */
  account: string;
  method: ConnectionMethod;
  /** The organization's address, in its usual shape. */
  org: string;
  /** The directory the organization belongs to, when it was found out. */
  tenantId?: string;
}

/** A repository in Azure, with the addresses its clones point at. */
export interface AzureRepository {
  id: string;
  name: string;
  project: string;
  remoteUrl: string;
  sshUrl?: string;
  /** "main", without "refs/heads/". */
  defaultBranch?: string;
}

export interface AzureDiscovery {
  projects: AzureProject[];
  repositories: AzureRepository[];
}

/** A card assigned to the person, as Azure DevOps has it now. */
export interface AzureCard {
  id: number;
  /** Goes up with every change: a card whose revision did not change was not changed. */
  rev: number;
  project: string;
  /** The area it is filed under, like "Pagamentos\\Squad Boletos". */
  area: string;
  type: string;
  title: string;
  /** As Azure keeps them: HTML. */
  description: string;
  acceptance: string;
  state: string;
  /** Where the state is in the card's life, the same in every process (Agile, Scrum, CMMI, a company's own). */
  category: CardCategory;
  priority?: number;
  /** "2026-11-27", when the card has a date. */
  dueOn?: string;
  /** The card's page in Azure DevOps. */
  url: string;
  changedAt: string;
}

/** One change to a card's fields, as Azure DevOps takes them (JSON Patch). */
export interface CardFieldChange {
  op: 'add';
  path: string;
  value: string | number;
}

/** A state of a card's type, with where it is in the card's life. */
export interface CardState {
  name: string;
  category: CardCategory;
}

/** A card as it is right now: what is needed to change it safely. */
export interface CardNow {
  rev: number;
  state: string;
  category: CardCategory;
}

/** A comment on a card, as Azure keeps it (HTML). */
export interface CardComment {
  id: number;
  text: string;
}

/** Where a new card goes on a team's board: the type its backlog uses, and its area. */
export interface CardTarget {
  type: string;
  areaPath: string;
}

/** A card Azure created, or would create (`validateOnly`). */
export interface CreatedCard {
  id: number;
  rev: number;
  url: string;
  state: string;
  category: CardCategory;
}

export interface AzureService {
  /** Signs in the way the variables say: through the Azure CLI, or with the token when one is kept. */
  signIn(input: { org: string; tenantId?: string; step: StepReporter; signal: AbortSignal }): Promise<AzureSignIn>;
  /** The projects, boards, repositories and pipelines the person can see. */
  discover(org: string): Promise<AzureDiscovery>;
  /** A cheap call that proves the connection still works. */
  check(org: string): Promise<void>;
  /** The cards assigned to the person in these projects, changed in the last 90 days. Read only. */
  myCards(org: string, projects: string[], signal?: AbortSignal): Promise<AzureCard[]>;
  /** One card, by its number: to link a task to a card that exists. */
  card(org: string, id: number): Promise<AzureCard>;
  /** Where a card for a team's board goes: read from the team's settings, kept after the first time. */
  cardTarget(org: string, project: string, team: string): Promise<CardTarget>;
  /**
   * Creates a card. With `validateOnly`, only asks Azure whether it would take
   * it. A creation is never sent twice: one that may have happened is looked
   * for with `findCreated`.
   */
  createCard(org: string, project: string, type: string, fields: CardFieldChange[], options?: { validateOnly?: boolean }): Promise<CreatedCard>;
  /** The cards the person created since yesterday with this title: to find one whose creation was cut short. */
  findCreated(org: string, project: string, title: string): Promise<number[]>;
  /** The states of a card type, in Azure's order: the first "in progress" one is where a started card goes. */
  statesOf(org: string, project: string, type: string): Promise<CardState[]>;
  /** The card as it is right now. */
  cardNow(org: string, id: number): Promise<CardNow>;
  /**
   * Changes the person's own card, only if it is still at revision `rev`
   * (otherwise `CardChangedError`). Never sent twice: a change that may have
   * happened is checked with `cardNow`. Azure's rules saying no is a `CardRefusedError`.
   */
  changeCard(org: string, id: number, changes: CardFieldChange[], rev: number): Promise<CardNow>;
  /** The latest comments on a card, the newest first. */
  comments(org: string, project: string, id: number): Promise<CardComment[]>;
  /** Writes a comment on a card, or changes one the app wrote (`commentId`). Returns its number. */
  saveComment(org: string, project: string, id: number, text: string, commentId?: number): Promise<number>;
  signOut(): Promise<void>;
}

/* ------------------------------------------------------------ repositories */

/** A clone found on this computer. */
export interface FoundRepository {
  path: string;
  /** The address its "origin" points at. */
  remoteUrl: string;
  branch?: string;
  /** When code was last brought from the server. */
  fetchedAt?: string;
}

export interface ReposService {
  /** Looks for clones in `folder`, or in the usual places when there is none. */
  find(input: { folder?: string }): Promise<{ searched: string[]; found: FoundRepository[] }>;
  /** Whether a file or folder is there, inside a clone: a note that names one is checked before it goes to the AI. */
  pathExists?(root: string, path: string): Promise<boolean>;
}

/* ---------------------------------------------------------------------- AI */

export interface AiSignIn {
  /** The GitHub login. */
  account: string;
  method: ConnectionMethod;
  /** "Business", "Enterprise"… when the service says. */
  plan?: string;
}

/**
 * Something the AI says is worth remembering for the requests to come: a
 * fact a message gave, or something not obvious it found in the code. Only
 * an idea: the judge decides what, if anything, the second brain keeps.
 */
export interface RememberIdea {
  kind: NoteKind;
  text: string;
  /** For something found in the code: the repository, and the file or folder. */
  repository?: string;
  path?: string;
}

/** A note of the second brain, as it goes to the AI: with what it is and where it came from. */
export interface SentNote {
  id: string;
  text: string;
  /** "onde fica · você ensinou", "como funciona · dito por Marina, não confirmado". */
  label?: string;
  /** Part of the system's summary, which goes with every request of it. */
  summary?: boolean;
}

/** What goes to the AI for one pre-validation. Nothing else leaves the computer. */
export interface PrevalidationInput {
  task: {
    title: string;
    summary: string;
    acceptance: string[];
    requestedBy?: string;
    /** Follow-ups asked later, in the words they came in. */
    followUps: string[];
  };
  systemName?: string;
  /** The code it may read; the first one is where it starts. */
  repositories: Array<{ name: string; path: string; branch?: string }>;
  /** From the second brain: the system's summary (`summary`), then what matches this request. */
  notes: SentNote[];
  /** Finished tasks that look like this one. */
  similar?: SimilarTask[];
  /** Asks for what is worth remembering, when the second brain learns by itself. */
  remember: boolean;
  /** "auto" lets the service choose. */
  model: string;
  maxCredits: number;
}

export interface PrevalidationAnswer {
  understanding: string;
  size: 'small' | 'medium' | 'large';
  sizeWhy: string;
  confidence: 'low' | 'medium' | 'high';
  findings: Array<{ section: FindingSection; text: string; repository?: string; path?: string }>;
  /** The notes it says it used. */
  usedNoteIds: string[];
  /** What it found worth remembering, at most a few. */
  remember: RememberIdea[];
  credits: number;
  model: string;
}

/**
 * What goes to the AI to turn a request into a task. Nothing else leaves the
 * computer: no code, no prints, no other request.
 */
export interface OrganizeInput {
  /** The request in the words it came in; who said each line is in it. */
  request: { text: string; from?: string; receivedAt: string; systemId?: string };
  /** Today, so "sexta" or "amanhã" can become a date. */
  today: { date: string; weekday: string };
  /** The systems the person works on, to say which one it is about. */
  systems: Array<{ id: string; name: string; repositories: string[] }>;
  /** Tasks under way, so a message about one of them is filed under it. */
  openTasks: Array<{ id: string; title: string; requestedBy?: string; systemId?: string }>;
  /** From the second brain: what matches this request. */
  notes: SentNote[];
  /** Asks for the work facts the message gives that are worth remembering, when the person allows it. */
  remember: boolean;
  /** "auto" lets the service choose. */
  model: string;
}

/**
 * One answer of the Conversa, for the AI to say what it changes. The answer
 * goes without today's meeting names and without anything that looks like a
 * secret; it was spoken, so it may have a wrong word or two.
 */
export interface ConversationInput {
  today: { date: string; weekday: string };
  question: { kind: QuestionKind; text: string; taskId: string | null };
  answer: string;
  /** What the rules already did with it, in words: not to be done twice. */
  done: string[];
  /** What the AI understood earlier in the same Conversa (at most five). */
  earlier: string[];
  /** At most thirty: the one the person is on comes first. */
  openTasks: Array<{ id: string; title: string; stage: TaskStage; cardId: number | null; requestedBy: string | null; systemId: string | null; current: boolean }>;
  /** At most twenty open follow-ups. */
  pending: Array<{ id: string; taskId: string; text: string }>;
  systems: Array<{ id: string; name: string }>;
  model: string;
}

/** The AI's answer as it came: `rules/organize` checks it before anything uses it. */
export interface OrganizeAnswer {
  answer: unknown;
  credits: number;
  model: string;
}

export interface AiService {
  /**
   * Signs in to GitHub Copilot; shows a download, the browser sign-in or a
   * code through `step` when needed. `deviceCode` asks for the code instead
   * of the browser (for when the browser cannot get back to the app).
   */
  signIn(input: { step: StepReporter; signal: AbortSignal; deviceCode?: boolean }): Promise<AiSignIn>;
  /** A tiny question that proves the AI answers ("Testar IA"). */
  test(): Promise<{ model: string; credits: number }>;
  /** Reads a request and says what it is: a new task, a follow-up of one under way, or not a request at all. */
  organize(input: OrganizeInput, signal: AbortSignal): Promise<OrganizeAnswer>;
  /** Reads the task against its code. `progress` says what it is reading now. */
  prevalidate(input: PrevalidationInput, progress: (text: string) => void, signal: AbortSignal): Promise<PrevalidationAnswer>;
  /** Reads one answer of the Conversa and says what it changes, from a closed list. No tools: the answer is only data. */
  interpretAnswer?(input: ConversationInput, signal: AbortSignal): Promise<OrganizeAnswer>;
  signOut(): Promise<void>;
}

/* ---------------------------------------------------------------- calendar */

export interface CalendarSignIn {
  /** The Microsoft account, as the sign-in says it (an e-mail, usually). */
  account: string;
  method: ConnectionMethod;
}

/**
 * The person's Microsoft 365 calendar, only read. Signing in uses the app the
 * company's IT registered (its ID is a variable); the sign-in itself is kept
 * by the service, next to the other secrets, and never reaches the engine.
 */
export interface CalendarService {
  /**
   * Signs in: opens Microsoft's sign-in in the browser (shown through `step`),
   * or, with `deviceCode`, shows a code to type on Microsoft's site.
   */
  signIn(input: { step: StepReporter; signal: AbortSignal; deviceCode?: boolean }): Promise<CalendarSignIn>;
  /** The meetings between `from` and `to` (ISO moments), as the calendar has them now. */
  meetings(input: { from: string; to: string; signal?: AbortSignal }): Promise<Meeting[]>;
  /** Forgets the sign-in. */
  signOut(): Promise<void>;
}

/**
 * The local AI, on this computer: its model files (brought by the person,
 * checked, kept in a folder of their own) and the engine that runs them in a
 * separate process. Nothing it does leaves the computer.
 */
export interface LocalAiService {
  /** What is on this computer now, for each purpose. */
  status(): Promise<Record<LocalAiPurpose, LocalAiModel>>;
  /**
   * Lets the person choose files (the system's file picker), recognizes each
   * by its contents, checks it and keeps the models that are complete. Says
   * how far along it is. `null` when the person chose nothing.
   */
  choose(progress: (percent: number) => void, signal: AbortSignal): Promise<LocalAiChoice | null>;
  /** Deletes the model kept for this purpose (a file set in Administração stays where it is). */
  remove(purpose: LocalAiPurpose): Promise<void>;
  /** Loads each model that is there and measures it, then stops the engine. */
  test(signal: AbortSignal): Promise<Partial<Record<LocalAiPurpose, LocalAiTest>>>;
  /**
   * How alike each note is to the text, by meaning (from -1 to 1), from the
   * search's model. Only notes already turned into vectors count (see
   * `index`). Empty when the search's model is not on this computer.
   */
  meaning(text: string, notes: readonly NoteText[], signal: AbortSignal): Promise<Map<string, number>>;
  /** Turns into vectors the notes that are new or changed, and forgets the ones gone. Slow: for when the computer is idle. */
  index(notes: readonly NoteText[], signal: AbortSignal): Promise<{ added: number; removed: number }>;
  /**
   * What the gardener's model says about two notes. The same two texts are
   * asked once, whatever the model: `null` for a pair already looked at,
   * without the gardener's model, or when its answer could not be read.
   */
  judgePair(a: NoteText, b: NoteText, signal: AbortSignal): Promise<PairVerdict | null>;
  /** Stops the local AI's process now: the round is over, and its memory comes back. */
  release(): void;
}

/** What the search's model reads of a note. */
export interface NoteText {
  id: string;
  text: string;
  paths: readonly string[];
}

/**
 * The voice, on this computer: turns what the person says into text with the
 * speech model (one of the local AI's files), in a process of its own. The
 * sound comes as numbers in memory and is never written anywhere.
 */
export interface VoiceService {
  /** Loads the speech model ahead, when a conversation opens: the first answer comes faster. */
  warm(signal: AbortSignal): Promise<void>;
  /** What the person said (16,000 samples a second, one channel), as text; or why it could not be heard. */
  transcribe(samples: Float32Array, signal: AbortSignal): Promise<Heard>;
  /** "Testar": loads the model and turns a short spoken sentence into text, without the microphone. */
  test(signal: AbortSignal): Promise<LocalAiTest>;
  /** Stops the voice's process now: its memory comes back. */
  release(): void;
}

export interface Services {
  azure?: AzureService;
  repos?: ReposService;
  ai?: AiService;
  calendar?: CalendarService;
  localAi?: LocalAiService;
  voice?: VoiceService;
}
