import { readDraftHabits, readTaskPilot, readTeamsApprovals } from '../domain/tasks/pilot';
import { readPipelinePicks, readReleaseGuard } from '../domain/delivery/release-desk';
import { readAgentSolve } from '../domain/ai/agent-solve';
import { readDevUrls, readLane } from '../domain/ai/esteira';
import { readRehearsals } from '../domain/delivery/rehearsal';
import { readTaskReach } from '../domain/delivery/branch-health';
import { readDefectScore } from '../domain/quality/defects';
import { readFiles } from '../domain/tasks/attachments';
import { readReorgMemory } from '../domain/tasks/reorganize';
import { readNoticeTimes, readThread } from '../domain/control/thread';
import type { FocusThread } from '../domain/control/thread';
import { readSessionDecisions } from '../domain/vscode/sessions';
import { MAGNIFIER_SHORTCUT } from '../domain/settings/outside';
import { readRunbook } from '../domain/delivery/runbook';
import { readTrailLinks } from '../domain/tasks/trail';
import { readPremortem } from '../domain/delivery/premortem';
import { readHotspots } from '../domain/delivery/hotspots';
import type { RepoHeat } from '../domain/delivery/hotspots';
import { cleanSpec } from '../domain/ai/spec';
import type { TaskSpec } from '../domain/ai/spec';
import { readParallelAgents } from '../domain/ai/parallel';
import { readSlicing } from '../domain/tasks/slicing';
import { readWeekPlan } from '../domain/delivery/week-plan';
import type { WeekPlan } from '../domain/delivery/week-plan';
import { readFirstDay } from '../domain/brain/first-day';
import { readPrEnvSettings, readPrEnvironments } from '../domain/delivery/pr-environments';
import type { PrEnvironment } from '../domain/delivery/pr-environments';
import type { FirstDayGuide } from '../domain/brain/first-day';
import type { Snapshot } from '../contracts/api';
import { readSpendDay } from '../domain/costs/spend-log';
import type { SpendDay } from '../domain/costs/spend-log';
import { weekMinute } from '../domain/delivery/freeze';
import type { HomologNote, HomologPost } from '../domain/delivery/homolog-group';
import { readWorkdays } from '../domain/tasks/workdays';
import type { DemoScript, DemoStep } from '../domain/delivery/demo-script';
import { readDoneLists } from '../domain/quality/done';
import type { TaskQuality } from '../domain/quality/model';
import type {
  RequesterTold,
  WikiDraft,
  AwsCostReading,
  DependencyReport,
  IncidentWar,
  TaskHotfix,
  HealthLogErrors,
  ProductionIncident,
  AuditEntry,
  FreezePeriod,
  FreezeWindow,
  WeekTime,
  Release,
  RepoStudy,
  ReleaseConsent,
  AiUsage,
  AppProblem,
  AzureProject,
  Pipeline,
  BrainNote,
  CardCategory,
  FocusMode,
  WaitingOn,
  WatchedCard,
  CardAncestor,
  CardChange,
  CardInfo,
  CardNote,
  CardSync,
  Connection,
  ConnectionId,
  ConnectionMethod,
  Finding,
  FindingSection,
  FindingVerdict,
  Focus,
  InboxAuto,
  InboxItem,
  InboxSource,
  NoteKind,
  NoteReview,
  NoteSource,
  NoteSourceKind,
  NoteStatus,
  NoteTrust,
  PendingItem,
  Prevalidation,
  PrevalidationProblem,
  PrevalidationStatus,
  PrevalidationWait,
  RepositoryDef,
  Settings,
  SystemDef,
  Task,
  TaskDraft,
  TaskEffort,
  TaskOrigin,
  TaskStage,
  TaskHours,
  TaskHandoff,
  WorkSpan,
} from '../domain/model';
import { AUDIT_KEEP, recoverAudit } from '../domain/delivery/audit';
import { ALERT_GROUPS, ALERTS_KEEP } from '../domain/control/alerts';
import type { Alert, AlertGroup } from '../domain/control/alerts';
import { AREA_OF, DONE_KEEP } from '../domain/control/done';
import type { DoneEntry } from '../domain/control/done';
import { keepIncidents } from '../domain/delivery/incident';
import { KIND_OF_SECTION, TRUST_OF_SOURCE } from '../domain/brain/brain';
import { featuresOf } from '../domain/connections/features';
import { variableDef, variablesOf } from '../domain/connections/variables';
import type { KeptValue } from '../domain/connections/variables';
import { TASK_STAGE_ORDER } from '../domain/model';
import { AI_SPEND_KINDS } from '../domain/tasks/cost';
import type { TaskSpend } from '../domain/tasks/cost';
import type { Briefing } from '../domain/tasks/news';
import { readAutoModes } from '../domain/ai/autopilot';
import { readAgentLevels, readAgentModels, readModelCatalogs, readRoleModels } from '../domain/ai/agent-models';
import { readAgentGuides } from '../domain/ai/agent-guides';
import { readFlowLog } from '../domain/tasks/flow-time';
import type { FlowMark } from '../domain/tasks/flow-time';
import { readReviewLessons } from '../domain/review/lessons';
import type { ReviewLesson } from '../domain/review/lessons';
import { readBugOrigins } from '../domain/tasks/bug-origin';
import { readAgentFlows } from '../domain/ai/flows';
import { DATABASE_ENVIRONMENTS, DATABASE_FLAVORS, MAX_ROWS_DEFAULT, MAX_ROWS_LIMIT, QUERY_LOG_KEEP, TIMEOUT_DEFAULT, TIMEOUT_LIMIT, DEFAULT_SSH_PORT, databasePasswordName, databaseSshSecretName, defaultPort } from '../domain/databases/model';
import type { DatabaseConnection, DatabaseQueryLog } from '../domain/databases/model';
import type { ProofState } from '../domain/proof/model';
import type { AgentWorkStatus, FixWork, FlowRun, Reproduction, ResumeKind, TaskResume, TestPlan } from '../domain/model';
import type { DataAnalysis } from '../domain/databases/analysis';
import type { CloudCheck } from '../domain/cloudformation/model';
import { RESUME_KINDS } from '../domain/ai/resume';
import { readProof } from '../domain/proof/proof-state';
import { CONSENT_VERSION, readAlone, withConsentMigrated } from '../domain/control/consent';
import { keptChatRequests, readChatRequests } from '../domain/chat/requests';
import type { ChatRequest } from '../domain/chat/model';
import { readDidLog, readRecipes } from '../domain/habits/recipes';
import type { DidMark } from '../domain/habits/recipes';
import { readPins } from '../domain/habits/pins';
import { readRoster } from '../domain/delivery/team-view';
import { readRetroState } from '../domain/rituals/retro';
import type { RetroState } from '../domain/rituals/retro';
import { readTransferSystems } from '../domain/settings/transfer';

/**
 * O que o app guarda de um dia para o outro: só o que a pessoa fez. Todo o
 * resto na tela (conexões, pipelines, o que os agentes fizeram) é refeito
 * quando o app abre.
 *
 * O formato no disco tem uma versão. Quando ele muda, o `migrate` aprende mais
 * um passo, e os arquivos antigos continuam abrindo.
 */

export const STATE_VERSION = 5;

/** O que fica guardado de uma conexão: nunca um segredo, só o que a tela mostra sobre ela. */
export interface KeptConnection {
  id: Extract<ConnectionId, 'azure' | 'copilot' | 'bedrock' | 'calendar' | 'folders' | 'teams' | 'datadog'>;
  connected: boolean;
  account?: string;
  method?: ConnectionMethod;
  detail?: string;
  checkedAt?: string;
  cardsReadAt?: string;
  messagesReadAt?: string;
  /** Microsoft 365: até quando os e-mails já foram lidos, e se falta Mail.Read. */
  mailReadAt?: string;
  mailBlocked?: boolean;
  signedInAt?: string;
}

export interface PersistedState {
  version: typeof STATE_VERSION;
  tasks: Task[];
  inbox: InboxItem[];
  pending: PendingItem[];
  systems: SystemDef[];
  repositories: RepositoryDef[];
  settings: Settings;
  /** Ajustes › Administração: valores que não são segredo. Os segredos ficam guardados em outro lugar, cifrados. */
  variables: Record<string, KeptValue>;
  /**
   * As contagens de cada nota do Cérebro que mudam o tempo todo. As notas em si
   * ficam guardadas à parte, um arquivo para cada (`BrainStore`).
   */
  brainStats: Record<string, NoteStats>;
  /** As notas como eram guardadas antes da 0.9.0, dentro deste arquivo. Lidas uma vez, para sair daqui; nunca gravadas. */
  oldBrain?: BrainNote[];
  /** O que o Azure mostrou da última vez, para dar para configurar os sistemas sem conexão. */
  azureProjects: AzureProject[];
  connections: KeptConnection[];
  /** Créditos de IA usados, contados por mês ("2026-11"); e o que o Automático gastou no último dia dele. */
  aiUsage: { month: string; used: number; automatic?: AiUsage['automatic'] };
  /** O livro-caixa da IA, dia a dia (`domain/costs/spend-log`), para o painel de custos. */
  spendLog?: SpendDay[];
  /** A tarefa atual. Guardada para que um período cortado pelo app fechando termine onde foi visto por último. */
  focus?: Focus;
  /** "Novidades": a última vez que a pessoa disse "Visto", e o resumo da IA, para não pedir de novo ao abrir. */
  briefing?: Briefing;
  /** As pipelines do Azure que o app achou, com os nomes e ambientes que a pessoa deu aos stages. */
  pipelines?: Pipeline[];
  /** As Subidas para produção: as que estão andando e as últimas que terminaram. */
  releases?: Release[];
  /** Quem subiu o quê, quando e com qual aprovação. Ausente nos arquivos de antes da 0.14.0: refeito a partir das tarefas. */
  audit?: AuditEntry[];
  /** A leitura automática de cada repositório pelo Cérebro: o commit lido e quando. */
  brainStudy?: RepoStudy[];
  /** A caixa de avisos. Ausente nos arquivos de antes dela: o motor a começa com o que a Sala já mostra, como visto. */
  alerts?: Alert[];
  /** "O que o Maestro fez por você": o que os agentes fizeram sozinhos, e o que foi desfeito. */
  doneForYou?: DoneEntry[];
  /** O tempo em cada tarefa: quando cada uma foi a atual, das últimas semanas. */
  workLog?: WorkSpan[];
  /** O bloco de foco de agora, ou o que acabou e ainda não foi visto. */
  focusMode?: FocusMode;
  /** "O fio": próximo passo, tarefas para voltar, "para depois" e as tarefas de hoje. */
  thread?: FocusThread;
  /** Os alarmes de produção que viraram (ou podem virar) card de bug. */
  incidents?: ProductionIncident[];
  /** As bibliotecas de cada repositório, da última conferida. */
  dependencies?: DependencyReport[];
  /** O último roteiro da demo da sprint. */
  demoScript?: DemoScript;
  /** Por onde cada tarefa passou e quando (as marcas de etapa). */
  flowLog?: FlowMark[];
  /** As regras do time que a revisão aprendeu, e as deixadas de lado. */
  reviewLessons?: ReviewLesson[];
  /** O custo da AWS por sistema, da última leitura do Cost Explorer. */
  awsCost?: AwsCostReading;
  /** Pôr à prova: o uso real, as chaves do ensaio, o que ele segurou e a última conferência. */
  proof?: ProofState;
  /** O último plano de quem faz o quê na semana. */
  weekPlan?: WeekPlan;
  /** O último guia do primeiro dia de quem chega. */
  firstDay?: FirstDayGuide;
  /** Os bancos de dados cadastrados (sem senha: ela fica no cofre). */
  databases?: DatabaseConnection[];
  /** As consultas feitas aos bancos: o SQL e quantas linhas, nunca os dados. */
  databaseLog?: DatabaseQueryLog[];
  /** Os ambientes de teste por PR (os ligados e os do mês). */
  prEnvironments?: PrEnvironment[];
  /** O que a conversa com o Maestro pediu para fazer lá fora, esperando (ou depois de) aprovação. */
  chatRequests?: ChatRequest[];
  /** O que a pessoa fez depois das Subidas (receitas). */
  didLog?: DidMark[];
  /** A última retrospectiva e o combinado dela. */
  retro?: RetroState;
  /** Os arquivos quentes de cada repositório e quem conhece cada um. */
  hotspots?: RepoHeat[];
  /** A tarefa de que a pessoa se afastou. */
  /**
   * Chaves que uma versão mais nova do app escreveu e que esta não conhece. Elas
   * são gravadas de volta como estavam, para que ir e voltar de versão não perca
   * nada.
   */
  extra?: Record<string, unknown>;
}

/**
 * O que o app guarda à parte sobre uma nota, nunca as palavras dela: com
 * quantos pedidos ela foi, quando se viu pela última vez que ela ainda vale e
 * as notas mantidas separadas dela.
 */
export type NoteStats = Pick<BrainNote, 'uses' | 'lastUsedAt' | 'checkedAt' | 'goodUses' | 'apart'>;

/** Lançado para um arquivo de dados gravado por uma versão mais nova do app: ele abre só para leitura. */
export class NewerVersionError extends Error {
  constructor(readonly version: number) {
    super(`This data file was written by a newer version of the app (${version}).`);
    this.name = 'NewerVersionError';
  }
}

/** O mês em que os créditos são contados. */
export const monthOf = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

