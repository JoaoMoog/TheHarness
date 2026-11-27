import type { HarnessApi, Snapshot } from './api';
import type { PrevalidationWait } from './domain';

/**
 * What the desktop shell offers the interface, and nothing more: the interface
 * never receives Node or Electron objects. Absent in a plain browser.
 */

/* --------------------------------------------------------- the person's data */

/** What the screens may ask the app to do with the person's data: the contract, minus reading it. */
/** Secrets do not travel this way: they have a one-way channel of their own. */
/** Nor does what only the prototype pretends. */
export type DataMethod = Exclude<keyof HarnessApi, 'getSnapshot' | 'subscribe' | 'setSecret' | 'saveDiagnostics' | 'openBrainFolder' | 'pretendLocalAiRound'>;

/** Written out, so the app can refuse anything that is not on the list. */
const LISTED_METHODS = [
  'addInboxItem',
  'editInboxItem',
  'discardInboxItem',
  'convertInboxItem',
  'makeTask',
  'undoTask',
  'editTask',
  'attachRequestToTask',
  'detachPending',
  'addPending',
  'setPendingDone',
  'removePending',
  'moveTask',
  'startTask',
  'saveStoppedNote',
  'focusTask',
  'previewConclude',
  'concludeTask',
  'undoCardMove',
  'requestReview',
  'promote',
  'sendTestScript',
  'recordClientValidation',
  'runPipeline',
  'savePipelineStages',
  'saveSystem',
  'saveRepository',
  'saveSettings',
  'pickFromScreen',
  'connect',
  'disconnect',
  'testConnection',
  'findRepositories',
  'removeSystem',
  'setVariable',
  'exportVariables',
  'importVariables',
  'prevalidateTask',
  'cancelPrevalidation',
  'judgeFinding',
  'saveNote',
  'removeNote',
  'undoBrainEvent',
  'resolveReview',
  'restoreNote',
  'chooseLocalAiFiles',
  'cancelLocalAi',
  'removeLocalAi',
  'testLocalAi',
  'transcribe',
  'startConversation',
  'answerConversation',
  'skipQuestion',
  'undoConversationChange',
  'acceptConversationChange',
  'endConversation',
  'cancelTranscription',
  'refreshCards',
  'refreshMeetings',
  'seenCard',
  'previewCard',
  'createCard',
  'linkCard',
] as const satisfies readonly DataMethod[];

export const DATA_METHODS: readonly DataMethod[] = LISTED_METHODS;

/** Does not compile, and names the method, when one on the contract is missing from the list above. */
type ListsEvery<Missing extends never> = Missing;
export type EveryDataMethodListed = ListsEvery<Exclude<DataMethod, (typeof LISTED_METHODS)[number]>>;

/** The picture of the app at some moment. A higher `revision` is a later picture. */
export interface Pictured {
  revision: number;
  snapshot: Snapshot;
}

/** The answer to one request, with the picture as it was right after. */
export interface DataReply extends Pictured {
  result: unknown;
}

export interface DataBridge {
  load(): Promise<Pictured>;
  call(method: DataMethod, args: unknown[]): Promise<DataReply>;
  /**
   * Keeps a secret, or forgets it with `null`. One way only: the answer is
   * the picture (which says the secret is kept), never the value.
   */
  setSecret?(name: string, value: string | null): Promise<Pictured>;
  /** Writes the connections' diagnostics and shows the folder. */
  saveDiagnostics?(): Promise<void>;
  /** Opens the second brain's folder. */
  openBrainFolder?(): Promise<void>;
  /** Tells when the picture changed for a reason other than this window's own request. */
  onChanged(listener: (picture: Pictured) => void): () => void;
}

/* -------------------------------------------------- picking from the screen */

/** What came out of picking something from the screen, shown back to the person. */
export interface CaptureTestResult {
  at: string;
  /** How it was understood: a chat message, something else with a name, or not at all. */
  how: 'message' | 'named' | 'nothing';
  text: string;
  from?: string;
  /** The cut of the screen, when a print could be taken. */
  image?: { src: string; width: number; height: number };
  /** The window it was picked from. */
  window?: { title: string; process: string };
  /** Whether the text reader answered, and if not, why. */
  reader: 'ok' | 'unavailable' | 'timeout' | 'failed';
  ms: number;
  /** Where the files of this capture were written. */
  folder: string;
}

