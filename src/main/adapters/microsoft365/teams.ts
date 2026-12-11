import type { TeamsMessage } from '@shared/domain/tasks/teams';
import { ConnectError } from '@shared/application/ports';
import type { TeamsService } from '@shared/application/ports';
import { accountOf, claimsOf, createGraphLogin, grantedScopes } from './graph-login';
import type { GraphLoginOptions, TokenAnswer } from './graph-login';

/**
 * As conversas do Teams da pessoa, só lidas, pelo Microsoft Graph: o que
 * outras pessoas escreveram para ela, para os pedidos chegarem sozinhos ao
 * Maestro.
 *
 * O login é o mesmo do calendário (`graph-login`), com o aplicativo do Entra ID
 * da variável M365_CLIENT_ID, mas guardado à parte. A permissão que importa é a
 * delegada Chat.Read: o app lê só as conversas de que a própria pessoa
 * participa, nunca as dos outros. Canais e chats de reunião ficam de fora.
 *
 * O Graph só avisa um programa por um endereço público na internet; um app de
 * computador não tem um. Por isso o app pergunta a cada minuto: primeiro as
 * conversas que mudaram (uma chamada só), depois as mensagens novas só delas.
 * Nada do que as mensagens dizem vai para o diagnóstico.
 */

/** Qualquer uma destas deixa o app ler as mensagens das conversas da pessoa. */
const CHAT_SCOPE = /^Chat\.(Read|ReadWrite)(\.All)?$/i;
/** O Graph entrega as conversas de 50 em 50; isto já cobre um dia cheio de conversas. */
const MAX_CHAT_PAGES = 3;
/** As conversas com mensagem nova lidas numa vez; o resto fica para a próxima leitura. */
const MAX_CHATS = 25;

export type TeamsOptions = GraphLoginOptions;

interface GraphFrom {
  user?: { id?: string; displayName?: string | null } | null;
  application?: unknown;
}

interface GraphChatMessage {
  id?: string;
  createdDateTime?: string;
  deletedDateTime?: string | null;
  messageType?: string;
  from?: GraphFrom | null;
  body?: { contentType?: string; content?: string | null };
}

interface GraphChat {
  id?: string;
  topic?: string | null;
  chatType?: string;
  webUrl?: string | null;
  lastMessagePreview?: { createdDateTime?: string; from?: GraphFrom | null } | null;
}

type Page<T> = { value?: T[]; '@odata.nextLink'?: string };

/** Se o login deixa o app ler as conversas. Desconhecido (nada dito) conta como sim: se não deixar, o Graph vai dizer não. */
export function mayReadChats(answer: Pick<TokenAnswer, 'access_token' | 'scope'>): boolean {
  const meaningful = grantedScopes(answer);
  return meaningful.length === 0 || meaningful.some((scope) => CHAT_SCOPE.test(scope));
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** O texto de uma mensagem, sem o HTML do Teams: quebras de linha ficam, marcas e imagens somem. */
export function textOfMessage(body: GraphChatMessage['body']): string {
  const content = body?.content ?? '';
  if (body?.contentType !== 'html') return content.trim();
  return content
    .replace(/<attachment[^>]*>[\s\S]*?<\/attachment>/gi, '')
    .replace(/<(br|\/p|\/div|\/li)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (whole, code: string) => {
      if (code.startsWith('#x')) return String.fromCodePoint(parseInt(code.slice(2), 16));
      if (code.startsWith('#')) return String.fromCodePoint(Number(code.slice(1)));
      return ENTITIES[code.toLowerCase()] ?? whole;
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Uma mensagem que interessa: escrita por uma pessoa (não um robô nem o sistema), que não é a própria pessoa, e que não foi apagada. */
export function messageOf(entry: GraphChatMessage, chat: GraphChat, me: string | undefined, since: string): TeamsMessage | null {
  const user = entry.from?.user;
  if (!entry.id || !entry.createdDateTime || entry.deletedDateTime || entry.messageType !== 'message' || !user?.id) return null;
  if (me && user.id === me) return null;
  const at = new Date(entry.createdDateTime);
  if (Number.isNaN(at.getTime()) || at.toISOString() <= since) return null;
  const text = textOfMessage(entry.body);
  if (!text) return null;
  const from = (user.displayName ?? '').trim() || 'Alguém';
  const chatName = chat.topic?.trim() || (chat.chatType === 'oneOnOne' ? from : 'Conversa em grupo');
  const url = chat.webUrl && /^https:\/\/teams\.(microsoft|cloud\.microsoft)\.com\//.test(chat.webUrl) ? chat.webUrl : undefined;
  return { id: entry.id, chatId: chat.id ?? '', chatName, ...(url ? { chatUrl: url } : {}), from, text, at: at.toISOString() };
}

export function createTeamsService(options: TeamsOptions): TeamsService {
  const login = createGraphLogin(options, {
    done: 'O Maestro já pode ler as suas conversas do Teams. Pode fechar esta aba e voltar para o app.',
    forbidden: 'teams-no-chat',
  });
  const graph = login.graph;

  /** Quem é a própria pessoa, pelo que a chave diz: o que ela mesma escreveu não é pedido. */
  async function myId(signal?: AbortSignal): Promise<string | undefined> {
    const oid = claimsOf(await login.key(signal))['oid'];
    return typeof oid === 'string' ? oid : undefined;
  }

  /** As conversas (sem as de reunião) com mensagem depois de `since`, as mais recentes primeiro. */
  async function changedChats(since: string, signal?: AbortSignal): Promise<GraphChat[]> {
    const query = new URLSearchParams({ $expand: 'lastMessagePreview', $orderby: 'lastMessagePreview/createdDateTime desc', $top: '50' });
    let url: string | undefined = `${graph}/me/chats?${query.toString()}`;
    const chats: GraphChat[] = [];
    for (let count = 0; url && count < MAX_CHAT_PAGES; count++) {
      const page: Page<GraphChat> = await login.get(url, signal);
      let older = false;
      for (const chat of page.value ?? []) {
        const last = chat.lastMessagePreview?.createdDateTime;
        if (!last || new Date(last).toISOString() <= since) {
          older = true;
          break;
        }
        if (chat.id && chat.chatType !== 'meeting') chats.push(chat);
      }
      const next = page['@odata.nextLink'];
      url = !older && next && next.startsWith(`${graph}/`) ? next : undefined;
    }
    return chats.slice(0, MAX_CHATS);
  }

  return {
    async signIn({ step, signal, deviceCode }) {
      const answer = await login.signIn({ step, signal, deviceCode });
      if (!mayReadChats(answer)) {
        await login.forget();
        throw new ConnectError('teams-no-chat', 'no chat scope');
      }
      return { account: accountOf(answer), method: deviceCode ? 'm365-code' : 'm365' };
    },

    async messagesSince({ since, signal }) {
      const me = await myId(signal);
      const found: TeamsMessage[] = [];
      for (const chat of await changedChats(since, signal)) {
        const query = new URLSearchParams({ $top: '50', $orderby: 'createdDateTime desc' });
        const page: Page<GraphChatMessage> = await login.get(`${graph}/me/chats/${encodeURIComponent(chat.id ?? '')}/messages?${query.toString()}`, signal);
        for (const entry of page.value ?? []) {
          const message = messageOf(entry, chat, me, since);
          if (message) found.push(message);
        }
      }
      return found.sort((a, b) => a.at.localeCompare(b.at));
    },

    async signOut() {
      await login.forget();
    },
  };
}