export const DEFAULT_SETTINGS: Settings = {
  captureShortcut: 'Ctrl + Alt + A',
  startWithSystem: false,
  maxTasksInProgress: 3,
  tasksFolder: '',
  automatic: false,
  followBranch: true,
  cardNotes: true,
  sound: false,
  workday: { start: '09:00', end: '18:00' },
  learnAlone: true,
  learnFromMessages: true,
  localAi: { search: true, gardener: true, voice: true },
  speechVoice: '',
  conversation: { sendAlone: true },
  releaseFreeze: { weekdays: [], monthEndDays: 0, dates: [], windows: [], periods: [] },
  releaseScheduler: { enabled: true, project: '', pool: '', mergeWaitMinutes: 60 },
  agents: {},
  consent: CONSENT_VERSION,
};

export function emptyState(): PersistedState {
  return {
    version: STATE_VERSION,
    tasks: [],
    inbox: [],
    pending: [],
    systems: [],
    repositories: [],
    settings: { ...DEFAULT_SETTINGS },
    variables: {},
    brainStats: {},
    azureProjects: [],
    connections: [],
    aiUsage: { month: '', used: 0 },
  };
}

/* ----------------------------------------------------------- lendo arquivos */

type Loose = Record<string, unknown>;

const isRecord = (value: unknown): value is Loose => typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback);
const optionalText = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);
const SOURCES: readonly InboxSource[] = ['teams', 'email', 'meeting', 'other', 'conversation'];
const source = (value: unknown): InboxSource => (SOURCES.includes(value as InboxSource) ? (value as InboxSource) : 'other');

function images(value: unknown): InboxItem['images'] {
  const kept = list(value).flatMap((entry) =>
    isRecord(entry) && typeof entry['src'] === 'string'
      ? [{ src: entry['src'], width: Number(entry['width']) || 0, height: Number(entry['height']) || 0 }]
      : [],
  );
  return kept.length > 0 ? kept : undefined;
}

/** Tira as chaves cujo valor é `undefined`, para que o que é lido de volta seja igual ao que foi gravado. */
function compact<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
}

/** O que o organizador sugeriu para um pedido, quando já o leu. */
function draft(value: unknown): TaskDraft | undefined {
  if (!isRecord(value) || typeof value['title'] !== 'string') return undefined;
  const given = value['priority'];
  const priority: TaskDraft['priority'] = given === 1 || given === 2 || given === 3 ? given : undefined;
  return compact({
    title: value['title'],
    summary: text(value['summary']),
    acceptance: list(value['acceptance']).filter((line): line is string => typeof line === 'string'),
    systemId: optionalText(value['systemId']),
    dueOn: optionalText(value['dueOn']),
    priority,
    cardType: optionalText(value['cardType']),
    effort: effort(value['effort']),
  });
}

const effort = (value: unknown): TaskEffort | undefined => (value === 'quick' || value === 'long' ? value : undefined);

/** Os endereços aceitos de onde um pedido veio: a conversa no Teams, ou o e-mail no Outlook na web (18/12). */
const CHAT_URL = /^https:\/\/(teams\.(microsoft|cloud\.microsoft)\.com|outlook\.(office|office365|live|cloud\.microsoft)(\.com)?)\//i;

/** Teams: a conversa de onde um pedido veio (e-mail: o assunto e o link). O endereço só é aceito quando é do próprio Teams ou do Outlook. */
function chatOf(value: unknown): InboxItem['chat'] {
  if (!isRecord(value) || typeof value['name'] !== 'string') return undefined;
  const url = optionalText(value['url']);
  return compact({ name: value['name'], id: optionalText(value['id']), url: url && CHAT_URL.test(url) ? url : undefined });
}

function request(entry: unknown): InboxItem[] {
  if (!isRecord(entry) || typeof entry['id'] !== 'string' || typeof entry['text'] !== 'string') return [];
  return [
    compact({
      id: entry['id'],
      text: entry['text'],
      from: optionalText(entry['from']),
      source: source(entry['source']),
      receivedAt: text(entry['receivedAt'], new Date(0).toISOString()),
      systemId: optionalText(entry['systemId']),
      suggestion: draft(entry['suggestion']),
      images: images(entry['images']),
      files: readFiles(entry['files']),
      messageIds: someStrings(entry['messageIds']),
      chat: chatOf(entry['chat']),
      auto: inboxAuto(entry['auto']),
      triage: triageOf(entry['triage']),
    }),
  ];
}

/** Uma resposta das perguntas rápidas: o que ela diz e a certeza, de 0 a 1. */
function certainOf<T>(value: unknown, is: (inner: unknown) => inner is T): { value: T; certainty: number } | undefined {
  if (!isRecord(value) || !is(value['value']) || typeof value['certainty'] !== 'number' || !Number.isFinite(value['certainty'])) return undefined;
  return { value: value['value'], certainty: Math.min(1, Math.max(0, value['certainty'])) };
}
const isBool = (value: unknown): value is boolean => typeof value === 'boolean';
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 200;

/** O que as perguntas rápidas do Copilot disseram de um pedido. */
function triageOf(value: unknown): InboxItem['triage'] {
  if (!isRecord(value)) return undefined;
  const isRequest = certainOf(value['isRequest'], isBool);
  if (!isRequest) return undefined;
  return compact({
    model: typeof value['model'] === 'string' ? value['model'].slice(0, 120) : '',
    isRequest,
    cardType: certainOf(value['cardType'], isText),
    urgent: certainOf(value['urgent'], isBool),
    system: certainOf(value['system'], isText),
  });
}

const AUTO_STEPS: readonly InboxAuto['step'][] = ['queued', 'organizing', 'not-a-request', 'failed'];

/** Em que ponto o app estava com um pedido que transformava em tarefa sozinho. */
function inboxAuto(value: unknown): InboxAuto | undefined {
  if (!isRecord(value)) return undefined;
  const step = oneOf(value['step'], AUTO_STEPS);
  if (!step) return undefined;
  return compact<InboxAuto>({
    step,
    trigger: value['trigger'] === 'click' ? 'click' : 'auto',
    why: optionalText(value['why']),
    attempts: Math.max(0, Math.trunc(number(value['attempts']) ?? 0)),
    at: text(value['at'], new Date(0).toISOString()),
  });
}

const WAITS: readonly PrevalidationWait[] = ['system', 'not-allowed', 'no-code', 'daily-limit', 'ai-off'];

/** O pedido de onde uma tarefa veio, com os prints dele. Sem o pedido, não há origem para guardar. */
function origin(value: unknown): TaskOrigin | undefined {
  if (!isRecord(value)) return undefined;
  const kept = value['request'];
  if (!isRecord(kept) || typeof kept['id'] !== 'string' || typeof kept['text'] !== 'string') return undefined;
  const by = value['draftBy'];
  return compact<TaskOrigin>({
    request: compact({
      id: kept['id'],
      text: kept['text'],
      from: optionalText(kept['from']),
      source: source(kept['source']),
      receivedAt: text(kept['receivedAt'], new Date(0).toISOString()),
      systemId: optionalText(kept['systemId']),
      images: images(kept['images']),
      files: readFiles(kept['files']),
      messageIds: someStrings(kept['messageIds']),
      chat: chatOf(kept['chat']),
    }),
    draftBy: by === 'ai' || by === 'rules' ? by : 'person',
    automatic: value['automatic'] === true,
    createdAt: text(value['createdAt'], new Date(0).toISOString()),
    waiting: oneOf(value['waiting'], WAITS),
  });
}

function followUp(entry: unknown): PendingItem[] {
  if (!isRecord(entry) || typeof entry['id'] !== 'string' || typeof entry['taskId'] !== 'string') return [];
  return [
    compact({
      id: entry['id'],
      taskId: entry['taskId'],
      text: text(entry['text']),
      from: optionalText(entry['from']),
      source: source(entry['source']),
      createdAt: text(entry['createdAt'], new Date(0).toISOString()),
      images: images(entry['images']),
      files: readFiles(entry['files']),
      messageIds: someStrings(entry['messageIds']),
      doneAt: optionalText(entry['doneAt']),
    }),
  ];
}

const NOT_STARTED = { status: 'not-started' } as const;

const oneOf = <T extends string>(value: unknown, options: readonly T[]): T | undefined =>
  options.includes(value as T) ? (value as T) : undefined;
const strings = (value: unknown): string[] => list(value).filter((entry): entry is string => typeof entry === 'string');
/** Uma lista de nomes que fica de fora por completo quando não tem nada. */
const someStrings = (value: unknown): string[] | undefined => {
  const kept = strings(value).filter(Boolean);
  return kept.length > 0 ? kept : undefined;
};
const number = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

const CATEGORIES: readonly CardCategory[] = ['proposed', 'in-progress', 'resolved', 'completed', 'removed'];

function card(value: unknown): CardInfo | undefined {
  if (!isRecord(value) || typeof value['url'] !== 'string') return undefined;
  return compact({
    url: value['url'],
    state: text(value['state']),
    category: oneOf(value['category'], CATEGORIES) ?? 'proposed',
    type: text(value['type']),
    rev: number(value['rev']),
    arrivedAt: optionalText(value['arrivedAt']),
    path: cardPath(value['path']),
    openChildren: number(value['openChildren']),
  });
}

/** A árvore acima do card: só os níveis que vieram inteiros. */
function cardPath(value: unknown): CardAncestor[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const path = value.flatMap((each): CardAncestor[] =>
    isRecord(each) && typeof each['id'] === 'number' && typeof each['url'] === 'string'
      ? [{ id: each['id'], type: text(each['type']), title: text(each['title']), url: each['url'] }]
      : [],
  );
  return path.length > 0 ? path : undefined;
}

function cardCreation(value: unknown): Task['cardCreation'] {
  if (!isRecord(value) || typeof value['startedAt'] !== 'string' || typeof value['project'] !== 'string' || typeof value['title'] !== 'string') return undefined;
  return { startedAt: value['startedAt'], project: value['project'], title: value['title'] };
}

function cardNote(value: unknown): CardNote[] {
  if (!isRecord(value) || typeof value['day'] !== 'string') return [];
  const lines = list(value['lines']).flatMap((line) =>
    isRecord(line) && typeof line['note'] === 'string' ? [{ at: text(line['at']), note: line['note'] }] : [],
  );
  if (lines.length === 0) return [];
  return [compact({ day: value['day'], id: number(value['id']), lines, sent: Math.min(lines.length, Math.max(0, Math.trunc(number(value['sent']) ?? 0))) })];
}

/** O que ainda precisa chegar ao card da tarefa, e o que já chegou. O que não dá para ler fica de fora. */
function cardSync(value: unknown): CardSync | undefined {
  if (!isRecord(value)) return undefined;
  const move = value['move'];
  const moved = value['moved'];
  const problem = value['problem'];
  const notes = list(value['notes']).flatMap(cardNote);
  const kept = compact<CardSync>({
    move:
      isRecord(move) && oneOf(move['why'], ['start', 'done', 'undo'] as const)
        ? compact({ why: oneOf(move['why'], ['start', 'done', 'undo'] as const) ?? 'start', from: text(move['from']), state: optionalText(move['state']), at: text(move['at'], new Date(0).toISOString()) })
        : undefined,
    moved:
      isRecord(moved) && typeof moved['from'] === 'string' && typeof moved['to'] === 'string'
        ? { from: moved['from'], to: moved['to'], at: text(moved['at'], new Date(0).toISOString()) }
        : undefined,
    notes: notes.length > 0 ? notes : undefined,
    problem:
      isRecord(problem) && typeof problem['said'] === 'string' && oneOf(problem['what'], ['move', 'note'] as const)
        ? { what: oneOf(problem['what'], ['move', 'note'] as const) ?? 'move', said: problem['said'], at: text(problem['at'], new Date(0).toISOString()) }
        : undefined,
  });
  return Object.keys(kept).length > 0 ? kept : undefined;
}

function verdict(value: unknown): FindingVerdict | undefined {
  if (!isRecord(value)) return undefined;
  if (value['kind'] === 'right' || value['kind'] === 'asked') return { kind: value['kind'] };
  if (value['kind'] === 'wrong' && typeof value['correction'] === 'string') return { kind: 'wrong', correction: value['correction'] };
  if (value['kind'] === 'answered' && typeof value['answer'] === 'string') return { kind: 'answered', answer: value['answer'] };
  return undefined;
}

const SECTIONS: readonly FindingSection[] = ['where', 'changes', 'questions', 'risks'];

function finding(value: unknown): Finding[] {
  if (!isRecord(value) || typeof value['id'] !== 'string' || typeof value['text'] !== 'string') return [];
  const section = oneOf(value['section'], SECTIONS);
  if (!section) return [];
  return [
    compact({
      id: value['id'],
      section,
      text: value['text'],
      repository: optionalText(value['repository']),
      path: optionalText(value['path']),
      verdict: verdict(value['verdict']),
      noteId: optionalText(value['noteId']),
    }),
  ];
}

const RUN_STATUSES: readonly PrevalidationStatus[] = ['queued', 'running', 'done', 'failed', 'cancelled', 'interrupted', 'stale'];
const RUN_PROBLEMS: readonly PrevalidationProblem[] = [
  'not-allowed',
  'no-code',
  'over-limit',
  'policy',
  'unreadable-answer',
  'timeout',
  'offline',
  'unexpected',
];

