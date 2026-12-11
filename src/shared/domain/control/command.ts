import type { Snapshot } from '../snapshot';
import type { EnvironmentId, Task } from '../model';
import { isoToZoned, zonedToIso } from '../delivery/release';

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
  | { kind: 'open'; taskId: string };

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
const OPEN = /^\s*(abre|abrir|abra|ver)?\s*(o|a)?\s*#?\d+\s*$/;

/** Os cards citados ("#4521", "4521"), na ordem, sem repetir. */
function cardsOf(text: string): number[] {
  const found = [...text.matchAll(/#\s?(\d{2,})|\b(\d{3,})\b(?!\s*(h|:|horas?))/g)].map((match) => Number(match[1] ?? match[2]));
  return [...new Set(found)];
}

/**
 * A hora pedida, em ISO, no horário de Brasília. "hoje às 22h", "amanhã 10:30",
 * "às 9". Sem dia, é hoje; uma hora que já passou hoje não vale.
 */
export function whenOf(text: string, now: Date): string | undefined | null {
  const words = plain(text);
  const match = /\b(\d{1,2})(?:h(\d{2})?\b|:(\d{2})\b|\s*horas?\b)|\bas\s+(\d{1,2})\b/.exec(words);
  const tomorrow = /\bamanha\b/.test(words);
  if (!match) return tomorrow ? null : undefined;
  const hour = Number(match[1] ?? match[4]);
  const minute = Number(match[2] ?? match[3] ?? 0);
  if (hour > 23 || minute > 59) return null;
  const today = isoToZoned(now).slice(0, 10);
  const day = tomorrow ? isoToZoned(new Date(new Date(`${today}T12:00:00Z`).getTime() + 86_400_000)).slice(0, 10) : today;
  const at = zonedToIso(`${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
  if (!at || new Date(at).getTime() <= now.getTime()) return null;
  return at;
}

function tasksFor(snapshot: Pick<Snapshot, 'tasks'>, cards: number[]): Task[] {
  return cards.flatMap((card) => snapshot.tasks.filter((task) => task.cardId === card && task.stage !== 'done'));
}

/** A ordem que o texto dá, ou `null` quando ele é só uma busca. */
export function parseCommand(text: string, snapshot: Pick<Snapshot, 'tasks' | 'pipelines'>, now: Date): RoomCommand | null {
  const words = plain(text).trim();
  if (!words) return null;

  if (CHECKIN.test(words)) return { kind: 'checkin' };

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

  const tasks = tasksFor(snapshot, cardsOf(words));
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
