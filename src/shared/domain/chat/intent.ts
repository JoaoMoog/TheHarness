import type { Snapshot } from '../snapshot';
import type { AlertGroup } from '../control/alerts';
import { ALERT_GROUPS } from '../control/alerts';
import { parseCommand } from '../control/command';
import type { RoomCommand } from '../control/command';
import { looksLikeQuestion } from '../control/history';
import type { AppFunctionId } from '../settings/functions';
import { APP_FUNCTION_IDS } from '../settings/functions';
import type { ChatRequestDraft, ChatSettingChange, ChatSubject, GuidePlaceId } from './model';

/**
 * O que a pessoa quer com o que escreveu no chat, decidido por regras (sem IA,
 * sem custo), na ordem: um ajuste do app ("lembra de registrar o dia às
 * 17h30"), um pedido de alterar o banco (recusado), algo que escreve fora
 * ("avisa a Marina que…"), "me mostra onde…", uma ordem do app ("sobe o #4521
 * hoje às 22h"). O resto é pergunta, e vai para a IA com os fatos do app.
 */

export type ChatIntent =
  | { kind: 'setting'; change: ChatSettingChange }
  | { kind: 'db-write' }
  | { kind: 'request'; draft: ChatRequestDraft }
  /** Uma mensagem para alguém sem conversa conhecida no Teams: o texto pronto para copiar. */
  | { kind: 'copy'; to: string; text: string }
  /** Um pedido de card de erro sem erro escolhido: o chat pergunta qual. */
  | { kind: 'which-incident' }
  | { kind: 'guide'; placeId: GuidePlaceId }
  | { kind: 'command'; command: RoomCommand }
  /** Parece uma ordem que a regra não entendeu: o Copilot (modelo barato) tenta ler. */
  | { kind: 'maybe-command' }
  | { kind: 'ask' };

/** Em minúsculas, sem acentos e com um espaço só. */
export const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/* ------------------------------------------------------------------ ajustes */

