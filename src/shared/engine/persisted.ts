import type { Snapshot } from '../api';
import type {
  AppProblem,
  Connection,
  InboxItem,
  InboxSource,
  PendingItem,
  RepositoryDef,
  Settings,
  SystemDef,
  Task,
  TaskDraft,
  TaskStage,
} from '../domain';
import { featuresOf } from '../rules/features';
import { TASK_STAGE_ORDER } from '../domain';

/**
 * What the app keeps between one day and the next: only what the person
 * made. Everything else on the screen (connections, pipelines, what the
 * agents did) is rebuilt when the app opens.
 *
 * The shape on disk has a version. When it changes, `migrate` learns one
 * more step, and old files keep opening.
 */

export const STATE_VERSION = 1;

export interface PersistedState {
  version: typeof STATE_VERSION;
  tasks: Task[];
  inbox: InboxItem[];
  pending: PendingItem[];
  systems: SystemDef[];
  repositories: RepositoryDef[];
  settings: Settings;
}

export const DEFAULT_SETTINGS: Settings = {
  captureShortcut: 'Ctrl + Alt + A',
  pickShortcut: 'Ctrl + Alt + P',
  startWithSystem: false,
  maxTasksInProgress: 3,
  tasksFolder: '',
};

export function emptyState(): PersistedState {
  return {
    version: STATE_VERSION,
    tasks: [],
    inbox: [],
    pending: [],
    systems: [],
    repositories: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

/* ------------------------------------------------------------ reading files */

type Loose = Record<string, unknown>;

const isRecord = (value: unknown): value is Loose => typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback);
const optionalText = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);
const SOURCES: readonly InboxSource[] = ['teams', 'meeting', 'other'];
const source = (value: unknown): InboxSource => (SOURCES.includes(value as InboxSource) ? (value as InboxSource) : 'other');

function images(value: unknown): InboxItem['images'] {
  const kept = list(value).flatMap((entry) =>
    isRecord(entry) && typeof entry['src'] === 'string'
      ? [{ src: entry['src'], width: Number(entry['width']) || 0, height: Number(entry['height']) || 0 }]
      : [],
  );
  return kept.length > 0 ? kept : undefined;
}

/** Drops the keys whose value is `undefined`, so what is read back equals what was written. */
function compact<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}

/** What the organizer suggested for a request, when it has read it. */
function draft(value: unknown): TaskDraft | undefined {
  if (!isRecord(value) || typeof value['title'] !== 'string') return undefined;
  const given = value['priority'];
  const priority: TaskDraft['priority'] = given === 1 || given === 2 || given === 3 ? given : undefined;
  return compact({
    title: value['title'],
    summary: text(value['summary']),
    acceptance: list(value['acceptance']).filter((line): line is string => typeof line === 'string'),
    systemId: optionalText(value['systemId']),
    dueOn: optionalText(value['dueOn']),
    priority,
  });
}

function request(entry: unknown): InboxItem[] {
  if (!isRecord(entry) || typeof entry['id'] !== 'string' || typeof entry['text'] !== 'string') return [];
  return [
    compact({
      id: entry['id'],
      text: entry['text'],
      from: optionalText(entry['from']),
      source: source(entry['source']),
      receivedAt: text(entry['receivedAt'], new Date(0).toISOString()),
      systemId: optionalText(entry['systemId']),
      suggestion: draft(entry['suggestion']),
      images: images(entry['images']),
    }),
  ];
}

function followUp(entry: unknown): PendingItem[] {
  if (!isRecord(entry) || typeof entry['id'] !== 'string' || typeof entry['taskId'] !== 'string') return [];
  return [
    compact({
      id: entry['id'],
      taskId: entry['taskId'],
      text: text(entry['text']),
      from: optionalText(entry['from']),
      source: source(entry['source']),
      createdAt: text(entry['createdAt'], new Date(0).toISOString()),
      images: images(entry['images']),
      doneAt: optionalText(entry['doneAt']),
    }),
  ];
}

const NOT_STARTED = { status: 'not-started' } as const;

function task(entry: unknown): Task[] {
  if (!isRecord(entry) || typeof entry['id'] !== 'string' || typeof entry['title'] !== 'string') return [];
  const stage = TASK_STAGE_ORDER.includes(entry['stage'] as TaskStage) ? (entry['stage'] as TaskStage) : 'todo';
  const priority = entry['priority'] === 1 || entry['priority'] === 3 ? entry['priority'] : 2;
  const stopped = entry['stoppedAt'];
  const known = entry as Partial<Task>;
  return [
    compact({
      id: entry['id'],
      cardId: typeof entry['cardId'] === 'number' ? entry['cardId'] : undefined,
      title: entry['title'],
      systemId: optionalText(entry['systemId']),
      requestedBy: optionalText(entry['requestedBy']),
      summary: text(entry['summary']),
      acceptance: list(entry['acceptance']).filter((line): line is string => typeof line === 'string'),
      priority,
      dueOn: optionalText(entry['dueOn']),
      stage,
      stoppedAt:
        isRecord(stopped) && typeof stopped['note'] === 'string'
          ? { note: stopped['note'], at: text(stopped['at'], new Date(0).toISOString()) }
          : undefined,
      lastActivityAt: text(entry['lastActivityAt'], new Date(0).toISOString()),
      // What only connections can fill in is kept as it was written, when it is there.
      repositories: Array.isArray(known.repositories) ? known.repositories : [],
      review: isRecord(known.review) ? known.review : { status: 'none' },
      promotions: isRecord(known.promotions) ? known.promotions : { dev: NOT_STARTED, hml: NOT_STARTED, prod: NOT_STARTED },
      clientValidation: known.clientValidation ?? 'not-sent',
      clientValidationSince: optionalText(entry['clientValidationSince']),
      mixedChanges: isRecord(known.mixedChanges) ? known.mixedChanges : undefined,
      documents: Array.isArray(known.documents) ? known.documents : [],
      history: list(entry['history']).flatMap((line) =>
        isRecord(line) && typeof line['text'] === 'string' ? [{ at: text(line['at']), text: line['text'] }] : [],
      ),
    } satisfies Task),
  ];
}

