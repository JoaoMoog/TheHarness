import type { Task } from '../tasks/model';
import type { TeamsMessage } from '../tasks/teams';
import type { Variable } from '../model';
import { variableValue } from '../connections/variables';
import { redactSecrets } from '../../kernel/redact';

/**
 * O grupo de homologação no Teams: cada funcionalidade que chega em
 * homologação vira um post num grupo do Teams (com o roteiro de teste em Excel
 * e quem pediu), e quem testa responde ali mesmo. Nada aqui fala com o Teams;
 * são regras, então as mesmas respostas sempre dão o mesmo resultado.
 *
 * Como a pessoa diz o que achou, do jeito mais simples para quem não é técnico:
 *
 * - responde ao post (Responder, no Teams) ou escreve o código dele
 *   (`#H-1234`) numa mensagem: "aprovado", "pode subir" aprova; "falhou",
 *   "reprovado", "deu erro" reprova; qualquer outra coisa vira uma ponderação;
 * - reage com 👍 ao post: aprova;
 * - preenche a coluna "Resultado" do Excel (Passou / Falhou / Não deu para
 *   testar): uma linha que falhou reprova, todas passando aprova.
 *
 * Vale o que foi dito por último: quem achou um defeito depois de um "ok"
 * reprova de novo, e um "aprovado" depois da correção aprova.
 */

export type HomologVerdict = 'approved' | 'rejected' | 'note';
export type HomologNoteSource = 'reply' | 'reaction' | 'sheet';

/** Uma coisa que alguém disse sobre a funcionalidade no grupo. */
export interface HomologNote {
  /** O id da mensagem no Teams; `like:<pessoa>` numa reação; `sheet:<linha>` numa linha da planilha. */
  id: string;
  from: string;
  text: string;
  at: string;
  verdict: HomologVerdict;
  source: HomologNoteSource;
}

/** O que a planilha devolvida diz, contado. */
export interface HomologSheetCount {
  total: number;
  passed: number;
  failed: number;
  blocked: number;
  /** Quando o app leu a planilha. */
  readAt: string;
  /** Quando ela foi mudada por último, e por quem (do OneDrive). */
  modifiedAt?: string;
  modifiedBy?: string;
}

export type HomologPostStatus = 'posting' | 'waiting' | 'approved' | 'rejected' | 'failed';

/** O post de uma tarefa no grupo de homologação, e o que voltou dele. */
export interface HomologPost {
  status: HomologPostStatus;
  chatId: string;
  chatName: string;
  /** O código que vai no post, para quem responde fora do "Responder": "#H-1234". */
  code: string;
  /** O id da mensagem no Teams, depois que ela foi enviada. */
  messageId?: string;
  postedAt?: string;
  /** A planilha no OneDrive de quem postou, com o link que o grupo abre (e edita) no Excel. */
  file?: { itemId: string; name: string; url: string };
  /** Quem decidiu por último (aprovou ou reprovou), e quando. */
  decidedBy?: string;
  decidedAt?: string;
  notes: HomologNote[];
  sheet?: HomologSheetCount;
  /** Por que não deu para postar. */
  problem?: string;
  /** O que da reprovação (ou das ponderações) já foi para o card no Azure, para não comentar duas vezes. */
  sentToCard?: string[];
}

/** Uma linha da planilha devolvida: o número do caso, o que testar, o resultado e as observações. */
export interface SheetResultRow {
  number: string;
  title: string;
  result: string;
  remark: string;
}

/** As reações de um post. Só o 👍 ("like") conta, como aprovação. */
export interface PostReaction {
  type: string;
  userId: string;
  name?: string;
  at: string;
}

/* ------------------------------------------------------------- ajustes */

/** "fazer": posta sozinho quando a tarefa entra em homologação; "propor": espera o clique. */
export type HomologGroupMode = 'fazer' | 'propor';

export interface HomologGroupConfig {
  chatId: string;
  chatName: string;
  mode: HomologGroupMode;
}

