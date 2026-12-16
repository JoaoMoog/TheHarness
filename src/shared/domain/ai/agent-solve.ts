import type { Snapshot } from '../snapshot';
import type { RepositoryDef, Task } from '../model';
import type { CardState } from '../tasks/cards';
import { DEFAULT_START_FROM, startBaseOf } from '../tasks/naming';
import type { BranchFrom } from '../tasks/naming';

/**
 * "Resolver com o agente" (0.81.0): uma correção pontual que o agente resolve.
 * Antes de começar, o Maestro pergunta duas coisas: de qual branch o agente
 * parte (produção, quase sempre) e se falta alguma resposta ou alguém para
 * consultar. Sem pendência, o fluxo de agentes do tipo do card começa na hora,
 * partindo da branch escolhida. Com pendência, a tarefa fica esperando, o card
 * pode ir para um estado de pendente no Azure (só com o "Aprovar", pela caixa
 * "Para aprovar") e a Sala mostra o que revisar antes de começar.
 *
 * Aqui ficam as regras puras; quem guarda e começa é `application/ai/agent-solve`.
 */

export interface SolvePending {
  /** Quem pode responder ou destravar: uma pessoa ou um time. */
  who?: string;
  /** O que falta, nas palavras da pessoa (ou as perguntas que a leitura do card achou). */
  what: string;
}

export interface AgentSolve {
  /** De onde o agente parte: produção, outro ambiente ou uma branch qualquer. */
  from: BranchFrom;
  /** Quando a pessoa respondeu às perguntas. */
  at: string;
  /** `waiting`: há pendência e o agente espera a pessoa dizer "pode começar"; `started`: o fluxo já começou. */
  status: 'waiting' | 'started';
  pending?: SolvePending;
  /** O card vai para um estado de pendente no Azure: o pedido fica em "Para aprovar". */
  card?: { from: string; to: string; requestId: string };
  /** O fluxo escolhido no modal, quando não é o do tipo do card. */
  flowId?: string;
  startedAt?: string;
}

/** O que a pessoa respondeu no modal. */
export interface SolveInput {
  from: BranchFrom;
  pending?: SolvePending;
  /** O estado de pendente para o card no Azure, quando a pessoa marcou (vai para "Para aprovar"). */
  cardState?: { from: string; to: string };
  /** Outro fluxo que não o do tipo do card. */
  flowId?: string;
}

const MAX_WHO = 80;
const MAX_WHAT = 1200;

/** Um estado do board que quer dizer "esperando": pendente, bloqueado, aguardando, impedido, em espera. */
const PENDING_STATE = /pend|bloq|block|aguard|wait|imped|espera|on hold|hold|paus/i;

/** O estado de pendente para onde o card pode ir agora, se o processo do board tiver um. */
export function pendingStateIn(moves: readonly Pick<CardState, 'name'>[]): string | undefined {
  return moves.find((state) => PENDING_STATE.test(state.name))?.name;
}

/** As perguntas que a leitura do card (pré-validação) deixou: viram a pendência sugerida. */
export function openQuestionsOf(task: Pick<Task, 'prevalidation'>): string[] {
  const run = task.prevalidation;
  if (!run || (run.status !== 'done' && run.status !== 'stale')) return [];
  return run.findings.filter((finding) => finding.section === 'questions').map((finding) => finding.text.trim()).filter(Boolean);
}

/** De onde o agente parte num repositório: o que a tarefa já usa, senão o que a pessoa escolheu ao pedir. */
export function solveBaseOf(task: Pick<Task, 'repositories' | 'solve'>, repository: Pick<RepositoryDef, 'id' | 'environmentBranches' | 'baseBranch'>): string | undefined {
  const started = task.repositories.find((entry) => entry.repositoryId === repository.id)?.from;
  if (started) return started;
  return task.solve ? startBaseOf(repository, task.solve.from) || undefined : undefined;
}

/** A escolha de branch que o modal mostra primeiro: a que a tarefa já usou, senão produção. */
export function solveFromOf(task: Pick<Task, 'solve'>): BranchFrom {
  return task.solve?.from ?? DEFAULT_START_FROM;
}

