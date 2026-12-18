import type { MailMessage } from '@shared/domain/tasks/email';
import type { TeamsFile } from '@shared/domain/tasks/teams';
import { withoutQuoted } from '@shared/domain/tasks/email';
import type { MailService } from '@shared/application/ports';
import { claimsOf } from './graph-login';
import type { GraphLogin } from './graph-login';
import { textOfMessage } from './teams';

/**
 * Os e-mails do Outlook da pessoa, só lidos, pelo Microsoft Graph (18/12):
 * os que chegaram na Caixa de Entrada, com o que é preciso para saber se são
 * para ela (em "Para", marcada com @). O login é o do Microsoft 365, o mesmo
 * do calendário e do Teams; a permissão que importa é a delegada Mail.Read.
 *
 * Só GET: nada aqui manda, responde, move, apaga ou marca um e-mail como
 * lido. Sem Mail.Read, o Graph diz 403, que vira `mail-no-read`. Nada do que
 * os e-mails dizem vai para o diagnóstico.
 */

/** O Graph entrega os e-mails de 50 em 50; três páginas cobrem mais de uma hora cheia de caixa de entrada. */
const MAX_PAGES = 3;
/** Os anexos de um e-mail que o app olha. */
const MAX_FILES = 10;

const SELECT = [
  'id',
  'conversationId',
  'subject',
  'from',
  'toRecipients',
  'ccRecipients',
  'receivedDateTime',
  'hasAttachments',
  'isDraft',
  'webLink',
  'uniqueBody',
  'body',
  'internetMessageHeaders',
].join(',');

interface GraphAddress {
  emailAddress?: { name?: string | null; address?: string | null } | null;
}

export interface GraphMail {
  id?: string;
  conversationId?: string | null;
  subject?: string | null;
  from?: GraphAddress | null;
  toRecipients?: GraphAddress[] | null;
  ccRecipients?: GraphAddress[] | null;
  receivedDateTime?: string;
  hasAttachments?: boolean;
  isDraft?: boolean;
  webLink?: string | null;
  uniqueBody?: { contentType?: string; content?: string | null } | null;
  body?: { contentType?: string; content?: string | null } | null;
  internetMessageHeaders?: Array<{ name?: string; value?: string }> | null;
}

interface GraphAttachment {
  '@odata.type'?: string;
  id?: string;
  name?: string | null;
  isInline?: boolean;
  size?: number;
}

type Page<T> = { value?: T[]; '@odata.nextLink'?: string };

const lower = (value: string | null | undefined): string => (value ?? '').trim().toLowerCase();

/** Cabeçalhos que só e-mail automático tem: lista de distribuição, aviso de sistema, resposta automática. */
export function isAutomatedHeaders(headers: GraphMail['internetMessageHeaders']): boolean {
  return (headers ?? []).some((header) => {
    const name = lower(header.name);
    const value = lower(header.value);
    if (name === 'list-unsubscribe' || name === 'list-id') return true;
    if (name === 'auto-submitted') return value !== '' && value !== 'no';
    if (name === 'precedence') return value === 'bulk' || value === 'list' || value === 'junk';
    return false;
  });
}

/**
 * Se o e-mail marca a pessoa com @: no Outlook, a menção é um link
 * `mailto:` com um id que começa com "OWAAM". Sem ele, vale o "@Nome" no texto.
 */
