import type { TeamsFile, TeamsMessage } from '@shared/domain/tasks/teams';
import { ConnectError } from '@shared/application/ports';
import type { TeamsService } from '@shared/application/ports';
import type { PostReaction } from '@shared/domain/delivery/homolog-group';
import type { TeamsGroupChat } from '@shared/application/ports';
import { accountOf, claimsOf, createGraphLogin, grantedScopes } from './graph-login';
import { readFirstSheet } from './xlsx-read';
import type { GraphLogin, GraphLoginOptions, TokenAnswer } from './graph-login';

/**
 * As conversas do Teams da pessoa, só lidas, pelo Microsoft Graph: o que
 * outras pessoas escreveram para ela, para os pedidos chegarem sozinhos ao
 * Maestro.
 *
 * O login é o mesmo do calendário (`graph-login`), com o aplicativo do Entra ID
 * da variável M365_CLIENT_ID: no app, os dois dividem um login só (a conexão
 * "Microsoft 365"). A permissão que importa é a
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

/** As opções de um login próprio, ou o login do Microsoft 365 que o Teams divide com o calendário. */
export type TeamsOptions = GraphLoginOptions | { login: GraphLogin };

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
  attachments?: Array<{ id?: string | null; contentType?: string | null; contentUrl?: string | null; name?: string | null }> | null;
  reactions?: Array<{ reactionType?: string; createdDateTime?: string; user?: { user?: { id?: string; displayName?: string | null } | null } | null }> | null;
}

interface GraphChat {
  id?: string;
  topic?: string | null;
  chatType?: string;
  webUrl?: string | null;
  lastUpdatedDateTime?: string;
  members?: Array<{ userId?: string; displayName?: string | null }> | null;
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

/**
 * Os prints colados na mensagem (ideia 3): as imagens do próprio Teams
 * ("hostedContents"), pelo endereço no Graph. Imagens de fora não são baixadas.
 */
export function imagesOfMessage(body: GraphChatMessage['body'], graph = 'https://graph.microsoft.com'): string[] {
  if (body?.contentType !== 'html' || !body.content) return [];
  const found: string[] = [];
  for (const match of body.content.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)) {
    const src = match[1]!.replace(/&amp;/g, '&');
    if (src.startsWith(`${graph}/`) && /\/hostedContents\/[^/]+\/\$value$/.test(src)) found.push(src);
  }
  return [...new Set(found)].slice(0, 3);
}

/** Onde um arquivo anexado no Teams pode estar: o OneDrive/SharePoint da empresa. Nada de endereço de fora. */
const FILE_HOST = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.sharepoint\.(com|us|de|cn)\//i;

/**
 * Os arquivos anexados à mensagem (17/12): no Teams, um anexo do tipo
 * "reference" com o nome e o endereço no OneDrive/SharePoint de quem mandou.
 */
export function filesOfMessage(attachments: GraphChatMessage['attachments']): TeamsFile[] {
  const found: TeamsFile[] = [];
  for (const attachment of attachments ?? []) {
    const url = attachment.contentUrl ?? '';
    const name = (attachment.name ?? '').trim();
    if (attachment.contentType !== 'reference' || !name || !FILE_HOST.test(url) || url.length > 2000) continue;
    if (!found.some((file) => file.url === url)) found.push({ name: name.slice(0, 200), url });
  }
  return found.slice(0, 10);
}

/** O endereço do Graph que baixa um arquivo compartilhado pelo link dele ("u!" + base64url). */
export function sharedFileUrl(url: string, graph = 'https://graph.microsoft.com/v1.0'): string {
  const encoded = Buffer.from(url, 'utf8').toString('base64').replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-');
  return `${graph}/shares/u!${encoded}/driveItem/content`;
}

/** O tipo da imagem pelos primeiros bytes (o Graph nem sempre diz). */
export function imageType(bytes: Uint8Array): string {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x47 && bytes[1] === 0x49) return 'image/gif';
  if (bytes[8] === 0x57 && bytes[9] === 0x45) return 'image/webp';
  return 'application/octet-stream';
}

