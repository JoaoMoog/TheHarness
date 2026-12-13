import type { AiProviderId, Settings } from '../model';
import type { AgentId, AgentModelChoice, AgentModels, AiModelCatalog, AiModelInfo, ModelPrice, ModelStrength, WorkWeight } from './model';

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
  /** `mine`: a pessoa escolheu; `suggested`: o app sugeriu pela lista. */
  source: 'mine' | 'suggested';
  /** A pessoa tinha escolhido um modelo que a lista não tem mais: o sugerido ficou no lugar. */
  gone?: AgentModelChoice;
}

type ModelSettings = Pick<Settings, 'agentModels' | 'modelCatalogs'> | undefined;

/** O modelo de um agente na IA dada: o que a pessoa escolheu (se a lista ainda tem), senão o sugerido. Sem lista nem escolha, nenhum. */
export function agentModelOf(settings: ModelSettings, provider: AiProviderId, agent: AgentId): AgentModel | undefined {
  const catalog = settings?.modelCatalogs?.[provider];
  const mine = settings?.agentModels?.[provider]?.[agent];
  const suggested = suggestedModel(catalog, AGENT_WEIGHT[agent]);
  if (mine) {
    const listed = catalog?.models.find((model) => modelKey(model) === modelKey(mine));
    if (!catalog || (listed && !listed.disabled)) return { choice: mine, source: 'mine' };
    return suggested ? { choice: suggested, source: 'suggested', gone: mine } : undefined;
  }
  return suggested ? { choice: suggested, source: 'suggested' } : undefined;
}

/** Guarda a escolha da pessoa num agente; `null` (ou igual à sugerida) volta ao sugerido. */
export function withAgentModel(settings: ModelSettings, provider: AiProviderId, agent: AgentId, choice: AgentModelChoice | null): AgentModels {
  const all: AgentModels = { ...settings?.agentModels };
  const mine = { ...all[provider] };
  const suggested = suggestedModel(settings?.modelCatalogs?.[provider], AGENT_WEIGHT[agent]);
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
