import { useSyncExternalStore } from 'react';
import type { ChatReply, ChatSettingChange, ChatSubject, GuidePlaceId } from '@shared/domain/chat/model';

/**
 * A conversa com o Maestro, do lado das telas: se o modal lateral está aberto,
 * o assunto escolhido ("Perguntar ao Maestro sobre isto"), as conversas
 * guardadas neste computador e o "Me mostra onde" em andamento. Um lugar só,
 * fora do React, para o botão do canto, o "?" de cada bloco, o botão direito,
 * a caixa "Peça ao Maestro" e o Ctrl K abrirem a mesma conversa.
 */

/** Um passo do primeiro dia conversado. */
export type FirstDayStep = 'role' | 'systems' | 'has' | 'end-of-day' | 'done';

/** Uma mensagem da conversa, como fica guardada. */
export interface ChatMessage {
  id: string;
  role: 'me' | 'maestro';
  text: string;
  at: string;
  /** A pergunta foi falada (o microfone). */
  byVoice?: boolean;
  /** A resposta do Maestro, com as fontes, os cartões e o que ela faz. */
  reply?: ChatReply;
  /** Esperando a resposta. */
  pending?: boolean;
  /** Um ajuste: mudado (com o que era antes, para desfazer) ou desfeito. */
  setting?: { state: 'proposed' | 'applied' | 'undone'; undo?: ChatSettingChange };
  /** O primeiro dia conversado: a pergunta que esta mensagem faz. */
  firstDay?: FirstDayStep;
}

export interface ChatThread {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
  /** Quanto esta conversa gastou da IA, em créditos. */
  credits: number;
}

interface ChatState {
  open: boolean;
  /** Mostrando a lista de conversas guardadas, em vez da conversa. */
  listing: boolean;
  subject?: ChatSubject;
  currentId?: string;
  threads: ChatThread[];
  /** O "Me mostra onde" em andamento: o lugar e o passo. */
  guide?: { placeId: GuidePlaceId; step: number };
  /** Um texto para mandar assim que a conversa abrir (o Ctrl K, a caixa "Peça ao Maestro"). */
  queued?: { text: string; byVoice?: boolean };
  /** Responder em voz quando a pergunta vem do microfone (13). */
  speak: boolean;
}

const STORAGE_KEY = 'maestro-conversas';
const SPEAK_KEY = 'maestro-conversa-em-voz';
const CHANGED = 'maestro-conversas-changed';
/** Quantas conversas ficam guardadas: as mais novas. */
export const THREADS_KEPT = 100;
/** Quantas mensagens cada conversa guarda: as mais novas. */
const MESSAGES_KEPT = 200;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function loadThreads(): ChatThread[] {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as unknown;
    if (!Array.isArray(stored)) return [];
    return stored
      .filter((each): each is ChatThread => isRecord(each) && typeof each['id'] === 'string' && Array.isArray(each['messages']))
      .map((thread) => ({ ...thread, messages: thread.messages.filter((message) => !message.pending), credits: Number(thread.credits) || 0 }))
      .slice(0, THREADS_KEPT);
  } catch {
    return [];
  }
}

function loadSpeak(): boolean {
  try {
    return localStorage.getItem(SPEAK_KEY) !== 'nao';
  } catch {
    return true;
  }
}

let state: ChatState | null = null;

function current(): ChatState {
  if (!state) state = { open: false, listing: false, threads: loadThreads(), speak: loadSpeak() };
  return state;
}

function save(threads: readonly ChatThread[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(threads.slice(0, THREADS_KEPT).map((thread) => ({ ...thread, messages: thread.messages.filter((message) => !message.pending) }))));
  } catch {
    // O armazenamento pode estar cheio ou bloqueado: a conversa ainda vale nesta sessão.
  }
}

function set(change: (before: ChatState) => ChatState, persist = false): void {
  state = change(current());
  if (persist) save(state.threads);
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
}

export function useChat(): ChatState {
  return useSyncExternalStore(subscribe, current, current);
}

export const chatState = (): ChatState => current();

const newId = (): string => globalThis.crypto.randomUUID();

/** O título de uma conversa: o começo da primeira pergunta. */
const titleOf = (text: string): string => {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > 60 ? `${one.slice(0, 59)}…` : one;
};

