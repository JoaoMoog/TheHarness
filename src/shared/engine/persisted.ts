import type { Snapshot } from '../api';
import type {
  AiUsage,
  AppProblem,
  AzureProject,
  BrainNote,
  CardCategory,
  CardInfo,
  CardNote,
  CardSync,
  Connection,
  ConnectionId,
  ConnectionMethod,
  Finding,
  FindingSection,
  FindingVerdict,
  Focus,
  InboxAuto,
  InboxItem,
  InboxSource,
  NoteKind,
  NoteReview,
  NoteSource,
  NoteSourceKind,
  NoteStatus,
  NoteTrust,
  PendingItem,
  Prevalidation,
  PrevalidationProblem,
  PrevalidationStatus,
  PrevalidationWait,
  RepositoryDef,
  Settings,
  SystemDef,
  Task,
  TaskDraft,
  TaskOrigin,
  TaskStage,
} from '../domain';
import { KIND_OF_SECTION, TRUST_OF_SOURCE } from '../rules/brain';
import { featuresOf } from '../rules/features';
import { variableDef, variablesOf } from '../rules/variables';
import type { KeptValue } from '../rules/variables';
import { TASK_STAGE_ORDER } from '../domain';

/**
 * What the app keeps between one day and the next: only what the person
 * made. Everything else on the screen (connections, pipelines, what the
 * agents did) is rebuilt when the app opens.
 *
 * The shape on disk has a version. When it changes, `migrate` learns one
 * more step, and old files keep opening.
 */

export const STATE_VERSION = 5;

/** What is kept of a connection: never a secret, only what the screen shows about it. */
export interface KeptConnection {
  id: Extract<ConnectionId, 'azure' | 'copilot' | 'calendar' | 'folders'>;
  connected: boolean;
  account?: string;
  method?: ConnectionMethod;
  detail?: string;
  checkedAt?: string;
  cardsReadAt?: string;
}

export interface PersistedState {
  version: typeof STATE_VERSION;
  tasks: Task[];
  inbox: InboxItem[];
  pending: PendingItem[];
  systems: SystemDef[];
  repositories: RepositoryDef[];
  settings: Settings;
  /** Ajustes › Administração: values that are not secret. Secrets are kept elsewhere, encrypted. */
  variables: Record<string, KeptValue>;
  /**
   * The counts of each note of the second brain that change all the time.
   * The notes themselves are kept on their own, one file each (`BrainStore`).
   */
  brainStats: Record<string, NoteStats>;
  /** The notes as files before 0.9.0 kept them, inside this file. Read once, to move them out; never written. */
  oldBrain?: BrainNote[];
  /** What Azure showed the last time, so the systems can be set up offline. */
  azureProjects: AzureProject[];
  connections: KeptConnection[];
  /** AI credits used, counted by month ("2026-11"); and what Automático spent on its last day. */
  aiUsage: { month: string; used: number; automatic?: AiUsage['automatic'] };
  /** The task the person is on. Kept so a stretch cut short by a closing app ends where it was last seen. */
  focus?: Focus;
  /** The task the person stepped away from. */
  /**
   * Keys a newer version of the app wrote and this one does not know. They
   * are written back as they were, so going back and forth loses nothing.
   */
  extra?: Record<string, unknown>;
}

/**
 * What the app keeps about a note on the side, never its words: how many
 * requests it went with, when it was last found to hold, and the notes kept
 * apart from it.
 */
export type NoteStats = Pick<BrainNote, 'uses' | 'lastUsedAt' | 'checkedAt' | 'goodUses' | 'apart'>;

/** Thrown for a data file written by a newer version of the app: it opens only to be read. */
export class NewerVersionError extends Error {
  constructor(readonly version: number) {
    super(`This data file was written by a newer version of the app (${version}).`);
    this.name = 'NewerVersionError';
  }
}

/** The month credits are counted in. */
export const monthOf = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

export const DEFAULT_SETTINGS: Settings = {
  captureShortcut: 'Ctrl + Alt + A',
  pickShortcut: 'Ctrl + Alt + P',
  startWithSystem: false,
  maxTasksInProgress: 3,
  tasksFolder: '',
  automatic: false,
  followBranch: true,
  cardNotes: true,
  sound: false,
  pauseShortcut: 'Ctrl + Alt + O',
  workday: { start: '09:00', end: '18:00' },
  learnAlone: true,
  learnFromMessages: true,
  localAi: { search: true, gardener: true, voice: true },
  speechVoice: '',
  conversation: { readAloud: true, sendAlone: true },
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
    variables: {},
    brainStats: {},
    azureProjects: [],
    connections: [],
    aiUsage: { month: '', used: 0 },
  };
}

