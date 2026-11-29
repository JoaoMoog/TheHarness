import { TEAMS_IDS } from './protocol';
import type { ReadReply, ScreenPoint, UiNode } from './protocol';

/**
 * Entende o que o leitor viu: qual mensagem foi clicada, quem a escreveu e o
 * que ela diz. As mensagens do chat são reconhecidas pelos ids das suas partes,
 * nunca por palavras, então o idioma do outro programa não importa.
 */

export interface PickedMessage {
  text: string;
  from?: string;
  /** Onde a mensagem está na tela, para cortar o print ali. */
  rect?: [number, number, number, number];
  /** Como foi entendida: uma mensagem do chat, qualquer coisa com nome, ou nada. */
  how: 'message' | 'named' | 'nothing';
  /** Numa mensagem do chat: o número que o chat deu a ela, o mesmo em todas as partes dela. */
  messageId?: string;
}

/** Acima desta fração da janela (ou da tela), um elemento com nome é um painel inteiro, não algo que alguém escreveu. */
const TOO_BIG = 0.5;

function flatten(node: UiNode, into: UiNode[] = []): UiNode[] {
  into.push(node);
  for (const child of node.children ?? []) flatten(child, into);
  return into;
}

const contains = (rect: UiNode['rect'], point: ScreenPoint): boolean =>
  rect !== null && point.x >= rect[0] && point.x < rect[0] + rect[2] && point.y >= rect[1] && point.y < rect[1] + rect[3];

const clean = (text: string): string =>
  text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** O que um elemento diz: o próprio nome, ou o que dizem os pedaços de texto dentro dele. */
function spoken(node: UiNode): string {
  if (node.name.trim()) return clean(node.name);
  const pieces: string[] = [];
  for (const inner of flatten(node)) {
    const name = inner.name.trim();
    if (inner !== node && name && pieces.at(-1) !== name) pieces.push(name);
  }
  return clean(pieces.join('\n'));
}

/** Os pedaços de texto dentro de um elemento, em ordem, sem as partes dadas (e o que há dentro delas). */
function textInside(node: UiNode, except: Array<UiNode | undefined>): string {
  const pieces: string[] = [];
  const visit = (inner: UiNode): void => {
    if (except.includes(inner)) return;
    const name = inner.name.trim();
    if (inner !== node && name && !(inner.children ?? []).length && pieces.at(-1) !== name) pieces.push(name);
    for (const child of inner.children ?? []) visit(child);
  };
  visit(node);
  return clean(pieces.join('\n'));
}

/**
 * Quem escreveu, quando o autor não é um elemento à parte: o que um leitor de
 * tela diz para a mensagem inteira começa pelo nome, e depois vem o texto.
 */
function authorSpokenBefore(body: UiNode | undefined, text: string): string | undefined {
  const firstLine = text.split('\n')[0] ?? '';
  if (!body || !firstLine) return undefined;
  const name = clean(body.name);
  const index = name.indexOf(firstLine);
  if (index <= 0) return undefined;
  const before = name
    .slice(0, index)
    .trim()
    .replace(/[,:;]+$/, '')
    .trim();
  return before && before.length <= 80 && !before.includes('\n') ? before : undefined;
}

function union(rects: Array<UiNode['rect']>): [number, number, number, number] | undefined {
  const real = rects.filter((rect): rect is [number, number, number, number] => rect !== null && rect[2] > 0 && rect[3] > 0);
  if (real.length === 0) return undefined;
  const left = Math.min(...real.map((rect) => rect[0]));
  const top = Math.min(...real.map((rect) => rect[1]));
  const right = Math.max(...real.map((rect) => rect[0] + rect[2]));
  const bottom = Math.max(...real.map((rect) => rect[1] + rect[3]));
  return [left, top, right - left, bottom - top];
}

/** O número no fim do id de uma parte da mensagem, o mesmo em todas as partes de uma mensagem. */
function messageIdOf(id: string): string | undefined {
  for (const prefix of Object.values(TEAMS_IDS)) {
    if (id.startsWith(prefix) && id.length > prefix.length) return id.slice(prefix.length);
  }
  return undefined;
}

function chatMessage(reading: ReadReply): PickedMessage | undefined {
  const nodes = [...(reading.subtree ? flatten(reading.subtree) : []), ...reading.path];

  // O caminho para cima do próprio elemento clicado diz qual mensagem é; senão, vale a que está sob o mouse.
  const fromPath = reading.path.map((node) => messageIdOf(node.id)).find((id) => id !== undefined);
  const bodies = nodes.filter((node) => node.id.startsWith(TEAMS_IDS.body));
  const underMouse = bodies.find((node) => contains(node.rect, reading.point));
  const messageId = fromPath ?? (underMouse ? messageIdOf(underMouse.id) : undefined) ?? messageIdOf(bodies[0]?.id ?? '');
  if (messageId === undefined) return undefined;

  const part = (prefix: string): UiNode | undefined => nodes.find((node) => node.id === `${prefix}${messageId}`);
  const body = part(TEAMS_IDS.body);
  const author = part(TEAMS_IDS.author);
  const content = part(TEAMS_IDS.content);

  const timestamp = part(TEAMS_IDS.timestamp);

  // O texto tem uma parte só dele. Onde não tem, ele é o que está escrito dentro da mensagem,
  // que diz mais que o nome falado da mensagem (esse mistura quem e quando).
  const text = content ? spoken(content) : body ? textInside(body, [author, timestamp]) || spoken(body) : '';
  if (!text) return undefined;

  const from = author ? spoken(author).split('\n')[0] : authorSpokenBefore(body, text);
  return {
    text,
    from: from || undefined,
    rect: union([body?.rect ?? null, author?.rect ?? null, content?.rect ?? null]),
    how: 'message',
    messageId,
  };
}

/** Qualquer outra coisa com nome: uma linha num documento, uma célula, um parágrafo numa página. */
function namedElement(reading: ReadReply): PickedMessage | undefined {
  const screen = reading.monitor ? reading.monitor.w * reading.monitor.h : Number.POSITIVE_INFINITY;
  const frame = reading.window?.rect ? reading.window.rect[2] * reading.window.rect[3] : Number.POSITIVE_INFINITY;
  // Numa tela grande, uma janela pequena ainda é uma janela inteira: o título dela não é o que a pessoa queria.
  const limit = Math.min(screen, frame) * TOO_BIG;
  for (const node of reading.path) {
    const text = clean(node.name);
    if (!text) continue;
    const area = node.rect ? node.rect[2] * node.rect[3] : 0;
    if (area > limit) break;
    return { text, rect: node.rect ?? undefined, how: 'named' };
  }
  return undefined;
}

export function parseReading(reading: ReadReply): PickedMessage {
  return chatMessage(reading) ?? namedElement(reading) ?? { text: '', how: 'nothing' };
}
