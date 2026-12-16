import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { ChatRequest } from '../../domain/chat/model';
import { keptChatRequests } from '../../domain/chat/requests';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { SESSION_DAYS, SESSIONS_MAX, decide, linkCodeSessions, readSessionDecisions, repositoryOfSession } from '../../domain/vscode/sessions';
import type { CodeSession, CodeSessionsReading, SessionCommit } from '../../domain/vscode/sessions';
import { sessionComment } from '../../presentation/textos-sessoes';
import type { Services } from '../ports';

/**
 * As sessões do Copilot no VS Code dentro do Maestro: de tempos em tempos o
 * app lê o que o VS Code guardou (só leitura), procura os commits de cada
 * sessão no clone e liga tudo (`domain/vscode/sessions`). O que a pessoa
 * decide (ligar a uma tarefa, "não precisa de card") fica só neste computador.
 * Registrar a sessão no card é um comentário no Azure: espera o "Aprovar".
 */

export interface CodeSessionsHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Aprova um pedido "Para aprovar" na hora (a pessoa clicou em "Registrar agora"). */
  approve(requestId: string): Promise<void>;
}

export type CodeSessionsApi = Pick<MaestroApi, 'refreshCodeSessions' | 'decideCodeSession' | 'commentCodeSession'>;

export interface CodeSessionsActions extends CodeSessionsApi {
  /** A leitura de tempos em tempos (e a primeira, ao abrir). */
  tick(): Promise<void>;
  /** Liga de novo com o que já foi lido: as tarefas ou as decisões mudaram. */
  relink(): void;
}

/** De quanto em quanto tempo o app lê as sessões de novo. */
export const CODE_SESSIONS_EVERY_MS = 5 * 60_000;
/** Os commits de uma sessão: de um pouco antes de ela começar até um tempo depois da última mensagem. */
const BEFORE_MS = 10 * 60_000;
const AFTER_MS = 90 * 60_000;
/** Quantas sessões têm os commits procurados por leitura (as mais novas). */
const COMMITS_LOOKUPS = 30;

export function codeSessionsActions(host: CodeSessionsHost): CodeSessionsActions {
  const { read, write, services } = host;
  let raw: CodeSession[] = [];
  let places: CodeSessionsReading['places'] = [];
  let readAt = '';
  /** Os commits de cada sessão, pelo id e pela última mensagem: uma sessão que não andou não volta ao Git. */
  const commits = new Map<string, { key: string; commits: SessionCommit[] }>();
  let running: Promise<void> | null = null;

  const on = (snapshot: Snapshot): boolean => snapshot.settings.codeSessions !== false && Boolean(services.codeSessions);

  function show(): void {
    const snapshot = read();
    if (!on(snapshot)) {
      // Sem a chave e com ela vazia: o exemplo junta o que recebe com o que tinha.
      if (snapshot.codeSessions) write({ ...snapshot, codeSessions: undefined } as unknown as Snapshot);
      return;
    }
    if (!readAt) return;
    const sessions = linkCodeSessions({
      sessions: raw,
      tasks: snapshot.tasks,
      repositories: snapshot.repositories,
      inbox: snapshot.inbox,
      decisions: readSessionDecisions(snapshot.settings.codeSessionLinks),
      commits: new Map([...commits.entries()].map(([id, each]) => [id, each.commits])),
      now: new Date(host.context().now),
    });
    write({ ...snapshot, codeSessions: { at: readAt, sessions, places } });
  }

  async function scan(): Promise<void> {
    const snapshot = read();
    if (!on(snapshot)) {
      show();
      return;
    }
    const now = new Date(host.context().now);
    const since = new Date(now.getTime() - SESSION_DAYS * 24 * 60 * 60_000).toISOString();
    const found = await services.codeSessions!.scan({ since, max: SESSIONS_MAX });
    raw = found.sessions;
    places = found.places;
    readAt = now.toISOString();
    // Os commits de cada sessão, no clone do repositório dela.
    const repos = services.repos;
    if (repos?.sessionCommits) {
      for (const session of raw.slice(0, COMMITS_LOOKUPS)) {
        const repo = repositoryOfSession(session, read().repositories);
        if (!repo?.localPath) continue;
        const key = `${repo.localPath}|${session.startedAt}|${session.lastAt}`;
        if (commits.get(session.id)?.key === key) continue;
        const sinceAt = new Date(Date.parse(session.startedAt) - BEFORE_MS).toISOString();
        const untilAt = new Date(Math.min(now.getTime(), Date.parse(session.lastAt) + AFTER_MS)).toISOString();
        const list = await repos.sessionCommits({ path: repo.localPath, since: sinceAt, until: untilAt }).catch(() => null);
        if (list) commits.set(session.id, { key, commits: list });
      }
    }
    // Uma sessão que saiu da janela de dias leva os commits junto.
    const ids = new Set(raw.map((session) => session.id));
    for (const id of commits.keys()) if (!ids.has(id)) commits.delete(id);
    show();
  }

  function once(): Promise<void> {
    running ??= scan()
      .catch(() => undefined)
      .finally(() => {
        running = null;
      });
    return running;
  }

  return {
    tick: once,
    relink: show,

    async refreshCodeSessions() {
      await once();
    },

    async decideCodeSession({ sessionId, link }) {
      const snapshot = read();
      const at = host.context().now;
      const decisions = decide(readSessionDecisions(snapshot.settings.codeSessionLinks), sessionId, link, at);
      write({ ...snapshot, settings: { ...snapshot.settings, codeSessionLinks: decisions } });
      show();
    },

    async commentCodeSession({ sessionId, apply }) {
      const snapshot = read();
      const session = snapshot.codeSessions?.sessions.find((each) => each.id === sessionId);
      const task = session?.taskId ? snapshot.tasks.find((each) => each.id === session.taskId) : undefined;
      if (!session || !task || task.cardId === undefined) return { status: 'no-card' as const };
      const request: ChatRequest = {
        kind: 'card-comment',
        taskId: task.id,
        text: sessionComment(session, snapshot.repositories),
        id: globalThis.crypto.randomUUID(),
        at: host.context().now,
        asked: session.title,
        status: 'waiting',
        origin: 'vscode-session',
      };
      write({ ...snapshot, chatRequests: keptChatRequests([request, ...(snapshot.chatRequests ?? [])]) });
      if (!apply) return { status: 'waiting' as const, requestId: request.id };
      try {
        await host.approve(request.id);
      } catch {
        // O problema fica no pedido, para tentar de novo no sino.
      }
      const after = (read().chatRequests ?? []).find((each) => each.id === request.id);
      return after?.status === 'done'
        ? { status: 'done' as const, requestId: request.id }
        : { status: 'failed' as const, requestId: request.id, ...(after?.problem ? { problem: after.problem } : {}) };
    },
  };
}
