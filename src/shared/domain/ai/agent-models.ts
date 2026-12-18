import type { AiProviderId, Settings } from '../model';
import type { AgentId, AgentLevels, AgentModelChoice, AgentModels, AiModelCatalog, AiModelInfo, ModelLevel, ModelPrice, ModelRole, ModelStrength, RoleModels, WorkWeight } from './model';
import { MODEL_LEVELS } from './model';

/**
 * O modelo de IA de cada agente. O app pede ao GitHub Copilot do usuário a
 * lista de modelos que a conta da pessoa tem, e cada agente usa
 * um modelo do tamanho do trabalho dele:
 *
 * - trabalho pesado (corrigir código, revisar código): o mais forte, com o
 *   raciocínio no alto; no Copilot, a Fusion no nível High quando a conta tem;
 * - trabalho médio (ler o código, reproduzir um bug, roteiro de teste): um
 *   modelo equilibrado, com raciocínio médio;
 * - trabalho leve (ler mensagens do Teams, escrever um texto curto): o mais
 *   barato da lista, com raciocínio baixo.
 *
 * A sugestão sai dos dados da lista (categoria, preço, níveis de raciocínio),
 * nunca de nomes fixos. A pessoa pode trocar o modelo de qualquer agente na
 * tela Agentes; o que ela escolhe vale até ela voltar ao sugerido.
 */

/** O peso do trabalho de cada agente. */
export const AGENT_WEIGHT: Readonly<Record<AgentId, WorkWeight>> = {
  organizer: 'light',
  writer: 'light',
  'pipeline-explainer': 'light',
  prevalidator: 'medium',
  reproducer: 'medium',
  tester: 'medium',
  analyst: 'medium',
  cloudformation: 'heavy',
  'release-reviewer': 'medium',
  'code-reviewer': 'heavy',
  fixer: 'heavy',
  helper: 'light',
};

/* -------------------------------------------------- os três níveis (0.36.0) */

/** O trabalho de cada nível: Econômico é o leve, Equilibrado o médio, Caprichado o pesado. */
export const LEVEL_WEIGHT: Readonly<Record<ModelLevel, WorkWeight>> = { economy: 'light', balanced: 'medium', premium: 'heavy' };
const WEIGHT_LEVEL: Readonly<Record<WorkWeight, ModelLevel>> = { light: 'economy', medium: 'balanced', heavy: 'premium' };

/** O nível de fábrica de um agente: o do tamanho do trabalho dele. */
export const defaultLevel = (agent: AgentId): ModelLevel => WEIGHT_LEVEL[AGENT_WEIGHT[agent]];

/** O nível que vale num agente: o que a pessoa escolheu, senão o de fábrica. */
export const agentLevelOf = (settings: Pick<Settings, 'agentLevels'> | undefined, agent: AgentId): ModelLevel => settings?.agentLevels?.[agent] ?? defaultLevel(agent);

/** Guarda o nível de um agente; o de fábrica não fica guardado. */
export function withAgentLevel(levels: AgentLevels | undefined, agent: AgentId, level: ModelLevel): AgentLevels {
  const next: AgentLevels = { ...levels };
  if (level === defaultLevel(agent)) delete next[agent];
  else next[agent] = level;
  return next;
}