/** Abre a conversa. Com um assunto, ele vale para as próximas perguntas; com um texto, ele já vai. */
export function openChat(options: { subject?: ChatSubject; ask?: string; byVoice?: boolean; fresh?: boolean } = {}): void {
  set((before) => ({
    ...before,
    open: true,
    listing: false,
    ...(options.subject ? { subject: options.subject } : {}),
    ...(options.fresh ? { currentId: undefined } : {}),
    ...(options.ask?.trim() ? { queued: { text: options.ask.trim(), ...(options.byVoice ? { byVoice: true } : {}) } } : {}),
  }));
}

export function closeChat(): void {
  set((before) => ({ ...before, open: false, listing: false }));
}

export function toggleChat(): void {
  if (current().open) closeChat();
  else openChat();
}

export function takeQueued(): ChatState['queued'] {
  const queued = current().queued;
  if (queued) set((before) => ({ ...before, queued: undefined }));
  return queued;
}

export function clearSubject(): void {
  set((before) => ({ ...before, subject: undefined }));
}

export function showList(listing: boolean): void {
  set((before) => ({ ...before, listing }));
}

/** Uma conversa nova, vazia. A de antes fica guardada na lista. */
export function newThread(): void {
  set((before) => ({ ...before, currentId: undefined, subject: undefined, listing: false }));
}

export function pickThread(id: string): void {
  set((before) => ({ ...before, currentId: id, listing: false }));
}

export function removeThread(id: string): void {
  set((before) => ({ ...before, threads: before.threads.filter((thread) => thread.id !== id), ...(before.currentId === id ? { currentId: undefined } : {}) }), true);
}

export function setSpeak(speak: boolean): void {
  try {
    localStorage.setItem(SPEAK_KEY, speak ? 'sim' : 'nao');
  } catch {
    // Vale nesta sessão.
  }
  set((before) => ({ ...before, speak }));
}

/** A conversa aberta, se há uma. */
export const currentThread = (chat: ChatState): ChatThread | undefined => chat.threads.find((thread) => thread.id === chat.currentId);

/** Põe mensagens na conversa aberta (ou numa nova) e devolve os ids delas. */
export function addMessages(messages: Array<Omit<ChatMessage, 'id' | 'at'>>): string[] {
  const at = new Date().toISOString();
  const made = messages.map((message) => ({ ...message, id: newId(), at }));
  set((before) => {
    const open = currentThread(before);
    const firstMine = made.find((message) => message.role === 'me')?.text ?? made[0]?.text ?? '';
    const thread: ChatThread = open
      ? { ...open, updatedAt: at, messages: [...open.messages, ...made].slice(-MESSAGES_KEPT) }
      : { id: newId(), title: titleOf(firstMine), createdAt: at, updatedAt: at, messages: made, credits: 0 };
    const title = open && !open.messages.some((message) => message.role === 'me') && made.some((message) => message.role === 'me') ? titleOf(firstMine) : thread.title;
    return { ...before, currentId: thread.id, threads: [{ ...thread, title }, ...before.threads.filter((each) => each.id !== thread.id)].slice(0, THREADS_KEPT) };
  }, true);
  return made.map((message) => message.id);
}

/** Muda uma mensagem da conversa (a resposta que chegou, o ajuste mudado). */
export function updateMessage(id: string, change: (message: ChatMessage) => ChatMessage, credits = 0): void {
  set((before) => ({
    ...before,
    threads: before.threads.map((thread) =>
      thread.messages.some((message) => message.id === id) ? { ...thread, credits: thread.credits + credits, messages: thread.messages.map((message) => (message.id === id ? change(message) : message)) } : thread,
    ),
  }), true);
}

/* ------------------------------------------------------------ me mostra onde */

export function startGuide(placeId: GuidePlaceId): void {
  set((before) => ({ ...before, guide: { placeId, step: 0 } }));
}

export function nextGuideStep(): void {
  set((before) => (before.guide ? { ...before, guide: { ...before.guide, step: before.guide.step + 1 } } : before));
}

export function stopGuide(): void {
  set((before) => ({ ...before, guide: undefined }));
}

/** Para os testes de tela: começa sem nada guardado. */
export function resetChatForTests(): void {
  state = null;
}
