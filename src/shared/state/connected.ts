import type { NoteInput, Snapshot } from '../api';
import { withAutomaticCredits } from '../rules/usage';
import type {
  BrainNote,
  Connection,
  ConnectionId,
  Finding,
  FindingVerdict,
  NoteSource,
  Prevalidation,
  PrevalidationProblem,
  RepositoryDef,
  SystemDef,
  Task,
} from '../domain';
import type { AzureDiscovery, FoundRepository, PrevalidationAnswer } from '../engine/services';
import { compact } from '../rules/answers';
import { sameRepository } from '../rules/azure-urls';
import { KIND_OF_SECTION } from '../rules/brain';
import { slugify } from '../rules/naming';
import { variablesOf } from '../rules/variables';
import type { KeptValue } from '../rules/variables';
import { t } from '../textos';
import type { ChangeContext, Changed } from './transitions';

/**
 * The changes that come with connections: what "Conectar" found, the values
 * of Ajustes › Administração, the systems, what the AI said about a task and
 * what the person taught it. Plain functions from one picture of the app to
 * the next, shared by the sample and the real app, like `transitions`.
 */

/* ------------------------------------------------------------- connections */

/** Changes one connection. Leaving `step` or `problem` out of the patch clears them. */
export function patchConnection(
  snapshot: Snapshot,
  id: ConnectionId,
  patch: Partial<Omit<Connection, 'id'>> & Pick<Connection, 'status'>,
): Snapshot {
  return {
    ...snapshot,
    connections: snapshot.connections.map((connection) =>
      connection.id === id ? { ...connection, step: undefined, problem: undefined, ...patch } : connection,
    ),
  };
}

export const connectionOf = (snapshot: Snapshot, id: ConnectionId): Connection | undefined =>
  snapshot.connections.find((connection) => connection.id === id);

/* --------------------------------------------------------------- variables */

/** What was given for the variables that are not secret, and the secrets that are set. */
function keptOf(snapshot: Snapshot): { kept: Record<string, KeptValue>; secrets: Set<string> } {
  const kept: Record<string, KeptValue> = {};
  const secrets = new Set<string>();
  for (const variable of snapshot.variables) {
    if (variable.value === undefined) {
      if (variable.set) secrets.add(variable.name);
    } else if (variable.source !== 'default') {
      kept[variable.name] = { value: variable.value, source: variable.source };
    }
  }
  return { kept, secrets };
}

/**
 * Keeps values that are not secret; `null` goes back to the default. What
 * "Conectar" finds never writes over what the person typed.
 */
export function setVariables(snapshot: Snapshot, values: Readonly<Record<string, string | null>>, source: 'you' | 'connect'): Snapshot {
  const { kept, secrets } = keptOf(snapshot);
  for (const [name, value] of Object.entries(values)) {
    if (source === 'connect' && kept[name]?.source === 'you') continue;
    if (value === null) delete kept[name];
    else kept[name] = { value, source };
  }
  return { ...snapshot, variables: variablesOf(kept, secrets) };
}

/** Says whether a secret is kept. Its value never comes here. */
export function setSecretPresence(snapshot: Snapshot, name: string, set: boolean): Snapshot {
  const { kept, secrets } = keptOf(snapshot);
  if (set) secrets.add(name);
  else secrets.delete(name);
  return { ...snapshot, variables: variablesOf(kept, secrets) };
}

/* ----------------------------------------------------------------- systems */

/** A short id, unique among those taken. */
function freshId(base: string, taken: ReadonlySet<string>): string {
  const root = slugify(base) || 'item';
  if (!taken.has(root)) return root;
  for (let index = 2; ; index++) if (!taken.has(`${root}-${index}`)) return `${root}-${index}`;
}

/**
 * Keeps what "Conectar" found in Azure, and makes a system of each project
 * the person said they work on. A project that already is a system is left
 * as the person set it up.
 */
