import type { Snapshot } from '../snapshot';
import type { Settings, Variable } from '../model';
import { agentModelOf, modelSpec } from '../ai/agent-models';
import type { InboxItem } from './model';
import { aiTarget } from '../ai/ai-provider';
import type { AiChoiceInput } from '../ai/ai-provider';
import { variableValue } from '../connections/variables';
import { plainWords } from './naming';

/**
 * As mensagens que chegam pelo Teams: como elas viram pedidos. Nada aqui fala
 * com o Teams nem com a IA; são regras, então a mesma lista de mensagens sempre
 * dá os mesmos pedidos.
 *
 * Só conversas (de duas pessoas ou de um grupo) entram. O chat de reunião fica
 * de fora, e o que a própria pessoa escreveu também: o que interessa é o que
 * pedem a ela.
 */

/** Uma mensagem do Teams, do jeito que o app a guarda por um instante: o texto já sem HTML. */
export interface TeamsMessage {
  id: string;
  chatId: string;
  /** O nome da conversa: o tópico do grupo, ou o nome de quem conversa com a pessoa. */
  chatName: string;
  /** O endereço da conversa no Teams. */
  chatUrl?: string;
  /** Quem escreveu. */
  from: string;
  text: string;
  /** Quando foi escrita (ISO). */
  at: string;
  /** A mensagem que ela cita (Responder, no Teams), quando cita uma. */
  replyTo?: string;
}

/** Algumas mensagens seguidas da mesma pessoa, na mesma conversa: um pedido só. */
export interface TeamsBatch {
  chatId: string;
  chatName: string;
  chatUrl?: string;
  from: string;
  text: string;
  /** Quando chegou a última delas. */
  at: string;
  messageIds: string[];
}

/** Mensagens da mesma pessoa com menos que isto entre uma e outra são lidas juntas: um pedido costuma vir em várias linhas. */
export const TEAMS_GROUP_GAP_MS = 5 * 60_000;
/** Na primeira leitura depois de conectar, o app olha para trás só até aqui: o que é antigo já foi visto. */
export const TEAMS_FIRST_LOOK_MS = 60 * 60_000;
/** Um texto maior que isso já basta para entender um pedido. */
const MAX_TEXT = 4000;

/**
 * Junta as mensagens em pedidos: a mesma pessoa, na mesma conversa, uma logo
 * depois da outra. Os mais antigos primeiro.
 */
export function batchMessages(messages: readonly TeamsMessage[], gapMs = TEAMS_GROUP_GAP_MS): TeamsBatch[] {
  const sorted = [...messages].filter((message) => message.text.trim()).sort((a, b) => a.at.localeCompare(b.at));
  const open = new Map<string, TeamsBatch>();
  const batches: TeamsBatch[] = [];
  for (const message of sorted) {
    const last = open.get(message.chatId);
    const close = last && last.from === message.from && Date.parse(message.at) - Date.parse(last.at) <= gapMs;
    if (close) {
      last.text = `${last.text}\n${message.text.trim()}`.slice(0, MAX_TEXT);
      last.at = message.at;
      last.messageIds.push(message.id);
      continue;
    }
    const batch: TeamsBatch = {
      chatId: message.chatId,
      chatName: message.chatName,
      ...(message.chatUrl ? { chatUrl: message.chatUrl } : {}),
      from: message.from,
      text: message.text.trim().slice(0, MAX_TEXT),
      at: message.at,
      messageIds: [message.id],
    };
    open.set(message.chatId, batch);
    batches.push(batch);
  }
  return batches;
}

/** As mensagens que o app já registrou (num pedido, numa tarefa ou numa pendência): a mesma nunca entra duas vezes. */
export function seenMessageIds(snapshot: Pick<Snapshot, 'inbox' | 'tasks' | 'pending'>): Set<string> {
  return new Set([
    ...snapshot.inbox.flatMap((item) => item.messageIds ?? []),
    ...snapshot.tasks.flatMap((task) => task.origin?.request.messageIds ?? []),
    ...snapshot.pending.flatMap((item) => item.messageIds ?? []),
  ]);
}

/** Palavras que, numa mensagem curta de chat, quase sempre querem dizer que alguém está pedindo algo. */
const ASKING = [
  'pode', 'poderia', 'podia', 'consegue', 'conseguiria', 'preciso', 'precisamos', 'precisa', 'favor', 'por favor', 'urgente',
  'erro', 'bug', 'quebrou', 'quebrado', 'parou', 'nao funciona', 'nao esta funcionando', 'falha', 'falhando', 'problema',
  'ajustar', 'ajuste', 'corrigir', 'mudar', 'alterar', 'incluir', 'criar', 'adicionar', 'subir', 'liberar', 'ver isso', 'dar uma olhada',
];
/** O que não pede nada, sozinho numa mensagem. */
const CHATTER = new Set(['ok', 'okay', 'blz', 'beleza', 'obrigado', 'obrigada', 'valeu', 'vlw', 'top', 'show', 'combinado', 'certo', 'sim', 'nao', 'bom dia', 'boa tarde', 'boa noite', 'kkk', 'haha']);

/**
 * Sem a IA (não conectada, ou os créditos do dia acabaram): só passa o que tem
 * cara de pedido, para a Caixa de entrada não encher de "ok" e "valeu".
 */
export function looksLikeRequest(text: string): boolean {
  const words = plainWords(text).join(' ');
  if (!words || CHATTER.has(words)) return false;
  if (text.includes('?') && words.split(' ').length >= 3) return true;
  const padded = ` ${words} `;
  return ASKING.some((word) => padded.includes(` ${word} `));
}

/** O pedido que entra na Caixa de entrada, a partir de algumas mensagens. */
export function inboxInputOf(batch: TeamsBatch): Omit<InboxItem, 'id' | 'receivedAt'> & { receivedAt: string } {
  return {
    text: batch.text,
    from: batch.from,
    source: 'teams',
    receivedAt: batch.at,
    messageIds: batch.messageIds,
    chat: { name: batch.chatName, ...(batch.chatUrl ? { url: batch.chatUrl } : {}) },
  };
}

/** O modelo mais barato do Bedrock, na mesma região (o prefixo "us.", "eu."...) do modelo principal. */
const BEDROCK_BASIC = 'anthropic.claude-haiku-5-5';

/**
 * O modelo do agente que lê as mensagens: o de MODELO_BASICO; senão o do
 * organizador (o escolhido na tela Agentes, ou o mais barato da lista do
 * provedor); sem lista ainda, o mais barato que o app conhece. O Copilot sem
 * lista escolhe sozinho ("auto"), o que já sai mais barato.
 */
export function basicModel(snapshot: AiChoiceInput & { variables: readonly Variable[]; settings?: Pick<Settings, 'agentModels' | 'modelCatalogs'> }): string {
  const chosen = variableValue(snapshot.variables, 'MODELO_BASICO')?.trim();
  if (chosen && chosen !== 'basico') return chosen;
  const organizer = agentModelOf(snapshot.settings, aiTarget(snapshot), 'organizer');
  if (organizer) return modelSpec(organizer.choice);
  if (aiTarget(snapshot) !== 'bedrock') return 'auto';
  const main = variableValue(snapshot.variables, 'BEDROCK_MODELO') ?? '';
  const region = /^([a-z]{2,4})\.anthropic\./.exec(main)?.[1];
  return region ? `${region}.${BEDROCK_BASIC}` : BEDROCK_BASIC;
}
