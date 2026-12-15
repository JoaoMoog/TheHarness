import type { ChatRequest, ChatRequestDraft } from './model';
import { CHAT_REQUESTS_KEPT } from './model';

/**
 * Os pedidos que a conversa com o Maestro fez para escrever fora do app (uma
 * mensagem no Teams, um comentário no card, o card de um erro em produção).
 * Cada um espera o "Aprovar" da pessoa, no chat ou no sino (`domain/control/room`
 * os põe em "Para aprovar"): aprovar num lugar resolve nos dois.
 */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, max: number): string | undefined => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined);

const STATUSES: readonly ChatRequest['status'][] = ['waiting', 'done', 'refused', 'failed'];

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
      return [{ ...draft, id: entry['id'], at: entry['at'], asked: text(entry['asked'], 600) ?? '', status, ...(decidedAt ? { decidedAt } : {}), ...(problem ? { problem } : {}) }];
    })
    .slice(0, CHAT_REQUESTS_KEPT);
}

/** O que fica guardado: os que esperam, e os já decididos mais novos. */
export function keptChatRequests(requests: readonly ChatRequest[]): ChatRequest[] {
  const waiting = requests.filter((request) => request.status === 'waiting');
  const decided = requests.filter((request) => request.status !== 'waiting').slice(0, Math.max(0, CHAT_REQUESTS_KEPT - waiting.length));
  return [...waiting, ...decided].sort((a, b) => b.at.localeCompare(a.at));
}

/** Os pedidos do chat que esperam aprovação, os mais novos primeiro. */
export const waitingChatRequests = (requests: readonly ChatRequest[] | undefined): ChatRequest[] => (requests ?? []).filter((request) => request.status === 'waiting');