/** O grupo escolhido, quando há um. Sem grupo, nada é postado e o de acordo é anotado como antes. */
export function homologGroupOf(variables: readonly Variable[]): HomologGroupConfig | null {
  const chatId = variableValue(variables, 'TEAMS_HOMOLOGACAO_GRUPO')?.trim();
  if (!chatId) return null;
  const chatName = variableValue(variables, 'TEAMS_HOMOLOGACAO_NOME')?.trim() || 'Grupo de homologação';
  // "propor" é o padrão desde a 0.44.0: o post só sai sozinho quando a pessoa escolheu "fazer".
  const mode = variableValue(variables, 'TEAMS_HOMOLOGACAO') === 'fazer' ? 'fazer' : 'propor';
  return { chatId, chatName, mode };
}

/* --------------------------------------------------------------- código */

/** O código do post: o número do card, quando há; senão, um pedaço do id da tarefa. */
export function homologCode(task: Pick<Task, 'id' | 'cardId'>): string {
  if (task.cardId !== undefined) return `#H-${task.cardId}`;
  let hash = 0;
  for (const char of task.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `#H-${(hash % 9000) + 1000}`;
}

/* -------------------------------------------------------------- respostas */

const plain = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Antes do "aprovado": "não aprovado" e "reprovado" reprovam. */
const REJECTED = [
  /\b(re|des)provad[oa]s?\b/,
  /\bnao (esta |foi |ta )?(aprovad|homologad|liberad|ok\b|passou|funcion|pode subir|pode seguir)/,
  /\bfalh(ou|aram|a\b|as\b|ando)/,
  /\b(deu|da|dando|com|tem|teve|apresentou) (um |uns |o |algum )?(erro|problema|bug|defeito)/,
  /\b(erro|bug|defeito)s?\b.*\b(no|na|ao|quando)\b/,
  /\bquebr(ou|ado|ada)\b/,
  /\brecus(o|ad[oa])\b/,
  /\bnao (subir|segue|seguir)\b/,
  /^\s*(❌|👎)/u,
];

const APPROVED = [
  /\baprov(ad[oa]s?|o|ei|amos|ada)\b/,
  /\bhomologad[oa]s?\b/,
  /\bpode(m)? (subir|seguir|ir|liberar|mandar)\b/,
  /\bliberad[oa]s?\b/,
  /\b(ok|okay|certo) (para|pra|p\/) (producao|prod|subir)\b/,
  /\bde acordo\b/,
  /\btudo (certo|ok|funcionando|funcionou|perfeito)\b/,
  /\btestad[oa] e (aprovad|ok|funcionando)/,
  /^\s*(✅|👍|✔️?)\s*$/u,
];

/** O que uma resposta no grupo quer dizer: aprova, reprova, ou é só uma ponderação. */
export function readVerdict(text: string): HomologVerdict {
  const said = plain(text);
  if (REJECTED.some((pattern) => pattern.test(said))) return 'rejected';
  if (APPROVED.some((pattern) => pattern.test(said))) return 'approved';
  return 'note';
}

/** O código do post numa mensagem: "#H-1234", "H-1234", "h1234". */
const CODE = /#?\bh-?(\d{3,})\b/gi;

/**
 * A qual post uma mensagem do grupo responde: o que ela cita (Responder), o
 * código escrito nela, ou, quando só uma funcionalidade espera teste naquele
 * grupo, essa. Sem como saber, nenhuma: a mensagem não vira aprovação de nada.
 */
export function postForMessage(message: Pick<TeamsMessage, 'chatId' | 'text' | 'replyTo'>, tasks: readonly Task[]): Task | undefined {
  const inChat = tasks.filter((task) => task.homologPost?.chatId === message.chatId && task.homologPost.messageId);
  if (message.replyTo) {
    const quoted = inChat.find((task) => task.homologPost?.messageId === message.replyTo);
    if (quoted) return quoted;
  }
  const codes = [...message.text.matchAll(CODE)].map((match) => `#H-${match[1]}`);
  if (codes.length > 0) {
    const named = inChat.filter((task) => codes.includes(task.homologPost!.code));
    // Uma mensagem que fala de dois posts não decide nenhum.
    return named.length === 1 ? named[0] : undefined;
  }
  const open = inChat.filter((task) => task.homologPost!.status === 'waiting' || task.homologPost!.status === 'rejected');
  return open.length === 1 ? open[0] : undefined;
}

const MAX_NOTE = 1500;
const MAX_NOTES = 60;

/** O post com uma nota a mais (ou a mesma, trocada), e o resultado recalculado. */
export function withNote(post: HomologPost, note: HomologNote): HomologPost {
  const text = redactSecrets(note.text.trim()).slice(0, MAX_NOTE);
  const notes = [...post.notes.filter((each) => each.id !== note.id), { ...note, text }]
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-MAX_NOTES);
  return decided({ ...post, notes });
}