function prevalidation(value: unknown): Prevalidation | undefined {
  if (!isRecord(value) || typeof value['runId'] !== 'string') return undefined;
  const status = oneOf(value['status'], RUN_STATUSES);
  if (!status) return undefined;
  return compact({
    runId: value['runId'],
    status,
    startedAt: text(value['startedAt'], new Date(0).toISOString()),
    finishedAt: optionalText(value['finishedAt']),
    progress: optionalText(value['progress']),
    understanding: optionalText(value['understanding']),
    size: oneOf(value['size'], ['small', 'medium', 'large'] as const),
    sizeWhy: optionalText(value['sizeWhy']),
    confidence: oneOf(value['confidence'], ['low', 'medium', 'high'] as const),
    findings: list(value['findings']).flatMap(finding),
    usedNoteIds: strings(value['usedNoteIds']),
    credits: number(value['credits']),
    model: optionalText(value['model']),
    codeRead: list(value['codeRead']).flatMap((entry) =>
      isRecord(entry) && typeof entry['repository'] === 'string'
        ? [compact({ repository: entry['repository'], branch: text(entry['branch']), fetchedAt: optionalText(entry['fetchedAt']) })]
        : [],
    ),
    problem: oneOf(value['problem'], RUN_PROBLEMS),
    automatic: value['automatic'] === true ? true : undefined,
    key: optionalText(value['key']),
    keptAt: optionalText(value['keptAt']),
    similarTaskIds: nonEmpty(strings(value['similarTaskIds'])),
    cardDraft: isRecord(value['cardDraft'])
      ? compact({
          acceptance: strings(value['cardDraft']['acceptance']),
          testSteps: strings(value['cardDraft']['testSteps']),
          appliedAt: optionalText(value['cardDraft']['appliedAt']),
          askedAt: optionalText(value['cardDraft']['askedAt']),
        })
      : undefined,
  });
}

const NOTE_KINDS: readonly NoteKind[] = ['where', 'how-it-works', 'how-to', 'careful', 'who', 'preference'];
const NOTE_SOURCES: readonly NoteSourceKind[] = ['taught', 'correction', 'answer', 'edit', 'file', 'code', 'message'];
const NOTE_TRUSTS: readonly NoteTrust[] = ['high', 'medium', 'low'];
const NOTE_STATUSES: readonly NoteStatus[] = ['active', 'review', 'archived', 'replaced'];

function noteSource(value: unknown): NoteSource | undefined {
  if (!isRecord(value)) return undefined;
  const kind = oneOf(value['kind'], NOTE_SOURCES);
  if (!kind) return undefined;
  return compact({
    kind,
    by: optionalText(value['by']),
    taskId: optionalText(value['taskId']),
    findingId: optionalText(value['findingId']),
    said: optionalText(value['said']),
  });
}

function noteReview(value: unknown): NoteReview | undefined {
  if (!isRecord(value)) return undefined;
  if (value['why'] === 'conflict' && typeof value['with'] === 'string') return { why: 'conflict', with: value['with'] };
  if (value['why'] === 'missing-path' && typeof value['path'] === 'string') return { why: 'missing-path', path: value['path'] };
  if (value['why'] === 'suggested') return typeof value['agent'] === 'string' ? { why: 'suggested', agent: value['agent'].slice(0, 80) } : { why: 'suggested' };
  return undefined;
}

/**
 * Uma nota de antes da 0.9.0 dizia de onde veio com `from`: uma correção, ou a
 * resposta a uma pergunta, feita sobre um achado. O achado, quando ainda está
 * lá, diz qual dos dois, e sobre o que é a nota.
 */
function oldOrigin(value: unknown, tasks: readonly Task[]): { source: NoteSource; kind: NoteKind } | undefined {
  if (!isRecord(value) || typeof value['taskId'] !== 'string') return undefined;
  const taskId = value['taskId'];
  const findingId = optionalText(value['findingId']);
  const finding = findingId
    ? tasks.find((entry) => entry.id === taskId)?.prevalidation?.findings.find((entry) => entry.id === findingId)
    : undefined;
  return {
    source: compact<NoteSource>({
      kind: finding?.verdict?.kind === 'answered' ? 'answer' : 'correction',
      taskId,
      findingId,
      said: optionalText(value['said']),
    }),
    kind: finding ? KIND_OF_SECTION[finding.section] : 'how-it-works',
  };
}

