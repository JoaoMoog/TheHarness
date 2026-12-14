import type { Settings } from '../model';
import type { AutoAgentId, AutoModes } from '../ai/autopilot';

/**
 * Nada sai do app sem a pessoa aprovar (0.44.0). Abrir um pull request,
 * criar ou mudar um card, escrever um comentário, postar no Teams, rodar uma
 * pipeline: tudo o que o Maestro faria sozinho vira um pedido de aprovação na
 * caixa do sino, e só acontece quando a pessoa aprova. Ler e consultar segue
 * livre.
 *
 * A pessoa pode liberar um tipo de ação para rodar sozinho, um por um, e isso
 * é sempre uma escolha dela: nada vem liberado.
 *
 * Os tipos com uma escolha própria (o modo do agente, uma variável com
 * "fazer") usam essa escolha: "fazer" é a liberação. Os que não tinham
 * escolha (os cards, a volta do hotfix, desligar o ambiente do PR) ficam em
 * `Settings.alone`.
 *
 * A primeira vez que esta versão abre (`Settings.consent` ausente), o "fazer"
 * que vinha de antes, escolhido ou de fábrica, volta para "propor"
 * (`withConsentMigrated`): a pessoa pediu que tudo passe por ela agora.
 */

/** Cada tipo de ação que pode ser liberada para rodar sozinha. */
export type AloneKind =
  | 'bug'
  | 'buildFix'
  | 'flaky'
  | 'prReplies'
  | 'cardMessages'
  | 'branchSync'
  | 'testPlan'
  | 'driftBack'
  | 'hotfixBack'
  | 'homologPost'
  | 'teamsCard'
  | 'incidentCard'
  | 'cards'
  | 'prEnvOff';

/** A ordem da lista de "Deixar rodar sozinho": a do caminho de uma tarefa. */
export const ALONE_KINDS: readonly AloneKind[] = [
  'teamsCard',
  'cards',
  'bug',
  'cardMessages',
  'branchSync',
  'prReplies',
  'buildFix',
  'flaky',
  'testPlan',
  'homologPost',
  'prEnvOff',
  'hotfixBack',
  'driftBack',
  'incidentCard',
];

/** Os agentes automáticos que escrevem fora do app (ou mexem na branch da pessoa): o "fazer" deles é a liberação. */
export const GATED_AGENTS: ReadonlySet<AutoAgentId> = new Set<AutoAgentId>(['bug', 'flaky', 'prReplies', 'cardMessages', 'branchSync', 'testPlan', 'driftBack']);

/** As variáveis com "fazer" que agem fora do app sozinhas, e o tipo de cada uma. */
export const GATED_VARIABLES: Readonly<Record<string, AloneKind>> = {
  BUILD_CORRECAO_IA: 'buildFix',
  TEAMS_HOMOLOGACAO: 'homologPost',
  TEAMS_CARD: 'teamsCard',
  PRODUCAO_ERRO_CARD: 'incidentCard',
};

/** De onde vem a liberação de cada tipo. */
export type AloneLever = { kind: 'agent'; agent: AutoAgentId } | { kind: 'variable'; name: string } | { kind: 'setting' };

export function leverOf(kind: AloneKind): AloneLever {
  if (GATED_AGENTS.has(kind as AutoAgentId)) return { kind: 'agent', agent: kind as AutoAgentId };
  const name = Object.entries(GATED_VARIABLES).find(([, each]) => each === kind)?.[0];
  return name ? { kind: 'variable', name } : { kind: 'setting' };
}

/** Os tipos sem escolha própria, liberados em `Settings.alone`. */
const SETTING_KINDS: ReadonlySet<AloneKind> = new Set(ALONE_KINDS.filter((kind) => leverOf(kind).kind === 'setting'));

/** Um tipo sem escolha própria (os cards, a volta do hotfix, desligar o ambiente) pode rodar sozinho: só se a pessoa liberou. */
export const mayActAlone = (settings: Pick<Settings, 'alone'> | undefined, kind: AloneKind): boolean => Boolean(settings?.alone?.includes(kind));

/** Lê a lista guardada: só os tipos sem escolha própria, sem repetir. */
export function readAlone(value: unknown): AloneKind[] {
  if (!Array.isArray(value)) return [];
  return ALONE_KINDS.filter((kind) => SETTING_KINDS.has(kind) && value.includes(kind));
}

/** A versão da regra "tudo pede aprovação" já aplicada aos dados. */
export const CONSENT_VERSION = 1;

/**
 * A primeira abertura desta versão: o "fazer" de antes, nos agentes e nas
 * variáveis, deixa de valer (o que agia sozinho passa a pedir aprovação).
 * Devolve os agentes e os valores que ficam, e o que mudou, para contar.
 */
export function withConsentMigrated<V extends { value: string }>(
  settings: Settings,
  variables: Record<string, V>,
): { settings: Settings; variables: Record<string, V>; changed: string[] } {
  if ((settings.consent ?? 0) >= CONSENT_VERSION) return { settings, variables, changed: [] };
  const changed: string[] = [];
  const agents: AutoModes = {};
  for (const [id, mode] of Object.entries(settings.agents ?? {}) as Array<[AutoAgentId, AutoModes[AutoAgentId]]>) {
    if (mode === 'fazer' && GATED_AGENTS.has(id)) changed.push(id);
    else if (mode) agents[id] = mode;
  }
  const kept: Record<string, V> = {};
  for (const [name, value] of Object.entries(variables)) {
    if (GATED_VARIABLES[name] && value.value.trim().toLowerCase() === 'fazer') changed.push(name);
    else kept[name] = value;
  }
  return { settings: { ...settings, agents, consent: CONSENT_VERSION }, variables: kept, changed };
}
