import type { Snapshot } from '../snapshot';
import type { EnvironmentId, Task } from '../model';
import { isoToZoned, zonedToIso } from '../delivery/release';
import { jsonIn } from '../checkin/answers';

/**
 * "Busca que recebe ordens": o que a pessoa digita na busca pode ser um
 * pedido de ação, e não só um nome para achar. "sobe o #4521 hoje às 22h",
 * "manda o #4563 para homolog", "roda a pipeline do boletos", "check-in",
 * "anota: o Carlos pediu o extrato em CSV". O app nunca faz sozinho: a ordem
 * abre a janela certa já preenchida, e a pessoa confirma lá.
 */

export type RoomCommand =
  /** Subir para produção: a janela "Agendar Subida" com as tarefas e a hora. */
  | { kind: 'release'; taskIds: string[]; scheduledFor?: string }
  /** Subir uma tarefa para Desenvolvimento ou Homologação. */
  | { kind: 'promote'; taskId: string; environment: Exclude<EnvironmentId, 'prod'> }
  | { kind: 'run'; pipelineId: string }
  | { kind: 'checkin' }
  | { kind: 'capture'; text: string }
  | { kind: 'open'; taskId: string }
  /** "foco 30 min": o modo foco, pelo tempo pedido (ou o padrão). */
  | { kind: 'focus'; minutes?: number }
  /** "registrar o dia": o check-in de fim do dia. */
  | { kind: 'log-day' }
  /** "daily": a daily pronta, para ler ou copiar. */
  | { kind: 'daily' }
  /** "registra uma atividade de criação de aprovação": o rascunho do card (ou dos cards), para conferir antes de criar. */
  | { kind: 'card'; text: string };

/** Em minúsculas e sem acentos. */
const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

const RELEASE = /\b(sobe|subir|suba|sobem|agenda|agendar|agende|publica|publicar|manda|mandar|leva|levar)\b/;
const RUN = /\b(roda|rodar|rode|executa|executar|dispara|disparar)\b/;
const CAPTURE = /^\s*(anota|anotar|anote|pedido)\s*:?\s*/;
const CHECKIN = /^\s*(check[- ]?in|fazer check[- ]?in|bora check[- ]?in)\s*$/;
const FOCUS = /^\s*(modo\s+|entrar\s+em\s+|ficar\s+em\s+)?foco\b/;
const LOG_DAY = /\b(registrar|registra|registre)\s+o\s+dia\b|\bo\s+que\s+(eu\s+)?fiz\s+hoje\b/;
const DAILY = /^\s*(ver\s+|abre\s+|abrir\s+)?(a\s+|minha\s+)?daily\b/;
/** "registra uma atividade...", "cria um card de...", "abre uma história para...": pedir um card novo, falando ou escrevendo. */
const CARD =
  /^\s*(?:(?:maestro|por favor|po|oi|ei|entao)\s+)*(?:(?:voce\s+)?(?:pode|consegue)\s+)?(?:me\s+)?(?:registra|registre|registrar|cria|crie|criar|abre|abra|abrir|cadastra|cadastre|adiciona|adicione|anota|anote)\s+(?:(?:ai|la|pra mim|para mim)\s+)*(?:(?:uma|um|o|a)\s+)?(?:nov[oa]\s+)?(?:atividade|tarefa|card|cartao|historia|user story|feature|bug|demanda|epico|epic)\b/;
const OPEN = /^\s*(abre|abrir|abra|ver)?\s*(o|a)?\s*#?\d+\s*$/;

/** O texto sem as datas ("18/12/2026"), para elas não virarem hora nem número de card. */
const withoutDates = (words: string): string => words.replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, ' ');