/* ------------------------------------------------------------ reading files */

type Loose = Record<string, unknown>;

const isRecord = (value: unknown): value is Loose => typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback);
const optionalText = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);
const SOURCES: readonly InboxSource[] = ['teams', 'meeting', 'other', 'conversation'];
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
      messageIds: someStrings(entry['messageIds']),
      auto: inboxAuto(entry['auto']),
    }),
  ];
}

const AUTO_STEPS: readonly InboxAuto['step'][] = ['queued', 'organizing', 'not-a-request', 'failed'];

/** Where the app was with a request it was turning into a task by itself. */
function inboxAuto(value: unknown): InboxAuto | undefined {
  if (!isRecord(value)) return undefined;
  const step = oneOf(value['step'], AUTO_STEPS);
  if (!step) return undefined;
  return compact<InboxAuto>({
    step,
    trigger: value['trigger'] === 'click' ? 'click' : 'auto',
    why: optionalText(value['why']),
    attempts: Math.max(0, Math.trunc(number(value['attempts']) ?? 0)),
    at: text(value['at'], new Date(0).toISOString()),
  });
}

const WAITS: readonly PrevalidationWait[] = ['system', 'not-allowed', 'no-code', 'daily-limit', 'ai-off'];

/** The request a task came from, with its prints. Without the request there is no origin to keep. */
function origin(value: unknown): TaskOrigin | undefined {
  if (!isRecord(value)) return undefined;
  const kept = value['request'];
  if (!isRecord(kept) || typeof kept['id'] !== 'string' || typeof kept['text'] !== 'string') return undefined;
  const by = value['draftBy'];
  return compact<TaskOrigin>({
    request: compact({
      id: kept['id'],
      text: kept['text'],
      from: optionalText(kept['from']),
      source: source(kept['source']),
      receivedAt: text(kept['receivedAt'], new Date(0).toISOString()),
      systemId: optionalText(kept['systemId']),
      images: images(kept['images']),
      messageIds: someStrings(kept['messageIds']),
    }),
    draftBy: by === 'ai' || by === 'rules' ? by : 'person',
    automatic: value['automatic'] === true,
    createdAt: text(value['createdAt'], new Date(0).toISOString()),
    waiting: oneOf(value['waiting'], WAITS),
  });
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
      messageIds: someStrings(entry['messageIds']),
      doneAt: optionalText(entry['doneAt']),
    }),
  ];
}

const NOT_STARTED = { status: 'not-started' } as const;

const oneOf = <T extends string>(value: unknown, options: readonly T[]): T | undefined =>
  options.includes(value as T) ? (value as T) : undefined;
const strings = (value: unknown): string[] => list(value).filter((entry): entry is string => typeof entry === 'string');
/** A list of names that is left out altogether when there is nothing in it. */
const someStrings = (value: unknown): string[] | undefined => {
  const kept = strings(value).filter(Boolean);
  return kept.length > 0 ? kept : undefined;
};
const number = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

const CATEGORIES: readonly CardCategory[] = ['proposed', 'in-progress', 'resolved', 'completed', 'removed'];

function card(value: unknown): CardInfo | undefined {
  if (!isRecord(value) || typeof value['url'] !== 'string') return undefined;
  return compact({
    url: value['url'],
    state: text(value['state']),
    category: oneOf(value['category'], CATEGORIES) ?? 'proposed',
    type: text(value['type']),
    rev: number(value['rev']),
    arrivedAt: optionalText(value['arrivedAt']),
  });
}

function cardCreation(value: unknown): Task['cardCreation'] {
  if (!isRecord(value) || typeof value['startedAt'] !== 'string' || typeof value['project'] !== 'string' || typeof value['title'] !== 'string') return undefined;
  return { startedAt: value['startedAt'], project: value['project'], title: value['title'] };
}

