import type { Snapshot } from '../snapshot';
import { deliveredIn, flowReport } from '../tasks/flow-time';
import type { FlowStep } from '../tasks/flow-time';
import { reworkReport } from '../tasks/bug-origin';
import { liveSince } from '../delivery/health';
import { t } from '../../presentation/textos';

/**
 * A retrospectiva pronta (0.50.0): no fim da sprint, os números de como foi
 * trabalhar, tirados do que o app já guarda (o caminho das tarefas, os bugs
 * que voltaram, os erros em produção, as Subidas), e três perguntas para a
 * conversa. O combinado da retro fica guardado e, na seguinte, o app mostra
 * se melhorou. As perguntas saem por regra; o Copilot só reescreve, quando a
 * pessoa pede.
 */

export const RETRO_PERIODS = [7, 14, 21] as const;

/** O que dá para combinar e medir na retro seguinte. */
export type RetroMetric = 'closed' | 'review-wait' | 'reworks' | 'incidents' | 'troubled';

export const RETRO_METRICS: readonly RetroMetric[] = ['closed', 'review-wait', 'reworks', 'incidents', 'troubled'];

/** Os números da sprint. */
export interface RetroNumbers {
  /** Tarefas entregues no período, e no período anterior. */
  closed: number;
  closedBefore: number;
  /** Em média, quantos dias úteis cada tarefa esperou revisão (uma casa decimal). */
  reviewWait: number;
  /** Bugs que voltaram de uma entrega e cards reabertos. */
  reworks: number;
  /** Erros em produção que viraram incidente. */
  incidents: number;
  /** Subidas com problema: revertidas, com saúde ruim ou que falharam. */
  troubled: number;
  /** Onde o trabalho mais esperou, e a fatia da espera toda (0 a 1). */
  bottleneck?: { step: FlowStep; share: number };
}

/** O combinado de uma retro: o que o time combinou e o número no dia, para comparar depois. */
export interface RetroAgreement {
  text: string;
  metric: RetroMetric;
  value: number;
  at: string;
}

export interface Retro {
  at: string;
  from: string;
  to: string;
  days: number;
  numbers: RetroNumbers;
  questions: string[];
  by: 'ai' | 'rules';
  /** O combinado da retro anterior, com o número de agora. */
  previous?: { agreement: RetroAgreement; now: number; better: boolean | null };
}

/** O que fica guardado: a última retro e o combinado dela. */
export interface RetroState {
  last?: Retro;
  agreement?: RetroAgreement;
}

const DAY = 86_400_000;

/** Quantas horas tem o dia de trabalho da pessoa (para mostrar a espera em dias). */
function dayHours(workday: { start: string; end: string }): number {
  const minutes = (time: string): number => {
    const [h, m] = time.split(':').map(Number);
    return (h ?? 0) * 60 + (m ?? 0);
  };
  const hours = (minutes(workday.end) - minutes(workday.start)) / 60;
  return hours > 0 ? hours : 8;
}

/** Os números de `days` dias até agora. */
export function retroNumbers(snapshot: Pick<Snapshot, 'tasks' | 'flowLog' | 'settings' | 'incidents' | 'releases'>, now: Date, days: number): RetroNumbers {
  const to = now.toISOString();
  const from = new Date(now.getTime() - days * DAY).toISOString();
  const before = new Date(now.getTime() - 2 * days * DAY).toISOString();
  const log = snapshot.flowLog ?? [];
  const flow = flowReport(snapshot, now, days);
  const review = flow.steps.find((step) => step.step === 'review');
  const reviewWait = review && review.tasks > 0 ? Math.round((review.hours / review.tasks / dayHours(snapshot.settings.workday)) * 10) / 10 : 0;
  const reworks = reworkReport(snapshot, now, days).cases.filter((each) => each.state !== 'suggested').length;
  const incidents = (snapshot.incidents ?? []).filter((incident) => incident.detectedAt >= from && incident.detectedAt <= to && incident.status !== 'ignored').length;
  const troubled = (snapshot.releases ?? []).filter((release) => {
    const at = release.status === 'live' ? liveSince(release) : (release.updatedAt ?? release.createdAt);
    if (at < from || at > to) return false;
    return Boolean(release.rollback) || release.status === 'failed' || release.status === 'pipeline-failed' || release.health?.worst === 'bad';
  }).length;
  return {
    closed: deliveredIn(snapshot.tasks, from, to, log).length,
    closedBefore: deliveredIn(snapshot.tasks, before, from, log).length,
    reviewWait,
    reworks,
    incidents,
    troubled,
    ...(flow.bottleneck ? { bottleneck: { step: flow.bottleneck.step, share: flow.bottleneck.share } } : {}),
  };
}

/** O número de uma medida. */
export function metricValue(numbers: RetroNumbers, metric: RetroMetric): number {
  switch (metric) {
    case 'closed':
      return numbers.closed;
    case 'review-wait':
      return numbers.reviewWait;
    case 'reworks':
      return numbers.reworks;
    case 'incidents':
      return numbers.incidents;
    case 'troubled':
      return numbers.troubled;
  }
}

