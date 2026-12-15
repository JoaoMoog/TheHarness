import type { Snapshot } from '../snapshot';
import type { Release, Task, Variable } from '../model';
import type { ChatRequestDraft } from '../chat/model';
import { knownChatWith } from '../chat/intent';
import { liveSince } from '../delivery/health';
import { requesterOf, tellRequesterText } from '../delivery/tell-requester';
import { teamGroupOf } from '../rituals/team-group';
import { deliveryCardText } from '../rituals/delivery-card';
import { t } from '../../presentation/textos';

/**
 * Receitas (0.50.0): o Maestro percebe o que a pessoa repete depois de toda
 * Subida (concluir os cards, postar as notas no grupo do time, avisar quem
 * pediu, mandar o cartão de entrega) e oferece guardar isso como uma receita.
 * Rodar a receita não faz nada lá fora: ela só junta os pedidos, e cada um
 * espera em "Para aprovar" como um lote, que a pessoa aprova de uma vez ou um
 * por um. Sem IA: é conta sobre o que a pessoa fez (`DidMark`).
 */

export type RecipeStepKind = 'cards-done' | 'notes-teams' | 'tell-requesters' | 'delivery-card';

/** A ordem em que os passos aparecem e rodam. */
export const RECIPE_STEPS: readonly RecipeStepKind[] = ['cards-done', 'notes-teams', 'tell-requesters', 'delivery-card'];

export interface RecipeStep {
  kind: RecipeStepKind;
  on: boolean;
}

/** Quando a receita faz sentido. Hoje, só depois de uma Subida no ar. */
export type RecipeTrigger = 'release-live';

export interface Recipe {
  id: string;
  name: string;
  trigger: RecipeTrigger;
  steps: RecipeStep[];
  createdAt: string;
  /** As Subidas para as quais ela já rodou, as mais novas primeiro. */
  ranFor?: string[];
}

/** Uma coisa que a pessoa fez depois de uma Subida: o que alimenta as sugestões. Fica só neste computador. */
export interface DidMark {
  at: string;
  step: RecipeStepKind;
  releaseId: string;
}

/** Quantas vezes a mesma sequência precisa se repetir para virar sugestão. */
export const RECIPE_MIN_TIMES = 3;
/** Até quanto tempo depois da Subida conta como "depois da Subida". */
export const RECIPE_WINDOW_HOURS = 72;
/** Por quantos dias o registro fica. */
export const DID_LOG_DAYS = 90;
const DID_LOG_MAX = 400;
/** Uma receita só aparece para Subidas recentes. */
export const RECIPE_RELEASE_DAYS = 7;
/** Quantas receitas cabem. */
export const RECIPES_MAX = 8;
const RAN_KEPT = 20;

const HOUR = 3_600_000;
const DAY = 86_400_000;

/** A chave de uma sequência: os passos em ordem, sem repetição. */
export const stepsKey = (steps: readonly RecipeStepKind[]): string => RECIPE_STEPS.filter((step) => steps.includes(step)).join('+');

/** Os passos ligados de uma receita. */
export const stepsOn = (recipe: Pick<Recipe, 'steps'>): RecipeStepKind[] => RECIPE_STEPS.filter((kind) => recipe.steps.some((step) => step.kind === kind && step.on));

/** O registro com uma marca a mais (a mesma coisa para a mesma Subida conta uma vez), sem o que passou do prazo. */
export function withDid(log: readonly DidMark[] | undefined, mark: DidMark): DidMark[] {
  const since = Date.parse(mark.at) - DID_LOG_DAYS * DAY;
  const kept = (log ?? []).filter((each) => !(each.step === mark.step && each.releaseId === mark.releaseId) && Date.parse(each.at) >= since);
  return [mark, ...kept].slice(0, DID_LOG_MAX);
}

const isLive = (release: Release): boolean => release.status === 'live';

/** A Subida no ar que levou esta tarefa, quando ela é recente o bastante para contar. */
function liveReleaseWith(releases: readonly Release[], taskId: string, at: number): Release | undefined {
  return releases.find((release) => isLive(release) && release.taskIds.includes(taskId) && at - Date.parse(liveSince(release)) <= RECIPE_WINDOW_HOURS * HOUR && at >= Date.parse(liveSince(release)));
}

