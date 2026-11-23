import { TEAMS_IDS } from './protocol';
import type { ReadReply, ScreenPoint, UiNode } from './protocol';

/**
 * Makes sense of what the screen reader saw: which message was clicked, who
 * wrote it and what it says. Chat messages are recognised by the ids of their
 * parts, never by words, so the language of the other program does not matter.
 */

export interface PickedMessage {
  text: string;
  from?: string;
  /** Where the message is on the screen, to cut the print there. */
  rect?: [number, number, number, number];
  /** How it was understood: a chat message, anything with a name, or nothing at all. */
  how: 'message' | 'named' | 'nothing';
}

/** Above this share of the screen, a named element is a whole panel, not something somebody wrote. */
const TOO_BIG = 0.5;

function flatten(node: UiNode, into: UiNode[] = []): UiNode[] {
  into.push(node);
  for (const child of node.children ?? []) flatten(child, into);
  return into;
}

const contains = (rect: UiNode['rect'], point: ScreenPoint): boolean =>
  rect !== null && point.x >= rect[0] && point.x < rect[0] + rect[2] && point.y >= rect[1] && point.y < rect[1] + rect[3];

const clean = (text: string): string =>
  text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** What an element says: its own name, or what the pieces of text inside it say. */
function spoken(node: UiNode): string {
  if (node.name.trim()) return clean(node.name);
  const pieces: string[] = [];
  for (const inner of flatten(node)) {
    const name = inner.name.trim();
    if (inner !== node && name && pieces.at(-1) !== name) pieces.push(name);
  }
  return clean(pieces.join('\n'));
}

function union(rects: Array<UiNode['rect']>): [number, number, number, number] | undefined {
  const real = rects.filter((rect): rect is [number, number, number, number] => rect !== null && rect[2] > 0 && rect[3] > 0);
  if (real.length === 0) return undefined;
  const left = Math.min(...real.map((rect) => rect[0]));
  const top = Math.min(...real.map((rect) => rect[1]));
  const right = Math.max(...real.map((rect) => rect[0] + rect[2]));
  const bottom = Math.max(...real.map((rect) => rect[1] + rect[3]));
  return [left, top, right - left, bottom - top];
}

/** The number at the end of a message part's id, shared by all the parts of one message. */
function messageIdOf(id: string): string | undefined {
  for (const prefix of Object.values(TEAMS_IDS)) {
    if (id.startsWith(prefix) && id.length > prefix.length) return id.slice(prefix.length);
  }
  return undefined;
}

function chatMessage(reading: ReadReply): PickedMessage | undefined {
  const nodes = [...(reading.subtree ? flatten(reading.subtree) : []), ...reading.path];

  // The clicked element's own way up says which message it is; fall back to the one under the mouse.
  const fromPath = reading.path.map((node) => messageIdOf(node.id)).find((id) => id !== undefined);
  const bodies = nodes.filter((node) => node.id.startsWith(TEAMS_IDS.body));
  const underMouse = bodies.find((node) => contains(node.rect, reading.point));
  const messageId = fromPath ?? (underMouse ? messageIdOf(underMouse.id) : undefined) ?? messageIdOf(bodies[0]?.id ?? '');
  if (messageId === undefined) return undefined;

  const part = (prefix: string): UiNode | undefined => nodes.find((node) => node.id === `${prefix}${messageId}`);
  const body = part(TEAMS_IDS.body);
  const author = part(TEAMS_IDS.author);
  const content = part(TEAMS_IDS.content);

  const text = content ? spoken(content) : body ? spoken(body) : '';
  if (!text) return undefined;

  const from = author ? spoken(author).split('\n')[0] : undefined;
  return {
    text,
    from: from || undefined,
    rect: union([body?.rect ?? null, author?.rect ?? null, content?.rect ?? null]),
    how: 'message',
  };
}

/** Anything else with a name: a line in a document, a cell, a paragraph on a page. */
function namedElement(reading: ReadReply): PickedMessage | undefined {
  const screen = reading.monitor ? reading.monitor.w * reading.monitor.h : Number.POSITIVE_INFINITY;
  for (const node of reading.path) {
    const text = clean(node.name);
    if (!text) continue;
    const area = node.rect ? node.rect[2] * node.rect[3] : 0;
    if (area > screen * TOO_BIG) break;
    return { text, rect: node.rect ?? undefined, how: 'named' };
  }
  return undefined;
}

export function parseReading(reading: ReadReply): PickedMessage {
  return chatMessage(reading) ?? namedElement(reading) ?? { text: '', how: 'nothing' };
}
