import type { NoteInput, ReviewChoice, Snapshot } from '../api';
import type { BrainAction, BrainActor, BrainEvent, BrainNote, BrainNoteFile, Finding, FindingVerdict, NoteKind, NoteReview, NoteSource, NoteTrust, Task } from '../domain';
import type { BrainOutside } from '../engine/brain-store';
import type { RememberIdea } from '../engine/services';
import { newestFirst, withoutWords } from '../engine/brain-store';
import { compact } from '../rules/answers';
import { KIND_OF_SECTION } from '../rules/brain';
import { faithful } from '../rules/brain-ai';
import type { PairToCheck, PairVerdict } from '../rules/brain-ai';
import { fileOf } from '../rules/brain-file';
import { sayTheSame } from '../rules/brain-search';
import { TRUST_ORDER, judge } from '../rules/brain-judge';
import type { Candidate, DiscardReason } from '../rules/brain-judge';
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
export function withCounts(file: BrainNoteFile, had?: Partial<Pick<BrainNote, 'uses' | 'lastUsedAt' | 'checkedAt' | 'goodUses' | 'apart'>>): BrainNote {
  return compact<BrainNote>({ ...file, uses: had?.uses ?? 0, lastUsedAt: had?.lastUsedAt, checkedAt: had?.checkedAt, goodUses: had?.goodUses, apart: had?.apart });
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
export function forgetNote(snapshot: Snapshot, noteId: string, context: ChangeContext, why: string = t.brain.log.removed): Snapshot {
  if (!snapshot.brain.some((note) => note.id === noteId)) return snapshot;
  return logged(removeNote(snapshot, noteId), [brainEvent(context, 'removed', 'person', why, { noteId })], context.now);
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
  next = weighUsedNotes(next, task.prevalidation.usedNoteIds, verdict, context);
  return { snapshot: logged(next, events, context.now), result: note };
}

/**
 * What a verdict on a finding says about the notes that went with the
 * request. "Está certo" confirms them. "Não é isso" stops the ones not yet
 * trusted from counting this use as a good one: they start counting again.
 */
function weighUsedNotes(snapshot: Snapshot, usedNoteIds: readonly string[], verdict: FindingVerdict | null, context: ChangeContext): Snapshot {
  if (usedNoteIds.length === 0 || (verdict?.kind !== 'right' && verdict?.kind !== 'wrong')) return snapshot;
  const used = new Set(usedNoteIds);
  return {
    ...snapshot,
    brain: snapshot.brain.map((note) => {
      if (!used.has(note.id)) return note;
      if (verdict.kind === 'right') return { ...note, checkedAt: context.now };
      return note.trust === 'high' || !note.goodUses ? note : { ...note, goodUses: 0 };
    }),
  };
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

/* ------------------------------------------------------------ the judge */

/** Where an idea came from, as "Aprendi com …" says it. */
function fromWords(source: NoteSource): string {
  return source.kind === 'message' ? t.brain.from.message(source.by) : t.brain.from[source.kind];
}

/** What a discarded idea said: kept in the journal only when it holds nothing that must never be kept. */
const SAFE_TO_SHOW: ReadonlySet<DiscardReason> = new Set(['today', 'vague', 'long', 'no-file']);

/** A note made from an idea the judge let in. */
function noteFrom(candidate: Candidate, kind: NoteKind, trust: NoteTrust, context: ChangeContext, extra: Partial<BrainNote> = {}): BrainNote {
  return compact<BrainNote>({
    id: context.newId('nt'),
    text: candidate.text.trim(),
    kind,
    systemId: candidate.systemId,
    repositoryIds: [...candidate.repositoryIds],
    paths: [...candidate.paths],
    source: candidate.source,
    trust,
    status: 'active',
    createdAt: context.now,
    updatedAt: context.now,
    uses: 0,
    ...extra,
  });
}

const union = (a: readonly string[], b: readonly string[]): string[] => [...new Set([...a, ...b])];

/** An idea that is not kept, said in the journal: why, and what it said only when that is safe to show. */
export function discarded(snapshot: Snapshot, candidate: Candidate, why: DiscardReason, context: ChangeContext): Snapshot {
  const event = brainEvent(context, 'discarded', 'judge', t.brain.log.discarded[why], {
    text: SAFE_TO_SHOW.has(why) ? candidate.text.trim() : undefined,
  });
  return logged(snapshot, [event], context.now);
}

/**
 * An idea of something worth remembering goes to the judge, and the second
 * brain changes as the judge decides. Every decision is written in the
 * journal, the ones that keep nothing too, so the person can see what the
 * brain left out and why.
 */
export function learn(snapshot: Snapshot, candidate: Candidate, context: ChangeContext): Changed<BrainNote | undefined> {
  const judgement = judge(candidate, snapshot.brain);
  const existing = 'noteId' in judgement ? snapshot.brain.find((note) => note.id === judgement.noteId) : undefined;
  switch (judgement.action) {
    case 'discard':
      return { snapshot: discarded(snapshot, candidate, judgement.why, context), result: undefined };
    case 'add': {
      const note = noteFrom(candidate, judgement.kind, judgement.trust, context);
      const event = brainEvent(context, 'added', 'judge', t.brain.log.learned(fromWords(candidate.source)), { noteId: note.id, after: fileOf(note) });
      return { snapshot: logged(putNote(snapshot, note), [event], context.now), result: note };
    }
    case 'reinforce': {
      const note = { ...existing!, checkedAt: context.now };
      const event = brainEvent(context, 'reinforced', 'judge', t.brain.log.reinforced, { noteId: note.id });
      return { snapshot: logged(putNote(snapshot, note), [event], context.now), result: note };
    }
    case 'merge': {
      const note: BrainNote = {
        ...existing!,
        text: candidate.text.trim(),
        repositoryIds: union(existing!.repositoryIds, candidate.repositoryIds),
        paths: union(existing!.paths, candidate.paths),
        updatedAt: context.now,
        checkedAt: context.now,
      };
      const event = brainEvent(context, 'merged', 'judge', t.brain.log.merged, { noteId: note.id, before: fileOf(existing!), after: fileOf(note) });
      return { snapshot: logged(putNote(snapshot, note), [event], context.now), result: note };
    }
    case 'replace': {
      const note = noteFrom(candidate, judgement.kind, judgement.trust, context);
      const old: BrainNote = { ...existing!, status: 'replaced', replacedBy: note.id, updatedAt: context.now };
      const added = brainEvent(context, 'added', 'judge', t.brain.log.learned(fromWords(candidate.source)), { noteId: note.id, after: fileOf(note) });
      const replaced = brainEvent(context, 'replaced', 'judge', t.brain.log.replaced, { group: added.id, noteId: old.id, before: fileOf(existing!), after: fileOf(old) });
      return { snapshot: logged(putNote(putNote(snapshot, old), note), [{ ...added, group: added.id }, replaced], context.now), result: note };
    }
    case 'conflict': {
      const note = noteFrom(candidate, judgement.kind, judgement.trust, context, { status: 'review', review: { why: 'conflict', with: existing!.id } });
      const event = brainEvent(context, 'review', 'judge', t.brain.log.conflict, { noteId: note.id, after: fileOf(note) });
      return { snapshot: logged(putNote(snapshot, note), [event], context.now), result: note };
    }
  }
}

/* ------------------------------------------------------------- undoing */

/** The changes made together with this one: undone together. */
const groupOf = (event: BrainEvent): string => event.group ?? event.id;

/** Whether a change can still be undone: it changed a note, nothing changed that note after it, and it was not undone already. */
export function canUndo(log: readonly BrainEvent[], event: BrainEvent): boolean {
  if (event.action === 'discarded' || event.action === 'reinforced' || event.action === 'undone' || event.action === 'removed') return false;
  if (!event.noteId || (!event.before && !event.after)) return false;
  const group = groupOf(event);
  if (log.some((other) => other.action === 'undone' && other.undoes === group)) return false;
  const members = new Set(log.filter((other) => groupOf(other) === group).map((other) => other.id));
  const touched = new Set(log.filter((other) => members.has(other.id)).map((other) => other.noteId));
  // A later change to the same notes would be lost: then it is not offered.
  return !log.some((other) => !members.has(other.id) && other.noteId && touched.has(other.noteId) && other.at > event.at && other.action !== 'undone');
}

/**
 * Undoes a change of the journal, and the ones made with it: each note goes
 * back to what it was before (a note that was added goes away).
 */
export function undoBrain(snapshot: Snapshot, eventId: string, context: ChangeContext): Snapshot {
  const event = snapshot.brainLog.find((candidate) => candidate.id === eventId);
  if (!event || !canUndo(snapshot.brainLog, event)) return snapshot;
  const group = groupOf(event);
  const members = snapshot.brainLog.filter((other) => groupOf(other) === group).sort(newestFirst);
  let next = snapshot;
  for (const member of members) {
    if (!member.noteId) continue;
    const now = next.brain.find((note) => note.id === member.noteId);
    if (member.before) next = putNote(next, withCounts(member.before, now));
    else if (member.after) next = removeNote(next, member.noteId);
  }
  // What an agent did and the person undid is not done again: the two notes are kept apart,
  // and a note brought back from the archived ones counts as checked now.
  for (const member of members) {
    if (!member.noteId || member.by === 'person') continue;
    const other = otherOf(member);
    if (other) next = keptApart(next, member.noteId, other);
    if (member.action === 'archived') next = touched(next, member.noteId, (note) => ({ ...note, checkedAt: context.now }));
  }
  return logged(next, [brainEvent(context, 'undone', 'person', t.brain.log.undone, { undoes: group, noteId: event.noteId })], context.now);
}

/** The other note a change was about: the one this note gave its place to, or disagreed with. */
function otherOf(event: BrainEvent): string | undefined {
  const conflict = (file: BrainNoteFile | undefined): string | undefined => (file?.review?.why === 'conflict' ? file.review.with : undefined);
  return event.after?.replacedBy ?? conflict(event.after) ?? event.before?.replacedBy ?? conflict(event.before);
}

/** A note changed in place, its counts and all; nothing when it is gone. */
function touched(snapshot: Snapshot, noteId: string, change: (note: BrainNote) => BrainNote): Snapshot {
  const note = snapshot.brain.find((each) => each.id === noteId);
  return note ? putNote(snapshot, change(note)) : snapshot;
}

/** Two notes the gardener leaves alone from now on: it never makes them one, nor sets them against each other. */
export function keptApart(snapshot: Snapshot, a: string, b: string): Snapshot {
  if (a === b) return snapshot;
  const apart = (note: BrainNote, other: string): BrainNote => (note.apart?.includes(other) ? note : { ...note, apart: [...(note.apart ?? []), other] });
  return touched(touched(snapshot, a, (note) => apart(note, b)), b, (note) => apart(note, a));
}

/** True when the person keeps the two notes apart. */
const areApart = (a: BrainNote, b: BrainNote): boolean => Boolean(a.apart?.includes(b.id) || b.apart?.includes(a.id));

/* ------------------------------------------------------------ the collector */

/** Several ideas, one after the other: each is judged against what the brain knows by then. */
export function learnAll(snapshot: Snapshot, candidates: readonly Candidate[], context: ChangeContext): Snapshot {
  return candidates.reduce((next, candidate) => learn(next, candidate, context).snapshot, snapshot);
}

/** The ideas a message brought, as the organizer read them: someone else said them. */
export function ideasFromMessage(ideas: readonly RememberIdea[], from: { by?: string; taskId?: string; systemId?: string }): Candidate[] {
  const source: NoteSource = compact({ kind: 'message' as const, by: from.by?.trim() || undefined, taskId: from.taskId });
  return ideas.map((idea) => ({ kind: idea.kind, text: idea.text, systemId: from.systemId, repositoryIds: [], paths: [], source }));
}

/** The ideas the AI had while reading a task's code: about its system, and the repository and file they name. */
export function ideasFromCode(snapshot: Snapshot, task: Task, ideas: readonly RememberIdea[]): Candidate[] {
  return ideas.map((idea) => {
    const repository = idea.repository
      ? snapshot.repositories.find((each) => each.name.toLowerCase() === idea.repository!.toLowerCase())
      : undefined;
    return {
      kind: idea.kind,
      text: idea.text,
      systemId: task.systemId,
      repositoryIds: repository ? [repository.id] : [],
      paths: repository && idea.path ? [idea.path] : [],
      source: { kind: 'code', taskId: task.id },
    };
  });
}

/**
 * The person put a task the AI drafted under another system: requests like
 * it, from the same person, are of that system. `null` when the change
 * teaches nothing.
 */
export function ideaFromEdit(snapshot: Snapshot, before: Task, after: Task): Candidate | null {
  if (before.origin?.draftBy !== 'ai' || !after.systemId || after.systemId === before.systemId) return null;
  const system = snapshot.systems.find((each) => each.id === after.systemId);
  if (!system) return null;
  const by = after.requestedBy?.trim();
  return {
    kind: by ? 'who' : 'how-it-works',
    text: by ? t.brain.learnedSystem.from(by, after.title, system.name) : t.brain.learnedSystem.plain(after.title, system.name),
    systemId: system.id,
    repositoryIds: [],
    paths: [],
    source: { kind: 'edit', taskId: after.id },
  };
}

/* ------------------------------------------------- what waits for the person */

/**
 * The person settles a note waiting for them. Whatever they keep, they vouch
 * for: it is trusted, and checked now.
 */
export function resolveReview(snapshot: Snapshot, noteId: string, choice: ReviewChoice, context: ChangeContext): Snapshot {
  const note = snapshot.brain.find((each) => each.id === noteId);
  if (!note || note.status !== 'review' || !note.review) return snapshot;
  const settled = (extra: Partial<BrainNote> = {}): BrainNote =>
    compact<BrainNote>({ ...note, status: 'active', review: undefined, trust: 'high', checkedAt: context.now, updatedAt: context.now, ...extra });

  if (note.review.why === 'missing-path') {
    const gone = note.review.path;
    if (choice === 'drop') return forgetNote(snapshot, noteId, context, t.brain.log.dropped);
    const kept = settled({ paths: note.paths.filter((path) => path !== gone) });
    const event = brainEvent(context, 'resolved', 'person', t.brain.log.keptWithoutFile, { noteId, before: fileOf(note), after: fileOf(kept) });
    return logged(putNote(snapshot, kept), [event], context.now);
  }

  const otherId = note.review.why === 'conflict' ? note.review.with : undefined;
  const other = snapshot.brain.find((each) => each.id === otherId);
  if (choice === 'drop') {
    let next = forgetNote(snapshot, noteId, context, t.brain.log.dropped);
    if (other && other.status === 'active') next = putNote(next, { ...other, trust: 'high', checkedAt: context.now });
    return next;
  }
  const kept = settled();
  const first = brainEvent(context, 'resolved', 'person', choice === 'both' ? t.brain.log.keptBoth : t.brain.log.kept, {
    noteId,
    before: fileOf(note),
    after: fileOf(kept),
  });
  let next = putNote(snapshot, kept);
  const events = [first];
  // Both hold: the gardener does not set them against each other again.
  if (choice === 'both' && other) next = keptApart(next, noteId, other.id);
  if (choice === 'keep' && other && other.status !== 'replaced') {
    const replaced: BrainNote = { ...other, status: 'replaced', replacedBy: noteId, updatedAt: context.now };
    next = putNote(next, replaced);
    events[0] = { ...first, group: first.id };
    events.push(brainEvent(context, 'replaced', 'person', t.brain.log.preferredOther, { group: first.id, noteId: other.id, before: fileOf(other), after: fileOf(replaced) }));
  }
  return logged(next, events, context.now);
}

/** The person brings a note that was archived, or replaced, back into use. */
export function restoreNote(snapshot: Snapshot, noteId: string, context: ChangeContext): Snapshot {
  const note = snapshot.brain.find((each) => each.id === noteId);
  if (!note || (note.status !== 'archived' && note.status !== 'replaced')) return snapshot;
  const back = compact<BrainNote>({ ...note, status: 'active', replacedBy: undefined, checkedAt: context.now, updatedAt: context.now });
  const event = brainEvent(context, 'restored', 'person', t.brain.log.restored, { noteId, before: fileOf(note), after: fileOf(back) });
  return logged(putNote(snapshot, back), [event], context.now);
}

/* ------------------------------------------------------------ the librarian */

/** A note names a file that is not in the repository any more: it waits for the person, and does not go to the AI. */
export function markMissing(snapshot: Snapshot, noteId: string, path: string, context: ChangeContext, by: BrainActor = 'librarian'): Snapshot {
  const note = snapshot.brain.find((each) => each.id === noteId);
  if (!note || note.status !== 'active') return snapshot;
  const waiting: BrainNote = { ...note, status: 'review', review: { why: 'missing-path', path }, updatedAt: context.now };
  const event = brainEvent(context, 'review', by, t.brain.log.missingPath(path), { noteId, before: fileOf(note), after: fileOf(waiting) });
  return logged(putNote(snapshot, waiting), [event], context.now);
}

/* ------------------------------------------------------------- the gardener */

/** A note nobody used nor confirmed for this long goes to the archived ones; one the person wrote lasts longer. */
export const ARCHIVE_DAYS = 90;
export const ARCHIVE_DAYS_OWN = 180;
/** Good uses in a row that lift a note someone else said to "medium". */
export const PROMOTE_AFTER = 3;
const OWN: ReadonlySet<NoteSource['kind']> = new Set(['taught', 'correction', 'answer', 'edit', 'file']);

/** The last moment a note was used, confirmed or changed. */
const lastAlive = (note: BrainNote): string => [note.lastUsedAt, note.checkedAt, note.updatedAt, note.createdAt].filter(Boolean).sort().at(-1)!;

/** Between two notes that say the same, the one to keep: the more trusted, then the more used, then the newer. */
function better(a: BrainNote, b: BrainNote): BrainNote {
  const trust = { high: 2, medium: 1, low: 0 } as const;
  return trust[a.trust] !== trust[b.trust] ? (trust[a.trust] > trust[b.trust] ? a : b) : a.uses !== b.uses ? (a.uses > b.uses ? a : b) : a.updatedAt >= b.updatedAt ? a : b;
}

/**
 * What the gardener does, with rules only, while the computer is idle: a note
 * someone else said that did well three times is trusted a little more; a
 * note nobody used for months goes to the archived ones; two notes that say
 * the same become one. Every change goes to the journal, and can be undone.
 */
export function tendNotes(snapshot: Snapshot, context: ChangeContext): Snapshot {
  const now = new Date(context.now).getTime();
  const events: BrainEvent[] = [];
  let next = snapshot;
  for (const note of next.brain) {
    if (note.status === 'active' && note.trust === 'low' && (note.goodUses ?? 0) >= PROMOTE_AFTER) {
      const lifted: BrainNote = { ...note, trust: 'medium', goodUses: 0, updatedAt: context.now };
      next = putNote(next, lifted);
      events.push(brainEvent(context, 'reinforced', 'gardener', t.brain.log.promoted, { noteId: note.id, before: fileOf(note), after: fileOf(lifted) }));
    }
  }
  for (const note of next.brain) {
    if (note.status !== 'active') continue;
    const days = OWN.has(note.source.kind) ? ARCHIVE_DAYS_OWN : ARCHIVE_DAYS;
    if (now - Date.parse(lastAlive(note)) < days * DAY_MS) continue;
    const resting: BrainNote = { ...note, status: 'archived', updatedAt: context.now };
    next = putNote(next, resting);
    events.push(brainEvent(context, 'archived', 'gardener', t.brain.log.archived(days), { noteId: note.id, before: fileOf(note), after: fileOf(resting) }));
  }
  const gone = new Set<string>();
  const active = next.brain.filter((note) => note.status === 'active');
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i]!;
      const b = active[j]!;
      if (gone.has(a.id) || gone.has(b.id) || (a.systemId ?? '') !== (b.systemId ?? '') || areApart(a, b) || !sayTheSame(a, b)) continue;
      const kept = better(a, b);
      const other = kept === a ? b : a;
      const replaced: BrainNote = { ...other, status: 'replaced', replacedBy: kept.id, updatedAt: context.now };
      next = putNote(next, replaced);
      gone.add(other.id);
      events.push(brainEvent(context, 'replaced', 'gardener', t.brain.log.sameAs, { noteId: other.id, before: fileOf(other), after: fileOf(replaced) }));
    }
  }
  return logged(next, events, context.now);
}