/** Uma mensagem que interessa: escrita por uma pessoa (não um robô nem o sistema), que não é a própria pessoa, e que não foi apagada. */
export function messageOf(entry: GraphChatMessage, chat: GraphChat, me: string | undefined, since: string): TeamsMessage | null {
  const user = entry.from?.user;
  if (!entry.id || !entry.createdDateTime || entry.deletedDateTime || entry.messageType !== 'message' || !user?.id) return null;
  if (me && user.id === me) return null;
  const at = new Date(entry.createdDateTime);
  if (Number.isNaN(at.getTime()) || at.toISOString() <= since) return null;
  const text = textOfMessage(entry.body);
  const images = imagesOfMessage(entry.body);
  const files = filesOfMessage(entry.attachments);
  if (!text && images.length === 0 && files.length === 0) return null;
  const from = (user.displayName ?? '').trim() || 'Alguém';
  const chatName = chat.topic?.trim() || (chat.chatType === 'oneOnOne' ? from : 'Conversa em grupo');
  const url = chat.webUrl && /^https:\/\/teams\.(microsoft|cloud\.microsoft)\.com\//.test(chat.webUrl) ? chat.webUrl : undefined;
  // "Responder" no Teams cita a mensagem como um anexo do tipo messageReference, com o id dela.
  const quoted = entry.attachments?.find((attachment) => attachment.contentType === 'messageReference' && attachment.id)?.id;
  return { id: entry.id, chatId: chat.id ?? '', chatName, ...(chat.chatType === 'oneOnOne' ? {} : { group: true }), ...(url ? { chatUrl: url } : {}), from, text, at: at.toISOString(), ...(quoted ? { replyTo: quoted } : {}), ...(images.length > 0 ? { images } : {}), ...(files.length > 0 ? { files } : {}) };
}