/** O resultado de agora: o último que aprovou ou reprovou. Sem nenhum, segue esperando. */
export function decided(post: HomologPost): HomologPost {
  if (post.status === 'posting' || post.status === 'failed') return post;
  const last = [...post.notes].reverse().find((note) => note.verdict !== 'note');
  if (!last) {
    const { decidedBy: _by, decidedAt: _at, ...rest } = post;
    return { ...rest, status: 'waiting' };
  }
  return { ...post, status: last.verdict === 'approved' ? 'approved' : 'rejected', decidedBy: last.from, decidedAt: last.at };
}

/** Uma resposta no grupo vira nota do post. */
export function noteOfMessage(message: Pick<TeamsMessage, 'id' | 'from' | 'text' | 'at'>, code: string): HomologNote {
  // O código não é parte do que a pessoa achou.
  const text = message.text.replace(new RegExp(code.replace('#', '#?'), 'gi'), '').replace(/\s{2,}/g, ' ').trim() || message.text.trim();
  return { id: message.id, from: message.from, text, at: message.at, verdict: readVerdict(text), source: 'reply' };
}

/** Os 👍 do post viram aprovação de quem reagiu. Uma reação tirada some da lista. */
export function withReactions(post: HomologPost, reactions: readonly PostReaction[], words: { liked: string; someone: string }): HomologPost {
  const likes = reactions.filter((reaction) => reaction.type === 'like' || reaction.type === '👍');
  const kept = post.notes.filter((note) => note.source !== 'reaction' || likes.some((like) => note.id === `like:${like.userId}`));
  let next = decided({ ...post, notes: kept });
  for (const like of likes) {
    const id = `like:${like.userId}`;
    const before = next.notes.find((note) => note.id === id);
    if (before) continue;
    next = withNote(next, { id, from: like.name?.trim() || words.someone, text: words.liked, at: like.at, verdict: 'approved', source: 'reaction' });
  }
  return next;
}

/* ---------------------------------------------------------------- planilha */

const PASSED = /^passou|^ok$|^sim$|^aprovad/;
const FAILED = /^falhou|^falha|^nao passou|^erro|^reprovad/;
const BLOCKED = /^nao deu|^bloquead|^nao testad|^pendente/;

/**
 * As linhas da planilha devolvida, lidas pelos títulos: acha a linha que tem
 * "Resultado" e pega as que vêm depois com um número na primeira coluna.
 */
export function sheetResults(rows: ReadonlyArray<readonly string[]>): SheetResultRow[] {
  const headerAt = rows.findIndex((row) => row.some((cell) => plain(cell).trim() === 'resultado'));
  if (headerAt < 0) return [];
  const header = rows[headerAt]!.map((cell) => plain(cell).trim());
  const resultAt = header.indexOf('resultado');
  const remarkAt = header.findIndex((cell) => cell.startsWith('observ'));
  const titleAt = header.findIndex((cell) => cell.startsWith('o que testar'));
  return rows.slice(headerAt + 1).flatMap((row) => {
    const number = (row[0] ?? '').trim();
    if (!/^\d+$/.test(number)) return [];
    return [{ number, title: (row[titleAt >= 0 ? titleAt : 2] ?? '').trim(), result: (row[resultAt] ?? '').trim(), remark: remarkAt >= 0 ? (row[remarkAt] ?? '').trim() : '' }];
  });
}