/**
 * O que a pessoa fez entre dois retratos e que conta para as receitas: concluiu
 * uma tarefa de uma Subida que acabou de ir ao ar, avisou quem pediu, ou um
 * post das notas ou do cartão de entrega foi aprovado. Nada é escrito por
 * outras telas: sai da comparação, como o histórico.
 */
export function withDidLog(before: Pick<Snapshot, 'tasks' | 'chatRequests' | 'didLog'>, next: Snapshot, now: string): Snapshot {
  const at = Date.parse(now);
  const releases = next.releases ?? [];
  const marks: DidMark[] = [];
  const old = new Map(before.tasks.map((task) => [task.id, task] as const));
  for (const task of next.tasks) {
    const was = old.get(task.id);
    if (!was) continue;
    if (task.stage === 'done' && was.stage !== 'done') {
      const release = liveReleaseWith(releases, task.id, at);
      if (release) marks.push({ at: now, step: 'cards-done', releaseId: release.id });
    }
    if (task.requesterTold?.how === 'told' && was.requesterTold?.at !== task.requesterTold.at) {
      const release = liveReleaseWith(releases, task.id, at);
      if (release) marks.push({ at: now, step: 'tell-requesters', releaseId: release.id });
    }
  }
  const waiting = new Set((before.chatRequests ?? []).filter((request) => request.status === 'waiting').map((request) => request.id));
  for (const request of next.chatRequests ?? []) {
    if (!waiting.has(request.id) || request.status !== 'done' || !request.releaseId) continue;
    if (request.origin === 'notes') marks.push({ at: now, step: 'notes-teams', releaseId: request.releaseId });
    if (request.origin === 'delivery') marks.push({ at: now, step: 'delivery-card', releaseId: request.releaseId });
  }
  if (marks.length === 0) return next;
  return { ...next, didLog: marks.reduce<DidMark[]>((log, mark) => withDid(log, mark), next.didLog ?? before.didLog ?? []) };
}

/* ---------------------------------------------------------------- sugestão */

export interface RecipeSuggestion {
  /** `stepsKey` dos passos: o que "Nunca sugerir isso" guarda. */
  key: string;
  steps: RecipeStepKind[];
  /** Quantas Subidas tiveram todos estes passos. */
  times: number;
  /** A Subida mais nova em que a pessoa fez isso. */
  lastReleaseId: string;
}

/** O que a pessoa fez depois de cada Subida (dentro da janela), por Subida. */
function stepsByRelease(snapshot: Pick<Snapshot, 'didLog' | 'releases'>): Map<string, Set<RecipeStepKind>> {
  const byId = new Map((snapshot.releases ?? []).map((release) => [release.id, release] as const));
  const out = new Map<string, Set<RecipeStepKind>>();
  for (const mark of snapshot.didLog ?? []) {
    const release = byId.get(mark.releaseId);
    if (!release) continue;
    const from = Date.parse(liveSince(release));
    const when = Date.parse(mark.at);
    if (when < from || when - from > RECIPE_WINDOW_HOURS * HOUR) continue;
    const set = out.get(mark.releaseId) ?? new Set<RecipeStepKind>();
    set.add(mark.step);
    out.set(mark.releaseId, set);
  }
  return out;
}

/**
 * A sequência que a pessoa repete depois das Subidas: os passos que aparecem
 * juntos em pelo menos `RECIPE_MIN_TIMES` Subidas, com dois passos ou mais.
 * Nada quando já há uma receita com os mesmos passos, quando a pessoa disse
 * "Nunca sugerir isso", ou quando "Agora não" ainda vale.
 */
