import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { ChatRequest } from '../../domain/chat/model';
import { keptChatRequests } from '../../domain/chat/requests';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { SESSION_DAYS, SESSIONS_MAX, decide, linkCodeSessions, readSessionDecisions, repositoryOfSession } from '../../domain/vscode/sessions';
import type { CodeSession, CodeSessionsReading, SessionCommit } from '../../domain/vscode/sessions';
import { sessionComment } from '../../presentation/textos-sessoes';
import { REAL_DAYS_KEPT, hoursRequest, hoursToSend, realDayFrom, stateHints } from '../../domain/vscode/real-time';
import { workWindow } from '../../domain/tasks/work-log';
import { workdaysOf } from '../../domain/tasks/workdays';
import { projectOfCard } from '../../domain/tasks/cards';
import { variableValue } from '../../domain/connections/variables';
import { parseLocalDate, toLocalDateString } from '../../kernel/time';
import { t } from '../../presentation/textos';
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
  /** Monta sozinho o lote de horas no fim do dia. O exemplo não monta: só pelo botão. */
  autoPropose?: boolean;
}

export type CodeSessionsApi = Pick<MaestroApi, 'refreshCodeSessions' | 'decideCodeSession' | 'commentCodeSession' | 'proposeRealTime'>;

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

/** O último dia de trabalho antes de `day`. */
function workdayBefore(day: string, workdays: readonly number[]): string {
  const date = parseLocalDate(day);
  for (let back = 1; back <= 7; back++) {
    const before = new Date(date.getFullYear(), date.getMonth(), date.getDate() - back);
    if (workdays.includes(before.getDay())) return toLocalDateString(before);
  }
  return toLocalDateString(new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1));
}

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
    if (host.autoPropose) await autoPropose().catch(() => undefined);
  }

  /**
   * No fim do horário de trabalho (ou na manhã seguinte, se o app estava
   * fechado), o lote do dia vai para "Para aprovar", uma vez por dia.
   */
  async function autoPropose(): Promise<void> {
    const snapshot = read();
    if (!on(snapshot) || !snapshot.features.cards) return;
    const now = new Date(host.context().now);
    const today = toLocalDateString(now);
    const workdays = workdaysOf(snapshot.settings);
    const done = new Set(snapshot.settings.realTimeDays ?? []);
    const days = [workdayBefore(today, workdays)];
    if (workdays.includes(now.getDay()) && now.getTime() >= workWindow(today, snapshot.settings.workday)[1]) days.push(today);
    for (const day of days) if (!done.has(day)) await propose(day);
  }

  /** O lote de um dia: as horas de cada tarefa e o estado do card quando o dia sugere. O dia fica anotado. */
  async function propose(day: string): Promise<{ count: number; batchId?: string }> {
    const snapshot = read();
    const now = new Date(host.context().now);
    const real = realDayFrom(snapshot, day, now);
    const waiting = new Set((snapshot.chatRequests ?? []).filter((each) => each.kind === 'card-hours' && each.status === 'waiting' && each.day === day).map((each) => (each as { taskId: string }).taskId));
    const send = hoursToSend(real, snapshot.tasks).filter((item) => !waiting.has(item.task.id));
    const remember = (): void => {
      const latest = read();
      const days = [...new Set([...(latest.settings.realTimeDays ?? []), day])].sort().slice(-REAL_DAYS_KEPT);
      write({ ...latest, settings: { ...latest.settings, realTimeDays: days } });
    };
    if (send.length === 0) {
      remember();
      return { count: 0 };
    }
    const at = host.context().now;
    const batch = { id: `tempo-real-${day}`, name: t.realTime.batchName(day) };
    const base = { at, status: 'waiting' as const, origin: 'real-time' as const, batch };
    const requests: ChatRequest[] = send.map((item) => {
      const draft = hoursRequest(day, item);
      return { ...draft, ...base, id: globalThis.crypto.randomUUID(), asked: t.realTime.why(draft.facts) };
    });
    // O estado do card, quando o dia sugere: lido do Azure (os estados para onde o processo deixa ir agora).
    const org = variableValue(snapshot.variables, 'AZURE_DEVOPS_ORG');
    const azure = services.azure;
    if (org && azure?.cardStatus) {
      for (const hint of stateHints(send)) {
        const task = snapshot.tasks.find((each) => each.id === hint.taskId);
        if (!task?.cardId || !task.card || !projectOfCard(task.card.url)) continue;
        const status = await azure.cardStatus(org, task.cardId).catch(() => null);
        const move = status?.moves.find((each) => each.category === hint.to);
        if (!status || !move) continue;
        requests.push({ kind: 'card-state', cardId: task.cardId, title: task.title, from: status.state, to: move.name, ...base, id: globalThis.crypto.randomUUID(), asked: t.realTime.stateWhy[hint.to] });
      }
    }
    const latest = read();
    write({ ...latest, chatRequests: keptChatRequests([...requests, ...(latest.chatRequests ?? [])]) });
    remember();
    return { count: requests.length, batchId: batch.id };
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

    async proposeRealTime(input) {
      const day = input?.day && /^\d{4}-\d{2}-\d{2}$/.test(input.day) ? input.day : toLocalDateString(new Date(host.context().now));
      return propose(day);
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
