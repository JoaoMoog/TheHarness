import type { Snapshot } from '../snapshot';
import type { Task } from '../model';
import { compact, isRecord } from '../checkin/answers';
import { looksLikeBug } from '../ai/autopilot';
import { wordsOf } from './estimate';
import type { FlowMark } from './flow-time';
import { deliveredAt } from './flow-time';

/**
 * "O bug que voltou": quando aparece um bug num sistema que foi mexido há
 * pouco, o app procura a tarefa de origem (a entrega recente mais parecida) e
 * propõe a ligação; a pessoa confirma ou diz que não é. Um card que estava
 * feito e voltou a andar (reaberto) conta como retrabalho dele mesmo.
 *
 * Com isso aparece o retrabalho por sistema: onde as entregas mais voltam, e
 * onde vale ter mais testes.
 */

/** O que a pessoa disse de uma ligação proposta entre o bug e uma tarefa entregue. */
export interface BugOrigin {
  taskId: string;
  title: string;
  cardId?: number;
  verdict: 'confirmed' | 'dismissed';
  at: string;
}

/** Uma tarefa entregue há pouco que pode ter originado o bug, e por quê. */
export interface OriginGuess {
  task: Task;
  deliveredAt: string;
  /** Dias corridos entre a entrega e o bug aparecer. */
  days: number;
  /** As palavras em comum entre os dois. */
  words: string[];
  /** Mexem nos mesmos repositórios. */
  sameRepository: boolean;
  score: number;
}

/** Entregas mais velhas que isto não entram como origem. */
export const ORIGIN_DAYS = 30;
const MIN_SCORE = 0.25;

/** A tarefa é um bug: pelo tipo do card, pelas palavras (como o agente de bug decide), ou porque veio de um erro em produção. */
export function isBug(task: Pick<Task, 'title' | 'summary' | 'cardType' | 'card' | 'origin'>): boolean {
  // Uma Feature (ou um Épico) fala de erro no texto sem ser um bug.
  if (task.card?.type && /\b(feature|epic|épico|initiative|iniciativa)\b/i.test(task.card.type)) return false;
  return /\bbug\b/i.test(task.cardType ?? '') || task.origin?.request.from === 'CloudWatch' || task.origin?.request.from === 'Datadog' || looksLikeBug(task);
}

/** Quando a tarefa apareceu: a primeira marca do registro de etapas, a chegada do card, ou a primeira linha do histórico. */
export function appearedAt(task: Task, flowLog: readonly FlowMark[]): string {
  const first = flowLog.find((mark) => mark.taskId === task.id)?.at;
  const history = task.history.length > 0 ? task.history[task.history.length - 1]!.at : undefined;
  return [first, task.card?.arrivedAt, history, task.lastActivityAt].filter((at): at is string => Boolean(at)).sort()[0]!;
}

/**
 * As entregas recentes do mesmo sistema que podem ter originado o bug, as mais
 * prováveis primeiro. Conta: palavras em comum no título e na descrição, o
 * mesmo repositório, e quão perto do bug foi a entrega.
 */