function texts(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const kept = Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

function note(value: unknown, tasks: readonly Task[]): BrainNote[] {
  if (!isRecord(value) || typeof value['id'] !== 'string' || typeof value['text'] !== 'string') return [];
  const old = oldOrigin(value['from'], tasks);
  const source = noteSource(value['source']) ?? old?.source ?? { kind: 'taught' };
  const review = noteReview(value['review']);
  const status = oneOf(value['status'], NOTE_STATUSES) ?? 'active';
  const createdAt = text(value['createdAt'], new Date(0).toISOString());
  const goodUses = number(value['goodUses']);
  return [
    compact<BrainNote>({
      id: value['id'],
      text: value['text'],
      kind: oneOf(value['kind'], NOTE_KINDS) ?? old?.kind ?? 'how-it-works',
      systemId: optionalText(value['systemId']),
      repositoryIds: strings(value['repositoryIds']),
      paths: strings(value['paths']),
      source,
      trust: oneOf(value['trust'], NOTE_TRUSTS) ?? TRUST_OF_SOURCE[source.kind],
      // Esperar a pessoa precisa de um motivo; sem ele, a nota simplesmente está em uso.
      status: status === 'review' && !review ? 'active' : status,
      review: status === 'review' ? review : undefined,
      replacedBy: optionalText(value['replacedBy']),
      createdAt,
      updatedAt: text(value['updatedAt'], createdAt),
      extra: texts(value['extra']),
      uses: number(value['uses']) ?? 0,
      lastUsedAt: optionalText(value['lastUsedAt']),
      checkedAt: optionalText(value['checkedAt']),
      goodUses: goodUses ? Math.max(0, Math.trunc(goodUses)) : undefined,
      apart: someStrings(value['apart']),
    }),
  ];
}

/** As contagens guardadas de cada nota; uma nota nunca usada não tem nenhuma. */
function brainStats(value: unknown): Record<string, NoteStats> {
  if (!isRecord(value)) return {};
  const kept: Record<string, NoteStats> = {};
  for (const [id, entry] of Object.entries(value)) {
    if (!isRecord(entry)) continue;
    const goodUses = number(entry['goodUses']);
    kept[id] = compact<NoteStats>({
      uses: Math.max(0, Math.trunc(number(entry['uses']) ?? 0)),
      lastUsedAt: optionalText(entry['lastUsedAt']),
      checkedAt: optionalText(entry['checkedAt']),
      goodUses: goodUses ? Math.max(0, Math.trunc(goodUses)) : undefined,
      apart: someStrings(entry['apart']),
    });
  }
  return kept;
}

/** O que vale guardar sobre cada nota: uma nota nunca usada, nunca conferida e separada de nenhuma não precisa de nada. */
export function statsOf(notes: readonly BrainNote[]): Record<string, NoteStats> {
  const ids = new Set(notes.map((note) => note.id));
  const kept: Record<string, NoteStats> = {};
  for (const note of notes) {
    // Uma nota que se foi deixa de ser mantida separada de qualquer outra.
    const apart = note.apart?.filter((id) => ids.has(id));
    if (!note.uses && !note.lastUsedAt && !note.checkedAt && !note.goodUses && !apart?.length) continue;
    kept[note.id] = compact<NoteStats>({
      uses: note.uses,
      lastUsedAt: note.lastUsedAt,
      checkedAt: note.checkedAt,
      goodUses: note.goodUses || undefined,
      apart: apart?.length ? apart : undefined,
    });
  }
  return kept;
}

function azureProject(value: unknown): AzureProject[] {
  if (!isRecord(value) || typeof value['name'] !== 'string') return [];
  return [
    { name: value['name'], boards: strings(value['boards']), repositories: strings(value['repositories']), pipelines: strings(value['pipelines']) },
  ];
}

const METHODS: readonly ConnectionMethod[] = ['microsoft', 'az', 'pat', 'gh', 'device', 'token', 'github', 'm365', 'm365-code', 'aws-profile', 'aws-keys', 'aws-api-key', 'aws-console', 'datadog-token', 'datadog-keys', 'datadog-oauth'];
const KEPT_CONNECTIONS = ['azure', 'copilot', 'bedrock', 'calendar', 'folders', 'teams', 'datadog'] as const;

function keptConnection(value: unknown): KeptConnection[] {
  if (!isRecord(value)) return [];
  const id = oneOf(value['id'], KEPT_CONNECTIONS);
  if (!id) return [];
  return [
    compact({
      id,
      connected: value['connected'] === true,
      account: optionalText(value['account']),
      method: oneOf(value['method'], METHODS),
      detail: optionalText(value['detail']),
      checkedAt: optionalText(value['checkedAt']),
      cardsReadAt: optionalText(value['cardsReadAt']),
      messagesReadAt: optionalText(value['messagesReadAt']),
      mailReadAt: optionalText(value['mailReadAt']),
      mailBlocked: value['mailBlocked'] === true ? true : undefined,
      signedInAt: optionalText(value['signedInAt']),
    }),
  ];
}

/** Só as variáveis que o app conhece, e nunca um segredo, mesmo que um tenha sido escrito aqui por engano. */
function keptVariables(value: unknown): Record<string, KeptValue> {
  if (!isRecord(value)) return {};
  const kept: Record<string, KeptValue> = {};
  for (const [name, entry] of Object.entries(value)) {
    const def = variableDef(name);
    if (!def || def.secret || !isRecord(entry) || typeof entry['value'] !== 'string') continue;
    kept[name] = { value: entry['value'], source: entry['source'] === 'connect' ? 'connect' : 'you' };
  }
  return kept;
}

function task(entry: unknown): Task[] {
  if (!isRecord(entry) || typeof entry['id'] !== 'string' || typeof entry['title'] !== 'string') return [];
  const stage = TASK_STAGE_ORDER.includes(entry['stage'] as TaskStage) ? (entry['stage'] as TaskStage) : 'todo';
  const priority = entry['priority'] === 1 || entry['priority'] === 3 ? entry['priority'] : 2;
  const stopped = entry['stoppedAt'];
  const known = entry as Partial<Task>;
  return [
    compact({
      id: entry['id'],
      cardId: typeof entry['cardId'] === 'number' ? entry['cardId'] : undefined,
      title: entry['title'],
      systemId: optionalText(entry['systemId']),
      requestedBy: optionalText(entry['requestedBy']),
      summary: text(entry['summary']),
      acceptance: list(entry['acceptance']).filter((line): line is string => typeof line === 'string'),
      priority,
      dueOn: optionalText(entry['dueOn']),
      cardType: optionalText(entry['cardType']),
      effort: effort(entry['effort']),
      stage,
      stoppedAt:
        isRecord(stopped) && typeof stopped['note'] === 'string'
          ? {
              note: stopped['note'],
              at: text(stopped['at'], new Date(0).toISOString()),
              ...(stopped['by'] === 'ai' ? { by: 'ai' as const } : {}),
            }
          : undefined,
      lastActivityAt: text(entry['lastActivityAt'], new Date(0).toISOString()),
      // O que só as conexões podem preencher fica guardado como foi escrito, quando está lá.
      repositories: Array.isArray(known.repositories) ? known.repositories : [],
      // Uma revisão que estava rodando quando o app fechou não está mais.
      review: isRecord(known.review) ? { ...known.review, running: undefined } : { status: 'none' },
      promotions: isRecord(known.promotions) ? known.promotions : { dev: NOT_STARTED, hml: NOT_STARTED, prod: NOT_STARTED },
      clientValidation: known.clientValidation ?? 'not-sent',
      clientValidationSince: optionalText(entry['clientValidationSince']),
      mixedChanges: isRecord(known.mixedChanges) ? known.mixedChanges : undefined,
      documents: Array.isArray(known.documents) ? known.documents : [],
      history: list(entry['history']).flatMap((line) =>
        isRecord(line) && typeof line['text'] === 'string' ? [{ at: text(line['at']), text: line['text'] }] : [],
      ),
      card: card(entry['card']),
      cardCreation: cardCreation(entry['cardCreation']),
      prevalidation: prevalidation(entry['prevalidation']),
      origin: origin(entry['origin']),
      board: cardSync(entry['board']),
      consent: consent(entry['consent']),
      homologPost: homologPost(entry['homologPost']),
      aiSpend: aiSpend(entry['aiSpend']),
      cardChange: cardChange(entry['cardChange']),
      autopilot: isRecord(known.autopilot) ? known.autopilot : undefined,
      // Só o que o app escreveu: onde, quando e a amostra mascarada ("AKIA…(20)"), nunca o valor.
      secretScan: isRecord(known.secretScan) && Array.isArray(known.secretScan.findings) ? known.secretScan : undefined,
      prReplies: prReplies(entry['prReplies']),
      cardMessages: isRecord(known.cardMessages) && Array.isArray(known.cardMessages.items) ? known.cardMessages : undefined,
      hours: taskHours(entry['hours']),
      handoff: handoff(entry['handoff']),
      dueGuessed: entry['dueGuessed'] === true ? (true as const) : undefined,
      dueWarnedOn: optionalText(entry['dueWarnedOn']),
      waitingOn: waitingOn(entry['waitingOn']),
      estimate: estimate(entry['estimate']),
      requesterTold: requesterTold(entry['requesterTold']),
      wikiDraft: wikiDraft(entry['wikiDraft']),
      bugOrigins: readBugOrigins(entry['bugOrigins']),
      hotfix: taskHotfix(entry['hotfix']),
      slicing: readSlicing(entry['slicing']),
      quality: taskQuality(entry['quality']),
      archivedAt: optionalText(entry['archivedAt']),
      broughtBackAt: optionalText(entry['broughtBackAt']),
      // O trabalho dos agentes fica guardado: fechar o app não joga fora o que já foi pago.
      reproduction: agentWork<Reproduction>(entry['reproduction']),
      spec: taskSpec(entry['spec']),
      wantedReviewers: list(entry['wantedReviewers']).filter((name): name is string => typeof name === 'string' && name.length > 0).slice(0, 3).length > 0 ? list(entry['wantedReviewers']).filter((name): name is string => typeof name === 'string' && name.length > 0).slice(0, 3) : undefined,
      fix: agentWork<FixWork>(entry['fix'], (value) => Array.isArray(value['branches'])),
      testPlan: agentWork<TestPlan>(entry['testPlan']),
      cloudCheck: agentWork<CloudCheck>(entry['cloudCheck'], (value) => isRecord(value['ask']) && Array.isArray(value['evidence'])),
      dataAnalysis: agentWork<DataAnalysis>(entry['dataAnalysis'], (value) => typeof value['question'] === 'string' && Array.isArray(value['databaseIds'])),
      flowRun: flowRun(entry['flowRun']),
      solve: readAgentSolve(entry['solve']),
      lane: readLane(entry['lane'], 'O Maestro fechou no meio: tente de novo.'),
      resume: taskResume(entry['resume']),
      trailSent: Array.isArray(entry['trailSent']) ? entry['trailSent'].filter((key): key is string => typeof key === 'string' && key.length < 400).slice(-200) : undefined,
      pilot: readTaskPilot(entry['pilot']),
      rehearsal: readRehearsals(entry['rehearsal'], 'O Maestro fechou no meio do ensaio: rode de novo.'),
      defects: readDefectScore(entry['defects'], 'O Maestro fechou no meio: confira de novo.'),
      reach: readTaskReach(entry['reach']),
    } satisfies Task),
  ];
}

/** A especificação antes do código. Uma que estava sendo escrita quando o app fechou volta como falha, para pedir de novo. */
function taskSpec(value: unknown): TaskSpec | undefined {
  if (!isRecord(value) || typeof value['at'] !== 'string') return undefined;
  const status = value['status'] === 'approved' || value['status'] === 'ready' || value['status'] === 'failed' ? value['status'] : 'failed';
  return compact<TaskSpec>({
    ...cleanSpec(value as Record<string, unknown>),
    status,
    at: value['at'],
    by: value['by'] === 'ai' ? 'ai' : 'rules',
    approvedAt: optionalText(value['approvedAt']),
    credits: number(value['credits']),
    model: optionalText(value['model']),
    asked: optionalText(value['asked']),
    problem: optionalText(value['problem']),
  });
}

/**
 * A qualidade antes da homologação. Os testes dos critérios que ficaram
 * "escrevendo" quando o app fechou voltam como interrompidos.
 */
function taskQuality(value: unknown): TaskQuality | undefined {
  if (!isRecord(value)) return undefined;
  const known = value as TaskQuality;
  const acceptance = isRecord(value['acceptance']) && Array.isArray((value['acceptance'] as Record<string, unknown>)['scenarios']) ? known.acceptance : undefined;
  const ticks = list(value['doneTicks']).filter((id): id is string => typeof id === 'string');
  const quality = compact<TaskQuality>({
    acceptance: acceptance ? { ...acceptance, files: Array.isArray(acceptance.files) ? acceptance.files : [], ...(acceptance.status === 'running' ? { status: 'interrupted' as const, progress: undefined } : {}) } : undefined,
    impact: isRecord(value['impact']) && Array.isArray((value['impact'] as Record<string, unknown>)['items']) ? known.impact : undefined,
    size: isRecord(value['size']) && typeof (value['size'] as Record<string, unknown>)['lines'] === 'number' && Array.isArray((value['size'] as Record<string, unknown>)['sensitive']) ? known.size : undefined,
    split: isRecord(value['split']) && Array.isArray((value['split'] as Record<string, unknown>)['parts']) ? known.split : undefined,
    doneTicks: ticks.length > 0 ? ticks : undefined,
  });
  return Object.keys(quality).length > 0 ? quality : undefined;
}

const AGENT_STATUSES: readonly AgentWorkStatus[] = ['running', 'done', 'failed', 'cancelled', 'interrupted'];

/**
 * O trabalho de um agente na tarefa (reprodução, correção, roteiro,
 * CloudFormation, análise no banco), como foi gravado. O que estava "rodando"
 * quando o app fechou é marcado como interrompido quando o app abre
 * (`interruptAll`), e pode ser retomado (`domain/ai/resume`).
 */
function agentWork<T extends { runId: string; status: AgentWorkStatus; startedAt: string }>(value: unknown, shape: (value: Loose) => boolean = () => true): T | undefined {
  if (!isRecord(value) || typeof value['runId'] !== 'string' || typeof value['startedAt'] !== 'string') return undefined;
  if (!AGENT_STATUSES.includes(value['status'] as AgentWorkStatus) || !shape(value)) return undefined;
  return value as unknown as T;
}

const FLOW_RUN_STATUSES: readonly FlowRun['status'][] = ['running', 'waiting', 'done', 'stopped', 'failed'];

/** O fluxo de agentes da tarefa: em que passo estava. Um fluxo que andava quando o app fechou para ali (`interruptAll`). */
function flowRun(value: unknown): FlowRun | undefined {
  if (!isRecord(value) || typeof value['runId'] !== 'string' || typeof value['flowId'] !== 'string' || typeof value['name'] !== 'string') return undefined;
  if (!FLOW_RUN_STATUSES.includes(value['status'] as FlowRun['status']) || !Array.isArray(value['steps'])) return undefined;
  const steps = (value['steps'] as unknown[]).filter((step): step is FlowRun['steps'][number] => isRecord(step) && typeof step['agent'] === 'string' && typeof step['status'] === 'string');
  return { ...(value as unknown as FlowRun), steps };
}

/** O que já voltou sozinho e o que a pessoa deixou de lado, do trabalho interrompido. */
function taskResume(value: unknown): TaskResume | undefined {
  if (!isRecord(value)) return undefined;
  const auto = isRecord(value['auto'])
    ? Object.fromEntries(Object.entries(value['auto']).filter(([kind, at]) => RESUME_KINDS.includes(kind as ResumeKind) && typeof at === 'string'))
    : {};
  const left = list(value['left']).filter((id): id is string => typeof id === 'string');
  const resume = compact<TaskResume>({ auto: Object.keys(auto).length > 0 ? auto : undefined, left: left.length > 0 ? left : undefined });
  return Object.keys(resume).length > 0 ? resume : undefined;
}

/**
 * A análise no banco como vai para o arquivo: a pergunta, a conclusão, o SQL
 * usado e o que pode estar errado. O que o banco devolveu (os números e casos
 * achados, o que cada consulta mostrou) fica só na memória, como no registro
 * de consultas.
 */
function keptAnalysis(analysis: DataAnalysis): DataAnalysis {
  const { findings: _rows, progress: _progress, queries, ...rest } = analysis;
  return {
    ...rest,
    ...(queries ? { queries: queries.map(({ database, sql }) => ({ database, sql, showed: '' })) } : {}),
    ...(analysis.findings?.length || queries?.some((query) => query.showed) ? { trimmed: true as const } : {}),
  };
}

/** Quando quem pediu foi avisado de que a tarefa chegou em produção. */
function requesterTold(value: unknown): RequesterTold | undefined {
  if (!isRecord(value) || typeof value['at'] !== 'string') return undefined;
  return { at: value['at'], how: value['how'] === 'skipped' ? 'skipped' : 'told' };
}

const WIKI_STATES = new Set(['writing', 'ready', 'published', 'dismissed', 'failed']);

/** A proposta para a wiki. Uma que ficou "escrevendo" quando o app fechou volta como falha, para pedir de novo. */
function wikiDraft(value: unknown): WikiDraft | undefined {
  if (!isRecord(value) || typeof value['project'] !== 'string' || typeof value['path'] !== 'string' || typeof value['startedAt'] !== 'string') return undefined;
  const known = value as unknown as WikiDraft;
  const status = typeof value['status'] === 'string' && WIKI_STATES.has(value['status']) ? known.status : 'failed';
  return compact({
    status: status === 'writing' ? ('failed' as const) : status,
    project: known.project,
    wikiId: optionalText(value['wikiId']),
    path: known.path,
    before: typeof value['before'] === 'string' ? value['before'] : '',
    after: typeof value['after'] === 'string' ? value['after'] : '',
    changes: list(value['changes']).filter((line): line is string => typeof line === 'string'),
    version: optionalText(value['version']),
    url: optionalText(value['url']),
    startedAt: known.startedAt,
    finishedAt: optionalText(value['finishedAt']),
    problem: optionalText(value['problem']),
    by: value['by'] === 'ai' || value['by'] === 'rules' ? known.by : undefined,
    credits: number(value['credits']),
    model: optionalText(value['model']),
  });
}

/** O último roteiro da demo, como foi guardado. */
function demoScript(value: unknown): DemoScript | undefined {
  if (!isRecord(value) || typeof value['from'] !== 'string' || typeof value['to'] !== 'string' || !Array.isArray(value['steps'])) return undefined;
  const known = value as unknown as DemoScript;
  const steps = list(value['steps']).filter((step): step is DemoStep => isRecord(step) && typeof step['taskId'] === 'string' && typeof step['title'] === 'string' && typeof step['show'] === 'string');
  return {
    from: known.from,
    to: known.to,
    withHomologation: value['withHomologation'] === true,
    at: text(value['at']),
    by: value['by'] === 'ai' ? 'ai' : 'rules',
    opening: text(value['opening']),
    steps: steps.map((step) => ({ ...step, where: step.where === 'hml' ? 'hml' : 'prod' })),
    closing: text(value['closing']),
    ...(number(value['credits']) !== undefined ? { credits: number(value['credits'])! } : {}),
    ...(typeof value['model'] === 'string' ? { model: value['model'] } : {}),
  };
}

/** Um pedaço de tempo numa tarefa que ainda existe, com as duas pontas. */
function workSpan(value: unknown, taskIds: ReadonlySet<string>): WorkSpan[] {
  if (!isRecord(value) || typeof value['taskId'] !== 'string' || !taskIds.has(value['taskId'])) return [];
  const from = text(value['from']);
  const to = text(value['to']);
  return Number.isFinite(Date.parse(from)) && Number.isFinite(Date.parse(to)) && from < to ? [{ taskId: value['taskId'], from, to }] : [];
}

/** Quem a tarefa espera, e o card de outro time que o app vigia. */
function waitingOn(value: unknown): WaitingOn | undefined {
  if (!isRecord(value) || typeof value['who'] !== 'string' || !value['who'].trim()) return undefined;
  const card = value['card'];
  const watched: WatchedCard | undefined =
    isRecord(card) && typeof card['id'] === 'number' && typeof card['state'] === 'string'
      ? compact({
          id: card['id'],
          project: text(card['project']),
          type: text(card['type']),
          title: text(card['title']),
          url: text(card['url']),
          state: card['state'],
          category: CATEGORIES.includes(card['category'] as CardCategory) ? (card['category'] as CardCategory) : 'in-progress',
          assignedTo: optionalText(card['assignedTo']),
          checkedAt: text(card['checkedAt'], new Date(0).toISOString()),
          moved:
            isRecord(card['moved']) && typeof card['moved']['from'] === 'string' && typeof card['moved']['to'] === 'string'
              ? { from: card['moved']['from'], to: card['moved']['to'], at: text(card['moved']['at'], new Date(0).toISOString()) }
              : undefined,
          problem: optionalText(card['problem']),
        })
      : undefined;
  return compact({
    who: value['who'],
    what: optionalText(value['what']),
    since: text(value['since'], new Date(0).toISOString()),
    card: watched,
    nudgedAt: optionalText(value['nudgedAt']),
  });
}

/** As horas que já foram para o card, por dia. */
function taskHours(value: unknown): TaskHours | undefined {
  if (!isRecord(value)) return undefined;
  const sent = list(value['sent']).flatMap((entry) =>
    isRecord(entry) && typeof entry['day'] === 'string' && typeof entry['hours'] === 'number' && Number.isFinite(entry['hours'])
      ? [{ day: entry['day'], hours: entry['hours'], at: text(entry['at'], new Date(0).toISOString()) }]
      : [],
  );
  const problem = value['problem'];
  const kept = compact<TaskHours>({
    sent,
    problem: isRecord(problem) && typeof problem['said'] === 'string' ? { said: problem['said'], at: text(problem['at'], new Date(0).toISOString()) } : undefined,
  });
  return sent.length > 0 || kept.problem ? kept : undefined;
}

/** Para quem a tarefa foi passada. */
function handoff(value: unknown): TaskHandoff | undefined {
  if (!isRecord(value) || typeof value['to'] !== 'string' || !value['to']) return undefined;
  return { to: value['to'], at: text(value['at'], new Date(0).toISOString()), summary: text(value['summary']) };
}

/** O bloco de foco: o que vale, ou o que acabou e ainda não foi visto. */
function focusMode(value: unknown): FocusMode | undefined {
  if (!isRecord(value) || typeof value['startedAt'] !== 'string' || typeof value['until'] !== 'string') return undefined;
  const calendar = value['calendar'];
  return compact({
    startedAt: value['startedAt'],
    until: value['until'],
    taskId: optionalText(value['taskId']),
    calendar: isRecord(calendar) ? compact({ eventId: optionalText(calendar['eventId']), problem: optionalText(calendar['problem']) }) : undefined,
    endedAt: optionalText(value['endedAt']),
  });
}

/** A estimativa pelo histórico: uma que ficou "comparando" quando o app fechou é feita de novo. */
function estimate(value: unknown): Task['estimate'] {
  if (!isRecord(value) || typeof value['at'] !== 'string' || !Array.isArray(value['similar'])) return undefined;
  const known = value as unknown as NonNullable<Task['estimate']>;
  if (known.status === 'running') return undefined;
  return { ...known, similar: known.similar.filter((each) => isRecord(each) && typeof each.title === 'string' && typeof each.hours === 'number') };
}

/** A resposta à revisão: uma que ficou "rodando" foi interrompida quando o app fechou, e o que já foi tratado fica. */
function prReplies(value: unknown): Task['prReplies'] {
  if (!isRecord(value) || !Array.isArray(value['replies'])) return undefined;
  const known = value as unknown as NonNullable<Task['prReplies']>;
  const handled = isRecord(value['handled']) ? (value['handled'] as Record<string, number>) : {};
  return known.status === 'running' ? { ...known, handled, status: 'failed', progress: undefined, problem: 'interrupted' } : { ...known, handled };
}

/** O que o card dizia antes de mudar no Azure. Uma explicação da IA que ficou "rodando" foi interrompida: sai. */
function cardChange(value: unknown): CardChange | undefined {
  const before = isRecord(value) ? value['before'] : undefined;
  if (!isRecord(value) || !isRecord(before) || typeof before['title'] !== 'string') return undefined;
  const title: string = before['title'];
  const priority: 1 | 2 | 3 = before['priority'] === 1 || before['priority'] === 3 ? before['priority'] : 2;
  const ai = value['ai'];
  return compact({
    since: text(value['since'], new Date(0).toISOString()),
    at: text(value['at'], new Date(0).toISOString()),
    before: compact({
      title,
      summary: text(before['summary']),
      acceptance: list(before['acceptance']).filter((line): line is string => typeof line === 'string'),
      priority,
      dueOn: optionalText(before['dueOn']),
      state: optionalText(before['state']),
    }),
    ai:
      isRecord(ai) && (ai['status'] === 'done' || ai['status'] === 'failed')
        ? compact({
            status: ai['status'] as 'done' | 'failed',
            at: text(ai['at'], new Date(0).toISOString()),
            summary: optionalText(ai['summary']),
            action: optionalText(ai['action']),
            problem: optionalText(ai['problem']),
            credits: number(ai['credits']),
            model: optionalText(ai['model']),
          })
        : undefined,
  });
}

/** O gasto de IA da tarefa: só números que fazem sentido; o resto é deixado de lado. */
function aiSpend(value: unknown): TaskSpend | undefined {
  if (!isRecord(value)) return undefined;
  const amount = (raw: unknown): number | undefined => (typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : undefined);
  const byProvider: TaskSpend['byProvider'] = {};
  const providers = isRecord(value['byProvider']) ? value['byProvider'] : {};
  for (const provider of ['copilot', 'bedrock'] as const) {
    const credits = amount(providers[provider]);
    if (credits !== undefined) byProvider[provider] = credits;
  }
  const byKind: TaskSpend['byKind'] = {};
  const kinds = isRecord(value['byKind']) ? value['byKind'] : {};
  for (const kind of AI_SPEND_KINDS) {
    const line = kinds[kind];
    const credits = isRecord(line) ? amount(line['credits']) : undefined;
    if (isRecord(line) && credits !== undefined) byKind[kind] = { credits, runs: amount(line['runs']) ?? 0 };
  }
  if (Object.keys(byProvider).length === 0) return undefined;
  const byDay: NonNullable<TaskSpend['byDay']> = {};
  const days = isRecord(value['byDay']) ? value['byDay'] : {};
  for (const [day, line] of Object.entries(days)) {
    const credits = isRecord(line) ? amount(line['credits']) : undefined;
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && isRecord(line) && credits !== undefined) byDay[day] = { credits, runs: amount(line['runs']) ?? 0 };
  }
  return { byProvider, byKind, ...(Object.keys(byDay).length > 0 ? { byDay } : {}), firstAt: text(value['firstAt'], new Date(0).toISOString()), lastAt: text(value['lastAt'], new Date(0).toISOString()) };
}

