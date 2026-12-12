import type { AwsCostReading, Release, SystemDef, Variable } from '../model';
import type { Snapshot } from '../snapshot';
import { variableValue } from '../connections/variables';
import { liveSince } from './health';

/**
 * O custo da AWS por sistema: o Cost Explorer diz quanto cada valor da tag de
 * custo (AWS_CUSTO_TAG, "sistema" por exemplo) custou por dia. O app junta por
 * semana, compara com a semana anterior e liga um aumento à Subida que veio
 * antes dele: "portal-api +40% desde terça".
 *
 * Puro: quem pergunta à AWS é `application/delivery/aws-cost`.
 */

/** Quantos dias o app pede ao Cost Explorer: duas semanas para comparar, mais uma para o "antes" de uma Subida. */
export const COST_DAYS = 21;
/** Um aumento abaixo disto (no custo médio por dia) não vira aviso, por maior que seja a porcentagem. */
export const MIN_DAILY_DIFF = 1;
/** Uma Subida mais velha que isto não explica um aumento de agora. */
const RELEASE_WINDOW_DAYS = 10;

export interface CostConfig {
  /** A tag de custo; sem ela, o custo por sistema fica desligado. */
  tagKey?: string;
  /** Quanto a mais (%) vira aviso. */
  alertPercent: number;
}

export function costConfig(variables: readonly Variable[]): CostConfig {
  const tagKey = variableValue(variables, 'AWS_CUSTO_TAG')?.trim();
  const percent = Number(variableValue(variables, 'AWS_CUSTO_ALERTA'));
  return { ...(tagKey ? { tagKey } : {}), alertPercent: Number.isFinite(percent) && percent >= 10 ? percent : 30 };
}

const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** O sistema de um valor da tag: o nome igual (sem acento, maiúscula ou espaço), o de um repositório dele, ou o começo do nome. */
export function systemOfTag(value: string, snapshot: Pick<Snapshot, 'systems' | 'repositories'>): SystemDef | undefined {
  const tag = plain(value);
  if (!tag) return undefined;
  const namesOf = (system: SystemDef): string[] => [system.name, system.id, ...snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id)).map((repository) => repository.name)].map(plain);
  return (
    snapshot.systems.find((system) => namesOf(system).includes(tag)) ??
    snapshot.systems.find((system) => namesOf(system).some((name) => name.length >= 3 && (tag.startsWith(`${name}-`) || name.startsWith(`${tag}-`))))
  );
}

/** "2026-12-10" de um momento, em UTC (o Cost Explorer conta os dias em UTC). */
export const utcDay = (date: Date): string => date.toISOString().slice(0, 10);
const addDays = (day: string, days: number): string => utcDay(new Date(new Date(`${day}T00:00:00Z`).getTime() + days * 86_400_000));

/**
 * De quando a quando pedir: desde o dia 1 do mês passado (para comparar o mês
 * com o anterior), e pelo menos os últimos COST_DAYS dias, até ontem (hoje
 * ainda está contando). O preço é por chamada, não por dia.
 */
export function costPeriod(now: Date): { start: string; end: string } {
  const end = utcDay(now);
  const lastMonth = utcDay(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)));
  const recent = addDays(end, -COST_DAYS);
  return { start: lastMonth < recent ? lastMonth : recent, end };
}

export interface SystemCost {
  /** O valor da tag ("" = recursos sem a tag). */
  tag: string;
  system?: SystemDef;
  /** Os últimos 7 dias completos. */
  week: number;
  /** Os 7 dias antes deles. */
  before: number;
  /** A mudança em %, quando havia custo antes. */
  change?: number;
  /** O custo por dia, do mais antigo ao mais novo (os últimos 14 dias), para o gráfico. */
  daily: number[];
}

/** Os dias completos da leitura, do mais antigo ao mais novo. */
const sortedDays = (reading: AwsCostReading): AwsCostReading['days'] => [...reading.days].sort((a, b) => a.day.localeCompare(b.day));

