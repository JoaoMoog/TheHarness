import type { Snapshot } from '../snapshot';
import type { Settings, Task } from '../model';
import { canAfford, runCeiling } from '../tasks/auto';

/**
 * Os agentes automáticos: o que o app faz sozinho, sem esperar um clique, e o
 * que só prepara para a pessoa decidir. Cada um tem um modo, escolhido na tela
 * Agentes:
 *
 * - `fazer`: faz e conta o que fez (na tarefa, no histórico). Só quando a
 *   pessoa escolheu: nada que escreve fora do app vem assim (`domain/control/consent`);
 * - `propor`: prepara tudo e deixa um botão para a pessoa confirmar;
 * - `desligado`: fica como antes, só no clique.
 *
 * Nada aqui aprova ou junta um pull request, sobe para produção ou responde
 * por alguém no card: isso continua sendo da pessoa.
 */

export type AutoAgentId =
  /** Um card de bug: reproduz pelo código e deixa a correção num pull request rascunho. */
  | 'bug'
  /** Uma pipeline que quebrou por instabilidade ou infraestrutura roda de novo, uma vez. */
  | 'flaky'
  /** Os comentários dos revisores no pull request da tarefa: ajusta o código e responde. */
  | 'prReplies'
  /** Os comentários no card: respostas viram critérios, pedidos viram pendências, perguntas ganham rascunho. */
  | 'cardMessages'
  /** A branch da tarefa fica em dia com a dev, e a IA resolve o conflito quando há um. */
  | 'branchSync'
  /** Chegou em homologação: o roteiro de teste é escrito (e anexado ao card). */
  | 'testPlan'
  /** A Subida para produção sugerida: as tarefas aprovadas, a melhor hora e o risco. */
  | 'releasePlan'
  /** "Onde parei" escrito pela IA quando a pessoa troca de tarefa. */
  | 'stoppedNote'
  /** "Enviar alterações" grava o que estava sem commit, com a mensagem escrita pela IA. */
  | 'commitMessage'
  /** Um hotfix que não voltou para a dev ganha o pull request de volta sozinho. */
  | 'driftBack';

export type AutoMode = 'fazer' | 'propor' | 'desligado';

/** Os modos que cada agente oferece, e o que vale quando a pessoa não escolheu. */
export const AUTO_AGENTS: Readonly<Record<AutoAgentId, { modes: readonly AutoMode[]; default: AutoMode }>> = {
  // Desde a 0.44.0, nada que escreve fora do app vem em "fazer": tudo pede aprovação (`domain/control/consent`).
  bug: { modes: ['fazer', 'propor', 'desligado'], default: 'propor' },
  flaky: { modes: ['fazer', 'propor', 'desligado'], default: 'propor' },
  prReplies: { modes: ['fazer', 'propor', 'desligado'], default: 'propor' },
  cardMessages: { modes: ['fazer', 'propor', 'desligado'], default: 'propor' },
  branchSync: { modes: ['fazer', 'propor', 'desligado'], default: 'propor' },
  testPlan: { modes: ['fazer', 'propor', 'desligado'], default: 'propor' },
  releasePlan: { modes: ['propor', 'desligado'], default: 'propor' },
  stoppedNote: { modes: ['fazer', 'desligado'], default: 'fazer' },
  commitMessage: { modes: ['fazer', 'desligado'], default: 'fazer' },
  driftBack: { modes: ['fazer', 'propor'], default: 'propor' },
};

/** A ordem em que a tela mostra os agentes: a do caminho de uma tarefa. */
export const AUTO_AGENT_ORDER: readonly AutoAgentId[] = [
  'bug',
  'cardMessages',
  'stoppedNote',
  'branchSync',
  'commitMessage',
  'prReplies',
  'flaky',
  'testPlan',
  'releasePlan',
  'driftBack',
];

/** Os modos escolhidos na tela Agentes. Ausente: vale o padrão de cada um. */
export type AutoModes = Partial<Record<AutoAgentId, AutoMode>>;

/** O modo de um agente agora: o escolhido, quando ele existe para esse agente; senão, o padrão. */
export function autoModeOf(settings: Pick<Settings, 'agents'> | undefined, id: AutoAgentId): AutoMode {
  const chosen = settings?.agents?.[id];
  const agent = AUTO_AGENTS[id];
  return chosen && agent.modes.includes(chosen) ? chosen : agent.default;
}