export function mentionsMe(html: string, me: { address?: string; name?: string }): boolean {
  const address = lower(me.address);
  if (address) {
    for (const match of html.matchAll(/<a\b[^>]*>/gi)) {
      const tag = match[0];
      const href = /href="mailto:([^"?]+)/i.exec(tag)?.[1];
      if (href && decodeURIComponent(href).toLowerCase() === address && /\bid="OWAAM/i.test(tag)) return true;
    }
  }
  const first = (me.name ?? '').trim().split(/\s+/)[0];
  if (!first || first.length < 3) return false;
  const text = textOfMessage({ contentType: 'html', content: html });
  const escaped = first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|\\s)@${escaped}(?![\\p{L}\\p{N}])`, 'iu').test(text);
}

/** O HTML sem os links de menção do Outlook à própria pessoa (e a vírgula logo depois). */
export function withoutMyMention(html: string, me: { address?: string }): string {
  const address = lower(me.address);
  if (!address) return html;
  return html.replace(/<a\b[^>]*\bid="OWAAM[^"]*"[^>]*>[\s\S]*?<\/a>\s*[,:]?\s*/gi, (whole) => {
    const href = /href="mailto:([^"?]+)/i.exec(whole)?.[1];
    return href && decodeURIComponent(href).toLowerCase() === address ? '' : whole;
  });
}

/** Um e-mail como o app o guarda: `null` para rascunho, o que é da própria pessoa, sem remetente ou de antes de `since`. */
export function mailOf(entry: GraphMail, me: { address?: string; name?: string }, since: string): MailMessage | null {
  if (!entry.id || !entry.receivedDateTime || entry.isDraft) return null;
  const at = new Date(entry.receivedDateTime);
  if (Number.isNaN(at.getTime()) || at.toISOString() <= since) return null;
  const fromAddress = (entry.from?.emailAddress?.address ?? '').trim();
  if (!fromAddress) return null;
  const address = lower(me.address);
  if (address && fromAddress.toLowerCase() === address) return null;
  const to = (entry.toRecipients ?? []).map((each) => lower(each.emailAddress?.address)).filter(Boolean);
  const cc = (entry.ccRecipients ?? []).map((each) => lower(each.emailAddress?.address)).filter(Boolean);
  const html = entry.uniqueBody?.content ?? entry.body?.content ?? '';
  const contentType = entry.uniqueBody?.content ? entry.uniqueBody.contentType : entry.body?.contentType;
  const mentioned = contentType === 'html' && mentionsMe(html, me);
  // A menção a quem lê ("@João Silva,") só diz para quem é: sai do texto que vira pedido.
  const text = withoutQuoted(textOfMessage({ contentType, content: contentType === 'html' ? withoutMyMention(html, me) : html }));
  const url = entry.webLink && /^https:\/\/outlook\.(office|office365|live|cloud\.microsoft)(\.com)?\//i.test(entry.webLink) ? entry.webLink : undefined;
  return {
    id: entry.id,
    conversationId: entry.conversationId ?? entry.id,
    subject: (entry.subject ?? '').trim().slice(0, 300),
    from: (entry.from?.emailAddress?.name ?? '').trim() || fromAddress,
    fromAddress,
    text,
    at: at.toISOString(),
    // Sem saber o endereço da pessoa, uma lista de "Para" curta conta como para ela.
    toMe: address ? to.includes(address) : to.length === 1,
    recipients: to.length + cc.length,
    mentioned,
    ...(isAutomatedHeaders(entry.internetMessageHeaders) ? { automated: true } : {}),
    ...(url ? { url } : {}),
  };
}

/** Os anexos de verdade (arquivo, não imagem embutida na assinatura), com o endereço no Graph para baixar. */
export function filesOfMail(messageId: string, attachments: readonly GraphAttachment[], graph = 'https://graph.microsoft.com/v1.0'): TeamsFile[] {
  return attachments
    .filter((each) => each.id && each.name?.trim() && !each.isInline && (each['@odata.type'] ?? '#microsoft.graph.fileAttachment') === '#microsoft.graph.fileAttachment')
    .slice(0, MAX_FILES)
    .map((each) => ({ name: each.name!.trim().slice(0, 200), url: `${graph}/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(each.id!)}/$value` }));
}

export function createMailService(options: { login: GraphLogin }): MailService {
  const login = options.login.withForbidden('mail-no-read');
  const graph = login.graph;
  let known: { address?: string; name?: string } | undefined;

  /** Quem é a pessoa: o endereço e o nome, pelo que a chave diz; senão, pelo /me (uma vez). */
  async function me(signal?: AbortSignal): Promise<{ address?: string; name?: string }> {
    if (known?.address) return known;
    const claims = claimsOf(await login.key(signal));
    const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
    let address = [claims['email'], claims['upn'], claims['preferred_username'], claims['unique_name']].map(text).find((value) => value?.includes('@'));
    let name = text(claims['name']);
    if (!address) {
      const profile = await login.get<{ mail?: string | null; userPrincipalName?: string | null; displayName?: string | null }>(`${graph}/me?$select=mail,userPrincipalName,displayName`, signal).catch(() => null);
      address = text(profile?.mail) ?? text(profile?.userPrincipalName);
      name ??= text(profile?.displayName);
    }
    known = { ...(address ? { address } : {}), ...(name ? { name } : {}) };
    return known;
  }

  return {
    async myAddress(signal) {
      return (await me(signal)).address;
    },

    async messagesSince({ since, signal }) {
      const who = await me(signal);
      const query = new URLSearchParams({ $filter: `receivedDateTime gt ${since}`, $orderby: 'receivedDateTime desc', $top: '50', $select: SELECT });
      let url: string | undefined = `${graph}/me/mailFolders/inbox/messages?${query.toString()}`;
      const found: MailMessage[] = [];
      for (let count = 0; url && count < MAX_PAGES; count++) {
        const page: Page<GraphMail> = await login.get(url, signal);
        for (const entry of page.value ?? []) {
          const message = mailOf(entry, who, since);
          if (!message) continue;
          if (entry.hasAttachments) {
            const list = await login
              .get<Page<GraphAttachment>>(`${graph}/me/messages/${encodeURIComponent(message.id)}/attachments?$select=id,name,isInline,size`, signal)
              .catch(() => null);
            const files = filesOfMail(message.id, list?.value ?? [], graph);
            if (files.length > 0) message.files = files;
          }
          found.push(message);
        }
        const next = page['@odata.nextLink'];
        url = next && next.startsWith(`${graph}/`) ? next : undefined;
      }
      return found.sort((a, b) => a.at.localeCompare(b.at));
    },

    async fileOf({ url, signal }) {
      // Só anexos dos próprios e-mails da pessoa, pelo endereço que a leitura montou.
      if (!url.startsWith(`${graph}/me/messages/`) || !/\/attachments\/[^/]+\/\$value$/.test(url)) return null;
      const bytes = await login.bytes(url, signal);
      return bytes && bytes.length > 0 ? { bytes } : null;
    },
  };
}
