import type { Snapshot } from '../snapshot';
import type { Task } from '../model';
import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { redactSecrets } from '../../kernel/redact';
import { startOfDay } from '../../kernel/time';
import { liveAtOf, requesterOf } from './tell-requester';
import { t } from '../../presentation/textos';

/**
 * O roteiro da demo da sprint: o que subiu no período, quem pediu cada coisa,
 * a ordem sugerida e o que mostrar em cada item, para a reunião de revisão.
 * Sem IA, o roteiro sai das regras (agrupado por sistema, o maior primeiro);
 * com IA, ela escolhe a ordem e escreve o que mostrar, só a partir do que os
 * cards dizem, e a resposta é conferida aqui.
 */

/** Onde a tarefa está: no ar, ou ainda em homologação (vale mostrar, com aviso). */
export type DemoWhere = 'prod' | 'hml';

/** Uma tarefa que pode entrar na demo, com o que o app sabe dela. */
export interface DemoCandidate {
  taskId: string;
  cardId?: number;
  title: string;
  /** O tipo do card ("User Story", "Bug"…), quando se sabe. */
  type?: string;
  system?: string;
  who?: string;
  summary: string;
  acceptance: string[];
  where: DemoWhere;
  /** Quando chegou lá. */
  at: string;
}

/** Um passo do roteiro: o item, na ordem, e o que mostrar. */
export interface DemoStep {
  taskId: string;
  cardId?: number;
  title: string;
  type?: string;
  system?: string;
  who?: string;
  where: DemoWhere;
  /** O que mostrar na tela, em uma ou duas frases. */
  show: string;
  /** Por que importa para quem assiste, em uma frase. */
  why?: string;
}

/** O roteiro inteiro, guardado até o próximo. */
export interface DemoScript {
  /** O período, em dias locais ("2026-12-01"). */
  from: string;
  to: string;
  withHomologation: boolean;
  at: string;
  by: 'ai' | 'rules';
  opening: string;
  steps: DemoStep[];
  closing: string;
  credits?: number;
  model?: string;
}

/** O pedido do roteiro: o período (em dias para trás) e se o que está em homologação entra. */
export interface DemoRequest {
  days: number;
  withHomologation: boolean;
}

/** Os períodos que a tela oferece, em dias: uma, duas ou três semanas (as sprints mais comuns). */
export const DEMO_PERIODS = [7, 14, 21] as const;
/** Até quantos itens vão para a IA e para o roteiro: uma demo não mostra mais que isso. */
export const DEMO_MAX_ITEMS = 25;

const toDay = (date: Date): string => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
};

/** O começo do período: `days` dias para trás, contando hoje, do começo do dia. */
export function demoStart(now: Date, days: number): Date {
  const start = startOfDay(now);
  start.setDate(start.getDate() - (days - 1));
  return start;
}

const typeOf = (task: Task): string | undefined => task.card?.type ?? task.cardType;
const isBug = (type: string | undefined): boolean => /bug|defeito|incidente/i.test(type ?? '');

/** O que entra na demo: o que chegou em produção no período e, se pedido, o que está em homologação e ainda não subiu. */
export function demoCandidates(snapshot: Pick<Snapshot, 'tasks' | 'releases' | 'systems'>, now: Date, request: DemoRequest, systemId: string | null = null): DemoCandidate[] {
  const since = demoStart(now, request.days).getTime();
  const out: DemoCandidate[] = [];
  for (const task of snapshot.tasks) {
    if (systemId !== null && task.systemId !== systemId) continue;
    if (task.handoff) continue;
    const live = liveAtOf(snapshot, task);
    let where: DemoWhere | undefined;
    let at: string | undefined;
    if (live && Date.parse(live.at) >= since && Date.parse(live.at) <= now.getTime()) {
      where = 'prod';
      at = live.at;
    } else if (!live && request.withHomologation && task.promotions.hml.status === 'live' && task.promotions.hml.updatedAt && Date.parse(task.promotions.hml.updatedAt) >= since) {
      where = 'hml';
      at = task.promotions.hml.updatedAt;
    }
    if (!where || !at) continue;
    const system = snapshot.systems.find((each) => each.id === task.systemId)?.name;
    const who = requesterOf(task);
    const type = typeOf(task);
    out.push({
      taskId: task.id,
      ...(task.cardId !== undefined ? { cardId: task.cardId } : {}),
      title: task.title,
      ...(type ? { type } : {}),
      ...(system ? { system } : {}),
      ...(who ? { who } : {}),
      summary: task.summary,
      acceptance: task.acceptance,
      where,
      at,
    });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at)).slice(-DEMO_MAX_ITEMS);
}

