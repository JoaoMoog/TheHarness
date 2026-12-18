import type { TeamsBatch, TeamsFile } from './teams';
import { plainWords } from './naming';
import { isSmallTalk } from './teams';

/**
 * Os e-mails do Outlook que viram pedidos (18/12, pedido do João): "às vezes
 * tem algum pedido que marca um usuário no e-mail". Nada aqui fala com o
 * Outlook nem com a IA; são regras, então a mesma caixa de entrada sempre dá
 * os mesmos pedidos.
 *
 * Entra só o e-mail escrito PARA a pessoa: o que a cita com @ (a menção do
 * Outlook), ou o que a tem em "Para" numa lista curta. Cópia (Cc) sem menção,
 * lista de distribuição grande, notificação automática (no-reply, newsletter,
 * resposta automática) e o que a própria pessoa mandou ficam de fora. Depois
 * disso, o e-mail passa pelo mesmo filtro dos pedidos do Teams (conversa
 * solta, IA que decide se é pedido). O Maestro só lê: não responde, não move,
 * não marca como lido.
 */

/** Um e-mail, do jeito que o app o guarda por um instante: o texto já sem HTML e sem o histórico citado. */
export interface MailMessage {
  id: string;
  /** A conversa (o fio de respostas) a que ele pertence. */
  conversationId: string;
  subject: string;
  /** Quem mandou: o nome, e o endereço para saber se é a própria pessoa ou um robô. */
  from: string;
  fromAddress: string;
  /** Só o que este e-mail traz de novo (sem a mensagem anterior citada embaixo). */
  text: string;
  /** Quando chegou (ISO). */
  at: string;
  /** A pessoa está em "Para" (não só em cópia). */
  toMe: boolean;
  /** Quantas pessoas estão em "Para" e em cópia, juntas. */
  recipients: number;
  /** O Outlook marcou a pessoa com @ neste e-mail. */
  mentioned: boolean;
  /** Cabeçalhos de e-mail automático (List-Unsubscribe, Auto-Submitted, Precedence: bulk). */
  automated?: boolean;
  /** O endereço do e-mail no Outlook na web. */
  url?: string;
  /** Os arquivos anexados (não os embutidos no texto): nome e onde baixar pelo Graph. */
  files?: TeamsFile[];
}

/** Com mais gente que isso em "Para" e cópia, o e-mail é aviso para todo mundo, não pedido: só entra se marcar a pessoa. */
export const MAIL_MAX_RECIPIENTS = 6;
/** Na primeira leitura depois de conectar, o app olha para trás só até aqui: o que é antigo já foi visto. */
export const MAIL_FIRST_LOOK_MS = 60 * 60_000;
/** Um texto maior que isso já basta para entender um pedido. */
const MAX_TEXT = 4000;

/** Endereços de robô: ninguém espera resposta de um no-reply. */
const ROBOT = /^(no-?reply|do-?not-?reply|nao-?responda|naoresponda|notifications?|notificacoes|notificacao|mailer-daemon|postmaster|alerts?|alertas?|bounce|newsletter|marketing|news)([+._-].*)?@/i;
/** Respostas automáticas e avisos de leitura: o assunto já diz. */
const AUTO_SUBJECT = /^(resposta autom[aá]tica|automatic reply|auto ?reply|out of office|fora do escrit[oó]rio|aus[eê]ncia|lida:|read:|n[aã]o lida:|not read:|entregue:|delivered:|undeliverable|n[aã]o foi poss[ií]vel entregar|aceito:|accepted:|recusado:|declined:|provis[oó]rio:|tentative:)/i;

/** Um e-mail mandado por robô ou que é resposta automática: nunca é pedido. */
export function isAutomatedMail(message: Pick<MailMessage, 'fromAddress' | 'subject' | 'automated'>): boolean {
  return Boolean(message.automated) || ROBOT.test(message.fromAddress.trim()) || AUTO_SUBJECT.test(message.subject.trim());
}

/**
 * Se o e-mail é para a pessoa: ela foi marcada com @, ou está em "Para" numa
 * lista curta. Não é dela, nem de um robô.
 */
export function isMailForMe(message: MailMessage, me: { address?: string }): boolean {
  if (me.address && message.fromAddress.trim().toLowerCase() === me.address.trim().toLowerCase()) return false;
  if (isAutomatedMail(message)) return false;
  if (!message.text.trim() && !message.subject.trim()) return false;
  if (message.mentioned) return true;
  return message.toMe && message.recipients <= MAIL_MAX_RECIPIENTS;
}

/** "RE: FW: Erro na 2ª via" vira "Erro na 2ª via". */
export function cleanSubject(subject: string): string {
  return subject.replace(/^\s*((re|res|fw|fwd|enc|rv|tr)\s*:\s*)+/i, '').trim();
}

/** Assuntos que não dizem nada sozinhos: o pedido está no texto. */
const EMPTY_SUBJECT = new Set(['', 'sem assunto', 'no subject', 'duvida', 'pedido', 'ajuda', 'urgente', 'importante', 'oi', 'ola']);

/**
 * O e-mail como um pedido, do mesmo jeito que algumas mensagens do Teams:
 * o assunto (quando diz algo) em cima, o texto embaixo. A "conversa" é o fio
 * do e-mail, com o assunto como nome e o link para abrir no Outlook.
 */
export function mailBatchOf(message: MailMessage): TeamsBatch {
  const subject = cleanSubject(message.subject);
  const saysSomething = !EMPTY_SUBJECT.has(plainWords(subject).join(' ')) && !isSmallTalk(subject);
  const body = message.text.trim();
  const text = (saysSomething && !body.toLowerCase().startsWith(subject.toLowerCase()) ? `${subject}\n${body}` : body || subject).trim().slice(0, MAX_TEXT);
  return {
    source: 'email',
    chatId: message.conversationId || message.id,
    chatName: subject || message.from,
    ...(message.url ? { chatUrl: message.url } : {}),
    from: message.from,
    text,
    at: message.at,
    messageIds: [`mail:${message.id}`],
    ...(message.files && message.files.length > 0 ? { files: message.files } : {}),
  };
}

/**
 * O texto de um e-mail sem o que vem depois do corpo: a mensagem anterior
 * citada ("De: ... Enviado: ..."), o "-----Original Message-----" e o aviso
 * legal comprido do rodapé. O Graph já manda só o que é novo (uniqueBody);
 * isto é a reserva para quando ele não manda.
 */
export function withoutQuoted(text: string): string {
  const lines = text.split('\n');
  const cut = lines.findIndex((line, index) => {
    const plain = line.trim();
    if (/^-{2,}\s*(original message|mensagem original|forwarded message|mensagem encaminhada)/i.test(plain)) return true;
    if (/^_{8,}$/.test(plain)) return true;
    // "De: Fulano" seguido de "Enviado:"/"Sent:"/"Data:" logo abaixo: o começo da mensagem citada.
    if (/^(de|from)\s*:/i.test(plain) && /^(enviado|enviada|sent|data|date)\s*:/i.test((lines[index + 1] ?? '').trim())) return true;
    if (/^(em|on)\s.+(escreveu|wrote)\s*:?$/i.test(plain)) return true;
    return /^(esta mensagem|este e-?mail|this (e-?mail|message))\b.*(confidencial|confidential)/i.test(plain);
  });
  return (cut >= 0 ? lines.slice(0, cut) : lines).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
