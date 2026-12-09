import type { Snapshot } from '../snapshot';
import type { EnvironmentId, Task } from '../model';
import type { CardField } from './card-change';
import { cardChangeOf, fieldsOf } from './card-change';
import { waitingReviews } from '../review/review-requests';
import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { redactSecrets } from '../../kernel/redact';

/**
 * "Novidades": o que mudou desde a última vez que a pessoa olhou, em vez de ela
 * caçar pelo Azure, pelos e-mails e pelas pipelines. O app junta sozinho o que
 * aconteceu (cards novos e mudados, pull requests esperando, builds que
 * quebraram, subidas, o que a IA terminou) e diz por onde começar. A IA, quando
 * está ligada, resume tudo em duas frases e põe em ordem; sem ela, a ordem vem
 * das regras abaixo.
 */

/** Até quanto tempo para trás as novidades vão, mesmo depois de dias fora: o resto já é história. */
export const NEWS_MAX_DAYS = 3;
/** Sem nenhuma visita anotada: as novidades das últimas 24 horas. */
export const NEWS_FIRST_HOURS = 24;
/** Quantos passos o "Comece por" mostra. */
export const START_HERE = 3;
/** Uma nova leitura da IA, com novidades diferentes, espera pelo menos isto desde a anterior. */
export const BRIEFING_EVERY_MS = 10 * 60_000;

export type NewsItem = {
  /** Estável entre leituras: a mesma novidade tem o mesmo id. */
  id: string;
  at: string;
  /** Quanto pesa para "por onde começar": maior é mais urgente; 0 é só para saber. */
  weight: number;
} & (
  | { kind: 'card-arrived'; taskId: string }
  | { kind: 'card-changed'; taskId: string; fields: CardField[] }
  | { kind: 'review-waiting'; requestId: string }
  | { kind: 'build-broke'; runId: string; taskId?: string }
  | { kind: 'fix-ready'; taskId: string }
  | { kind: 'fix-failed'; taskId: string }
  | { kind: 'questions'; taskId: string; count: number }
  | { kind: 'promoted'; taskId: string; environment: EnvironmentId }
  | { kind: 'promotion-failed'; taskId: string; environment: EnvironmentId }
  | { kind: 'release-live'; releaseId: string }
  | { kind: 'release-failed'; releaseId: string }
);

export type NewsKind = NewsItem['kind'];

/** O que a IA disse sobre as novidades: um resumo e a ordem para começar. */
export interface BriefingAi {
  /** As novidades que ela leu: outras novidades pedem outra leitura. */
  key: string;
  status: 'running' | 'done' | 'failed';
  at: string;
  /** Duas frases: o que aconteceu e o que importa. */
  headline?: string;
  /** Por onde começar: a novidade e o que fazer, na ordem. */
  steps?: Array<{ id: string; text: string }>;
  problem?: string;
  credits?: number;
  model?: string;
}