export function createTeamsService(options: TeamsOptions): TeamsService {
  const login =
    'login' in options
      ? options.login.withForbidden('teams-no-chat')
      : createGraphLogin(options, {
          done: 'O Maestro já pode ler as suas conversas do Teams. Pode fechar esta aba e voltar para o app.',
          forbidden: 'teams-no-chat',
        });
  const graph = login.graph;

  /** Quem é a própria pessoa, pelo que a chave diz: o que ela mesma escreveu não é pedido. */
  async function myId(signal?: AbortSignal): Promise<string | undefined> {
    const oid = claimsOf(await login.key(signal))['oid'];
    return typeof oid === 'string' ? oid : undefined;
  }

  /** As conversas individuais (e as de `alsoChats`) com mensagem depois de `since`, as mais recentes primeiro. Grupo e reunião ficam de fora. */
  async function changedChats(since: string, signal?: AbortSignal, alsoChats: readonly string[] = []): Promise<GraphChat[]> {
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
        if (chat.id && (chat.chatType === 'oneOnOne' || alsoChats.includes(chat.id))) chats.push(chat);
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

    async imageOf({ url, signal }) {
      // Só imagens do próprio Graph, coladas nas conversas: nada de endereço de fora.
      if (!url.startsWith('https://graph.microsoft.com/') || !/\/hostedContents\/[^/]+\/\$value$/.test(url)) return null;
      const bytes = await login.bytes(url, signal);
      if (!bytes || bytes.length === 0) return null;
      return { bytes, type: imageType(bytes) };
    },

    async fileOf({ url, signal }) {
      // Só arquivos do OneDrive/SharePoint da empresa, pelo link que a própria mensagem trouxe.
      if (!FILE_HOST.test(url)) return null;
      const bytes = await login.bytes(sharedFileUrl(url, graph), signal);
      if (!bytes || bytes.length === 0) return null;
      return { bytes };
    },

    async messagesSince({ since, signal, alsoChats }) {
      const me = await myId(signal);
      const found: TeamsMessage[] = [];
      for (const chat of await changedChats(since, signal, alsoChats)) {
        const query = new URLSearchParams({ $top: '50', $orderby: 'createdDateTime desc' });
        const page: Page<GraphChatMessage> = await login.get(`${graph}/me/chats/${encodeURIComponent(chat.id ?? '')}/messages?${query.toString()}`, signal);
        for (const entry of page.value ?? []) {
          const message = messageOf(entry, chat, me, since);
          if (message) found.push(message);
        }
      }
      return found.sort((a, b) => a.at.localeCompare(b.at));
    },

    async myMessagesSince({ chatId, since, signal }) {
      const me = await myId(signal);
      if (!me) return [];
      const query = new URLSearchParams({ $top: '20', $orderby: 'createdDateTime desc' });
      const page: Page<GraphChatMessage> = await login.get(`${graph}/me/chats/${encodeURIComponent(chatId)}/messages?${query.toString()}`, signal);
      const chat: GraphChat = { id: chatId, chatType: 'oneOnOne' };
      // As da própria pessoa: o filtro de `messageOf` é para as dos outros, então a conta vai sem o "me".
      return (page.value ?? [])
        .filter((entry) => entry.from?.user?.id === me)
        .map((entry) => messageOf(entry, chat, undefined, since))
        .filter((message): message is TeamsMessage => message !== null)
        .sort((a, b) => a.at.localeCompare(b.at));
    },

    async groupChats({ signal } = {}) {
      const me = await myId(signal);
      const query = new URLSearchParams({ $filter: "chatType eq 'group'", $expand: 'members', $top: '50' });
      let url: string | undefined = `${graph}/me/chats?${query.toString()}`;
      const found: TeamsGroupChat[] = [];
      for (let count = 0; url && count < MAX_CHAT_PAGES; count++) {
        const page: Page<GraphChat> = await login.get(url, signal);
        for (const chat of page.value ?? []) {
          if (!chat.id || chat.chatType !== 'group') continue;
          const others = (chat.members ?? []).filter((member) => member.userId !== me);
          const names = others.map((member) => (member.displayName ?? '').trim()).filter(Boolean);
          const name = chat.topic?.trim() || (names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', ')) || 'Conversa em grupo';
          found.push({ id: chat.id, name, members: (chat.members ?? []).length, ...(chat.lastUpdatedDateTime ? { lastMessageAt: chat.lastUpdatedDateTime } : {}) });
        }
        const next = page['@odata.nextLink'];
        url = next && next.startsWith(`${graph}/`) ? next : undefined;
      }
      return found.sort((a, b) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''));
    },

    async shareFile({ name, bytes, signal }) {
      const safe = name.replace(/[\\/:*?"<>|#%]+/g, '-').slice(0, 120);
      const path = `Maestro/Homologacao/${safe}`.split('/').map(encodeURIComponent).join('/');
      const item = await login.upload<{ id?: string; name?: string; webUrl?: string }>(
        `${graph}/me/drive/root:/${path}:/content?@microsoft.graph.conflictBehavior=replace`,
        bytes,
        signal,
        'teams-no-send',
      );
      if (!item?.id) throw new ConnectError('unexpected', 'no drive item');
      // Um link que qualquer pessoa da empresa abre e edita no Excel: quem testa marca o resultado ali mesmo.
      let url = item.webUrl ?? '';
      try {
        const link = await login.send<{ link?: { webUrl?: string } }>('POST', `${graph}/me/drive/items/${encodeURIComponent(item.id)}/createLink`, { type: 'edit', scope: 'organization' }, signal, 'teams-no-send');
        url = link?.link?.webUrl || url;
      } catch (error) {
        // A empresa pode não deixar link para a organização inteira: fica o endereço do arquivo, e o Teams compartilha com o grupo ao postar.
        if (signal?.aborted) throw error;
      }
      if (!/^https:\/\//.test(url)) throw new ConnectError('unexpected', 'no share link');
      return { itemId: item.id, name: item.name ?? safe, url };
    },

    async postToChat({ chatId, html, file, image, signal }) {
      const body = {
        body: { contentType: 'html', content: html },
        ...(file ? { attachments: [{ id: file.id, contentType: 'reference', contentUrl: file.url, name: file.name }] } : {}),
        // A imagem vai dentro da mensagem: o HTML aponta para "../hostedContents/1/$value".
        ...(image ? { hostedContents: [{ '@microsoft.graph.temporaryId': '1', contentBytes: image.base64, contentType: image.type }] } : {}),
      };
      const sent = await login.send<{ id?: string }>('POST', `${graph}/chats/${encodeURIComponent(chatId)}/messages`, body, signal, 'teams-no-send');
      if (!sent?.id) throw new ConnectError('unexpected', 'no message id');
      return { messageId: sent.id };
    },

    async reactionsOf({ chatId, messageId, signal }) {
      const message: GraphChatMessage = await login.get(`${graph}/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(messageId)}`, signal);
      const reactions = message.reactions ?? [];
      if (reactions.length === 0) return [];
      // O Teams nem sempre diz o nome de quem reagiu: os nomes vêm de quem está na conversa.
      const names = new Map<string, string>();
      if (reactions.some((reaction) => !reaction.user?.user?.displayName)) {
        type Member = { userId?: string; displayName?: string | null };
        const members = await login.get<Page<Member>>(`${graph}/chats/${encodeURIComponent(chatId)}/members`, signal).catch((): Page<Member> => ({}));
        for (const member of members.value ?? []) if (member.userId && member.displayName) names.set(member.userId, member.displayName);
      }
      return reactions.flatMap((reaction): PostReaction[] => {
        const user = reaction.user?.user;
        if (!user?.id || !reaction.reactionType) return [];
        const name = user.displayName?.trim() || names.get(user.id);
        return [{ type: reaction.reactionType, userId: user.id, ...(name ? { name } : {}), at: reaction.createdDateTime ?? new Date().toISOString() }];
      });
    },

    async readSheet({ itemId, signal }) {
      const id = encodeURIComponent(itemId);
      let info: { lastModifiedDateTime?: string; lastModifiedBy?: { user?: { displayName?: string } } };
      try {
        info = await login.get(`${graph}/me/drive/items/${id}?$select=id,lastModifiedDateTime,lastModifiedBy`, signal);
      } catch (error) {
        if (error instanceof ConnectError && error.kind === 'unexpected' && error.detail === '404') return null;
        throw error;
      }
      const bytes = await login.bytes(`${graph}/me/drive/items/${id}/content`, signal);
      if (!bytes) return null;
      const by = info.lastModifiedBy?.user?.displayName?.trim();
      return { rows: readFirstSheet(bytes), ...(info.lastModifiedDateTime ? { modifiedAt: info.lastModifiedDateTime } : {}), ...(by ? { modifiedBy: by } : {}) };
    },

    async signOut() {
      await login.forget();
    },
  };
}