export function chooseProjects(snapshot: Snapshot, discovery: AzureDiscovery, chosen: readonly string[]): Snapshot {
  const inUse = new Set(snapshot.systems.flatMap((system) => [system.cards.azureProject, system.code.azureProject]));

  // Every repository of a chosen project is known, with the address its clones point at.
  const repositories: RepositoryDef[] = [...snapshot.repositories];
  const taken = new Set(repositories.map((repository) => repository.id));
  const idOf = new Map<string, string>();
  for (const found of discovery.repositories) {
    if (!chosen.includes(found.project) && !inUse.has(found.project)) continue;
    const known = repositories.find(
      (repository) => (repository.remoteUrl && sameRepository(repository.remoteUrl, found.remoteUrl)) ||
        (repository.azureProject === found.project && repository.name === found.name),
    );
    if (known) {
      const index = repositories.indexOf(known);
      repositories[index] = { ...known, remoteUrl: found.remoteUrl };
      idOf.set(found.id, known.id);
      continue;
    }
    const id = freshId(found.name, taken);
    taken.add(id);
    idOf.set(found.id, id);
    repositories.push({
      id,
      name: found.name,
      azureProject: found.project,
      localPath: '',
      remoteUrl: found.remoteUrl,
      baseBranch: found.defaultBranch ?? 'main',
      environmentBranches: { dev: '', hml: '', prod: '' },
    });
  }

  const systems: SystemDef[] = [...snapshot.systems];
  const systemIds = new Set(systems.map((system) => system.id));
  for (const name of chosen) {
    if (inUse.has(name)) continue;
    const project = discovery.projects.find((candidate) => candidate.name === name);
    if (!project) continue;
    const id = freshId(name, systemIds);
    systemIds.add(id);
    systems.push({
      id,
      name,
      cards: { azureProject: name, board: project.boards[0] ?? '' },
      code: { azureProject: name },
      pipelines: { azureProject: name },
      repositoryIds: discovery.repositories.filter((found) => found.project === name).flatMap((found) => idOf.get(found.id) ?? []),
      pipelineIds: [],
      aiAllowed: false,
    });
  }

  return { ...snapshot, azureProjects: discovery.projects, repositories, systems };
}

export function removeSystem(snapshot: Snapshot, systemId: string): Snapshot {
  // Tasks, notes and repositories stay: they are the person's, and the system may come back.
  return { ...snapshot, systems: snapshot.systems.filter((system) => system.id !== systemId) };
}

/**
 * Notes where each repository is cloned on this computer. A repository whose
 * clone is gone loses its folder; nothing else changes.
 */
export function linkClones(snapshot: Snapshot, found: readonly FoundRepository[]): Changed<number> {
  let linked = 0;
  const repositories = snapshot.repositories.map((repository): RepositoryDef => {
    const clone = repository.remoteUrl ? found.find((candidate) => sameRepository(candidate.remoteUrl, repository.remoteUrl!)) : undefined;
    if (!clone) return repository.localPath ? { ...repository, localPath: '', localBranch: undefined, fetchedAt: undefined } : repository;
    linked++;
    return { ...repository, localPath: clone.path, localBranch: clone.branch, fetchedAt: clone.fetchedAt };
  });
  return { snapshot: { ...snapshot, repositories }, result: linked };
}

/* ---------------------------------------------------------- pre-validation */

function changeTask(snapshot: Snapshot, taskId: string, change: (task: Task) => Task): Snapshot {
  if (!snapshot.tasks.some((task) => task.id === taskId)) return snapshot;
  return { ...snapshot, tasks: snapshot.tasks.map((task) => (task.id === taskId ? change(task) : task)) };
}

/** Changes the task's pre-validation, only while it is still the run given. */
function changeRun(snapshot: Snapshot, taskId: string, runId: string, change: (run: Prevalidation, task: Task) => Task): Snapshot {
  return changeTask(snapshot, taskId, (task) => (task.prevalidation?.runId === runId ? change(task.prevalidation, task) : task));
}

export function startPrevalidation(
  snapshot: Snapshot,
  taskId: string,
  run: Pick<Prevalidation, 'runId' | 'startedAt' | 'codeRead' | 'automatic'>,
): Snapshot {
  return changeTask(snapshot, taskId, (task) => ({
    ...task,
    prevalidation: { ...run, status: 'running', findings: [], usedNoteIds: [], progress: t.prevalidation.starting },
  }));
}

export function prevalidationProgress(snapshot: Snapshot, taskId: string, runId: string, progress: string): Snapshot {
  return changeRun(snapshot, taskId, runId, (run, task) => (run.status === 'running' ? { ...task, prevalidation: { ...run, progress } } : task));
}

/**
 * Puts the AI's answer on the task, if the run is still the task's latest.
 * `stale` when the request changed while it was being read.
 */
