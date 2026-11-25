import type { Snapshot } from '../api';
import type { InboxItem, TaskDraft } from '../domain';
import type { OrganizeInput } from '../engine/services';
import { t } from '../textos';
import { pickNotes } from './brain';
import { WEEKDAY_NAMES, dueFromText, priorityFromText } from './due';
import { plainWords } from './naming';
import { suggestTitle } from './request';
import { dayOf } from './usage';
import { variableValue } from './variables';

/**
 * Turning a request into a task: what the AI is told, how what it answers is
 * checked before anything uses it, and the draft simple rules make when the
 * AI is not there. Nothing here talks to the AI.
 */

/** A pasted conversation can be long; this much is plenty to understand a request. */
const MAX_REQUEST = 8000;
/** Tasks the AI is shown, the most recently worked on first. */
const MAX_OPEN_TASKS = 30;
const MAX_TITLE = 120;
const MAX_SUMMARY = 2000;
const MAX_ACCEPTANCE = 8;
const MAX_LINE = 300;
const MAX_NAME = 80;
/** A deadline further away than this is not believed. */
const MAX_DAYS_AHEAD = 366;

/** What a request turned out to be. */
export type Organized =
  | { kind: 'new'; draft: TaskDraft; requestedBy?: string }
  | { kind: 'follow-up'; taskId: string }
  | { kind: 'not-a-request'; why: string };

type Loose = Record<string, unknown>;
const isRecord = (value: unknown): value is Loose => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Drops the keys whose value is `undefined`. */
function compact<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}

/** The tasks a message can belong to: any that is not finished, the most recently worked on first. */
function openTasks(snapshot: Pick<Snapshot, 'tasks'>) {
  return snapshot.tasks
    .filter((task) => task.stage !== 'done')
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))
    .slice(0, MAX_OPEN_TASKS);
}

/** Everything the AI is told about one request. */
export function organizeInputOf(snapshot: Snapshot, item: InboxItem, now: Date): OrganizeInput {
  const notes = pickNotes(snapshot.brain, { systemId: item.systemId, repositoryIds: [], text: item.text });
  return {
    request: compact({ text: item.text.slice(0, MAX_REQUEST), from: item.from, receivedAt: item.receivedAt, systemId: item.systemId }),
    today: { date: dayOf(now), weekday: WEEKDAY_NAMES[now.getDay()]! },
    systems: snapshot.systems.map((system) => ({
      id: system.id,
      name: system.name,
      repositories: snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id)).map((repository) => repository.name),
    })),
    openTasks: openTasks(snapshot).map((task) => compact({ id: task.id, title: task.title, requestedBy: task.requestedBy, systemId: task.systemId })),
    notes: notes.map((note) => ({ id: note.id, text: note.text })),
    model: variableValue(snapshot.variables, 'COPILOT_MODELO') ?? 'auto',
  };
}

/* ----------------------------------------------------------- the answer */

/** The JSON in an answer, even with words around it. */
function jsonIn(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

/** Text the person will read: no control characters, no surrounding space, never longer than `max`, cut at a word. */
function clean(value: unknown, max: number, { oneLine = false }: { oneLine?: boolean } = {}): string {
  if (typeof value !== 'string') return '';
  // Control characters out; line breaks stay where several lines make sense.
  const kept = Array.from(value)
    .map((char) => {
      const code = char.charCodeAt(0);
      if (char === '\n' && !oneLine) return char;
      if (code < 32 || code === 127) return ' ';
      return char;
    })
    .join('');
  const text = (oneLine ? kept.replace(/\s+/g, ' ') : kept.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n')).trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), 1)).trim();
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A deadline the AI gave, believed only if it is a real day from today on, and not too far away. */
function believableDay(value: unknown, now: Date): string | undefined {
  if (typeof value !== 'string') return undefined;
  const parts = ISO_DAY.exec(value.trim());
  if (!parts) return undefined;
  const date = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  if (dayOf(date) !== value.trim()) return undefined;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((date.getTime() - today.getTime()) / 86_400_000);
  return days >= 0 && days <= MAX_DAYS_AHEAD ? value.trim() : undefined;
}

/**
 * What the AI answered, checked against what the app knows. A task or a
 * system it made up is not believed; what is missing comes from the rules.
 * `null` when the answer cannot be read at all.
 */
export function readOrganizeAnswer(raw: unknown, snapshot: Snapshot, item: InboxItem, now: Date): Organized | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const kind = answer['kind'];

  if (kind === 'not-a-request') return { kind, why: clean(answer['why'], 200, { oneLine: true }) || t.auto.notARequest };
  if (kind === 'follow-up') {
    const task = openTasks(snapshot).find((candidate) => candidate.id === answer['taskId']);
    if (task) return { kind, taskId: task.id };
    // A task it made up, or one already finished: the request is new work.
  } else if (kind !== 'new') {
    return null;
  }

  const rules = rulesDraft(item, snapshot, now);
  const system = snapshot.systems.find((candidate) => candidate.id === answer['systemId']);
  const priority = answer['priority'];
  const acceptance = Array.isArray(answer['acceptance'])
    ? answer['acceptance']
        .map((line) => clean(line, MAX_LINE, { oneLine: true }))
        .filter(Boolean)
        .slice(0, MAX_ACCEPTANCE)
    : [];
  const requestedBy = clean(answer['requestedBy'], MAX_NAME, { oneLine: true }) || item.from;
  return compact({
    kind: 'new' as const,
    draft: compact({
      title: clean(answer['title'], MAX_TITLE, { oneLine: true }) || rules.title,
      summary: clean(answer['summary'], MAX_SUMMARY) || rules.summary,
      acceptance,
      systemId: system?.id ?? rules.systemId,
      priority: priority === 1 || priority === 2 || priority === 3 ? priority : rules.priority,
      // No deadline is an answer too; only one that cannot be believed is replaced by what the rules find.
      dueOn: answer['dueOn'] === null || answer['dueOn'] === undefined ? undefined : (believableDay(answer['dueOn'], now) ?? rules.dueOn),
    }),
    requestedBy,
  });
}

/* ------------------------------------------------------------ the rules */

/** The system a request names, when exactly one fits: by its name, or by one of its repositories. */
function systemNamedIn(text: string, snapshot: Pick<Snapshot, 'systems' | 'repositories'>): string | undefined {
  const said = ` ${plainWords(text).join(' ')} `;
  const named = snapshot.systems.filter((system) => {
    const names = [system.name, ...snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id)).map((repository) => repository.name)];
    return names.some((name) => {
      const words = plainWords(name).join(' ');
      return words.length >= 3 && said.includes(` ${words} `);
    });
  });
  return named.length === 1 ? named[0]!.id : undefined;
}

/**
 * The draft plain rules make, when the AI is not there or is not to be used:
 * the first sentence as the title, the request as the description, the system
 * when it is clear, and the deadline and urgency the words give.
 */
export function rulesDraft(item: InboxItem, snapshot: Pick<Snapshot, 'systems' | 'repositories'>, now: Date): TaskDraft {
  const only = snapshot.systems.length === 1 ? snapshot.systems[0]!.id : undefined;
  return compact({
    title: suggestTitle(item.text),
    summary: item.text,
    acceptance: [],
    systemId: item.systemId ?? only ?? systemNamedIn(item.text, snapshot),
    priority: priorityFromText(item.text),
    dueOn: dueFromText(item.text, now),
  });
}