/** O que mostrar, pelas regras: os critérios de aceite (o que o card prometeu), ou a primeira frase do pedido. */
function plainShow(candidate: DemoCandidate): string {
  const criteria = candidate.acceptance.map((line) => line.trim()).filter(Boolean).slice(0, 2);
  if (criteria.length > 0) return criteria.join('; ');
  const first = candidate.summary.split(/(?<=[.!?])\s+/)[0]?.trim();
  return first || candidate.title;
}

const stepOf = (candidate: DemoCandidate, show: string, why?: string): DemoStep => ({
  taskId: candidate.taskId,
  ...(candidate.cardId !== undefined ? { cardId: candidate.cardId } : {}),
  title: candidate.title,
  ...(candidate.type ? { type: candidate.type } : {}),
  ...(candidate.system ? { system: candidate.system } : {}),
  ...(candidate.who ? { who: candidate.who } : {}),
  where: candidate.where,
  show,
  ...(why ? { why } : {}),
});

/**
 * A ordem das regras: por sistema (o que tem mais itens primeiro), dentro dele
 * o que é novo antes das correções, e o que ainda está em homologação no fim.
 */
export function plainOrder(candidates: readonly DemoCandidate[]): DemoCandidate[] {
  const bySystem = new Map<string, number>();
  for (const each of candidates) bySystem.set(each.system ?? '', (bySystem.get(each.system ?? '') ?? 0) + 1);
  return [...candidates].sort(
    (a, b) =>
      Number(a.where === 'hml') - Number(b.where === 'hml') ||
      (bySystem.get(b.system ?? '') ?? 0) - (bySystem.get(a.system ?? '') ?? 0) ||
      (a.system ?? '').localeCompare(b.system ?? '') ||
      Number(isBug(a.type)) - Number(isBug(b.type)) ||
      a.at.localeCompare(b.at),
  );
}

/** O roteiro sem IA. */
export function plainDemoScript(candidates: readonly DemoCandidate[], request: DemoRequest, now: Date): DemoScript {
  const ordered = plainOrder(candidates);
  const people = [...new Set(ordered.flatMap((each) => (each.who ? [each.who] : [])))];
  return {
    from: toDay(demoStart(now, request.days)),
    to: toDay(now),
    withHomologation: request.withHomologation,
    at: now.toISOString(),
    by: 'rules',
    opening: t.people.demo.plainOpening(ordered.length, people),
    steps: ordered.map((each) => stepOf(each, plainShow(each))),
    closing: t.people.demo.plainClosing,
  };
}

const said = (value: unknown, max: number): string => redactSecrets(cleanText(value, max, { oneLine: true }));

/**
 * A resposta da IA, conferida: só tarefas que estavam na lista, sem repetir,
 * cada uma com o que mostrar. O que a IA esqueceu entra no fim, pelas regras,
 * para nada que subiu ficar de fora. Sem nenhum item que valha, a resposta não vale.
 */
export function readDemoAnswer(raw: unknown, candidates: readonly DemoCandidate[], request: DemoRequest, now: Date): DemoScript | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer) || !Array.isArray(answer['steps'])) return null;
  const known = new Map(candidates.map((each) => [each.taskId, each]));
  const seen = new Set<string>();
  const steps: DemoStep[] = [];
  for (const entry of answer['steps']) {
    if (!isRecord(entry)) continue;
    const id = typeof entry['id'] === 'string' ? entry['id'] : '';
    const candidate = known.get(id);
    if (!candidate || seen.has(id)) continue;
    const show = said(entry['show'], 300);
    if (!show) continue;
    seen.add(id);
    const why = said(entry['why'], 200);
    steps.push(stepOf(candidate, show, why || undefined));
  }
  if (steps.length === 0) return null;
  for (const candidate of plainOrder(candidates)) if (!seen.has(candidate.taskId)) steps.push(stepOf(candidate, plainShow(candidate)));
  const plain = plainDemoScript(candidates, request, now);
  return {
    ...plain,
    by: 'ai',
    opening: said(answer['opening'], 400) || plain.opening,
    steps,
    closing: said(answer['closing'], 300) || plain.closing,
  };
}

const dayMonth = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

/** O roteiro em Markdown, para colar no Teams, no e-mail ou nas anotações da reunião. */
export function demoMarkdown(script: DemoScript): string {
  const d = t.people.demo;
  return [
    `### ${d.mdTitle(dayMonth(script.from), dayMonth(script.to))}`,
    '',
    script.opening,
    '',
    ...script.steps.flatMap((step, index) => [
      `${index + 1}. **${step.cardId !== undefined ? `#${step.cardId} ` : ''}${step.title}**${[step.system, step.who ? d.askedBy(step.who) : null, step.where === 'hml' ? d.inHomologation : null]
        .filter(Boolean)
        .map((part) => ` · ${part}`)
        .join('')}`,
      `   - ${d.mdShow}: ${step.show}`,
      ...(step.why ? [`   - ${d.mdWhy}: ${step.why}`] : []),
    ]),
    '',
    script.closing,
  ].join('\n');
}