/** Os cards citados ("#4521", "4521"), na ordem, sem repetir. */
function cardsOf(text: string): number[] {
  const found = [...text.matchAll(/#\s?(\d{2,})|\b(\d{3,})\b(?!\s*(h|:|horas?))/g)].map((match) => Number(match[1] ?? match[2]));
  return [...new Set(found)];
}

const WEEKDAYS: ReadonlyArray<[RegExp, number]> = [
  [/\bdomingo\b/, 0],
  [/\bsegunda(-feira)?\b/, 1],
  [/\bterca(-feira)?\b/, 2],
  [/\bquarta(-feira)?\b/, 3],
  [/\bquinta(-feira)?\b/, 4],
  [/\bsexta(-feira)?\b/, 5],
  [/\bsabado\b/, 6],
];

/** Um dia (AAAA-MM-DD) somado de alguns dias, sem passar pelo fuso. */
const plusDays = (day: string, days: number): string => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const weekdayOf = (day: string): number => new Date(`${day}T12:00:00Z`).getUTCDay();

/**
 * O dia pedido (AAAA-MM-DD, no horário de Brasília): "hoje", "amanhã",
 * "depois de amanhã", um dia da semana ("sexta", "na terça que vem") ou uma
 * data ("18/12"). `undefined` quando o texto não cita dia; `null` quando cita
 * um que não existe.
 */
function dayOf(words: string, today: string): string | null | undefined {
  if (/\bdepois de amanha\b/.test(words)) return plusDays(today, 2);
  if (/\bamanha\b/.test(words)) return plusDays(today, 1);
  const date = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(words);
  if (date) {
    const [day, month] = [Number(date[1]), Number(date[2])];
    const year = date[3] ? (date[3].length === 2 ? 2000 + Number(date[3]) : Number(date[3])) : Number(today.slice(0, 4));
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const check = new Date(`${iso}T12:00:00Z`);
    if (Number.isNaN(check.getTime()) || check.getUTCDate() !== day || check.getUTCMonth() !== month - 1) return null;
    // Sem o ano, uma data que já passou quer dizer a do ano que vem.
    return !date[3] && iso < today ? `${year + 1}${iso.slice(4)}` : iso;
  }
  for (const [name, weekday] of WEEKDAYS) {
    if (!name.test(words)) continue;
    const ahead = (weekday - weekdayOf(today) + 7) % 7;
    // "que vem" / "próxima" pulam para a outra semana quando o dia é hoje.
    const next = /\b(que vem|proxima|proximo)\b/.test(words) && ahead === 0 ? 7 : ahead;
    return plusDays(today, next);
  }
  return undefined;
}

/**
 * A hora pedida, em ISO, no horário de Brasília. "hoje às 22h", "amanhã 10:30",
 * "sexta às 9", "18/12 22h". Sem dia, é hoje; um dia sem hora não vale (o app
 * não adivinha a hora); uma hora que já passou não vale. Um dia da semana que
 * é hoje, com a hora já passada, quer dizer o da semana que vem.
 */
export function whenOf(text: string, now: Date): string | undefined | null {
  const words = plain(text);
  const today = isoToZoned(now).slice(0, 10);
  const withoutDate = withoutDates(words);
  const match = /\b(\d{1,2})(?:h(\d{2})?\b|:(\d{2})\b|\s*horas?\b)|\bas\s+(\d{1,2})\b/.exec(withoutDate);
  const day = dayOf(words, today);
  if (day === null) return null;
  if (!match) return day ? null : undefined;
  const hour = Number(match[1] ?? match[4]);
  const minute = Number(match[2] ?? match[3] ?? 0);
  if (hour > 23 || minute > 59) return null;
  const clock = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const at = zonedToIso(`${day ?? today}T${clock}`);
  if (!at) return null;
  if (new Date(at).getTime() > now.getTime()) return at;
  // "sexta às 9" dito numa sexta às 10: a da semana que vem.
  const weekday = day === today && WEEKDAYS.some(([name]) => name.test(words));
  return weekday ? zonedToIso(`${plusDays(today, 7)}T${clock}`) : null;
}

function tasksFor(snapshot: Pick<Snapshot, 'tasks'>, cards: number[]): Task[] {
  return cards.flatMap((card) => snapshot.tasks.filter((task) => task.cardId === card && task.stage !== 'done'));
}

/** A ordem que o texto dá, ou `null` quando ele é só uma busca. */
export function parseCommand(text: string, snapshot: Pick<Snapshot, 'tasks' | 'pipelines'>, now: Date): RoomCommand | null {
  const words = plain(text).trim();
  if (!words) return null;

  if (CHECKIN.test(words)) return { kind: 'checkin' };
  if (LOG_DAY.test(words)) return { kind: 'log-day' };
  if (DAILY.test(words)) return { kind: 'daily' };
  if (FOCUS.test(words)) {
    const time = /\b(\d{1,3})\s*(min|minutos?|h|horas?)\b/.exec(words);
    if (!time) return { kind: 'focus' };
    const minutes = Number(time[1]) * (time[2]!.startsWith('h') ? 60 : 1);
    return minutes >= 10 && minutes <= 240 ? { kind: 'focus', minutes } : null;
  }

  // Um card novo, e não um card que já existe ("abre a tarefa 4521"): sem número de card no texto.
  if (CARD.test(words.replace(/[,;:!.]/g, ' ').replace(/\s+/g, ' ')) && cardsOf(withoutDates(words)).length === 0) return { kind: 'card', text: text.trim() };

  const capture = CAPTURE.exec(words);
  if (capture) {
    const rest = text.trim().slice(capture[0].length).trim();
    return rest ? { kind: 'capture', text: rest } : null;
  }

  if (RUN.test(words) && /\bpipeline|build\b/.test(words)) {
    const pipeline = snapshot.pipelines.find((each) => {
      const name = plain(each.name);
      return words.includes(name) || name.split(/[\s\-_]+/).some((part) => part.length >= 4 && words.includes(part));
    });
    return pipeline ? { kind: 'run', pipelineId: pipeline.id } : null;
  }

  const tasks = tasksFor(snapshot, cardsOf(withoutDates(words)));
  if (RELEASE.test(words) && tasks.length > 0) {
    if (/\bhomolog|\bhml\b/.test(words)) return { kind: 'promote', taskId: tasks[0]!.id, environment: 'hml' };
    if (/\bdev\b|\bdesenvolvimento\b/.test(words)) return { kind: 'promote', taskId: tasks[0]!.id, environment: 'dev' };
    const when = whenOf(words, now);
    if (when === null) return null;
    return { kind: 'release', taskIds: tasks.map((task) => task.id), ...(when ? { scheduledFor: when } : {}) };
  }

  if (OPEN.test(words) && tasks.length === 1) return { kind: 'open', taskId: tasks[0]!.id };
  return null;
}

/* ------------------------------------------------ quando a regra não entende */

/**
 * Quando a regra fixa não entende o pedido, a pessoa pode pedir ao Copilot
 * (com o modelo barato) para ler. A IA só traduz o texto para uma das ordens
 * acima, numa lista fechada; o app confere tudo aqui (o card existe e está
 * aberto, a pipeline existe, a hora ainda não passou) e, como sempre, só abre
 * a janela já preenchida para a pessoa confirmar.
 */
export const AI_COMMAND_KINDS = ['release', 'promote', 'run', 'checkin', 'capture', 'open', 'focus', 'log-day', 'daily', 'none'] as const;

/** O que a IA pode ver para entender um pedido: os cards abertos (número e título) e os nomes das pipelines. Nada de código. */
export const MOST_CARDS_FOR_AI = 40;

export function commandContextOf(snapshot: Pick<Snapshot, 'tasks' | 'pipelines'>, now: Date): { today: string; cards: Array<{ card: number; title: string }>; pipelines: string[] } {
  const zoned = isoToZoned(now);
  const day = zoned.slice(0, 10);
  const names = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const cards = snapshot.tasks
    .filter((task) => task.stage !== 'done' && task.cardId !== undefined)
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))
    .slice(0, MOST_CARDS_FOR_AI)
    .map((task) => ({ card: task.cardId!, title: task.title.slice(0, 120) }));
  return { today: `${names[weekdayOf(day)]}, ${day} ${zoned.slice(11, 16)} (horário de Brasília)`, cards, pipelines: snapshot.pipelines.map((each) => each.name).slice(0, 60) };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A ordem que a IA leu, conferida. `null` quando ela não entendeu ou disse algo que não confere. */
export function commandFromAi(raw: unknown, snapshot: Pick<Snapshot, 'tasks' | 'pipelines'>, now: Date): RoomCommand | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer) || typeof answer['kind'] !== 'string') return null;
  const kind = answer['kind'];
  const cards = Array.isArray(answer['cards']) ? answer['cards'].filter((card): card is number => Number.isInteger(card) && card > 0) : [];
  const tasks = tasksFor(snapshot, [...new Set(cards)]);
  const text = typeof answer['text'] === 'string' ? answer['text'].trim().slice(0, 1000) : '';
  const environment = answer['environment'];
  switch (kind) {
    case 'checkin':
    case 'log-day':
    case 'daily':
      return { kind };
    case 'capture':
      return text ? { kind: 'capture', text } : null;
    case 'open':
      return tasks.length === 1 ? { kind: 'open', taskId: tasks[0]!.id } : null;
    case 'focus': {
      const minutes = answer['minutes'];
      if (minutes === null || minutes === undefined) return { kind: 'focus' };
      return Number.isInteger(minutes) && (minutes as number) >= 10 && (minutes as number) <= 240 ? { kind: 'focus', minutes: minutes as number } : null;
    }
    case 'run': {
      const name = typeof answer['pipeline'] === 'string' ? plain(answer['pipeline']).trim() : '';
      const pipeline = name ? snapshot.pipelines.find((each) => plain(each.name) === name) : undefined;
      return pipeline ? { kind: 'run', pipelineId: pipeline.id } : null;
    }
    case 'promote':
      if (tasks.length === 0 || (environment !== 'dev' && environment !== 'hml')) return null;
      return { kind: 'promote', taskId: tasks[0]!.id, environment };
    case 'release': {
      if (tasks.length === 0 || (environment !== undefined && environment !== null && environment !== 'prod')) return null;
      const day = typeof answer['day'] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(answer['day']) ? answer['day'] : null;
      const time = typeof answer['time'] === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(answer['time']) ? answer['time'] : null;
      if (!time) return day ? null : { kind: 'release', taskIds: tasks.map((task) => task.id) };
      const at = zonedToIso(`${day ?? isoToZoned(now).slice(0, 10)}T${time}`);
      if (!at || new Date(at).getTime() <= now.getTime()) return null;
      return { kind: 'release', taskIds: tasks.map((task) => task.id), scheduledFor: at };
    }
    default:
      return null;
  }
}

/** O que o Copilot leu de um pedido: a ordem conferida, ou por que não há uma. */
export type CommandReading =
  | { command: RoomCommand; credits: number; model?: string }
  | { command: null; why: 'no-ai' | 'not-understood' | 'failed'; credits?: number };
