import { mkdir, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import type { ConnectionMethod } from '@shared/domain/model';
import { ConnectError, PrevalidationError, isAbort } from '@shared/application/ports';
import type { AiService, AiSignIn, AssistInput, FixInput, PrevalidationInput, StepReporter } from '@shared/application/ports';
import { readFixAnswer, readReproduceAnswer } from '@shared/domain/ai/agents';
import { readPrevalidationAnswer } from '@shared/domain/ai/prevalidation';
import { ACCEPTANCE_SCHEMA, acceptancePrompt, cloudCheckPrompt, DATA_ANALYSIS_SCHEMA, dataAnalysisPrompt, fixSchemaFor, REPRODUCE_SCHEMA, SCREEN_TEST_TOOL, REVIEW_SCHEMA, TEST_PLAN_SCHEMA, STUDY_SCHEMA, fixPrompt, reproducePrompt, reviewPrompt, studyPrompt, testPlanPrompt } from './agent-prompts';
import { readStudyAnswer } from '@shared/domain/brain/study';
import { readTestPlanAnswer } from '@shared/domain/ai/test-plan';
import { CLOUD_CHECK_SCHEMA, readCloudCheckAnswer } from '@shared/domain/cloudformation/model';
import { readDataAnalysisAnswer } from '@shared/domain/databases/analysis';
import { readAcceptanceAnswer } from '@shared/domain/quality/acceptance';
import { readReviewAnswer } from '@shared/domain/review/pr-review';
import { WRITE_TOOLS, createCodeTools } from './code-tools';
import { BRIEFING_SCHEMA, CARD_CHANGE_SCHEMA, EXPLAIN_SCHEMA, FAILURE_SCHEMA, ORGANIZE_SCHEMA, PREVALIDATION_SCHEMA, PULL_REQUEST_TEXT_SCHEMA, RELEASE_NOTES_SCHEMA, PROOF_JUDGE_SCHEMA, briefingPrompt, cardChangePrompt, explainPrompt, failurePrompt, organizePrompt, prevalidationPrompt, pullRequestTextPrompt, releaseNotesPrompt, assistPrompt, assistSchema, proofJudgePrompt } from './prompts';
import type { ProofJudgeInput } from '@shared/application/ai/agent-proof';
import { readJudgeAnswer } from '@shared/domain/ai/agent-proof';
import { readGuard } from './read-guard';
import { clipResult, emptyRoot, externalProgress, externalToolsNote } from './external-tools';
import type { ExternalTool, ExternalToolsFactory } from './external-tools';
import type { AiModelInfo, ModelStrength } from '@shared/domain/model';
import type { DecisionAnswer } from '@shared/domain/ai/decisions';
import { readModelSpec } from '@shared/domain/ai/agent-models';
import type { AgentId } from '@shared/domain/model';
import { HELPER_DESCRIPTION, HELPER_NAME, helperPrompt } from './agent-support';
import type { AgentHelper, AgentSupport, AgentSupportFactory } from './agent-support';
import { CODE_COMPACTION, RUN_PROGRAM_TOOL, WRAP_UP_PROMPT, createMeter, dollarsPerMillion, flexOption, meterNote, shouldWrapUp } from './copilot-tokens';
import type { Meter, ModelBilling, SdkTokenPrices, TokenPriceUnit, TokenUse, UsageData } from './copilot-tokens';

/**
 * GitHub Copilot, pelo motor em que o Copilot CLI roda (o Copilot SDK da
 * Microsoft). O motor roda como um programa à parte, ao lado do app, com uma
 * pasta só dele; ele guarda o login do GitHub no Gerenciador de Credenciais do
 * próprio Windows, nunca nos arquivos do app.
 *
 * O login, nesta ordem: o token guardado em Ajustes › Administração; o login
 * que a pessoa já tem (o GitHub CLI, ou um "Conectar" anterior); senão o login
 * do próprio GitHub no navegador, ou um código para digitar lá.
 *
 * Toda sessão que o app abre para perguntar algo só pode responder: sem
 * ferramentas, sem comandos, sem arquivos, sem memória, sem instruções lidas
 * de lugar nenhum. A sessão da pré-validação também pode olhar arquivos,
 * buscar neles e listá-los, só dentro dos repositórios da tarefa (`read-guard`).
 */

/* --------------------------------------------------- as partes do SDK usadas */

/**
 * Um passo do login (`account.authenticate` do SDK 2.0.12+). `open-url`: o app
 * abre a página do GitHub; `device-code`: a pessoa digita o código; o login da
 * Microsoft (Entra) abre a própria janela e só responde no fim.
 */
export type LoginStep =
  | { kind: 'open-url'; url: string }
  | { kind: 'device-code'; userCode: string; verificationUri: string; expiresIn: number; interval: number }
  | { kind: 'plaintext-consent-required' }
  | { kind: 'completed'; account: LoginAccount }
  | { kind: 'failed'; reason: string; message: string };

/** A conta salva no fim do login (o `Account` do SDK), só o que o app usa. */
export interface LoginAccount {
  accountId: string;
  login: string;
  kind?: string;
  host?: string;
}

/** Como a pessoa entra no GitHub: github.com (pessoal, ou da empresa com SSO), o GitHub da empresa com domínio próprio, ou a conta gerenciada (EMU) pelo login da Microsoft. */
export type GithubLogin = 'github' | 'ghe' | 'entra';

/** O que o login pede ao motor para começar. A conta gerenciada (EMU) vem em dois passos: primeiro a Microsoft, depois a conta do GitHub derivada dela. */
export type LoginBegin =
  | { kind: 'gitHub'; method?: 'web' | 'device-code' }
  | { kind: 'gitHubEnterpriseCloud'; host: string; method?: 'web' | 'device-code' }
  | { kind: 'entra' }
  | { kind: 'entraEmu'; baseAccountId: string };

export interface LoginApi {
  begin(params: LoginBegin): Promise<{ flowId: string }>;
  advance(params: { flowId: string; allowPlaintext?: boolean }): Promise<LoginStep>;
  cancel(params: { flowId: string }): Promise<void>;
}

export interface SessionLike {
  readonly sessionId: string;
  rpc: {
    /** A conta desta sessão (experimental no SDK). */
    account?: {
      getActive(): Promise<{ accountId: string; login?: string } | null>;
      setActive(params: { accountId: string }): Promise<void>;
    };
    ui?: {
      handlePendingSessionLimitsExhausted(params: { requestId: string; response: { action: 'cancel' } }): Promise<unknown>;
    };
  };
  on(type: 'assistant.usage', handler: (event: { data: UsageData }) => void): () => void;
  on(type: 'session.compaction_start', handler: (event: { data: unknown }) => void): () => void;
  on(type: 'tool.execution_start', handler: (event: { data: { toolName: string; arguments?: unknown; mcpServerName?: string } }) => void): () => void;
  on(type: 'session_limits_exhausted.requested', handler: (event: { data: { requestId: string } }) => void): () => void;
  sendAndWait(options: { prompt: string; responseSchema?: Record<string, unknown>; attachments?: Array<{ type: 'blob'; data: string; mimeType: string; displayName?: string }> }, timeout?: number): Promise<{ data?: { content?: string } } | undefined>;
  /** Uma mensagem no meio do trabalho (o aviso antes do teto); motores antigos não têm. */
  send?(options: { prompt: string; source?: 'system'; mode?: 'immediate' | 'enqueue' }): Promise<unknown>;
  /** Para o que a sessão está fazendo, coisa que esperar a resposta não faz. */
  abort(): Promise<void>;
  disconnect(): Promise<void>;
}

/** O que o SDK diz de uma cota (`AccountQuotaSnapshot`), só o que o app usa. */
export interface QuotaSnapshot {
  isUnlimitedEntitlement: boolean;
  remainingPercentage: number;
  usageAllowedWithExhaustedQuota?: boolean;
  overageAllowedWithExhaustedQuota?: boolean;
  resetDate?: string;
}

/** A cota que importa para os agentes: as requisições premium (os modelos que não são o básico). */
export function premiumQuota(snapshots: Record<string, QuotaSnapshot | undefined>): { remainingPercent: number; resetAt?: string; unlimited: boolean; overageAllowed: boolean } | null {
  const premium = snapshots['premium_interactions'] ?? snapshots['premium_models'] ?? snapshots['chat'];
  if (!premium || !Number.isFinite(premium.remainingPercentage)) return null;
  const reset = premium.resetDate && !Number.isNaN(Date.parse(premium.resetDate)) ? new Date(premium.resetDate).toISOString() : undefined;
  return {
    remainingPercent: premium.remainingPercentage,
    ...(reset ? { resetAt: reset } : {}),
    unlimited: premium.isUnlimitedEntitlement === true,
    overageAllowed: premium.overageAllowedWithExhaustedQuota === true || premium.usageAllowedWithExhaustedQuota === true,
  };
}

export interface ClientLike {
  start(): Promise<void>;
  stop(): Promise<unknown>;
  getAuthStatus(): Promise<{ isAuthenticated: boolean; authType?: string; login?: string; host?: string; statusMessage?: string }>;
  listModels(): Promise<SdkModel[]>;
  /** A lista completa: os modelos e os níveis do Automático e da Fusion. Motores antigos não têm. */
  rpc?: {
    models?: {
      list(params: Record<string, unknown>): Promise<{ models: SdkModel[]; auto?: { tiers?: SdkAutoTier[] } }>;
      /** Em que unidade vem o preço por token de cada modelo (experimental no SDK). */
      listTokenPriceUnits?(params?: Record<string, unknown>): Promise<{ units?: Array<{ modelId: string; unit: TokenPriceUnit }> }>;
    };
    /** As perguntas rápidas de sim ou não (modelos de decisão, experimental no SDK 2.0.12+). Sem o recurso ligado na conta, dá erro `notEnabled`/`noModel`. */
    decisions?: {
      ask(params: Record<string, unknown>): Promise<{ model: string; answers: SdkDecisionAnswer[]; latencyMs?: number }>;
    };
    /** A cota da conta (experimental no SDK): as requisições premium, por tipo. Motores antigos não têm. */
    account?: {
      getQuota(params: Record<string, unknown>): Promise<{ quotaSnapshots: Record<string, QuotaSnapshot | undefined> }>;
      /** O login pelo navegador, por código ou pela Microsoft (SDK 2.0.12+): salva a conta no cofre do sistema. */
      authenticate?: LoginApi;
    };
  };
  createSession(config: Record<string, unknown>): Promise<SessionLike>;
  deleteSession?(sessionId: string): Promise<void>;
}

/** Uma resposta de um modelo de decisão (`DecisionAnswer` do SDK), só o que o app usa. */
export type SdkDecisionAnswer =
  | { kind: 'boolean'; name: string; probability: number }
  | { kind: 'choice'; name: string; value: string; tied?: boolean; probabilities?: Array<{ value: string; probability: number }> }
  | { kind: 'score' | 'refused'; name: string };

/** As respostas do SDK no formato do app: o que não é sim/não nem escolha vira "recusada". */
export function decisionAnswersOf(answers: readonly SdkDecisionAnswer[]): DecisionAnswer[] {
  return answers.map((answer): DecisionAnswer => {
    if (answer.kind === 'boolean' && typeof answer.probability === 'number') return { kind: 'boolean', name: answer.name, probability: answer.probability };
    if (answer.kind === 'choice' && typeof answer.value === 'string') {
      return { kind: 'choice', name: answer.name, value: answer.value, tied: answer.tied === true, probabilities: (answer.probabilities ?? []).filter((each) => typeof each.probability === 'number') };
    }
    return { kind: 'refused', name: answer.name };
  });
}

/** O tipo do erro de um `decisions.ask` (`DecisionErrorData.kind`), quando o motor diz. */
export function decisionErrorKind(error: unknown): string | undefined {
  const data = (error as { data?: { kind?: unknown } } | null)?.data;
  return typeof data?.kind === 'string' ? data.kind : undefined;
}

/** A conta não tem (ainda) as perguntas rápidas: a conversa de sempre decide, sem erro para a pessoa. */
const DECISIONS_OFF = new Set(['notEnabled', 'noModel', 'unauthenticated']);
/** Quanto o motor espera o modelo de decisão (o SDK aceita de 250 ms a 30 s). */
const DECISION_TIMEOUT_MS = 8000;

/** O que o SDK diz de cada modelo (`Model` do Copilot SDK), só o que o app usa. */
export interface SdkModel {
  id: string;
  name?: string;
  capabilities?: { supports?: { reasoningEffort?: boolean } };
  policy?: { state?: string };
  billing?: { multiplier?: number; tokenPrices?: SdkTokenPrices };
  /** "flex" aqui: o modelo aceita o processamento sem pressa, mais barato. */
  supportedServiceTiers?: string[];
  supportedReasoningEfforts?: string[];
  defaultReasoningEffort?: string;
  modelPickerCategory?: string;
  modelPickerPriceCategory?: string;
}

/** Um nível do Automático (`AutoTierDescriptor`): os da Fusion trazem `fusionTier`. */
export interface SdkAutoTier {
  id: string;
  displayName?: string;
  type?: string;
  fusionTier?: string;
  status?: { enabled?: boolean; pickerVisible?: boolean };
}

const STRENGTH_OF_CATEGORY: Readonly<Record<string, ModelStrength>> = { lightweight: 'light', versatile: 'balanced', powerful: 'strong' };
const PRICES: readonly string[] = ['low', 'medium', 'high', 'very_high'];

/** Quando o Copilot não diz a categoria: pelo nome, do jeito que os provedores costumam chamar os modelos. */
export function strengthByName(name: string): ModelStrength {
  if (/haiku|mini|nano|flash|lite|small/i.test(name)) return 'light';
  if (/opus|fable|mythos|ultra|\bmax\b|\bpro\b/i.test(name)) return 'strong';
  return 'balanced';
}

/**
 * A lista do Copilot nas palavras do app: os modelos de verdade, o Automático
 * e cada nível da Fusion que a conta tem. Nada de nomes fixos: o que a conta
 * não tem não aparece.
 */
export function catalogOf(models: readonly SdkModel[], tiers: readonly SdkAutoTier[] = [], billing: ReadonlyMap<string, ModelBilling> = new Map()): AiModelInfo[] {
  const out: AiModelInfo[] = [];
  for (const model of models) {
    if (!model.id) continue;
    const name = model.name || model.id;
    if (model.id === 'auto') {
      out.push({ id: 'auto', name, router: true, strength: 'balanced' });
      continue;
    }
    const efforts = model.capabilities?.supports?.reasoningEffort === false ? [] : (model.supportedReasoningEfforts ?? []);
    out.push({
      id: model.id,
      name,
      strength: STRENGTH_OF_CATEGORY[model.modelPickerCategory ?? ''] ?? strengthByName(`${model.id} ${name}`),
      ...(PRICES.includes(model.modelPickerPriceCategory ?? '') ? { price: model.modelPickerPriceCategory as AiModelInfo['price'] } : {}),
      ...(typeof model.billing?.multiplier === 'number' ? { multiplier: model.billing.multiplier } : {}),
      ...withDollars(dollarsPerMillion(billing.get(model.id))),
      ...(efforts.length > 0 ? { efforts } : {}),
      ...(efforts.length > 0 && model.defaultReasoningEffort ? { defaultEffort: model.defaultReasoningEffort } : {}),
      ...(model.policy?.state === 'disabled' ? { disabled: true } : {}),
    });
  }
  for (const tier of tiers) {
    if (!tier.fusionTier || tier.status?.enabled === false || tier.status?.pickerVisible === false) continue;
    if (out.some((model) => model.id === 'fusion' && model.tier === tier.fusionTier)) continue;
    out.push({ id: 'fusion', tier: tier.fusionTier, name: tier.displayName || `Copilot Fusion ${tier.fusionTier}`, router: true, strength: tier.fusionTier === 'standard' ? 'balanced' : 'strong' });
  }
  return out;
}

const withDollars = (dollars: { input: number; output: number } | undefined): { dollars?: { input: number; output: number } } => (dollars ? { dollars } : {});

/**
 * O preço por token e o flex de cada modelo, como o Copilot publica: o preço
 * vem sem unidade e a unidade vem à parte (sem ela, créditos).
 */
export function billingOf(models: readonly SdkModel[], units: ReadonlyArray<{ modelId: string; unit: TokenPriceUnit }> = []): Map<string, ModelBilling> {
  const unitOf = new Map(units.map((each) => [each.modelId, each.unit]));
  const out = new Map<string, ModelBilling>();
  for (const model of models) {
    if (!model.id) continue;
    out.set(model.id, {
      ...(model.billing?.tokenPrices ? { prices: model.billing.tokenPrices } : {}),
      unit: unitOf.get(model.id) ?? 'ai_credits',
      flex: (model.supportedServiceTiers ?? []).includes('flex'),
    });
  }
  return out;
}

/**
 * O modelo de um pedido na sessão do Copilot: "auto" fica com o próprio
 * Copilot; a Fusion vai com o nível ("fusion" e `fusionTier`, como o
 * `--fusion-tier` do CLI); o raciocínio vai em `inference.reasoningEffort`.
 */
export function modelOptions(spec: string | undefined): Record<string, unknown> {
  const { model, tier, effort } = readModelSpec(spec);
  if (!model || model === 'auto') return tier ? { model: 'auto', fusionTier: tier } : {};
  return {
    model,
    ...(model === 'fusion' && tier ? { fusionTier: tier } : {}),
    ...(effort && model !== 'fusion' ? { inference: { reasoningEffort: effort } } : {}),
  };
}

/** O nome do modelo para mostrar enquanto o Copilot não diz qual usou. */
const shownModel = (spec: string | undefined): string => {
  const { model, tier } = readModelSpec(spec);
  if (!model || model === 'auto') return '';
  return tier ? `${model} ${tier}` : model;
};

export interface ClientSettings {
  /** O programa do motor. */
  path: string;
  /** A pasta do próprio motor (o COPILOT_HOME dele). */
  home: string;
  /** O ambiente em que ele roda: o da pessoa, sem nenhum token. */
  env: Record<string, string>;
  token?: string;
  resolveProxy?: (url: string) => Promise<string | undefined>;
  proxyLogin?: () => { username: string; password: string } | undefined;
}

export type ClientMaker = (settings: ClientSettings) => Promise<ClientLike>;

/** O de verdade: o SDK, carregado só quando a IA é usada pela primeira vez. */
export const makeSdkClient: ClientMaker = async (settings) => {
  const { CopilotClient, RuntimeConnection } = await import('@microsoft/copilot-sdk');
  const client = new CopilotClient({
    mode: 'coding-agent',
    runtime: RuntimeConnection.forSpawnedStdio({ path: settings.path, env: settings.env, baseDirectory: settings.home }),
    github: settings.token ? { token: settings.token, useLoggedInUser: false } : { useLoggedInUser: true },
    ...(settings.resolveProxy || settings.proxyLogin
      ? {
          network: {
            ...(settings.resolveProxy ? { resolveProxy: (request: { url: string }) => settings.resolveProxy!(request.url) } : {}),
            ...(settings.proxyLogin ? { authenticateBasic: async () => settings.proxyLogin!() } : {}),
          },
        }
      : {}),
  } as ConstructorParameters<typeof CopilotClient>[0]);
  return client as unknown as ClientLike;
};

/* ----------------------------------------------------------------- regras */

/** Variáveis que levam um token do GitHub: o motor não pode pegar um do ambiente da própria pessoa. */
const TOKEN_VARIABLES = ['GH_TOKEN', 'GITHUB_TOKEN', 'COPILOT_GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN', 'COPILOT_SDK_AUTH_TOKEN'];
/** Variáveis que mudariam o jeito como o próprio motor inicia. */
const STARTUP_VARIABLES = ['NODE_OPTIONS', 'ELECTRON_RUN_AS_NODE', 'COPILOT_HOME', 'COPILOT_CLI_PATH'];

/** O ambiente em que o motor roda. */
export function engineEnv(env: NodeJS.ProcessEnv, githubHost?: string): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) continue;
    const upper = name.toUpperCase();
    if (TOKEN_VARIABLES.includes(upper) || STARTUP_VARIABLES.includes(upper) || upper.startsWith('HARNESS_')) continue;
    clean[name] = value;
  }
  if (githubHost) clean['GH_HOST'] = new URL(githubHost).host;
  return clean;
}