function consent(value: unknown): ReleaseConsent | undefined {
  if (!isRecord(value) || (value['kind'] !== 'client' && value['kind'] !== 'developer') || typeof value['evidence'] !== 'string') return undefined;
  return compact({
    kind: value['kind'] as ReleaseConsent['kind'],
    by: text(value['by']),
    evidence: value['evidence'],
    at: text(value['at'], new Date(0).toISOString()),
    commentId: typeof value['commentId'] === 'number' ? value['commentId'] : undefined,
  });
}

const count = (raw: unknown): number | undefined => (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : undefined);
const HOMOLOG_STATUSES = new Set(['posting', 'waiting', 'approved', 'rejected', 'failed']);
const HOMOLOG_VERDICTS = new Set(['approved', 'rejected', 'note']);
const HOMOLOG_SOURCES = new Set(['reply', 'reaction', 'sheet']);

/** O post no grupo de homologação. Um "postando" que ficou no arquivo (o app fechou no meio) volta como "não foi postado". */
function homologPost(value: unknown): HomologPost | undefined {
  if (!isRecord(value) || typeof value['chatId'] !== 'string' || typeof value['code'] !== 'string' || !HOMOLOG_STATUSES.has(String(value['status']))) return undefined;
  const file = value['file'];
  const sheet = value['sheet'];
  const status = value['status'] === 'posting' ? 'failed' : (value['status'] as HomologPost['status']);
  return compact({
    status,
    chatId: value['chatId'],
    chatName: text(value['chatName']),
    code: value['code'],
    messageId: optionalText(value['messageId']),
    postedAt: optionalText(value['postedAt']),
    file: isRecord(file) && typeof file['itemId'] === 'string' && typeof file['url'] === 'string' ? { itemId: file['itemId'], name: text(file['name']), url: file['url'] } : undefined,
    decidedBy: optionalText(value['decidedBy']),
    decidedAt: optionalText(value['decidedAt']),
    notes: list(value['notes']).flatMap((note) =>
      isRecord(note) && typeof note['id'] === 'string' && typeof note['text'] === 'string' && HOMOLOG_VERDICTS.has(String(note['verdict'])) && HOMOLOG_SOURCES.has(String(note['source']))
        ? [{ id: note['id'], from: text(note['from']), text: note['text'], at: text(note['at'], new Date(0).toISOString()), verdict: note['verdict'] as HomologNote['verdict'], source: note['source'] as HomologNote['source'] }]
        : [],
    ),
    sheet:
      isRecord(sheet) && typeof sheet['total'] === 'number'
        ? compact({
            total: sheet['total'],
            passed: count(sheet['passed']) ?? 0,
            failed: count(sheet['failed']) ?? 0,
            blocked: count(sheet['blocked']) ?? 0,
            readAt: text(sheet['readAt'], new Date(0).toISOString()),
            modifiedAt: optionalText(sheet['modifiedAt']),
            modifiedBy: optionalText(sheet['modifiedBy']),
          })
        : undefined,
    problem: status === 'failed' ? (optionalText(value['problem']) ?? 'O app fechou antes de terminar de postar.') : undefined,
    sentToCard: list(value['sentToCard']).filter((id): id is string => typeof id === 'string'),
  });
}

function release(value: unknown): Release[] {
  if (!isRecord(value) || typeof value['id'] !== 'string' || typeof value['status'] !== 'string' || !Array.isArray(value['taskIds'])) return [];
  const premortem = readPremortem(value['premortem']);
  const runbook = readRunbook(value['runbook']);
  const guard = readReleaseGuard(value['guard']);
  const pipelines = readPipelinePicks(value['pipelines']);
  const { premortem: _drop, runbook: _dropRunbook, guard: _dropGuard, pipelines: _dropPipelines, ...rest } = value as unknown as Release;
  return [
    {
      ...rest,
      branches: Array.isArray(value['branches']) ? (value['branches'] as Release['branches']) : [],
      ...(premortem ? { premortem } : {}),
      ...(runbook ? { runbook } : {}),
      ...(guard ? { guard } : {}),
      ...(pipelines ? { pipelines } : {}),
    },
  ];
}

export function readSettings(value: unknown): Settings {
  if (!isRecord(value)) return { ...DEFAULT_SETTINGS };
  const limit = Number(value['maxTasksInProgress']);
  return {
    captureShortcut: text(value['captureShortcut'], DEFAULT_SETTINGS.captureShortcut),
    ...(text(value['cardsProject']).trim() ? { cardsProject: text(value['cardsProject']).trim().slice(0, 200) } : {}),
    ...readMyBoards(value['myBoards']),
    ...(Array.isArray(value['mySystems'])
      ? (() => {
          const ids = [...new Set(value['mySystems'].filter((id): id is string => typeof id === 'string' && id.trim() !== ''))].slice(0, 100);
          return ids.length > 0 ? { mySystems: ids } : {};
        })()
      : {}),
    ...(readTransferSystems(value['sharedSystems']).length > 0 ? { sharedSystems: readTransferSystems(value['sharedSystems']) } : {}),
    startWithSystem: value['startWithSystem'] === true,
    maxTasksInProgress: Number.isInteger(limit) && limit >= 1 && limit <= 20 ? limit : DEFAULT_SETTINGS.maxTasksInProgress,
    tasksFolder: text(value['tasksFolder']),
    automatic: value['automatic'] === true,
    // Ligados, a não ser que a pessoa os tenha desligado.
    followBranch: value['followBranch'] !== false,
    cardNotes: value['cardNotes'] !== false,
    sound: value['sound'] === true,
    workday: workday(value['workday']),
    learnAlone: value['learnAlone'] !== false,
    learnFromMessages: value['learnFromMessages'] !== false,
    localAi: localAiSettings(value['localAi']),
    speechVoice: text(value['speechVoice']).slice(0, 200),
    conversation: conversationSettings(value['conversation']),
    releaseFreeze: releaseFreeze(value['releaseFreeze']),
    releaseScheduler: releaseScheduler(value['releaseScheduler']),
    agents: readAutoModes(value['agents']),
    ...(readAlone(value['alone']).length > 0 ? { alone: readAlone(value['alone']) } : {}),
    ...(typeof value['consent'] === 'number' ? { consent: value['consent'] } : {}),
    ...(Array.isArray(value['dismissedApprovals'])
      ? { dismissedApprovals: value['dismissedApprovals'].filter((key): key is string => typeof key === 'string').slice(0, 300) }
      : {}),
    ...(Array.isArray(value['removedCards'])
      ? { removedCards: value['removedCards'].filter((id): id is number => Number.isInteger(id) && (id as number) > 0).slice(0, 500) }
      : {}),
    ...(readReorgMemory(value['reorgMemory']).length > 0 ? { reorgMemory: readReorgMemory(value['reorgMemory']) } : {}),
    ...(value['codeSessions'] === false ? { codeSessions: false } : {}),
    ...(readSessionDecisions(value['codeSessionLinks']).length > 0 ? { codeSessionLinks: readSessionDecisions(value['codeSessionLinks']) } : {}),
    ...(value['realTimeTeams'] === true ? { realTimeTeams: true } : {}),
    ...(readTrailLinks(value['trailLinks']) ? { trailLinks: readTrailLinks(value['trailLinks'])! } : {}),
    ...(Array.isArray(value['trailProposed'])
      ? { trailProposed: value['trailProposed'].filter((key): key is string => typeof key === 'string' && key.length < 300).slice(0, 200) }
      : {}),
    ...(Array.isArray(value['storyProposed'])
      ? { storyProposed: value['storyProposed'].filter((key): key is string => typeof key === 'string' && key.length < 300).slice(0, 200) }
      : {}),
    ...(value['cardDraftsAhead'] === false ? { cardDraftsAhead: false } : {}),
    ...(value['pilot'] === false ? { pilot: false } : {}),
    ...(readDraftHabits(value['draftHabits']).length > 0 ? { draftHabits: readDraftHabits(value['draftHabits']) } : {}),
    ...(readTeamsApprovals(value['teamsApprovals']) ? { teamsApprovals: readTeamsApprovals(value['teamsApprovals'])! } : {}),
    ...(Array.isArray(value['draftedSources'])
      ? { draftedSources: value['draftedSources'].filter((key): key is string => typeof key === 'string' && key.length < 400).slice(0, 300) }
      : {}),
    ...(Array.isArray(value['realTimeDays'])
      ? { realTimeDays: value['realTimeDays'].filter((day): day is string => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)).slice(-30) }
      : {}),
    ...optionalAgentSettings(value),
    ...appSettings(value),
    ...optionalQualitySettings(value),
    ...habitSettings(value),
    ...(value['oneThing'] === false ? { oneThing: false as const } : {}),
    ...(readNoticeTimes(value['noticeTimes']) ? { noticeTimes: readNoticeTimes(value['noticeTimes'])! } : {}),
    ...(readRoster(value['teamRoster']) ? { teamRoster: readRoster(value['teamRoster'])! } : {}),
  };
}

/** As receitas, o que não sugerir mais e os blocos fixados da conversa (0.50.0): só quando há. */
function habitSettings(value: Record<string, unknown>): Pick<Settings, 'recipes' | 'recipeNever' | 'recipeLater' | 'pins'> {
  const recipes = readRecipes(value['recipes']);
  const never = Array.isArray(value['recipeNever']) ? value['recipeNever'].filter((key): key is string => typeof key === 'string' && key.length <= 120).slice(0, 30) : [];
  const later = isRecord(value['recipeLater']) && typeof value['recipeLater']['key'] === 'string' && typeof value['recipeLater']['until'] === 'string' ? { key: value['recipeLater']['key'], until: value['recipeLater']['until'] } : undefined;
  // O sistema do bloco é conferido na tela (ele pode ter saído); aqui basta o id.
  const pins = readPins(value['pins'], { systems: [] });
  return {
    ...(recipes.length > 0 ? { recipes } : {}),
    ...(never.length > 0 ? { recipeNever: never } : {}),
    ...(later ? { recipeLater: later } : {}),
    ...(pins.length > 0 ? { pins } : {}),
  };
}