function cardNote(value: unknown): CardNote[] {
  if (!isRecord(value) || typeof value['day'] !== 'string') return [];
  const lines = list(value['lines']).flatMap((line) =>
    isRecord(line) && typeof line['note'] === 'string' ? [{ at: text(line['at']), note: line['note'] }] : [],
  );
  if (lines.length === 0) return [];
  return [compact({ day: value['day'], id: number(value['id']), lines, sent: Math.min(lines.length, Math.max(0, Math.trunc(number(value['sent']) ?? 0))) })];
}

/** What still has to reach the task's card, and what already did. Anything unreadable is left out. */
function cardSync(value: unknown): CardSync | undefined {
  if (!isRecord(value)) return undefined;
  const move = value['move'];
  const moved = value['moved'];
  const problem = value['problem'];
  const notes = list(value['notes']).flatMap(cardNote);
  const kept = compact<CardSync>({
    move:
      isRecord(move) && oneOf(move['why'], ['start', 'done', 'undo'] as const)
        ? compact({ why: oneOf(move['why'], ['start', 'done', 'undo'] as const) ?? 'start', from: text(move['from']), state: optionalText(move['state']), at: text(move['at'], new Date(0).toISOString()) })
        : undefined,
    moved:
      isRecord(moved) && typeof moved['from'] === 'string' && typeof moved['to'] === 'string'
        ? { from: moved['from'], to: moved['to'], at: text(moved['at'], new Date(0).toISOString()) }
        : undefined,
    notes: notes.length > 0 ? notes : undefined,
    problem:
      isRecord(problem) && typeof problem['said'] === 'string' && oneOf(problem['what'], ['move', 'note'] as const)
        ? { what: oneOf(problem['what'], ['move', 'note'] as const) ?? 'move', said: problem['said'], at: text(problem['at'], new Date(0).toISOString()) }
        : undefined,
  });
  return Object.keys(kept).length > 0 ? kept : undefined;
}

function verdict(value: unknown): FindingVerdict | undefined {
  if (!isRecord(value)) return undefined;
  if (value['kind'] === 'right' || value['kind'] === 'asked') return { kind: value['kind'] };
  if (value['kind'] === 'wrong' && typeof value['correction'] === 'string') return { kind: 'wrong', correction: value['correction'] };
  if (value['kind'] === 'answered' && typeof value['answer'] === 'string') return { kind: 'answered', answer: value['answer'] };
  return undefined;
}

const SECTIONS: readonly FindingSection[] = ['where', 'changes', 'questions', 'risks'];

function finding(value: unknown): Finding[] {
  if (!isRecord(value) || typeof value['id'] !== 'string' || typeof value['text'] !== 'string') return [];
  const section = oneOf(value['section'], SECTIONS);
  if (!section) return [];
  return [
    compact({
      id: value['id'],
      section,
      text: value['text'],
      repository: optionalText(value['repository']),
      path: optionalText(value['path']),
      verdict: verdict(value['verdict']),
      noteId: optionalText(value['noteId']),
    }),
  ];
}

const RUN_STATUSES: readonly PrevalidationStatus[] = ['queued', 'running', 'done', 'failed', 'cancelled', 'interrupted', 'stale'];
const RUN_PROBLEMS: readonly PrevalidationProblem[] = [
  'not-allowed',
  'no-code',
  'over-limit',
  'policy',
  'unreadable-answer',
  'timeout',
  'offline',
  'unexpected',
];

function prevalidation(value: unknown): Prevalidation | undefined {
  if (!isRecord(value) || typeof value['runId'] !== 'string') return undefined;
  const status = oneOf(value['status'], RUN_STATUSES);
  if (!status) return undefined;
  return compact({
    runId: value['runId'],
    status,
    startedAt: text(value['startedAt'], new Date(0).toISOString()),
    finishedAt: optionalText(value['finishedAt']),
    progress: optionalText(value['progress']),
    understanding: optionalText(value['understanding']),
    size: oneOf(value['size'], ['small', 'medium', 'large'] as const),
    sizeWhy: optionalText(value['sizeWhy']),
    confidence: oneOf(value['confidence'], ['low', 'medium', 'high'] as const),
    findings: list(value['findings']).flatMap(finding),
    usedNoteIds: strings(value['usedNoteIds']),
    credits: number(value['credits']),
    model: optionalText(value['model']),
    codeRead: list(value['codeRead']).flatMap((entry) =>
      isRecord(entry) && typeof entry['repository'] === 'string'
        ? [compact({ repository: entry['repository'], branch: text(entry['branch']), fetchedAt: optionalText(entry['fetchedAt']) })]
        : [],
    ),
    problem: oneOf(value['problem'], RUN_PROBLEMS),
    automatic: value['automatic'] === true ? true : undefined,
    similarTaskIds: nonEmpty(strings(value['similarTaskIds'])),
  });
}

