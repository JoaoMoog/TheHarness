import type { FinishedWork, SimilarWork, SystemDef, Task, TaskEstimate } from '../model';
import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { redactSecrets } from '../../kernel/redact';

/**
 * A estimativa pelo histórico: ao criar ou pegar um card, o app compara com
 * as tarefas que a pessoa já terminou (os cards fechados no Azure e as tarefas
 * feitas só aqui) e diz "parecidas levaram 1 a 2 dias".
 *
 * As regras escolhem as candidatas pelas palavras do título, pelo tipo do card
 * e pelo sistema; a IA, quando há, escolhe entre elas as de fato parecidas e
 * diz por quê. O tempo nunca vem da IA: é o que as parecidas levaram.
 */

/** Um dia útil de trabalho, em horas. */
export const HOURS_PER_DAY = 8;
/** Quantas parecidas entram na conta. */
export const SIMILAR_KEPT = 5;
/** Quantas candidatas vão para a IA escolher. */
export const CANDIDATES_FOR_AI = 8;
/** Menos parecido que isso não é parecido. */
const MIN_SCORE = 0.2;
/** Uma tarefa que levou mais que isso (dias úteis) ficou parada, não sendo feita: não entra. */
const MAX_DAYS = 30;

const STOP = new Set(
  'para pelo pela com sem que uma uns umas dos das nos nas por como mais menos ser ter tem não nao sim seu sua seus suas este esta esse essa isso aqui ali quando onde qual quais the and for from with into tela ajuste ajustar fazer feito novo nova'.split(' '),
);

const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** As palavras que dizem algo de um título ("Erro no boleto vencido" → erro, boleto, vencido). Plural e singular contam igual. */
export function wordsOf(text: string): Set<string> {
  return new Set(
    plain(text)
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length >= 3 && !STOP.has(word) && !/^\d+$/.test(word))
      .map((word) => (word.length > 4 && word.endsWith('s') ? word.slice(0, -1) : word)),
  );
}

/** As horas de trabalho entre dois momentos: só os dias úteis (segunda a sexta), 8 horas cada. */
export function workHoursBetween(from: string, to: string): number {
  const start = new Date(from).getTime();
  const end = new Date(to).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  let days = 0;
  const DAY = 86_400_000;
  for (let at = start; at < end; at += DAY) {
    const slice = Math.min(DAY, end - at);
    const weekday = new Date(at + slice / 2).getDay();
    if (weekday !== 0 && weekday !== 6) days += slice / DAY;
  }
  return days * HOURS_PER_DAY;
}

/** Quanto uma tarefa terminada levou: as horas lançadas no card, ou os dias úteis entre começar e terminar. */
export function hoursOf(work: FinishedWork): { hours: number; basis: SimilarWork['basis'] } | undefined {
  if (work.completedWork && work.completedWork > 0) return { hours: work.completedWork, basis: 'completed-work' };
  const hours = workHoursBetween(work.startedAt, work.finishedAt);
  if (hours <= 0 || hours > MAX_DAYS * HOURS_PER_DAY) return undefined;
  // Um card fechado minutos depois de aberto foi trabalho de antes: conta pelo menos uma hora.
  return { hours: Math.max(1, hours), basis: 'calendar' };
}

/** O que da tarefa é comparado: o título, o tipo do card e o sistema. */
export interface EstimateSubject {
  title: string;
  summary?: string;
  type?: string;
  systemId?: string;
  project?: string;
}

export function subjectOf(task: Pick<Task, 'title' | 'summary' | 'cardType' | 'card' | 'systemId'>, systems: readonly SystemDef[]): EstimateSubject {
  const system = systems.find((each) => each.id === task.systemId);
  return {
    title: task.title,
    summary: task.summary,
    ...(task.card?.type || task.cardType ? { type: task.card?.type ?? task.cardType } : {}),
    ...(task.systemId ? { systemId: task.systemId } : {}),
    ...(system ? { project: system.cards.azureProject } : {}),
  };
}

/** Quão parecida uma tarefa terminada é: as palavras do título em comum, mais um pouco pelo mesmo tipo e o mesmo sistema. */
export function similarity(subject: EstimateSubject, work: FinishedWork): number {
  const mine = wordsOf(subject.title);
  const theirs = wordsOf(work.title);
  if (mine.size === 0 || theirs.size === 0) return 0;
  const shared = [...mine].filter((word) => theirs.has(word)).length;
  if (shared === 0) return 0;
  // O quanto do título da tarefa aparece na terminada, e o contrário: títulos curtos não ganham só por serem curtos.
  const overlap = shared / Math.sqrt(mine.size * theirs.size);
  const sameType = subject.type && work.type && plain(subject.type) === plain(work.type) ? 0.15 : 0;
  const samePlace = (subject.systemId && work.systemId === subject.systemId) || (subject.project && work.project === subject.project) ? 0.1 : 0;
  return overlap + sameType + samePlace;
}