/** Notes that still hold: their files are there. They count as checked now. */
export function checked(snapshot: Snapshot, noteIds: readonly string[], context: ChangeContext): Snapshot {
  if (noteIds.length === 0) return snapshot;
  const ids = new Set(noteIds);
  return { ...snapshot, brain: snapshot.brain.map((note) => (ids.has(note.id) ? { ...note, checkedAt: context.now } : note)) };
}

/* ------------------------------------------- the gardener, with the local AI */

/** Of two notes, the one to doubt: the less trusted, or the newer when they are trusted alike. */
function lessTrusted(a: BrainNote, b: BrainNote): BrainNote {
  if (TRUST_ORDER[a.trust] !== TRUST_ORDER[b.trust]) return TRUST_ORDER[a.trust] < TRUST_ORDER[b.trust] ? a : b;
  return a.updatedAt >= b.updatedAt ? a : b;
}

/**
 * What the gardener's model said about two notes, applied with the same care
 * as the rules, and nothing the person cannot undo:
 * - "same": the weaker of the two gives its place to the other;
 * - "contradicts": the less trusted waits for the person, with the model's
 *   reason; for a conflict already waiting, only the reason is added;
 * - "refines": the less trusted is rewritten as the two together, only if the
 *   text says nothing they did not (`faithful`), never one the person trusts
 *   most, and keeping the lower trust; the other one, if trusted no more,
 *   gives its place to it;
 * - "compatible" or "unrelated", about a note the rules replaced: it comes back.
 * An answer about notes that changed while the model thought is let go.
 */