export interface CaptureStatus {
  /** Whether this computer can read text from other windows: yes, there is no reader, or it did not start. */
  reader: 'ready' | 'unavailable' | 'blocked';
  shortcut: { keys: string; registered: boolean };
}

export interface CaptureBridge {
  status(): Promise<CaptureStatus>;
  /** Starts picking. The answer arrives through `onResult`. */
  start(): Promise<void>;
  /** `null` means the person gave up (Esc). Returns the function that stops listening. */
  onResult(listener: (result: CaptureTestResult | null) => void): () => void;
  openFolder(): Promise<void>;
}

/** Something asked of the app from outside its window: a system-wide shortcut, or the tray. */
/** "capture": open "Anotar pedido". `open-task`: show a task, asked from the corner notice. */
export type AppCommand = 'capture' | { kind: 'open-task'; taskId: string };

/**
 * What Windows says about the microphone for desktop programs (Configurações ›
 * Privacidade › Microfone): `denied` when it is off for them. Elsewhere, and
 * on older Windows, `unknown`.
 */
export type MicAccess = 'granted' | 'denied' | 'restricted' | 'not-determined' | 'unknown';

export interface DesktopBridge {
  readonly isDesktop: true;
  readonly platform: string;
  readonly capture: CaptureBridge;
  readonly data: DataBridge;
  /** Whether Windows lets the app use the microphone: asked when it would not open, to say why. */
  micAccess(): Promise<MicAccess>;
  /** Returns the function that stops listening. */
  onCommand(listener: (command: AppCommand) => void): () => void;
  /** What a command opened was closed again, so the app can go back to where it was. */
  commandDone(command: AppCommand): void;
}

/* --------------------------------------------------------- the corner notice */

/**
 * Where the request the notice shows is now. It follows the request:
 * `working` while Automático reads it, then `task`, `follow-up` or
 * `not-a-request`; `saved` while it waits in the inbox for the person;
 * `already` when everything picked had been filed before.
 */
export type NoticeStage = 'saved' | 'working' | 'not-a-request' | 'follow-up' | 'task' | 'card' | 'already' | 'focus';

/**
 * A notice about the task the person is on: the one they switched to (and
 * where they stopped on the one they left), where they stopped on it (someone
 * called, a meeting began), what they are on once a meeting ended, or the one
 * to start. Nothing is timed, so nothing asks for a click to go on.
 */
export interface FocusNoticeState {
  kind: 'switched' | 'stopped' | 'back' | 'suggest';
  /** The task on now (switched, stopped, back), or suggested. */
  task: { id: string; title: string };
  /** switched: the task left behind, to say where the person stopped on it. */
  left?: { id: string; title: string; note?: string };
  /** stopped and back: where the person stopped last time, to start from. */
  note?: string;
  /** switched: the card moved by itself; "Desfazer" takes it back while it is still there. */
  moved?: { cardId: number; from: string; to: string };
  /** suggest: why, and what to do first, already in words. */
  why?: string;
  firstStep?: string;
  /** stopped: why it asks where the person stopped. */
  stoppedFor?: 'called' | 'meeting';
  /** stopped for a meeting: which one. Its name stays on this computer. */
  meeting?: string;
  /** back and suggest: a meeting just ended. */
  afterMeeting?: boolean;
  /** After a meeting: the time free now, in words ("Livre até 15:00 (50 min)"). */
  free?: string;
  /** After a meeting: what arrived during it and waited, in words. */
  held?: string;
}

/** What the person answered on a notice about the task they are on. */
export type FocusAnswer =
  | { kind: 'stopped'; note: string }
  | { kind: 'undo-move' }
  | { kind: 'start' }
  | { kind: 'another' };