export function recipeSuggestion(snapshot: Pick<Snapshot, 'didLog' | 'releases' | 'settings'>, now: Date): RecipeSuggestion | null {
  const byRelease = stepsByRelease(snapshot);
  if (byRelease.size < RECIPE_MIN_TIMES) return null;
  const known = new Set([...(snapshot.settings.recipes ?? []).map((recipe) => stepsKey(stepsOn(recipe))), ...(snapshot.settings.recipeNever ?? [])]);
  const later = snapshot.settings.recipeLater;
  const counts = new Map<RecipeStepKind, number>();
  for (const steps of byRelease.values()) for (const step of steps) counts.set(step, (counts.get(step) ?? 0) + 1);
  let steps = RECIPE_STEPS.filter((step) => (counts.get(step) ?? 0) >= RECIPE_MIN_TIMES);
  // Tira o passo menos frequente até sobrar uma sequência que se repete inteira.
  while (steps.length >= 2) {
    const together = [...byRelease.entries()].filter(([, done]) => steps.every((step) => done.has(step)));
    if (together.length >= RECIPE_MIN_TIMES) {
      const key = stepsKey(steps);
      if (known.has(key) || (later && later.key === key && Date.parse(later.until) > now.getTime())) return null;
      const releases = snapshot.releases ?? [];
      const last = together.map(([id]) => releases.find((release) => release.id === id)!).sort((a, b) => liveSince(b).localeCompare(liveSince(a)))[0]!;
      return { key, steps, times: together.length, lastReleaseId: last.id };
    }
    const weakest = [...steps].sort((a, b) => (counts.get(a) ?? 0) - (counts.get(b) ?? 0))[0]!;
    steps = steps.filter((step) => step !== weakest);
  }
  return null;
}

/** A receita nova, a partir da sugestão, com o nome de fábrica. */
export function recipeFrom(suggestion: Pick<RecipeSuggestion, 'steps'>, input: { id: string; name?: string; at: string }): Recipe {
  return {
    id: input.id,
    name: input.name?.trim().slice(0, 60) || t.habits.recipes.defaultName,
    trigger: 'release-live',
    steps: RECIPE_STEPS.map((kind) => ({ kind, on: suggestion.steps.includes(kind) })),
    createdAt: input.at,
  };
}

/** Lê as receitas guardadas: o que não se entende fica de fora. */
export function readRecipes(value: unknown): Recipe[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((entry): Recipe[] => {
      if (typeof entry !== 'object' || entry === null) return [];
      const raw = entry as Record<string, unknown>;
      if (typeof raw['id'] !== 'string' || typeof raw['name'] !== 'string' || !raw['name'].trim()) return [];
      const steps = Array.isArray(raw['steps'])
        ? (raw['steps'] as unknown[]).flatMap((step): RecipeStep[] => {
            const each = step as Record<string, unknown> | null;
            return each && RECIPE_STEPS.includes(each['kind'] as RecipeStepKind) ? [{ kind: each['kind'] as RecipeStepKind, on: each['on'] !== false }] : [];
          })
        : [];
      const full = RECIPE_STEPS.map((kind) => steps.find((step) => step.kind === kind) ?? { kind, on: false });
      if (!full.some((step) => step.on)) return [];
      const ranFor = Array.isArray(raw['ranFor']) ? (raw['ranFor'] as unknown[]).filter((id): id is string => typeof id === 'string').slice(0, RAN_KEPT) : [];
      return [
        {
          id: raw['id'],
          name: raw['name'].trim().slice(0, 60),
          trigger: 'release-live',
          steps: full,
          createdAt: typeof raw['createdAt'] === 'string' ? raw['createdAt'] : new Date(0).toISOString(),
          ...(ranFor.length > 0 ? { ranFor } : {}),
        },
      ];
    })
    .slice(0, RECIPES_MAX);
}

/** Lê o registro do que a pessoa fez. */
export function readDidLog(value: unknown): DidMark[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const marks = value.flatMap((entry): DidMark[] => {
    const raw = entry as Record<string, unknown> | null;
    if (!raw || typeof raw['at'] !== 'string' || typeof raw['releaseId'] !== 'string' || !RECIPE_STEPS.includes(raw['step'] as RecipeStepKind)) return [];
    return [{ at: raw['at'], step: raw['step'] as RecipeStepKind, releaseId: raw['releaseId'] }];
  });
  return marks.length > 0 ? marks.slice(0, DID_LOG_MAX) : undefined;
}

/* ------------------------------------------------------------------ rodar */

/** A Subida para a qual a receita roda agora: a mais nova no ar, recente, para a qual ela ainda não rodou. */
export function releaseForRecipe(snapshot: Pick<Snapshot, 'releases'>, recipe: Pick<Recipe, 'ranFor'>, now: Date): Release | undefined {
  // Só a Subida mais nova no ar: as anteriores já ficaram para trás (e a pessoa cuidou delas à mão).
  const newest = (snapshot.releases ?? [])
    .filter((release) => isLive(release) && now.getTime() - Date.parse(liveSince(release)) <= RECIPE_RELEASE_DAYS * DAY && !release.hotfix)
    .sort((a, b) => liveSince(b).localeCompare(liveSince(a)))[0];
  return newest && !(recipe.ranFor ?? []).includes(newest.id) ? newest : undefined;
}