/** O próprio app: a atualização automática (ligada, a não ser que a pessoa desligue) e quando vence cada token. */
function appSettings(
  value: Record<string, unknown>,
): Pick<Settings, 'autoUpdate' | 'tokenExpiry' | 'paceOnBattery' | 'agentHelper' | 'agentMemory' | 'mcpServer' | 'magnifierShortcut'> {
  const given = isRecord(value['tokenExpiry']) ? value['tokenExpiry'] : {};
  const tokenExpiry = Object.fromEntries(Object.entries(given).filter(([name, day]) => /^[A-Z][A-Z0-9_]{1,60}$/.test(name) && typeof day === 'string' && DAY.test(day)));
  return {
    ...(value['autoUpdate'] === false ? { autoUpdate: false } : {}),
    ...(value['paceOnBattery'] === false ? { paceOnBattery: false } : {}),
    ...(value['agentHelper'] === false ? { agentHelper: false } : {}),
    ...(value['agentMemory'] === false ? { agentMemory: false } : {}),
    ...(value['mcpServer'] === true ? { mcpServer: true } : {}),
    ...(typeof value['magnifierShortcut'] === 'string' && value['magnifierShortcut'].trim() && value['magnifierShortcut'] !== MAGNIFIER_SHORTCUT
      ? { magnifierShortcut: value['magnifierShortcut'].trim().slice(0, 40) }
      : {}),
    ...(Object.keys(tokenExpiry).length > 0 ? { tokenExpiry: tokenExpiry as Record<string, string> } : {}),
  };
}

/** A lista de pronto de cada tipo de card, só quando a pessoa mudou alguma. */
/** Os boards em que a pessoa trabalha: só pares de textos, sem repetir, até 50. */
function readMyBoards(value: unknown): Pick<Settings, 'myBoards'> {
  if (!Array.isArray(value)) return {};
  const boards: Array<{ project: string; board: string }> = [];
  for (const entry of value.slice(0, 50)) {
    if (!entry || typeof entry !== 'object') continue;
    const project = text((entry as Record<string, unknown>)['project']).trim().slice(0, 200);
    const board = text((entry as Record<string, unknown>)['board']).trim().slice(0, 200);
    if (!project || boards.some((each) => each.project === project && each.board === board)) continue;
    boards.push({ project, board });
  }
  return boards.length > 0 ? { myBoards: boards } : {};
}

function optionalQualitySettings(value: Record<string, unknown>): Pick<Settings, 'doneLists'> {
  const lists = readDoneLists(value['doneLists']);
  return lists ? { doneLists: lists } : {};
}

/** O jeito de cada agente, os fluxos e o "Fazer agora" que pergunta: só quando a pessoa mudou algo. */
function optionalAgentSettings(value: Record<string, unknown>): Pick<Settings, 'agentGuides' | 'agentFlows' | 'askFlowOnFocus' | 'agentModels' | 'agentLevels' | 'modelCatalogs' | 'workdays' | 'mutedAlerts' | 'parallelAgents' | 'prEnvironments' | 'devUrls' | 'roleModels'> {
  const parallel = readParallelAgents(value['parallelAgents']);
  const devUrls = readDevUrls(value['devUrls']);
  const prEnvironments = readPrEnvSettings(value['prEnvironments']);
  const workdays = readWorkdays(value['workdays'], value['dayLog']);
  const muted = mutedAlerts(value['mutedAlerts']);
  const guides = readAgentGuides(value['agentGuides']);
  const flows = readAgentFlows(value['agentFlows']);
  const models = readAgentModels(value['agentModels']);
  const levels = readAgentLevels(value['agentLevels']);
  const roles = readRoleModels(value['roleModels']);
  const catalogs = readModelCatalogs(value['modelCatalogs']);
  return {
    ...(guides ? { agentGuides: guides } : {}),
    ...(models ? { agentModels: models } : {}),
    ...(levels ? { agentLevels: levels } : {}),
    ...(roles ? { roleModels: roles } : {}),
    ...(catalogs ? { modelCatalogs: catalogs } : {}),
    ...(flows ? { agentFlows: flows } : {}),
    ...(value['askFlowOnFocus'] === false ? { askFlowOnFocus: false } : {}),
    ...(workdays ? { workdays } : {}),
    ...(muted ? { mutedAlerts: muted } : {}),
    ...(parallel !== undefined ? { parallelAgents: parallel } : {}),
    ...(devUrls ? { devUrls } : {}),
    ...(prEnvironments ? { prEnvironments } : {}),
  };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** O congelamento de produção: só dias da semana, datas e um número de dias que valem. */
export function releaseFreeze(value: unknown): Settings['releaseFreeze'] {
  if (!isRecord(value)) return { weekdays: [], monthEndDays: 0, dates: [], windows: [], periods: [] };
  const weekdays = Array.isArray(value['weekdays']) ? value['weekdays'].filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6) : [];
  const monthEnd = Number(value['monthEndDays']);
  const dates = Array.isArray(value['dates']) ? value['dates'].filter((day): day is string => typeof day === 'string' && DAY.test(day)) : [];
  return {
    weekdays: [...new Set(weekdays)].sort(),
    monthEndDays: Number.isInteger(monthEnd) && monthEnd >= 0 && monthEnd <= 10 ? monthEnd : 0,
    dates: [...new Set(dates)].sort(),
    windows: Array.isArray(value['windows']) ? value['windows'].flatMap(freezeWindow).slice(0, 50) : [],
    periods: Array.isArray(value['periods']) ? value['periods'].flatMap(freezePeriod).slice(0, 200) : [],
  };
}

const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

function weekTime(value: unknown): WeekTime | null {
  if (!isRecord(value)) return null;
  const at = { weekday: Number(value['weekday']), time: text(value['time']) };
  return weekMinute(at) === null ? null : at;
}

/** Uma janela semanal só vale com os dois horários certos, e diferentes. */
function freezeWindow(value: unknown): FreezeWindow[] {
  if (!isRecord(value)) return [];
  const from = weekTime(value['from']);
  const to = weekTime(value['to']);
  if (!from || !to || weekMinute(from) === weekMinute(to)) return [];
  return [{ id: text(value['id']).slice(0, 60) || `w-${from.weekday}${from.time}-${to.weekday}${to.time}`, label: text(value['label']).slice(0, 80), from, to }];
}

/** Um período só vale com início antes do fim. */
function freezePeriod(value: unknown): FreezePeriod[] {
  if (!isRecord(value)) return [];
  const start = text(value['start']);
  const end = text(value['end']);
  if (!LOCAL_TIME.test(start) || !LOCAL_TIME.test(end) || start >= end) return [];
  return [{ id: text(value['id']).slice(0, 60) || `p-${start}`, label: text(value['label']).slice(0, 80), start, end }];
}

function releaseScheduler(value: unknown): Settings['releaseScheduler'] {
  const base = DEFAULT_SETTINGS.releaseScheduler;
  if (!isRecord(value)) return { ...base };
  const wait = Number(value['mergeWaitMinutes']);
  return {
    enabled: value['enabled'] !== false,
    project: text(value['project']).slice(0, 200),
    pool: text(value['pool']).slice(0, 200),
    mergeWaitMinutes: Number.isInteger(wait) && wait >= 5 && wait <= 600 ? wait : base.mergeWaitMinutes,
  };
}

/** As duas escolhas da Conversa: cada uma ligada, a não ser que a pessoa a tenha desligado. */
function conversationSettings(value: unknown): Settings['conversation'] {
  if (!isRecord(value)) return { ...DEFAULT_SETTINGS.conversation };
  return { sendAlone: value['sendAlone'] !== false };
}

