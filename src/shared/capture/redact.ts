import type { ReadReply, UiNode } from './protocol';

/**
 * A reading with what people wrote taken out, so it can be sent for
 * troubleshooting without sending the conversation. Letters become "x" (or
 * "X"), digits become "9"; spaces, punctuation and line breaks stay, and so do
 * the ids, classes and positions that say how the other program is built.
 */

export function redactText(text: string): string {
  return text.replace(/[\p{L}\p{N}]/gu, (character) => {
    if (/\p{N}/u.test(character)) return '9';
    return /\p{Lu}/u.test(character) ? 'X' : 'x';
  });
}

function redactNode(node: UiNode): UiNode {
  const redacted: UiNode = { ...node, name: redactText(node.name) };
  if (node.children) redacted.children = node.children.map(redactNode);
  return redacted;
}

export function redactReading(reading: ReadReply): ReadReply {
  return {
    ...reading,
    window: reading.window ? { ...reading.window, title: redactText(reading.window.title) } : null,
    path: reading.path.map(redactNode),
    subtree: reading.subtree ? redactNode(reading.subtree) : null,
  };
}