const clean = (value: string | undefined, max: number): string | undefined => {
  const text = value?.replace(/\s+\n/g, '\n').trim();
  return text ? text.slice(0, max) : undefined;
};

/** A pendência como fica guardada: sem espaços sobrando e com tamanho certo; vazia, nenhuma. */
export function cleanPending(pending: SolvePending | undefined): SolvePending | undefined {
  const what = clean(pending?.what, MAX_WHAT);
  const who = clean(pending?.who, MAX_WHO)?.replace(/\s+/g, ' ');
  if (!what && !who) return undefined;
  return { ...(who ? { who } : {}), what: what ?? '' };
}

export interface BeforeStart {
  task: Task;
  solve: AgentSolve & { status: 'waiting' };
}

/** O que revisar antes de começar: as tarefas abertas que esperam uma resposta para o agente começar. As mais antigas primeiro. */
export function beforeStart(snapshot: Pick<Snapshot, 'tasks'>, systemId: string | null = null): BeforeStart[] {
  return snapshot.tasks
    .filter((task) => task.stage !== 'done' && !task.archivedAt && task.solve?.status === 'waiting')
    .filter((task) => systemId === null || task.systemId === systemId)
    .map((task) => ({ task, solve: task.solve as AgentSolve & { status: 'waiting' } }))
    .sort((a, b) => a.solve.at.localeCompare(b.solve.at));
}

/** A frase para perguntar a quem pode responder, pronta para copiar. */
export function solveQuestionText(task: Pick<Task, 'title' | 'cardId'>, pending: SolvePending): string {
  const card = task.cardId ? `#${task.cardId} ` : '';
  const hello = pending.who ? `Oi, ${pending.who.split(' ')[0]}! ` : 'Oi! ';
  return `${hello}Antes de começar ${card}${task.title}, preciso de uma resposta:\n${pending.what}`;
}

/** A tarefa guardada com o que a pessoa respondeu. */
export function withSolve(task: Task, solve: AgentSolve): Task {
  return { ...task, solve };
}

/** Lê o que foi guardado; o que não fizer sentido some. */
export function readAgentSolve(value: unknown): AgentSolve | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const entry = value as Record<string, unknown>;
  const fromValue = entry['from'] as Record<string, unknown> | undefined;
  const from: BranchFrom | undefined =
    fromValue && typeof fromValue['branch'] === 'string' && fromValue['branch'].trim()
      ? { branch: fromValue['branch'].trim() }
      : fromValue && (fromValue['environment'] === 'prod' || fromValue['environment'] === 'hml' || fromValue['environment'] === 'dev')
        ? { environment: fromValue['environment'] }
        : undefined;
  if (!from || typeof entry['at'] !== 'string') return undefined;
  const status = entry['status'] === 'waiting' || entry['status'] === 'started' ? entry['status'] : undefined;
  if (!status) return undefined;
  const rawPending = entry['pending'] as Record<string, unknown> | undefined;
  const pending = rawPending && typeof rawPending === 'object' ? cleanPending({ who: typeof rawPending['who'] === 'string' ? rawPending['who'] : undefined, what: typeof rawPending['what'] === 'string' ? rawPending['what'] : '' }) : undefined;
  const rawCard = entry['card'] as Record<string, unknown> | undefined;
  const card =
    rawCard && typeof rawCard['to'] === 'string' && typeof rawCard['from'] === 'string' && typeof rawCard['requestId'] === 'string'
      ? { from: rawCard['from'], to: rawCard['to'], requestId: rawCard['requestId'] }
      : undefined;
  return {
    from,
    at: entry['at'],
    status,
    ...(pending ? { pending } : {}),
    ...(card ? { card } : {}),
    ...(typeof entry['flowId'] === 'string' && entry['flowId'] ? { flowId: entry['flowId'] } : {}),
    ...(typeof entry['startedAt'] === 'string' ? { startedAt: entry['startedAt'] } : {}),
  };
}
