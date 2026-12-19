import type { DraftHabit, TeamsApprovals } from './tasks/pilot';
import type { TeamRoster } from './delivery/team-view';
import type { ReorgMemory } from './tasks/reorganize';
import type { SessionDecision } from './vscode/sessions';
import type { Recipe } from './habits/recipes';
import type { Pin } from './habits/pins';
import type { PrEnvSettings } from './delivery/pr-environments';
import type { TransferSystem } from './settings/transfer';
/**
 * As palavras sobre as quais o app inteiro é construído. Telas, regras e o
 * motor compartilham estes tipos, então uma mudança aqui é uma mudança em todo
 * lugar ao mesmo tempo.
 *
 * Aqui fica o que é de todos (ambientes, sistemas, ajustes). O modelo de cada
 * contexto mora na pasta dele (`domain/tasks/model.ts`, `domain/delivery/model.ts`…)
 * e é repetido aqui, para quem precisa de mais de um contexto importar de um lugar só.
 */

export * from './tasks/model';
export * from './ai/model';
export * from './review/model';
export * from './delivery/model';
export * from './brain/model';
export * from './connections/model';
export * from './calendar/model';
export * from './databases/model';
export type { DataAnalysis, AnalysisQuery, AnalysisConfidence, DataAnalysisAnswer } from './databases/analysis';
export type { CloudCheck, CloudAsk, CloudEvidence, CloudCheckAnswer, CloudVerdict, CfnFinding, CfnChange, CfnValidation } from './cloudformation/model';
export * from './quality/model';
import type { AutoModes } from './ai/autopilot';
import type { AloneKind } from './control/consent';
import type { AlertGroup } from './control/alerts';
import type { AgentFlow, AgentGuides, AgentLevels, AgentModels, AiModelCatalog, RoleModels } from './ai/model';
import type { DoneLists } from './quality/model';

/* --------------------------------------------------------------- ambientes */

export type EnvironmentId = 'dev' | 'hml' | 'prod';

/** A ordem que uma mudança percorre. Nunca mude a ordem: as regras dependem dela. */
export const ENVIRONMENT_ORDER: readonly EnvironmentId[] = ['dev', 'hml', 'prod'];

/* ---------------------------------------------------------------- sistemas */

/** Um repositório no computador e para onde as branches dele levam. */
export interface RepositoryDef {
  id: string;
  name: string;
  azureProject: string;
  /** Onde ele está clonado neste computador; vazio enquanto não estiver. */
  localPath: string;
  /** A branch em uso lá, como foi vista da última vez. */
  localBranch?: string;
  /** Quando o código de lá foi trazido do servidor pela última vez (git fetch ou pull). */
  fetchedAt?: string;
  /** O endereço do repositório no Azure, usado para reconhecer os clones dele. */
  remoteUrl?: string;
  /** A branch a partir da qual a branch de uma tarefa é criada. */
  baseBranch: string;
  environmentBranches: Record<EnvironmentId, string>;
  /** Como este repositório se testa (`domain/quality/test-command`). Ausente: TESTES_COMANDO, ou o que o app descobre sozinho. */
  testCommand?: string;
  /** O que a revisão mostra deste repositório (`domain/review/review-filter`). Ausente: tudo. */
  reviewShows?: 'all' | 'blockers-and-warnings' | 'blockers';
}

/**
 * Um produto em que a pessoa trabalha (por exemplo, um portal de pagamentos). Os
 * cards, o código e as pipelines dele podem estar cada um num projeto diferente do Azure.
 */
export interface SystemDef {
  id: string;
  name: string;
  cards: { azureProject: string; board: string };
  code: { azureProject: string };
  pipelines: { azureProject: string };
  repositoryIds: string[];
  pipelineIds: string[];
  /** Os serviços dele no Datadog, quando o nome não é o de um repositório. Ausente: pelos nomes dos repositórios. */
  datadogServices?: string[];
  /** Se a IA pode ler o código deste sistema. Desligado até a pessoa permitir: o contrato de um cliente pode proibir. */
  aiAllowed: boolean;
}

/* ----------------------------------------------------------------- ajustes */

