/**
 * Several messages picked one after another become one request. They are put
 * in reading order, a message picked twice counts once, and they are written
 * the way a copied chat is read (see `parsePastedRequest`): the person who
 * asked speaks without a name; anybody else keeps theirs in front.
 */

export interface PickedPiece {
  /** Empty when nothing could be read there; its print still counts. */
  text: string;
  from?: string;
  messageId?: string;
  /** Where it was: the left edge of its display, then its top and left inside it. */
  at: { display: number; top: number; left: number };
}

export interface CombinedPieces {
  text: string;
  /** Who asked: the first person to speak in the picked messages. */
  from?: string;
  /** The chat's numbers for the messages, once each. */
  messageIds: string[];
}

const sameName = (a: string, b: string): boolean => a.trim().toLocaleLowerCase('pt-BR') === b.trim().toLocaleLowerCase('pt-BR');

/** The pieces in reading order, each chat message once. */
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
