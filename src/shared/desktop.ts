import type { HarnessApi, Snapshot } from './api';

/**
 * What the desktop shell offers the interface, and nothing more: the interface
 * never receives Node or Electron objects. Absent in a plain browser.
 */

/* --------------------------------------------------------- the person's data */

/** What the screens may ask the app to do with the person's data: the contract, minus reading it. */
/** Secrets do not travel this way: they have a one-way channel of their own. */
export type DataMethod = Exclude<keyof HarnessApi, 'getSnapshot' | 'subscribe' | 'setSecret' | 'saveDiagnostics'>;

/** Written out, so the app can refuse anything that is not on the list. */
const LISTED_METHODS = [
  'addInboxItem',
  'editInboxItem',
  'discardInboxItem',
  'organizeInboxItem',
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
  'refreshCards',
  'seenCard',
  'previewCard',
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
export type AppCommand = 'capture';

export interface DesktopBridge {
  readonly isDesktop: true;
  readonly platform: string;
  readonly capture: CaptureBridge;
  readonly data: DataBridge;
  /** Returns the function that stops listening. */
  onCommand(listener: (command: AppCommand) => void): () => void;
  /** What a command opened was closed again, so the app can go back to where it was. */
  commandDone(command: AppCommand): void;
}

/* --------------------------------------------------------- the corner notice */

/** What the little window in the corner shows about the message just picked. */
export interface NoticeState {
  /** The request the notice is about. It keeps this id when it becomes a follow-up. */
  id: string;
  text: string;
  from?: string;
  image?: { src: string; width: number; height: number };
  /** Tasks to offer, most likely first. Empty once the message was filed. */
  tasks: Array<{ id: string; title: string }>;
  /** Set once the message was filed under a task: the task's title. */
  attachedTo?: string;
  /** True when no text could be read, so the notice asks for a line. */
  needsText: boolean;
  /** How many messages the request was made of, when more than one were picked. */
  count?: number;
  /** Set when everything picked had been filed before: where it is, in a sentence. Nothing new was kept. */
  already?: string;
}

/** What the corner notice can say to the app. Each one is about the message it is showing. */
export interface NoticeBridge {
  /** `null` means there is nothing to show any more. Returns the function that stops listening. */
  onShow(listener: (state: NoticeState | null) => void): () => void;
  /** The page is up and listening. */
  ready(): void;
  attach(taskId: string): void;
  undo(): void;
  /** Leaves the message in the inbox and closes the notice. */
  keep(): void;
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
} as const;

/** Passed to a window so its bridge knows which one it is: the app, the cover or the notice. */
export const ROLE_ARGUMENT = '--harness-role=';

/**
 * How an error nobody caught starts on the app's terminal. The app writes it
 * down and carries on (src/main/errors.ts); the tests look for this line.
 */
export const UNEXPECTED_ERROR_MARK = 'harness: unexpected error';