/** Algo errado com o próprio app que a pessoa precisa saber. */
export type AppProblem =
  | { kind: 'shortcut-taken'; shortcut: 'capture' | 'magnifier' }
  /** Não deu para ler o arquivo de dados; foi usada uma cópia anterior, então as últimas mudanças podem faltar. */
  | { kind: 'data-restored' }
  /** Não deu para ler o arquivo de dados e não havia cópia; o app começou vazio. O arquivo foi posto de lado. */
  | { kind: 'data-unreadable' }
  /** A gravação do arquivo de dados está falhando: o que está na tela pode não estar lá amanhã. */
  | { kind: 'data-not-kept' }
  /** O arquivo de dados foi escrito por uma versão mais nova do app: foi aberto só para leitura, e nada é escrito. */
  | { kind: 'data-newer' }
  /** O motor da IA não quis iniciar neste computador (antivírus, regras da empresa). */
  | { kind: 'ai-blocked' }
  /** Arquivos na pasta do segundo cérebro que o app não conseguiu ler: ficam como estão, nunca são sobrescritos. */
  | { kind: 'brain-unreadable'; files: string[] }
  /** Aconteceu dentro do app um erro que ninguém esperava. Ele foi anotado e o app seguiu em frente. */
  | { kind: 'app-error' };

