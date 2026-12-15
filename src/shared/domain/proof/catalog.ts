import type { ProofConnection, RealFeatureId, RehearsalTarget } from './model';

/**
 * Cada método dos serviços de fora e a função do app a que ele pertence. É o
 * que permite ao app anotar, sozinho, o que já rodou de verdade, e ao ensaio
 * saber o que escreve lá fora.
 *
 * Um método que não está aqui passa direto: não conta como uso nem é segurado.
 */

export type ServiceKey = 'azure' | 'repos' | 'teams' | 'calendar' | 'health' | 'datadog' | 'databases' | 'ai' | 'aws' | 'updater' | 'dependencies' | 'cloudformation' | 'probes';

export interface FeatureInfo {
  id: RealFeatureId;
  connection: ProofConnection;
  /** Escreve lá fora: o ensaio desta conexão segura. */
  writes?: RehearsalTarget;
}

export const FEATURES: readonly FeatureInfo[] = [
  { id: 'azure-read-cards', connection: 'azure' },
  { id: 'azure-create-card', connection: 'azure', writes: 'azure' },
  { id: 'azure-change-card', connection: 'azure', writes: 'azure' },
  { id: 'azure-comment', connection: 'azure', writes: 'azure' },
  { id: 'azure-attach', connection: 'azure', writes: 'azure' },
  { id: 'azure-wiki-read', connection: 'azure' },
  { id: 'azure-wiki-write', connection: 'azure', writes: 'azure' },
  { id: 'azure-read-prs', connection: 'azure' },
  { id: 'azure-pr', connection: 'azure', writes: 'azure' },
  { id: 'azure-pr-comment', connection: 'azure', writes: 'azure' },
  { id: 'azure-pr-vote', connection: 'azure', writes: 'azure' },
  { id: 'azure-read-pipelines', connection: 'azure' },
  { id: 'azure-run-pipeline', connection: 'azure', writes: 'azure' },
  { id: 'azure-scheduler', connection: 'azure', writes: 'azure' },
  { id: 'azure-approval-notice', connection: 'azure', writes: 'azure' },
  { id: 'git-push', connection: 'git', writes: 'git' },
  { id: 'teams-read', connection: 'teams' },
  { id: 'teams-approval-read', connection: 'teams' },
  { id: 'teams-post', connection: 'teams', writes: 'teams' },
  { id: 'teams-file', connection: 'teams', writes: 'teams' },
  { id: 'calendar-read', connection: 'calendar' },
  { id: 'calendar-block', connection: 'calendar', writes: 'calendar' },
  { id: 'aws-alarms', connection: 'aws' },
  { id: 'aws-logs', connection: 'aws' },
  { id: 'aws-cost', connection: 'aws' },
  { id: 'datadog-monitors', connection: 'datadog' },
  { id: 'datadog-logs', connection: 'datadog' },
  { id: 'db-test', connection: 'databases' },
  { id: 'db-query', connection: 'databases' },
  { id: 'db-dbeaver', connection: 'databases' },
  { id: 'aws-cfn-read', connection: 'aws' },
  { id: 'aws-cfn-change-set', connection: 'aws', writes: 'aws' },
  { id: 'copilot', connection: 'copilot' },
  { id: 'skills', connection: 'copilot' },
  { id: 'aws-sign-in', connection: 'bedrock' },
  { id: 'polly', connection: 'bedrock' },
  { id: 'mcp-server', connection: 'vscode' },
  { id: 'updater', connection: 'updater' },
  { id: 'libraries', connection: 'internet' },
];

const BY_ID = new Map(FEATURES.map((feature) => [feature.id, feature]));
export const featureInfo = (id: RealFeatureId): FeatureInfo => BY_ID.get(id)!;

/** As funções da IA: qualquer pedido conta, menos entrar e sair. */
const AI_METHODS = [
  'test',
  'listModels',
  'quota',
  'organize',
  'prevalidate',
  'interpretAnswer',
  'explainFailure',
  'explainChange',
  'writeBriefing',
  'explainCardChange',
  'describePullRequest',
  'writeReleaseNotes',
  'assist',
  'reproduce',
  'writeTestPlan',
  'writeAcceptanceTests',
  'fix',
  'reviewChanges',
  'analyzeData',
  'studyRepository',
] as const;