export function finishPrevalidation(
  snapshot: Snapshot,
  taskId: string,
  runId: string,
  answer: PrevalidationAnswer,
  stale: boolean,
  context: ChangeContext,
): Snapshot {
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  if (task?.prevalidation?.runId !== runId || task.prevalidation.status !== 'running') return snapshot;
  const known = new Set(snapshot.brain.map((note) => note.id));
  const used = answer.usedNoteIds.filter((id) => known.has(id));
  const findings: Finding[] = answer.findings.map((finding, index) => ({ ...finding, id: `${runId}-${index + 1}` }));

  const next = changeRun(snapshot, taskId, runId, (run, current) => ({
    ...current,
    history: [{ at: context.now, text: t.prevalidation.history.done }, ...current.history],
    prevalidation: {
      ...run,
      status: stale ? 'stale' : 'done',
      progress: undefined,
      finishedAt: context.now,
      understanding: answer.understanding,
      size: answer.size,
      sizeWhy: answer.sizeWhy,
      confidence: answer.confidence,
      findings,
      usedNoteIds: used,
      credits: answer.credits,
      model: answer.model,
    },
  }));
  const spent = { ...next.aiUsage, used: next.aiUsage.used + Math.ceil(answer.credits) };
  return {
    ...next,
    brain: next.brain.map((note) => (used.includes(note.id) ? { ...note, uses: note.uses + 1, lastUsedAt: context.now } : note)),
    // What Automático spends also counts against its limit for the day.
    aiUsage: task.prevalidation.automatic ? withAutomaticCredits(spent, answer.credits, new Date(context.now)) : spent,
  };
}

/** A run that ended without an answer: it failed, was cancelled, or the app closed. */
export function endPrevalidation(
  snapshot: Snapshot,
  taskId: string,
  runId: string,
  status: 'failed' | 'cancelled' | 'interrupted',
  context: ChangeContext,
  problem?: PrevalidationProblem,
): Snapshot {
  return changeRun(snapshot, taskId, runId, (run, task) =>
    run.status === 'running' ? { ...task, prevalidation: { ...run, status, problem, progress: undefined, finishedAt: context.now } } : task,
  );
}

/** A run that was only waiting in Automático's line, called off before it started: it never ran, so nothing of it stays. */
export function endQueuedPrevalidation(snapshot: Snapshot, taskId: string): Snapshot {
  return changeTask(snapshot, taskId, (task) => {
    if (task.prevalidation?.status !== 'queued') return task;
    const { prevalidation: _never, ...rest } = task;
    return rest;
  });
}

/** A task waits in Automático's line to have its code read: no credits are spent until it starts. */
export function queuePrevalidation(snapshot: Snapshot, taskId: string, run: Pick<Prevalidation, 'runId' | 'startedAt'>): Snapshot {
  return changeTask(snapshot, taskId, (task) => ({
    ...task,
    prevalidation: { ...run, status: 'queued', automatic: true, findings: [], usedNoteIds: [], codeRead: [] },
  }));
}

/** Every run still marked as running becomes "interrupted": nothing is running when the app starts. */
export function interruptAll(snapshot: Snapshot, context: ChangeContext): Snapshot {
  if (!snapshot.tasks.some((task) => task.prevalidation?.status === 'running')) return snapshot;
  return {
    ...snapshot,
    tasks: snapshot.tasks.map((task) =>
      task.prevalidation?.status === 'running'
        ? { ...task, prevalidation: { ...task.prevalidation, status: 'interrupted', progress: undefined, finishedAt: context.now } }
        : task,
    ),
  };
}

/* ------------------------------------------------------------ second brain */

/** The words a verdict brings, which become a note. */
const wordsOf = (verdict: FindingVerdict | null): string | null =>
  verdict?.kind === 'wrong' ? verdict.correction.trim() : verdict?.kind === 'answered' ? verdict.answer.trim() : null;

/**
 * What the person says about a finding. A correction, or the answer to one of
 * the AI's questions, becomes a note (or changes the note it already became);
 * anything else takes that note back.
 */
