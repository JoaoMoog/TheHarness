import type { Snapshot } from '../snapshot';
import type { Settings, Variable } from '../model';
import { agentModelOf, modelSpec } from '../ai/agent-models';
import type { InboxItem } from './model';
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
  /** A conversa é de grupo (não de duas pessoas): dela nunca sai pedido. */
  group?: boolean;
  /** O endereço da conversa no Teams. */
  chatUrl?: string;
  /** Quem escreveu. */
  from: string;
  text: string;
  /** Quando foi escrita (ISO). */
  at: string;
  /** A mensagem que ela cita (Responder, no Teams), quando cita uma. */
  replyTo?: string;
  /** Os prints colados na mensagem (ideia 3): o endereço de cada um no Graph, para baixar. */
  images?: string[];
  /** Os arquivos anexados (17/12): PDF, planilha... o nome e onde está (OneDrive/SharePoint de quem mandou). */
  files?: TeamsFile[];
}

/** Um arquivo anexado numa mensagem do Teams: fica no OneDrive/SharePoint de quem mandou. */
export interface TeamsFile {
  name: string;
  url: string;
}

/** Algumas mensagens seguidas da mesma pessoa, na mesma conversa: um pedido só. */
export interface TeamsBatch {
  /** De onde veio: das conversas do Teams (o padrão) ou de um e-mail do Outlook (18/12). */
  source?: 'email';
  chatId: string;
  chatName: string;
  chatUrl?: string;
  from: string;
  text: string;
  /** Quando chegou a última delas. */
  at: string;
  messageIds: string[];
  /** Os prints das mensagens (até `TEAMS_IMAGES_MAX`), para irem com o pedido. */
  images?: string[];
  /** Os arquivos anexados às mensagens (até `TEAMS_FILES_MAX`), para irem com o pedido e para o card. */
  files?: TeamsFile[];
}

/** Quantos prints de um pedido são guardados. */
export const TEAMS_IMAGES_MAX = 3;
/** Quantos arquivos anexados de um pedido são guardados. */
export const TEAMS_FILES_MAX = 10;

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
  // Um print (ou um arquivo) sozinho conta junto do texto da mesma pessoa, antes ou depois dele.
  const sorted = [...messages].filter((message) => message.text.trim() || (message.images?.length ?? 0) > 0 || (message.files?.length ?? 0) > 0).sort((a, b) => a.at.localeCompare(b.at));
  const withImages = (batch: TeamsBatch, images: readonly string[] | undefined, files?: readonly TeamsFile[]): void => {
    if (images && images.length > 0) batch.images = [...new Set([...(batch.images ?? []), ...images])].slice(0, TEAMS_IMAGES_MAX);
    if (files && files.length > 0) {
      const known = new Set((batch.files ?? []).map((file) => file.url));
      batch.files = [...(batch.files ?? []), ...files.filter((file) => !known.has(file.url))].slice(0, TEAMS_FILES_MAX);
    }
  };
  const open = new Map<string, TeamsBatch>();
  const batches: TeamsBatch[] = [];
  for (const message of sorted) {
    const last = open.get(message.chatId);
    const close = last && last.from === message.from && Date.parse(message.at) - Date.parse(last.at) <= gapMs;
    if (close) {
      if (message.text.trim()) last.text = (last.text ? `${last.text}\n${message.text.trim()}` : message.text.trim()).slice(0, MAX_TEXT);
      last.at = message.at;
      last.messageIds.push(message.id);
      withImages(last, message.images, message.files);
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
    withImages(batch, message.images, message.files);
    open.set(message.chatId, batch);
    batches.push(batch);
  }
  // Só print, sem nenhum texto da pessoa: não dá para saber o que ela quer.
  return batches.filter((batch) => batch.text);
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
  'verificar', 'conferir', 'olhar', 'consertar', 'arrumar', 'implementar', 'investigar', 'analisar', 'atualizar', 'remover', 'exportar', 'importar',
];

/**
 * A conversa solta do chat, em frases (já sem acento e em minúsculas): saudação,
 * cortesia e o "chamado" para conversar ("pode falar?", "tem um minuto?"), que
 * vem antes do pedido de verdade. Uma frase feita só disso não pede trabalho.
 */
