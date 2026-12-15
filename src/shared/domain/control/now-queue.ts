import type { Snapshot } from '../snapshot';
import type { Task } from '../model';
import type { NextAction, RouteOptions } from '../tasks/route';
import { nextAction } from '../tasks/route';
import type { Suggestion } from '../tasks/next';
import { dayLogStatus } from '../checkin/day-log';
import { interruptedWork } from '../ai/resume';
import type { Interrupted } from '../ai/resume';
import type { NeedItem, NeedTone } from './needs-me';
import type { DayMoment } from './moment';
import type { Recipe, RecipeSuggestion } from '../habits/recipes';
import { recipeSuggestion, releaseForRecipe, stepsOn } from '../habits/recipes';
import { cardReleases } from '../rituals/delivery-card';

/**
 * "Agora" (0.30.0): a coisa mais importante do momento, grande, no alto da
 * Sala, com o botão que resolve. Resolveu, aparece a próxima. Quem abre o app
 * não precisa decidir por onde ir.
 *
 * A fila junta o que já existia em lugares diferentes, sem inventar nada: a
 * caixa "Precisa de mim" (`needs-me`), o próximo passo da tarefa atual
 * (`tasks/route`), a sugestão de "Por onde começo?" (`tasks/next`) e, conforme
 * o momento do dia, a daily (manhã) e o registro do dia (fim do dia).
 * "Depois" tira um item da frente só por hoje; ele volta amanhã, ou antes, se a
 * pessoa pedir para ver a fila inteira.
 */

export type NowItem = { id: string; weight: number; tone: NeedTone } & (
  | { kind: 'need'; need: NeedItem }
  /** O próximo passo da tarefa atual, o mesmo do alto da tela da tarefa. */
  | { kind: 'task'; task: Task; action: NextAction }
  /** Sem tarefa atual: a sugestão de "Por onde começo?". */
  | { kind: 'suggest'; task: Task; suggestion: Suggestion }
  /** De manhã: a daily está pronta para ler ou copiar. */
  | { kind: 'daily' }
  /** No fim do dia: registrar o que foi feito, enquanto está fresco. */
  | { kind: 'log-day' }
  /** Trabalho de agente que parou quando o app fechou e o Automático não vai retomar sozinho (`domain/ai/resume`). */
  | { kind: 'resume'; work: Interrupted[] }
  /** Uma Subida foi ao ar e há receita para ela: rodar junta os passos em "Para aprovar" (0.50.0). */
  | { kind: 'recipe-run'; recipe: Recipe; releaseId: string; release: string }
  /** A pessoa repetiu os mesmos passos depois de 3 Subidas: guardar como receita? */
  | { kind: 'recipe-suggest'; suggestion: RecipeSuggestion }
  /** Uma Subida foi ao ar bem e o cartão de entrega ainda não saiu (e nenhuma receita cuida dele). */
  | { kind: 'delivered'; releaseId: string; release: string }
);

/** O peso de cada coisa que não vem da caixa (que já traz o dela: 100 um erro, 75 prazo vencido, 60 aprovar, 50 revisar). */
export const NOW_WEIGHT = {
  logDay: 85,
  /** Trabalho de agente parado: logo depois de aprovar (60), antes do próximo passo da tarefa. */
  resume: 58,
  daily: 80,
  task: 55,
  taskWaiting: 40,
  suggest: 30,
  /** Rodar a receita: logo depois de aprovar (60), antes de retomar trabalho parado. */
  recipeRun: 59,
  recipeSuggest: 35,
  delivered: 32,
} as const;

/** Passos que não pedem nada da pessoa: o próximo passo é esperar. */
const PASSIVE: ReadonlySet<NextAction['kind']> = new Set(['none', 'wait']);

export interface NowInput {
  needs: readonly NeedItem[];
  now: Date;
  moment?: DayMoment;
  /** A tarefa atual (o foco), quando há. */
  current?: Task;
  routeOptions?: RouteOptions;
  /** A sugestão de "Por onde começo?", calculada na tela (ela sabe da agenda e das branches abertas). */
  suggestion?: Suggestion | null;
}

