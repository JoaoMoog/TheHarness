/**
 * A ajuda que mora em cada bloco: o "O que é isso?" ao lado de cada título e o
 * glossário com as palavras do app. Aqui ficam só as regras: quais blocos e
 * palavras existem, que palavras cada bloco usa, e como achar uma palavra pela
 * busca. As frases ficam em `presentation/textos-help.ts`.
 */

/** Os blocos e telas que têm um "O que é isso?". */
export type HelpTopicId =
  // Os blocos da Sala de controle, na ordem em que os olhos leem a tela.
  | 'news'
  | 'tasks'
  | 'followUps'
  | 'team'
  | 'checkin'
  | 'myDay'
  | 'incidents'
  | 'timeline'
  | 'feed'
  | 'health'
  | 'services'
  | 'awsCost'
  | 'approvals'
  | 'forecasts'
  // Na tela da tarefa.
  | 'wiki'
  | 'homologGroup'
  // Em Aprender.
  | 'rework'
  | 'lessons'
  | 'slicing'
  // Em paralelo: a fila dos agentes, os ambientes de PR, o plano e o primeiro dia.
  | 'agentQueue'
  | 'prEnvironments'
  | 'weekPlan'
  | 'firstDay'
  // As telas.
  | 'promotions'
  | 'environments'
  | 'pipelines'
  | 'agents'
  | 'brain'
  | 'costs'
  | 'learning'
  | 'connections'
  | 'databases'
  | 'dataAnalysis'
  | 'cloudCheck'
  // A aba Agentes da tarefa numa lista só, e o que parou quando o app fechou.
  | 'taskAgents'
  | 'usage'
  // A arrumação (0.29.0): as funções, a caixa "Precisa de mim" e o custo num lugar só.
  | 'functions'
  | 'needsMe'
  | 'ready'
  | 'proof';

/** As palavras do glossário: as que o app usa num sentido só dele. */
export type GlossaryTermId =
  | 'subida'
  | 'promocao'
  | 'homologacao'
  | 'congelamento'
  | 'pipeline'
  | 'entrega'
  | 'card'
  | 'tarefa'
  | 'pedido'
  | 'onde-parei'
  | 'check-in'
  | 'agente'
  | 'fluxo-de-agentes'
  | 'automatico'
  | 'cerebro'
  | 'divergencia'
  | 'aviso-de-homologacao';

/** A ordem do glossário: do caminho até a produção, depois o trabalho do dia, depois a IA. */
export const GLOSSARY_ORDER: readonly GlossaryTermId[] = [
  'subida',
  'promocao',
  'homologacao',
  'aviso-de-homologacao',
  'congelamento',
  'pipeline',
  'divergencia',
  'entrega',
  'card',
  'tarefa',
  'pedido',
  'onde-parei',
  'check-in',
  'agente',
  'fluxo-de-agentes',
  'automatico',
  'cerebro',
];

/** As palavras do glossário que cada bloco usa: o "O que é isso?" leva a elas. */
export const TOPIC_TERMS: Readonly<Record<HelpTopicId, readonly GlossaryTermId[]>> = {
  news: ['card', 'pipeline', 'subida'],
  tasks: ['card', 'pedido', 'onde-parei'],
  team: ['aviso-de-homologacao', 'homologacao'],
  checkin: ['check-in'],
  followUps: ['pedido', 'card'],
  myDay: ['check-in', 'card'],
  incidents: ['card', 'subida', 'agente'],
  timeline: ['subida', 'pipeline', 'pedido'],
  feed: ['pipeline', 'divergencia', 'pedido'],
  health: ['homologacao', 'divergencia', 'subida'],
  services: ['card', 'agente'],
  awsCost: ['subida'],
  approvals: ['agente', 'automatico'],
  forecasts: ['card'],
  wiki: ['cerebro', 'card'],
  homologGroup: ['homologacao', 'subida', 'card'],
  rework: ['card', 'subida'],
  lessons: ['agente', 'cerebro'],
  slicing: ['card'],
  agentQueue: ['agente', 'automatico'],
  prEnvironments: ['homologacao', 'pipeline'],
  weekPlan: ['card', 'cerebro'],
  firstDay: ['cerebro', 'card'],
  promotions: ['subida', 'promocao', 'congelamento'],
  environments: ['homologacao', 'divergencia', 'promocao'],
  pipelines: ['pipeline'],
  agents: ['agente', 'fluxo-de-agentes', 'automatico'],
  brain: ['cerebro'],
  costs: ['agente', 'automatico', 'entrega'],
  learning: ['homologacao', 'subida', 'entrega', 'tarefa'],
  connections: [],
  databases: ['agente'],
  dataAnalysis: ['agente', 'pedido'],
  cloudCheck: ['agente', 'subida'],
  taskAgents: ['agente', 'fluxo-de-agentes', 'automatico'],
  usage: [],
  functions: [],
  needsMe: ['pedido', 'agente', 'automatico'],
  ready: ['homologacao', 'tarefa', 'card'],
  proof: [],
};

/** Tira acentos e caixa, para "promocao" achar "Promoção". */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .trim();
}

export interface GlossaryEntry {
  id: GlossaryTermId;
  term: string;
  meaning: string;
  /** Outros nomes que a pessoa pode procurar ("deploy" acha Subida). */
  aliases?: readonly string[];
  /**
   * As palavras que o app não usa nos textos dele no lugar desta: o glossário é
   * a regra, e um teste (tests/unit/vocabulario.test.ts) barra texto com elas.
   */
  avoid?: readonly string[];
}

/**
 * As palavras que batem com a busca, na ordem do glossário: primeiro as cujo
 * nome começa com a busca, depois as que têm uma palavra do nome começando com
 * ela, e por fim as que só a citam.
 */
export function searchGlossary<T extends GlossaryEntry>(entries: readonly T[], query: string): T[] {
  const wanted = fold(query);
  if (!wanted) return [...entries];
  const tiers: [T[], T[], T[]] = [[], [], []];
  for (const entry of entries) {
    const names = [entry.term, ...(entry.aliases ?? [])].map(fold);
    if (names.some((name) => name.startsWith(wanted))) tiers[0].push(entry);
    else if (names.some((name) => name.includes(` ${wanted}`))) tiers[1].push(entry);
    else if (names.some((name) => name.includes(wanted)) || fold(entry.meaning).includes(wanted)) tiers[2].push(entry);
  }
  return tiers.flat();
}