export function applyPairVerdict(snapshot: Snapshot, pair: PairToCheck, verdict: PairVerdict, context: ChangeContext): Snapshot {
  const a = snapshot.brain.find((note) => note.id === pair.a.id);
  const b = snapshot.brain.find((note) => note.id === pair.b.id);
  // The notes changed while the model thought, or the person settled them: the answer is about something else now.
  if (!a || !b || a.text !== pair.a.text || b.text !== pair.b.text || areApart(a, b)) return snapshot;
  const ai = { ai: true as const, ...(verdict.why ? { reason: verdict.why } : {}) };
  const events: BrainEvent[] = [];
  let next = snapshot;
  const change = (before: BrainNote, after: BrainNote, action: BrainAction, why: string): void => {
    next = putNote(next, after);
    events.push(brainEvent(context, action, 'gardener', why, { noteId: before.id, before: fileOf(before), after: fileOf(after), ...ai }));
  };
  const bothActive = a.status === 'active' && b.status === 'active';
  switch (verdict.relation) {
    case 'same': {
      if (!bothActive) break;
      const kept = better(a, b);
      const other = kept === a ? b : a;
      change(other, { ...other, status: 'replaced', replacedBy: kept.id, updatedAt: context.now }, 'replaced', t.brain.log.ai.same);
      break;
    }
    case 'contradicts': {
      if (pair.why === 'review') {
        const waiting = a.status === 'review' ? a : b;
        if (waiting.status === 'review' && waiting.review?.why === 'conflict' && verdict.why) {
          next = putNote(next, { ...waiting, review: { ...waiting.review, ai: verdict.why } });
        }
        break;
      }
      if (!bothActive) break;
      const doubted = lessTrusted(a, b);
      const other = doubted === a ? b : a;
      const review: NoteReview = { why: 'conflict', with: other.id, ...(verdict.why ? { ai: verdict.why } : {}) };
      change(doubted, { ...doubted, status: 'review', review, updatedAt: context.now }, 'review', t.brain.log.ai.contradicts);
      break;
    }
    case 'refines': {
      if (!bothActive) break;
      const target = lessTrusted(a, b);
      const other = target === a ? b : a;
      if (target.trust === 'high' || verdict.text === target.text || !faithful(verdict.text, a, b, target)) break;
      change(target, { ...target, text: verdict.text, updatedAt: context.now }, 'merged', t.brain.log.ai.refines);
      if (TRUST_ORDER[other.trust] <= TRUST_ORDER[target.trust]) {
        change(other, { ...other, status: 'replaced', replacedBy: target.id, updatedAt: context.now }, 'replaced', t.brain.log.ai.refinedInto);
      } else {
        // The other stays, trusted more: the two are never made one, or what only this note said would go.
        next = keptApart(next, target.id, other.id);
      }
      break;
    }
    case 'compatible':
    case 'unrelated': {
      // The rules took one for the other; the model says they are two things.
      if (pair.why !== 'replaced') break;
      const replaced = a.status === 'replaced' ? a : b.status === 'replaced' ? b : undefined;
      if (!replaced) break;
      const { replacedBy: _was, ...rest } = replaced;
      change(replaced, { ...rest, status: 'active', updatedAt: context.now }, 'restored', t.brain.log.ai.restored);
      break;
    }
  }
  // One answer, one thing to undo.
  const group = events.length > 1 ? events[0]!.id : undefined;
  return logged(next, group ? events.map((event) => ({ ...event, group })) : events, context.now);
}