/** O que deu errado, do jeito que é dito à pessoa: a regra da empresa, a falta de licença, a rede. */
export function copilotProblem(error: unknown): ConnectError {
  if (error instanceof ConnectError) return error;
  const message = String((error as Error)?.message ?? error);
  if (/polic(y|ies)|disabled by (your|the) (organization|enterprise|administrator)|Copilot CLI/i.test(message)) return new ConnectError('copilot-policy', message.slice(0, 300));
  if (/no (active )?copilot|not (have|entitled)|subscription|seat|licen[cs]e|not authorized to use|403/i.test(message)) return new ConnectError('copilot-no-seat', message.slice(0, 300));
  if (/bad credentials|401|token (is )?(invalid|expired|revoked)/i.test(message)) return new ConnectError('token-invalid', message.slice(0, 300));
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network|proxy|certificate|timed? ?out|socket/i.test(message)) return new ConnectError('offline', message.slice(0, 300));
  return new ConnectError('unexpected', message.slice(0, 300));
}

/** Como o motor entrou, nas palavras do app. */
export function methodOf(authType: string | undefined, hasToken: boolean): ConnectionMethod {
  if (hasToken || authType === 'token' || authType === 'env' || authType === 'api-key' || authType === 'copilot-api-token') return 'token';
  if (authType === 'gh-cli') return 'gh';
  if (authType && /entra/i.test(authType)) return 'entra';
  return 'github';
}

