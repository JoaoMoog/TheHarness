/**
 * What the app and its screen reader say to each other. The reader is a small
 * separate program (Windows only) that looks at whatever is under the mouse
 * through the same door screen readers use, and reports what it found. It
 * interprets nothing: every decision is made on this side, where it is tested.
 *
 * Each message is one line of JSON. Coordinates are physical pixels.
 */

/** One element of another program's interface, as the reader saw it. */
export interface UiNode {
  /** The kind of element: "Group", "Text", "Hyperlink"… */
  type: string;
  /** For web content, the element's `id` attribute. */
  id: string;
  /** For web content, the element's `class` attribute. */
  cls: string;
  /** The name a screen reader would speak. */
  name: string;
  /** x, y, width, height. */
  rect: [number, number, number, number] | null;
  children?: UiNode[];
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface MonitorInfo {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 1 at 100%, 1.25 at 125%… */
  scale: number;
}

export interface WindowInfo {
  cls: string;
  title: string;
  process: string;
  rect: [number, number, number, number] | null;
}

/** The first line the reader writes when it starts. */
export interface ReaderHello {
  hello: 1;
  protocol: number;
  reader: string;
  os: string;
  /** False when the accessibility door is closed to it on this computer. */
  uia: boolean;
  error?: string;
}

/** Gets the window under the mouse ready to be read. Sent again and again while the person aims. */
export interface WakeRequest {
  cmd: 'wake';
  at: 'cursor' | ScreenPoint;
  /** The app's own windows (its cover is on top of everything by then), to be looked through. */
  skipPids: number[];
}

export interface ReadRequest {
  cmd: 'read';
  /** "cursor" lets the reader ask Windows where the mouse is, in its own units. */
  at: 'cursor' | ScreenPoint;
  /** Windows that belong to the app itself and must be looked through. */
  skipPids: number[];
  /** Which element ids mark a chat message. */
  anchor: string;
  climbMax: number;
  maxNodes: number;
  maxDepth: number;
  nameMax: number;
  /** A program may still be building what it exposes; keep trying this long. */
  budgetMs: number;
  everyMs: number;
}

export interface ReadReply {
  ok: true;
  v: 1;
  point: ScreenPoint;
  monitor: MonitorInfo | null;
  window: WindowInfo | null;
  /** From the element under the mouse up to its window. */
  path: UiNode[];
  /** Where in `path` the first chat-message id is, or -1. */
  anchorIndex: number;
  /** The message and what is around it when one was found; otherwise what was under the mouse. */
  subtree: UiNode | null;
  /** True when `subtree` was cut short by the limits asked for. */
  truncated?: boolean;
  /**
   * With no message found over a browser page: how far inside the page the answer came from
   * (-1 the frame around it, 0 the page's own window, 1 the page as a whole, 2 something in it).
   * -2 when that was not looked at.
   */
  webDepth?: number;
  /** True when the reader had to ask the window to describe itself during this read. */
  woke?: boolean;
  attempts: number;
  ms: number;
}

export type ReadFailure = 'no-element' | 'own-window' | 'timeout' | 'exception' | 'unavailable';

export interface ErrorReply {
  ok: false;
  error: ReadFailure;
  detail?: string;
}

export type Reading = ReadReply | ErrorReply;

/**
 * Ids Microsoft Teams gives the parts of a message. They are not a promise
 * from Microsoft, so they live here, in one place, next to the tests that use
 * real samples.
 */
export const TEAMS_IDS = {
  body: 'message-body-',
  author: 'author-',
  content: 'content-',
  timestamp: 'timestamp-',
} as const;

export const READ_DEFAULTS: Omit<ReadRequest, 'cmd' | 'at' | 'skipPids'> = {
  anchor: '^(message-body|content|author|timestamp)-',
  climbMax: 4,
  maxNodes: 400,
  maxDepth: 10,
  nameMax: 4000,
  // Only spent on a browser-based program that has not described its contents yet
  // (the first pick after it opened); everything else answers at once.
  budgetMs: 3000,
  everyMs: 150,
};