/**
 * A planilha conta como uma resposta: cada caso que falhou vira uma nota que
 * reprova (com a observação escrita ao lado); todos passando aprova; o resto
 * só conta o andamento.
 */
export function withSheet(
  post: HomologPost,
  rows: readonly SheetResultRow[],
  at: { readAt: string; modifiedAt?: string; modifiedBy?: string },
  words: { failedCase: (number: string, title: string, remark: string) => string; allPassed: (total: number) => string; someone: string },
): HomologPost {
  const kind = (row: SheetResultRow): 'passed' | 'failed' | 'blocked' | 'empty' => {
    const said = plain(row.result).trim();
    if (!said) return 'empty';
    if (FAILED.test(said)) return 'failed';
    if (PASSED.test(said)) return 'passed';
    if (BLOCKED.test(said)) return 'blocked';
    return 'empty';
  };
  const count: HomologSheetCount = {
    total: rows.length,
    passed: rows.filter((row) => kind(row) === 'passed').length,
    failed: rows.filter((row) => kind(row) === 'failed').length,
    blocked: rows.filter((row) => kind(row) === 'blocked').length,
    readAt: at.readAt,
    ...(at.modifiedAt ? { modifiedAt: at.modifiedAt } : {}),
    ...(at.modifiedBy ? { modifiedBy: at.modifiedBy } : {}),
  };
  const when = at.modifiedAt ?? at.readAt;
  const who = at.modifiedBy?.trim() || words.someone;
  // As notas da planilha são refeitas a cada leitura: uma linha corrigida para "Passou" deixa de reprovar.
  const before = new Map(post.notes.filter((note) => note.source === 'sheet').map((note) => [note.id, note]));
  let next: HomologPost = { ...post, sheet: count, notes: post.notes.filter((note) => note.source !== 'sheet') };
  for (const row of rows.filter((each) => kind(each) === 'failed')) {
    const id = `sheet:${row.number}`;
    const text = words.failedCase(row.number, row.title, row.remark);
    const old = before.get(id);
    next = { ...next, notes: [...next.notes, { id, from: old?.text === text ? old.from : who, text, at: old?.text === text ? old.at : when, verdict: 'rejected', source: 'sheet' }] };
  }
  if (count.total > 0 && count.passed === count.total) {
    const old = before.get('sheet:all');
    next = { ...next, notes: [...next.notes, { id: 'sheet:all', from: old?.from ?? who, text: words.allPassed(count.total), at: old?.at ?? when, verdict: 'approved', source: 'sheet' }] };
  }
  return decided({ ...next, notes: [...next.notes].sort((a, b) => a.at.localeCompare(b.at)) });
}

/* ----------------------------------------------------------------- o post */

export interface PostWords {
  heading: string;
  code: (code: string) => string;
  requestedBy: (who: string) => string;
  requestedNobody: string;
  requestedAt: (when: string) => string;
  requestedIn: (chat: string) => string;
  request: string;
  what: string;
  card: (number: number) => string;
  system: (name: string) => string;
  sheet: string;
  noSheet: string;
  howTitle: string;
  how: readonly string[];
}

const escape = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

const MAX_REQUEST = 600;

/** O pedido original, encurtado: só o começo, sem segredos. */
export function requestSnippet(text: string): string {
  const clean = redactSecrets(text.trim()).replace(/\s+\n/g, '\n');
  return clean.length > MAX_REQUEST ? `${clean.slice(0, MAX_REQUEST).trimEnd()}…` : clean;
}