function settings(value: unknown): Settings {
  if (!isRecord(value)) return { ...DEFAULT_SETTINGS };
  const limit = Number(value['maxTasksInProgress']);
  return {
    captureShortcut: text(value['captureShortcut'], DEFAULT_SETTINGS.captureShortcut),
    pickShortcut: text(value['pickShortcut'], DEFAULT_SETTINGS.pickShortcut),
    startWithSystem: value['startWithSystem'] === true,
    maxTasksInProgress: Number.isInteger(limit) && limit >= 1 && limit <= 20 ? limit : DEFAULT_SETTINGS.maxTasksInProgress,
    tasksFolder: text(value['tasksFolder']),
  };
}

function system(entry: unknown): SystemDef[] {
  if (!isRecord(entry) || typeof entry['id'] !== 'string' || typeof entry['name'] !== 'string') return [];
  const known = entry as Partial<SystemDef>;
  return [
    {
      id: entry['id'],
      name: entry['name'],
      cards: isRecord(known.cards) ? known.cards : { azureProject: '', board: '' },
      code: isRecord(known.code) ? known.code : { azureProject: '' },
      pipelines: isRecord(known.pipelines) ? known.pipelines : { azureProject: '' },
      repositoryIds: Array.isArray(known.repositoryIds) ? known.repositoryIds : [],
      pipelineIds: Array.isArray(known.pipelineIds) ? known.pipelineIds : [],
    },
  ];
}

/**
 * Turns whatever was read from disk into today's shape. It forgives what it
 * can (a missing list, an entry cut short) and throws only when the file is
 * not the app's at all, or was written by a newer version of the app.
 */
export function migrate(raw: unknown): PersistedState {
  if (!isRecord(raw)) throw new Error('This is not a Harness data file.');
  const version = raw['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new Error('This is not a Harness data file.');
  }
  if (version > STATE_VERSION) throw new Error(`This data file was written by a newer version of the app (${version}).`);

  // Version 1 is the only one so far. A later version adds its step here, before the reading below.
  const tasks = list(raw['tasks']).flatMap(task);
  const taskIds = new Set(tasks.map((entry) => entry.id));
  return {
    version: STATE_VERSION,
    tasks,
    inbox: list(raw['inbox']).flatMap(request),
    // A follow-up whose task is gone has nowhere to be shown.
    pending: list(raw['pending'])
      .flatMap(followUp)
      .filter((entry) => taskIds.has(entry.taskId)),
    systems: list(raw['systems']).flatMap(system),
    repositories: list(raw['repositories']).filter((entry): entry is RepositoryDef => isRecord(entry) && typeof entry['id'] === 'string'),
    settings: settings(raw['settings']),
  };
}

/* ------------------------------------------------------------- the picture */

/** Until connections exist, this is what the app says about each of them. */
export const LOCAL_CONNECTIONS: Connection[] = [
  { id: 'copilot', status: 'unavailable', detail: '' },
  { id: 'azure', status: 'unavailable', detail: '' },
  { id: 'folders', status: 'unavailable', detail: '' },
  { id: 'teams', status: 'manual', detail: '' },
];

/** The full picture the screens read, from what is kept and what is known right now. */
export function toSnapshot(state: PersistedState, problems: AppProblem[] = []): Snapshot {
  return {
    isSampleData: false,
    systems: state.systems,
    repositories: state.repositories,
    tasks: state.tasks,
    inbox: state.inbox,
    pending: state.pending,
    pipelines: [],
    runs: [],
    agentActivity: [],
    aiUsage: { used: 0, allowance: 0 },
    connections: LOCAL_CONNECTIONS,
    features: featuresOf(LOCAL_CONNECTIONS),
    azureProjects: [],
    settings: state.settings,
    problems,
  };
}

/** What of a picture is worth keeping. */
export function toPersisted(snapshot: Snapshot): PersistedState {
  return {
    version: STATE_VERSION,
    tasks: snapshot.tasks,
    inbox: snapshot.inbox,
    pending: snapshot.pending,
    systems: snapshot.systems,
    repositories: snapshot.repositories,
    settings: snapshot.settings,
  };
}