const GREETINGS = ['oi', 'ola', 'opa', 'oie', 'ei', 'hey', 'hi', 'hello', 'fala', 'e ai', 'eai', 'salve', 'bom dia', 'boa tarde', 'boa noite', 'bom diaa'];
const SMALL_TALK = [
  ...GREETINGS,
  // como vai
  'tudo bem', 'tudo bom', 'tudo certo', 'tudo joia', 'tudo tranquilo', 'tudo otimo', 'td bem', 'tdb', 'como vai', 'como voce esta', 'como vc esta', 'como esta',
  'como estao', 'como vao', 'como foi', 'como foi o fim de semana', 'estou bem', 'to bem', 'bem', 'tranquilo', 'suave', 'firmeza', 'de boa', 'na paz', 'que bom', 'sumido', 'sumida',
  // cortesia e resposta curta
  'ok', 'okay', 'oks', 'blz', 'beleza', 'show', 'top', 'perfeito', 'otimo', 'otima', 'combinado', 'certo', 'certinho', 'entendi', 'entendido', 'fechado', 'fechou',
  'sim', 'nao', 'claro', 'boa', 'legal', 'massa', 'maravilha', 'obrigado', 'obrigada', 'brigado', 'brigada', 'muito obrigado', 'muito obrigada', 'valeu', 'vlw', 'grato', 'grata',
  'agradeco', 'pela ajuda', 'pela forca', 'pelo apoio', 'pela atencao', 'pelo retorno', 'pela paciencia', 'de nada', 'imagina', 'por nada', 'disponha', 'tmj', 'falou', 'flw', 'abraco', 'abracos', 'abs', 'bjs', 'beijos', 'ate mais', 'ate logo', 'ate amanha',
  'ate segunda', 'bom fim de semana', 'bom almoco', 'bom descanso', 'bom trabalho', 'boa semana', 'feliz natal', 'feliz ano novo', 'boas festas', 'parabens',
  // o chamado para conversar: o pedido vem depois, numa outra mensagem
  'pode falar', 'podemos falar', 'consegue falar', 'da pra falar', 'tem um minuto', 'tem um minutinho', 'tem um tempinho', 'um minuto', 'um minutinho',
  'ta ai', 'esta ai', 'ta por ai', 'esta por ai', 'ta on', 'esta online', 'alguem ai', 'posso te ligar', 'posso ligar', 'me liga', 'me chama', 'te chamei',
  'me ajuda', 'me ajudar', 'uma coisa', 'uma coisinha', 'uma ajuda', 'uma ajudinha', 'uma duvida', 'uma pergunta', 'tenho uma duvida',
];
/** Palavras que só ligam as de cima ("e você?", "pode me ajudar com uma coisa?"): sozinhas, não dizem nada. */
const FILLER = new Set([
  'e', 'ai', 'ae', 'voce', 'vc', 'ce', 'tu', 'contigo', 'por', 'aqui', 'entao', 'so', 'mesmo', 'ne', 'tambem', 'td', 'tudo', 'pode', 'consegue', 'poderia', 'podia',
  'preciso', 'precisava', 'tenho', 'queria', 'posso', 'te', 'me', 'com', 'de', 'numa', 'num', 'em', 'agora', 'hoje', 'rapidinho', 'rapido', 'ja', 'la', 'pessoal', 'galera', 'ontem', 'novamente',
  'gente', 'time', 'amigo', 'amiga', 'querido', 'querida', 'prezado', 'prezada', 'meu', 'minha', 'caro', 'cara', 'mano', 'pedir', 'perguntar', 'falar', 'muito', 'pra', 'para', 'voces',
]);
const PHRASES = [...new Set(SMALL_TALK)].map((phrase) => phrase.split(' ')).sort((a, b) => b.length - a.length);
const GREETING_WORDS = new Set(GREETINGS);
const LAUGH = /^(k{2,}|(ha){2,}h?|(he){2,}h?|(rs)+|hehe)$/;

/** Uma frase feita só de conversa solta: "oi João", "tudo bem com você?", "pode falar?", "valeu!", "👍". */
function isSmallTalkSentence(sentence: string): boolean {
  const words = plainWords(sentence);
  let matched = false;
  let greeted = false;
  let unknown = 0;
  for (let at = 0; at < words.length; ) {
    const phrase = PHRASES.find((each) => each.every((word, index) => words[at + index] === word));
    if (phrase) {
      matched = true;
      if (GREETING_WORDS.has(phrase.join(' '))) greeted = true;
      at += phrase.length;
      continue;
    }
    const word = words[at]!;
    if (LAUGH.test(word)) matched = true;
    else if (!FILLER.has(word)) unknown++;
    at++;
  }
  if (words.length === 0) return true;
  // Depois de uma saudação, uma palavra a mais costuma ser o nome de quem recebe ("oi João").
  return matched && (unknown === 0 || (greeted && unknown === 1 && words.length <= 6));
}