/** Mais é melhor só para as entregas; nas outras, menos. `null` quando ficou igual. */
export function improved(metric: RetroMetric, before: number, now: number): boolean | null {
  if (before === now) return null;
  return metric === 'closed' ? now > before : now < before;
}

/** As três perguntas para a conversa, pela regra: os sinais mais fortes primeiro. */
export function retroQuestions(numbers: RetroNumbers, previous: Retro['previous']): string[] {
  const q = t.rituals.retro.questions;
  const out: string[] = [];
  if (previous) out.push(q.agreement(previous.agreement.text, t.rituals.retro.metric[previous.agreement.metric], previous.agreement.value, previous.now, previous.better));
  if (numbers.bottleneck && numbers.bottleneck.share >= 0.3) out.push(q.bottleneck(t.learning.flow.step[numbers.bottleneck.step] ?? numbers.bottleneck.step, Math.round(numbers.bottleneck.share * 100)));
  if (numbers.reworks > 0) out.push(q.reworks(numbers.reworks));
  if (numbers.incidents > 0 || numbers.troubled > 0) out.push(q.production(numbers.incidents, numbers.troubled));
  if (numbers.closed < numbers.closedBefore) out.push(q.fewer(numbers.closed, numbers.closedBefore));
  for (const fallback of [q.repeat, q.stop, q.oneThing]) if (out.length < 3) out.push(fallback);
  return out.slice(0, 3);
}

/** A retro de agora, pela regra. */
export function makeRetro(snapshot: Pick<Snapshot, 'tasks' | 'flowLog' | 'settings' | 'incidents' | 'releases' | 'retro'>, now: Date, days: number): Retro {
  const numbers = retroNumbers(snapshot, now, days);
  const agreement = snapshot.retro?.agreement;
  const previous = agreement ? { agreement, now: metricValue(numbers, agreement.metric), better: improved(agreement.metric, agreement.value, metricValue(numbers, agreement.metric)) } : undefined;
  return {
    at: now.toISOString(),
    from: new Date(now.getTime() - days * DAY).toISOString(),
    to: now.toISOString(),
    days,
    numbers,
    questions: retroQuestions(numbers, previous),
    by: 'rules',
    ...(previous ? { previous } : {}),
  };
}

/** Os fatos da retro em frases, para o Copilot reescrever as perguntas e para o texto do Teams. */
export function retroFacts(retro: Retro): string[] {
  const f = t.rituals.retro.facts;
  const n = retro.numbers;
  return [
    f.closed(n.closed, n.closedBefore),
    f.reviewWait(n.reviewWait),
    f.reworks(n.reworks),
    f.production(n.incidents, n.troubled),
    ...(n.bottleneck ? [f.bottleneck(t.learning.flow.step[n.bottleneck.step] ?? n.bottleneck.step, Math.round(n.bottleneck.share * 100))] : []),
    ...(retro.previous ? [f.agreement(retro.previous.agreement.text, t.rituals.retro.metric[retro.previous.agreement.metric], retro.previous.agreement.value, retro.previous.now)] : []),
  ];
}

/** As perguntas que o Copilot devolveu: três frases, cada uma uma pergunta. `null` quando não veio isso. */
export function readRetroAnswer(raw: unknown): string[] | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const list = (raw as Record<string, unknown>)['questions'];
  if (!Array.isArray(list)) return null;
  const questions = list.filter((each): each is string => typeof each === 'string' && each.trim().length > 5).map((each) => each.trim().slice(0, 240));
  return questions.length >= 2 ? questions.slice(0, 3) : null;
}

/** O texto da retro para copiar ou postar no grupo do time. */
export function retroText(retro: Retro): string {
  const r = t.rituals.retro;
  return [r.textTitle(retro.from, retro.to), '', ...retroFacts(retro).map((fact) => `- ${fact}`), '', r.forTalkText, ...retro.questions.map((question, index) => `${index + 1}. ${question}`)].join('\n');
}

/** Lê a retro guardada; o que não se entende fica de fora. */
export function readRetroState(value: unknown): RetroState | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const raw = value as Record<string, unknown>;
  const agreementRaw = raw['agreement'] as Record<string, unknown> | undefined;
  const agreement =
    agreementRaw && typeof agreementRaw['text'] === 'string' && RETRO_METRICS.includes(agreementRaw['metric'] as RetroMetric) && typeof agreementRaw['value'] === 'number' && typeof agreementRaw['at'] === 'string'
      ? { text: agreementRaw['text'].slice(0, 200), metric: agreementRaw['metric'] as RetroMetric, value: agreementRaw['value'], at: agreementRaw['at'] }
      : undefined;
  const lastRaw = raw['last'] as Record<string, unknown> | undefined;
  const last =
    lastRaw && typeof lastRaw['at'] === 'string' && typeof lastRaw['from'] === 'string' && typeof lastRaw['numbers'] === 'object' && Array.isArray(lastRaw['questions'])
      ? (lastRaw as unknown as Retro)
      : undefined;
  if (!agreement && !last) return undefined;
  return { ...(last ? { last } : {}), ...(agreement ? { agreement } : {}) };
}