/** A sessão mais segura que existe: ela só pode responder. */
export function quietSession(workingDirectory: string): Record<string, unknown> {
  return {
    workingDirectory,
    tools: { availableTools: [] },
    permissions: { onRequest: async () => ({ kind: 'reject' }) },
    state: { enableCrossSessionStore: false, skipEmbeddingRetrieval: true, embeddingCacheStorage: 'in-memory', memory: { enabled: false } },
    instructions: { skipCustomInstructions: true, onDemandDiscovery: false },
    github: { telemetryEnabled: false },
    skills: { enabled: false },
    hooks: { enableRepositoryHooks: false },
    git: { enableHostGitOperations: false, coauthorEnabled: false },
    agents: { localDiscoveryOnly: true },
    mcp: { oauthTokenStorage: 'in-memory' },
  };
}

/** O que a pré-validação pode usar: ver um arquivo, buscar em arquivos, listar arquivos pelo nome. Nada que grave ou rode. */
export const READ_TOOLS: readonly string[] = ['view', 'grep', 'glob'];

/**
 * A sessão em que uma pré-validação lê: a mais segura, mais as três ferramentas
 * de leitura, os outros repositórios e o guarda por onde passa toda leitura.
 */
export function readOnlySession(
  roots: readonly string[],
  options: { model?: string; maxCredits: number; onRequest: (request: unknown) => Promise<unknown> },
): Record<string, unknown> {
  const [first = '', ...others] = roots;
  return {
    ...quietSession(first),
    ...modelOptions(options.model),
    // Nada no computador diz à sessão como se comportar: nenhum arquivo de configuração é lido das pastas.
    enableConfigDiscovery: false,
    tools: { availableTools: READ_TOOLS.map((name) => `builtin:${name}`) },
    filesystem: { additionalDirectories: others },
    // Sem agentes ajudantes: eles trariam ferramentas próprias.
    agents: { localDiscoveryOnly: true, includedBuiltinAgents: [] },
    permissions: { onRequest: options.onRequest },
    execution: { limits: { maxAiCredits: Math.max(MIN_CREDITS, options.maxCredits) } },
  };
}

/** As ferramentas do próprio motor que só servem às partes que o app liga: a skill, o ajudante e a busca de ferramentas. */
export const SKILL_TOOL = 'skill';
export const HELPER_TOOLS: readonly string[] = ['task', 'read_agent'];
export const TOOL_SEARCH_TOOL = 'tool_search_tool';
/**
 * Com mais ferramentas que isso, as de fora (Datadog, bancos, AWS) ficam
 * guardadas atrás da busca: o agente só lê a descrição da que for usar. Com
 * poucas, todas vão no pedido, como sempre.
 */
export const TOOL_SEARCH_AT = 15;

/** O ajudante de leitura, do jeito que o motor recebe um agente: só as três de leitura, o modelo barato e as regras dele. */
export function helperAgent(helper: AgentHelper): Record<string, unknown> {
  return {
    name: HELPER_NAME,
    displayName: 'Ajudante de leitura',
    description: HELPER_DESCRIPTION,
    prompt: helperPrompt(helper.guide),
    tools: [...READ_TOOLS],
    model: helper.model,
    modelPolicy: 'preferred',
    ...(helper.effort ? { reasoningEffort: helper.effort } : {}),
    infer: true,
  };
}