const NOTE_KINDS: readonly NoteKind[] = ['where', 'how-it-works', 'how-to', 'careful', 'who', 'preference'];
const NOTE_SOURCES: readonly NoteSourceKind[] = ['taught', 'correction', 'answer', 'edit', 'file', 'code', 'message'];
const NOTE_TRUSTS: readonly NoteTrust[] = ['high', 'medium', 'low'];
const NOTE_STATUSES: readonly NoteStatus[] = ['active', 'review', 'archived', 'replaced'];

function noteSource(value: unknown): NoteSource | undefined {
  if (!isRecord(value)) return undefined;
  const kind = oneOf(value['kind'], NOTE_SOURCES);
  if (!kind) return undefined;
  return compact({
    kind,
    by: optionalText(value['by']),
    taskId: optionalText(value['taskId']),
    findingId: optionalText(value['findingId']),
    said: optionalText(value['said']),
  });
}

function noteReview(value: unknown): NoteReview | undefined {
  if (!isRecord(value)) return undefined;
  if (value['why'] === 'conflict' && typeof value['with'] === 'string') return { why: 'conflict', with: value['with'] };
  if (value['why'] === 'missing-path' && typeof value['path'] === 'string') return { why: 'missing-path', path: value['path'] };
  return undefined;
}

/**
 * A note from before 0.9.0 said where it came from with `from`: a correction,
 * or the answer to a question, made on a finding. The finding, when it is
 * still there, tells which one, and what the note is about.
 */
function oldOrigin(value: unknown, tasks: readonly Task[]): { source: NoteSource; kind: NoteKind } | undefined {
  if (!isRecord(value) || typeof value['taskId'] !== 'string') return undefined;
  const taskId = value['taskId'];
  const findingId = optionalText(value['findingId']);
  const finding = findingId
    ? tasks.find((entry) => entry.id === taskId)?.prevalidation?.findings.find((entry) => entry.id === findingId)
    : undefined;
  return {
    source: compact<NoteSource>({
      kind: finding?.verdict?.kind === 'answered' ? 'answer' : 'correction',
      taskId,
      findingId,
      said: optionalText(value['said']),
    }),
    kind: finding ? KIND_OF_SECTION[finding.section] : 'how-it-works',
  };
}