/** Quais partes da IA local podem trabalhar: cada uma ligada, a não ser que a pessoa a tenha desligado. */
function localAiSettings(value: unknown): Settings['localAi'] {
  if (!isRecord(value)) return { ...DEFAULT_SETTINGS.localAi };
  return { search: value['search'] !== false, gardener: value['gardener'] !== false, voice: value['voice'] !== false };
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** O horário de trabalho, como duas horas do dia; qualquer outra coisa vira o horário de sempre. */
function workday(value: unknown): Settings['workday'] {
  if (!isRecord(value)) return { ...DEFAULT_SETTINGS.workday };
  const start = text(value['start']);
  const end = text(value['end']);
  return CLOCK.test(start) && CLOCK.test(end) && start < end ? { start, end } : { ...DEFAULT_SETTINGS.workday };
}

const HOWS = ['click', 'branch'] as const;

/** A tarefa em que a pessoa estava, quando ela ainda existe. */
function focus(value: unknown, taskIds: ReadonlySet<string>): Focus | undefined {
  if (!isRecord(value) || typeof value['taskId'] !== 'string' || !taskIds.has(value['taskId']) || typeof value['since'] !== 'string') return undefined;
  return { taskId: value['taskId'], since: value['since'], how: oneOf(value['how'], HOWS) ?? 'click' };
}

function system(entry: unknown): SystemDef[] {
  if (!isRecord(entry) || typeof entry['id'] !== 'string' || typeof entry['name'] !== 'string') return [];
  const known = entry as Partial<SystemDef>;
  return [
    {
      id: entry['id'],
      name: entry['name'],
      cards: isRecord(known.cards) ? known.cards : { azureProject: '', board: '' },
      code: isRecord(known.code) ? known.code : { azureProject: '' },
      pipelines: isRecord(known.pipelines) ? known.pipelines : { azureProject: '' },
      repositoryIds: Array.isArray(known.repositoryIds) ? known.repositoryIds : [],
      pipelineIds: Array.isArray(known.pipelineIds) ? known.pipelineIds : [],
      aiAllowed: known.aiAllowed === true,
      ...(Array.isArray(known.datadogServices)
        ? (() => {
            const services = [...new Set(known.datadogServices.filter((name): name is string => typeof name === 'string').map((name) => name.trim()).filter(Boolean))].slice(0, 30);
            return services.length > 0 ? { datadogServices: services } : {};
          })()
        : {}),
    },
  ];
}

/**
 * Transforma o que foi lido do disco no formato de hoje. Perdoa o que dá (uma
 * lista que falta, uma entrada pela metade) e só lança erro quando o arquivo
 * nem é do app, ou foi gravado por uma versão mais nova do app.
 */
/** As chaves que esta versão grava; qualquer outra no topo do arquivo é de uma versão mais nova. */
const KNOWN_KEYS = new Set([
  'version',
  'tasks',
  'inbox',
  'pending',
  'systems',
  'repositories',
  'settings',
  'variables',
  // Até a 0.8.x as notas do Cérebro ficavam guardadas aqui; elas são lidas uma vez, para irem para os próprios arquivos.
  'brain',
  'brainStats',
  'azureProjects',
  'connections',
  'aiUsage',
  'spendLog',
  'focus',
  'briefing',
  'pipelines',
  'releases',
  'audit',
  'brainStudy',
  'alerts',
  'doneForYou',
  'workLog',
  'focusMode',
  'thread',
  'incidents',
  'dependencies',
  'demoScript',
  'flowLog',
  'reviewLessons',
  'awsCost',
  'proof',
  'weekPlan',
  'firstDay',
  'databases',
  'databaseLog',
  'prEnvironments',
  'chatRequests',
  'didLog',
  'retro',
  'hotspots',
  // Da 0.7.0 à 0.8.0 ficava guardada uma tarefa que a pessoa pausou; não existe mais pausa: ela é lida e deixada de fora.
  'paused',
]);

export function migrate(raw: unknown, { allowNewer = false }: { allowNewer?: boolean } = {}): PersistedState {
  if (!isRecord(raw)) throw new Error('This is not a Maestro data file.');
  const version = raw['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new Error('This is not a Maestro data file.');
  }
  if (version > STATE_VERSION && !allowNewer) throw new NewerVersionError(version);

  // A versão 1 não tinha variáveis, notas, conexões nem créditos: começam vazios, que é o que as leituras abaixo fazem.
  // A versão 2 não tinha origem nas tarefas, passos automáticos nos pedidos nem Automático: ausentes, são lidos como desligados.
  // A versão 3 não tinha tempo nas tarefas, nada esperando o card nem tarefa "agora": ausentes, são lidos como nenhum.
  // A versão 4 guardava as notas do Cérebro neste arquivo; a partir da versão 5 elas são arquivos próprios.
  const extra = Object.fromEntries(Object.entries(raw).filter(([key]) => !KNOWN_KEYS.has(key)));
  const usage = raw['aiUsage'];
  const tasks = list(raw['tasks']).flatMap(task);
  const taskIds = new Set(tasks.map((entry) => entry.id));
  return {
    version: STATE_VERSION,
    tasks,
    inbox: list(raw['inbox']).flatMap(request),
    // Uma pendência cuja tarefa sumiu não tem onde aparecer.
    pending: list(raw['pending'])
      .flatMap(followUp)
      .filter((entry) => taskIds.has(entry.taskId)),
    systems: list(raw['systems']).flatMap(system),
    repositories: list(raw['repositories']).filter((entry): entry is RepositoryDef => isRecord(entry) && typeof entry['id'] === 'string'),
    // A primeira abertura da 0.44.0: o "fazer" de antes passa a pedir aprovação (`domain/control/consent`).
    ...(() => {
      const migrated = withConsentMigrated(readSettings(raw['settings']), keptVariables(raw['variables']));
      return { settings: migrated.settings, variables: migrated.variables };
    })(),
    brainStats: brainStats(raw['brainStats']),
    // Notas guardadas neste arquivo: de antes da 0.9.0, ou as que ainda não deu para tirar daqui.
    ...present('oldBrain', nonEmpty(list(raw['brain']).flatMap((entry) => note(entry, tasks)))),
    azureProjects: list(raw['azureProjects']).flatMap(azureProject),
    connections: list(raw['connections']).flatMap(keptConnection),
    aiUsage: isRecord(usage)
      ? compact({ month: text(usage['month']), used: number(usage['used']) ?? 0, automatic: automaticUsage(usage['automatic']) })
      : { month: '', used: 0 },
    ...present('spendLog', nonEmpty(list(raw['spendLog']).flatMap(readSpendDay))),
    ...present('focus', focus(raw['focus'], taskIds)),
    ...present('briefing', briefing(raw['briefing'])),
    ...present(
      'pipelines',
      nonEmpty(
        list(raw['pipelines']).filter(
          (entry): entry is Pipeline => isRecord(entry) && typeof entry['id'] === 'string' && typeof entry['azureId'] === 'number' && Array.isArray(entry['stages']),
        ),
      ),
    ),
    ...present('releases', nonEmpty(list(raw['releases']).flatMap(release))),
    ...present('audit', Array.isArray(raw['audit']) ? list(raw['audit']).flatMap(auditEntry) : undefined),
    ...present('brainStudy', nonEmpty(list(raw['brainStudy']).flatMap(repoStudy))),
    ...present('alerts', Array.isArray(raw['alerts']) ? list(raw['alerts']).flatMap(alertEntry) : undefined),
    ...present('doneForYou', nonEmpty(list(raw['doneForYou']).flatMap(doneEntry))),
    ...present('workLog', nonEmpty(list(raw['workLog']).flatMap((entry) => workSpan(entry, taskIds)))),
    ...present('focusMode', focusMode(raw['focusMode'])),
    ...present('thread', readThread(raw['thread'], taskIds)),
    ...present('incidents', nonEmpty(list(raw['incidents']).flatMap(incident))),
    ...present('dependencies', nonEmpty(list(raw['dependencies']).flatMap(dependencyReport))),
    ...present('demoScript', demoScript(raw['demoScript'])),
    ...present('flowLog', readFlowLog(raw['flowLog'], taskIds)),
    ...present('reviewLessons', readReviewLessons(raw['reviewLessons'])),
    ...present('awsCost', awsCostReading(raw['awsCost'])),
    ...present('proof', readProof(raw['proof'])),
    ...present('weekPlan', readWeekPlan(raw['weekPlan'])),
    ...present('firstDay', readFirstDay(raw['firstDay'])),
    ...present('databases', nonEmpty(list(raw['databases']).flatMap(databaseKept))),
    ...present('databaseLog', nonEmpty(list(raw['databaseLog']).flatMap(databaseLogEntry).slice(0, QUERY_LOG_KEEP))),
    ...present('chatRequests', nonEmpty(readChatRequests(raw['chatRequests']))),
    ...present('didLog', readDidLog(raw['didLog'])),
    ...present('retro', readRetroState(raw['retro'])),
    ...present('hotspots', nonEmpty(readHotspots(raw['hotspots']))),
    ...present('prEnvironments', readPrEnvironments(raw['prEnvironments'])),
    ...(Object.keys(extra).length > 0 ? { extra } : {}),
  };
}

/** As novidades: a última visita e o resumo da IA que terminou. Um resumo que ficou "lendo" foi interrompido: sai. */
function briefing(value: unknown): Briefing | undefined {
  if (!isRecord(value)) return undefined;
  const ai = value['ai'];
  const kept = compact({
    seenAt: optionalText(value['seenAt']),
    ai:
      isRecord(ai) && ai['status'] === 'done' && typeof ai['key'] === 'string' && typeof ai['headline'] === 'string'
        ? compact({
            key: ai['key'],
            status: 'done' as const,
            at: text(ai['at'], new Date(0).toISOString()),
            headline: ai['headline'],
            steps: list(ai['steps']).flatMap((step) =>
              isRecord(step) && typeof step['id'] === 'string' && typeof step['text'] === 'string' ? [{ id: step['id'], text: step['text'] }] : [],
            ),
            credits: number(ai['credits']),
            model: optionalText(ai['model']),
          })
        : undefined,
  });
  return kept.seenAt || kept.ai ? kept : undefined;
}

/** Só o que vale guardar das novidades: um resumo em andamento ou que falhou é pedido de novo. */
function briefingKept(value: Briefing | undefined): Briefing | undefined {
  if (!value) return undefined;
  const kept = compact({ seenAt: value.seenAt, ai: value.ai?.status === 'done' ? value.ai : undefined });
  return kept.seenAt || kept.ai ? kept : undefined;
}

const STUDY_STATES = new Set(['done', 'reading', 'not-cloned', 'failed']);

/** A leitura de um repositório, como foi gravada. Uma que estava "lendo" quando o app fechou é lida de novo. */
function repoStudy(value: unknown): RepoStudy[] {
  if (!isRecord(value) || typeof value['repositoryId'] !== 'string') return [];
  const state = typeof value['state'] === 'string' && STUDY_STATES.has(value['state']) ? (value['state'] as RepoStudy['state']) : 'failed';
  return [
    compact<RepoStudy>({
      repositoryId: value['repositoryId'],
      state: state === 'reading' ? (optionalText(value['head']) ? 'done' : 'failed') : state,
      head: optionalText(value['head']),
      at: optionalText(value['at']),
      aiAt: optionalText(value['aiAt']),
      aiHead: optionalText(value['aiHead']),
    }),
  ];
}

const AUDIT_KINDS = new Set(['promotion', 'release', 'consent', 'client-validation']);
const AUDIT_HOWS = new Set(['person', 'schedule', 'azure', 'recovered']);
const AUDIT_ENVIRONMENTS = new Set(['dev', 'hml', 'prod']);

/** Um registro do histórico, como foi gravado. Um que não dá para mostrar fica de fora. */
function auditEntry(value: unknown): AuditEntry[] {
  if (!isRecord(value)) return [];
  const { id, at, kind, environment, status, how, tasks } = value;
  if (typeof id !== 'string' || typeof at !== 'string' || typeof status !== 'string') return [];
  if (!AUDIT_KINDS.has(kind as string) || !AUDIT_ENVIRONMENTS.has(environment as string) || !AUDIT_HOWS.has(how as string)) return [];
  if (!Array.isArray(tasks)) return [];
  return [
    {
      ...(value as unknown as AuditEntry),
      tasks: tasks.filter((task): task is AuditEntry['tasks'][number] => isRecord(task) && typeof task['id'] === 'string' && typeof task['title'] === 'string'),
    },
  ];
}

const ALERT_GROUP_SET: ReadonlySet<string> = new Set(ALERT_GROUPS);

/** Um aviso da caixa: sem id, chave, grupo conhecido, hora ou palavras, fica de fora. */
function alertEntry(value: unknown): Alert[] {
  if (!isRecord(value)) return [];
  const { id, key, group, at, title, body, tone } = value;
  if (typeof id !== 'string' || typeof key !== 'string' || typeof at !== 'string' || typeof title !== 'string' || typeof body !== 'string') return [];
  if (!ALERT_GROUP_SET.has(group as string)) return [];
  return [{ ...(value as unknown as Alert), tone: tone === 'danger' || tone === 'warn' ? tone : 'info' }];
}

/** Um registro do que o Maestro fez: sem id, hora, tipo conhecido ou palavras, fica de fora. */
function doneEntry(value: unknown): DoneEntry[] {
  if (!isRecord(value)) return [];
  const { id, at, kind, text } = value;
  if (typeof id !== 'string' || typeof at !== 'string' || typeof text !== 'string' || typeof kind !== 'string' || !(kind in AREA_OF)) return [];
  return [value as unknown as DoneEntry];
}

/** Os grupos de avisos silenciados: só os que existem. */
function mutedAlerts(value: unknown): AlertGroup[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const groups = [...new Set(value.filter((group): group is AlertGroup => typeof group === 'string' && ALERT_GROUP_SET.has(group)))];
  return groups.length > 0 ? groups : undefined;
}

const nonEmpty = <T>(items: T[]): T[] | undefined => (items.length > 0 ? items : undefined);

/** `{ key: value }`, ou nada quando não há valor: o que é lido de volta é igual ao que foi gravado. */
function present<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, V>);
}

/** O que o Automático gastou, no dia em que gastou. */
function automaticUsage(value: unknown): AiUsage['automatic'] {
  if (!isRecord(value) || typeof value['day'] !== 'string') return undefined;
  return { day: value['day'], used: Math.max(0, number(value['used']) ?? 0) };
}

/* --------------------------------------------------------------- o retrato */

/** Enquanto as conexões não existem, é isto que o app diz sobre cada uma delas. */
export const LOCAL_CONNECTIONS: Connection[] = [
  { id: 'copilot', status: 'unavailable', detail: '' },
  { id: 'bedrock', status: 'unavailable', detail: '' },
  { id: 'azure', status: 'unavailable', detail: '' },
  { id: 'calendar', status: 'unavailable', detail: '' },
  { id: 'folders', status: 'unavailable', detail: '' },
  { id: 'teams', status: 'manual', detail: '' },
  { id: 'datadog', status: 'unavailable', detail: '' },
];

/**
 * As conexões do jeito que a tela as mostra. Só as que este app consegue fazer
 * (`available`) são algo além de "ainda não disponível"; essas começam como
 * estavam da última vez, e são conferidas de novo assim que o app está de pé.
 */
export function connectionsOf(kept: readonly KeptConnection[], available: ReadonlySet<ConnectionId>): Connection[] {
  return LOCAL_CONNECTIONS.map((connection): Connection => {
    if (!available.has(connection.id)) return connection;
    const last = kept.find((entry) => entry.id === connection.id);
    return compact({
      id: connection.id,
      status: last?.connected ? 'connected' : 'disconnected',
      account: last?.account,
      method: last?.method,
      detail: last?.detail ?? '',
      checkedAt: last?.checkedAt,
      cardsReadAt: last?.cardsReadAt,
      messagesReadAt: last?.messagesReadAt,
      mailReadAt: last?.mailReadAt,
      mailBlocked: last?.mailBlocked,
      signedInAt: last?.signedInAt,
    });
  });
}

/** O retrato completo que as telas leem, a partir do que está guardado e do que se sabe agora. */
export function toSnapshot(
  state: PersistedState,
  problems: AppProblem[] = [],
  available: ReadonlySet<ConnectionId> = new Set(),
  now: Date = new Date(),
  /** Os nomes dos segredos guardados em outro lugar; ao retrato só chega se cada um está guardado. */
  secretsKept: Iterable<string> = [],
): Snapshot {
  const connections = connectionsOf(state.connections, available);
  const secrets = new Set<string>(secretsKept);
  return {
    isSampleData: false,
    systems: state.systems,
    repositories: state.repositories,
    tasks: state.tasks,
    inbox: state.inbox,
    pending: state.pending,
    pipelines: state.pipelines ?? [],
    releases: state.releases ?? [],
    // Antes do histórico existir, o que as tarefas já dizem vira os primeiros registros.
    audit: state.audit ?? recoverAudit({ tasks: state.tasks, repositories: state.repositories, runs: [] }),
    runs: [],
    agentActivity: [],
    aiUsage: compact({
      used: state.aiUsage.month === monthOf(now) ? state.aiUsage.used : 0,
      allowance: 0,
      // Guardado com o dia dele: as regras só o contam para hoje (`domain/tasks/usage`).
      automatic: state.aiUsage.automatic,
    }),
    ...present('spendLog', state.spendLog),
    connections,
    features: featuresOf(connections),
    azureProjects: state.azureProjects,
    settings: state.settings,
    variables: variablesOf(state.variables, secrets),
    // As notas em si não estão neste arquivo: quem as lê dos próprios arquivos as põe aqui (veja o motor).
    brain: state.oldBrain ?? [],
    brainLog: [],
    ...present('brainStudy', state.brainStudy),
    problems,
    ...present('focus', state.focus),
    ...present('briefing', state.briefing),
    ...present('alerts', state.alerts),
    ...present('doneForYou', state.doneForYou),
    ...present('workLog', state.workLog),
    ...present('focusMode', state.focusMode),
    ...present('thread', state.thread),
    ...present('incidents', state.incidents),
    ...present('dependencies', state.dependencies),
    ...present('demoScript', state.demoScript),
    ...present('flowLog', state.flowLog),
    ...present('reviewLessons', state.reviewLessons),
    ...present('awsCost', state.awsCost),
    ...present('proof', state.proof),
    ...present('weekPlan', state.weekPlan),
    ...present('firstDay', state.firstDay),
    // Se a senha de cada banco está no cofre: só o nome é sabido, nunca o valor.
    ...present('databases', state.databases?.map((each) => ({ ...each, passwordKept: secrets.has(databasePasswordName(each.id)), ...(each.ssh ? { ssh: { ...each.ssh, secretKept: secrets.has(databaseSshSecretName(each.id)) } } : {}) }))),
    ...present('databaseLog', state.databaseLog),
    ...present('prEnvironments', state.prEnvironments),
    ...present('chatRequests', state.chatRequests),
    ...present('didLog', state.didLog),
    ...present('retro', state.retro),
    ...present('hotspots', state.hotspots),
  };
}