/** What the little window in the corner (and the notice inside the app) shows about a request just picked. */
export interface NoticeState {
  /** The request the notice is about. It keeps this id as a follow-up, and as the origin of a task. */
  id: string;
  stage: NoticeStage;
  text: string;
  from?: string;
  image?: { src: string; width: number; height: number };
  /** How many messages the request was made of, when more than one were picked. */
  count?: number;
  /** `saved`: tasks to file it under, most likely first. */
  tasks: Array<{ id: string; title: string }>;
  /** `saved`: no text could be read, so the notice asks for a line. */
  needsText: boolean;
  /** `not-a-request`, or `saved` after Automático could not read it: why, in a sentence. */
  why?: string;
  /** `follow-up`, `task` and `card`: the task it is part of now. */
  task?: { id: string; title: string; system?: string };
  /** `task`: the systems to choose from, when nobody knows which one it is. */
  systems?: Array<{ id: string; name: string }>;
  /** `task`: where the reading of its code is. `ended`: it stopped before the end. */
  prevalidation?: { status: 'queued' | 'running' | 'done' | 'ended'; questions: number; askTo?: string };
  /** `task`: what stops its code from being read. */
  waiting?: PrevalidationWait;
  /** `follow-up` and `task`: "Desfazer" can still take it back to the inbox. */
  canUndo: boolean;
  /** `already`: where the messages picked again are, in a sentence. Nothing new was kept. */
  already?: string;
  /** `focus`: what the notice says about the task the person is on. */
  focus?: FocusNoticeState;
  /** A soft sound when it shows up: the person turned it on. */
  sound?: boolean;
}

/** What the corner notice can say to the app. Each one is about the message it is showing. */
export interface NoticeBridge {
  /** `null` means there is nothing to show any more. Returns the function that stops listening. */
  onShow(listener: (state: NoticeState | null) => void): () => void;
  /** The page is up and listening. */
  ready(): void;
  attach(taskId: string): void;
  /** Takes it back: out of the task it was filed under, or the task the app made of it. */
  undo(): void;
  /** Turns the request into a task, the same as "Virar tarefa". */
  makeTask(): void;
  /** Says which system the task made of it belongs to. */
  chooseSystem(systemId: string): void;
  /** Opens the app on the task. */
  openTask(): void;
  /** Leaves the message in the inbox and closes the notice. */
  keep(): void;
  /** An answer about the task the person is on. */
  focus(answer: FocusAnswer): void;
  discard(): void;
  setText(text: string): void;
  /** How tall the notice is now, so the window fits it. */
  resize(height: number): void;
}

/** A message marked on the cover, in the cover's own coordinates. `reading` while its text is being read. */
export interface OverlayMark {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  reading: boolean;
}

/** What the cover shows: waiting for one click, or marking several messages. */
export interface OverlayState {
  many: boolean;
  /** The marks on this layer's display. */
  marks: OverlayMark[];
  /** Messages marked on every display. */
  count: number;
}

/** What the click-catching layer can say to the app, and hear from it. */
export interface OverlayBridge {
  /** A click, in the layer's own coordinates. */
  pick(point: { x: number; y: number }): void;
  /** Done marking: the marked messages become one request. */
  done(): void;
  cancel(): void;
  /** Returns the function that stops listening. */
  onState(listener: (state: OverlayState) => void): () => void;
}

export const CHANNELS = {
  dataLoad: 'data:load',
  dataCall: 'data:call',
  dataChanged: 'data:changed',
  secretSet: 'secret:set',
  diagnosticsSave: 'diagnostics:save',
  brainFolderOpen: 'brain:open-folder',
  appCommand: 'app:command',
  appCommandDone: 'app:command-done',
  captureStatus: 'capture:status',
  captureStart: 'capture:start',
  captureResult: 'capture:result',
  captureOpenFolder: 'capture:open-folder',
  overlayPick: 'overlay:pick',
  overlayDone: 'overlay:done',
  overlayCancel: 'overlay:cancel',
  overlayState: 'overlay:state',
  noticeShow: 'notice:show',
  noticeReady: 'notice:ready',
  noticeAttach: 'notice:attach',
  noticeUndo: 'notice:undo',
  noticeKeep: 'notice:keep',
  noticeDiscard: 'notice:discard',
  noticeText: 'notice:text',
  noticeSize: 'notice:size',
  noticeMakeTask: 'notice:make-task',
  noticeChooseSystem: 'notice:choose-system',
  noticeOpenTask: 'notice:open-task',
  noticeFocus: 'notice:focus',
  micAccess: 'mic:access',
} as const;

/** Passed to a window so its bridge knows which one it is: the app, the cover or the notice. */
export const ROLE_ARGUMENT = '--harness-role=';

/**
 * How an error nobody caught starts on the app's terminal. The app writes it
 * down and carries on (src/main/errors.ts); the tests look for this line.
 */
export const UNEXPECTED_ERROR_MARK = 'harness: unexpected error';
