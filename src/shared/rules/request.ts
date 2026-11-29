import type { Snapshot } from '../api';
import type { InboxSource } from '../domain';

/**
 * Entender um pedido quando ele chega: quem pediu, o que foi pedido, e um
 * primeiro título para o card. Nada aqui usa IA; são regras simples, então o
 * mesmo texto sempre dá a mesma resposta.
 */

/* ------------------------------------------------------- mensagens coladas */

export interface ParsedRequest {
  text: string;
  from?: string;
  source?: InboxSource;
}

/** De uma a cinco palavras com inicial maiúscula, aceitando "da", "de", "do", "dos" entre elas. */
const NAME = String.raw`\p{Lu}[\p{L}'.-]*(?:[ \t]+(?:d[aeo]s?[ \t]+)?\p{Lu}[\p{L}'.-]*){0,4}`;

/**
 * A linha que um chat põe na frente de uma mensagem copiada: uma hora entre
 * colchetes, depois quem escreveu. A mensagem vem na mesma linha depois de dois
 * pontos, ou nas linhas seguintes.
 *
 *   [10:32] Marina Duarte
 *   [22/11 10:32] Marina Duarte (Convidado)
 *   [10:32, 22/11/2026] Marina Duarte: Bom dia!
 */
const HEADER = new RegExp(
  String.raw`^\[[^\]\n]*\d{1,2}:\d{2}[^\]\n]*\][ \t]*(${NAME})(?:[ \t]*\([^)\n]{1,40}\))?[ \t]*(?::[ \t]*(.*))?$`,
  'u',
);

interface ChatMessage {
  from: string;
  lines: string[];
}

/**
 * Lê texto copiado de um chat. As marcas de hora somem, a primeira pessoa vira
 * "quem pediu" e as mensagens dela viram o pedido. O que outra pessoa disse no
 * meio fica, com o nome dela na frente, para nada se perder.
 *
 * O reconhecimento é feito no melhor esforço: um texto que não parece um chat
 * copiado volta exatamente como veio.
 */
export function parsePastedRequest(raw: string): ParsedRequest {
  const text = raw.replace(/\r\n?/g, '\n').trim();
  const messages: ChatMessage[] = [];

  for (const line of text.split('\n')) {
    const header = HEADER.exec(line.trim());
    if (header?.[1]) {
      messages.push({ from: header[1].trim(), lines: header[2]?.trim() ? [header[2].trim()] : [] });
      continue;
    }
    const current = messages.at(-1);
    // Texto antes do primeiro cabeçalho quer dizer que isto não é uma cópia simples de um chat.
    if (!current) return { text };
    current.lines.push(line);
  }

  const first = messages[0];
  if (!first) return { text };

  const body = messages
    .map((message) => {
      const said = message.lines.join('\n').trim();
      if (!said) return '';
      return message.from === first.from ? said : `${message.from}: ${said}`;
    })
    .filter(Boolean)
    .join('\n');

  // Um cabeçalho sem nada depois ainda não é um pedido; fica o que foi colado.
  return body ? { text: body, from: first.from, source: 'teams' } : { text };
}

/* ------------------------------------------------ a mesma mensagem de novo */

/** Para onde uma mensagem do chat já foi: ainda é um pedido, uma pendência de uma tarefa, ou uma tarefa. */
export type FiledAt =
  | { kind: 'request'; id: string }
  | { kind: 'pending'; id: string; taskId: string }
  | { kind: 'task'; taskId: string };

/** Onde foi parar uma mensagem pega antes, para que pegá-la de novo não registre nada duas vezes. */
export function whereFiled(snapshot: Pick<Snapshot, 'inbox' | 'pending' | 'tasks'>, messageId: string): FiledAt | undefined {
  const request = snapshot.inbox.find((item) => item.messageIds?.includes(messageId));
  if (request) return { kind: 'request', id: request.id };
  const followUp = snapshot.pending.find((item) => item.messageIds?.includes(messageId));
  if (followUp) return { kind: 'pending', id: followUp.id, taskId: followUp.taskId };
  const task = snapshot.tasks.find((candidate) => candidate.origin?.request.messageIds?.includes(messageId));
  return task ? { kind: 'task', taskId: task.id } : undefined;
}

/* ----------------------------------------------------------- títulos de card */

const MAX_TITLE = 72;

const GREETINGS = ['bom dia', 'boa tarde', 'boa noite', 'tudo bem', 'tudo bom', 'e aí', 'e ai', 'olá', 'ola', 'opa', 'oie', 'oii', 'oi'];
/** Para quem um cumprimento pode ser dirigido, além de um nome. */
const EVERYONE = new Set(['pessoal', 'time', 'galera', 'gente', 'turma']);

interface Greeting {
  /** O que vem depois do cumprimento. */
  rest: string;
  /** True para "Oi, …" e "Oi! …": o cumprimento fica separado do que vem depois. */
  setApart: boolean;
}

function greetingOf(sentence: string): Greeting | null {
  const lower = sentence.toLocaleLowerCase('pt-BR');
  for (const greeting of GREETINGS) {
    if (!lower.startsWith(greeting)) continue;
    const next = lower.charAt(greeting.length);
    if (next !== '' && next !== ' ' && next !== ',' && next !== '!') continue;
    return { rest: sentence.slice(greeting.length).replace(/^[\s,!]+/, ''), setApart: next === ',' || next === '!' };
  }
  return null;
}

/** "Oi!", "Bom dia, Marina", "Olá pessoal": um cumprimento e, no máximo, para quem ele é. */
function isOnlyGreeting(sentence: string): boolean {
  const greeting = greetingOf(sentence);
  if (!greeting) return false;
  const words = greeting.rest.split(/\s+/).filter(Boolean);
  return words.length <= 2 && words.every((word) => EVERYONE.has(word.toLowerCase()) || /^\p{Lu}/u.test(word));
}

/**
 * Um primeiro título para o card, tirado do próprio pedido: a primeira frase
 * dele, sem o cumprimento e sem ficar longa demais.
 */
export function suggestTitle(text: string): string {
  const sentences = text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?…])\s+/)
    .map((sentence) => sentence.replace(/[.!?…\s]+$/, '').trim())
    .filter(Boolean);

  const sentence = sentences.find((candidate) => !isOnlyGreeting(candidate)) ?? sentences[0] ?? '';
  const greeting = greetingOf(sentence);
  const title = greeting?.setApart && greeting.rest ? greeting.rest : sentence;
  const capitalised = title.charAt(0).toUpperCase() + title.slice(1);
  if (capitalised.length <= MAX_TITLE) return capitalised;

  // Corta numa palavra, nunca no meio de uma.
  const cut = capitalised.slice(0, MAX_TITLE + 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), 1)).replace(/[ ,;:–-]+$/, '');
}

/* ------------------------------------------------------------- quem pediu */

/**
 * As pessoas que pediram algo há pouco, a mais recente primeiro, para o próximo
 * pedido de uma delas ser um clique só.
 */
export function recentRequesters(snapshot: Pick<Snapshot, 'inbox' | 'tasks'>, limit = 4): string[] {
  const mentions = [
    ...snapshot.inbox.map((item) => ({ name: item.from, at: item.receivedAt })),
    ...snapshot.tasks.map((task) => ({ name: task.requestedBy, at: task.lastActivityAt })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const names = new Map<string, string>();
  for (const { name } of mentions) {
    const key = name?.trim().toLocaleLowerCase('pt-BR');
    if (name && key && !names.has(key)) names.set(key, name.trim());
  }
  return [...names.values()].slice(0, limit);
}
