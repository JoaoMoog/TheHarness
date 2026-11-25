import type { Snapshot } from '../api';
import type { InboxSource } from '../domain';

/**
 * Making sense of a request as it arrives: who asked, what was asked, and a
 * first title for the card. Nothing here uses AI; these are plain rules, so
 * the same text always gives the same answer.
 */

/* ------------------------------------------------------- pasted messages */

export interface ParsedRequest {
  text: string;
  from?: string;
  source?: InboxSource;
}

/** One to five capitalised words, allowing "da", "de", "do", "dos" between them. */
const NAME = String.raw`\p{Lu}[\p{L}'.-]*(?:[ \t]+(?:d[aeo]s?[ \t]+)?\p{Lu}[\p{L}'.-]*){0,4}`;

/**
 * The line a chat puts in front of a copied message: a time between brackets,
 * then who wrote it. The message follows on the same line after a colon, or on
 * the next lines.
 *
 *   [10:32] Marina Duarte
 *   [22/11 10:32] Marina Duarte (Convidado)
 *   [10:32, 22/11/2026] Marina Duarte: Bom dia!
 */
const HEADER = new RegExp(
  String.raw`^\[[^\]\n]*\d{1,2}:\d{2}[^\]\n]*\][ \t]*(${NAME})(?:[ \t]*\([^)\n]{1,40}\))?[ \t]*(?::[ \t]*(.*))?$`,
  'u',
);

interface ChatMessage {
  from: string;
  lines: string[];
}

/**
 * Reads text copied from a chat. The time stamps go away, the first person
 * becomes "who asked" and their messages become the request. What somebody
 * else said in between stays, with their name in front, so nothing is lost.
 *
 * Recognition is best effort: text that does not look like a copied chat is
 * returned exactly as it came.
 */
export function parsePastedRequest(raw: string): ParsedRequest {
  const text = raw.replace(/\r\n?/g, '\n').trim();
  const messages: ChatMessage[] = [];

  for (const line of text.split('\n')) {
    const header = HEADER.exec(line.trim());
    if (header?.[1]) {
      messages.push({ from: header[1].trim(), lines: header[2]?.trim() ? [header[2].trim()] : [] });
      continue;
    }
    const current = messages.at(-1);
    // Text before the first header means this is not a plain copy of a chat.
    if (!current) return { text };
    current.lines.push(line);
  }

  const first = messages[0];
  if (!first) return { text };

  const body = messages
    .map((message) => {
      const said = message.lines.join('\n').trim();
      if (!said) return '';
      return message.from === first.from ? said : `${message.from}: ${said}`;
    })
    .filter(Boolean)
    .join('\n');

  // A header with nothing after it is not a request yet; keep what was pasted.
  return body ? { text: body, from: first.from, source: 'teams' } : { text };
}

/* ------------------------------------------------ the same message again */

/** Where a chat message already went: still a request, a follow-up of a task, or a task. */
export type FiledAt =
  | { kind: 'request'; id: string }
  | { kind: 'pending'; id: string; taskId: string }
  | { kind: 'task'; taskId: string };

/** Where a message picked before ended up, so picking it again files nothing twice. */
export function whereFiled(snapshot: Pick<Snapshot, 'inbox' | 'pending' | 'tasks'>, messageId: string): FiledAt | undefined {
  const request = snapshot.inbox.find((item) => item.messageIds?.includes(messageId));
  if (request) return { kind: 'request', id: request.id };
  const followUp = snapshot.pending.find((item) => item.messageIds?.includes(messageId));
  if (followUp) return { kind: 'pending', id: followUp.id, taskId: followUp.taskId };
  const task = snapshot.tasks.find((candidate) => candidate.origin?.request.messageIds?.includes(messageId));
  return task ? { kind: 'task', taskId: task.id } : undefined;
}

/* ----------------------------------------------------------- card titles */

const MAX_TITLE = 72;

const GREETINGS = ['bom dia', 'boa tarde', 'boa noite', 'tudo bem', 'tudo bom', 'e aí', 'e ai', 'olá', 'ola', 'opa', 'oie', 'oii', 'oi'];
/** Who a hello may be addressed to besides a name. */
const EVERYONE = new Set(['pessoal', 'time', 'galera', 'gente', 'turma']);

interface Greeting {
  /** What comes after the hello. */
  rest: string;
  /** True for "Oi, …" and "Oi! …": the hello is set apart from what follows. */
  setApart: boolean;
}

function greetingOf(sentence: string): Greeting | null {
  const lower = sentence.toLocaleLowerCase('pt-BR');
  for (const greeting of GREETINGS) {
    if (!lower.startsWith(greeting)) continue;
    const next = lower.charAt(greeting.length);
    if (next !== '' && next !== ' ' && next !== ',' && next !== '!') continue;
    return { rest: sentence.slice(greeting.length).replace(/^[\s,!]+/, ''), setApart: next === ',' || next === '!' };
  }
  return null;
}

/** "Oi!", "Bom dia, Marina", "Olá pessoal": a hello and, at most, who it is for. */
function isOnlyGreeting(sentence: string): boolean {
  const greeting = greetingOf(sentence);
  if (!greeting) return false;
  const words = greeting.rest.split(/\s+/).filter(Boolean);
  return words.length <= 2 && words.every((word) => EVERYONE.has(word.toLowerCase()) || /^\p{Lu}/u.test(word));
}

/**
 * A first title for the card, taken from the request itself: its first
 * sentence, without the hello and without running too long.
 */
export function suggestTitle(text: string): string {
  const sentences = text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?…])\s+/)
    .map((sentence) => sentence.replace(/[.!?…\s]+$/, '').trim())
    .filter(Boolean);

  const sentence = sentences.find((candidate) => !isOnlyGreeting(candidate)) ?? sentences[0] ?? '';
  const greeting = greetingOf(sentence);
  const title = greeting?.setApart && greeting.rest ? greeting.rest : sentence;
  const capitalised = title.charAt(0).toUpperCase() + title.slice(1);
  if (capitalised.length <= MAX_TITLE) return capitalised;

  // Cut at a word, never in the middle of one.
  const cut = capitalised.slice(0, MAX_TITLE + 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), 1)).replace(/[ ,;:–-]+$/, '');
}

/* ------------------------------------------------------------- who asked */

/**
 * The people who asked for something lately, most recent first, so the next
 * request from one of them is a single click.
 */
export function recentRequesters(snapshot: Pick<Snapshot, 'inbox' | 'tasks'>, limit = 4): string[] {
  const mentions = [
    ...snapshot.inbox.map((item) => ({ name: item.from, at: item.receivedAt })),
    ...snapshot.tasks.map((task) => ({ name: task.requestedBy, at: task.lastActivityAt })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const names = new Map<string, string>();
  for (const { name } of mentions) {
    const key = name?.trim().toLocaleLowerCase('pt-BR');
    if (name && key && !names.has(key)) names.set(key, name.trim());
  }
  return [...names.values()].slice(0, limit);
}