function texts(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const kept = Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

function note(value: unknown, tasks: readonly Task[]): BrainNote[] {
  if (!isRecord(value) || typeof value['id'] !== 'string' || typeof value['text'] !== 'string') return [];
  const old = oldOrigin(value['from'], tasks);
  const source = noteSource(value['source']) ?? old?.source ?? { kind: 'taught' };
  const review = noteReview(value['review']);
  const status = oneOf(value['status'], NOTE_STATUSES) ?? 'active';
  const createdAt = text(value['createdAt'], new Date(0).toISOString());
  const goodUses = number(value['goodUses']);
  return [
    compact<BrainNote>({
      id: value['id'],
      text: value['text'],
      kind: oneOf(value['kind'], NOTE_KINDS) ?? old?.kind ?? 'how-it-works',
      systemId: optionalText(value['systemId']),
      repositoryIds: strings(value['repositoryIds']),
      paths: strings(value['paths']),
      source,
      trust: oneOf(value['trust'], NOTE_TRUSTS) ?? TRUST_OF_SOURCE[source.kind],
      // Waiting for the person needs a reason; without one, the note is simply in use.
      status: status === 'review' && !review ? 'active' : status,
      review: status === 'review' ? review : undefined,
      replacedBy: optionalText(value['replacedBy']),
      createdAt,
      updatedAt: text(value['updatedAt'], createdAt),
      extra: texts(value['extra']),
      uses: number(value['uses']) ?? 0,
      lastUsedAt: optionalText(value['lastUsedAt']),
      checkedAt: optionalText(value['checkedAt']),
      goodUses: goodUses ? Math.max(0, Math.trunc(goodUses)) : undefined,
      apart: someStrings(value['apart']),
    }),
  ];
}

/** The counts kept for each note; a note never used has none. */
function brainStats(value: unknown): Record<string, NoteStats> {
  if (!isRecord(value)) return {};
  const kept: Record<string, NoteStats> = {};
  for (const [id, entry] of Object.entries(value)) {
    if (!isRecord(entry)) continue;
    const goodUses = number(entry['goodUses']);
    kept[id] = compact<NoteStats>({
      uses: Math.max(0, Math.trunc(number(entry['uses']) ?? 0)),
      lastUsedAt: optionalText(entry['lastUsedAt']),
      checkedAt: optionalText(entry['checkedAt']),
      goodUses: goodUses ? Math.max(0, Math.trunc(goodUses)) : undefined,
      apart: someStrings(entry['apart']),
    });
  }
  return kept;
}

/** What is worth keeping about each note: a note never used, never checked and kept apart from none needs nothing. */
export function statsOf(notes: readonly BrainNote[]): Record<string, NoteStats> {
  const ids = new Set(notes.map((note) => note.id));
  const kept: Record<string, NoteStats> = {};
  for (const note of notes) {
    // A note that is gone is no longer kept apart from anything.
    const apart = note.apart?.filter((id) => ids.has(id));
    if (!note.uses && !note.lastUsedAt && !note.checkedAt && !note.goodUses && !apart?.length) continue;
    kept[note.id] = compact<NoteStats>({
      uses: note.uses,
      lastUsedAt: note.lastUsedAt,
      checkedAt: note.checkedAt,
      goodUses: note.goodUses || undefined,
      apart: apart?.length ? apart : undefined,
    });
  }
  return kept;
}

function azureProject(value: unknown): AzureProject[] {
  if (!isRecord(value) || typeof value['name'] !== 'string') return [];
  return [
    { name: value['name'], boards: strings(value['boards']), repositories: strings(value['repositories']), pipelines: strings(value['pipelines']) },
  ];
}

const METHODS: readonly ConnectionMethod[] = ['az', 'pat', 'gh', 'device', 'token', 'github', 'm365', 'm365-code'];
const KEPT_CONNECTIONS = ['azure', 'copilot', 'calendar', 'folders'] as const;

function keptConnection(value: unknown): KeptConnection[] {
  if (!isRecord(value)) return [];
  const id = oneOf(value['id'], KEPT_CONNECTIONS);
  if (!id) return [];
  return [
    compact({
      id,
      connected: value['connected'] === true,
      account: optionalText(value['account']),
      method: oneOf(value['method'], METHODS),
      detail: optionalText(value['detail']),
      checkedAt: optionalText(value['checkedAt']),
      cardsReadAt: optionalText(value['cardsReadAt']),
    }),
  ];
}

/** Only the variables the app knows, and never a secret, even if one was written here by mistake. */
function keptVariables(value: unknown): Record<string, KeptValue> {
  if (!isRecord(value)) return {};
  const kept: Record<string, KeptValue> = {};
  for (const [name, entry] of Object.entries(value)) {
    const def = variableDef(name);
    if (!def || def.secret || !isRecord(entry) || typeof entry['value'] !== 'string') continue;
    kept[name] = { value: entry['value'], source: entry['source'] === 'connect' ? 'connect' : 'you' };
  }
  return kept;
}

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
          ? {
              note: stopped['note'],
              at: text(stopped['at'], new Date(0).toISOString()),
              // Said in a Conversa the app closed in the middle of: it reaches the card when the app opens again.
              ...(stopped['cardHeld'] === true ? { cardHeld: true as const } : {}),
            }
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
      card: card(entry['card']),
      cardCreation: cardCreation(entry['cardCreation']),
      prevalidation: prevalidation(entry['prevalidation']),
      origin: origin(entry['origin']),
      board: cardSync(entry['board']),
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
    automatic: value['automatic'] === true,
    // On unless the person turned them off.
    followBranch: value['followBranch'] !== false,
    cardNotes: value['cardNotes'] !== false,
    sound: value['sound'] === true,
    pauseShortcut: text(value['pauseShortcut'], DEFAULT_SETTINGS.pauseShortcut),
    workday: workday(value['workday']),
    learnAlone: value['learnAlone'] !== false,
    learnFromMessages: value['learnFromMessages'] !== false,
    localAi: localAiSettings(value['localAi']),
    speechVoice: text(value['speechVoice']).slice(0, 200),
    conversation: conversationSettings(value['conversation']),
  };
}

