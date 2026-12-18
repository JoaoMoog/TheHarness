import type { ChatRequest, ChatRequestDraft, RequestBatch, RequestOrigin } from './model';
import { CHAT_REQUESTS_KEPT, REQUEST_IMAGE_MAX } from './model';
import type { ArtifactLink } from '../tasks/trail';
import { ARTIFACT_LINKS_MAX } from '../tasks/trail';
import { readStoredDraft } from '../tasks/spoken-cards';
import type { DraftSource } from '../tasks/spoken-cards';

const DRAFT_SOURCES: readonly DraftSource[] = ['teams', 'vscode', 'incident', 'meeting', 'request'];

/**
 * Os pedidos que a conversa com o Maestro fez para escrever fora do app (uma
 * mensagem no Teams, um comentário no card, o card de um erro em produção).
 * Cada um espera o "Aprovar" da pessoa, no chat ou no sino (`domain/control/room`
 * os põe em "Para aprovar"): aprovar num lugar resolve nos dois.
 */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, max: number): string | undefined => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined);

const STATUSES: readonly ChatRequest['status'][] = ['waiting', 'done', 'refused', 'failed'];
const ORIGINS: readonly RequestOrigin[] = ['chat', 'recipe', 'daily', 'retro', 'notes', 'delivery', 'brain', 'reorganize', 'vscode-session', 'real-time', 'agent-solve', 'card-trail', 'card-drafts', 'card-story', 'card-pilot', 'esteira', 'dead-branches'];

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
    case 'card-state': {
      const cardId = cardNumber(value['cardId']);
      const title = text(value['title'], 300) ?? '';
      const from = text(value['from'], 120) ?? '';
      const to = text(value['to'], 120);
      return cardId !== undefined && to ? { kind: 'card-state', cardId, title, from, to } : null;
    }
    case 'card-parent': {
      const cardId = cardNumber(value['cardId']);
      const parentId = cardNumber(value['parentId']);
      const title = text(value['title'], 300) ?? '';
      const parentTitle = text(value['parentTitle'], 300) ?? '';
      return cardId !== undefined && parentId !== undefined && cardId !== parentId ? { kind: 'card-parent', cardId, title, parentId, parentTitle } : null;
    }
    case 'card-detail': {
      const cardId = cardNumber(value['cardId']);
      const title = text(value['title'], 300) ?? '';
      const summary = text(value['summary'], 4000);
      return cardId !== undefined && summary ? { kind: 'card-detail', cardId, title, summary, acceptance: linesOf(value['acceptance']) } : null;
    }
    case 'card-hours': {
      const taskId = text(value['taskId'], 200);
      const cardId = cardNumber(value['cardId']);
      const day = typeof value['day'] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value['day']) ? value['day'] : undefined;
      const hours = typeof value['hours'] === 'number' && value['hours'] > 0 && value['hours'] <= 24 ? value['hours'] : undefined;
      const estimate = typeof value['estimate'] === 'number' && value['estimate'] > 0 ? value['estimate'] : undefined;
      return taskId && cardId !== undefined && day && hours !== undefined
        ? { kind: 'card-hours', taskId, cardId, title: text(value['title'], 300) ?? '', day, hours, ...(estimate ? { estimate } : {}), facts: text(value['facts'], 600) ?? '' }
        : null;
    }
    case 'card-links': {
      const taskId = text(value['taskId'], 200);
      const cardId = cardNumber(value['cardId']);
      const links = Array.isArray(value['links']) ? value['links'].map(artifactOf).filter((link): link is ArtifactLink => link !== null).slice(0, ARTIFACT_LINKS_MAX) : [];
      return taskId && cardId !== undefined && links.length > 0 ? { kind: 'card-links', taskId, cardId, title: text(value['title'], 300) ?? '', links } : null;
    }
    case 'card-draft': {
      const title = text(value['title'], 200);
      const source = DRAFT_SOURCES.find((each) => each === value['source']);
      const sourceId = text(value['sourceId'], 300);
      const draft = readStoredDraft(value['draft']);
      return title && source && sourceId && draft ? { kind: 'card-draft', title, source, sourceId, draft } : null;
    }
    case 'card-story': {
      const taskId = text(value['taskId'], 200);
      const cardId = cardNumber(value['cardId']);
      const progress = typeof value['progress'] === 'number' && value['progress'] >= 0 && value['progress'] <= 100 ? Math.round(value['progress']) : undefined;
      const done = text(value['done'], 2000) ?? '';
      const next = text(value['next'], 2000) ?? '';
      return taskId && cardId !== undefined && progress !== undefined && (done || next)
        ? { kind: 'card-story', taskId, cardId, title: text(value['title'], 300) ?? '', done, next, progress }
        : null;
    }
    case 'lane-send': {
      const taskId = text(value['taskId'], 200);
      const branch = text(value['branch'], 300);
      return taskId && branch ? { kind: 'lane-send', taskId, title: text(value['title'], 300) ?? '', branch, pipelines: text(value['pipelines'], 600) ?? '' } : null;
    }
    case 'branch-delete': {
      const repositoryId = text(value['repositoryId'], 200);
      const repository = text(value['repository'], 200);
      const branches = Array.isArray(value['branches'])
        ? value['branches'].flatMap((entry): Array<{ name: string; sha: string; why: 'merged' | 'old' }> => {
            if (!entry || typeof entry !== 'object') return [];
            const record = entry as Record<string, unknown>;
            const name = text(record['name'], 300);
            const sha = text(record['sha'], 64);
            return name && sha ? [{ name, sha, why: record['why'] === 'merged' ? 'merged' : 'old' }] : [];
          })
        : [];
      return repositoryId && repository && branches.length > 0 ? { kind: 'branch-delete', repositoryId, repository, branches: branches.slice(0, 200) } : null;
    }
    case 'card-new': {
      const title = text(value['title'], 160);
      if (!title) return null;
      const parentId = cardNumber(value['parentId']);
      const parentTitle = text(value['parentTitle'], 300);
      const systemId = text(value['systemId'], 200);
      return {
        kind: 'card-new',
        title,
        type: text(value['type'], 120) ?? '',
        summary: text(value['summary'], 4000) ?? '',
        acceptance: linesOf(value['acceptance']),
        ...(parentId !== undefined ? { parentId } : {}),
        ...(parentTitle ? { parentTitle } : {}),
        ...(systemId ? { systemId } : {}),
      };
    }
    default:
      return null;
  }
}