/** A fila do "Agora", a mais importante primeiro. */
export function nowQueue(snapshot: Pick<Snapshot, 'tasks' | 'settings' | 'dayLog' | 'releases' | 'didLog'>, input: NowInput): NowItem[] {
  const { needs, now, moment, current, routeOptions, suggestion } = input;
  const items: NowItem[] = needs.map((need) => ({ kind: 'need', id: need.id, weight: need.weight, tone: need.tone, need }));

  if (current && current.stage !== 'done') {
    const action = nextAction(current, routeOptions);
    if (!PASSIVE.has(action.kind)) {
      const waiting = action.kind === 'wait-client';
      items.push({ kind: 'task', id: `task:${current.id}:${action.kind}`, weight: waiting ? NOW_WEIGHT.taskWaiting : NOW_WEIGHT.task, tone: 'info', task: current, action });
    }
  } else if (suggestion && moment !== 'evening') {
    const task = snapshot.tasks.find((each) => each.id === suggestion.taskId);
    if (task) items.push({ kind: 'suggest', id: `suggest:${task.id}`, weight: NOW_WEIGHT.suggest, tone: 'info', task, suggestion });
  }

  // O que parou quando o app fechou: uma linha só, com todos os trabalhos.
  const work = interruptedWork(snapshot);
  if (work.length > 0) items.push({ kind: 'resume', id: `resume:${work.map((each) => each.runId).join(',')}`, weight: NOW_WEIGHT.resume, tone: 'warn', work });

  items.push(...habitItems(snapshot, now));

  if (moment === 'morning') items.push({ kind: 'daily', id: 'daily', weight: NOW_WEIGHT.daily, tone: 'info' });
  if (moment === 'evening') {
    const status = dayLogStatus(snapshot, now);
    if (status !== 'done' && status !== 'off' && status !== 'not-today') items.push({ kind: 'log-day', id: 'log-day', weight: NOW_WEIGHT.logDay, tone: 'info' });
  }

  // Um erro em produção (100) passa na frente de tudo; o resto, pelo peso, e no empate o que veio da caixa primeiro.
  return items.map((item, index) => ({ item, index })).sort((a, b) => b.item.weight - a.item.weight || a.index - b.index).map(({ item }) => item);
}

/** Receitas e cartão de entrega: no máximo uma linha de cada, sem repetir o que a receita já faz. */
function habitItems(snapshot: Pick<Snapshot, 'settings' | 'releases' | 'didLog'>, now: Date): NowItem[] {
  const items: NowItem[] = [];
  const recipes = snapshot.settings.recipes ?? [];
  const runs = recipes.flatMap((recipe) => {
    const release = releaseForRecipe(snapshot, recipe, now);
    return release ? [{ recipe, release }] : [];
  });
  const first = runs[0];
  if (first) items.push({ kind: 'recipe-run', id: `recipe:${first.recipe.id}@${first.release.id}`, weight: NOW_WEIGHT.recipeRun, tone: 'info', recipe: first.recipe, releaseId: first.release.id, release: first.release.name });
  const suggestion = recipeSuggestion(snapshot, now);
  if (suggestion) items.push({ kind: 'recipe-suggest', id: `recipe-suggest:${suggestion.key}`, weight: NOW_WEIGHT.recipeSuggest, tone: 'info', suggestion });
  const covered = new Set(runs.filter(({ recipe }) => stepsOn(recipe).includes('delivery-card')).map(({ release }) => release.id));
  const posted = new Set((snapshot.didLog ?? []).filter((mark) => mark.step === 'delivery-card').map((mark) => mark.releaseId));
  const delivered = cardReleases(snapshot, now).find((release) => !covered.has(release.id) && !posted.has(release.id));
  if (delivered) items.push({ kind: 'delivered', id: `delivered:${delivered.id}`, weight: NOW_WEIGHT.delivered, tone: 'info', releaseId: delivered.id, release: delivered.name });
  return items;
}

/** A fila sem o que a pessoa deixou para depois hoje. Se tudo foi para depois, nada fica na frente. */
export function withoutSkipped(queue: readonly NowItem[], skipped: ReadonlySet<string>): NowItem[] {
  return queue.filter((item) => !skipped.has(item.id));
}