/** Um passo que não entrou no lote, e por quê. */
export interface RecipeSkip {
  step: RecipeStepKind;
  why: 'no-group' | 'no-cards' | 'no-requesters' | 'no-chat';
  /** Quem ficou sem aviso (sem conversa conhecida no Teams). */
  who?: string[];
}

export interface RecipeDraft {
  step: RecipeStepKind;
  draft: ChatRequestDraft;
  origin: 'recipe' | 'notes' | 'delivery';
  /** A tarefa cuja pessoa que pediu é avisada. */
  tells?: string;
}

/** O texto das notas da Subida para o grupo do time: as notas de negócio, ou a lista das tarefas. */
export function notesPostText(release: Release, tasks: readonly Task[]): string {
  const said = release.notes?.text?.trim();
  if (said) return t.habits.notesPost(release.name, said);
  const lines = release.taskIds.flatMap((id) => {
    const task = tasks.find((each) => each.id === id);
    return task ? [`- ${task.title}${task.cardId === undefined ? '' : ` (#${task.cardId})`}`] : [];
  });
  return t.habits.notesPost(release.name, lines.join('\n'));
}

/**
 * Os pedidos que a receita junta para esta Subida, um por coisa lá fora (um
 * card, uma pessoa, um post), e o que ficou de fora. Nada sai daqui: quem
 * chama guarda os pedidos esperando a aprovação.
 */
export function recipeDrafts(
  snapshot: Pick<Snapshot, 'tasks' | 'releases' | 'inbox' | 'variables' | 'systems'>,
  recipe: Pick<Recipe, 'steps'>,
  release: Release,
  options: { cardImage?: string } = {},
): { drafts: RecipeDraft[]; skipped: RecipeSkip[] } {
  const drafts: RecipeDraft[] = [];
  const skipped: RecipeSkip[] = [];
  const group = teamGroupOf(snapshot.variables as Variable[]);
  const tasks = release.taskIds.flatMap((id) => snapshot.tasks.find((task) => task.id === id) ?? []);
  for (const step of stepsOn(recipe)) {
    if (step === 'cards-done') {
      const open = tasks.filter((task) => task.stage !== 'done' && task.cardId !== undefined);
      if (open.length === 0) skipped.push({ step, why: 'no-cards' });
      for (const task of open) drafts.push({ step, origin: 'recipe', draft: { kind: 'card-done', taskId: task.id } });
    } else if (step === 'notes-teams' || step === 'delivery-card') {
      if (!group) {
        skipped.push({ step, why: 'no-group' });
        continue;
      }
      const text = step === 'notes-teams' ? notesPostText(release, snapshot.tasks) : deliveryCardText(snapshot, release);
      const image = step === 'delivery-card' ? options.cardImage : undefined;
      drafts.push({ step, origin: step === 'notes-teams' ? 'notes' : 'delivery', draft: { kind: 'teams-post', to: group.chatName, chatId: group.chatId, text, ...(image ? { image } : {}) } });
    } else {
      const withRequester = tasks.filter((task) => requesterOf(task) && !task.requesterTold);
      if (withRequester.length === 0) {
        skipped.push({ step, why: 'no-requesters' });
        continue;
      }
      const missing: string[] = [];
      for (const task of withRequester) {
        const who = requesterOf(task)!;
        const chat = knownChatWith(snapshot, who);
        if (!chat) {
          missing.push(who);
          continue;
        }
        drafts.push({ step, origin: 'recipe', tells: task.id, draft: { kind: 'teams-message', to: chat.name, chatId: chat.chatId, text: tellRequesterText(snapshot, task, who) } });
      }
      if (missing.length > 0) skipped.push({ step, why: 'no-chat', who: [...new Set(missing)] });
    }
  }
  return { drafts, skipped };
}

/** A receita com mais uma Subida em que rodou. */
export const ranFor = (recipe: Recipe, releaseId: string): Recipe => ({ ...recipe, ranFor: [releaseId, ...(recipe.ranFor ?? []).filter((id) => id !== releaseId)].slice(0, RAN_KEPT) });
