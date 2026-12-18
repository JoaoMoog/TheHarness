import type { SpendDay } from './costs/spend-log';
import type {
  AgentActivity,
  AiUsage,
  AppProblem,
  AuditEntry,
  AwsCostReading,
  AzureProject,
  BrainEvent,
  BrainNote,
  Connection,
  DependencyReport,
  DatadogReading,
  DatabaseConnection,
  DatabaseQueryLog,
  Explanation,
  Focus,
  FocusMode,
  InboxItem,
  LocalAiState,
  Meetings,
  PendingItem,
  Pipeline,
  PipelineRun,
  ProductionIncident,
  Release,
  RepoStudy,
  RepositoryDef,
  ReviewRequest,
  Settings,
  SystemDef,
  Task,
  Variable,
  WorkSpan,
} from './model';
import type { Features } from './connections/features';
import type { Briefing } from './tasks/news';
import type { TeamActivity } from './delivery/team';
import type { BoardCardsReading } from './tasks/board-cards';
import type { HomologNotice } from './delivery/homolog-notice';
import type { Alert } from './control/alerts';
import type { DoneEntry } from './control/done';
import type { AgentQueue } from './ai/parallel';
import type { WeekPlan } from './delivery/week-plan';
import type { FirstDayGuide } from './brain/first-day';
import type { PrEnvironment } from './delivery/pr-environments';
import type { DemoScript } from './delivery/demo-script';
import type { FlowMark } from './tasks/flow-time';
import type { ReviewLesson } from './review/lessons';
import type { ConnectionWatchReading } from './connections/watch';
import type { UsageLog } from './connections/usage';
import type { AppUpdateState } from './app/update';
import type { ProofState } from './proof/model';
import type { ChatRequest } from './chat/model';
import type { DidMark } from './habits/recipes';
import type { RetroState } from './rituals/retro';
import type { RepoHeat } from './delivery/hotspots';
import type { VsCodeAgentsReading } from './vscode/agents';
import type { CodeSessionsReading } from './vscode/sessions';
import type { FocusThread } from './control/thread';

