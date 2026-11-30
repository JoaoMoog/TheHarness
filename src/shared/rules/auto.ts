import type { Snapshot } from '../api';
import type { InboxItem, PrevalidationWait, Task } from '../domain';
import { t } from '../textos';
import { automaticUsedToday } from './usage';
import { variableValue } from './variables';
import { aiTarget } from './ai-provider';

/**
 * As regras do Automático, a parte do app que transforma o que chega em
 * tarefas sem nenhum clique: quando ele pode gastar, o que impede que o código
 * de uma tarefa seja lido, e quando o que ele fez ainda pode ser desfeito.
 * Regras simples, testadas sozinhas.
 */

/** O que o Automático pode gastar num dia quando ninguém disse outra coisa (COPILOT_LIMITE_DIA). */
export const DEFAULT_DAILY_CREDITS = 100;
/** O máximo que uma pré-validação pode gastar quando ninguém disse outra coisa (COPILOT_LIMITE_CREDITOS). */
export const DEFAULT_RUN_CREDITS = 50;
/** O máximo que a leitura de um pedido pode gastar: o teto mais baixo do motor. */
export const ORGANIZE_CREDITS = 30;

const numberOf = (snapshot: Pick<Snapshot, 'variables'>, name: string, fallback: number): number => {
  const value = Number(variableValue(snapshot.variables, name));
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

/** O orçamento de hoje: o limite, o que foi gasto e o que sobra. */
export function automaticBudget(snapshot: Pick<Snapshot, 'variables' | 'aiUsage'>, now: Date): { limit: number; used: number; left: number } {
  const limit = numberOf(snapshot, 'COPILOT_LIMITE_DIA', DEFAULT_DAILY_CREDITS);
  const used = automaticUsedToday(snapshot.aiUsage, now);
  return { limit, used, left: Math.max(0, limit - used) };
}

/** O máximo que uma pré-validação pode gastar: o que é reservado do orçamento do dia antes de ela começar. */
export const runCeiling = (snapshot: Pick<Snapshot, 'variables'>): number => numberOf(snapshot, 'COPILOT_LIMITE_CREDITOS', DEFAULT_RUN_CREDITS);

/** Se o Automático pode bancar este passo agora: o teto inteiro precisa caber no que sobra hoje. */
export const canAfford = (snapshot: Pick<Snapshot, 'variables' | 'aiUsage'>, ceiling: number, now: Date): boolean =>
  automaticBudget(snapshot, now).left >= ceiling;

/**
 * O que impede que o código de uma tarefa seja lido, na ordem em que a pessoa
 * resolveria: qual é o sistema, se a IA pode ler esse sistema, se o código dele
 * está neste computador. `undefined` quando nada impede.
 */
export function prevalidationBlocker(snapshot: Pick<Snapshot, 'systems' | 'repositories'>, systemId: string | undefined): PrevalidationWait | undefined {
  const system = snapshot.systems.find((candidate) => candidate.id === systemId);
  if (!system) return 'system';
  if (!system.aiAllowed) return 'not-allowed';
  const cloned = snapshot.repositories.some((repository) => system.repositoryIds.includes(repository.id) && repository.localPath);
  return cloned ? undefined : 'no-code';
}

/** Os repositórios de um sistema cujo código está neste computador: o que uma pré-validação leria. */
export function readableRepositories(snapshot: Pick<Snapshot, 'systems' | 'repositories'>, systemId: string | undefined): string[] {
  const system = snapshot.systems.find((candidate) => candidate.id === systemId);
  if (!system) return [];
  return snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id) && repository.localPath).map((repository) => repository.name);
}

/**
 * A conexão com a IA em uso (o Copilot ou o Bedrock) tem um problema que a pessoa está resolvendo (ou está
 * sendo conectada de novo): o Automático espera em vez de escrever tarefas com
 * as regras simples, para que elas sejam escritas pela IA quando ela voltar.
 */
export function aiPaused(snapshot: Pick<Snapshot, 'connections' | 'variables'>): boolean {
  const id = aiTarget(snapshot);
  const ai = snapshot.connections.find((connection) => connection.id === id);
  return ai?.status === 'attention' || ai?.status === 'connecting';
}

/** Por que o código não pode ser lido, em palavras simples; `null` quando pode. */
export function blockerText(wait: PrevalidationWait | undefined): string | null {
  return wait ? t.auto.waiting[wait] : null;
}

/**
 * Se uma tarefa que o app fez a partir de um pedido ainda pode voltar para a
 * Caixa de entrada como se nada tivesse acontecido: ninguém a começou, ela não
 * tem card, nada foi registrado nela, e ninguém julgou o que a IA achou.
 */
export function canUndo(snapshot: Pick<Snapshot, 'pending'>, task: Task): boolean {
  if (!task.origin) return false;
  if (task.stage !== 'todo' || task.card || task.cardId !== undefined) return false;
  if (snapshot.pending.some((item) => item.taskId === task.id)) return false;
  return !task.prevalidation?.findings.some((finding) => finding.verdict);
}

/** Um pedido que espera pela pessoa, não pelo app: nada está sendo feito com ele. */
export const waitsForPerson = (item: InboxItem): boolean => item.auto?.step !== 'queued' && item.auto?.step !== 'organizing';
