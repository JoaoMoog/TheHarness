import type { ChatRequest, ChatRequestDraft, RequestBatch, RequestOrigin } from './model';
import { CHAT_REQUESTS_KEPT, REQUEST_IMAGE_MAX } from './model';

/**
 * Os pedidos que a conversa com o Maestro fez para escrever fora do app (uma
 * mensagem no Teams, um comentário no card, o card de um erro em produção).
 * Cada um espera o "Aprovar" da pessoa, no chat ou no sino (`domain/control/room`
 * os põe em "Para aprovar"): aprovar num lugar resolve nos dois.
 */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, max: number): string | undefined => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined);

const STATUSES: readonly ChatRequest['status'][] = ['waiting', 'done', 'refused', 'failed'];
const ORIGINS: readonly RequestOrigin[] = ['chat', 'recipe', 'daily', 'retro', 'notes', 'delivery', 'brain'];

function batchOf(value: unknown): RequestBatch | undefined {
  if (!isRecord(value)) return undefined;
  const id = text(value['id'], 100);
  const name = text(value['name'], 120);
  const releaseId = text(value['releaseId'], 200);
  return id && name ? { id, name, ...(releaseId ? { releaseId } : {}) } : undefined;
}

function draftOf(value: Record<string, unknown>): ChatRequestDraft | null {
  switch (value['kind']) {
    case 'teams-message': {
      const to = text(value['to'], 200);
      const chatId = text(value['chatId'], 300);
      const message = text(value['text'], 4000);
      return to && chatId && message ? { kind: 'teams-message', to, chatId, text: message } : null;
    }
    case 'card-comment': {
      const taskId = text(value['taskId'], 200);
      const message = text(value['text'], 4000);
      return taskId && message ? { kind: 'card-comment', taskId, text: message } : null;
    }
    case 'incident-card': {
      const incidentId = text(value['incidentId'], 200);
      return incidentId ? { kind: 'incident-card', incidentId } : null;
    }
    case 'card-done': {
      const taskId = text(value['taskId'], 200);
      return taskId ? { kind: 'card-done', taskId } : null;
    }
    case 'teams-post': {
      const to = text(value['to'], 200);
      const chatId = text(value['chatId'], 300);
      const message = text(value['text'], 8000);
      const image = typeof value['image'] === 'string' && value['image'].length <= REQUEST_IMAGE_MAX && /^[A-Za-z0-9+/=]+$/.test(value['image']) ? value['image'] : undefined;
      return to && chatId && message ? { kind: 'teams-post', to, chatId, text: message, ...(image ? { image } : {}) } : null;
    }
    case 'agents-md': {
      const repositoryId = text(value['repositoryId'], 200);
      const repository = text(value['repository'], 200);
      // Só enquanto espera ou para lembrar o que foi: o texto do arquivo, no tamanho de um AGENTS.md.
      const message = typeof value['text'] === 'string' && value['text'].trim() ? value['text'].slice(0, 12_000) : undefined;
      return repositoryId && repository && message ? { kind: 'agents-md', repositoryId, repository, text: message } : null;
    }
    default:
      return null;
  }
}

/** Lê os pedidos guardados, venham como vierem: o que não se entende fica de fora. */
export function readChatRequests(value: unknown): ChatRequest[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((entry): ChatRequest[] => {
      if (!isRecord(entry) || typeof entry['id'] !== 'string' || typeof entry['at'] !== 'string') return [];
      const draft = draftOf(entry);
      if (!draft) return [];
      const status = STATUSES.find((each) => each === entry['status']) ?? 'waiting';
      const decidedAt = text(entry['decidedAt'], 40);
      const problem = text(entry['problem'], 400);
      const origin = ORIGINS.find((each) => each === entry['origin']);
      const batch = batchOf(entry['batch']);
      const releaseId = text(entry['releaseId'], 200);
      const tellsTaskId = text(entry['tellsTaskId'], 200);
      // O cartão só fica guardado enquanto espera: decidido, a imagem já foi (ou não vai mais).
      const kept = draft.kind === 'teams-post' && status !== 'waiting' ? withoutImage(draft) : draft;
      return [
        {
          ...kept,
          id: entry['id'],
          at: entry['at'],
          asked: text(entry['asked'], 600) ?? '',
          status,
          ...(decidedAt ? { decidedAt } : {}),
          ...(problem ? { problem } : {}),
          ...(origin && origin !== 'chat' ? { origin } : {}),
          ...(batch ? { batch } : {}),
          ...(releaseId ? { releaseId } : {}),
          ...(tellsTaskId ? { tellsTaskId } : {}),
        },
      ];
    })
    .slice(0, CHAT_REQUESTS_KEPT);
}

function withoutImage<T extends ChatRequestDraft>(draft: T): T {
  if (draft.kind !== 'teams-post' || !('image' in draft)) return draft;
  const { image: _image, ...rest } = draft as T & { image?: string };
  return rest as T;
}

/** Um pedido decidido não guarda mais a imagem do cartão. */
export const settledRequest = (request: ChatRequest): ChatRequest => (request.status === 'waiting' ? request : withoutImage(request));

/** O que fica guardado: os que esperam, e os já decididos mais novos. */
export function keptChatRequests(requests: readonly ChatRequest[]): ChatRequest[] {
  const waiting = requests.filter((request) => request.status === 'waiting');
  const decided = requests.filter((request) => request.status !== 'waiting').slice(0, Math.max(0, CHAT_REQUESTS_KEPT - waiting.length));
  return [...waiting, ...decided.map(settledRequest)].sort((a, b) => b.at.localeCompare(a.at));
}

/** Os pedidos do chat que esperam aprovação, os mais novos primeiro. */
export const waitingChatRequests = (requests: readonly ChatRequest[] | undefined): ChatRequest[] => (requests ?? []).filter((request) => request.status === 'waiting');

/** Os pedidos de um lote (uma receita rodada) que ainda esperam. */
export const waitingInBatch = (requests: readonly ChatRequest[] | undefined, batchId: string): ChatRequest[] =>
  waitingChatRequests(requests).filter((request) => request.batch?.id === batchId);
