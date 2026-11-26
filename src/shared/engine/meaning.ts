import type { Snapshot } from '../api';
import type { BrainNote } from '../domain';
import type { NoteText, Services } from './services';

/**
 * The search by meaning, for whoever picks notes for a request: how alike
 * each note is to it, from the local AI's search model. It only counts when
 * the person keeps it on and the model is on this computer; a model slow to
 * load, or one that fails, leaves the words alone to do the search, as before.
 */

/** The first request after a while loads the model (a few seconds); past this, the words do it alone. */
export const MEANING_TIMEOUT_MS = 10_000;

/** What the search's model reads of a note. */
export const noteText = (note: BrainNote): NoteText => ({ id: note.id, text: note.text, paths: note.paths });

/** True when the gardener's model may work: kept on, with its model on this computer. */
export function gardenerOn(snapshot: Snapshot, services: Services): boolean {
  return Boolean(services.localAi && snapshot.settings.localAi.gardener && snapshot.localAi?.gardener.model);
}

/** True when the search by meaning may work: kept on, with its model on this computer. */
export function meaningOn(snapshot: Snapshot, services: Services): boolean {
  return Boolean(services.localAi && snapshot.settings.localAi.search && snapshot.localAi?.search.model);
}

export async function meaningFor(snapshot: Snapshot, services: Services, text: string): Promise<ReadonlyMap<string, number> | undefined> {
  if (!meaningOn(snapshot, services)) return undefined;
  const notes = snapshot.brain.filter((note) => note.status === 'active').map(noteText);
  if (notes.length === 0) return undefined;
  try {
    const found = await services.localAi!.meaning(text, notes, AbortSignal.timeout(MEANING_TIMEOUT_MS));
    return found.size > 0 ? found : undefined;
  } catch {
    return undefined;
  }
}
