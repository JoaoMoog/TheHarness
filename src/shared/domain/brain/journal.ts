import type { BrainEvent, BrainNoteFile } from '../model';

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