/** The Conversa's two choices: each on unless the person turned it off. */
function conversationSettings(value: unknown): Settings['conversation'] {
  if (!isRecord(value)) return { ...DEFAULT_SETTINGS.conversation };
  return { readAloud: value['readAloud'] !== false, sendAlone: value['sendAlone'] !== false };
}

/** Which parts of the local AI may work: each on unless the person turned it off. */
function localAiSettings(value: unknown): Settings['localAi'] {
  if (!isRecord(value)) return { ...DEFAULT_SETTINGS.localAi };
  return { search: value['search'] !== false, gardener: value['gardener'] !== false, voice: value['voice'] !== false };
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The working day, as two times of day; anything else is the usual day. */
function workday(value: unknown): Settings['workday'] {
  if (!isRecord(value)) return { ...DEFAULT_SETTINGS.workday };
  const start = text(value['start']);
  const end = text(value['end']);
  return CLOCK.test(start) && CLOCK.test(end) && start < end ? { start, end } : { ...DEFAULT_SETTINGS.workday };
}

const HOWS = ['click', 'branch'] as const;

/** The task the person was on, when it is still there. */
function focus(value: unknown, taskIds: ReadonlySet<string>): Focus | undefined {
  if (!isRecord(value) || typeof value['taskId'] !== 'string' || !taskIds.has(value['taskId']) || typeof value['since'] !== 'string') return undefined;
  return { taskId: value['taskId'], since: value['since'], how: oneOf(value['how'], HOWS) ?? 'click' };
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
      aiAllowed: known.aiAllowed === true,
    },
  ];
}

/**
 * Turns whatever was read from disk into today's shape. It forgives what it
 * can (a missing list, an entry cut short) and throws only when the file is
 * not the app's at all, or was written by a newer version of the app.
 */
/** The keys this version writes; anything else at the top of the file belongs to a newer version. */
const KNOWN_KEYS = new Set([
  'version',
  'tasks',
  'inbox',
  'pending',
  'systems',
  'repositories',
  'settings',
  'variables',
  // Until 0.8.x the notes of the second brain were kept here; they are read once, to move them to their own files.
  'brain',
  'brainStats',
  'azureProjects',
  'connections',
  'aiUsage',
  'focus',
  // 0.7.0 to 0.8.0 kept a task the person paused; there is no pausing any more: it is read and left out.
  'paused',
]);

export function migrate(raw: unknown, { allowNewer = false }: { allowNewer?: boolean } = {}): PersistedState {
  if (!isRecord(raw)) throw new Error('This is not a Harness data file.');
  const version = raw['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new Error('This is not a Harness data file.');
  }
  if (version > STATE_VERSION && !allowNewer) throw new NewerVersionError(version);

  // Version 1 had no variables, notes, connections or credits: they start empty, which is what the readers below do.
  // Version 2 had no origin on tasks, no automatic steps on requests and no Automático: absent, they read as off.
  // Version 3 had no time on tasks, nothing waiting for the card and no task "right now": absent, they read as none.
  // Version 4 kept the notes of the second brain in this file; from version 5 they are files of their own.
  const extra = Object.fromEntries(Object.entries(raw).filter(([key]) => !KNOWN_KEYS.has(key)));
  const usage = raw['aiUsage'];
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
    variables: keptVariables(raw['variables']),
    brainStats: brainStats(raw['brainStats']),
    // Notes kept in this file: from before 0.9.0, or ones that could not be moved out yet.
    ...present('oldBrain', nonEmpty(list(raw['brain']).flatMap((entry) => note(entry, tasks)))),
    azureProjects: list(raw['azureProjects']).flatMap(azureProject),
    connections: list(raw['connections']).flatMap(keptConnection),
    aiUsage: isRecord(usage)
      ? compact({ month: text(usage['month']), used: number(usage['used']) ?? 0, automatic: automaticUsage(usage['automatic']) })
      : { month: '', used: 0 },
    ...present('focus', focus(raw['focus'], taskIds)),
    ...(Object.keys(extra).length > 0 ? { extra } : {}),
  };
}

const nonEmpty = <T>(items: T[]): T[] | undefined => (items.length > 0 ? items : undefined);

