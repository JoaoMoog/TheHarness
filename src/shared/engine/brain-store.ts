import type { BrainEvent, BrainNoteFile } from '../domain';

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

/** Uma página que o app escreve para as pessoas lerem na pasta: o índice, o resumo de um sistema. */
export interface BrainPage {
  /** Para onde ela vai, dentro da pasta do Cérebro: "LEIA-ME.md", "sistemas/portal.md". */
  path: string;
  text: string;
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

/** O que a pessoa mudou na pasta, fora do app. */
export interface BrainOutside {
  /** Notas cujo arquivo a pessoa escreveu ou mudou. */
  notes: BrainNoteFile[];
  /** Notas cujo arquivo a pessoa apagou, pelo id. */
  removed: string[];
  /** Todos os arquivos que não dá para ler agora, pelo nome. */
  unreadable: string[];
}

/** As linhas mais recentes do diário primeiro, depois pelo id: duas linhas do mesmo momento mantêm a ordem. */
export const newestFirst = (a: BrainEvent, b: BrainEvent): number => b.at.localeCompare(a.at) || b.id.localeCompare(a.id);

/**
 * Uma linha do diário sem as palavras de uma nota: o que aconteceu fica, o que
 * a nota dizia, não (nem o motivo da IA local, que pode citá-la).
 */
export function withoutWords(event: BrainEvent): BrainEvent {
  const { before: _before, after: _after, text: _text, reason: _reason, ...left } = event;
  return left;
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