/** As candidatas, das mais parecidas para as menos, com quanto cada uma levou. */
export function candidatesFor(subject: EstimateSubject, history: readonly FinishedWork[], limit = CANDIDATES_FOR_AI): Array<SimilarWork & { score: number }> {
  return history
    .flatMap((work) => {
      const score = similarity(subject, work);
      const took = score >= MIN_SCORE ? hoursOf(work) : undefined;
      return took
        ? [
            {
              id: work.id,
              ...(work.cardId !== undefined ? { cardId: work.cardId } : {}),
              title: work.title,
              ...(work.type ? { type: work.type } : {}),
              ...(work.url ? { url: work.url } : {}),
              hours: Math.round(took.hours * 10) / 10,
              basis: took.basis,
              finishedAt: work.finishedAt,
              score,
            },
          ]
        : [];
    })
    .sort((a, b) => b.score - a.score || b.finishedAt.localeCompare(a.finishedAt))
    .slice(0, limit);
}

/** O meio das parecidas: do quartil de baixo ao de cima (com poucas, do menor ao maior). */
export function rangeOf(hours: readonly number[]): { low: number; high: number } | undefined {
  const sorted = [...hours].filter((each) => each > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return undefined;
  if (sorted.length <= 3) return { low: sorted[0]!, high: sorted[sorted.length - 1]! };
  const at = (fraction: number): number => {
    const position = (sorted.length - 1) * fraction;
    const below = Math.floor(position);
    const above = Math.ceil(position);
    return sorted[below]! + (sorted[above]! - sorted[below]!) * (position - below);
  };
  return { low: at(0.25), high: at(0.75) };
}

const strip = ({ score: _score, ...rest }: SimilarWork & { score: number }): SimilarWork => rest;

/** A estimativa pelas regras: as mais parecidas e o que levaram. Sem pelo menos duas, não há estimativa. */
export function estimateByHistory(subject: EstimateSubject, history: readonly FinishedWork[], at: string): TaskEstimate {
  const similar = candidatesFor(subject, history, SIMILAR_KEPT).map(strip);
  const range = similar.length >= 2 ? rangeOf(similar.map((each) => each.hours)) : undefined;
  return range
    ? { at, status: 'done', by: 'history', compared: history.length, similar, low: range.low, high: range.high }
    : { at, status: 'done', by: 'history', compared: history.length, similar, none: true };
}

/** O que a IA escolheu: só candidatas que foram mandadas, e uma frase. */
export function readEstimateAnswer(raw: unknown, candidateIds: readonly string[]): { similar: string[]; note: string } | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer) || !Array.isArray(answer['similar'])) return null;
  const known = new Set(candidateIds);
  const similar = [...new Set(answer['similar'].map(String))].filter((id) => known.has(id)).slice(0, SIMILAR_KEPT);
  const note = redactSecrets(cleanText(answer['note'], 300, { oneLine: true }));
  return { similar, note };
}

/** A estimativa com a escolha da IA: o tempo continua sendo o que as parecidas levaram. */
export function estimateWithAi(
  candidates: ReadonlyArray<SimilarWork & { score: number }>,
  chosen: { similar: string[]; note: string },
  compared: number,
  at: string,
  spent: { credits?: number; model?: string },
): TaskEstimate {
  const similar = chosen.similar.flatMap((id) => {
    const found = candidates.find((each) => each.id === id);
    return found ? [strip(found)] : [];
  });
  const range = similar.length >= 1 ? rangeOf(similar.map((each) => each.hours)) : undefined;
  return {
    at,
    status: 'done',
    by: 'ai',
    compared,
    similar,
    ...(range ? { low: range.low, high: range.high } : { none: true as const }),
    ...(chosen.note ? { note: chosen.note } : {}),
    ...(spent.credits !== undefined ? { credits: spent.credits } : {}),
    ...(spent.model ? { model: spent.model } : {}),
  };
}

/** Horas para o que se diz: até um dia, em horas; mais, em dias (de meio em meio). */
export function spanOf(low: number, high: number): { unit: 'hours' | 'days'; low: number; high: number } {
  if (high <= HOURS_PER_DAY) return { unit: 'hours', low: Math.max(1, Math.round(low)), high: Math.max(1, Math.round(high)) };
  const days = (hours: number): number => Math.max(0.5, Math.round((hours / HOURS_PER_DAY) * 2) / 2);
  return { unit: 'days', low: days(low), high: days(high) };
}

/** Uma tarefa que vale estimar: aberta, ainda sem estimativa (ou com uma de mais de uma semana). */
export function wantsEstimate(task: Pick<Task, 'stage' | 'estimate'>, now: Date): boolean {
  if (task.stage === 'done') return false;
  if (!task.estimate) return true;
  if (task.estimate.status === 'running') return false;
  return now.getTime() - new Date(task.estimate.at).getTime() > 7 * 86_400_000;
}

/** As tarefas feitas só neste computador, do jeito que a estimativa compara. As de card vêm do Azure. */
export function finishedHere(tasks: readonly Task[], systems: readonly SystemDef[]): FinishedWork[] {
  return tasks.flatMap((task) => {
    if (task.stage !== 'done' || task.cardId !== undefined) return [];
    const startedAt = task.origin?.createdAt ?? task.history[task.history.length - 1]?.at;
    if (!startedAt) return [];
    const system = systems.find((each) => each.id === task.systemId);
    return [
      {
        id: task.id,
        title: task.title,
        ...(task.cardType ? { type: task.cardType } : {}),
        ...(task.systemId ? { systemId: task.systemId } : {}),
        ...(system ? { project: system.cards.azureProject } : {}),
        startedAt,
        finishedAt: task.lastActivityAt,
      },
    ];
  });
}