/** Quanto cada sistema custou na última semana e na anterior, os mais caros primeiro. */
export function costBySystem(reading: AwsCostReading, snapshot: Pick<Snapshot, 'systems' | 'repositories'>): SystemCost[] {
  const days = sortedDays(reading);
  const last = days.slice(-7);
  const previous = days.slice(-14, -7);
  const tags = new Set(days.flatMap((day) => Object.keys(day.costs)));
  const sum = (list: AwsCostReading['days'], tag: string): number => list.reduce((total, day) => total + (day.costs[tag] ?? 0), 0);
  return [...tags]
    .map((tag): SystemCost => {
      const week = sum(last, tag);
      const before = sum(previous, tag);
      const system = systemOfTag(tag, snapshot);
      return {
        tag,
        ...(system ? { system } : {}),
        week,
        before,
        ...(before > 0.01 ? { change: Math.round(((week - before) / before) * 100) } : {}),
        daily: days.slice(-14).map((day) => day.costs[tag] ?? 0),
      };
    })
    .filter((row) => row.week > 0.005 || row.before > 0.005)
    .sort((a, b) => b.week - a.week);
}

export interface CostJump {
  tag: string;
  system?: SystemDef;
  release: Pick<Release, 'id' | 'name'>;
  /** O dia em que a Subida entrou no ar (UTC). */
  since: string;
  /** Custo médio por dia antes e depois. */
  before: number;
  after: number;
  percent: number;
}

/**
 * Os aumentos que vieram depois de uma Subida: para cada Subida no ar há até
 * dez dias, a média por dia dos dias completos depois dela comparada à da
 * semana antes, nos valores da tag dos sistemas das tarefas dela. Um aumento
 * de `alertPercent`% ou mais (e de pelo menos MIN_DAILY_DIFF por dia) vira aviso.
 */
export function costJumps(reading: AwsCostReading, snapshot: Pick<Snapshot, 'systems' | 'repositories' | 'releases' | 'tasks'>, alertPercent: number, now: Date): CostJump[] {
  const days = sortedDays(reading);
  const tags = [...new Set(days.flatMap((day) => Object.keys(day.costs)))].filter(Boolean);
  const jumps: CostJump[] = [];
  const recent = (snapshot.releases ?? []).filter((release) => release.status === 'live' && now.getTime() - new Date(liveSince(release)).getTime() <= RELEASE_WINDOW_DAYS * 86_400_000);
  for (const release of recent) {
    const since = utcDay(new Date(liveSince(release)));
    const systems = new Set(release.taskIds.map((id) => snapshot.tasks.find((task) => task.id === id)?.systemId).filter(Boolean));
    const after = days.filter((day) => day.day > since);
    const before = days.filter((day) => day.day < since).slice(-7);
    if (after.length === 0 || before.length < 3) continue;
    for (const tag of tags) {
      const system = systemOfTag(tag, snapshot);
      if (!system || !systems.has(system.id)) continue;
      const mean = (list: AwsCostReading['days']): number => list.reduce((total, day) => total + (day.costs[tag] ?? 0), 0) / list.length;
      const was = mean(before);
      const now_ = mean(after);
      if (was <= 0.01 || now_ - was < MIN_DAILY_DIFF) continue;
      const percent = Math.round(((now_ - was) / was) * 100);
      if (percent < alertPercent) continue;
      jumps.push({ tag, system, release: { id: release.id, name: release.name }, since, before: was, after: now_, percent });
    }
  }
  // Um aumento por valor da tag: o da Subida mais recente antes dele.
  const byTag = new Map<string, CostJump>();
  for (const jump of jumps.sort((a, b) => b.since.localeCompare(a.since))) if (!byTag.has(jump.tag)) byTag.set(jump.tag, jump);
  return [...byTag.values()].sort((a, b) => b.percent - a.percent);
}

/** A chave de um aviso de aumento: o mesmo aumento, da mesma Subida, avisa uma vez só. */
export const jumpKey = (jump: Pick<CostJump, 'tag' | 'release'>): string => `aws-cost:${jump.release.id}:${jump.tag}`;

/** Os dias de uma resposta do Cost Explorer agrupada pela tag: "sistema$portal" vira "portal"; o "sistema$" vazio é o sem tag. */
export function readCostGroups(results: ReadonlyArray<{ day: string; estimated?: boolean; groups: ReadonlyArray<{ key: string; amount: number }> }>, tagKey: string): AwsCostReading['days'] {
  return results.map((result) => {
    const costs: Record<string, number> = {};
    for (const group of result.groups) {
      const value = group.key.startsWith(`${tagKey}$`) ? group.key.slice(tagKey.length + 1) : group.key;
      if (!Number.isFinite(group.amount)) continue;
      costs[value] = (costs[value] ?? 0) + group.amount;
    }
    return { day: result.day, costs, ...(result.estimated ? { estimated: true } : {}) };
  });
}
