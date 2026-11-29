import type { ReadReply, UiNode } from './protocol';

/**
 * Uma leitura sem o que as pessoas escreveram, para poder ser enviada na hora
 * de investigar um problema sem enviar a conversa. Letras viram "x" (ou "X"),
 * dígitos viram "9"; espaços, pontuação e quebras de linha ficam, e também os
 * ids, as classes e as posições que dizem como o outro programa é montado.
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
