import type { BrainEvent, BrainNoteFile } from '../../domain/model';
import type { BrainPage } from '../../domain/brain/brain-pages';
import { newestFirst, withoutWords } from '../../domain/brain/journal';
import type { BrainOutside } from '../../domain/brain/journal';

export { newestFirst, withoutWords };
export type { BrainOutside };

/**
 * Onde o Cérebro fica guardado: cada nota por conta própria, e um diário do que
 * mudou. O app de computador os guarda como arquivos que uma pessoa pode abrir
 * (um arquivo Markdown por nota; o diário, uma linha JSON por mudança); o
 * navegador e os testes os guardam na memória.
 *
 * As contagens que mudam o tempo todo (quantas vezes uma nota foi usada, quando
 * foi conferida pela última vez) não ficam aqui: vão com o resto dos dados do app.
 */
export interface BrainStore {
  /** As notas, e o diário a partir de `since`, as linhas mais recentes primeiro. */
  load(since: string): Promise<BrainLoaded>;
  /**
   * Grava o que mudou, de uma vez e em ordem: as notas novas ou diferentes, as
   * notas que se foram e as linhas novas do diário. Uma nota que se foi também
   * sai do diário: as palavras dela são tiradas.
   */
  save(change: BrainChange): Promise<void>;
  /** Percebe quando a pessoa muda as notas fora do app, num editor. Devolve como parar de escutar. */
  watch?(listener: (outside: BrainOutside) => void): () => void;
  /** Tira as palavras das linhas do diário mais antigas que `before`: o que aconteceu fica, o que as notas diziam, não. */
  compact?(before: string): Promise<void>;
}

export interface BrainLoaded {
  notes: BrainNoteFile[];
  journal: BrainEvent[];
  /** Arquivos que não deu para ler, pelo nome. Ficam como estão, e nunca são sobrescritos. */
  unreadable: string[];
}


export interface BrainChange {
  /** Notas novas, ou que mudaram. Uma cujo arquivo já diz o mesmo não é gravada de novo. */
  notes: BrainNoteFile[];
  /** Notas que se foram, pelo id. */
  removed: string[];
  /** Linhas novas do diário. */
  events: BrainEvent[];
  /** As páginas que o app escreve para as pessoas, quando mudaram. */
  pages?: BrainPage[];
}


export interface MemoryBrainStore extends BrainStore {
  /** As notas como estão guardadas agora, pelo id. */
  readonly notes: ReadonlyMap<string, BrainNoteFile>;
  /** O diário inteiro, as linhas mais antigas primeiro. */
  readonly journal: readonly BrainEvent[];
  readonly pages: ReadonlyMap<string, string>;
  /** Quantas vezes algo foi guardado. */
  readonly saves: number;
}

/** O Cérebro guardado só enquanto a página está aberta: a versão do app no navegador, e os testes. */
export function createMemoryBrainStore(initial: { notes?: BrainNoteFile[]; journal?: BrainEvent[] } = {}): MemoryBrainStore {
  const notes = new Map((initial.notes ?? []).map((note) => [note.id, note]));
  let journal: BrainEvent[] = [...(initial.journal ?? [])];
  const pages = new Map<string, string>();
  let saves = 0;
  return {
    get notes() {
      return notes;
    },
    get journal() {
      return journal;
    },
    get pages() {
      return pages;
    },
    get saves() {
      return saves;
    },
    async load(since) {
      return { notes: [...notes.values()], journal: journal.filter((event) => event.at >= since).sort(newestFirst), unreadable: [] };
    },
    async compact(before) {
      journal = journal.map((event) => (event.at < before && (event.before || event.after || event.text) ? withoutWords(event) : event));
    },
    async save(change) {
      for (const note of change.notes) notes.set(note.id, note);
      for (const id of change.removed) notes.delete(id);
      const gone = new Set(change.removed);
      journal = [...journal, ...change.events].map((event) => (event.noteId && gone.has(event.noteId) ? withoutWords(event) : event));
      for (const page of change.pages ?? []) pages.set(page.path, page.text);
      saves += 1;
    },
  };
}

export type { BrainPage };