const each = (feature: RealFeatureId, methods: readonly string[]): Record<string, RealFeatureId> => Object.fromEntries(methods.map((method) => [method, feature]));

export const METHOD_FEATURES: Readonly<Record<ServiceKey, Readonly<Record<string, RealFeatureId>>>> = {
  azure: {
    ...each('azure-read-cards', ['discover', 'check', 'myCards', 'teamCards', 'card', 'cardTarget', 'cardTypes', 'findCreated', 'finishedCards', 'statesOf', 'cardNow', 'cardStatus', 'completedWork', 'comments']),
    ...each('azure-create-card', ['createCard']),
    ...each('azure-change-card', ['changeCard']),
    ...each('azure-comment', ['saveComment', 'deleteComment']),
    ...each('azure-attach', ['attachFile']),
    ...each('azure-wiki-read', ['wikis', 'wikiPage']),
    ...each('azure-wiki-write', ['saveWikiPage']),
    ...each('azure-read-prs', ['pullRequestThreads', 'usualReviewers', 'branches', 'pullRequestStatus', 'pullRequestInfo', 'reviewRequests', 'teamBranches', 'teamPullRequests', 'securityAlerts']),
    ...each('azure-pr', ['createPullRequest', 'clearAutoComplete', 'setAutoComplete', 'abandonPullRequest']),
    ...each('azure-pr-comment', ['pullRequestThread']),
    ...each('azure-pr-vote', ['voteOnPullRequest']),
    ...each('azure-read-pipelines', ['agentPools', 'pipelines', 'pipelineStages', 'pipelineRun', 'runFailureLog', 'teamBuilds', 'schedulerRun', 'homologNotices']),
    ...each('azure-run-pipeline', ['runPipeline', 'runPipelineWith']),
    ...each('azure-scheduler', ['ensureScheduler', 'queueScheduler', 'cancelRun']),
    ...each('azure-approval-notice', ['createHomologNotice', 'endHomologNotice']),
  },
  repos: each('git-push', ['prepareRevert', 'publishFix', 'pushBranch', 'updateDependencies', 'buildRelease', 'prepareBringBack']),
  teams: {
    ...each('teams-read', ['messagesSince', 'groupChats']),
    ...each('teams-approval-read', ['reactionsOf', 'readSheet']),
    ...each('teams-post', ['postToChat']),
    ...each('teams-file', ['shareFile']),
  },
  calendar: { ...each('calendar-read', ['meetings']), ...each('calendar-block', ['blockTime', 'endBlock']) },
  health: { alarms: 'aws-alarms', logErrors: 'aws-logs', costs: 'aws-cost' },
  datadog: { monitors: 'datadog-monitors', errorCounts: 'datadog-logs', errorLogs: 'datadog-logs' },
  databases: { test: 'db-test', query: 'db-query', tables: 'db-query', columns: 'db-query', readDbeaver: 'db-dbeaver' },
  ai: each('copilot', AI_METHODS),
  aws: { test: 'aws-sign-in', signIn: 'aws-sign-in' },
  // O especialista em CloudFormation: ler e validar é leitura; o rascunho (change set) cria algo na conta, mesmo que apagado em seguida.
  cloudformation: { whoAmI: 'aws-cfn-read', validate: 'aws-cfn-read', describeStack: 'aws-cfn-read', dryRun: 'aws-cfn-change-set' },
  probes: { cloudformation: 'aws-cfn-read', polly: 'polly', skills: 'skills', mcp: 'mcp-server' },
  updater: { check: 'updater' },
  dependencies: { check: 'libraries' },
};

/**
 * Se este pedido escreve lá fora. Quase sempre é o método que diz; o "só
 * perguntar se o Azure aceitaria" de um card novo (validateOnly) é leitura.
 */
export function writesOutside(service: ServiceKey, method: string, args: readonly unknown[]): RehearsalTarget | undefined {
  const feature = METHOD_FEATURES[service][method];
  if (!feature) return undefined;
  const target = featureInfo(feature).writes;
  if (!target) return undefined;
  if (service === 'azure' && method === 'createCard') {
    const options = args[4] as { validateOnly?: boolean } | undefined;
    if (options?.validateOnly) return undefined;
  }
  return target;
}
