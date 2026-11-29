/**
 * Várias mensagens pegas uma depois da outra viram um pedido só. Elas ficam na
 * ordem de leitura, uma mensagem pega duas vezes conta uma vez só, e são escritas
 * do jeito que se lê um chat copiado (veja `parsePastedRequest`): a pessoa que
 * pediu fala sem nome; qualquer outra pessoa mantém o próprio nome na frente.
 */

export interface PickedPiece {
  /** Vazio quando não deu para ler nada ali; o print dele conta mesmo assim. */
  text: string;
  from?: string;
  messageId?: string;
  /** Onde estava: a borda esquerda do monitor dele, depois o topo e a esquerda dentro do monitor. */
  at: { display: number; top: number; left: number };
}

export interface CombinedPieces {
  text: string;
  /** Quem pediu: a primeira pessoa que fala nas mensagens pegas. */
  from?: string;
  /** Os números que o chat dá às mensagens, uma vez cada. */
  messageIds: string[];
}

const sameName = (a: string, b: string): boolean => a.trim().toLocaleLowerCase('pt-BR') === b.trim().toLocaleLowerCase('pt-BR');

/** Os pedaços na ordem de leitura, cada mensagem do chat uma vez só. */
export function inReadingOrder<T extends Pick<PickedPiece, 'messageId' | 'at'>>(pieces: readonly T[]): T[] {
  const seen = new Set<string>();
  return [...pieces]
    .sort((a, b) => a.at.display - b.at.display || a.at.top - b.at.top || a.at.left - b.at.left)
    .filter((piece) => {
      if (piece.messageId === undefined) return true;
      if (seen.has(piece.messageId)) return false;
      seen.add(piece.messageId);
      return true;
    });
}

export function combinePieces(pieces: readonly PickedPiece[]): CombinedPieces {
  const ordered = inReadingOrder(pieces);
  const said = ordered.filter((piece) => piece.text.trim());
  const from = said.map((piece) => piece.from?.trim()).find((name): name is string => Boolean(name));
  const text = said
    .map((piece) => {
      const speaker = piece.from?.trim();
      return speaker && from && !sameName(speaker, from) ? `${speaker}: ${piece.text.trim()}` : piece.text.trim();
    })
    .join('\n');
  return {
    text,
    from,
    messageIds: ordered.flatMap((piece) => (piece.messageId === undefined ? [] : [piece.messageId])),
  };
}
