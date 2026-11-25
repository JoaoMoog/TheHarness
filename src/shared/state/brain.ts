import type { NoteInput, Snapshot } from '../api';
import type { BrainAction, BrainActor, BrainEvent, BrainNote, BrainNoteFile, Finding, FindingVerdict, NoteSource } from '../domain';
import type { BrainOutside } from '../engine/brain-store';
import { newestFirst, withoutWords } from '../engine/brain-store';
import { compact } from '../rules/answers';
import { KIND_OF_SECTION } from '../rules/brain';
import { fileOf } from '../rules/brain-file';
import { t } from '../textos';
import { changeTask } from './connected';
import type { ChangeContext, Changed } from './transitions';

/**
 * The changes to the second brain, and its journal. Every change says who
 * made it (the person, or one of the agents) and why, and keeps the note as
 * it was, so it can be undone; a note that is removed takes its words out of
 * the journal too.
 */

/** How long the journal stays on the screen: what the second brain learned this week, and how to undo it. */
export const LOG_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The oldest moment the screen still shows. */
export const logSince = (now: string): string => new Date(new Date(now).getTime() - LOG_DAYS * DAY_MS).toISOString();

/** A line of the journal. */
export function brainEvent(
  context: ChangeContext,
  action: BrainAction,
  by: BrainActor,
  why: string,
  extra: Omit<Partial<BrainEvent>, 'id' | 'at' | 'action' | 'by' | 'why'> = {},
): BrainEvent {
  return compact({ id: context.newId('be'), at: context.now, action, by, why, ...extra });
}

/** Adds lines to the journal on the screen, newest first, letting go of the ones older than a week. */
export function logged(snapshot: Snapshot, events: readonly BrainEvent[], now: string): Snapshot {
  if (events.length === 0) return snapshot;
  const since = logSince(now);
  return { ...snapshot, brainLog: [...events, ...snapshot.brainLog].filter((event) => event.at >= since).sort(newestFirst) };
}

/** The journal on the screen without a note's words: it was removed. */
export function forgetWords(log: readonly BrainEvent[], noteId: string): BrainEvent[] {
  return log.map((event) => (event.noteId === noteId && (event.before || event.after || event.text) ? withoutWords(event) : event));
}

/** A note from its file, with the counts it already had. */
export function withCounts(file: BrainNoteFile, had?: Partial<Pick<BrainNote, 'uses' | 'lastUsedAt' | 'checkedAt' | 'goodUses'>>): BrainNote {
  return compact<BrainNote>({ ...file, uses: had?.uses ?? 0, lastUsedAt: had?.lastUsedAt, checkedAt: had?.checkedAt, goodUses: had?.goodUses });
}

const sameFile = (a: BrainNote, b: BrainNoteFile): boolean => JSON.stringify(fileOf(a)) === JSON.stringify(b);

/** Puts a note in the brain, in the place of the one with its id if there is one. */
export function putNote(snapshot: Snapshot, note: BrainNote): Snapshot {
  const had = snapshot.brain.some((each) => each.id === note.id);
  return { ...snapshot, brain: had ? snapshot.brain.map((each) => (each.id === note.id ? note : each)) : [note, ...snapshot.brain] };
}

/**
 * Forgets a note: its file goes, and its words leave the journal. The
 * finding it came from keeps what the person said, without the link.
 */
export function removeNote(snapshot: Snapshot, noteId: string): Snapshot {
  if (!snapshot.brain.some((note) => note.id === noteId)) return snapshot;
  return {
    ...snapshot,
    brain: snapshot.brain.filter((note) => note.id !== noteId),
    brainLog: forgetWords(snapshot.brainLog, noteId),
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

/** The person removes a note in the app. */
export function forgetNote(snapshot: Snapshot, noteId: string, context: ChangeContext): Snapshot {
  if (!snapshot.brain.some((note) => note.id === noteId)) return snapshot;
  return logged(removeNote(snapshot, noteId), [brainEvent(context, 'removed', 'person', t.brain.log.removed, { noteId })], context.now);
}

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
  let next = snapshot;
  let note: BrainNote | undefined;
  const events: BrainEvent[] = [];
  if (words) {
    const repositoryIds = snapshot.repositories
      .filter((repository) => finding.repository && repository.name.toLowerCase() === finding.repository.toLowerCase())
      .map((repository) => repository.id);
    const existing = finding.noteId ? snapshot.brain.find((candidate) => candidate.id === finding.noteId) : undefined;
    const source: NoteSource = { kind: verdict?.kind === 'answered' ? 'answer' : 'correction', taskId, findingId, said: finding.text };
    note = existing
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
    next = putNote(next, note);
    const why = verdict?.kind === 'answered' ? t.brain.log.answered : t.brain.log.corrected;
    events.push(
      existing
        ? brainEvent(context, 'edited', 'person', why, { noteId: note.id, before: fileOf(existing), after: fileOf(note) })
        : brainEvent(context, 'added', 'person', why, { noteId: note.id, after: fileOf(note) }),
    );
  } else if (finding.noteId && snapshot.brain.some((candidate) => candidate.id === finding.noteId)) {
    next = removeNote(next, finding.noteId);
    events.push(brainEvent(context, 'removed', 'person', t.brain.log.takenBack, { noteId: finding.noteId }));
  }

  const findings = task.prevalidation.findings.map(
    (candidate): Finding => (candidate.id === findingId ? { ...candidate, verdict: verdict ?? undefined, noteId: note?.id } : candidate),
  );
  next = changeTask(next, taskId, (current) => ({ ...current, prevalidation: { ...current.prevalidation!, findings } }));
  return { snapshot: logged(next, events, context.now), result: note };
}

/** The person writes a note, or changes one. */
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
  const event = existing
    ? brainEvent(context, 'edited', 'person', t.brain.log.edited, { noteId: note.id, before: fileOf(existing), after: fileOf(note) })
    : brainEvent(context, 'added', 'person', t.brain.log.taught, { noteId: note.id, after: fileOf(note) });
  return { snapshot: logged(putNote(snapshot, note), [event], context.now), result: note };
}

/** Says which files of the brain's folder cannot be read, or stops saying it. */
export function withUnreadable(snapshot: Snapshot, files: readonly string[]): Snapshot {
  const others = snapshot.problems.filter((problem) => problem.kind !== 'brain-unreadable');
  const problems = files.length > 0 ? [...others, { kind: 'brain-unreadable' as const, files: [...files].sort() }] : others;
  return JSON.stringify(problems) === JSON.stringify(snapshot.problems) ? snapshot : { ...snapshot, problems };
}

/**
 * What the person changed in the brain's folder, outside the app. It is
 * theirs: the file says what the note is now.
 */
export function brainFromOutside(snapshot: Snapshot, outside: BrainOutside, context: ChangeContext): Snapshot {
  let next = snapshot;
  const events: BrainEvent[] = [];
  for (const file of outside.notes) {
    const had = next.brain.find((note) => note.id === file.id);
    if (had && sameFile(had, file)) continue;
    next = putNote(next, withCounts(file, had));
    events.push(
      had
        ? brainEvent(context, 'edited', 'person', t.brain.log.editedFile, { noteId: file.id, before: fileOf(had), after: file })
        : brainEvent(context, 'added', 'person', t.brain.log.newFile, { noteId: file.id, after: file }),
    );
  }
  for (const id of outside.removed) {
    if (!next.brain.some((note) => note.id === id)) continue;
    next = removeNote(next, id);
    events.push(brainEvent(context, 'removed', 'person', t.brain.log.removedFile, { noteId: id }));
  }
  return withUnreadable(logged(next, events, context.now), outside.unreadable);
}