/** O que de um retrato vale guardar. Os segredos não estão no retrato, então nunca chegam ao arquivo. */
export function toPersisted(snapshot: Snapshot, now: Date = new Date()): PersistedState {
  const variables: Record<string, KeptValue> = {};
  for (const variable of snapshot.variables) {
    const def = variableDef(variable.name);
    if (def && !def.secret && variable.value !== undefined && variable.source !== 'default') {
      variables[variable.name] = { value: variable.value, source: variable.source };
    }
  }
  return {
    version: STATE_VERSION,
    // Da análise no banco vai só a conclusão e o SQL: o que o banco devolveu fica na memória.
    tasks: snapshot.tasks.some((task) => task.dataAnalysis) ? snapshot.tasks.map((task) => (task.dataAnalysis ? { ...task, dataAnalysis: keptAnalysis(task.dataAnalysis) } : task)) : snapshot.tasks,
    inbox: snapshot.inbox,
    pending: snapshot.pending,
    systems: snapshot.systems,
    repositories: snapshot.repositories,
    settings: snapshot.settings,
    variables,
    brainStats: statsOf(snapshot.brain),
    azureProjects: snapshot.azureProjects,
    connections: snapshot.connections.flatMap((connection): KeptConnection[] =>
      connection.id === 'azure' || connection.id === 'copilot' || connection.id === 'bedrock' || connection.id === 'calendar' || connection.id === 'folders' || connection.id === 'teams' || connection.id === 'datadog'
        ? connection.status === 'unavailable' || connection.status === 'manual'
          ? []
          : [
              compact({
                id: connection.id,
                connected: connection.status === 'connected',
                account: connection.account,
                method: connection.method,
                detail: connection.detail || undefined,
                checkedAt: connection.checkedAt,
                cardsReadAt: connection.cardsReadAt,
                messagesReadAt: connection.messagesReadAt,
                mailReadAt: connection.mailReadAt,
                mailBlocked: connection.mailBlocked,
                signedInAt: connection.signedInAt,
              }),
            ]
        : [],
    ),
    aiUsage: compact({ month: monthOf(now), used: snapshot.aiUsage.used, automatic: snapshot.aiUsage.automatic }),
    ...present('spendLog', nonEmpty(snapshot.spendLog ?? [])),
    ...present('focus', snapshot.focus),
    ...present('briefing', briefingKept(snapshot.briefing)),
    ...present('pipelines', nonEmpty(snapshot.pipelines.filter((pipeline) => pipeline.azureId !== undefined))),
    // As que terminaram há tempo saem do arquivo: ficam as 20 mais novas.
    ...present('releases', nonEmpty((snapshot.releases ?? []).slice(0, 20))),
    // O histórico fica inteiro até o limite: os mais antigos saem primeiro.
    audit: (snapshot.audit ?? []).slice(0, AUDIT_KEEP),
    ...present('brainStudy', nonEmpty((snapshot.brainStudy ?? []).map((study) => (study.state === 'reading' ? { ...study, state: study.head ? ('done' as const) : ('failed' as const) } : study)))),
    ...present('alerts', snapshot.alerts?.slice(0, ALERTS_KEEP)),
    ...present('doneForYou', nonEmpty((snapshot.doneForYou ?? []).slice(0, DONE_KEEP))),
    ...present('workLog', nonEmpty(snapshot.workLog ?? [])),
    ...present('focusMode', snapshot.focusMode),
    ...present('thread', snapshot.thread),
    ...present('incidents', nonEmpty(keepIncidents(snapshot.incidents ?? []))),
    ...present('dependencies', nonEmpty((snapshot.dependencies ?? []).map(dependencyKept))),
    ...present('demoScript', snapshot.demoScript),
    ...present('flowLog', nonEmpty(snapshot.flowLog ?? [])),
    ...present('reviewLessons', nonEmpty(snapshot.reviewLessons ?? [])),
    ...present('awsCost', snapshot.awsCost),
    ...present('proof', snapshot.proof),
    ...present('weekPlan', snapshot.weekPlan),
    ...present('firstDay', snapshot.firstDay),
    // A senha não está no retrato; "guardada" é refeito ao abrir, pelo que o cofre tem.
    ...present('databases', nonEmpty(snapshot.databases ?? [])),
    ...present('databaseLog', nonEmpty((snapshot.databaseLog ?? []).slice(0, QUERY_LOG_KEEP))),
    ...present('prEnvironments', snapshot.prEnvironments),
    ...present('chatRequests', nonEmpty(keptChatRequests(snapshot.chatRequests ?? []))),
    ...present('didLog', nonEmpty(snapshot.didLog ?? [])),
    ...present('retro', snapshot.retro),
    ...present('hotspots', nonEmpty(snapshot.hotspots ?? [])),
  };
}

/** Um banco como foi gravado; o que não serve (um tipo que esta versão não conhece) fica de fora. */
function databaseKept(value: unknown): DatabaseConnection[] {
  if (!isRecord(value) || typeof value['id'] !== 'string' || typeof value['host'] !== 'string' || typeof value['name'] !== 'string') return [];
  const flavor = DATABASE_FLAVORS.find((each) => each === value['flavor']);
  if (!flavor) return [];
  const known = value as unknown as DatabaseConnection;
  const environment = DATABASE_ENVIRONMENTS.find((each) => each === value['environment']) ?? 'dev';
  const checked = isRecord(known.checked) && typeof known.checked.at === 'string' && typeof known.checked.ok === 'boolean' ? known.checked : undefined;
  return [
    compact<DatabaseConnection>({
      id: value['id'],
      name: value['name'],
      flavor,
      host: value['host'],
      port: number(value['port']) ?? defaultPort(flavor),
      database: text(value['database']),
      user: text(value['user']),
      auth: value['auth'] === 'aws-iam' ? 'aws-iam' : 'password',
      ssl: value['ssl'] === 'require' || value['ssl'] === 'verify' ? value['ssl'] : 'off',
      environment,
      agents: value['agents'] === true,
      productionOkAt: environment === 'prod' ? optionalText(value['productionOkAt']) : undefined,
      passwordKept: false,
      maxRows: Math.min(MAX_ROWS_LIMIT, Math.max(1, number(value['maxRows']) ?? MAX_ROWS_DEFAULT)),
      timeoutSeconds: Math.min(TIMEOUT_LIMIT, Math.max(1, number(value['timeoutSeconds']) ?? TIMEOUT_DEFAULT)),
      from: value['from'] === 'dbeaver' ? 'dbeaver' : undefined,
      ssh: sshKept(value['ssh']),
      checked,
    }),
  ];
}

/** O túnel SSH de um banco como foi gravado; um sem servidor ou usuário fica de fora. */
function sshKept(value: unknown): DatabaseConnection['ssh'] {
  if (!isRecord(value) || typeof value['host'] !== 'string' || !value['host'].trim() || typeof value['user'] !== 'string') return undefined;
  const port = number(value['port']);
  return compact<NonNullable<DatabaseConnection['ssh']>>({
    host: value['host'].trim(),
    port: port && port > 0 && port < 65536 ? port : DEFAULT_SSH_PORT,
    user: value['user'],
    auth: value['auth'] === 'key' ? 'key' : 'password',
    keyPath: optionalText(value['keyPath']),
    secretKept: false,
    hostKey: typeof value['hostKey'] === 'string' && /^SHA256:[A-Za-z0-9+/=]{20,}$/.test(value['hostKey']) ? value['hostKey'] : undefined,
  });
}

function databaseLogEntry(value: unknown): DatabaseQueryLog[] {
  if (!isRecord(value) || typeof value['id'] !== 'string' || typeof value['at'] !== 'string' || typeof value['databaseId'] !== 'string' || typeof value['sql'] !== 'string') return [];
  return [
    compact<DatabaseQueryLog>({
      id: value['id'],
      at: value['at'],
      databaseId: value['databaseId'],
      databaseName: text(value['databaseName'], value['databaseId']),
      environment: DATABASE_ENVIRONMENTS.find((each) => each === value['environment']) ?? 'dev',
      by: value['by'] === 'you' ? 'you' : 'agent',
      why: optionalText(value['why']),
      taskId: optionalText(value['taskId']),
      sql: value['sql'],
      rows: number(value['rows']),
      ms: number(value['ms']),
      problem: optionalText(value['problem']),
    }),
  ];
}

const INCIDENT_STATES = new Set(['new', 'working', 'started', 'ignored', 'failed']);

/** Um erro em produção como foi gravado. Um que estava "criando o card" quando o app fechou volta a esperar a pessoa. */
function incident(value: unknown): ProductionIncident[] {
  if (!isRecord(value) || typeof value['id'] !== 'string' || typeof value['alarm'] !== 'string' || typeof value['since'] !== 'string') return [];
  const known = value as unknown as ProductionIncident;
  const status = typeof value['status'] === 'string' && INCIDENT_STATES.has(value['status']) ? known.status : 'new';
  return [
    compact<ProductionIncident>({
      id: value['id'],
      alarm: value['alarm'],
      source: value['source'] === 'datadog' ? 'datadog' : undefined,
      link: typeof value['link'] === 'string' && /^https:\/\//.test(value['link']) ? value['link'] : undefined,
      reason: optionalText(value['reason']),
      since: value['since'],
      detectedAt: text(value['detectedAt'], value['since']),
      logs: list(value['logs']).filter((entry): entry is HealthLogErrors => isRecord(entry) && typeof entry['group'] === 'string' && Array.isArray(entry['samples'])),
      cause: isRecord(known.cause) && typeof known.cause.releaseId === 'string' ? known.cause : undefined,
      systemId: optionalText(value['systemId']),
      status: status === 'working' ? (known.taskId ? 'started' : 'new') : status,
      taskId: optionalText(value['taskId']),
      clearedAt: optionalText(value['clearedAt']),
      problem: optionalText(value['problem']),
      war: incidentWar(value['war']),
    }),
  ];
}

/** A sala de guerra de um incidente, como foi gravada. Um relatório que estava sendo escrito quando o app fechou volta como o das regras, vazio: dá para fechar de novo. */
function incidentWar(value: unknown): IncidentWar | undefined {
  if (!isRecord(value) || typeof value['openedAt'] !== 'string') return undefined;
  const known = value as unknown as IncidentWar;
  const notes = list(value['notes']).filter((note): note is IncidentWar['notes'][number] => isRecord(note) && typeof note['id'] === 'string' && typeof note['at'] === 'string' && typeof note['text'] === 'string');
  const updates = list(value['updates']).filter((update): update is IncidentWar['updates'][number] => isRecord(update) && typeof update['at'] === 'string' && typeof update['text'] === 'string');
  const report = isRecord(known.report) && typeof known.report.summary === 'string' && Array.isArray(known.report.actions) ? known.report : undefined;
  const closedAt = optionalText(value['closedAt']);
  return compact<IncidentWar>({
    openedAt: value['openedAt'],
    by: optionalText(value['by']),
    notes,
    updates,
    hotfixTaskId: optionalText(value['hotfixTaskId']),
    closedAt,
    impact: optionalText(value['impact']),
    // Fechado com o relatório pela metade: sem ele, a tela mostra "Fechar" de novo.
    report: report && report.status === 'done' ? report : undefined,
  });
}

/** O hotfix de uma tarefa, como foi gravado. */
function taskHotfix(value: unknown): TaskHotfix | undefined {
  if (!isRecord(value) || typeof value['startedAt'] !== 'string') return undefined;
  const bases = list(value['bases']).filter((base): base is TaskHotfix['bases'][number] => isRecord(base) && typeof base['repositoryId'] === 'string' && typeof base['base'] === 'string');
  return compact<TaskHotfix>({
    startedAt: value['startedAt'],
    incidentId: optionalText(value['incidentId']),
    bases,
    releaseId: optionalText(value['releaseId']),
    problem: optionalText(value['problem']),
  });
}

/** O custo da AWS por dia, como foi gravado: só os dias com números. */
function awsCostReading(value: unknown): AwsCostReading | undefined {
  if (!isRecord(value) || typeof value['at'] !== 'string' || typeof value['tagKey'] !== 'string') return undefined;
  const days = list(value['days']).flatMap((day) => {
    if (!isRecord(day) || typeof day['day'] !== 'string' || !isRecord(day['costs'])) return [];
    const costs = Object.fromEntries(Object.entries(day['costs']).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1])));
    return [{ day: day['day'], costs, ...(day['estimated'] === true ? { estimated: true } : {}) }];
  });
  return compact<AwsCostReading>({ at: value['at'], tagKey: value['tagKey'], unit: text(value['unit'], 'USD'), days, problem: optionalText(value['problem']) });
}

/** As bibliotecas de um repositório, como foram gravadas. Uma conferida ou atualização interrompida fica dita como tal. */
function dependencyReport(value: unknown): DependencyReport[] {
  if (!isRecord(value) || typeof value['repositoryId'] !== 'string' || typeof value['repository'] !== 'string' || !Array.isArray(value['items'])) return [];
  const known = value as unknown as DependencyReport;
  return [dependencyKept({ ...known, items: known.items.filter((item) => isRecord(item) && typeof item.name === 'string' && typeof item.current === 'string') })];
}

function dependencyKept(report: DependencyReport): DependencyReport {
  const status = report.status === 'checking' ? (report.checkedAt ? 'done' : 'failed') : report.status;
  const update = report.update?.status === 'running' ? { ...report.update, status: 'failed' as const, progress: undefined, problem: report.update.problem ?? 'interrupted' } : report.update;
  return compact({ ...report, status, update });
}