export interface Settings {
  /**
   * O projeto do Azure DevOps que só guarda os cards de todos os outros
   * (`domain/connections/cards-project`). Ausente: cada projeto guarda os seus.
   */
  cardsProject?: string;
  /**
   * Os boards em que a pessoa trabalha (`domain/connections/my-boards`): o app
   * mostra só o que é dos sistemas deles. Ausente: todos.
   */
  myBoards?: Array<{ project: string; board: string }>;
  /**
   * Os sistemas escolhidos no filtro do alto (`domain/connections/my-boards`):
   * o app mostra só o que é deles. Ausente: todos. Vale mais que `myBoards`.
   */
  mySystems?: string[];
  /**
   * Sistemas que vieram na configuração de um colega e ainda não existem aqui
   * (`application/app/settings-transfer`): ao entrar no Azure, os projetos
   * deles já vêm marcados e nascem do jeito do arquivo. Ausente: nenhum.
   */
  sharedSystems?: TransferSystem[];
  /** Abre "Novo pedido ou card" de qualquer janela. */
  captureShortcut: string;
  startWithSystem: boolean;
  maxTasksInProgress: number;
  tasksFolder: string;
  /** Automático: o que chega vira tarefa, pré-validada quando dá, sem clique. Desligado até a pessoa ligar. */
  automatic: boolean;
  /** A tarefa em que a pessoa está acompanha a branch em que ela faz checkout. */
  followBranch: boolean;
  /** "Onde parei" vira um comentário no card da tarefa, um por dia. */
  cardNotes: boolean;
  /** Um som suave quando o aviso do canto aparece. Desligado até a pessoa ligar. */
  sound: boolean;
  /** Pergunta onde a pessoa parou na tarefa em que está ("Fui chamado"), de qualquer janela. Nada para. */
  /** Quando o dia de trabalho da pessoa começa e termina, como "09:00" e "18:00". */
  workday: { start: string; end: string };
  /** O segundo cérebro se preenche sozinho: com o que a pessoa muda, o código que a IA lê e as tarefas terminadas. */
  learnAlone: boolean;
  /** O segundo cérebro também guarda fatos de trabalho das mensagens de outras pessoas, dizendo quem disse. */
  learnFromMessages: boolean;
  /** Quais partes da IA local podem trabalhar, depois que os arquivos delas estão neste computador. */
  localAi: { search: boolean; gardener: boolean; voice: boolean };
  /** A voz do Windows que lê em voz alta, pelo nome; vazio para a primeira voz em português do computador. */
  speechVoice: string;
  /** A conversa com o Maestro: a resposta falada vai sozinha quando a pessoa para de falar. */
  conversation: { sendAlone: boolean };
  /** Os dias em que nada sobe para produção, nem agendado. */
  releaseFreeze: ReleaseFreeze;
  /** O agendador no Azure DevOps: a pipeline que espera a hora marcada e sobe, sem o app aberto. */
  releaseScheduler: ReleaseSchedulerSettings;
  /** O que cada agente automático faz sozinho (`domain/ai/autopilot`). Ausente: o padrão de cada um. */
  agents?: AutoModes;
  /** Os tipos de ação sem escolha própria que a pessoa liberou para rodar sozinhos (`domain/control/consent`). Ausente: nenhum. */
  alone?: AloneKind[];
  /** A versão da regra "tudo pede aprovação" já aplicada (`domain/control/consent`). Ausente: ainda não. */
  consent?: number;
  /** O que a pessoa recusou na caixa "Para aprovar" (`domain/control/room` dismissKeyOf), os mais novos primeiro. */
  dismissedApprovals?: string[];
  /** Os cards que a pessoa tirou do Maestro sem excluir no Azure: a leitura dos cards não os traz de volta. */
  removedCards?: number[];
  /** O que a pessoa respondeu em "Reorganizar o board" e o Maestro guarda para a próxima vez (`domain/tasks/reorganize`): "não sou responsável", "deixar como está", recados. */
  reorgMemory?: ReorgMemory[];
  /** O que cada agente deve e não deve fazer, e o modelo padrão de todos (`domain/ai/agent-guides`). Ausente: os textos de fábrica. */
  agentGuides?: AgentGuides;
  /** Os fluxos de agentes por tipo de trabalho (`domain/ai/flows`). Ausente: os de fábrica. */
  agentFlows?: AgentFlow[];
  /** "Fazer agora" pergunta se a pessoa quer deixar os agentes fazerem. Ausente: pergunta. */
  askFlowOnFocus?: boolean;
  /** O modelo de IA que a pessoa fixou em cada agente (`domain/ai/agent-models`), em Avançado. Ausente: o do nível. */
  agentModels?: AgentModels;
  /** O nível do modelo de cada agente: Econômico, Equilibrado ou Caprichado. Ausente: o do tamanho do trabalho dele. */
  agentLevels?: AgentLevels;
  /** O modelo para código e o modelo para o resto (`domain/ai/agent-models`). Ausente: os de fábrica. */
  roleModels?: RoleModels;
  /** Os dias de trabalho, 0 é domingo (`domain/tasks/workdays`). Ausente: de segunda a sexta. */
  workdays?: number[];
  /** Os grupos da caixa de avisos que a pessoa silenciou (`domain/control/alerts`): guardados, sem aviso do Windows nem número no sino. */
  mutedAlerts?: AlertGroup[];
  /** O que é "pronto" para cada tipo de card antes da homologação (`domain/quality/done`). Ausente (ou sem um tipo): a lista de fábrica. */
  doneLists?: Partial<DoneLists>;
  /** A última lista de modelos que cada provedor devolveu para a conta da pessoa. */
  modelCatalogs?: Partial<Record<'copilot', AiModelCatalog>>;
  /** Quantos agentes automáticos trabalham ao mesmo tempo (`domain/ai/parallel`). Ausente: 3. */
  parallelAgents?: number;
  /** O endereço da dev de cada sistema, para a esteira conferir a tarefa lá (`domain/ai/esteira`). Por id do sistema. */
  devUrls?: Record<string, string>;
  /** O ambiente de teste por PR: qual pipeline cria, quanto custa e quando desliga sozinho (`domain/delivery/pr-environments`). */
  prEnvironments?: PrEnvSettings;
  /** A atualização automática do app (`domain/app/update`). Ausente: ligada. */
  autoUpdate?: boolean;
  /** Quando vence cada token guardado (o nome da variável e o dia, "AAAA-MM-DD"), dito pela pessoa: o app avisa antes (`domain/connections/watch`). */
  tokenExpiry?: Record<string, string>;
  /** Na bateria, as conferidas ficam mais espaçadas (`domain/connections/usage`). Ausente: espaçar. */
  paceOnBattery?: boolean;
  /** Os agentes que leem muito chamam o ajudante de leitura, com um modelo barato (`helper`). Ausente: ligado. */
  agentHelper?: boolean;
  /** Os agentes sugerem ao Cérebro o que aprenderam; vale só depois que alguém aprova. Ausente: ligado. */
  agentMemory?: boolean;
  /** O Copilot do VS Code pode consultar o Maestro (cards, Subidas, Cérebro), só lendo, por um endereço deste computador. Ausente: desligado. */
  mcpServer?: boolean;
  /** Acompanhar as sessões do Copilot no VS Code (lendo os arquivos dele, só leitura). Ausente: ligado. */
  codeSessions?: boolean;
  /** O que a pessoa decidiu sobre cada sessão do VS Code (ligada a uma tarefa, ou "não precisa de card"), só neste computador. */
  codeSessionLinks?: SessionDecision[];
  /** Tempo real: contar as conversas do Teams do pedido de cada tarefa. Ausente: desligado. */
  realTimeTeams?: boolean;
  /** O caminho do card: de quem é cada execução e branch de fora do Maestro (a tarefa, ou "none": não é trabalho), por chave (`domain/tasks/trail`). */
  trailLinks?: Record<string, string>;
  /** O caminho do card: os estados já sugeridos ("tarefa:momento"), para não sugerir de novo. Os últimos 200. */
  trailProposed?: string[];
  /** O card que se mantém em dia (ideia 12): os momentos já propostos ("tarefa:andamento:passos"), os últimos 200. */
  storyProposed?: string[];
  /** O piloto do card (18/12): prepara a próxima etapa de cada card e lê as respostas no Teams. Ausente: ligado; `false` desliga. */
  pilot?: boolean;
  /** O piloto: os costumes aprendidos do que a pessoa corrige no rascunho do card (ideia 8). */
  draftHabits?: DraftHabit[];
  /** O piloto: a conversa do Teams onde vai o resumo do "Para aprovar" (ideia 10). Ausente: desligado. */
  teamsApprovals?: TeamsApprovals;
  /** Cards que chegam prontos (ideias 1 e 2): o Maestro prepara rascunhos sozinho. Ausente: ligado; `false` desliga. */
  cardDraftsAhead?: boolean;
  /** Os pedidos, sessões e reuniões que já viraram rascunho ("teams:id", "vscode:id", "meeting:id"), os últimos 300. */
  draftedSources?: string[];
  /** Tempo real: os dias ("2026-12-16") cujo lote de horas já foi para "Para aprovar", os últimos 30. */
  realTimeDays?: string[];
  /** A lupa: o atalho que vale no sistema todo e mostra o que o Maestro sabe sobre o texto copiado. Ausente: Ctrl + Alt + M. */
  magnifierShortcut?: string;
  /** As receitas que a pessoa guardou (`domain/habits/recipes`): rodar junta os pedidos em "Para aprovar". */
  recipes?: Recipe[];
  /** As sequências que a pessoa pediu para nunca sugerir (`stepsKey`). */
  recipeNever?: string[];
  /** "Agora não": a sugestão volta depois de `until`. */
  recipeLater?: { key: string; until: string };
  /** As respostas da conversa fixadas na Sala (`domain/habits/pins`), no máximo três. */
  pins?: Pin[];
  /** "Uma coisa por vez" (`domain/control/thread`): a Sala com a tarefa atual e as de hoje, avisos juntos. Ausente: ligado. */
  oneThing?: false;
  /** Os horários em que os avisos que não são urgentes chegam juntos, "HH:mm". Ausente: 11:00 e 15:00. */
  noticeTimes?: string[];
  /** Quem é e quem não é do time, escolhido pelo líder (`domain/delivery/team-view`). Ausente: todo mundo que aparece. */
  teamRoster?: TeamRoster;
}