/** Lê os modos de um arquivo de dados: o que não é um agente ou um modo dele fica de fora. */
export function readAutoModes(value: unknown): AutoModes {
  if (!value || typeof value !== 'object') return {};
  const out: AutoModes = {};
  for (const [id, mode] of Object.entries(value as Record<string, unknown>)) {
    const agent = AUTO_AGENTS[id as AutoAgentId];
    if (agent && typeof mode === 'string' && agent.modes.includes(mode as AutoMode)) out[id as AutoAgentId] = mode as AutoMode;
  }
  return out;
}

/* ------------------------------------------------------------- o bug */

const BUG_TYPES = /\b(bug|defeito|defect|incident|incidente|issue|problema)\b/i;
const BUG_WORDS = /\b(bug|erro|errado|falha|falhando|quebr\w*|n[ãa]o funciona|n[ãa]o est[áa] funcionando|n[ãa]o aparece|n[ãa]o carrega|n[ãa]o salva|exce[çc][ãa]o|exception|crash|travando|trava)\b/i;

/** Uma tarefa que conta um problema: o card é do tipo Bug, ou o pedido fala de algo que não funciona. */
export function looksLikeBug(task: Pick<Task, 'title' | 'summary' | 'card'>): boolean {
  if (task.card?.type && BUG_TYPES.test(task.card.type)) return true;
  return BUG_WORDS.test(`${task.title}\n${task.summary}`);
}

/** Por que o agente de bug não segue numa tarefa agora. `undefined`: pode seguir. */
export type BugStep = 'reproduce' | 'fix';

/**
 * O próximo passo do agente de bug numa tarefa, ou nada. Ele só pega uma
 * tarefa que ninguém começou (ainda "A fazer"), depois da pré-validação, e
 * nunca faz duas vezes o que já foi feito, sozinho ou pelo botão.
 */
export function nextBugStep(task: Task, mode: AutoMode): BugStep | undefined {
  if (mode === 'desligado' || task.stage !== 'todo' || !looksLikeBug(task)) return undefined;
  // Um fluxo de agentes já cuida desta tarefa ("Deixar os agentes fazerem"): o agente de bug não entra junto.
  if (task.flowRun?.status === 'running' || task.flowRun?.status === 'waiting') return undefined;
  const read = task.prevalidation;
  if (!read || (read.status !== 'done' && read.status !== 'stale')) return undefined;
  // O fluxo parou quando o app fechou: retomar o fluxo refaz o passo dele (`domain/ai/resume`).
  if (task.flowRun?.status === 'failed' && task.flowRun.interruptedAt) return undefined;
  const seen = task.reproduction;
  if (!seen) return task.autopilot?.reproducedAt ? undefined : 'reproduce';
  // O app fechou no meio da validação: ela volta para a fila uma vez só.
  if (seen.status === 'interrupted') return task.resume?.auto?.reproduction ? undefined : 'reproduce';
  if (mode !== 'fazer' || seen.status !== 'done' || seen.verdict !== 'reproduced') return undefined;
  // A correção que o próprio agente de bug começou e o app interrompeu: volta uma vez só.
  if (task.fix?.status === 'interrupted' && task.fix.auto && task.fix.draft) return task.resume?.auto?.fix ? undefined : 'fix';
  if (task.fix || task.autopilot?.fixedAt) return undefined;
  return 'fix';
}

/* ------------------------------------------------------- o roteiro de teste */

/** Chegou em homologação e ainda não tem roteiro: o especialista em teste escreve. */
export function needsTestPlan(task: Task, mode: AutoMode): boolean {
  if (mode === 'desligado') return false;
  const inHomologation = task.promotions.hml.status === 'live' || task.stage === 'homologation';
  // O app fechou no meio do roteiro: ele volta para a fila uma vez só (`domain/ai/resume`).
  if (task.testPlan?.status === 'interrupted') return inHomologation && !task.resume?.auto?.testPlan && !(task.flowRun?.status === 'failed' && task.flowRun.interruptedAt);
  if (task.autopilot?.testPlanAt) return false;
  if (task.testPlan) return false;
  return inHomologation;
}

/** Com o modo `fazer`, um roteiro pronto que ainda não foi anexado vai para o card, uma vez. */
export function needsTestPlanAttached(task: Task, mode: AutoMode): boolean {
  return mode === 'fazer' && task.cardId !== undefined && task.testPlan?.status === 'done' && !task.testPlan.attached && !task.autopilot?.attachedAt && Boolean(task.testPlan.cases?.length);
}

/* --------------------------------------------------------- o orçamento */

/** O Automático pode bancar mais um trabalho de agente hoje: o teto de um trabalho inteiro cabe no que sobra. */
export const autopilotCanSpend = (snapshot: Pick<Snapshot, 'variables' | 'aiUsage'>, now: Date): boolean => canAfford(snapshot, runCeiling(snapshot), now);