/**
 * O que a sessão de um agente ganha com o que o app preparou: a pasta das
 * skills (só ela, e nenhuma das skills que vêm com o motor), o ajudante de
 * leitura e a busca de ferramentas. As ferramentas do motor que cada parte usa
 * entram na lista das oferecidas pelo nome.
 */
export function withSupport(config: Record<string, unknown>, support: Pick<AgentSupport, 'skills' | 'helper'> | null, deferrable: boolean): Record<string, unknown> {
  const tools = config['tools'] as { availableTools: string[]; definitions?: unknown[] };
  const extra: string[] = deferrable ? [TOOL_SEARCH_TOOL] : [];
  const next: Record<string, unknown> = { ...config };
  if (support?.skills && support.skills.names.length > 0) {
    next['skills'] = { enabled: true, directories: [support.skills.directory], includedBuiltinSkills: [] };
    extra.push(SKILL_TOOL);
  }
  if (support?.helper) {
    next['agents'] = { ...(config['agents'] as Record<string, unknown>), definitions: [helperAgent(support.helper)] };
    extra.push(...HELPER_TOOLS);
  }
  if (extra.length === 0) return next;
  next['tools'] = { ...tools, availableTools: [...tools.availableTools, ...extra], ...(deferrable ? { search: { enabled: true, deferThreshold: TOOL_SEARCH_AT } } : {}) };
  return next;
}

/** "Lendo portal-api/src/Pedidos…": o que está sendo lido, dito com o nome do repositório, nunca um caminho completo. */
export function readingNow(args: unknown, roots: readonly string[], names: readonly string[]): string {
  const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {};
  const given = ['path', 'file', 'filePath', 'directory', 'dir', 'cwd'].map((key) => record[key]).find((value): value is string => typeof value === 'string');
  if (given) {
    for (const [index, root] of roots.entries()) {
      const inside = relative(root, isAbsolute(given) ? given : join(roots[0] ?? '', given));
      if (!inside.startsWith('..') && !isAbsolute(inside)) {
        const shown = inside.replace(/\\/g, '/').split('/').slice(0, 3).join('/');
        return `Lendo ${names[index] ?? 'o código'}${shown ? `/${shown}` : ''}…`;
      }
    }
  }
  return 'Lendo o código…';
}

/** "Lendo a skill como-subir-no-api-gateway…": a skill que o agente abriu. */
export function usingSkill(args: unknown): string {
  const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {};
  const name = ['skill', 'name', 'skillName'].map((key) => record[key]).find((value): value is string => typeof value === 'string' && value.trim().length > 0);
  return name ? `Lendo a skill ${name.trim().slice(0, 64)}…` : 'Lendo uma skill do projeto…';
}

/** A resposta que o "Testar IA" pede: prova que o modelo respondeu e quase não custa nada. */
const TEST_SCHEMA = {
  type: 'object',
  properties: { ok: { type: 'boolean' } },
  required: ['ok'],
  additionalProperties: false,
} as const;

/** O motor recusa um teto menor. */
const MIN_CREDITS = 30;
const LOGIN_TIMEOUT_MS = 10 * 60_000;
const TEST_TIMEOUT_MS = 90_000;
/** Ler um pedido; a espera do próprio motor, um pouco maior que a de `application/connections/connected`. */
const ORGANIZE_TIMEOUT_MS = 100_000;
/** Ler o código de uma tarefa; um pouco mais que o limite de seis minutos do próprio motor, que para antes. */
const PREVALIDATION_TIMEOUT_MS = 390_000;
/** Corrigir leva mais que ler: o app espera até quinze minutos. */
const FIX_TIMEOUT_MS = 15 * 60_000;

const stopped = (): Error => Object.assign(new Error('stopped'), { name: 'AbortError' });

/* ---------------------------------------------------------------- serviço */

export interface CopilotOptions {
  /** Onde está o motor; baixa-o (dizendo até onde chegou) quando ele ainda não está aqui. */
  motor(step: StepReporter, signal: AbortSignal): Promise<string>;
  /** A pasta do próprio motor. */
  home: string;
  token(): string | undefined;
  githubHost(): string | undefined;
  /** Como entrar no GitHub; ausente vale 'ghe' com um domínio próprio, senão 'github'. */
  githubLogin?(): GithubLogin | undefined;
  model(): string | undefined;
  /** Abre a página de login do GitHub no navegador da pessoa. */
  openUrl(url: string): void;
  resolveProxy?: (url: string) => Promise<string | undefined>;
  proxyLogin?: () => { username: string; password: string } | undefined;
  env?: NodeJS.ProcessEnv;
  makeClient?: ClientMaker;
  /** Fica sabendo o que aconteceu, para o diagnóstico. Nunca um token, um endereço com código ou o que a IA leu. */
  note?: (what: string, detail?: Record<string, unknown>) => void;
  /** Os tokens de cada sessão (quanto veio do cache), para o painel de custos: nunca o texto. */
  onTokens?: (tokens: TokenUse) => void;
  /** As ferramentas de fora do código (as de leitura do Datadog e dos bancos), para os agentes que investigam. */
  externalTools?: ExternalToolsFactory;
  /** As skills do projeto, o ajudante de leitura e a memória de cada agente que lê código. */
  agentSupport?: AgentSupportFactory;
}

export interface CopilotService extends AiService {
  /** Para o motor: o app está fechando. */
  dispose(): Promise<void>;
  /** O juiz da prova dos agentes: a nota de 0 a 10 de uma resposta. Só a prova (`npm run prova:agentes`) usa. */
  judgeProof(input: ProofJudgeInput, model: string, signal: AbortSignal): Promise<{ score: number; why: string; credits: number; model: string }>;
}