/** O congelamento de produção, nos dias de Brasília. */
export interface ReleaseFreeze {
  /** Dias da semana congelados: 0 é domingo, 5 é sexta. */
  weekdays: number[];
  /** Os últimos dias de cada mês, congelados (0 desliga). */
  monthEndDays: number;
  /** Datas congeladas, "AAAA-MM-DD": feriados, viradas, datas do cliente. */
  dates: string[];
  /** Janelas que se repetem toda semana, como "sexta 18:00 até segunda 08:00". */
  windows?: FreezeWindow[];
  /** Períodos de uma vez só, com início e fim: Black Friday, virada do sistema do cliente. */
  periods?: FreezePeriod[];
}

/** Um horário da semana, em Brasília: o dia (0 é domingo) e a hora, "HH:mm". */
export interface WeekTime {
  weekday: number;
  time: string;
}

/** Uma janela semanal: de `from` até `to` (sem incluir o fim). Quando `to` vem antes de `from`, ela atravessa o fim de semana. */
export interface FreezeWindow {
  id: string;
  label: string;
  from: WeekTime;
  to: WeekTime;
}

/** Um período de congelamento: início e fim, "AAAA-MM-DDTHH:mm" em Brasília. */
export interface FreezePeriod {
  id: string;
  label: string;
  start: string;
  end: string;
}

export interface ReleaseSchedulerSettings {
  /** Ligado: a Subida agendada sobe pelo Azure DevOps, com o app fechado. Desligado: pelo app, que precisa estar aberto. */
  enabled: boolean;
  /** O projeto onde fica a pipeline "mharness-agendador"; vazio usa o projeto do primeiro repositório da Subida. */
  project: string;
  /** O pool de agentes do passo que sobe; vazio usa os agentes da Microsoft (ubuntu-latest). */
  pool: string;
  /** Quanto tempo, depois da hora, o agendador espera o pull request ser aprovado e entrar. */
  mergeWaitMinutes: number;
}