/** Lê os níveis de um arquivo de dados: só agentes e níveis conhecidos. */
export function readAgentLevels(value: unknown): AgentLevels | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const out: AgentLevels = {};
  for (const agent of Object.keys(AGENT_WEIGHT) as AgentId[]) {
    const level = (value as Record<string, unknown>)[agent];
    if (typeof level === 'string' && (MODEL_LEVELS as readonly string[]).includes(level)) out[agent] = level as ModelLevel;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** O raciocínio que cada peso pede. */
const WANTED_EFFORT: Readonly<Record<WorkWeight, string>> = { light: 'low', medium: 'medium', heavy: 'high' };

/** Os níveis de raciocínio conhecidos, do mais leve ao mais forte; um nível desconhecido fica no meio. */
const EFFORT_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const effortRank = (effort: string): number => {
  const at = EFFORT_ORDER.indexOf(effort.toLowerCase());
  return at === -1 ? EFFORT_ORDER.indexOf('medium') : at;
};

const PRICE_ORDER: readonly ModelPrice[] = ['low', 'medium', 'high', 'very_high'];
const STRENGTH_ORDER: readonly ModelStrength[] = ['light', 'balanced', 'strong'];

/* ------------------------------------------------- o modelo no pedido à IA */

/**
 * O modelo de um pedido à IA vai num texto só, porque todo pedido já leva um
 * `model`: "fusion#tier=high", "claude-opus-5.5#effort=high". O adaptador de
 * cada provedor lê de volta com `readModelSpec`. Um nome sem "#" é só o modelo,
 * como sempre foi.
 */
export function modelSpec(choice: AgentModelChoice): string {
  const extras = [choice.tier ? `tier=${choice.tier}` : '', choice.effort ? `effort=${choice.effort}` : ''].filter(Boolean);
  return extras.length > 0 ? `${choice.model}#${extras.join('&')}` : choice.model;
}

export function readModelSpec(spec: string | undefined): AgentModelChoice {
  const [model = '', extras = ''] = (spec ?? '').split('#', 2);
  const choice: AgentModelChoice = { model: model.trim() };
  for (const part of extras.split('&')) {
    const [key, value] = part.split('=', 2);
    if (!value) continue;
    if (key === 'tier') choice.tier = value;
    if (key === 'effort') choice.effort = value;
  }
  return choice;
}

/** A chave de um modelo da lista (ou de uma escolha): o id, mais o nível quando há um. */
export const modelKey = (model: Pick<AiModelInfo, 'id' | 'tier'> | AgentModelChoice): string => {
  const id = 'id' in model ? model.id : model.model;
  return model.tier ? `${id}:${model.tier}` : id;
};

/* ------------------------------------------------------------ a sugestão */

/** O nível de raciocínio mais perto do pedido que o modelo aceita: o mais forte até ele, senão o mais leve acima. */
export function effortFor(model: Pick<AiModelInfo, 'efforts'>, wanted: string | undefined): string | undefined {
  const efforts = model.efforts ?? [];
  if (!wanted || efforts.length === 0) return undefined;
  if (efforts.includes(wanted)) return wanted;
  const target = effortRank(wanted);
  const sorted = [...efforts].sort((a, b) => effortRank(a) - effortRank(b));
  return [...sorted].reverse().find((effort) => effortRank(effort) <= target) ?? sorted[0];
}

/** Quanto o modelo custa perto dos outros: o que o provedor diz, do mais preciso ao mais vago. */
function costOf(model: AiModelInfo): number {
  if (model.dollars) return model.dollars.input + model.dollars.output;
  if (typeof model.multiplier === 'number') return model.multiplier * 10;
  if (model.price) return (PRICE_ORDER.indexOf(model.price) + 1) * 10;
  return (STRENGTH_ORDER.indexOf(model.strength) + 1) * 10;
}

const strengthOf = (model: AiModelInfo): number => STRENGTH_ORDER.indexOf(model.strength);

/** Os modelos que dá para escolher: liberados, e de verdade (não um roteador). */
const concrete = (catalog: AiModelCatalog): AiModelInfo[] => catalog.models.filter((model) => !model.disabled && !model.router);

const routerOf = (catalog: AiModelCatalog, id: string, tier?: string): AiModelInfo | undefined =>
  catalog.models.find((model) => model.router && !model.disabled && model.id === id && (tier === undefined || model.tier === tier));

const withEffort = (model: AiModelInfo, weight: WorkWeight): AgentModelChoice => {
  const effort = effortFor(model, WANTED_EFFORT[weight]);
  return { model: model.id, ...(model.tier ? { tier: model.tier } : {}), ...(effort ? { effort } : {}) };
};

/** O modelo sugerido para um trabalho, escolhido pelos dados da lista. Sem lista (ou sem nada liberado), nenhum. */
export function suggestedModel(catalog: AiModelCatalog | undefined, weight: WorkWeight): AgentModelChoice | undefined {
  if (!catalog) return undefined;
  const models = concrete(catalog);
  const cheapest = [...models].sort((a, b) => costOf(a) - costOf(b) || strengthOf(a) - strengthOf(b));
  const strongest = [...models].sort((a, b) => strengthOf(b) - strengthOf(a) || Number(Boolean(b.efforts?.length)) - Number(Boolean(a.efforts?.length)) || costOf(b) - costOf(a));
  const auto = routerOf(catalog, 'auto');

  if (weight === 'heavy') {
    const fusion = routerOf(catalog, 'fusion', 'high') ?? routerOf(catalog, 'fusion', 'max');
    if (fusion) return withEffort(fusion, weight);
    const best = strongest[0];
    if (best) return withEffort(best, weight);
  } else if (weight === 'medium') {
    const balanced = cheapest.find((model) => model.strength === 'balanced');
    if (balanced) return withEffort(balanced, weight);
    const fusion = routerOf(catalog, 'fusion', 'standard');
    if (fusion) return withEffort(fusion, weight);
    // Sem um equilibrado: o mais forte entre os mais baratos (a metade de baixo da lista).
    const middle = cheapest[Math.floor((cheapest.length - 1) / 2)];
    if (middle) return withEffort(middle, weight);
  } else {
    const light = cheapest[0];
    if (light) return withEffort(light, weight);
  }
  return auto ? withEffort(auto, weight) : undefined;
}

/* -------------------------------------------------- o que vale num agente */

export interface AgentModel {
  choice: AgentModelChoice;
  /** `mine`: a pessoa fixou um modelo (em Avançado); `suggested`: o app escolheu pela lista, para o nível. */
  source: 'mine' | 'suggested';
  /** O nível que vale no agente (o modelo fixado passa na frente dele). */
  level: ModelLevel;
  /** A pessoa tinha escolhido um modelo que a lista não tem mais: o sugerido ficou no lugar. */
  gone?: AgentModelChoice;
}

type ModelSettings = (Pick<Settings, 'agentModels' | 'modelCatalogs'> & Partial<Pick<Settings, 'agentLevels' | 'roleModels'>>) | undefined;

/* ------------------------------------------------ os dois modelos (18/12) */

/** O que cada agente faz: código (escrever, corrigir, revisar) ou o resto. */
export const AGENT_ROLE: Readonly<Record<AgentId, ModelRole>> = {
  organizer: 'general',
  writer: 'general',
  'pipeline-explainer': 'general',
  prevalidator: 'general',
  reproducer: 'general',
  tester: 'general',
  analyst: 'general',
  cloudformation: 'code',
  'release-reviewer': 'general',
  'code-reviewer': 'code',
  fixer: 'code',
  helper: 'general',
};

/** O Haiku 5.5 da lista, pelo id ("claude-haiku-5.5", "claude-haiku-5-5"). */
const HAIKU = /haiku[-_. ]?5[-_. ]?5/i;

/**
 * O modelo de fábrica de cada papel, pela lista da conta: para código, a
 * Fusion no nível High (senão o mais forte); para o resto, o Haiku 5.5
 * (senão o mais barato). Sem lista, nenhum.
 */
export function defaultRoleModel(catalog: AiModelCatalog | undefined, role: ModelRole): AgentModelChoice | undefined {
  if (!catalog) return undefined;
  if (role === 'code') return levelModel(catalog, 'premium');
  const haiku = concrete(catalog).find((model) => HAIKU.test(model.id) || HAIKU.test(model.name));
  return haiku ? withEffort(haiku, 'light') : levelModel(catalog, 'economy');
}

/** O modelo que vale num papel: o que a pessoa escolheu (se a lista ainda tem), senão o de fábrica. */
export function roleModelOf(settings: ModelSettings, role: ModelRole): AgentModelChoice | undefined {
  const catalog = settings?.modelCatalogs?.copilot;
  const mine = settings?.roleModels?.[role];
  if (mine) {
    const listed = catalog?.models.find((model) => modelKey(model) === modelKey(mine));
    if (!catalog || (listed && !listed.disabled)) return mine;
  }
  return defaultRoleModel(catalog, role);
}

/** Guarda o modelo de um papel; `null` (ou igual ao de fábrica) volta ao de fábrica. */
export function withRoleModel(settings: ModelSettings, role: ModelRole, choice: AgentModelChoice | null): RoleModels {
  const all: RoleModels = { ...settings?.roleModels };
  const factory = defaultRoleModel(settings?.modelCatalogs?.copilot, role);
  if (choice && !(factory && modelSpec(factory) === modelSpec(choice))) all[role] = clean(choice);
  else delete all[role];
  return all;
}

/** Lê os dois modelos do arquivo de dados. */
export function readRoleModels(value: unknown): RoleModels | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const out: RoleModels = {};
  for (const role of ['code', 'general'] as const) {
    const choice = readChoice((value as Record<string, unknown>)[role]);
    if (choice) out[role] = choice;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * O modelo sugerido para um agente: com um nível escolhido à mão (Avançado),
 * o do nível; senão, o do papel dele (código ou o resto).
 */
function suggestionFor(settings: ModelSettings, provider: AiProviderId, agent: AgentId, level: ModelLevel, levelChosen: boolean): AgentModelChoice | undefined {
  const catalog = settings?.modelCatalogs?.[provider];
  if (levelChosen) return levelModel(catalog, level);
  return provider === 'copilot' ? roleModelOf(settings, AGENT_ROLE[agent]) : levelModel(catalog, level);
}

/** O modelo que um nível escolhe da lista. */
export const levelModel = (catalog: AiModelCatalog | undefined, level: ModelLevel): AgentModelChoice | undefined => suggestedModel(catalog, LEVEL_WEIGHT[level]);

/**
 * O modelo de um agente na IA dada: o que a pessoa fixou (se a lista ainda
 * tem), senão o do nível do agente. Sem lista nem modelo fixado, nenhum.
 */
export function agentModelOf(settings: ModelSettings, provider: AiProviderId, agent: AgentId): AgentModel | undefined {
  const catalog = settings?.modelCatalogs?.[provider];
  const mine = settings?.agentModels?.[provider]?.[agent];
  const level = agentLevelOf(settings, agent);
  const suggested = suggestionFor(settings, provider, agent, level, settings?.agentLevels?.[agent] !== undefined);
  if (mine) {
    const listed = catalog?.models.find((model) => modelKey(model) === modelKey(mine));
    if (!catalog || (listed && !listed.disabled)) return { choice: mine, source: 'mine', level };
    return suggested ? { choice: suggested, source: 'suggested', level, gone: mine } : undefined;
  }
  return suggested ? { choice: suggested, source: 'suggested', level } : undefined;
}

/** Guarda o modelo fixado num agente; `null` (ou igual ao do nível) volta ao do nível. */
export function withAgentModel(settings: ModelSettings, provider: AiProviderId, agent: AgentId, choice: AgentModelChoice | null, level: ModelLevel = agentLevelOf(settings, agent)): AgentModels {
  const all: AgentModels = { ...settings?.agentModels };
  const mine = { ...all[provider] };
  const suggested = suggestionFor(settings, provider, agent, level, settings?.agentLevels?.[agent] !== undefined || level !== defaultLevel(agent));
  const same = choice && suggested && modelSpec(choice) === modelSpec(suggested);
  if (choice && !same) mine[agent] = clean(choice);
  else delete mine[agent];
  if (Object.keys(mine).length > 0) all[provider] = mine;
  else delete all[provider];
  return all;
}

const clean = (choice: AgentModelChoice): AgentModelChoice => ({
  model: choice.model.slice(0, 200),
  ...(choice.tier ? { tier: choice.tier.slice(0, 40) } : {}),
  ...(choice.effort ? { effort: choice.effort.slice(0, 40) } : {}),
});

/** O modelo da lista que uma escolha aponta. */
export const listedModel = (catalog: AiModelCatalog | undefined, choice: AgentModelChoice): AiModelInfo | undefined =>
  catalog?.models.find((model) => modelKey(model) === modelKey(choice));

/* ------------------------------------------------------ ler do arquivo */

const isText = (value: unknown, max = 200): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;
/** Só o Copilot: as escolhas e as listas do Bedrock de antes da 0.34 ficam de fora ao ler. */
const PROVIDERS = ['copilot'] as const;
const AGENTS = Object.keys(AGENT_WEIGHT) as AgentId[];

function readChoice(value: unknown): AgentModelChoice | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  if (!isText(raw['model'])) return undefined;
  return { model: raw['model'], ...(isText(raw['tier'], 40) ? { tier: raw['tier'] } : {}), ...(isText(raw['effort'], 40) ? { effort: raw['effort'] } : {}) };
}

/** Lê as escolhas de um arquivo de dados: o que não é de um provedor e de um agente conhecidos fica de fora. */
export function readAgentModels(value: unknown): AgentModels | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const out: AgentModels = {};
  for (const provider of PROVIDERS) {
    const given = (value as Record<string, unknown>)[provider];
    if (!given || typeof given !== 'object') continue;
    const agents: Partial<Record<AgentId, AgentModelChoice>> = {};
    for (const agent of AGENTS) {
      const choice = readChoice((given as Record<string, unknown>)[agent]);
      if (choice) agents[agent] = choice;
    }
    if (Object.keys(agents).length > 0) out[provider] = agents;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

const STRENGTHS = new Set<string>(STRENGTH_ORDER);
const PRICES = new Set<string>(PRICE_ORDER);
const MAX_MODELS = 200;

function readModelInfo(value: unknown): AiModelInfo | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  if (!isText(raw['id']) || typeof raw['name'] !== 'string' || !STRENGTHS.has(String(raw['strength']))) return undefined;
  const efforts = Array.isArray(raw['efforts']) ? raw['efforts'].filter((effort): effort is string => isText(effort, 40)).slice(0, 10) : [];
  const dollars = raw['dollars'] as { input?: unknown; output?: unknown } | undefined;
  return {
    id: raw['id'],
    name: raw['name'].slice(0, 120) || raw['id'],
    strength: raw['strength'] as ModelStrength,
    ...(isText(raw['tier'], 40) ? { tier: raw['tier'] } : {}),
    ...(raw['router'] === true ? { router: true } : {}),
    ...(PRICES.has(String(raw['price'])) ? { price: raw['price'] as ModelPrice } : {}),
    ...(typeof raw['multiplier'] === 'number' && Number.isFinite(raw['multiplier']) ? { multiplier: raw['multiplier'] } : {}),
    ...(dollars && typeof dollars.input === 'number' && typeof dollars.output === 'number' ? { dollars: { input: dollars.input, output: dollars.output } } : {}),
    ...(efforts.length > 0 ? { efforts } : {}),
    ...(isText(raw['defaultEffort'], 40) ? { defaultEffort: raw['defaultEffort'] } : {}),
    ...(raw['disabled'] === true ? { disabled: true } : {}),
  };
}

/** Lê as listas de modelos de um arquivo de dados. */
export function readModelCatalogs(value: unknown): Settings['modelCatalogs'] {
  if (!value || typeof value !== 'object') return undefined;
  const out: NonNullable<Settings['modelCatalogs']> = {};
  for (const provider of PROVIDERS) {
    const given = (value as Record<string, unknown>)[provider] as Record<string, unknown> | undefined;
    if (!given || typeof given !== 'object' || typeof given['fetchedAt'] !== 'string' || !Array.isArray(given['models'])) continue;
    const models = given['models'].slice(0, MAX_MODELS).map(readModelInfo).filter((model): model is AiModelInfo => Boolean(model));
    out[provider] = { fetchedAt: given['fetchedAt'], models };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
