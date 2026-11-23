import type { HarnessApi, Snapshot } from './api';

/**
 * What the desktop shell offers the interface, and nothing more: the interface
 * never receives Node or Electron objects. Absent in a plain browser.
 */

/* --------------------------------------------------------- the person's data */

/** What the screens may ask the app to do with the person's data: the contract, minus reading it. */
export type DataMethod = Exclude<keyof HarnessApi, 'getSnapshot' | 'subscribe'>;

/** Written out, so the app can refuse anything that is not on the list. */
export const DATA_METHODS: readonly DataMethod[] = [
  'addInboxItem',
  'discardInboxItem',
  'organizeInboxItem',
  'convertInboxItem',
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
];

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

export interface DesktopBridge {
  readonly isDesktop: true;
  readonly platform: string;
  readonly capture: CaptureBridge;
  readonly data: DataBridge;
}

/** What the click-catching layer can say to the app. */
export interface OverlayBridge {
  /** A click, in the layer's own coordinates. */
  pick(point: { x: number; y: number }): void;
  cancel(): void;
}

export const CHANNELS = {
  dataLoad: 'data:load',
  dataCall: 'data:call',
  dataChanged: 'data:changed',
  captureStatus: 'capture:status',
  captureStart: 'capture:start',
  captureResult: 'capture:result',
  captureOpenFolder: 'capture:open-folder',
  overlayPick: 'overlay:pick',
  overlayCancel: 'overlay:cancel',
} as const;

/** Passed to a window so its bridge knows which of the two it is. */
export const ROLE_ARGUMENT = '--harness-role=';