export function judgeFinding(
  snapshot: Snapshot,
  taskId: string,
  findingId: string,
  verdict: FindingVerdict | null,
  context: ChangeContext,
): Changed<BrainNote | undefined> {
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  const finding = task?.prevalidation?.findings.find((candidate) => candidate.id === findingId);
  if (!task?.prevalidation || !finding) throw new Error(`Unknown finding "${findingId}".`);

  const words = wordsOf(verdict);
  let brain = snapshot.brain;
  let note: BrainNote | undefined;
  if (words) {
    const repositoryIds = snapshot.repositories
      .filter((repository) => finding.repository && repository.name.toLowerCase() === finding.repository.toLowerCase())
      .map((repository) => repository.id);
    const existing = finding.noteId ? brain.find((candidate) => candidate.id === finding.noteId) : undefined;
    const source: NoteSource = { kind: verdict?.kind === 'answered' ? 'answer' : 'correction', taskId, findingId, said: finding.text };
    const kept: BrainNote = existing
      ? { ...existing, text: words, source, trust: 'high', updatedAt: context.now }
      : {
          id: context.newId('nt'),
          text: words,
          kind: KIND_OF_SECTION[finding.section],
          systemId: task.systemId,
          repositoryIds,
          paths: finding.path ? [finding.path] : [],
          source,
          trust: 'high',
          status: 'active',
          createdAt: context.now,
          updatedAt: context.now,
          uses: 0,
        };
    note = kept;
    brain = existing ? brain.map((candidate) => (candidate.id === kept.id ? kept : candidate)) : [kept, ...brain];
  } else if (finding.noteId) {
    brain = brain.filter((candidate) => candidate.id !== finding.noteId);
  }

  const findings = task.prevalidation.findings.map(
    (candidate): Finding => (candidate.id === findingId ? { ...candidate, verdict: verdict ?? undefined, noteId: note?.id } : candidate),
  );
  const next = changeTask(snapshot, taskId, (current) => ({ ...current, prevalidation: { ...current.prevalidation!, findings } }));
  return { snapshot: { ...next, brain }, result: note };
}

export function saveNote(snapshot: Snapshot, input: NoteInput, context: ChangeContext): Changed<BrainNote> {
  const text = input.text.trim();
  if (!text) throw new Error('A note needs some text.');
  const existing = input.id ? snapshot.brain.find((note) => note.id === input.id) : undefined;
  if (input.id && !existing) throw new Error(`Unknown note "${input.id}".`);
  // Whatever a note said before, the person who writes it vouches for it now; a note that waited for them is settled.
  const note: BrainNote = existing
    ? compact({
        ...existing,
        text,
        kind: input.kind ?? existing.kind,
        systemId: input.systemId,
        repositoryIds: input.repositoryIds ?? existing.repositoryIds,
        paths: input.paths ?? existing.paths,
        trust: 'high',
        status: existing.status === 'review' ? 'active' : existing.status,
        review: undefined,
        updatedAt: context.now,
      })
    : {
        id: context.newId('nt'),
        text,
        kind: input.kind ?? 'how-it-works',
        systemId: input.systemId,
        repositoryIds: input.repositoryIds ?? [],
        paths: input.paths ?? [],
        source: { kind: 'taught' },
        trust: 'high',
        status: 'active',
        createdAt: context.now,
        updatedAt: context.now,
        uses: 0,
      };
  const brain = existing ? snapshot.brain.map((candidate) => (candidate.id === note.id ? note : candidate)) : [note, ...snapshot.brain];
  return { snapshot: { ...snapshot, brain }, result: note };
}

/** Forgets a note. The finding it came from keeps what the person said, without the link. */
export function removeNote(snapshot: Snapshot, noteId: string): Snapshot {
  return {
    ...snapshot,
    brain: snapshot.brain.filter((note) => note.id !== noteId),
    tasks: snapshot.tasks.map((task) =>
      task.prevalidation?.findings.some((finding) => finding.noteId === noteId)
        ? {
            ...task,
            prevalidation: {
              ...task.prevalidation,
              findings: task.prevalidation.findings.map((finding) => (finding.noteId === noteId ? { ...finding, noteId: undefined } : finding)),
            },
          }
        : task,
    ),
  };
}

/* ------------------------------------------------------------------- cards */

/** The person saw a card that just arrived. */
export function seenCard(snapshot: Snapshot, taskId: string): Snapshot {
  return changeTask(snapshot, taskId, (task) => (task.card?.arrivedAt ? { ...task, card: { ...task.card, arrivedAt: undefined } } : task));
}
