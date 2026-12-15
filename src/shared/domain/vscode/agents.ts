import type { RepositoryDef } from '../model';
import type { Task } from '../tasks/model';

/**
 * Os agentes que a pessoa abriu no VS Code, lidos pelo Agent Host Protocol
 * (AHP) do host deste computador (`code agent host`). O Maestro mostra no
 * "Trabalhando agora" quem está em qual card, e põe no "Para aprovar" o que o
 * agente do VS Code espera para continuar (rodar um comando, mexer num
 * arquivo). Aprovar ou recusar aqui é o mesmo que clicar no VS Code; o Maestro
 * não começa nem muda trabalho nenhum lá.
 *
 * Só leitura do estado, mais a resposta a um pedido que a pessoa aprovou ou
 * recusou. Só o host deste computador: nunca um endereço de rede.
 */

export type VsCodeHostStatus = 'connected' | 'unreachable' | 'bad-version';
export type VsCodeAgentState = 'working' | 'waiting' | 'idle' | 'error';

/** Um pedido do agente do VS Code que espera a pessoa: uma ferramenta para confirmar. */
export interface VsCodePending {
  /** A chave do pedido na sessão (opaca, do host). */
  id: string;
  /** A conversa onde a resposta é despachada. */
  chat: string;
  turnId: string;
  toolCallId: string;
  /** O que o agente quer fazer, nas palavras do VS Code. */
  title: string;
  /** O nome da ferramenta (rodar no terminal, editar arquivo...). */
  tool: string;
  /** Quando o Maestro viu o pedido pela primeira vez. */
  at: string;
}

export interface VsCodeSession {
  uri: string;
  title: string;
  /** O agente (Copilot, Claude...): o nome que o host dá. */
  agent: string;
  state: VsCodeAgentState;
  /** O que ele está fazendo agora, quando o host diz. */
  activity?: string;
  /** A pasta em que ele trabalha (o caminho, sem o file://). */
  folder?: string;
  modifiedAt: string;
  /** A tarefa do Maestro ligada a esta sessão (pelo número do card ou pela branch). */
  taskId?: string;
  pending: VsCodePending[];
}

export interface VsCodeAgentsReading {
  status: VsCodeHostStatus;
  at: string;
  sessions: VsCodeSession[];
}

/** Quantas sessões o Maestro acompanha (as mais recentes): o resto fica só no VS Code. */
export const VSCODE_SESSIONS_MAX = 20;

/** O endereço do host, se for deste computador: ws:// ou wss:// em 127.0.0.1, localhost ou [::1]. */
export function localHostAddress(text: string): string | null {
  const given = text.trim();
  if (!given) return null;
  try {
    const url = new URL(given);
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return null;
    if (url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1' ? url.toString() : null;
  } catch {
    return null;
  }
}

/** O estado da sessão pelos bits que o AHP manda (`SessionStatus`). */
export function stateOfStatus(status: number): VsCodeAgentState {
  if ((status & 16) === 16) return 'waiting';
  if ((status & 8) === 8) return 'working';
  if ((status & 2) === 2) return 'error';
  return 'idle';
}

/** O texto de um campo que pode ser texto simples ou markdown. */
export const plainOf = (value: unknown): string =>
  typeof value === 'string' ? value : typeof value === 'object' && value !== null && typeof (value as { markdown?: unknown }).markdown === 'string' ? (value as { markdown: string }).markdown : '';

/** O caminho de uma pasta a partir do `file://` do host. */
export function folderOf(uri: string | undefined): string | undefined {
  if (!uri) return undefined;
  try {
    const url = new URL(uri);
    return url.protocol === 'file:' ? decodeURIComponent(url.pathname).replace(/^\/([A-Za-z]:)/, '$1') : uri;
  } catch {
    return uri;
  }
}

const words = (text: string): string => text.toLowerCase();

/**
 * A tarefa de cada sessão: o número de um card aberto no título ou no que ela
 * está fazendo, ou a branch de uma tarefa no título, na atividade ou na pasta.
 */
export function linkSessions(sessions: readonly VsCodeSession[], tasks: readonly Task[], repositories: readonly RepositoryDef[]): VsCodeSession[] {
  const open = tasks.filter((task) => task.stage !== 'done');
  const byCard = new Map(open.filter((task) => task.cardId !== undefined).map((task) => [task.cardId!, task]));
  const branches = open.flatMap((task) => task.repositories.filter((each) => each.branch && repositories.some((repo) => repo.id === each.repositoryId)).map((each) => ({ task, branch: words(each.branch) })));
  return sessions.map((session) => {
    const text = `${session.title} ${session.activity ?? ''} ${session.folder ?? ''}`;
    const cards = [...text.matchAll(/(?:^|[^\d])(\d{3,7})(?!\d)/g)].map((match) => Number(match[1]));
    const card = cards.map((number) => byCard.get(number)).find(Boolean);
    const haystack = words(text);
    const branch = card ? undefined : branches.find((each) => each.branch.length >= 4 && haystack.includes(each.branch));
    const task = card ?? branch?.task;
    const { taskId: _old, ...rest } = session;
    return task ? { ...rest, taskId: task.id } : rest;
  });
}

/** Os pedidos que esperam a pessoa, com a sessão de cada um, os mais novos primeiro. */
export function pendingOf(reading: VsCodeAgentsReading | undefined): Array<{ session: VsCodeSession; pending: VsCodePending }> {
  if (!reading || reading.status !== 'connected') return [];
  return reading.sessions.flatMap((session) => session.pending.map((pending) => ({ session, pending }))).sort((a, b) => b.pending.at.localeCompare(a.pending.at));
}

/** As sessões que valem mostrar no "Trabalhando agora": trabalhando ou esperando, e as paradas ligadas a uma tarefa. */
export function liveSessions(reading: VsCodeAgentsReading | undefined): VsCodeSession[] {
  if (!reading || reading.status !== 'connected') return [];
  return reading.sessions.filter((session) => session.state === 'working' || session.state === 'waiting' || session.taskId !== undefined);
}