export function createCopilotService(options: CopilotOptions): CopilotService {
  const make = options.makeClient ?? makeSdkClient;
  const note = options.note ?? (() => undefined);
  let current: { key: string; client: ClientLike } | null = null;
  /** O preço e o flex de cada modelo, lidos uma vez por motor: a lista não gasta crédito. */
  let billing: { client: ClientLike; map: Promise<Map<string, ModelBilling>> } | null = null;
  /** O motor cuja conta não tem as perguntas rápidas (prévia): o app não pergunta de novo até o motor mudar. */
  let decisionsOff: ClientLike | null = null;

  function billingFor(client: ClientLike): Promise<Map<string, ModelBilling>> {
    if (billing?.client === client) return billing.map;
    const map = (async () => {
      const full = await client.rpc?.models?.list({}).catch(() => undefined);
      if (!full) return new Map<string, ModelBilling>();
      const units = await client.rpc?.models?.listTokenPriceUnits?.({}).catch(() => undefined);
      return billingOf(full.models, units?.units ?? []);
    })().catch(() => new Map<string, ModelBilling>());
    billing = { client, map };
    return map;
  }

  /** A conta de uma sessão: créditos, tokens e o modelo que respondeu. */
  async function meterFor(client: ClientLike, model: string): Promise<{ meter: Meter; prices: Map<string, ModelBilling> }> {
    const prices = await billingFor(client);
    return { meter: createMeter(shownModel(model), (id) => prices.get(id)), prices };
  }

  /** Os tokens vão para o painel mesmo quando o trabalho falha: eles foram gastos. */
  function reportTokens(meter: Meter): void {
    if (meter.tokens.input + meter.tokens.output > 0) options.onTokens?.(meter.tokens);
  }

  /** O motor rodando com o que as variáveis dizem agora; iniciado de novo quando elas mudaram. */
  async function clientFor(path: string): Promise<ClientLike> {
    const token = options.token();
    const host = options.githubHost();
    const key = JSON.stringify([path, token ? 'token' : 'user', token, host]);
    if (current?.key === key) return current.client;
    await stop();
    await mkdir(options.home, { recursive: true });
    const client = await make({
      path,
      home: options.home,
      env: engineEnv(options.env ?? process.env, host),
      token,
      resolveProxy: options.resolveProxy,
      proxyLogin: options.proxyLogin,
    });
    try {
      await client.start();
      note('copilot engine started', { token: Boolean(token), host: host ?? 'github.com' });
    } catch (error) {
      note('copilot engine did not start', { error: String((error as Error)?.message ?? error) });
      await client.stop().catch(() => undefined);
      // Nem chegou a iniciar: um antivírus, uma regra da empresa, um download corrompido.
      throw new ConnectError('engine-blocked', String((error as Error)?.message ?? error).slice(0, 300));
    }
    current = { key, client };
    return client;
  }

  async function stop(): Promise<void> {
    const running = current;
    current = null;
    await running?.client.stop().catch(() => undefined);
  }

  /** Uma sessão que só pode responder, numa pasta vazia do próprio motor. */
  async function quiet(client: ClientLike, extra: Record<string, unknown> = {}): Promise<SessionLike> {
    const folder = join(options.home, 'vazio');
    await mkdir(folder, { recursive: true });
    return client.createSession({ ...quietSession(folder), ...extra });
  }

  /**
   * O login do próprio GitHub (`account.authenticate`, SDK 2.0.12+): uma
   * página no navegador, um código para digitar lá, ou o login da Microsoft da
   * empresa (EMU), que salva primeiro a conta da Microsoft e depois a do GitHub
   * derivada dela. O login nunca é guardado em texto puro.
   */
  async function logIn(client: ClientLike, step: StepReporter, signal: AbortSignal, deviceCode: boolean): Promise<void> {
    const login = client.rpc?.account?.authenticate;
    if (!login) throw new ConnectError('github-login-failed', 'this engine has no account.authenticate');
    const host = options.githubHost();
    const how: GithubLogin = options.githubLogin?.() ?? (host ? 'ghe' : 'github');
    let flowId: string | null = null;
    // Parado pela pessoa, ou abandonado depois de um tempo: nos dois casos o motor fica sabendo, e nada espera mais.
    const stopped = AbortSignal.any([signal, AbortSignal.timeout(LOGIN_TIMEOUT_MS)]);
    const onStop = (): void => {
      if (flowId) void login.cancel({ flowId }).catch(() => undefined);
    };
    stopped.addEventListener('abort', onStop, { once: true });
    /** Espera o motor, a não ser que o login seja parado antes. */
    const until = <T>(work: Promise<T>): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const quit = (): void => reject(signal.aborted ? Object.assign(new Error('stopped'), { name: 'AbortError' }) : new ConnectError('github-login-failed', 'the sign-in took too long'));
        if (stopped.aborted) {
          // O que o motor responder depois não importa mais, mas a resposta não pode ficar sem quem a receba.
          work.catch(() => undefined);
          return quit();
        }
        stopped.addEventListener('abort', quit, { once: true });
        work.then(
          (value) => {
            stopped.removeEventListener('abort', quit);
            resolve(value);
          },
          (error: unknown) => {
            stopped.removeEventListener('abort', quit);
            reject(error);
          },
        );
      });

    /** Um login do começo ao fim: devolve a conta salva. */
    async function flow(begin: LoginBegin): Promise<LoginAccount> {
      note('github sign-in started', { kind: begin.kind });
      flowId = (await until(login!.begin(begin))).flowId;
      const id = flowId;
      // A Microsoft abre a própria janela e só responde quando a pessoa termina.
      if (begin.kind === 'entra' || begin.kind === 'entraEmu') step({ kind: 'waiting-login' });
      let next = await until(login!.advance({ flowId: id }));
      for (let turns = 0; turns < 12; turns++) {
        switch (next.kind) {
          case 'open-url':
            note('github sign-in opened in the browser');
            options.openUrl(next.url);
            step({ kind: 'waiting-browser', url: next.url });
            next = await until(login!.advance({ flowId: id }));
            break;
          case 'device-code':
            note('github sign-in with a code');
            step({ kind: 'device-code', code: next.userCode, url: next.verificationUri });
            next = await until(login!.advance({ flowId: id }));
            break;
          case 'plaintext-consent-required':
            // O Gerenciador de Credenciais do Windows não estava lá para guardar o login, e o app não o guarda em texto puro.
            note('github sign-in refused plaintext storage');
            next = await until(login!.advance({ flowId: id, allowPlaintext: false }));
            break;
          case 'completed':
            note('github sign-in ended', { status: 'completed', kind: next.account.kind ?? '' });
            flowId = null;
            return next.account;
          case 'failed':
            flowId = null;
            note('github sign-in ended', { status: next.reason });
            throw new ConnectError('github-login-failed', `${next.reason}: ${next.message}`.slice(0, 300));
        }
      }
      throw new ConnectError('github-login-failed', 'the sign-in did not finish');
    }

    try {
      const method = deviceCode ? 'device-code' : 'web';
      let account: LoginAccount;
      if (how === 'entra') {
        // A conta gerenciada (EMU): a Microsoft primeiro, depois a conta do GitHub derivada dela (nunca a do Microsoft 365).
        const base = await flow({ kind: 'entra' });
        account = await flow({ kind: 'entraEmu', baseAccountId: base.accountId });
      } else if (how === 'ghe' && host) {
        account = await flow({ kind: 'gitHubEnterpriseCloud', host, method });
      } else {
        account = await flow({ kind: 'gitHub', method });
      }
      await activate(client, account);
    } catch (error) {
      if (signal.aborted) throw Object.assign(new Error('stopped'), { name: 'AbortError' });
      throw error instanceof ConnectError ? error : new ConnectError('github-login-failed', String((error as Error)?.message ?? error).slice(0, 300));
    } finally {
      stopped.removeEventListener('abort', onStop);
    }
  }

  /**
   * O motor salva a conta do login sem "ativá-la". Se ele ainda não a vê como
   * o login de agora, o app a escolhe numa sessão quieta (o `setActive`, o
   * único que o SDK oferece) e anota o que aconteceu, para o diagnóstico.
   */
  async function activate(client: ClientLike, account: LoginAccount): Promise<void> {
    const status = await client.getAuthStatus();
    note('github sign-in account saved', { active: status.isAuthenticated, kind: account.kind ?? '' });
    if (status.isAuthenticated) return;
    const session = await quiet(client);
    try {
      const active = await session.rpc.account?.getActive().catch(() => null);
      if (!active) await session.rpc.account?.setActive({ accountId: account.accountId });
      note('github sign-in account chosen in a session', { hadOne: Boolean(active) });
    } catch (error) {
      note('github sign-in could not choose the account', { error: String((error as Error)?.message ?? error).slice(0, 200) });
    } finally {
      await session.disconnect().catch(() => undefined);
    }
  }

  /**
   * O motor rodando e com login feito, sem perguntar nada à pessoa: depois
   * que o app abre de novo, o "Testar IA" o inicia sozinho. Um login que se
   * perdeu é dito como tal, para que o oferecido seja "Conectar de novo".
   */
  async function ready(): Promise<ClientLike> {
    if (current) return current.client;
    const signal = AbortSignal.timeout(LOGIN_TIMEOUT_MS);
    const path = await options.motor(() => undefined, signal);
    const client = await clientFor(path);
    const status = await client.getAuthStatus();
    if (!status.isAuthenticated) throw new ConnectError(options.token() ? 'token-invalid' : 'github-login-failed', status.statusMessage?.slice(0, 300));
    return client;
  }

  /** Ter feito login não basta: a pessoa precisa de uma licença do Copilot, e a empresa precisa liberar o CLI. */
  async function checkAllowed(client: ClientLike): Promise<void> {
    let models: Awaited<ReturnType<ClientLike['listModels']>>;
    try {
      models = await client.listModels();
    } catch (error) {
      throw copilotProblem(error);
    }
    if (models.length === 0) throw new ConnectError('copilot-no-seat', 'no models offered');
  }

  /**
   * Uma pergunta com resposta estrita, numa sessão quieta e sem ferramentas: a
   * do organizador e a da Conversa. O que foi perguntado e respondido fica fora
   * do diagnóstico; só os créditos e o modelo são anotados.
   */
  async function quietAnswer(
    ask: {
      prompt: string;
      schema: unknown;
      model: string;
      what: 'organize' | 'conversation' | 'explain a failed run' | 'explain a change' | 'describe a pull request' | 'write release notes' | 'write the briefing' | 'explain a card change' | 'judge a proof answer' | `assist (${AssistInput['kind']})`;
      /** Prints que vão junto, como anexo (nunca no texto). */
      images?: ReadonlyArray<{ data: string; mimeType: string }>;
    },
    signal: AbortSignal,
  ): Promise<{ answer: unknown; credits: number; model: string }> {
    if (signal.aborted) throw stopped();
    const client = await ready();
    const model = ask.model;
    const { meter, prices } = await meterFor(client, model);
    let session: SessionLike;
    try {
      session = await quiet(client, {
        ...modelOptions(model),
        // O que pode esperar vai pelo flex, se o modelo aceitar (ideia 8).
        ...flexOption(ask.what, prices.get(readModelSpec(model).model ?? '')),
        execution: { limits: { maxAiCredits: MIN_CREDITS } },
      });
    } catch (error) {
      throw copilotProblem(error);
    }
    const stopListening = session.on('assistant.usage', (event) => meter.add(event.data));
    // Deixar de esperar a resposta não para o trabalho: a própria sessão recebe a ordem de parar.
    const onStop = (): void => void session.abort().catch(() => undefined);
    signal.addEventListener('abort', onStop, { once: true });
    try {
      // Cancelado enquanto a sessão era criada: nada é enviado, e a sessão recebe a ordem de parar mesmo assim.
      if (signal.aborted) {
        onStop();
        throw stopped();
      }
      const attachments = (ask.images ?? []).map((image, index) => ({ type: 'blob' as const, data: image.data, mimeType: image.mimeType, displayName: `print-${index + 1}` }));
      const answer = await session.sendAndWait(
        { prompt: ask.prompt, responseSchema: ask.schema as Record<string, unknown>, ...(attachments.length > 0 ? { attachments } : {}) },
        ORGANIZE_TIMEOUT_MS,
      );
      if (signal.aborted) throw stopped();
      // O que foi dito e o que a IA respondeu ficam fora do diagnóstico.
      note(ask.what === 'organize' ? 'copilot organized a request' : ask.what === 'conversation' ? 'copilot read an answer of the Conversa' : `copilot answered: ${ask.what}`, meterNote(meter));
      return { answer: answer?.data?.content ?? '', credits: meter.credits, model: meter.model || 'auto' };
    } catch (error) {
      if (signal.aborted || isAbort(error)) throw stopped();
      const problem = copilotProblem(error);
      note(ask.what === 'organize' ? 'copilot organize failed' : ask.what === 'conversation' ? 'copilot conversation failed' : 'copilot failure explanation failed', { kind: problem.kind, message: problem.detail ?? '' });
      throw problem;
    } finally {
      signal.removeEventListener('abort', onStop);
      stopListening();
      reportTokens(meter);
      await session.disconnect().catch(() => undefined);
      await client.deleteSession?.(session.sessionId).catch(() => undefined);
    }
  }

  /**
   * A IA trabalhando no código, numa sessão presa às pastas dadas: as três
   * ferramentas de leitura e, com `writable`, as duas de escrita do app (que
   * só valem dentro das pastas da correção).
   */
  async function codeSession<T>(
    job: {
      input: { repositories: Array<{ name: string; path: string }>; model: string; maxCredits: number; taskId?: string };
      prompt: string;
      schema: unknown;
      read: (text: string) => T | null;
      what: string;
      writable?: boolean;
      /** Pode consultar o Datadog e os bancos (os agentes que investigam). */
      external?: boolean;
      /** Só estes bancos (a análise escolhida pela pessoa). */
      databases?: readonly string[];
      /** Pode trabalhar sem código (uma análise sem sistema): sem repositórios, ele recebe uma pasta vazia. */
      codeOptional?: boolean;
      /** O especialista em CloudFormation: as ferramentas da AWS no lugar do Datadog e dos bancos. */
      aws?: boolean;
      /** O agente que trabalha: com ele, as skills do projeto, o ajudante de leitura e a memória. */
      agent?: AgentId;
      /** Ferramentas do app só deste trabalho (rodar o teste de tela que quebrou). */
      extra?: ExternalTool[];
    },
    progress: (text: string) => void,
    signal: AbortSignal,
  ): Promise<{ answer: T; credits: number; model: string }> {
    const { input } = job;
    const external = [
      ...(job.external && options.externalTools ? await options.externalTools({ ...(input.taskId ? { taskId: input.taskId } : {}), ...(job.databases ? { databases: job.databases } : {}), ...(job.aws ? { aws: { repositories: input.repositories } } : {}) }).catch(() => [] as ExternalTool[]) : []),
      ...(job.extra ?? []),
    ];
    const names = input.repositories.map((repository) => repository.name);
    if (signal.aborted) throw stopped();
    // As pastas como de fato estão no disco; uma que sumiu quer dizer que não há código para ler.
    const roots: string[] = [];
    for (const repository of input.repositories) {
      const real = await realpath(repository.path).catch(() => null);
      if (!real) throw new PrevalidationError('no-code', repository.name);
      roots.push(real);
    }
    if (roots.length === 0 && job.codeOptional) roots.push(await emptyRoot());
    if (roots.length === 0) throw new PrevalidationError('no-code');

    const client = await ready();
    const { meter, prices } = await meterFor(client, input.model);
    const guard = await readGuard(roots);
    // As skills, o ajudante e a memória: um problema aqui não impede o trabalho, que segue sem eles.
    const support: AgentSupport | null =
      job.agent && options.agentSupport
        ? await options.agentSupport({ agent: job.agent, ...(input.taskId ? { taskId: input.taskId } : {}), repositories: input.repositories, model: input.model }).catch((error: unknown) => {
            note('copilot agent support failed', { error: String((error as Error)?.message ?? error).slice(0, 200) });
            return null;
          })
        : null;
    const own = support?.tools ?? [];
    let session: SessionLike;
    try {
      const writer = job.writable ? await createCodeTools(roots, { signal, writable: true }) : null;
      const options = readOnlySession(roots, {
        model: input.model,
        maxCredits: input.maxCredits,
        onRequest: async (request) => {
          const decision = await guard(request);
          if (decision.kind === 'reject') note('copilot read refused', { why: decision.feedback });
          return decision;
        },
      });
      const definitions: Array<Record<string, unknown>> = [];
      if (writer) {
        // As de escrita são do app: o próprio app confere cada caminho antes de mudar algo.
        definitions.push(
          ...WRITE_TOOLS.map((tool) => ({
            name: tool.name,
            description: tool.description,
            parameters: tool.input_schema,
            skipPermission: true,
            defer: 'never',
            handler: async (args: unknown) => {
              const ran = await writer.run(tool.name, args);
              if (ran.path) progress(readingNow({ path: ran.path }, roots, names).replace(/^Lendo/, 'Mudando'));
              return ran.text;
            },
          })),
        );
      }
      // As do Datadog e as dos bancos só leem; o app as chama, e a sessão nunca fala com o MCP ou com o banco sozinha.
      // Elas podem ficar atrás da busca de ferramentas; a de memória, que é do app, vai sempre.
      definitions.push(
        ...[...external, ...own].map((tool) => ({
          name: tool.name,
          description: tool.description,
          parameters: tool.input_schema,
          skipPermission: true,
          defer: tool.source === 'memory' || tool.source === 'tests' ? 'never' : 'auto',
          handler: async (args: unknown) => {
            progress(externalProgress(tool));
            const ran = await tool.run(args, signal);
            return clipResult(ran.isError ? `Erro: ${ran.text}` : ran.text);
          },
        })),
      );
      if (definitions.length > 0) {
        const tools = options['tools'] as { availableTools: string[] };
        options['tools'] = { availableTools: [...tools.availableTools, ...definitions.map((tool) => `custom:${String(tool['name'])}`)], definitions };
      }
      // Ler em lote (ideia 3): só nas sessões que leem; cada leitura de dentro passa pelo mesmo guarda.
      if (!job.writable) {
        const tools = options['tools'] as { availableTools: string[] };
        options['tools'] = { ...tools, availableTools: [...tools.availableTools, RUN_PROGRAM_TOOL], programmaticToolCalling: { enabled: true } };
      }
      // Trabalho longo (ideias 1 e 2): o resumo da conversa começa mais cedo, antes de as leituras velhas pesarem.
      options['state'] = { ...(options['state'] as Record<string, unknown>), infiniteSessions: CODE_COMPACTION };
      // O Cérebro lendo um repositório pode esperar: flex, se o modelo aceitar (ideia 8).
      Object.assign(options, flexOption(job.what, prices.get(readModelSpec(input.model).model ?? '')));
      session = await client.createSession(withSupport(options, support, external.length > 0));
    } catch (error) {
      await support?.skills?.dispose().catch(() => undefined);
      throw copilotProblem(error);
    }

    const engineTools = [
      ...(job.writable ? [] : [RUN_PROGRAM_TOOL]),
      ...(external.length > 0 ? [TOOL_SEARCH_TOOL] : []),
      ...(support?.skills && support.skills.names.length > 0 ? [SKILL_TOOL] : []),
      ...(support?.helper ? HELPER_TOOLS : []),
    ];
    const allowedTools = [...READ_TOOLS, ...(job.writable ? WRITE_TOOLS.map((tool) => tool.name) : []), ...external.map((tool) => tool.name), ...own.map((tool) => tool.name), ...engineTools];
    const appTools = allowedTools.slice(READ_TOOLS.length).filter((name) => !engineTools.includes(name));
    let outOfBounds = false;
    let overLimit = false;
    const limit = Math.max(MIN_CREDITS, input.maxCredits);
    let warned = false;
    const stopListening = [
      session.on('assistant.usage', (event) => {
        meter.add(event.data);
        // Perto do teto (ideia 4): o agente é avisado uma vez, para fechar com o que tem em vez de ser cortado.
        if (shouldWrapUp(meter.credits, limit, warned) && session.send) {
          warned = true;
          progress('Perto do limite de créditos: o agente vai fechar com o que já tem…');
          note('copilot asked to wrap up', { credits: meter.credits, limit });
          void session.send({ prompt: WRAP_UP_PROMPT, source: 'system', mode: 'immediate' }).catch(() => undefined);
        }
      }),
      session.on('session.compaction_start', () => progress('Resumindo o que já leu, para gastar menos…')),
      session.on('tool.execution_start', (event) => {
        // Só as ferramentas oferecidas (as de leitura, e as de escrita do app ao corrigir); qualquer outra indica que a sessão não é o que deveria ser.
        if (!allowedTools.includes(event.data.toolName) || event.data.mcpServerName) {
          outOfBounds = true;
          note('copilot used a tool it was not given', { tool: event.data.toolName });
          void session.abort().catch(() => undefined);
          return;
        }
        if (event.data.toolName === SKILL_TOOL) progress(usingSkill(event.data.arguments));
        else if (HELPER_TOOLS.includes(event.data.toolName)) progress('O ajudante de leitura está procurando no código…');
        else if (event.data.toolName === TOOL_SEARCH_TOOL) progress('Procurando a ferramenta certa…');
        else if (event.data.toolName === RUN_PROGRAM_TOOL) progress('Lendo vários arquivos de uma vez…');
        else if (!appTools.includes(event.data.toolName)) progress(readingNow(event.data.arguments, roots, names));
      }),
      session.on('session_limits_exhausted.requested', (event) => {
        // O teto é da pessoa: nunca é aumentado daqui.
        overLimit = true;
        void session.rpc.ui?.handlePendingSessionLimitsExhausted({ requestId: event.data.requestId, response: { action: 'cancel' } }).catch(() => undefined);
      }),
    ];
    const onStop = (): void => void session.abort().catch(() => undefined);
    signal.addEventListener('abort', onStop, { once: true });
    try {
      if (signal.aborted) {
        onStop();
        throw stopped();
      }
      const answer = await session.sendAndWait(
        { prompt: job.prompt + externalToolsNote([...external, ...own]), responseSchema: job.schema as Record<string, unknown> },
        job.writable ? FIX_TIMEOUT_MS : PREVALIDATION_TIMEOUT_MS,
      );
      if (signal.aborted) throw stopped();
      if (outOfBounds) throw new PrevalidationError('policy', 'a tool that was not offered', meter.credits);
      if (overLimit) throw new PrevalidationError('over-limit', undefined, meter.credits);
      const read = job.read(answer?.data?.content ?? '');
      if (!read) throw new PrevalidationError('unreadable-answer', undefined, meter.credits);
      // O que o código diz e o que a IA respondeu ficam fora do diagnóstico.
      note(`copilot ${job.what}`, meterNote(meter));
      return { answer: read, credits: meter.credits, model: meter.model || 'auto' };
    } catch (error) {
      if (signal.aborted || isAbort(error)) throw stopped();
      if (error instanceof PrevalidationError) throw error.credits === meter.credits ? error : new PrevalidationError(error.kind, error.detail, meter.credits);
      if (outOfBounds) throw new PrevalidationError('policy', 'a tool that was not offered', meter.credits);
      if (overLimit) throw new PrevalidationError('over-limit', undefined, meter.credits);
      const problem = copilotProblem(error);
      note(`copilot failed: ${job.what}`, { kind: problem.kind, message: problem.detail ?? '' });
      throw problem;
    } finally {
      signal.removeEventListener('abort', onStop);
      for (const off of stopListening) off();
      reportTokens(meter);
      await session.disconnect().catch(() => undefined);
      await client.deleteSession?.(session.sessionId).catch(() => undefined);
      await support?.skills?.dispose().catch(() => undefined);
    }
  }

  /** A ferramenta que roda só o teste de tela que quebrou: a IA diz o repositório, o app monta e roda o comando. */
  function screenTestTool(test: NonNullable<FixInput['screenTest']>, names: readonly string[]): ExternalTool {
    return {
      name: SCREEN_TEST_TOOL,
      description: `Roda neste computador só o teste de tela que quebrou (${test.file}) e devolve o fim da saída do Playwright. Diga em qual repositório.`,
      input_schema: { type: 'object', properties: { repositorio: { type: 'string', enum: [...names] } }, required: ['repositorio'], additionalProperties: false },
      source: 'tests',
      async run(args, signal) {
        const name = typeof (args as { repositorio?: unknown })?.repositorio === 'string' ? (args as { repositorio: string }).repositorio : names[0];
        if (!name || !names.includes(name)) return { text: `Repositório desconhecido. Use um destes: ${names.join(', ')}.`, isError: true };
        const ran = await test.run(name, signal);
        const head = ran.status === 'passed' ? 'PASSOU' : ran.status === 'failed' ? 'FALHOU' : `NÃO RODOU (${ran.reason ?? 'sem motivo'})`;
        return { text: [head, ...(ran.output ?? []).slice(-60)].join('\n'), isError: false };
      },
    };
  }

  return {
    async signIn({ step, signal, deviceCode }): Promise<AiSignIn> {
      try {
        const path = await options.motor(step, signal);
        if (signal.aborted) throw Object.assign(new Error('stopped'), { name: 'AbortError' });
        step({ kind: 'starting' });
        const client = await clientFor(path);
        let status = await client.getAuthStatus();
        note('copilot sign-in status', { signedIn: status.isAuthenticated, authType: status.authType ?? '', message: status.statusMessage ?? '' });
        if (!status.isAuthenticated) {
          // Um token que não entra é problema do token; pedir um login não resolveria.
          if (options.token()) throw new ConnectError('token-invalid', status.statusMessage?.slice(0, 300));
          await logIn(client, step, signal, Boolean(deviceCode));
          status = await client.getAuthStatus();
          if (!status.isAuthenticated) throw new ConnectError('github-login-failed', status.statusMessage?.slice(0, 300));
        }
        step({ kind: 'starting' });
        await checkAllowed(client);
        return { account: status.login ?? '', method: methodOf(status.authType, Boolean(options.token())) };
      } catch (error) {
        if (isAbort(error) || signal.aborted) throw Object.assign(new Error('stopped'), { name: 'AbortError' });
        const problem = copilotProblem(error);
        note('copilot sign-in failed', { kind: problem.kind, message: problem.detail ?? '' });
        throw problem;
      }
    },

    async test() {
      const client = await ready();
      const model = options.model();
      const { meter } = await meterFor(client, model ?? '');
      let session: SessionLike;
      try {
        session = await quiet(client, {
          ...modelOptions(model),
          execution: { limits: { maxAiCredits: MIN_CREDITS } },
        });
      } catch (error) {
        throw copilotProblem(error);
      }
      const stopListening = session.on('assistant.usage', (event) => meter.add(event.data));
      try {
        const answer = await session.sendAndWait(
          { prompt: 'Teste de conexão. Responda apenas com {"ok": true}.', responseSchema: TEST_SCHEMA as unknown as Record<string, unknown> },
          TEST_TIMEOUT_MS,
        );
        const content = answer?.data?.content ?? '';
        if (!/"ok"\s*:\s*true/.test(content)) throw new ConnectError('unexpected', 'the answer was not the one asked for');
        note('copilot test answered', meterNote(meter));
        return { model: meter.model || 'auto', credits: meter.credits };
      } catch (error) {
        const problem = copilotProblem(error);
        note('copilot test failed', { kind: problem.kind, message: problem.detail ?? '' });
        throw problem;
      } finally {
        stopListening();
        reportTokens(meter);
        await session.disconnect().catch(() => undefined);
        await client.deleteSession?.(session.sessionId).catch(() => undefined);
      }
    },

    async quota() {
      const client = await ready();
      const read = client.rpc?.account?.getQuota;
      if (!read) return null;
      try {
        const answer = await read.call(client.rpc!.account, {});
        return premiumQuota(answer.quotaSnapshots ?? {});
      } catch {
        return null;
      }
    },

    async listModels() {
      const client = await ready();
      try {
        // A lista completa traz os níveis da Fusion; motores sem ela dão só os modelos.
        const full = await client.rpc?.models?.list({}).catch(() => undefined);
        const models = full?.models ?? (await client.listModels());
        // O preço por token de cada modelo, na unidade que o Copilot diz (ideia 7); guardado para a conta das sessões.
        const units = full ? await client.rpc?.models?.listTokenPriceUnits?.({}).catch(() => undefined) : undefined;
        const prices = billingOf(models, units?.units ?? []);
        billing = { client, map: Promise.resolve(prices) };
        const listed = catalogOf(models, full?.auto?.tiers ?? [], prices);
        note('copilot models listed', { models: listed.length });
        return listed;
      } catch (error) {
        throw copilotProblem(error);
      }
    },

    async decide(input, signal) {
      if (signal.aborted) throw stopped();
      const client = await ready();
      const ask = client.rpc?.decisions?.ask;
      // Motor sem o recurso, ou a conta já disse que não tem: nem pergunta de novo.
      if (!ask || decisionsOff === client) return null;
      let aborted: () => void = () => undefined;
      const onAbort = new Promise<never>((_, reject) => {
        aborted = () => reject(stopped());
        signal.addEventListener('abort', aborted, { once: true });
      });
      try {
        const result = await Promise.race([
          ask({ context: { kind: 'text', text: input.context }, questions: input.questions, timeoutMs: DECISION_TIMEOUT_MS, purpose: input.purpose }),
          onAbort,
        ]);
        // As perguntas e o texto ficam fora do diagnóstico.
        note('copilot decided', { model: result.model, questions: input.questions.length, latencyMs: result.latencyMs ?? 0 });
        return { model: result.model, answers: decisionAnswersOf(result.answers ?? []), credits: 0 };
      } catch (error) {
        if (signal.aborted || isAbort(error)) throw stopped();
        const kind = decisionErrorKind(error);
        if (kind && DECISIONS_OFF.has(kind)) {
          decisionsOff = client;
          note('copilot decisions unavailable', { kind });
          return null;
        }
        note('copilot decide failed', { kind: kind ?? 'unknown' });
        throw copilotProblem(error);
      } finally {
        signal.removeEventListener('abort', aborted);
      }
    },

    async organize(input, signal) {
      return quietAnswer({ prompt: organizePrompt(input), schema: ORGANIZE_SCHEMA, model: input.model, what: 'organize' }, signal);
    },

    async explainFailure(input, signal) {
      return quietAnswer({ prompt: failurePrompt(input), schema: FAILURE_SCHEMA, model: input.model, what: 'explain a failed run' }, signal);
    },

    async explainChange(input, signal) {
      return quietAnswer({ prompt: explainPrompt(input), schema: EXPLAIN_SCHEMA, model: input.model, what: 'explain a change' }, signal);
    },
    async writeBriefing(input, signal) {
      return quietAnswer({ prompt: briefingPrompt(input), schema: BRIEFING_SCHEMA, model: input.model, what: 'write the briefing' }, signal);
    },
    async explainCardChange(input, signal) {
      return quietAnswer({ prompt: cardChangePrompt(input), schema: CARD_CHANGE_SCHEMA, model: input.model, what: 'explain a card change' }, signal);
    },

    async describePullRequest(input, signal) {
      return quietAnswer({ prompt: pullRequestTextPrompt(input), schema: PULL_REQUEST_TEXT_SCHEMA, model: input.model, what: 'describe a pull request' }, signal);
    },

    async assist(input, signal) {
      const images = input.kind === 'spoken-cards' ? input.images : undefined;
      return quietAnswer({ prompt: assistPrompt(input), schema: assistSchema(input), model: input.model, what: `assist (${input.kind})`, ...(images?.length ? { images } : {}) }, signal);
    },

    async writeReleaseNotes(input, signal) {
      return quietAnswer({ prompt: releaseNotesPrompt(input), schema: RELEASE_NOTES_SCHEMA, model: input.model, what: 'write release notes' }, signal);
    },

    async prevalidate(input: PrevalidationInput, progress, signal) {
      const ran = await codeSession(
        { input, prompt: prevalidationPrompt(input), schema: PREVALIDATION_SCHEMA, read: (text) => readPrevalidationAnswer(text, input), what: 'pre-validated a task', external: true, agent: 'prevalidator' },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async reproduce(input, progress, signal) {
      const names = input.repositories.map((repository) => repository.name);
      const ran = await codeSession(
        { input, prompt: reproducePrompt(input), schema: REPRODUCE_SCHEMA, read: (text) => readReproduceAnswer(text, names), what: 'reproduced a task', external: true, agent: 'reproducer' },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async studyRepository(input, progress, signal) {
      const name = input.repository.name;
      const ran = await codeSession(
        {
          input: { repositories: [input.repository], model: input.model, maxCredits: input.maxCredits },
          prompt: studyPrompt(input),
          schema: STUDY_SCHEMA,
          read: (text) => readStudyAnswer(text, name),
          what: 'studied a repository',
        },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async writeAcceptanceTests(input, progress, signal) {
      const names = input.repositories.map((repository) => repository.name);
      const ran = await codeSession(
        { input, prompt: acceptancePrompt(input), schema: ACCEPTANCE_SCHEMA, read: (text) => readAcceptanceAnswer(text, names), what: 'wrote acceptance tests', agent: 'tester' },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async writeTestPlan(input, progress, signal) {
      const ran = await codeSession(
        { input, prompt: testPlanPrompt(input), schema: TEST_PLAN_SCHEMA, read: (text) => readTestPlanAnswer(text), what: 'wrote a test plan', agent: 'tester' },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async fix(input, progress, signal) {
      const ran = await codeSession(
        {
          input,
          prompt: fixPrompt(input),
          schema: fixSchemaFor(input),
          read: (text) => readFixAnswer(text),
          what: input.screenTest ? 'healed a screen test' : 'fixed a task',
          writable: true,
          external: true,
          agent: 'fixer',
          ...(input.screenTest ? { extra: [screenTestTool(input.screenTest, input.repositories.map((repository) => repository.name))] } : {}),
        },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async analyzeData(input, progress, signal) {
      const ran = await codeSession(
        {
          input,
          prompt: dataAnalysisPrompt(input),
          schema: DATA_ANALYSIS_SCHEMA,
          read: (text) => readDataAnalysisAnswer(text),
          what: 'analyzed data',
          external: true,
          databases: input.databases.map((each) => each.id),
          codeOptional: true,
          agent: 'analyst',
        },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async checkCloudFormation(input, progress, signal) {
      const ran = await codeSession(
        { input, prompt: cloudCheckPrompt(input), schema: CLOUD_CHECK_SCHEMA, read: (text) => readCloudCheckAnswer(text), what: 'checked cloudformation', external: true, aws: true, agent: 'cloudformation' },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async reviewChanges(input, progress, signal) {
      const names = input.repositories.map((repository) => repository.name);
      const ran = await codeSession(
        { input, prompt: reviewPrompt(input), schema: REVIEW_SCHEMA, read: (text) => readReviewAnswer(text, names), what: 'reviewed a pull request', agent: 'code-reviewer' },
        progress,
        signal,
      );
      return { ...ran.answer, credits: ran.credits, model: ran.model };
    },

    async judge(input, model, signal) {
      const asked = await quietAnswer({ prompt: proofJudgePrompt(input), schema: PROOF_JUDGE_SCHEMA, model, what: 'judge a proof answer' }, signal);
      const judged = readJudgeAnswer(asked.answer);
      if (!judged) throw new Error('the judge answer could not be read');
      return { ...judged, credits: asked.credits, model: asked.model };
    },

    async judgeProof(input, model, signal) {
      const asked = await quietAnswer({ prompt: proofJudgePrompt(input), schema: PROOF_JUDGE_SCHEMA, model, what: 'judge a proof answer' }, signal);
      const judged = readJudgeAnswer(asked.answer);
      if (!judged) throw new Error('the judge answer could not be read');
      return { ...judged, credits: asked.credits, model: asked.model };
    },

    async signOut() {
      // O login fica no Gerenciador de Credenciais do Windows, para o próximo "Conectar"; o motor para.
      await stop();
    },

    dispose: stop,
  };
}