/** As novidades da pessoa: desde quando contam, e o que a IA disse delas. */
export interface Briefing {
  /** A última vez que a pessoa disse "Visto". */
  seenAt?: string;
  ai?: BriefingAi;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Desde quando contam as novidades: a última visita, nunca mais do que alguns dias atrás. */
export function newsSince(briefing: Briefing | undefined, now: Date): Date {
  const oldest = new Date(now.getTime() - NEWS_MAX_DAYS * DAY);
  if (!briefing?.seenAt) return new Date(now.getTime() - NEWS_FIRST_HOURS * HOUR);
  const seen = new Date(briefing.seenAt);
  return Number.isNaN(seen.getTime()) || seen < oldest ? oldest : seen;
}

const after = (iso: string | undefined, since: Date): boolean => Boolean(iso) && new Date(iso as string) > since;

/** Perguntas da pré-validação que a pessoa ainda não respondeu. */
function openQuestions(task: Task): number {
  const run = task.prevalidation;
  if (!run || run.status !== 'done') return 0;
  return run.findings.filter((finding) => finding.section === 'questions' && !finding.verdict).length;
}

/** Pesa mais o que é da tarefa que a pessoa já está fazendo. */
const mine = (task: Task | undefined, focusId: string | undefined): number => (task?.id === focusId ? 15 : task?.stage === 'doing' ? 8 : 0);

/**
 * O que aconteceu desde `since`, o mais urgente primeiro. Com um sistema
 * escolhido, só o dele.
 */
export function buildNews(snapshot: Snapshot, since: Date, systemId: string | null): NewsItem[] {
  const inSystem = (id: string | undefined): boolean => systemId === null || id === systemId;
  const tasks = snapshot.tasks.filter((task) => inSystem(task.systemId));
  const taskOf = (id: string | undefined): Task | undefined => (id ? snapshot.tasks.find((task) => task.id === id) : undefined);
  const focus = snapshot.focus?.taskId;
  const items: NewsItem[] = [];

  for (const task of tasks) {
    // Um card novo some daqui quando a pessoa o abre (como a etiqueta "Card novo").
    if (task.card?.arrivedAt && after(task.card.arrivedAt, since) && task.stage !== 'done') {
      items.push({ id: `arrived:${task.id}`, kind: 'card-arrived', taskId: task.id, at: task.card.arrivedAt, weight: 40 + (task.priority === 1 ? 20 : 0) });
    }
    // Uma mudança no card fica até a pessoa dizer "Entendi", mesmo que seja anterior à última visita.
    const diff = cardChangeOf(task);
    if (diff && task.cardChange) {
      const fields = fieldsOf(diff);
      const textual = fields.some((field) => field === 'summary' || field === 'acceptance' || field === 'title');
      items.push({
        id: `changed:${task.id}:${task.cardChange.since}`,
        kind: 'card-changed',
        taskId: task.id,
        fields,
        at: task.cardChange.at,
        weight: (textual ? 55 : 35) + mine(task, focus) + (fields.includes('dueOn') ? 10 : 0),
      });
    }
    const fix = task.fix;
    if (fix?.status === 'done' && after(fix.finishedAt, since)) {
      items.push({ id: `fix:${task.id}:${fix.runId}`, kind: 'fix-ready', taskId: task.id, at: fix.finishedAt as string, weight: 70 + mine(task, focus) });
    }
    if (fix?.status === 'failed' && after(fix.finishedAt, since)) {
      items.push({ id: `fix-failed:${task.id}:${fix.runId}`, kind: 'fix-failed', taskId: task.id, at: fix.finishedAt as string, weight: 45 + mine(task, focus) });
    }
    const questions = openQuestions(task);
    if (questions > 0 && after(task.prevalidation?.finishedAt, since)) {
      items.push({ id: `questions:${task.id}:${task.prevalidation?.finishedAt}`, kind: 'questions', taskId: task.id, count: questions, at: task.prevalidation?.finishedAt as string, weight: 50 + mine(task, focus) });
    }
  }

  for (const request of waitingReviews(snapshot, systemId)) {
    if (!after(request.createdAt, since)) continue;
    items.push({ id: `review:${request.id}`, kind: 'review-waiting', requestId: request.id, at: request.createdAt, weight: 60 });
  }

  const pipelines = new Set(snapshot.pipelines.filter((pipeline) => inSystem(pipeline.systemId)).map((pipeline) => pipeline.id));
  // Uma pipeline que quebrou e já passou de novo não é mais novidade: vale a execução mais nova de cada branch.
  const latest = new Map<string, (typeof snapshot.runs)[number]>();
  for (const run of snapshot.runs) {
    const key = `${run.pipelineId}:${run.branch}`;
    const known = latest.get(key);
    if (!known || run.startedAt > known.startedAt) latest.set(key, run);
  }
  for (const run of latest.values()) {
    if (run.status !== 'failed' || !pipelines.has(run.pipelineId) || !after(run.startedAt, since)) continue;
    const task = taskOf(run.taskId);
    items.push({ id: `run:${run.id}`, kind: 'build-broke', runId: run.id, ...(run.taskId ? { taskId: run.taskId } : {}), at: run.startedAt, weight: 80 + mine(task, focus) });
  }

  // As subidas vêm do histórico, que fica guardado: uma que terminou com o app fechado também aparece.
  const seenRelease = new Set<string>();
  for (const entry of snapshot.audit) {
    if (!after(entry.at, since) || !inSystem(entry.systemId)) continue;
    if (entry.kind === 'promotion') {
      for (const task of entry.tasks) {
        if (!snapshot.tasks.some((candidate) => candidate.id === task.id)) continue;
        if (entry.status === 'live') items.push({ id: `promoted:${task.id}:${entry.environment}:${entry.id}`, kind: 'promoted', taskId: task.id, environment: entry.environment, at: entry.at, weight: entry.environment === 'hml' ? 20 : 5 });
        if (entry.status === 'pipeline-failed') items.push({ id: `promotion-failed:${task.id}:${entry.environment}:${entry.id}`, kind: 'promotion-failed', taskId: task.id, environment: entry.environment, at: entry.at, weight: 75 });
      }
    }
    if (entry.kind === 'release' && entry.release) {
      const release = snapshot.releases.find((candidate) => candidate.name === entry.release);
      if (!release || seenRelease.has(release.id)) continue;
      // O registro mais novo de cada Subida diz como ela está (o histórico vem do mais novo para o mais antigo).
      seenRelease.add(release.id);
      if (entry.status === 'live') items.push({ id: `release:${release.id}:live`, kind: 'release-live', releaseId: release.id, at: entry.at, weight: 10 });
      if (entry.status === 'failed' || entry.status === 'pipeline-failed') items.push({ id: `release:${release.id}:failed`, kind: 'release-failed', releaseId: release.id, at: entry.at, weight: 85 });
    }
  }

  // Uma tarefa só aparece uma vez por tipo de novidade; o mais urgente primeiro, e entre iguais o mais novo.
  const unique = new Map(items.map((item) => [item.id, item]));
  return [...unique.values()].sort((a, b) => b.weight - a.weight || b.at.localeCompare(a.at));
}

/** O que pede uma ação da pessoa (o resto é só para saber). */
export const actionable = (item: NewsItem): boolean => item.weight >= 30;

/** "Comece por": as novidades que pedem algo, as mais urgentes primeiro. */
export function startHere(items: readonly NewsItem[]): NewsItem[] {
  return items.filter(actionable).slice(0, START_HERE);
}

/** A chave de um conjunto de novidades: o mesmo conjunto não pede outra leitura da IA. */
export function newsKey(items: readonly NewsItem[]): string {
  return items
    .map((item) => item.id)
    .sort()
    .join('|');
}

const MAX_HEADLINE = 400;
const MAX_STEP = 240;

/** A resposta da IA, conferida: o resumo é obrigatório; um passo só vale para uma novidade que existe. */
export function readBriefingAnswer(raw: unknown, ids: ReadonlySet<string>): Pick<BriefingAi, 'headline' | 'steps'> | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const headline = redactSecrets(cleanText(answer['headline'], MAX_HEADLINE, { oneLine: true }));
  if (!headline) return null;
  const steps: Array<{ id: string; text: string }> = [];
  for (const step of Array.isArray(answer['steps']) ? answer['steps'] : []) {
    if (!isRecord(step) || typeof step['id'] !== 'string' || !ids.has(step['id'])) continue;
    if (steps.some((each) => each.id === step['id'])) continue;
    const text = redactSecrets(cleanText(step['text'], MAX_STEP, { oneLine: true }));
    if (text) steps.push({ id: step['id'], text });
    if (steps.length >= START_HERE) break;
  }
  return { headline, steps };
}
