import type { Snapshot } from '../api';
import type { InboxItem, TaskDraft } from '../domain';
import type { OrganizeInput, RememberIdea } from '../engine/services';
import { t } from '../textos';
import { cleanText as clean, compact, isRecord, jsonIn } from './answers';
import { noteLabel, pickNotes } from './brain-search';
import { readIdeas } from './brain-judge';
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
  | { kind: 'new'; draft: TaskDraft; requestedBy?: string; remember?: RememberIdea[] }
  | { kind: 'follow-up'; taskId: string; remember?: RememberIdea[] }
  | { kind: 'not-a-request'; why: string };

/** The tasks a message can belong to: any that is not finished, the most recently worked on first. */
function openTasks(snapshot: Pick<Snapshot, 'tasks'>) {
  return snapshot.tasks
    .filter((task) => task.stage !== 'done')
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))
    .slice(0, MAX_OPEN_TASKS);
}

/** What a request says, for the notes about it to be found: its words, and who asked. */
export function organizeTextOf(item: InboxItem): string {
  return [item.text, item.from].filter(Boolean).join('\n');
}

/**
 * Everything the AI is told about one request. `meaning` says how alike each
 * note is to the request, when the local AI's search is on.
 */
export function organizeInputOf(snapshot: Snapshot, item: InboxItem, now: Date, meaning?: ReadonlyMap<string, number>): OrganizeInput {
  // Who asked counts too: what the person taught about them (who takes care of what) goes along.
  const notes = pickNotes(snapshot.brain, { systemId: item.systemId, repositoryIds: [], text: organizeTextOf(item), ...(meaning ? { meaning } : {}) });
  return {
    request: compact({ text: item.text.slice(0, MAX_REQUEST), from: item.from, receivedAt: item.receivedAt, systemId: item.systemId }),
    today: { date: dayOf(now), weekday: WEEKDAY_NAMES[now.getDay()]! },
    systems: snapshot.systems.map((system) => ({
      id: system.id,
      name: system.name,
      repositories: snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id)).map((repository) => repository.name),
    })),
    openTasks: openTasks(snapshot).map((task) => compact({ id: task.id, title: task.title, requestedBy: task.requestedBy, systemId: task.systemId })),
    notes: notes.map((note) => ({ id: note.id, text: note.text, label: noteLabel(note) })),
    // Facts from someone else's message are kept only when the person allows it.
    remember: snapshot.settings.learnAlone && snapshot.settings.learnFromMessages,
    model: variableValue(snapshot.variables, 'COPILOT_MODELO') ?? 'auto',
  };
}

/* ----------------------------------------------------------- the answer */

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
  const remember = readIdeas(answer['remember']);
  if (kind === 'follow-up') {
    const task = openTasks(snapshot).find((candidate) => candidate.id === answer['taskId']);
    if (task) return compact({ kind: 'follow-up' as const, taskId: task.id, remember: remember.length > 0 ? remember : undefined });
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
    remember: remember.length > 0 ? remember : undefined,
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