/** `{ key: value }`, or nothing at all when there is no value: what is read back equals what was written. */
function present<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, V>);
}

/** What Automático spent, on the day it spent it. */
function automaticUsage(value: unknown): AiUsage['automatic'] {
  if (!isRecord(value) || typeof value['day'] !== 'string') return undefined;
  return { day: value['day'], used: Math.max(0, number(value['used']) ?? 0) };
}

/* ------------------------------------------------------------- the picture */

/** Until connections exist, this is what the app says about each of them. */
export const LOCAL_CONNECTIONS: Connection[] = [
  { id: 'copilot', status: 'unavailable', detail: '' },
  { id: 'azure', status: 'unavailable', detail: '' },
  { id: 'calendar', status: 'unavailable', detail: '' },
  { id: 'folders', status: 'unavailable', detail: '' },
  { id: 'teams', status: 'manual', detail: '' },
];

/**
 * The connections as the screen shows them. Only the ones this app can make
 * (`available`) are anything but "not available yet"; those start as they
 * were last time, and are checked again once the app is up.
 */
export function connectionsOf(kept: readonly KeptConnection[], available: ReadonlySet<ConnectionId>): Connection[] {
  return LOCAL_CONNECTIONS.map((connection): Connection => {
    if (!available.has(connection.id)) return connection;
    const last = kept.find((entry) => entry.id === connection.id);
    return compact({
      id: connection.id,
      status: last?.connected ? 'connected' : 'disconnected',
      account: last?.account,
      method: last?.method,
      detail: last?.detail ?? '',
      checkedAt: last?.checkedAt,
      cardsReadAt: last?.cardsReadAt,
    });
  });
}

/** The full picture the screens read, from what is kept and what is known right now. */
export function toSnapshot(
  state: PersistedState,
  problems: AppProblem[] = [],
  available: ReadonlySet<ConnectionId> = new Set(),
  now: Date = new Date(),
  /** The names of the secrets kept elsewhere; only whether each is kept reaches the picture. */
  secretsKept: Iterable<string> = [],
): Snapshot {
  const connections = connectionsOf(state.connections, available);
  const secrets = new Set<string>(secretsKept);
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
    aiUsage: compact({
      used: state.aiUsage.month === monthOf(now) ? state.aiUsage.used : 0,
      allowance: 0,
      // Kept with its day: the rules count it only for today (`rules/usage`).
      automatic: state.aiUsage.automatic,
    }),
    connections,
    features: featuresOf(connections),
    azureProjects: state.azureProjects,
    settings: state.settings,
    variables: variablesOf(state.variables, secrets),
    // The notes themselves are not in this file: whoever reads them from their own files puts them here (see the engine).
    brain: state.oldBrain ?? [],
    brainLog: [],
    problems,
    ...present('focus', state.focus),
  };
}

/** What of a picture is worth keeping. Secrets are not in the picture, so they never reach the file. */
export function toPersisted(snapshot: Snapshot, now: Date = new Date()): PersistedState {
  const variables: Record<string, KeptValue> = {};
  for (const variable of snapshot.variables) {
    const def = variableDef(variable.name);
    if (def && !def.secret && variable.value !== undefined && variable.source !== 'default') {
      variables[variable.name] = { value: variable.value, source: variable.source };
    }
  }
  return {
    version: STATE_VERSION,
    tasks: snapshot.tasks,
    inbox: snapshot.inbox,
    pending: snapshot.pending,
    systems: snapshot.systems,
    repositories: snapshot.repositories,
    settings: snapshot.settings,
    variables,
    brainStats: statsOf(snapshot.brain),
    azureProjects: snapshot.azureProjects,
    connections: snapshot.connections.flatMap((connection): KeptConnection[] =>
      connection.id === 'azure' || connection.id === 'copilot' || connection.id === 'calendar' || connection.id === 'folders'
        ? connection.status === 'unavailable'
          ? []
          : [
              compact({
                id: connection.id,
                connected: connection.status === 'connected',
                account: connection.account,
                method: connection.method,
                detail: connection.detail || undefined,
                checkedAt: connection.checkedAt,
                cardsReadAt: connection.cardsReadAt,
              }),
            ]
        : [],
    ),
    aiUsage: compact({ month: monthOf(now), used: snapshot.aiUsage.used, automatic: snapshot.aiUsage.automatic }),
    ...present('focus', snapshot.focus),
  };
}