/** Tudo o que as telas leem, como um retrato coerente. */
export interface Snapshot {
  /** Verdadeiro enquanto o app mostra dados inventados em vez dos da pessoa. */
  isSampleData: boolean;
  systems: SystemDef[];
  repositories: RepositoryDef[];
  tasks: Task[];
  inbox: InboxItem[];
  /** As pendências de todas as tarefas, abertas e feitas. */
  pending: PendingItem[];
  pipelines: Pipeline[];
  runs: PipelineRun[];
  /** As Subidas para produção, as mais novas primeiro. */
  releases: Release[];
  /** Quem subiu o quê, quando e com qual aprovação: os mais novos primeiro. */
  audit: AuditEntry[];
  agentActivity: AgentActivity[];
  /**
   * A caixa de avisos (`domain/control/alerts`): o que saiu como aviso do Windows e
   * os alertas da Sala, com lido e não lido, os mais novos primeiro. Ausente só
   * num arquivo de antes da caixa, até o motor a começar.
   */
  alerts?: Alert[];
  /** "O que o Maestro fez por você" (`domain/control/done`): o que os agentes e as automações fizeram sozinhos, os mais novos primeiro. */
  doneForYou?: DoneEntry[];
  /** Os pull requests de outras pessoas em que você é revisor, lidos do Azure DevOps a cada poucos minutos. */
  reviewRequests?: ReviewRequest[];
  /** O que o time está fazendo: as branches de cada pessoa, lidas do Azure DevOps de tempos em tempos. Só na memória. */
  team?: TeamActivity;
  /** As Iniciativas e os Épicos do board, de todas as colunas e de qualquer pessoa (`domain/tasks/board-cards`). Só na memória. */
  boardCards?: BoardCardsReading;
  /** As últimas execuções de cada pipeline, de todo mundo, lidas do Azure DevOps (`application/delivery/pipeline-history`). Só na memória. */
  pipelineRuns?: { checkedAt: string; runs: PipelineRun[]; problems?: string[] };
  /** Os avisos de homologação do time (cards no Azure DevOps): valendo, por vir e os que acabaram há pouco. Só na memória. */
  homologNotices?: HomologNotice[];
  /** "Explica pra mim": o que a IA disse de um commit, pull request ou falha, as mais novas primeiro. Só na memória. */
  explanations?: Explanation[];
  aiUsage: AiUsage;
  /** O livro-caixa da IA, dia a dia, para o painel de custos (`domain/costs/spend-log`). Ausente até o primeiro gasto. */
  spendLog?: SpendDay[];
  connections: Connection[];
  azureProjects: AzureProject[];
  settings: Settings;
  /** Ajustes › Administração: o que o app usa para se conectar. Os segredos só dizem se estão definidos. */
  variables: Variable[];
  /** O segundo cérebro: o que a pessoa ensinou à IA e o que ela aprendeu sozinha. */
  brain: BrainNote[];
  /** O que mudou no segundo cérebro nos últimos dias, os mais novos primeiro: o que ele aprendeu e como desfazer. */
  brainLog: BrainEvent[];
  /** A leitura automática de cada repositório dos projetos escolhidos: quando foi lido, e qual commit. */
  brainStudy?: RepoStudy[];
  /** Em geral, vazio. O que estiver aqui aparece até ser resolvido. */
  problems: AppProblem[];
  /** O que o app consegue fazer agora; veja `domain/connections/features`. */
  features: Features;
  /** A tarefa em que a pessoa está agora, quando há uma. */
  focus?: Focus;
  /** O tempo em cada tarefa: os pedaços em que cada uma foi a atual, das últimas semanas (`domain/tasks/work-log`). */
  workLog?: WorkSpan[];
  /** Por onde cada tarefa passou e quando: uma marca por mudança de etapa (`domain/tasks/flow-time`). */
  flowLog?: FlowMark[];
  /** As regras do time que a revisão aprendeu (adotadas) e as que a pessoa deixou de lado (`domain/review/lessons`). */
  reviewLessons?: ReviewLesson[];
  /** "O fio" (`domain/control/thread`): próximo passo, tarefas deixadas para voltar, "para depois" e as tarefas de hoje. */
  thread?: FocusThread;
  /** "Foco por 1h": o bloco de agora, ou o que acabou e ainda não foi visto (`domain/tasks/focus-mode`). */
  focusMode?: FocusMode;
  /** "Novidades": desde quando contam e o resumo da IA (`domain/tasks/news`). */
  briefing?: Briefing;
  /** As reuniões da pessoa, depois que o calendário do Microsoft 365 é conectado e lido. Só ficam na memória. */
  meetings?: Meetings;
  /** A IA local, onde este app pode ter uma (o app de computador, e o protótipo, de mentira). */
  localAi?: LocalAiState;
  /** Os alarmes de produção que viraram (ou podem virar) card de bug, os mais novos primeiro (`domain/delivery/incident`). */
  incidents?: ProductionIncident[];
  /** As bibliotecas de cada repositório: as velhas e as com falha conhecida (`domain/delivery/dependencies`). */
  dependencies?: DependencyReport[];
  /** Os serviços no Datadog: o estado dos monitores e os erros nos logs (`domain/delivery/datadog`). Só na memória. */
  datadog?: DatadogReading;
  /** Os agentes abertos no VS Code deste computador, pelo Agent Host Protocol (`domain/vscode/agents`). Só na memória. */
  vscodeAgents?: VsCodeAgentsReading;
  /** As sessões do Copilot no VS Code e no Copilot CLI, cada uma ligada a repositório, commits, branch, tarefa e pedido (`domain/vscode/sessions`). Só na memória. */
  codeSessions?: CodeSessionsReading;
  /** O último plano de quem faz o quê na semana (`domain/delivery/week-plan`). */
  weekPlan?: WeekPlan;
  /** O último guia do primeiro dia de quem chega (`domain/brain/first-day`). */
  firstDay?: FirstDayGuide;
  /** Os ambientes de teste por PR: os ligados e os do mês, para o custo (`domain/delivery/pr-environments`). */
  prEnvironments?: PrEnvironment[];
  /** A fila dos agentes automáticos: quem está trabalhando e quem espera vaga (`domain/ai/parallel`). Só na memória. */
  agentQueue?: AgentQueue;
  /** O último roteiro da demo da sprint (`domain/delivery/demo-script`). */
  demoScript?: DemoScript;
  /** O custo da AWS por sistema, pelo Cost Explorer (`domain/delivery/aws-cost`): lido poucas vezes por dia, guardado. */
  awsCost?: AwsCostReading;
  /** Os bancos de dados que os agentes podem consultar, só lendo (`domain/databases`). A senha de cada um fica no cofre. */
  databases?: DatabaseConnection[];
  /** As consultas feitas aos bancos, as mais novas primeiro: o SQL e quantas linhas, nunca os dados. */
  databaseLog?: DatabaseQueryLog[];
  /** O que o app leu para avisar antes de uma conexão cair: a cota do Copilot, os agentes da pipeline (`domain/connections/watch`). Só na memória. */
  /** Quantos pedidos o app fez a cada serviço, hora a hora (`domain/connections/usage`). Só na memória. */
  requestUsage?: UsageLog;
  connectionWatch?: ConnectionWatchReading;
  /** A atualização do próprio app: procurando, baixando, pronta para instalar (`domain/app/update`). Só na memória. */
  appUpdate?: AppUpdateState;
  /** Pôr à prova: o que já rodou de verdade, as chaves do ensaio, o que ele segurou e a última conferência (`domain/proof`). Só neste computador. */
  proof?: ProofState;
  /** O que a conversa com o Maestro pediu para fazer lá fora (`domain/chat/requests`): espera o "Aprovar" no chat ou no sino. */
  chatRequests?: ChatRequest[];
  /** O que a pessoa fez depois das Subidas, para as receitas perceberem o que se repete (`domain/habits/recipes`). Só neste computador. */
  didLog?: DidMark[];
  /** A última retrospectiva e o combinado dela (`domain/rituals/retro`). */
  retro?: RetroState;
  /** Os arquivos que mais mudam e mais quebram de cada repositório, e quem conhece cada um (`domain/delivery/hotspots`). */
  hotspots?: RepoHeat[];
}