/** "17h30", "17:30", "às 17h", "18 horas": a hora, "HH:mm". `undefined` quando não há uma. */
export function timeIn(words: string): string | undefined {
  const match = /\b(\d{1,2})(?:\s*h\s*(\d{2})?\b|:(\d{2})\b|\s*horas?\b)|\bas\s+(\d{1,2})\b/.exec(words);
  if (!match) return undefined;
  const hour = Number(match[1] ?? match[4]);
  const minute = Number(match[2] ?? match[3] ?? 0);
  if (hour > 23 || minute > 59) return undefined;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

const OFF = /\b(desliga|desligar|desligue|tira|tirar|tire|para de|parar de|pare de|nao quero|sem)\b/;
const ON = /\b(liga|ligar|ligue|ativa|ativar|quero|volta|voltar|coloca|bota)\b/;

/** As palavras de cada grupo da caixa de avisos. */
const ALERT_WORDS: ReadonlyArray<[RegExp, AlertGroup]> = [
  [/\bproducao\b|\bsaude\b|\berros?\b/, 'health'],
  [/\bsubidas?\b/, 'releases'],
  [/\bconex/, 'connections'],
  [/\bpipelines?\b|\bbuilds?\b/, 'pipelines'],
  [/\bagentes?\b/, 'agents'],
  [/\brevis|\bpull requests?\b|\bprs?\b/, 'reviews'],
  [/\bbranch/, 'branches'],
  [/\btarefas?\b|\bcards?\b/, 'tasks'],
  [/\bcustos?\b|\bgastos?\b/, 'costs'],
  [/\bdo dia\b|\bcheck-?in\b/, 'day'],
];

/** As palavras de cada função do app que dá para esconder. */
const FUNCTION_WORDS: ReadonlyArray<[RegExp, AppFunctionId]> = [
  [/\bcustos?\b|\bgastos?\b/, 'costs'],
  [/\bcerebro\b/, 'brain'],
  [/\bqualidade\b|\baprender\b/, 'quality'],
  [/\bambientes?\b/, 'environments'],
  [/\bincidentes?\b|\berros? em producao\b/, 'incidents'],
  [/\bdatadog\b/, 'datadog'],
  [/\bsaude\b/, 'health'],
  [/\bo time\b|\bequipe\b/, 'team'],
  [/\bmeu dia\b/, 'myDay'],
  [/\bcheck-?in\b/, 'checkin'],
  [/\bvoz\b|\bmicrofone\b/, 'voice'],
  [/\bfluxo ao vivo\b|\bfluxo\b/, 'feed'],
  [/\bprevis/, 'forecasts'],
  [/\bplano da semana\b/, 'plan'],
  [/\bprimeiro dia\b/, 'firstDay'],
];

/** Um ajuste do app pedido em palavras, ou `null`. Só o que tem um "antes e depois" claro. */
export function settingChangeOf(text: string): ChatSettingChange | null {
  const words = plain(text);

  // O lembrete de registrar o dia.
  if (/\blembr|\blembrete\b/.test(words) && /\bregistr|\bo que (eu )?fiz\b|\bdo dia\b/.test(words)) {
    if (OFF.test(words) || /\bnao me lembr/.test(words)) return { kind: 'day-log', on: false };
    const at = timeIn(words);
    return at ? { kind: 'day-log', on: true, at } : { kind: 'day-log', on: true };
  }

  // A caixa de avisos: "só me avisa de produção", "silencia os avisos de custos", "volta a me avisar de tudo".
  if (/\bavis|\bnotific|\bsilenci/.test(words)) {
    if (/\b(so|somente|apenas)\b.*\b(producao|erros?)\b/.test(words)) {
      return { kind: 'mute', groups: ALERT_GROUPS.filter((group) => group !== 'health' && group !== 'releases'), muted: true, onlyProduction: true };
    }
    if (/\bde tudo\b|\btodos os avisos\b/.test(words) && !/\bsilenci/.test(words)) return { kind: 'mute', groups: [...ALERT_GROUPS], muted: false };
    const groups = ALERT_WORDS.filter(([pattern]) => pattern.test(words)).map(([, group]) => group);
    if (groups.length > 0 && (/\bsilenci|\bnao quero\b|\bpara de\b|\bpare de\b|\bmenos\b/.test(words) || OFF.test(words))) return { kind: 'mute', groups: [...new Set(groups)], muted: true };
    if (groups.length > 0 && (/\bvolta|\bouvir\b|\bdessilenci|\breativ/.test(words) || ON.test(words))) return { kind: 'mute', groups: [...new Set(groups)], muted: false };
  }

  // Esconder ou mostrar uma função: "esconde os custos da Sala", "mostra de novo o Cérebro".
  const hide = /\b(esconde|esconder|esconda|oculta|ocultar|tira|tirar|tire|remove|remover|some com)\b/.test(words);
  const show = /\b(mostra de novo|mostrar de novo|volta a mostrar|traz de volta|reexibe|desesconde)\b/.test(words);
  if (hide || show) {
    const found = FUNCTION_WORDS.find(([pattern]) => pattern.test(words));
    if (found && APP_FUNCTION_IDS.includes(found[1])) return { kind: 'function', functionId: found[1], hidden: !show };
  }

  // O som do aviso do canto.
  if (/\bsom\b|\bsons\b|\bbarulho\b/.test(words) && (OFF.test(words) || ON.test(words))) return { kind: 'sound', on: !OFF.test(words) };

  // O check-in lido em voz alta.
  if (/\b(ler|le|leia|lendo)\b.*\b(voz alta|perguntas?)\b|\bem voz alta\b/.test(words) && /\bcheck-?in\b|\bperguntas?\b|\bvoz alta\b/.test(words) && !/\bresposta\b/.test(words)) {
    return { kind: 'read-aloud', on: !OFF.test(words) };
  }

  // O dia de trabalho: "meu dia termina às 18h", "começo às 9h".
  if (/\b(meu dia|expediente|trabalho)\b/.test(words) || /\b(comeco|comeca|entro|termino|termina|acaba|saio)\b/.test(words)) {
    const at = timeIn(words);
    if (at && /\b(termina|termino|acaba|acabo|saio|fim)\b/.test(words)) return { kind: 'workday', end: at };
    if (at && /\b(comeca|comeco|entro|inicio|inicia)\b/.test(words)) return { kind: 'workday', start: at };
  }

  // Quantas tarefas ao mesmo tempo.
  const limit = /\b(no maximo|maximo de|limite de|ate)\s+(\d{1,2})\s+tarefas?\b/.exec(words);
  if (limit) {
    const value = Number(limit[2]);
    if (value >= 1 && value <= 20) return { kind: 'max-tasks', value };
  }

  // O tema.
  if (/\b(tema|modo|tela)\s+(escuro|claro)\b/.test(words)) return { kind: 'theme', theme: /\bescuro\b/.test(words) ? 'dark' : 'light' };

  return null;
}

/* ------------------------------------------------------------ o banco de dados */

/** Um pedido para mudar dado no banco: o chat (e os agentes) só consultam. */
export function wantsDbWrite(text: string): boolean {
  const words = plain(text);
  if (/\b(update|delete|insert|drop|truncate|alter table|merge into)\b/.test(words) && /\b(banco|tabela|sql|from|into|set|where)\b/.test(words)) return true;
  const verb = /\b(apaga|apague|apagar|deleta|delete|deletar|exclui|excluir|exclua|altera|alterar|altere|atualiza|atualizar|atualize|insere|inserir|insira|grava|gravar|corrige|corrigir)\b/;
  return verb.test(words) && /\b(no banco|do banco|na tabela|da tabela|registros?|linhas? da|dados? do banco|no mysql|no postgres|no aurora)\b/.test(words);
}

/* ------------------------------------------------------ o que escreve fora */

/** "Marina Duarte" e "marina" são a mesma pessoa; "Time de Boletos" não é a Marina. */
function sameName(known: string, said: string): boolean {
  const a = plain(known).split(' ');
  const b = plain(said).split(' ');
  return b.length > 0 && b.every((word) => a.includes(word));
}

/** A conversa do Teams que o app conhece com esta pessoa: a de onde veio um pedido dela. */
export function knownChatWith(snapshot: Pick<Snapshot, 'inbox'>, name: string): { chatId: string; name: string } | undefined {
  for (const item of snapshot.inbox) {
    const chat = item.chat;
    if (!chat?.id) continue;
    if (sameName(chat.name, name) || (item.from && sameName(item.from, name) && sameName(chat.name, item.from))) return { chatId: chat.id, name: chat.name };
  }
  return undefined;
}

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** A mensagem, como ela vai: "Oi, Marina! Preciso do de acordo da #4521 até as 18h." */
export function messageFor(name: string, said: string): string {
  const first = name.trim().split(/\s+/)[0] ?? name;
  const body = capitalize(said.trim().replace(/[.!\s]+$/, ''));
  return `Oi, ${first}! ${body}.`;
}

/** Um pedido para escrever fora do app, ou `null`. */
export function requestOf(
  text: string,
  snapshot: Pick<Snapshot, 'inbox' | 'tasks' | 'incidents'>,
  subject?: ChatSubject,
): ChatIntent | null {
  const trimmed = text.trim();
  const words = plain(trimmed);

  // "avisa a Marina que preciso do de acordo até as 18h", "manda mensagem pro Carlos: …"
  const tell = /^(?:avisa|avise|avisar|manda (?:uma )?mensagem (?:para|pra|pro)|mande (?:uma )?mensagem (?:para|pra|pro)|fala (?:com|para|pra|pro)|diz (?:para|pra|pro)|diga (?:para|pra|pro)|escreve (?:para|pra|pro)|escreva (?:para|pra|pro))\s+(?:o |a |ao |à )?([^:,]+?)(?:\s+que\s+|\s*:\s*|,\s*)(.+)$/i.exec(
    trimmed.normalize('NFC'),
  );
  if (tell) {
    const name = tell[1]!.trim().replace(/^(o|a|ao|à)\s+/i, '');
    const said = tell[2]!.trim();
    if (name && said && name.split(/\s+/).length <= 4) {
      const chat = knownChatWith(snapshot, name);
      const message = messageFor(chat?.name ?? name, said);
      return chat ? { kind: 'request', draft: { kind: 'teams-message', to: chat.name, chatId: chat.chatId, text: message } } : { kind: 'copy', to: name, text: message };
    }
  }

  // "comenta no #4521 que o teste passou"
  const comment = /^(?:comenta|comente|comentar|escreve|escreva) no (?:card )?#?\s?(\d{2,})\s*(?:que\s+|:\s*|,\s*)(.+)$/i.exec(trimmed);
  if (comment) {
    const card = Number(comment[1]);
    const task = snapshot.tasks.find((each) => each.cardId === card);
    if (task) return { kind: 'request', draft: { kind: 'card-comment', taskId: task.id, text: capitalize(comment[2]!.trim()) } };
  }

  // "cria um card desse erro"
  if (/\b(cria|crie|criar|abre|abra|abrir|faz|faca|fazer)\b.*\bcard\b/.test(words) && /\b(erro|alarme|incidente|bug de producao)\b/.test(words)) {
    if (subject?.kind === 'incident' && subject.id) return { kind: 'request', draft: { kind: 'incident-card', incidentId: subject.id } };
    const open = (snapshot.incidents ?? []).filter((incident) => incident.status === 'new' && !incident.clearedAt && !incident.taskId);
    if (open.length === 1) return { kind: 'request', draft: { kind: 'incident-card', incidentId: open[0]!.id } };
    return { kind: 'which-incident' };
  }
  return null;
}

/* ------------------------------------------------------------ me mostra onde */

/** As palavras de cada lugar que o chat sabe mostrar, do mais específico para o mais geral. */
const PLACE_WORDS: ReadonlyArray<[RegExp, GuidePlaceId]> = [
  [/\bagend\w*\b.*\bsubida\b|\bsubida\b.*\bagend|\bsubir para producao\b|\bsubo para producao\b/, 'schedule-release'],
  [/\bhotfix\b/, 'hotfix'],
  [/\bplano da semana\b/, 'week-plan'],
  [/\bcheck-?in\b|\bregistr\w* o dia\b/, 'checkin'],
  [/\banot\w* (um )?pedido\b|\bnovo pedido\b/, 'capture'],
  [/\baprov/, 'approve'],
  [/\bavisos?\b|\bsino\b|\bnotifica/, 'alerts'],
  [/\besconde|\bfuncoes\b|\bocult/, 'functions'],
  [/\bconect|\bconexo|\bteams\b|\bdatadog\b|\bazure\b|\bcopilot\b|\baws\b/, 'connections'],
  [/\bcustos?\b|\bgast/, 'costs'],
  [/\bglossario\b|\bo que significa\b/, 'glossary'],
  [/\bminhas tarefas\b|\bmeus cards\b/, 'my-tasks'],
  [/\bbusca|\bprocur/, 'search'],
  [/\bpasseio\b|\btour\b/, 'tour'],
  [/\bsubidas?\b/, 'releases'],
  [/\bpipelines?\b/, 'pipelines'],
  [/\bcerebro\b/, 'brain'],
  [/\bajustes?\b|\bconfigur|\bpreferencias?\b/, 'settings'],
];

/** "Onde agendo uma Subida?", "como faço um hotfix?", "me mostra o sino": o lugar, ou `null`. */
export function guidePlaceOf(text: string): GuidePlaceId | null {
  const words = plain(text);
  const asking = /^(onde|aonde|como (faco|eu|que|se|posso|ligo|conecto|agendo|vejo|mudo|escondo|aprovo|abro|anoto)|me mostra|me mostre|mostra onde|mostre onde|cade|em que lugar)\b/.test(words);
  if (!asking) return null;
  return PLACE_WORDS.find(([pattern]) => pattern.test(words))?.[1] ?? null;
}

/* ------------------------------------------------------------ tudo junto */

/** Os verbos de uma ordem que a regra pode não ter entendido ("quero me concentrar", "manda pra homolog a do PIX"). */
const ORDER_START = /^(quero|preciso|bora|vamos|sobe|suba|subir|manda|mande|leva|leve|roda|rode|dispara|agenda|agende|abre|abra|anota|anote|registra|foca|foco|concentr)/;

export function chatIntent(text: string, snapshot: Pick<Snapshot, 'tasks' | 'pipelines' | 'inbox' | 'incidents'>, now: Date, subject?: ChatSubject): ChatIntent {
  const setting = settingChangeOf(text);
  if (setting) return { kind: 'setting', change: setting };
  if (wantsDbWrite(text)) return { kind: 'db-write' };
  const request = requestOf(text, snapshot, subject);
  if (request) return request;
  const place = guidePlaceOf(text);
  if (place) return { kind: 'guide', placeId: place };
  const command = parseCommand(text, snapshot, now);
  if (command) return { kind: 'command', command };
  const words = plain(text);
  if (!looksLikeQuestion(text) && words.split(' ').length >= 2 && ORDER_START.test(words)) return { kind: 'maybe-command' };
  return { kind: 'ask' };
}