export function originGuesses(bug: Task, snapshot: Pick<Snapshot, 'tasks' | 'flowLog'>): OriginGuess[] {
  if (!bug.systemId) return [];
  const log = snapshot.flowLog ?? [];
  const appeared = Date.parse(appearedAt(bug, log));
  const bugText = `${bug.title} ${bug.summary}`;
  const bugWords = wordsOf(bugText);
  // Para mostrar: a palavra como está escrita no bug ("juros"), não a forma comparada ("juro").
  const written = new Map<string, string>();
  for (const word of bugText.split(/[^\p{L}\p{N}]+/u)) {
    const [key] = [...wordsOf(word)];
    if (key && !written.has(key)) written.set(key, word.toLowerCase());
  }
  const bugRepos = new Set(bug.repositories.map((entry) => entry.repositoryId));
  const dismissed = new Set((bug.bugOrigins ?? []).filter((origin) => origin.verdict === 'dismissed').map((origin) => origin.taskId));
  return snapshot.tasks
    .flatMap((task): OriginGuess[] => {
      if (task.id === bug.id || task.systemId !== bug.systemId || dismissed.has(task.id)) return [];
      const at = deliveredAt(task, log);
      if (!at) return [];
      const days = (appeared - Date.parse(at)) / 86_400_000;
      if (!(days >= 0) || days > ORIGIN_DAYS) return [];
      const words = [...wordsOf(`${task.title} ${task.summary} ${task.acceptance.join(' ')}`)].filter((word) => bugWords.has(word)).map((word) => written.get(word) ?? word);
      const sameRepository = task.repositories.some((entry) => bugRepos.has(entry.repositoryId));
      const score = Math.min(words.length, 4) * 0.2 + (sameRepository ? 0.15 : 0) + (1 - days / ORIGIN_DAYS) * 0.15;
      return score >= MIN_SCORE && words.length > 0 ? [{ task, deliveredAt: at, days: Math.round(days), words, sameRepository, score }] : [];
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}

/** A origem confirmada de um bug, quando a pessoa confirmou uma. */
export const confirmedOrigin = (bug: Pick<Task, 'bugOrigins'>): BugOrigin | undefined => bug.bugOrigins?.find((origin) => origin.verdict === 'confirmed');

/** Uma vez em que um card feito voltou a andar. */
export interface Reopen {
  taskId: string;
  at: string;
}

/** As vezes em que uma tarefa feita voltou a andar, pelo registro de etapas. */
export function reopens(flowLog: readonly FlowMark[]): Reopen[] {
  const last = new Map<string, FlowMark['step']>();
  const found: Reopen[] = [];
  for (const mark of [...flowLog].sort((a, b) => a.at.localeCompare(b.at))) {
    if (last.get(mark.taskId) === 'done' && mark.step !== 'done') found.push({ taskId: mark.taskId, at: mark.at });
    last.set(mark.taskId, mark.step);
  }
  return found;
}

/** Um caso de retrabalho: um bug que veio de uma entrega, ou um card reaberto. */
export interface Rework {
  kind: 'bug' | 'reopened';
  /** O bug, ou a própria tarefa reaberta. */
  task: Task;
  /** A entrega de onde o bug veio (para um bug). */
  origin?: { taskId: string; title: string; task?: Task };
  /** A pessoa confirmou (um bug), ou o app viu (reaberto); `suggested` ainda espera a pessoa. */
  state: 'confirmed' | 'suggested' | 'seen';
  at: string;
}

export interface SystemRework {
  systemId?: string;
  delivered: number;
  bugs: number;
  reopened: number;
  /** Os casos de retrabalho sobre as entregas, de 0 a 1 (sem entregas, ausente). */
  rate?: number;
}

export interface ReworkReport {
  days: number;
  cases: Rework[];
  bySystem: SystemRework[];
  /** Bugs novos com uma origem provável que a pessoa ainda não viu. */
  toConfirm: Array<{ bug: Task; guess: OriginGuess }>;
}

/** O retrabalho dos últimos `days` dias: bugs ligados a uma entrega, cards reabertos e o resumo por sistema. */
export function reworkReport(snapshot: Pick<Snapshot, 'tasks' | 'flowLog'>, now: Date, days = 90): ReworkReport {
  const log = snapshot.flowLog ?? [];
  const oldest = now.getTime() - days * 86_400_000;
  const tasks = new Map(snapshot.tasks.map((task) => [task.id, task]));
  const cases: Rework[] = [];
  const toConfirm: ReworkReport['toConfirm'] = [];
  for (const bug of snapshot.tasks) {
    if (!isBug(bug)) continue;
    const appeared = appearedAt(bug, log);
    if (Date.parse(appeared) < oldest) continue;
    const confirmed = confirmedOrigin(bug);
    if (confirmed) {
      cases.push({ kind: 'bug', task: bug, origin: { taskId: confirmed.taskId, title: confirmed.title, ...(tasks.get(confirmed.taskId) ? { task: tasks.get(confirmed.taskId)! } : {}) }, state: 'confirmed', at: appeared });
      continue;
    }
    const guess = originGuesses(bug, snapshot)[0];
    if (!guess) continue;
    cases.push({ kind: 'bug', task: bug, origin: { taskId: guess.task.id, title: guess.task.title, task: guess.task }, state: 'suggested', at: appeared });
    toConfirm.push({ bug, guess });
  }
  for (const reopen of reopens(log)) {
    const task = tasks.get(reopen.taskId);
    if (!task || Date.parse(reopen.at) < oldest) continue;
    cases.push({ kind: 'reopened', task, state: 'seen', at: reopen.at });
  }
  cases.sort((a, b) => b.at.localeCompare(a.at));

  const systems = new Map<string | undefined, SystemRework>();
  const entry = (systemId: string | undefined): SystemRework => {
    const known = systems.get(systemId) ?? { ...(systemId ? { systemId } : {}), delivered: 0, bugs: 0, reopened: 0 };
    systems.set(systemId, known);
    return known;
  };
  for (const task of snapshot.tasks) {
    const at = deliveredAt(task, log);
    if (at && Date.parse(at) >= oldest) entry(task.systemId).delivered++;
  }
  for (const each of cases) {
    const system = entry((each.origin?.task ?? each.task).systemId);
    if (each.kind === 'bug') system.bugs++;
    else system.reopened++;
  }
  const bySystem = [...systems.values()]
    .map((system) => (system.delivered > 0 ? { ...system, rate: (system.bugs + system.reopened) / system.delivered } : system))
    .filter((system) => system.bugs + system.reopened > 0 || system.delivered > 0)
    .sort((a, b) => b.bugs + b.reopened - (a.bugs + a.reopened) || (b.rate ?? 0) - (a.rate ?? 0));
  return { days, cases, bySystem, toConfirm };
}

/** As ligações gravadas na tarefa, lidas do arquivo. */
export function readBugOrigins(value: unknown): BugOrigin[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const origins = value.flatMap((entry): BugOrigin[] => {
    if (!isRecord(entry) || typeof entry['taskId'] !== 'string' || typeof entry['at'] !== 'string') return [];
    const verdict = entry['verdict'] === 'confirmed' || entry['verdict'] === 'dismissed' ? entry['verdict'] : undefined;
    if (!verdict) return [];
    return [compact({ taskId: entry['taskId'], title: typeof entry['title'] === 'string' ? entry['title'] : '', cardId: typeof entry['cardId'] === 'number' ? entry['cardId'] : undefined, verdict, at: entry['at'] })];
  });
  return origins.length > 0 ? origins : undefined;
}