/** Uma ligação de "Desenvolvimento" guardada: só os quatro tipos, com o que cada um precisa. */
function artifactOf(value: unknown): ArtifactLink | null {
  if (!isRecord(value)) return null;
  const repository = text(value['repository'], 200);
  const project = text(value['project'], 200);
  switch (value['kind']) {
    case 'branch': {
      const branch = text(value['branch'], 300);
      return repository && project && branch ? { kind: 'branch', repository, project, branch } : null;
    }
    case 'commit': {
      const sha = typeof value['sha'] === 'string' && /^[0-9a-f]{7,40}$/i.test(value['sha']) ? value['sha'] : undefined;
      return repository && project && sha ? { kind: 'commit', repository, project, sha } : null;
    }
    case 'build': {
      const buildId = cardNumber(value['buildId']);
      return buildId !== undefined ? { kind: 'build', buildId, label: text(value['label'], 200) ?? '' } : null;
    }
    case 'pr': {
      const id = cardNumber(value['id']);
      return repository && project && id !== undefined ? { kind: 'pr', repository, project, id } : null;
    }
    default:
      return null;
  }
}

const cardNumber = (value: unknown): number | undefined => (typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined);
const linesOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value
        .map((line) => text(line, 300))
        .filter((line): line is string => Boolean(line))
        .slice(0, 10)
    : [];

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