export interface PostInput {
  task: Pick<Task, 'title' | 'summary' | 'cardId' | 'requestedBy' | 'origin' | 'card'>;
  code: string;
  systemName?: string;
  /** "12/12 às 10:30", já escrito. */
  requestedAt?: string;
  /** O id do anexo (o mesmo do `<attachment>`), quando a planilha vai junto. */
  attachmentId?: string;
}

/** O HTML do post no grupo: o que testar, quem pediu, de onde veio o pedido, a planilha e como responder. */
export function postHtml(input: PostInput, words: PostWords): string {
  const { task } = input;
  const who = task.requestedBy?.trim() || task.origin?.request.from?.trim();
  const lines: string[] = [];
  lines.push(`<p><b>${escape(words.heading)}: ${escape(task.title)}</b> <i>${escape(words.code(input.code))}</i></p>`);
  const facts: string[] = [];
  facts.push(who ? escape(words.requestedBy(who)) : escape(words.requestedNobody));
  if (input.requestedAt) facts.push(escape(words.requestedAt(input.requestedAt)));
  const chat = task.origin?.request.chat?.name;
  if (chat) facts.push(escape(words.requestedIn(chat)));
  if (input.systemName) facts.push(escape(words.system(input.systemName)));
  if (task.cardId !== undefined) {
    const url = task.card?.url;
    facts.push(url && /^https:\/\//.test(url) ? `<a href="${escape(url)}">${escape(words.card(task.cardId))}</a>` : escape(words.card(task.cardId)));
  }
  lines.push(`<p>${facts.join(' · ')}</p>`);
  const summary = task.summary?.trim();
  if (summary) lines.push(`<p><b>${escape(words.what)}:</b> ${escape(requestSnippet(summary)).replace(/\n/g, '<br>')}</p>`);
  const request = task.origin?.request.text?.trim();
  if (request && request !== summary) lines.push(`<p><b>${escape(words.request)}:</b></p><blockquote>${escape(requestSnippet(request)).replace(/\n/g, '<br>')}</blockquote>`);
  lines.push(input.attachmentId ? `<p>${escape(words.sheet)}</p><attachment id="${escape(input.attachmentId)}"></attachment>` : `<p>${escape(words.noSheet)}</p>`);
  lines.push(`<p><b>${escape(words.howTitle)}</b></p><ul>${words.how.map((line) => `<li>${escape(line.replace('{code}', input.code))}</li>`).join('')}</ul>`);
  return lines.join('');
}

/* ------------------------------------------------------------- para o card */

/** As notas que ainda não foram para o card: reprovações e ponderações, nunca as do próprio app. */
export function notesForCard(post: HomologPost): HomologNote[] {
  const sent = new Set(post.sentToCard ?? []);
  return post.notes.filter((note) => !sent.has(note.id) && (note.verdict === 'rejected' || note.verdict === 'note'));
}

/** O comentário no card com as ponderações e reprovações que chegaram do grupo. */
export function cardCommentHtml(post: HomologPost, notes: readonly HomologNote[], words: { title: (chat: string) => string; verdict: Record<HomologVerdict, string> }): string {
  const items = notes.map((note) => `<li><b>${escape(note.from)}</b> (${escape(words.verdict[note.verdict])}): ${escape(note.text).replace(/\n/g, '<br>')}</li>`).join('');
  return `<p><b>${escape(words.title(post.chatName))}</b> <i>(registrado no Maestro)</i></p><ul>${items}</ul>`;
}

/** As tarefas cujo post ainda pode mudar: as que esperam teste ou foram reprovadas e seguem em homologação. */
export function postsToWatch(tasks: readonly Task[]): Task[] {
  return tasks.filter(
    (task) =>
      task.homologPost?.messageId &&
      (task.homologPost.status === 'waiting' || task.homologPost.status === 'rejected' || task.homologPost.status === 'approved') &&
      task.promotions.prod.status !== 'live',
  );
}