/**
 * O que sobra de uma mensagem sem a conversa solta: "Oi, tudo bem? A 2ª via
 * está com erro" vira "A 2ª via está com erro". Vazio quando a mensagem é só
 * conversa ("oi, tudo bem?", "bom dia!", "pode falar?"): aí ela não vira pedido
 * e nem é lida pela IA. O pedido que chega depois, numa outra mensagem, é lido
 * sozinho, então ele não se perde por causa do "oi".
 */
export function withoutSmallTalk(text: string): string {
  return text
    .split(/(?<=[.!?;:,\n])/)
    .filter((sentence) => !isSmallTalkSentence(sentence))
    .join('')
    .replace(/^[\s.!?;:,]+/, '')
    .trim();
}

/**
 * Só conversa: saudação, cortesia, "pode falar?". Ou tão pouco depois disso
 * ("e aí?", "viu?", "acabou?") que não dá para saber o trabalho, sem nenhuma
 * palavra de quem pede.
 */
export const isSmallTalk = (text: string): boolean => {
  const rest = withoutSmallTalk(text);
  return rest === '' || (plainWords(rest).length < 3 && !looksLikeRequest(rest));
};

/**
 * Sem a IA (não conectada, ou os créditos do dia acabaram): só passa o que tem
 * cara de pedido, para a Caixa de entrada não encher de "oi, tudo bem?", "ok" e
 * "valeu". Uma pergunta sozinha não basta ("como foi o fim de semana?"): precisa
 * de uma palavra de quem pede trabalho.
 */
export function looksLikeRequest(text: string): boolean {
  const words = plainWords(withoutSmallTalk(text)).join(' ');
  if (!words) return false;
  const padded = ` ${words} `;
  return ASKING.some((word) => padded.includes(` ${word} `));
}

/**
 * Tira de "Minhas tarefas" (e de "Para aprovar") os pedidos do Teams que são só
 * conversa: os que entraram antes deste filtro. O que a IA está lendo agora
 * fica. Devolve o mesmo snapshot quando não há nada a tirar.
 */
export function withoutChatter<T extends Pick<Snapshot, 'inbox'>>(snapshot: T): T {
  const inbox = snapshot.inbox.filter((item) => (item.source !== 'teams' && item.source !== 'email') || item.auto?.step === 'organizing' || !isSmallTalk(item.text));
  return inbox.length === snapshot.inbox.length ? snapshot : { ...snapshot, inbox };
}

/** O pedido que entra na Caixa de entrada, a partir de algumas mensagens. */
export function inboxInputOf(batch: TeamsBatch): Omit<InboxItem, 'id' | 'receivedAt'> & { receivedAt: string } {
  return {
    text: batch.text,
    from: batch.from,
    source: batch.source ?? 'teams',
    receivedAt: batch.at,
    messageIds: batch.messageIds,
    // O e-mail não leva o id da conversa: a conversa com o Maestro só responde no Teams.
    chat: { name: batch.chatName, ...(batch.source === 'email' ? {} : { id: batch.chatId }), ...(batch.chatUrl ? { url: batch.chatUrl } : {}) },
  };
}

/**
 * O modelo do agente que lê as mensagens: o de MODELO_BASICO; senão o do
 * organizador (o escolhido na tela Agentes, ou o mais barato da lista do
 * Copilot); sem lista ainda, "auto": o Copilot escolhe sozinho, o que já
 * sai mais barato.
 */
export function basicModel(snapshot: AiChoiceInput & { variables: readonly Variable[]; settings?: Pick<Settings, 'agentModels' | 'modelCatalogs'> & Partial<Pick<Settings, 'agentLevels'>> }): string {
  const chosen = variableValue(snapshot.variables, 'MODELO_BASICO')?.trim();
  if (chosen && chosen !== 'basico') return chosen;
  const organizer = agentModelOf(snapshot.settings, 'copilot', 'organizer');
  return organizer ? modelSpec(organizer.choice) : 'auto';
}
