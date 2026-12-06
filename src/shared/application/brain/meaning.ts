import type { Snapshot } from '../../contracts/api';
import type { BrainNote } from '../../domain/model';
import type { NoteText, Services } from '../ports';

/**
 * A busca pelo sentido, para quem escolhe notas para um pedido: o quanto cada
 * nota se parece com ele, pelo modelo de busca da IA local. Só conta quando a
 * pessoa a deixa ligada e o modelo está neste computador; um modelo lento para
 * carregar, ou que falha, deixa as palavras fazerem a busca sozinhas, como antes.
 */

/** O primeiro pedido depois de um tempo carrega o modelo (uns segundos); passado isto, as palavras buscam sozinhas. */
export const MEANING_TIMEOUT_MS = 10_000;

/** O que o modelo de busca lê de uma nota. */
export const noteText = (note: BrainNote): NoteText => ({ id: note.id, text: note.text, paths: note.paths });

/** Verdadeiro quando o modelo do jardineiro pode trabalhar: deixado ligado, com o modelo neste computador. */
export function gardenerOn(snapshot: Snapshot, services: Services): boolean {
  return Boolean(services.localAi && snapshot.settings.localAi.gardener && snapshot.localAi?.gardener.model);
}

/** Verdadeiro quando a busca pelo sentido pode trabalhar: deixada ligada, com o modelo neste computador. */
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
