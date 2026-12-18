import type { ArtifactLink } from '../domain/tasks/trail';
import type { SecurityAlert } from '../domain/quality/security-alerts';
import type { RemoteBranch } from '../domain/delivery/branch-health';
import type { DefectRun } from '../domain/quality/defects';
import type { TodayCandidate } from '../domain/control/thread';
import type { LogLeak } from '../domain/delivery/log-secrets';
import type { DecisionInput, DecisionResult } from '../domain/ai/decisions';
import type { ProofJudgeInput } from './ai/agent-proof';
import type { AgentsMdFacts } from '../domain/brain/agents-md';
import type { ForecastData } from '../domain/tasks/forecast';
import type { FileHeat } from '../domain/delivery/hotspots';
import type { TaskCommit } from '../domain/tasks/task-board';
import type { AllCardsAnswer, AllCardsQuery, CardPerson } from '../domain/tasks/all-cards';
import type { FoundBranch, TeamBuild, TeamCard, TeamPullRequest } from '../domain/delivery/team';
import type { HomologNotice } from '../domain/delivery/homolog-notice';
import type { PairVerdict } from '../domain/brain/brain-ai';
import type { CommitChanges } from '../domain/delivery/diagnosis';
import type { DependencyBump } from '../domain/delivery/dependencies';
import type { AttachedFile, CapturedImage, DatadogMonitor, DatabaseColumn, DatabaseConnection, DatabaseTable, DbeaverScan, Dependency, FinishedWork, QueryResult } from '../domain/model';
import type { DataAnalysisAnswer } from '../domain/databases/analysis';
import type {
  CardCategory,
  CloneProblem,
  CommitRef,
  ConnectionMethod,
  ConnectionProblemKind,
  ConnectionStep,
  FindingSection,
  FixProblem,
  ReviewRequest,
  Heard,
  LocalAiChoice,
  LocalAiModel,
  LocalAiPurpose,
  LocalAiTest,
  Meeting,
  PrevalidationProblem,
  StageRunState,
} from '../domain/model';
import type { PrevalidationInput, PrevalidationAnswer } from '../domain/ai/prevalidation';
import type { CloudCheckAnswer, CloudEvidence } from '../domain/cloudformation/model';
import type { ReproduceAnswer, FixAnswer } from '../domain/ai/agents';
import type { TestPlanAnswer } from '../domain/ai/test-plan';
import type { AcceptanceAnswer } from '../domain/quality/acceptance';
import type { ReleaseNotesInput } from '../domain/delivery/release-notes';
import type { AiModelInfo } from '../domain/model';
import type { RiskFacts, RiskFile } from '../domain/delivery/risk';
import type { ManifestPair } from '../domain/delivery/release-contents';
import type { RememberIdea } from '../domain/brain/brain-judge';
import type { RepoFacts, StudyAnswer, StudyInput } from '../domain/brain/study';
import type { OrganizeInput } from '../domain/tasks/organize';
import type { TeamsMessage } from '../domain/tasks/teams';
import type { MailMessage } from '../domain/tasks/email';
import type { PostReaction } from '../domain/delivery/homolog-group';
import type { BoardCard } from '../domain/tasks/board-cards';
import type { AzureCard, CardFieldChange, CardState, CardStatus, CardTarget, CardTypeInfo } from '../domain/tasks/cards';
import type { BoardContainer, BoardPattern } from '../domain/tasks/board-pattern';
import type { ReviewAnswer } from '../domain/review/pr-review';
import type { AzureDiscovery, AzureRepository, FoundRepository } from '../domain/connections/discovery';
import type { SentNote } from '../domain/brain/brain-search';
import type { AppUpdateState, UpdateFeed } from '../domain/app/update';
import type { AgentPoolState, ConnectionWatchReading } from '../domain/connections/watch';
import type { UsageEvent } from '../domain/connections/usage';
import type { VsCodeAgentsReading } from '../domain/vscode/agents';
import type { CodeSession, SessionCommit } from '../domain/vscode/sessions';

/**
 * O que o motor pede ao mundo de fora: o Azure DevOps, os repositórios deste
 * computador e a IA. O app de computador entrega os de verdade (eles vivem no
 * processo principal, ao lado dos segredos, que o motor nunca vê). O protótipo
 * e os testes entregam versões de mentira que se comportam do mesmo jeito.
 *
 * Todo serviço é opcional: sem ele, o motor diz que o recurso não está
 * disponível, que é o que as telas já esperam.
 */

/** Lançado para o que esta versão do app ainda não sabe fazer. As telas não deviam ter pedido. */
export class NotAvailableError extends Error {
  constructor(what: string) {
    super(`"${what}" needs a connection this version of the app does not have yet.`);
    this.name = 'NotAvailableError';
  }
}

/** Uma conexão que não deu para fazer. O tipo é dito à pessoa em palavras simples. */
export class ConnectError extends Error {
  constructor(
    readonly kind: ConnectionProblemKind,
    /** O que o outro lado disse, guardado para o diagnóstico. Nunca um segredo. */
    readonly detail?: string,
  ) {
    super(detail ? `${kind}: ${detail}` : kind);
    this.name = 'ConnectError';
  }
}

/** Uma pré-validação que não deu para terminar. */
export class PrevalidationError extends Error {
  constructor(
    readonly kind: PrevalidationProblem,
    readonly detail?: string,
    /** O que a IA já tinha gastado quando parou: conta, como numa rodada terminada. */
    readonly credits = 0,
  ) {
    super(detail ? `${kind}: ${detail}` : kind);
    this.name = 'PrevalidationError';
  }
}

/** O Azure não aceitou um card: as regras dele disseram não. `reason` é o que ele disse, para o diagnóstico e a pessoa. */
export class CardRefusedError extends Error {
  constructor(readonly reason: string) {
    super(`card refused: ${reason}`);
    this.name = 'CardRefusedError';
  }
}

/** O Azure não aceitou o voto num pull request. `reason` é o que ele disse; `gone`, o pull request não existe mais (ou a pessoa não o vê). */
export class VoteRefusedError extends Error {
  constructor(
    readonly reason: string,
    readonly gone = false,
  ) {
    super(`vote refused: ${reason}`);
    this.name = 'VoteRefusedError';
  }
}

/** O card mudou no Azure desde que foi lido, então a mudança não foi feita: leia de novo antes. */
/** Uma wiki de um projeto do Azure DevOps. */
export interface WikiInfo {
  id: string;
  name: string;
  /** `projectWiki`: a wiki do projeto; `codeWiki`: uma pasta de um repositório publicada como wiki. */
  type: 'projectWiki' | 'codeWiki';
}

/** Uma página da wiki como o Azure entrega. */
export interface WikiPage {
  content: string;
  /** A versão (ETag) da página: vai junto ao gravar, para não passar por cima de outra mudança. */
  version?: string;
  url?: string;
}

export class CardChangedError extends Error {
  constructor() {
    super('card changed in Azure since it was read');
    this.name = 'CardChangedError';
  }
}

/** Verdadeiro para o erro com que termina um trabalho cancelado. */
export const isAbort = (error: unknown): boolean => (error as { name?: string } | null)?.name === 'AbortError';

/** Mostra à pessoa em que ponto está um "Conectar": um código para digitar, um download em andamento. */
export type StepReporter = (step: ConnectionStep) => void;

/* ------------------------------------------------------------------- Azure */

export interface AzureSignIn {
  /** A conta que entrou, como o Azure a mostra (em geral um endereço de e-mail). */
  account: string;
  method: ConnectionMethod;
  /** O endereço da organização, no formato de sempre. */
  org: string;
  /** O diretório a que a organização pertence, quando foi descoberto. */
  tenantId?: string;
}


export interface AzurePipeline {
  id: number;
  name: string;
  project: string;
  /** O repositório de onde vem a definição YAML (o id do Azure); ausente numa pipeline que não é YAML. */
  repositoryId?: string;
  /** O nome desse repositório. */
  repository?: string;
}

/** Uma execução de pipeline, como o Azure diz agora. */
export interface AzureRunState {
  status: 'running' | 'succeeded' | 'failed';
  /** Cada stage, pelo nome técnico. */
  stages: Record<string, StageRunState>;
  url: string;
  /** O stage parado esperando uma aprovação no Azure, pelo nome técnico. */
  awaiting?: string;
  /** A execução foi cancelada (o status fica `failed`). */
  canceled?: true;
}

/** Uma execução de pipeline como a lista do Azure a diz, sem os stages (`pipelineRun` traz esses). */
export interface AzureBuildSummary {
  id: number;
  /** O número da pipeline no Azure (a definição). */
  pipelineId: number;
  /** O nome da execução, como o Azure numera (20261215.3). */
  number?: string;
  status: 'running' | 'succeeded' | 'failed' | 'canceled';
  branch: string;
  /** ISO: quando começou (ou entrou na fila). */
  startedAt: string;
  finishedAt?: string;
  by?: string;
  url: string;
}

export interface SchedulerRunState {
  state: 'waiting' | 'succeeded' | 'failed' | 'canceled';
  tags: string[];
  url: string;
}





/** Um card como está neste momento: o que é preciso para mudá-lo com segurança. */
export interface CardNow {
  rev: number;
  state: string;
  category: CardCategory;
}

/** Um comentário num card, como o Azure o guarda (HTML). */
export interface CardComment {
  id: number;
  text: string;
  /** Quem escreveu, como o Azure mostra o nome. */
  by?: string;
  at?: string;
  /** Escrito pela própria pessoa que está conectada. */
  mine?: boolean;
}

/** Uma conversa num pull request, com os comentários dela, os mais antigos primeiro. */
export interface PullRequestConversation {
  id: number;
  /** "active", "fixed", "closed"… como o Azure diz. */
  status: string;
  path?: string;
  line?: number;
  comments: Array<{ id: number; by: string; text: string; at: string; mine: boolean; system: boolean }>;
}


/** Um card que o Azure criou, ou criaria (`validateOnly`). */
export interface CreatedCard {
  id: number;
  rev: number;
  url: string;
  state: string;
  category: CardCategory;
}

export interface AzureService {
  /**
   * Os pools de agentes próprios (self-hosted) que os projetos dados usam (pelas filas de cada projeto), quantos agentes de
   * cada estão ligados e, quando há agente desligado, quantos jobs desses projetos esperam na fila. Os da Microsoft ficam de fora.
   */
  agentPools?(org: string, projects: readonly string[]): Promise<AgentPoolState[]>;
  /** Entra do jeito que as variáveis dizem: o login da Microsoft da pessoa (com `deviceCode`, por um código), o Azure CLI ou o token pessoal. */
  signIn(input: { org: string; tenantId?: string; step: StepReporter; signal: AbortSignal; deviceCode?: boolean }): Promise<AzureSignIn>;
  /** Os projetos, quadros, repositórios e pipelines que a pessoa vê. */
  discover(org: string): Promise<AzureDiscovery>;
  /** Uma chamada barata que prova que a conexão ainda funciona. */
  check(org: string): Promise<void>;
  /** Os cards atribuídos à pessoa nestes projetos, mudados nos últimos 90 dias. Só leitura. */
  myCards(org: string, projects: string[], signal?: AbortSignal): Promise<AzureCard[]>;
  /** Os cards abertos do time (histórias e bugs de qualquer pessoa ou de ninguém), mexidos nos últimos 60 dias: o plano da semana e o primeiro dia. */
  teamCards?(org: string, projects: string[], signal?: AbortSignal): Promise<AzureCard[]>;
  /** As Iniciativas e os Épicos dos projetos, de todas as colunas (abertos e prontos), de qualquer pessoa. Só leitura. */
  boardCards?(org: string, projects: string[], signal?: AbortSignal): Promise<BoardCard[]>;
  /** Um card, pelo número: para ligar uma tarefa a um card que já existe. */
  card(org: string, id: number): Promise<AzureCard>;
  /**
   * "Todo o board" (Tarefas): os cards de qualquer pessoa (ou de ninguém) nas
   * áreas destes boards, com os filtros que o Azure aplica na consulta. Só leitura.
   */
  allCards?(org: string, scopes: Array<{ project: string; area: string }>, query: AllCardsQuery, signal?: AbortSignal): Promise<AllCardsAnswer>;
  /** Os estados e tipos dos processos destes projetos e as pessoas dos times destes boards (`board` vazio: o time padrão). Só leitura. */
  allCardsFacets?(org: string, boards: Array<{ project: string; board: string }>, signal?: AbortSignal): Promise<{ states: CardState[]; types: string[]; people: CardPerson[] }>;
  /** Para onde vai um card do quadro de um time: lido das configurações do time, guardado depois da primeira vez. */
  cardTarget(org: string, project: string, team: string): Promise<CardTarget>;
  /**
   * Cria um card. Com `validateOnly`, só pergunta ao Azure se ele aceitaria.
   * Uma criação nunca é enviada duas vezes: uma que pode ter acontecido é
   * procurada com `findCreated`.
   */
  createCard(
    org: string,
    project: string,
    type: string,
    fields: CardFieldChange[],
    options?: {
      validateOnly?: boolean;
      /** Ligações do card novo: `parent` (o card de cima na árvore) e `after` (um card que precisa vir antes: o predecessor). */
      links?: Array<{ kind: 'parent' | 'after'; id: number }>;
    },
  ): Promise<CreatedCard>;
  /**
   * Os tipos de card que o processo do projeto deixa criar (sem os escondidos,
   * como Test Case), com os campos de cada um. Lido uma vez e guardado.
   */
  cardTypes?(org: string, project: string): Promise<CardTypeInfo[]>;
  /**
   * Como o time preenche os cards: os cards mais novos da área do time (até 40,
   * dos últimos 120 dias) e as sprints de agora e as próximas. Só leitura;
   * guardado por alguns minutos.
   */
  boardPattern?(org: string, project: string, team: string, signal?: AbortSignal): Promise<BoardPattern>;
  /**
   * Exclui um card. No Azure DevOps ele vai para a Lixeira do projeto (Boards ›
   * Work items › Lixeira), de onde pode ser restaurado; nada é destruído de vez.
   */
  deleteCard?(org: string, project: string, id: number): Promise<void>;
  /** Os cards que a pessoa criou desde ontem com este título: para achar um cuja criação foi interrompida. */
  findCreated(org: string, project: string, title: string): Promise<number[]>;
  /**
   * "Já existe?" (17/12): os cards do projeto com alguma das palavras no
   * título, abertos ou fechados há pouco (60 dias), os mais novos primeiro.
   * Só lê. Um card de cima (Feature, Épico) também vem: quem chama decide.
   */
  similarCards?(org: string, project: string, words: readonly string[], signal?: AbortSignal): Promise<Array<{ id: number; title: string; type: string; state: string; closed: boolean; url?: string; assignedTo?: string }>>;
  /**
   * A busca do "Fica dentro de" no projeto todo (17/12): pelo número, aquele
   * card; por palavras, os cards de cima abertos (Iniciativas, Épicos,
   * Features) com todas elas no título. Vêm também os pais de cada um. Só lê.
   */
  searchParents?(org: string, project: string, text: string, signal?: AbortSignal): Promise<BoardContainer[]>;
  /** A descrição de um card, como o Azure guarda (HTML), e a revisão: para trocar só as partes do padrão (ideia 12). */
  cardDescription?(org: string, id: number): Promise<{ rev: number; html: string; field: string }>;
  /**
   * Os cards da pessoa fechados no último ano nestes projetos, com quando
   * começaram e terminaram e as horas lançadas: o histórico da estimativa.
   */
  finishedCards?(org: string, projects: string[], signal?: AbortSignal): Promise<FinishedWork[]>;
  /** Os estados de um tipo de card, na ordem do Azure: o primeiro "em andamento" é para onde vai um card começado. */
  statesOf(org: string, project: string, type: string): Promise<CardState[]>;
  /** O card como está neste momento. */
  cardNow(org: string, id: number): Promise<CardNow>;
  /**
   * Um card qualquer pelo número, os estados para onde o processo dele deixa
   * ir agora (lidos do Azure, com as transições do tipo) e os filhos diretos
   * com o estado de cada um. Só leitura.
   */
  cardStatus?(org: string, id: number): Promise<CardStatus>;
  /**
   * Para "quando fica pronto": os cards de ponta debaixo de uma Feature ou
   * Épico (em qualquer nível), com o estado de cada um, e quando fecharam os
   * cards do mesmo tipo do time, na mesma área, nos últimos dois meses. Só leitura.
   */
  cardForecast?(org: string, id: number, signal?: AbortSignal): Promise<ForecastData>;
  /**
   * Muda o card da própria pessoa, só se ele ainda estiver na revisão `rev`
   * (senão, `CardChangedError`). Nunca enviado duas vezes: uma mudança que pode
   * ter acontecido é conferida com `cardNow`. Um não das regras do Azure é um
   * `CardRefusedError`.
   */
  changeCard(org: string, id: number, changes: CardFieldChange[], rev: number): Promise<CardNow>;
  /**
   * Põe um card dentro de outro na árvore (o pai), tirando o pai de antes: só se o card ainda estiver na revisão `rev`
   * (senão, `CardChangedError`). Um não das regras do Azure é um `CardRefusedError`.
   */
  setCardParent?(org: string, id: number, parentId: number, rev: number): Promise<CardNow>;
  /**
   * Liga no card as branches, os commits, as execuções (builds) e os PRs, do
   * jeito nativo do Azure (parte "Desenvolvimento" do card). O que o card já
   * tem fica como está. Devolve quantas ligações entraram.
   */
  linkArtifacts?(org: string, id: number, links: ArtifactLink[]): Promise<{ added: number }>;
  /**
   * O trabalho feito no card (Microsoft.VSTS.Scheduling.CompletedWork, em horas) e
   * a revisão dele, para somar mais horas. `completed` ausente: o campo está vazio,
   * ou o tipo do card não tem esse campo.
   */
  completedWork?(org: string, id: number): Promise<{ rev: number; completed?: number; type: string }>;
  /** Os últimos comentários de um card, os mais recentes primeiro. */
  comments(org: string, project: string, id: number): Promise<CardComment[]>;
  /** Escreve um comentário num card, ou muda um que o app escreveu (`commentId`). Devolve o número dele. */
  saveComment(org: string, project: string, id: number, text: string, commentId?: number): Promise<number>;
  /** Apaga um comentário do card (um que o próprio app escreveu, ao "Desfazer"). */
  deleteComment?(org: string, project: string, id: number, commentId: number): Promise<void>;
  /** As wikis de um projeto: a do projeto e as que são pastas de um repositório. */
  wikis?(org: string, project: string): Promise<WikiInfo[]>;
  /** Uma página da wiki, com o texto e a versão. `null` quando ela ainda não existe. */
  wikiPage?(org: string, project: string, wikiId: string, path: string): Promise<WikiPage | null>;
  /**
   * Grava uma página da wiki. Com `version`, só se ninguém mudou a página depois
   * dela (senão, `CardChangedError`); sem, cria a página.
   */
  saveWikiPage?(org: string, project: string, wikiId: string, path: string, content: string, version?: string): Promise<{ version?: string; url?: string }>;
  /** Anexa um arquivo ao card (o roteiro de teste, por exemplo), com um comentário no anexo. */
  attachFile?(org: string, project: string, id: number, file: { name: string; data: Uint8Array; comment: string }): Promise<{ url: string }>;
  /**
   * Os alertas abertos da segurança avançada de um repositório (código,
   * bibliotecas e segredos), só lidos. null: a segurança avançada não está
   * ligada no repositório, ou a pessoa não pode ver os alertas.
   */
  securityAlerts?(org: string, project: string, repository: string): Promise<{ alerts: SecurityAlert[]; total: number } | null>;
  /**
   * Abre um pull request de `source` para `target` num repositório, ligado ao
   * card (`workItemId`). Um que já está aberto para as mesmas branches é só
   * devolvido: nunca dois.
   */
  createPullRequest?(
    org: string,
    project: string,
    repository: string,
    input: {
      source: string;
      target: string;
      title: string;
      description: string;
      workItemId?: number;
      workItemIds?: number[];
      autoComplete?: boolean;
      reviewers?: string[];
      draft?: boolean;
      /** Quantos dos primeiros `reviewers` entram como obrigatórios (a revisão do tamanho do risco). Os outros, opcionais. */
      requiredReviewers?: number;
    },
  ): Promise<{ id: number; url: string }>;
  /** As conversas de um pull request, com quem escreveu cada comentário. Só leitura. */
  pullRequestThreads?(org: string, project: string, repository: string, pullRequestId: number): Promise<PullRequestConversation[]>;
  /**
   * Quem costuma revisar neste repositório: os revisores (pessoas, não grupos)
   * dos últimos pull requests juntados, os mais frequentes primeiro, sem a
   * própria pessoa.
   */
  usualReviewers?(org: string, project: string, repository: string, signal?: AbortSignal): Promise<Array<{ id: string; name: string }>>;
  /** As branches de um repositório, sem "refs/heads/". */
  branches?(org: string, project: string, repository: string): Promise<string[]>;
  /** Apaga branches do servidor, só se a ponta ainda for o commit dado (ninguém mexeu depois). Só com o "Aprovar" da pessoa. */
  deleteBranches?(org: string, project: string, repository: string, branches: ReadonlyArray<{ name: string; sha: string }>): Promise<void>;
  /** Em que pé está um pull request: aberto, juntado ou abandonado. */
  pullRequestStatus?(org: string, project: string, repository: string, id: number): Promise<'active' | 'completed' | 'abandoned'>;
  /**
   * Como está um pull request: o estado, o commit da branch de origem agora e,
   * juntado, o commit que ele criou no destino.
   */
  pullRequestInfo?(org: string, project: string, repository: string, id: number): Promise<PullRequestInfo>;
  /** Desliga o "juntar sozinho" de um pull request (a branch de release mudou depois de agendada). */
  clearAutoComplete?(org: string, project: string, repository: string, id: number): Promise<void>;
  /** Liga o "juntar sozinho" de um pull request aberto: ele entra quando as regras do repositório deixarem. */
  setAutoComplete?(org: string, project: string, repository: string, id: number): Promise<void>;
  /** Abandona um pull request aberto (uma Subida agendada que foi cancelada). */
  abandonPullRequest?(org: string, project: string, repository: string, id: number): Promise<void>;
  /**
   * Deixa a pipeline "mharness-agendador" pronta num projeto: o repositório, o
   * arquivo na versão deste app e a pipeline. Cria o que falta.
   */
  ensureScheduler?(org: string, project: string): Promise<{ pipelineId: number }>;
  /** Uma execução do agendador para uma Subida: espera `delayMinutes` e sobe pelo plano. */
  queueScheduler?(org: string, project: string, pipelineId: number, input: { delayMinutes: number; plan: string; pool: string }): Promise<{ id: number; url: string }>;
  /** Como está uma execução do agendador, e as etiquetas que ela deixou. */
  schedulerRun?(org: string, project: string, runId: number): Promise<SchedulerRunState>;
  /** Cancela uma execução (do agendador) que ainda não terminou. */
  cancelRun?(org: string, project: string, runId: number): Promise<void>;
  /**
   * Escreve um comentário num pull request, numa conversa nova (devolve o
   * número dela), ou responde numa que já existe (`threadId`) e muda o estado
   * dela. "active" pede atenção; "closed" é só informação; "wontFix" diz que
   * a pessoa decidiu seguir assim.
   */
  pullRequestThread?(
    org: string,
    project: string,
    repository: string,
    pullRequestId: number,
    input: { text: string; status: 'active' | 'closed' | 'wontFix' | 'fixed'; threadId?: number },
  ): Promise<number>;
  /** As pipelines de um projeto e o repositório de cada uma. */
  pipelines?(org: string, project: string, signal?: AbortSignal): Promise<AzurePipeline[]>;
  /** Os stages de uma pipeline YAML, como a definição dela os diz para esta branch. */
  pipelineStages?(org: string, project: string, pipelineId: number, branch: string): Promise<Array<{ name: string; displayName?: string }>>;
  /** Roda uma pipeline numa branch (num commit exato dela, com `commit`), pulando os stages indicados. */
  runPipeline?(org: string, project: string, pipelineId: number, input: { branch: string; stagesToSkip: string[]; commit?: string }): Promise<{ id: number; url: string }>;
  /** Roda uma pipeline numa branch com parâmetros (o ambiente de teste por PR: action, name, branch). */
  runPipelineWith?(org: string, project: string, pipelineId: number, input: { branch: string; parameters: Record<string, string> }): Promise<{ id: number; url: string }>;
  /** Como está uma execução, stage por stage. */
  pipelineRun?(org: string, project: string, runId: number): Promise<AzureRunState>;
  /** As últimas execuções de cada pipeline (até `perPipeline` de cada), de todo mundo, as mais novas primeiro. */
  latestPipelineRuns?(org: string, project: string, pipelineIds: number[], perPipeline: number, signal?: AbortSignal): Promise<AzureBuildSummary[]>;
  /** Os pull requests ativos, de outras pessoas, em que quem está conectado é revisor. */
  reviewRequests?(org: string, projects: string[], signal?: AbortSignal): Promise<Array<Omit<ReviewRequest, 'id' | 'ai'>>>;
  /**
   * O voto de quem está conectado num pull request, como no botão do Azure:
   * 10 aprova, 5 aprova com sugestões, 0 tira o voto, -5 espera o autor, -10
   * rejeita. O que o Azure recusar volta como `VoteRefusedError`.
   */
  voteOnPullRequest?(org: string, input: { project: string; repository: string; pullRequestId: number; vote: number; required?: boolean }): Promise<void>;
  /** O passo que falhou numa execução e o fim do log dele; null quando o Azure não diz qual foi. */
  runFailureLog?(org: string, project: string, runId: number): Promise<{ stage?: string; step: string; lines: string[]; leaks?: LogLeak[] } | null>;
  /**
   * O trabalho do time num repositório: as branches com commit nos últimos
   * dias, quem fez o último commit e os arquivos que cada uma muda em relação
   * a `base` (produção). Uma branch cujo commit está em `known` não é lida de
   * novo: os arquivos dela são os de lá.
   */
  teamBranches?(
    org: string,
    project: string,
    repository: string,
    input: { base: string; since: string; known: Record<string, { commit: string; files: string[]; filesCut?: boolean }>; signal?: AbortSignal },
  ): Promise<FoundBranch[]>;
  /**
   * Os cards em que o time está: os em andamento com alguém, mexidos desde
   * `since`, e os de `ids` (os que as branches citam), com a árvore até a
   * Feature. Só leitura.
   */
  teamWorkCards?(org: string, projects: string[], input: { since: string; ids: number[]; signal?: AbortSignal }): Promise<TeamCard[]>;
  /** Os pull requests recentes de um projeto: os abertos e os juntados nos últimos dias, de todo mundo. */
  teamPullRequests?(org: string, project: string, since: string, signal?: AbortSignal): Promise<TeamPullRequest[]>;
  /** As execuções de pipeline de um projeto desde `since`, de todo mundo. */
  teamBuilds?(org: string, project: string, since: string, signal?: AbortSignal): Promise<TeamBuild[]>;
  /** Os avisos de homologação de um projeto: os cards com a etiqueta do aviso, mudados nos últimos dias. */
  homologNotices?(org: string, project: string, signal?: AbortSignal): Promise<HomologNotice[]>;
  /** Marca um aviso de homologação: cria o card com a etiqueta, a janela e o motivo. */
  createHomologNotice?(org: string, project: string, input: { start: string; end: string; reason: string }): Promise<HomologNotice>;
  /** Encerra um aviso antes da hora: fecha o card dele, com um comentário. */
  endHomologNotice?(org: string, project: string, cardId: number, comment: string): Promise<void>;
  signOut(): Promise<void>;
}

/* ------------------------------------------------------------ repositórios */


export class CloneError extends Error {
  constructor(
    readonly kind: CloneProblem,
    readonly detail?: string,
  ) {
    super(detail ? `${kind}: ${detail}` : kind);
    this.name = 'CloneError';
  }
}

/** `checked-out`: a pessoa já está na branch. `kept-changes`: a branch existe, mas o checkout espera os arquivos mudados. */
export type StartBranchResult = 'checked-out' | 'kept-changes';
/** O que os testes de um repositório disseram, rodados neste computador. */
/** O que voltou do ensaio num repositório. */
export interface RehearseMergeResult {
  /** A branch que não entrou limpa, e em quais arquivos. */
  conflicts: Array<{ branch: string; files: string[] }>;
  /** Os testes depois de juntar; ausente quando parou num conflito. */
  tests?: LocalTestRun;
}

export interface LocalTestRun {
  status: 'passed' | 'failed' | 'not-run';
  command?: string;
  /** Por que não rodou: a branch não está aberta no clone, ou o repositório não diz como testar. */
  reason?: 'not-checked-out' | 'no-command' | 'timeout';
  /** O fim do que os testes escreveram. */
  output?: string[];
  /** Quanto levou, em segundos. */
  seconds?: number;
  /** Para os testes do que mudou: quantos arquivos, classes ou pacotes o comando cobriu. */
  targets?: number;
}

export interface ReposService {
  /** Procura clones em `folder`, ou nos lugares de sempre quando não há pasta. */
  find(input: { folder?: string }): Promise<{ searched: string[]; found: FoundRepository[] }>;
  /**
   * Clona um repositório do Azure em `folder` (ou no primeiro lugar de sempre
   * que existe), numa pasta com o nome dele. Um clone que já está lá é só
   * reconhecido.
   */
  clone?(input: { remoteUrl: string; name: string; project: string; folder?: string; signal?: AbortSignal }): Promise<FoundRepository>;
  /** Se um arquivo ou pasta existe dentro de um clone: uma nota que cita um deles é conferida antes de ir para a IA. */
  pathExists?(root: string, path: string): Promise<boolean>;
  /** A versão do código num clone: o commit e, se houver mudanças locais, um resumo delas. Para não pagar duas vezes pela mesma leitura. */
  codeVersion?(path: string): Promise<string>;
  /**
   * O que dá para saber de um clone olhando só o topo dele, sem rodar nada: o
   * commit em que está, o README, a linguagem, as pastas, os comandos de teste
   * e de build, a pipeline. É o que o Cérebro lê sozinho de cada projeto.
   */
  studyFacts?(input: { path: string; signal?: AbortSignal }): Promise<RepoFacts>;
  /**
   * Prepara uma branch nova para a correção de uma tarefa, a partir de `base`
   * como está no servidor, numa pasta à parte (um worktree do Git): o clone da
   * pessoa, e o que ela tem aberto nele, ficam como estão.
   */
  prepareFix?(input: { path: string; base: string; branch: string; signal?: AbortSignal }): Promise<{ worktree: string }>;
  /** Grava tudo o que mudou no worktree num commit e o envia. Devolve os arquivos que mudaram (nenhum: nada foi enviado). */
  publishFix?(input: { worktree: string; branch: string; message: string; signal?: AbortSignal }): Promise<{ changedFiles: string[] }>;
  /**
   * Monta a branch de release `name` a partir de produção (`prod`), numa pasta
   * à parte, com só os commits de cada tarefa (os que ainda não estão em
   * produção), na ordem dada, e a envia. Um commit que não entra limpo para
   * tudo: nada é enviado, e o conflito volta. `leftOut` é o que está em
   * homologação (`hml`) e fica de fora.
   */
  buildRelease?(input: ReleaseBuildInput): Promise<ReleaseBuildResult>;
  /**
   * Prepara a revisão de um pull request: traz `source` e `target` do
   * servidor, deixa `source` numa pasta à parte (só para ler: o clone da
   * pessoa fica como está) e devolve o que muda de `target` para `source`.
   */
  /**
   * Começa a branch de uma tarefa no clone da pessoa, a partir de `base` como
   * está no servidor (ou a branch que já existe, aqui ou lá), e faz o checkout.
   * Com arquivos mudados, a branch é criada mas o checkout fica para a pessoa:
   * o trabalho dela não se mistura. Nada é enviado.
   */
  startBranch?(input: { path: string; branch: string; base: string; signal?: AbortSignal }): Promise<{ result: StartBranchResult }>;
  /** Abre as pastas no editor: o VS Code, se houver; senão, a pasta. */
  openEditor?(paths: string[]): Promise<'vscode' | 'folder'>;
  /**
   * Os commits da pessoa (pelo e-mail do Git deste clone) feitos entre `since` e
   * `until`, em qualquer branch deste computador: para ligar uma sessão do VS
   * Code ao que ela produziu. Só lê; nada é buscado do servidor.
   */
  sessionCommits?(input: { path: string; since: string; until: string; signal?: AbortSignal }): Promise<SessionCommit[]>;
  /**
   * "Onde mexer" (17/12): os arquivos do clone (como estão no disco) que
   * citam as palavras, sem diferença de maiúsculas, com algumas linhas de
   * cada. Só lê (git grep).
   */
  grepCode?(input: { path: string; words: readonly string[]; signal?: AbortSignal }): Promise<Array<{ path: string; words: string[]; lines: string[] }>>;
  reviewCheckout?(input: { path: string; source: string; target: string; signal?: AbortSignal; local?: boolean }): Promise<ReviewCheckout>;
  /**
   * "Explica pra mim": o que um commit muda (`commit`), ou o que um pull
   * request muda (`source` sobre `target`, como no servidor). Só lê: nenhuma
   * pasta é criada e nada muda no clone além de buscar o que falta.
   */
  changeDiff?(input: { path: string; commit?: string; source?: string; target?: string; signal?: AbortSignal }): Promise<ChangeDiff>;
  /**
   * Roda os testes do repositório no clone da pessoa, só com a branch da
   * tarefa aberta nele (é ali que as dependências estão). O comando é o da
   * pessoa (`command`) ou o que o repositório usa (npm test, dotnet test...).
   */
  runTests?(input: { path: string; branch: string; command?: string; signal?: AbortSignal }): Promise<LocalTestRun>;
  /**
   * O ensaio (18/12): numa pasta à parte, `base` como está no servidor com cada
   * branch de `branches` juntada em cima, na ordem, só neste computador; depois,
   * os testes do repositório ali. A primeira branch que não entra limpa para
   * o ensaio e volta com os arquivos. Nada é enviado; a pasta some no fim.
   */
  rehearseMerge?(input: { path: string; base: string; branches: string[]; command?: string; signal?: AbortSignal }): Promise<RehearseMergeResult>;
  /**
   * "Defeitos plantados" (18/12): numa pasta à parte, a branch como está no
   * servidor; roda os testes uma vez e, passando, troca um sinal de cada vez
   * nas linhas que a branch mudou sobre `base` (`domain/quality/defects`) e
   * roda de novo. Nada é enviado; a pasta some no fim.
   */
  plantDefects?(input: { path: string; branch: string; base: string; command?: string; max?: number; signal?: AbortSignal }): Promise<DefectRun>;
  /**
   * Onde está uma branch: se todo o trabalho dela já está em cada uma das
   * branches dadas (homologação, produção). Só lê: busca no servidor e compara.
   */
  branchReach?(input: { path: string; branch: string; targets: string[]; signal?: AbortSignal }): Promise<Record<string, boolean>>;
  /** As branches do servidor, com o último commit e se já estão todas em produção. Só lê. */
  remoteBranches?(input: { path: string; production: string; signal?: AbortSignal }): Promise<RemoteBranch[]>;
  /** Sugestões de comando de teste para um repositório que o app não soube testar sozinho (`domain/quality/test-command`). */
  suggestTestCommands?(input: { path: string }): Promise<string[]>;
  /**
   * "Primeiro os testes do que mudou": só os testes ligados a `changed`
   * (`domain/quality/quick-tests`), no clone da pessoa com a branch aberta.
   * `quick` é o comando da pessoa (TESTES_RAPIDOS_COMANDO), com {arquivos}.
   * Sem como saber quais testes são esses: não roda (`no-command`).
   */
  runQuickTests?(input: { path: string; branch: string; changed: string[]; quick?: string; signal?: AbortSignal }): Promise<LocalTestRun>;
  /**
   * Cria arquivos na branch aberta do clone da pessoa, sem commit. Só com a
   * branch aberta; um arquivo que já existe fica como está.
   */
  writeFiles?(input: { path: string; branch: string; files: Array<{ path: string; content: string }>; signal?: AbortSignal }): Promise<{ written: string[]; kept: string[]; open: boolean }>;
  /**
   * Procura os termos no código do repositório como está neste computador
   * (git grep, sem diferenciar maiúsculas só em rotas). Devolve, por termo, os
   * arquivos em que ele aparece (poucos por termo). Não muda nada.
   */
  searchCode?(input: { path: string; terms: string[]; signal?: AbortSignal }): Promise<Array<{ term: string; path: string }>>;
  /**
   * O agente de dependências: numa branch nova a partir de `base` (como está
   * no servidor), numa pasta à parte, roda os testes antes de mudar nada; depois
   * aplica cada atualização (o arquivo, e o lock quando há), roda os testes e
   * guarda um commit só quando passam. No fim, envia a branch se algo entrou.
   */
  updateDependencies?(input: DependencyUpdateInput): Promise<DependencyUpdateResult>;
  /**
   * O trabalho na branch, só olhando este computador (nada vai à rede): os
   * arquivos que ela muda sobre a base e o que ainda não foi enviado
   * (arquivos sem commit e commits que o servidor não tem).
   */
  /**
   * O que vai sair deste computador, como diff unificado, só para procurar
   * segredos antes do envio (`domain/review/secret-scan`). Com `worktree`, o que
   * mudou na pasta à parte de um agente (tudo, até arquivos novos) sobre o
   * commit dela; com `branch`, o que a branch muda sobre a base como está no
   * servidor (`base`), mais o que ainda não tem commit quando ela está aberta.
   */
  outgoingDiff?(input: { path: string; worktree?: boolean; branch?: string; base?: string; signal?: AbortSignal }): Promise<string>;
  /**
   * Um arquivo só (o AGENTS.md), numa branch nova a partir de `base` como está
   * no servidor, numa pasta à parte: grava, faz o commit e envia. O clone da
   * pessoa não muda. `changed: false` quando o arquivo já era assim.
   */
  commitFile?(input: { path: string; base: string; branch: string; file: { path: string; content: string }; message: string; signal?: AbortSignal }): Promise<{ changed: boolean }>;
  /** O texto de um arquivo do clone (até 100 mil caracteres); `null` quando ele não existe. Só lê. */
  readFile?(input: { path: string; file: string }): Promise<string | null>;
  /** Envia os commits da branch para o servidor (git push). Arquivos sem commit ficam: `uncommitted` diz quantos. */
  pushBranch?(input: { path: string; branch: string; signal?: AbortSignal }): Promise<{ uncommitted: number }>;
  branchWork?(input: { path: string; branch: string; base: string; signal?: AbortSignal }): Promise<{ changedFiles: number; unsent: number }>;
  /**
   * Prepara a reversão de uma Subida: uma branch nova a partir de produção
   * (`base`, como está no servidor) com um commit que desfaz `commit` (o que
   * o pull request da Subida criou), e a envia. Nada muda em produção até o
   * pull request dela entrar.
   */
  prepareRevert?(input: { path: string; base: string; commit: string; branch: string; message: string; signal?: AbortSignal }): Promise<void>;
  /**
   * Os commits que o pull request de uma Subida levou para produção, com os
   * arquivos e as linhas que cada um mudou: os de `commit` (o merge que ele
   * criou em `base`) que produção não tinha antes. Só lê.
   */
  releaseChanges?(input: { path: string; base: string; commit: string; signal?: AbortSignal }): Promise<CommitChanges[]>;
  /** Compara a branch com a base como está no servidor: quantos commits faltam e o que daria conflito. Não muda nada. */
  branchFreshness?(input: { path: string; branch: string; base: string; signal?: AbortSignal }): Promise<{ behind: number; conflicts: string[] }>;
  /**
   * Junta a base na branch, só neste computador (nada é enviado). Com a branch
   * aberta e arquivos mudados, ou com conflito, não muda nada e diz por quê.
   */
  updateBranch?(input: { path: string; branch: string; base: string; signal?: AbortSignal }): Promise<{ result: 'merged' | 'up-to-date' | 'conflict' | 'dirty'; conflicts: string[] }>;
  /**
   * Começa, numa pasta à parte (a branch como está neste computador, solta),
   * a junção da base que dá conflito, e para ali: os arquivos ficam com as
   * marcas de conflito para a IA resolver. O clone da pessoa fica como está.
   */
  startMerge?(input: { path: string; branch: string; base: string; signal?: AbortSignal }): Promise<{ worktree: string; conflicts: string[] }>;
  /** Termina a junção começada por `startMerge`: grava o commit. Recusa quando ainda há marcas de conflito, e diz em quais arquivos. */
  finishMerge?(input: { worktree: string; message: string; signal?: AbortSignal }): Promise<{ commit?: string; unresolved: string[] }>;
  /**
   * Leva a branch da tarefa até `commit` (que tem a branch como antepassada),
   * só neste computador: `moved` quando a branch andou nesse meio-tempo,
   * `dirty` quando ela está aberta com arquivos mudados.
   */
  applyCommit?(input: { path: string; branch: string; commit: string; signal?: AbortSignal }): Promise<'applied' | 'moved' | 'dirty'>;
  /** Uma pasta à parte na branch como está no servidor, solta, para ajustar e enviar de volta para ela (`publishFix`). */
  prepareOnBranch?(input: { path: string; branch: string; signal?: AbortSignal }): Promise<{ worktree: string }>;
  /**
   * O que está mudado e ainda sem commit na branch aberta: os arquivos e o diff
   * (cortado). Com `base`, tudo o que a branch muda desde que saiu dela,
   * gravado ou não. Vazio quando não há o que mostrar.
   */
  workingChanges?(input: { path: string; branch: string; base?: string; signal?: AbortSignal }): Promise<{ files: string[]; diff: string }>;
  /** Grava tudo o que está mudado na branch aberta, com a mensagem. Não faz nada quando ela não está aberta. */
  commitAll?(input: { path: string; branch: string; message: string; signal?: AbortSignal }): Promise<{ committed: number }>;
  /**
   * Para a previsão de risco: o que `source` muda sobre `target` (linhas por
   * arquivo) e, nos últimos `historyDays` dias de `target`, quantos commits de
   * correção de bug mexeram em cada um desses arquivos. Não muda nada.
   */
  riskFacts?(input: { path: string; repository: string; source: string; target: string; historyDays: number; signal?: AbortSignal }): Promise<Pick<RiskFacts, 'files' | 'bugFixes'>>;
  /**
   * "O que sobe" numa Subida: o que `head` (o commit guardado, ou a branch de
   * release no servidor) muda sobre `base` (produção), e os arquivos de
   * dependências que mudam, como estavam e como ficam. Não muda nada.
   */
  releaseContents?(input: { path: string; repository: string; base: string; branch: string; head?: string; signal?: AbortSignal }): Promise<{ files: RiskFile[]; manifests: ManifestPair[]; scripts?: Array<{ path: string; text: string }> }>;
  /**
   * Arquivos quentes: nos últimos `days` dias da branch (como está no servidor,
   * ou a deste computador), quantas vezes cada arquivo mudou, quantas foram
   * correção de bug e quem fez. Não muda nada.
   */
  fileHeat?(input: { path: string; branch: string; days: number; signal?: AbortSignal }): Promise<{ branch: string; files: FileHeat[] }>;
  /**
   * Os commits da branch de uma tarefa que `base` ainda não tem (os mais
   * recentes primeiro, até `max`), lidos deste computador, sem ir ao servidor.
   * Sem a branch aqui, a do servidor como foi trazida da última vez. Não muda nada.
   */
  taskCommits?(input: { path: string; branch: string; base?: string; max: number; signal?: AbortSignal }): Promise<{ commits: TaskCommit[]; base?: string; more: boolean } | null>;
}

export interface ReviewCheckout {
  /** A pasta com o código de `source`, para a IA ler. */
  worktree: string;
  /** Os arquivos que mudaram, relativos ao repositório. */
  files: string[];
  /** O diff unificado, cortado em um tamanho que a IA lê de uma vez. */
  diff: string;
  /** Verdadeiro quando o diff foi cortado: o resto a IA lê pelos arquivos. */
  truncated: boolean;
}

export interface PullRequestInfo {
  status: 'active' | 'completed' | 'abandoned';
  /** O commit da branch de origem que o pull request leva agora. */
  sourceCommit?: string;
  /** Juntado: o commit que ele criou na branch de destino. */
  mergeCommit?: string;
}

export interface ReleaseBuildInput {
  path: string;
  name: string;
  prod: string;
  hml?: string;
  /** A branch onde o trabalho novo começa, para achar de onde cada tarefa saiu. */
  base: string;
  /** `head`: sobe só até este commit da branch (o guardado quando a Subida foi agendada). */
  tasks: Array<{ taskId: string; branch: string; head?: string }>;
  signal?: AbortSignal;
}

export interface ReleaseBuildResult {
  /** `head`: a ponta da branch da tarefa usada nesta montagem. */
  picked: Array<{ taskId: string; commits: CommitRef[]; head?: string }>;
  /** A ponta da branch de release enviada (quando `pushed`). */
  commit?: string;
  leftOut: CommitRef[];
  conflict?: { taskId: string; commit: CommitRef; files: string[] };
  /** Falso quando nada foi enviado: um conflito, ou nenhum commit para subir. */
  pushed: boolean;
}

/** Por que preparar ou enviar a branch de uma correção não deu certo. */
export class FixError extends Error {
  constructor(
    readonly kind: Extract<FixProblem, 'git-missing' | 'no-base' | 'push-failed' | 'pr-failed' | 'offline' | 'unexpected'>,
    readonly detail?: string,
  ) {
    super(detail ? `${kind}: ${detail}` : kind);
    this.name = 'FixError';
  }
}

/* ---------------------------------------------------------------------- IA */

export interface AiSignIn {
  /** O login do GitHub. */
  account: string;
  method: ConnectionMethod;
  /** "Business", "Enterprise"… quando o serviço diz. */
  plan?: string;
  /** O que mostrar no cartão, quando não é um plano. */
  detail?: string;
}

/** Como a AWS entrou: a conta, o jeito e, com o login no navegador, o perfil que ficou com ele. */
export interface AwsSignIn {
  /** A conta da AWS (e o perfil ou a região). */
  account: string;
  method: ConnectionMethod;
  /** O que mostrar no cartão: a região. */
  detail?: string;
  /** Com o login da AWS no navegador: o perfil do ~/.aws/config que ficou com o login. */
  awsProfile?: string;
}

/**
 * A entrada na AWS do app (a conexão "AWS", que guarda o id `bedrock` por
 * compatibilidade). Não é uma IA: serve a saúde de
 * produção (CloudWatch), os custos da AWS e o especialista em CloudFormation.
 * Entrar e conferir só pergunta à AWS quem é a conta (STS GetCallerIdentity),
 * o que não custa nada e não pede permissão nenhuma.
 */
export interface AwsAccountService {
  signIn(input: { step: StepReporter; signal: AbortSignal }): Promise<AwsSignIn>;
  /** Confere que a entrada ainda vale ("Testar"). */
  test(): Promise<AwsSignIn>;
  signOut(): Promise<void>;
}





/** O que a pré-validação já achou, para o agente seguinte não começar do zero. */
export interface PriorReading {
  understanding?: string;
  findings: Array<{ section: FindingSection; text: string; repository?: string; path?: string }>;
}

export interface ReproduceInput extends Omit<PrevalidationInput, 'remember' | 'similar'> {
  prevalidation?: PriorReading;
}


/** O que o analista de dados leva: a pergunta, os bancos que pode consultar e, quando há, o código do sistema. */
export interface DataAnalysisInput extends Omit<PrevalidationInput, 'remember' | 'similar'> {
  prevalidation?: PriorReading;
  question: string;
  /** Os bancos liberados para esta análise, com o que a IA precisa saber deles (nunca a senha). */
  databases: Array<{ id: string; name: string; flavor: string; environment: string; database: string }>;
}

/** "Conferir CloudFormation": a tarefa, o código (só lendo) e o que a pessoa disse da pilha e da região. */
export interface CloudCheckInput extends Omit<PrevalidationInput, 'remember' | 'similar'> {
  prevalidation?: PriorReading;
  stack?: string;
  region: string;
  question?: string;
  /** Se a conexão da AWS está pronta: sem ela, a conferência fica só no computador. */
  awsReady: boolean;
}

/** O que o especialista em teste leva: a tarefa, o que a validação e a correção disseram, e o código para ler os nomes da tela. */
export interface TestPlanInput extends ReproduceInput {
  reproduction?: { explanation: string; steps: string[] };
  fix?: { summary: string; check: string[]; changedFiles: string[] };
  /** Quem pode ser afetado pela mudança (outros sistemas, telas, integrações): o roteiro confere que eles continuam funcionando. */
  impact?: string[];
}

/** "Critérios viram testes": a tarefa e o código (só lendo), para escrever os cenários e os testes que ainda falham. */
export type AcceptanceInput = ReproduceInput;

export interface FixInput extends Omit<PrevalidationInput, 'remember' | 'similar'> {
  prevalidation?: PriorReading;
  reproduction?: { verdict: string; explanation: string; where: Array<{ repository?: string; path?: string; text: string }> };
  /** A pipeline da tarefa quebrou: o passo, o que a IA entendeu e o fim do log. A correção começa por aí. */
  buildFailure?: { pipeline: string; step?: string; summary?: string; log: string[] };
  /**
   * Os comentários novos dos revisores no pull request: a IA ajusta o código
   * (cada pasta já está na branch do pull request) e diz o que responder em
   * cada conversa, pela chave dela.
   */
  reviewComments?: Array<{ key: string; repository: string; author: string; text: string; path?: string; line?: number; earlier?: string[] }>;
  /** A junção da dev na branch da tarefa parou em conflito: a IA resolve os arquivos, mantendo as duas mudanças. */
  conflicts?: { base: string; files: string[] };
  /**
   * Os critérios de aceite já viraram cenários e testes que ainda falham: a
   * correção cria esses arquivos (se ainda não estão lá) e programa até eles
   * passarem.
   */
  acceptanceTests?: { scenarios: string[]; files: Array<{ repository: string; path: string; content: string }> };
  /** A especificação que a pessoa aprovou antes do "Pode iniciar" (`domain/ai/spec`): o agente a segue e diz quando precisou sair dela. */
  spec?: string;
  /** Um alerta de segurança do Azure que a pessoa pediu para corrigir (`domain/quality/security-alerts`). */
  securityAlert?: { title: string; type: string; severity: string; repository: string; file?: string; line?: number; dependency?: string };
  /**
   * Um teste de tela do Playwright quebrou na pipeline (`domain/quality/screen-test`):
   * o agente conserta o teste (ou diz que a tela quebrou de verdade) e roda só
   * aquele teste neste computador com `run`, quantas vezes precisar.
   */
  screenTest?: {
    file: string;
    title?: string;
    error: string[];
    /** Roda o teste na cópia do repositório: o app monta o comando, a IA só escolhe o repositório. */
    run(repository: string, signal?: AbortSignal): Promise<LocalTestRun>;
  };
}

/**
 * Um pedido curto à IA, sem ferramentas: a resposta é só dado. Cada tipo tem
 * as regras e o formato de resposta dele (`domain/ai/assist`).
 */
export type AssistInput =
  | {
      kind: 'card-messages';
      task: { title: string; summary: string; acceptance: string[] };
      /** As dúvidas que a pré-validação levantou (e talvez já perguntou a quem pediu). */
      questions: string[];
      messages: Array<{ id: number; by: string; at: string; text: string }>;
      model: string;
    }
  | {
      kind: 'stopped-note';
      task: { title: string; summary: string };
      /** O que a branch da tarefa muda (os arquivos e o diff, cortado). */
      files: string[];
      diff: string;
      model: string;
    }
  | {
      kind: 'commit-message';
      task: { title: string; cardId?: number };
      files: string[];
      diff: string;
      model: string;
    }
  | {
      /**
       * "O fio" (`domain/control/thread`): onde a pessoa parou e o próximo passo
       * pequeno (até uns 15 minutos), pelo card, pelo onde parei e pelo que a
       * branch muda. `done` é o passo que ela acabou de fazer, quando há um.
       */
      /** As de hoje: a IA escolhe até três tarefas pelo que a pessoa está fazendo (sessões do VS Code, commits, cards). Nenhum código vai junto. */
      kind: 'today-plan';
      candidates: TodayCandidate[];
      /** "quarta-feira, 16 de dezembro, 09:12". */
      today: string;
      /** Minutos livres até o fim do dia de trabalho, tirando reuniões, quando se sabe. */
      freeMinutes?: number;
      model: string;
    }
  | {
      kind: 'next-step';
      task: { title: string; summary: string; acceptance: string[] };
      stopped?: string;
      done?: string;
      files: string[];
      diff: string;
      model: string;
    }
  | {
      /** "Passagem de bastão": o resumo de uma tarefa para o colega que vai continuar. Só os fatos que o app já tem; nenhum código. */
      kind: 'handoff';
      task: { title: string; summary: string; cardId?: number };
      /** Para quem a tarefa vai. */
      to: string;
      /** O que o app sabe da tarefa, uma frase por fato (onde parou, branch, pull request, Subida, quem pediu, pendências). */
      facts: string[];
      model: string;
    }
  | {
      /** A estimativa pelo histórico: a IA escolhe, entre as candidatas, as de fato parecidas. Nenhum código vai junto. */
      kind: 'estimate';
      task: { title: string; summary: string; type?: string };
      candidates: Array<{ id: string; title: string; type?: string; hours: number }>;
      model: string;
    }
  | {
      /** O roteiro da demo da sprint: o que subiu, quem pediu, a ordem e o que mostrar. Só o que os cards dizem; nenhum código. */
      kind: 'demo-script';
      period: { from: string; to: string };
      items: Array<{ id: string; card?: number; title: string; type?: string; system?: string; who?: string; summary: string; acceptance: string[]; where: 'prod' | 'hml' }>;
      model: string;
    }
  | {
      /** A wiki viva: a página do sistema na wiki, reescrita com o que esta entrega mudou. Nenhum código vai junto. */
      kind: 'wiki-page';
      system: string;
      path: string;
      /** A página como está hoje (vazia quando ainda não existe). */
      page: string;
      task: { title: string; summary: string; acceptance: string[]; cardId?: number; type?: string };
      /** Os assuntos dos commits que levaram a tarefa. */
      commits: string[];
      /** O que o Cérebro sabe do sistema, uma nota por linha. */
      notes: string[];
      model: string;
    }
  | {
      /**
       * O piloto do card (18/12): lê uma mensagem sobre um card que já existe. `follow-up`: quem pediu mandou algo
       * novo (vira critério?); `reply`: respondeu ao aviso de que subiu (ficou ok?); `homolog-fix`: a homologação
       * reprovou (o que deu errado e o plano do conserto). Só o card e a mensagem; nenhum código.
       */
      kind: 'card-pilot';
      purpose: 'follow-up' | 'reply' | 'homolog-fix';
      task: { title: string; summary: string; acceptance: string[] };
      message: { from: string; text: string };
      /** Onde a pré-validação achou que mexer (só caminhos), para o plano do conserto. */
      files?: string[];
      model: string;
    }
  | {
      /** "PR pequeno": um PR grande demais, e como dividi-lo em partes que sobem sozinhas. Só os nomes e o tamanho dos arquivos; nenhum código. */
      kind: 'split-pr';
      task: { title: string; summary: string; acceptance: string[] };
      files: Array<{ repository: string; path: string; lines: number }>;
      limit: number;
      model: string;
    }
  | {
      /**
       * "Peça ao Maestro", quando a regra fixa não entendeu: o pedido e o que a
       * IA precisa para traduzi-lo numa ordem da lista fechada (hoje, os cards
       * abertos com título e os nomes das pipelines). Nenhum código.
       */
      kind: 'command';
      text: string;
      /** Hoje, com o dia da semana e a hora de Brasília, para "sexta às 22h". */
      today: string;
      cards: Array<{ card: number; title: string }>;
      pipelines: string[];
      model: string;
    }
  | {
      /** "Pergunte ao histórico": a pergunta e os fatos que o app achou, para a IA responder só com eles. */
      kind: 'history';
      question: string;
      /** Hoje, para a IA entender "ontem" e "na quinta". */
      today: string;
      facts: Array<{ id: string; at: string; text: string }>;
      model: string;
    }
  | {
      /** A especificação antes do código: o card, o que a pré-validação achou e o Cérebro. Nenhum código. */
      kind: 'spec';
      task: { title: string; summary: string; acceptance: string[]; type?: string };
      systemName: string;
      findings: Array<{ text: string; repository?: string; path?: string }>;
      where: Array<{ text: string; repository?: string; path?: string }>;
      notes: string[];
      /** As regras do time que a revisão aprendeu. */
      rules: string[];
      /** A versão anterior e o que a pessoa pediu para mudar ("Pedir outra versão"). */
      previous?: { changes: string[]; keeps: string[]; done: string[]; files: string[]; steps: string[] };
      asked?: string;
      model: string;
    }
  | {
      /**
       * A esteira confere a tarefa na dev: o que o card pede, o que o agente diz
       * que mudou e o que as páginas da dev devolveram. Nenhum código.
       */
      kind: 'dev-check';
      task: { title: string; acceptance: string[] };
      changed: { summary: string; check: string[] };
      cases: string[];
      pages: Array<{ url: string; status: number; ms: number; title?: string; text: string }>;
      model: string;
    }
  | {
      /** O pré-mortem da Subida: o que sobe, o passado do sistema e o que o app consegue vigiar. Nenhum código. */
      kind: 'premortem';
      tasks: Array<{ title: string; card?: number }>;
      files: Array<{ path: string; lines: number; fixes: number }>;
      incidents: string[];
      returned: string[];
      rules: string[];
      /** Os serviços do Datadog que o app lê. */
      services: string[];
      /** Há alarmes da AWS configurados para a saúde da Subida. */
      alarms: boolean;
      model: string;
    }
  | {
      /** O passo a passo da Subida: a ordem e a duração de cada passo, a partir do que as regras montaram. Nenhum código. */
      kind: 'runbook';
      tasks: Array<{ title: string; repositories: string[]; card?: number }>;
      steps: Array<{ id: string; kind: string; title: string; minutes: number; repository?: string; detail?: string }>;
      /** "repositório:caminho (N linhas)". */
      files: string[];
      model: string;
    }
  | {
      /** A conversa com o Maestro: a pergunta, as últimas mensagens e os fatos do app que podem responder. Nenhum código. */
      kind: 'chat';
      question: string;
      /** Agora, em ISO, para "hoje" e "ontem". */
      today: string;
      /** A tela em que a pessoa está. */
      screen: string;
      recent: Array<{ role: 'me' | 'maestro'; text: string }>;
      facts: Array<{ id: string; text: string }>;
      /** Os nomes dos sistemas, para a IA dizer de qual deles é um fato que a pessoa contou. */
      systems?: string[];
      model: string;
    }
  | {
      /**
       * Fixar uma pergunta na Sala (0.50.0), quando a regra não entendeu: a
       * pergunta e os nomes dos sistemas, para a IA traduzir num filtro da
       * lista fechada (PRs, tarefas, pipelines, erros, Subidas). Nenhum código.
       */
      kind: 'pin-query';
      question: string;
      systems: string[];
      model: string;
    }
  | {
      /** A retrospectiva (0.50.0): os números da sprint em frases, para a IA escrever três perguntas para a conversa. Nenhum código, nenhum nome. */
      kind: 'retro';
      facts: string[];
      model: string;
    }
  | {
      /** O relatório pós-incidente: os fatos que o app já tem do incidente (alarme, causa provável, linha do tempo). Nenhum código. */
      kind: 'postmortem';
      alarm: string;
      facts: string[];
      model: string;
    }
  | {
      /** O script que desfaz um script de banco que sobe: vai só o script (sem segredos) e o caminho dele. */
      kind: 'db-revert';
      path: string;
      script: string;
      model: string;
    }
  | {
      /** Fatiar o card grande: partes menores que sobem sozinhas, e a ordem entre elas. Só o que o card e o Cérebro dizem; nenhum código. */
      kind: 'slice-card';
      task: { title: string; summary: string; acceptance: string[]; type?: string };
      /** O que o Cérebro sabe do sistema, uma nota por linha. */
      notes: string[];
      model: string;
    }
  | {
      /**
       * "Criar card falando": o que a pessoa disse vira um ou mais cards (tipo, título, descrição, critérios e onde
       * fica na árvore). Vai só a fala, os tipos do projeto e os títulos dos cards de cima; nenhum código.
       */
      kind: 'spoken-cards';
      said: string;
      today: string;
      system?: string;
      types: string[];
      parents: Array<{ id: number; type: string; title: string; parentId?: number }>;
      /** O card já escrito de onde a IA parte (uma tarefa, um pedido, uma sessão do VS Code), com os fatos que se sabem. */
      known?: { title: string; summary: string; acceptance: string[]; type?: string; facts: string[] };
      /** Como o time preenche os cards do board: tags, sprints, se usa datas, o esforço e títulos de exemplo. */
      board?: { tags: string[]; iterations: Array<{ path: string; name: string; start?: string; finish?: string; when: 'current' | 'future' }>; dates: boolean; effort?: { label: string; typical: number }; titles: string[] };
      /** Quem pediu e o prazo que o pedido já trazia (a mensagem do Teams, a reunião). */
      requester?: string;
      due?: string;
      /** Quanto as entregas parecidas levaram, em horas (a IA usa como pista, sempre com folga). */
      history?: { low: number; high: number; titles: string[] };
      /** Os tipos de card de tarefa técnica do projeto ("Task"), quando há: só então a IA propõe tarefas de dentro. */
      taskType?: string;
      /** Os prints do pedido (ideia 3), quando o modelo lê imagem: vão como anexo, nunca no texto. */
      images?: Array<{ data: string; mimeType: string }>;
      model: string;
    }
  | {
      /**
       * "Onde mexer" (17/12): os arquivos que a busca achou no repositório do sistema, com algumas linhas de cada, só
       * quando a pessoa deixou a IA ler o código dele. A IA diz quais mudam, por quê, e o risco.
       */
      kind: 'card-code';
      card: { title: string; summary: string; type?: string };
      files: Array<{ repository: string; path: string; lines: string[] }>;
      model: string;
    }
  | {
      /**
       * "Reunião vira cards" (17/12): a transcrição de uma reunião que já terminou. A IA separa o que ficou com a
       * pessoa (quem pediu e o prazo, quando foi dito). Vai só a transcrição, sem segredos.
       */
      kind: 'meeting-cards';
      subject: string;
      /** O nome de quem usa o Maestro, como aparece na transcrição. */
      me: string;
      transcript: string;
      today: string;
      model: string;
    }
  | {
      /**
       * "Reorganizar o board": o panorama dos cards da pessoa, como um PO veria, a descrição melhor dos cards com pouca
       * (só os dela) e um pai para os soltos. Vão os títulos, estados, descrições e a trilha de cima; nenhum código.
       */
      kind: 'reorganize';
      today: string;
      /** Quantos cards abertos a pessoa tem ao todo (a lista abaixo pode ser só parte deles). */
      total?: number;
      cards: Array<{
        id: number;
        type: string;
        state: string;
        title: string;
        summary: string;
        acceptance: string[];
        /** A trilha acima, da raiz ao pai: "Initiative 3001 Pagamentos (de Renata)". Só contexto. */
        path: string[];
        idleDays: number;
        live: boolean;
        /** Pede descrição nova. */
        thin: boolean;
        /** Está solto, e estes são os pais possíveis. */
        parents?: Array<{ id: number; type: string; title: string }>;
        /** O que a pessoa contou deste card numa conversa anterior (a memória do Reorganizar). */
        note?: string;
      }>;
      model: string;
    }
  | {
      /** "Reorganizar o board": o que a pessoa respondeu, por escrito ou falando, a uma pergunta do PO sobre um card. */
      kind: 'reorganize-answer';
      question: string;
      card: { id: number; type: string; state: string; title: string; summary: string };
      /** O que a pessoa contou deste card numa conversa anterior. */
      note?: string;
      /** Os estados para onde o card pode ir, com a categoria. */
      moves: Array<{ name: string; category: string }>;
      said: string;
      model: string;
    }
  | {
      /**
       * AGENTS.md escrito pelo Cérebro: o que o Maestro sabe de um repositório (notas, comando de teste, branches)
       * vira o arquivo curto que diz a qualquer agente como o projeto funciona. Nenhum código vai junto.
       */
      kind: 'agents-md';
      facts: AgentsMdFacts;
      model: string;
    }
  | {
      /** O plano da semana: as regras já sugeriram pessoa e leva; a IA ajusta quem faz e explica. Nenhum código. */
      kind: 'week-plan';
      cards: Array<{ id: number; title: string; type: string; system?: string; areas: string[]; person?: string; clashes: number[]; wave: number }>;
      /** Cada pessoa do time e as pastas em que ela mais mexeu nas últimas semanas. */
      people: Array<{ name: string; areas: string[] }>;
      model: string;
    }
  | {
      /** O primeiro dia de quem chega: o roteiro do dia com os fatos do Cérebro e do time, e qual primeira tarefa. Nenhum código. */
      kind: 'first-day';
      system: string;
      newcomer?: string;
      facts: { howTo: string[]; where: string[]; rules: string[]; careful: string[]; who: string[]; people: Array<{ name: string; areas: string[] }>; repositories: string[] };
      candidates: Array<{ id: number; title: string; type: string }>;
      model: string;
    };

/** "Por que o build quebrou": só o fim do log do passo que falhou, sem segredos, e o que a tarefa pede. Nenhum código vai junto. */
export interface FailureInput {
  pipeline: string;
  branch: string;
  stage?: string;
  step?: string;
  log: string[];
  task?: { title: string; summary: string };
  model: string;
}

/**
 * "Explica pra mim": um commit, um pull request ou uma execução que falhou, para
 * a IA dizer em linguagem simples o que mudou (ou aconteceu) e o impacto. Vai
 * só o diff (ou o fim do log), sem segredos; a IA não usa ferramentas.
 */
export interface ExplainInput {
  kind: 'commit' | 'pull-request' | 'failure';
  /** O assunto do commit, o título do pull request ou o nome da pipeline. */
  title: string;
  /** O resto da mensagem do commit, ou a descrição do pull request. */
  description?: string;
  author?: string;
  repository?: string;
  /** Pull request: de qual branch para qual. Falha: a branch da execução em `source`. */
  source?: string;
  target?: string;
  files: string[];
  diff: string;
  truncated: boolean;
  /** Falha: o passo que quebrou e o fim do log dele. */
  step?: string;
  log?: string[];
  /** A tarefa a que isso pertence, quando se sabe. */
  task?: { title: string; summary: string };
  model: string;
}

/**
 * "Novidades": o que aconteceu desde a última visita, já em frases do app, para
 * a IA resumir e pôr em ordem. Só títulos e estados: nenhum código vai junto.
 */
export interface BriefingInput {
  /** "ontem às 18:00", "há 3 horas". */
  since: string;
  /** A tarefa em que a pessoa está agora, quando há uma. */
  focus?: string;
  items: Array<{ id: string; text: string }>;
  model: string;
}

/** "O card mudou": o que o card dizia antes e o que diz agora, para a IA dizer o que isso muda. */
export interface CardChangeInput {
  task: { title: string; stage: string };
  before: { title: string; summary: string; acceptance: string[] };
  after: { title: string; summary: string; acceptance: string[] };
  model: string;
}

/** O que um commit, ou o que um pull request, muda: para a IA explicar. */
export interface ChangeDiff {
  /** A mensagem inteira do commit (só para commits). */
  message?: string;
  author?: string;
  files: string[];
  diff: string;
  truncated: boolean;
}

/** O que vai para a IA escrever o título e a descrição do pull request de uma tarefa. */
export interface PullRequestTextInput {
  task: { title: string; summary: string; acceptance: string[]; cardId?: number };
  repository: string;
  /** "Desenvolvimento": para onde o pull request vai. */
  environment: string;
  source: string;
  target: string;
  files: string[];
  diff: string;
  model: string;
}


/** O que vai para a IA na revisão do pull request de uma subida. */
export interface ReviewInput {
  task: PrevalidationInput['task'];
  systemName?: string;
  /** "Desenvolvimento", "Homologação": para onde a mudança vai. */
  environment: string;
  /** Cada repositório com a pasta do código que sobe, a branch e o que muda. */
  repositories: Array<{ name: string; path: string; branch: string; target: string; files: string[]; diff: string; truncated: boolean }>;
  notes: SentNote[];
  model: string;
  maxCredits: number;
  /** As regras do revisor de código escritas pela pessoa na tela Agentes. */
  instructions?: string;
}





/** A resposta da IA como chegou: `domain/tasks/organize` a confere antes de qualquer coisa usá-la. */
export interface OrganizeAnswer {
  answer: unknown;
  credits: number;
  model: string;
}

export interface AiService {
  /** A cota da conta (o Copilot: as requisições premium do mês). `null` quando o provedor não diz. */
  quota?(): Promise<ConnectionWatchReading['copilotQuota'] | null>;
  /**
   * Entra no GitHub Copilot; mostra um download, o login no navegador ou um
   * código por `step` quando preciso. `deviceCode` pede o código em vez do
   * navegador (para quando o navegador não consegue voltar para o app).
   */
  signIn(input: { step: StepReporter; signal: AbortSignal; deviceCode?: boolean }): Promise<AiSignIn>;
  /** Uma pergunta minúscula que prova que a IA responde ("Testar IA"). */
  test(): Promise<{ model: string; credits: number }>;
  /** Os modelos que a conta da pessoa pode usar neste provedor, com o que ele diz de cada um (`domain/ai/agent-models`). */
  listModels?(): Promise<AiModelInfo[]>;
  /**
   * Perguntas rápidas de sim ou não (os modelos de decisão do Copilot): até 32
   * perguntas fechadas de uma vez, cada resposta com a chance. `null` quando a
   * conta ainda não tem um modelo de decisão (prévia): aí a conversa de sempre decide.
   */
  decide?(input: DecisionInput, signal: AbortSignal): Promise<DecisionResult | null>;
  /** O juiz da prova dos agentes: a nota de 0 a 10 de uma resposta, por um modelo barato. Sem ferramentas. */
  judge?(input: ProofJudgeInput, model: string, signal: AbortSignal): Promise<{ score: number; why: string; credits: number; model: string }>;
  /** Lê um pedido e diz o que ele é: uma tarefa nova, uma pendência de uma em andamento, ou nem é um pedido. */
  organize(input: OrganizeInput, signal: AbortSignal): Promise<OrganizeAnswer>;
  /** Lê a tarefa comparando com o código dela. `progress` diz o que está lendo agora. */
  prevalidate(input: PrevalidationInput, progress: (text: string) => void, signal: AbortSignal): Promise<PrevalidationAnswer>;
  /** Lê o fim do log de uma execução que falhou e diz, em palavras simples, o que quebrou. Sem ferramentas. */
  explainFailure?(input: FailureInput, signal: AbortSignal): Promise<OrganizeAnswer>;
  /** "Explica pra mim": diz em linguagem simples o que um commit, pull request ou falha muda e o impacto. Sem ferramentas. */
  explainChange?(input: ExplainInput, signal: AbortSignal): Promise<OrganizeAnswer>;
  /** "Novidades": resume o que aconteceu desde a última visita e diz por onde começar. Sem ferramentas. */
  writeBriefing?(input: BriefingInput, signal: AbortSignal): Promise<OrganizeAnswer>;
  /** "O card mudou": diz em uma ou duas frases o que a mudança no texto do card muda para quem faz a tarefa. Sem ferramentas. */
  explainCardChange?(input: CardChangeInput, signal: AbortSignal): Promise<OrganizeAnswer>;
  /** Escreve o título e a descrição do pull request de uma tarefa, a partir dela e do que muda. Sem ferramentas. */
  describePullRequest?(input: PullRequestTextInput, signal: AbortSignal): Promise<OrganizeAnswer>;
  /** Escreve as notas de versão de uma Subida, para quem usa o sistema. Sem ferramentas: a resposta é só dado. */
  writeReleaseNotes?(input: ReleaseNotesInput, signal: AbortSignal): Promise<OrganizeAnswer>;
  /** Os pedidos curtos dos agentes automáticos (comentários do card, "onde parei", mensagem de commit). Sem ferramentas. */
  assist?(input: AssistInput, signal: AbortSignal): Promise<OrganizeAnswer>;
  /** "Validar com IA": segue o cenário da tarefa pelo código, só lendo, e diz se ele acontece. */
  reproduce?(input: ReproduceInput, progress: (text: string) => void, signal: AbortSignal): Promise<ReproduceAnswer>;
  /** "Roteiro de teste": lê a tarefa e o código, só lendo, e escreve os testes manuais para quem não é técnico. */
  writeTestPlan?(input: TestPlanInput, progress: (text: string) => void, signal: AbortSignal): Promise<TestPlanAnswer>;
  /** "Critérios viram testes": lê a tarefa e o código, só lendo, e escreve os cenários e os testes automáticos (que ainda falham). */
  writeAcceptanceTests?(input: AcceptanceInput, progress: (text: string) => void, signal: AbortSignal): Promise<AcceptanceAnswer>;
  /** "Pode iniciar": corrige a tarefa mudando arquivos, só dentro das pastas dadas (as branches da correção). */
  fix?(input: FixInput, progress: (text: string) => void, signal: AbortSignal): Promise<FixAnswer>;
  /** Revisa o que um pull request muda, só lendo, antes de ele juntar. */
  reviewChanges?(input: ReviewInput, progress: (text: string) => void, signal: AbortSignal): Promise<ReviewAnswer>;
  /**
   * "Analisar com o banco": responde uma pergunta consultando os bancos liberados
   * (só lendo, pelas ferramentas de banco) e lendo o código, quando há.
   */
  analyzeData?(input: DataAnalysisInput, progress: (text: string) => void, signal: AbortSignal): Promise<DataAnalysisAnswer & { credits: number; model: string }>;
  /**
   * "Conferir CloudFormation": acha os modelos do CloudFormation (e do SAM) nos
   * repositórios, confere cada um, confere a conexão da AWS e faz o rascunho da
   * subida (change set apagado em seguida, sem criar recurso). Diz se a subida
   * vai funcionar, o que vai falhar e como corrigir.
   */
  checkCloudFormation?(input: CloudCheckInput, progress: (text: string) => void, signal: AbortSignal): Promise<CloudCheckAnswer & { credits: number; model: string; evidence?: CloudEvidence[] }>;
  /** Lê o código de um repositório (só lendo) e diz o que vale o Cérebro saber dele: onde fica cada coisa, regras, armadilhas. */
  studyRepository?(input: StudyInput, progress: (text: string) => void, signal: AbortSignal): Promise<StudyAnswer>;
  signOut(): Promise<void>;
}

/* -------------------------------------------------------------- calendário */

export interface CalendarSignIn {
  /** A conta Microsoft, como o login a diz (em geral um e-mail). */
  account: string;
  method: ConnectionMethod;
  /**
   * O que o login do Microsoft 365 deixa ler: o calendário, as conversas do
   * Teams. Um login só serve aos dois; ausente, tudo o que o serviço oferece.
   */
  reaches?: { calendar: boolean; chats: boolean };
}

/**
 * O calendário do Microsoft 365 da pessoa, só lido. O login usa o aplicativo
 * que a TI da empresa cadastrou (o ID dele é uma variável); o login em si fica
 * guardado pelo serviço, ao lado dos outros segredos, e nunca chega ao motor.
 */
export interface CalendarService {
  /**
   * Entra: abre o login da Microsoft no navegador (mostrado por `step`), ou,
   * com `deviceCode`, mostra um código para digitar no site da Microsoft.
   */
  signIn(input: { step: StepReporter; signal: AbortSignal; deviceCode?: boolean }): Promise<CalendarSignIn>;
  /** As reuniões entre `from` e `to` (horários ISO), como estão agora no calendário. */
  meetings(input: { from: string; to: string; signal?: AbortSignal }): Promise<Meeting[]>;
  /**
   * "Reunião vira cards" (17/12): a transcrição de uma reunião do Teams que
   * já terminou, como texto (quem falou: o que disse), pelo endereço de
   * entrada dela. Pede as permissões OnlineMeetings.Read e
   * OnlineMeetingTranscript.Read.All; sem elas, `{ none: 'permission' }`.
   */
  transcriptOf?(input: { joinUrl: string; signal?: AbortSignal }): Promise<{ text: string } | { none: 'transcript' | 'permission' }>;
  /**
   * Marca um bloco "ocupado" no calendário (o modo foco). Precisa da permissão
   * Calendars.ReadWrite no aplicativo da empresa; sem ela, `m365-no-calendar`.
   */
  blockTime?(input: { start: string; end: string; subject: string; body: string; signal?: AbortSignal }): Promise<{ id: string }>;
  /** Encurta um bloco marcado pelo app (o foco terminou antes). */
  endBlock?(input: { id: string; end: string; signal?: AbortSignal }): Promise<void>;
  /** Esquece o login. */
  signOut(): Promise<void>;
}

/* ----------------------------------------------------------------- Outlook */

/**
 * Os e-mails do Outlook da pessoa, só lidos, pelo Microsoft Graph, com o
 * mesmo login do Microsoft 365 (a permissão delegada Mail.Read). O app nunca
 * manda, move, apaga nem marca um e-mail como lido.
 */
export interface MailService {
  /**
   * Os e-mails que chegaram na Caixa de Entrada depois de `since` (ISO), os
   * mais antigos primeiro, com o que é preciso para saber se são para a
   * pessoa (`toMe`, `mentioned`). Sem Mail.Read: `ConnectError('mail-no-read')`.
   */
  messagesSince(input: { since: string; signal?: AbortSignal }): Promise<MailMessage[]>;
  /** O endereço da própria pessoa: o que ela mesma mandou não é pedido. */
  myAddress?(signal?: AbortSignal): Promise<string | undefined>;
  /** Os bytes de um arquivo anexado a um e-mail (o endereço vem em `MailMessage.files`). */
  fileOf?(input: { url: string; signal?: AbortSignal }): Promise<{ bytes: Uint8Array } | null>;
}

/* ------------------------------------------------------------------ Teams */

/**
 * As conversas do Teams da pessoa, só lidas, pelo Microsoft Graph, com o mesmo
 * aplicativo do Entra ID do calendário (a permissão Chat.Read). O login fica
 * guardado pelo serviço, ao lado dos outros segredos, e nunca chega ao motor.
 */
/** Uma conversa em grupo do Teams: o nome (o tópico, ou os nomes de quem está nela) e quantas pessoas. */
export interface TeamsGroupChat {
  id: string;
  name: string;
  members: number;
  lastMessageAt?: string;
}

export interface TeamsService {
  /** Entra: abre o login da Microsoft no navegador (mostrado por `step`), ou, com `deviceCode`, mostra um código. */
  signIn(input: { step: StepReporter; signal: AbortSignal; deviceCode?: boolean }): Promise<CalendarSignIn>;
  /**
   * As mensagens que outras pessoas escreveram para a pessoa nas conversas
   * individuais (de duas pessoas) depois de `since` (ISO), as mais antigas
   * primeiro. Grupo e reunião ficam de fora (18/12, pedido do João), menos as
   * conversas de `alsoChats` (o grupo de homologação, que traz respostas de teste).
   */
  messagesSince(input: { since: string; signal?: AbortSignal; alsoChats?: readonly string[] }): Promise<TeamsMessage[]>;
  /** "Print vira informação" (17/12): os bytes de uma imagem de uma mensagem (o endereço vem em `TeamsMessage.images`). `null`: não existe mais. */
  imageOf?(input: { url: string; signal?: AbortSignal }): Promise<{ bytes: Uint8Array; type: string } | null>;
  /**
   * Os bytes de um arquivo anexado numa mensagem (17/12), pelo link do OneDrive/SharePoint que veio em
   * `TeamsMessage.files`. Precisa de Files.Read.All no aplicativo da empresa; sem ela (ou sem acesso), falha,
   * e o pedido fica só com o link.
   */
  fileOf?(input: { url: string; signal?: AbortSignal }): Promise<{ bytes: Uint8Array } | null>;
  /**
   * O piloto, ideia 10 (18/12): o que a PRÓPRIA pessoa escreveu numa conversa depois de `since` (as respostas
   * dela ao resumo do "Para aprovar"). Só nesta conversa; as das outras pessoas ficam de fora.
   */
  myMessagesSince?(input: { chatId: string; since: string; signal?: AbortSignal }): Promise<TeamsMessage[]>;
  /**
   * As conversas em grupo da pessoa (sem chat de reunião), para escolher o
   * grupo de homologação. As mais recentes primeiro.
   */
  groupChats?(input?: { signal?: AbortSignal }): Promise<TeamsGroupChat[]>;
  /**
   * Guarda um arquivo no OneDrive da pessoa (pasta "Maestro/Homologação") e
   * cria um link que qualquer pessoa da empresa abre e edita. Pede a permissão
   * Files.ReadWrite; sem ela, `ConnectError('teams-no-send')`.
   */
  shareFile?(input: { name: string; bytes: Uint8Array; signal?: AbortSignal }): Promise<{ itemId: string; name: string; url: string }>;
  /**
   * Manda uma mensagem (HTML) numa conversa, com um arquivo compartilhado
   * junto quando há. Pede a permissão ChatMessage.Send; sem ela,
   * `ConnectError('teams-no-send')`.
   */
  postToChat?(input: {
    chatId: string;
    html: string;
    file?: { id: string; url: string; name: string };
    /** Uma imagem dentro da mensagem (o cartão de entrega): o HTML a mostra com `../hostedContents/1/$value`. */
    image?: { base64: string; type: 'image/png' };
    signal?: AbortSignal;
  }): Promise<{ messageId: string }>;
  /** As reações de uma mensagem, com o nome de quem reagiu quando o Teams diz. */
  reactionsOf?(input: { chatId: string; messageId: string; signal?: AbortSignal }): Promise<PostReaction[]>;
  /** A primeira aba de uma planilha do OneDrive da pessoa, como texto, e quem mudou por último. `null` quando ela sumiu. */
  readSheet?(input: { itemId: string; signal?: AbortSignal }): Promise<{ rows: string[][]; modifiedAt?: string; modifiedBy?: string } | null>;
  /** Esquece o login. */
  signOut(): Promise<void>;
}

/**
 * A IA local, neste computador: os arquivos dos modelos (trazidos pela pessoa,
 * conferidos, guardados numa pasta só deles) e o motor que os roda num
 * processo à parte. Nada do que ela faz sai do computador.
 */
export interface LocalAiService {
  /** O que está neste computador agora, para cada uso. */
  status(): Promise<Record<LocalAiPurpose, LocalAiModel>>;
  /**
   * Deixa a pessoa escolher arquivos (a janela de arquivos do sistema
   * operacional), reconhece cada um pelo conteúdo, confere e guarda os modelos
   * que estão completos. Diz em que ponto está. `null` quando a pessoa não
   * escolheu nada.
   */
  choose(progress: (percent: number) => void, signal: AbortSignal): Promise<LocalAiChoice | null>;
  /** Apaga o modelo guardado para este uso (um arquivo indicado em Administração fica onde está). */
  remove(purpose: LocalAiPurpose): Promise<void>;
  /**
   * Baixa sozinho o modelo deste uso (a cópia conferida no GitHub, ou o
   * huggingface.co), confere e guarda. Diz em que ponto está. Falha com um
   * erro que tem `problem` (LocalAiDownloadProblem).
   */
  download(purpose: LocalAiPurpose, progress: (percent: number) => void, signal: AbortSignal): Promise<void>;
  /** Carrega cada modelo que está lá e o mede, depois para o motor. */
  test(signal: AbortSignal): Promise<Partial<Record<LocalAiPurpose, LocalAiTest>>>;
  /**
   * O quanto cada nota se parece com o texto, pelo sentido (de -1 a 1), pelo
   * modelo de busca. Só contam as notas que já viraram vetores (veja `index`).
   * Vazio quando o modelo de busca não está neste computador.
   */
  meaning(text: string, notes: readonly NoteText[], signal: AbortSignal): Promise<Map<string, number>>;
  /** Transforma em vetores as notas novas ou mudadas, e esquece as que se foram. Lento: para quando o computador está parado. */
  index(notes: readonly NoteText[], signal: AbortSignal): Promise<{ added: number; removed: number }>;
  /**
   * O que o modelo do jardineiro diz sobre duas notas. Os mesmos dois textos são
   * perguntados uma vez, qualquer que seja o modelo: `null` para um par já
   * visto, sem o modelo do jardineiro, ou quando não deu para ler a resposta.
   */
  judgePair(a: NoteText, b: NoteText, signal: AbortSignal): Promise<PairVerdict | null>;
  /** Para agora o processo da IA local: a rodada acabou, e a memória dele volta. */
  release(): void;
}

/** O que o modelo de busca lê de uma nota. */
export interface NoteText {
  id: string;
  text: string;
  paths: readonly string[];
}

/**
 * A voz, neste computador: transforma o que a pessoa diz em texto com o modelo
 * de voz (um dos arquivos da IA local), num processo à parte. O som vem como
 * números na memória e nunca é gravado em lugar nenhum.
 */
export interface VoiceService {
  /** Carrega o modelo de voz antes, quando uma conversa abre: a primeira resposta vem mais rápido. */
  warm(signal: AbortSignal): Promise<void>;
  /** O que a pessoa disse (16.000 amostras por segundo, um canal), como texto; ou por que não deu para ouvir. */
  transcribe(samples: Float32Array, signal: AbortSignal): Promise<Heard>;
  /** "Testar": carrega o modelo e transforma uma frase curta falada em texto, sem o microfone. */
  test(signal: AbortSignal): Promise<LocalAiTest>;
  /** Para agora o processo da voz: a memória dele volta. */
  release(): void;
}

/** Um alarme do CloudWatch, do jeito que a AWS diz. */
export interface CloudWatchAlarm {
  name: string;
  state: 'OK' | 'ALARM' | 'INSUFFICIENT_DATA';
  reason?: string;
  /** Desde quando está neste estado. */
  since?: string;
}

/**
 * A saúde de produção pela AWS: os alarmes do CloudWatch e os erros nos logs,
 * com a mesma entrada na AWS do Bedrock. Só lê.
 */
export interface HealthService {
  /** Se dá para tentar: há uma entrada na AWS que assina pedidos. Não pergunta nada à rede. */
  available(): boolean;
  /** Os alarmes cujos nomes começam com um dos prefixos (todos, sem prefixo). */
  alarms(prefixes: readonly string[]): Promise<CloudWatchAlarm[]>;
  /** Quantos eventos de um grupo de logs batem com o filtro entre dois momentos, com alguns de exemplo. */
  logErrors(input: { group: string; pattern: string; from: string; to: string }): Promise<{ count: number; samples: string[]; more: boolean }>;
  /**
   * O custo por dia, agrupado pelos valores de uma tag de custo, pelo Cost
   * Explorer (GetCostAndUsage). `start` entra e `end` não ("AAAA-MM-DD").
   * Pede ce:GetCostAndUsage; cada pedido custa US$ 0,01 na conta da AWS.
   */
  costs?(input: { tagKey: string; start: string; end: string }): Promise<{ unit: string; results: Array<{ day: string; estimated?: boolean; groups: Array<{ key: string; amount: number }> }> }>;
}

/** O que o agente de dependências atualiza num repositório, e onde. */
export interface DependencyUpdateInput {
  path: string;
  base: string;
  branch: string;
  bumps: DependencyBump[];
  /** O comando de teste da pessoa (TESTES_COMANDO); sem ele, o que o repositório usa. */
  testCommand?: string;
  progress(text: string): void;
  signal?: AbortSignal;
}

export interface DependencyUpdateResult {
  /** `tests-fail-before`: os testes falham sem mudar nada; `no-tests`: não há como testar. Nada foi enviado. */
  problem?: 'tests-fail-before' | 'no-tests';
  applied: DependencyBump[];
  leftOut: Array<DependencyBump & { why: string }>;
  testCommand?: string;
  /** A branch foi enviada (algo passou). */
  pushed: boolean;
}

/**
 * As bibliotecas de um clone: lê os arquivos de dependências, pergunta a
 * versão mais nova a quem publica (npm, NuGet, PyPI, Go) e as falhas
 * conhecidas à base OSV. Só lê.
 */
export interface DependencyService {
  check(input: { path: string; signal?: AbortSignal }): Promise<{ items: Dependency[]; manifests: string[] }>;
}

/* ----------------------------------------------------------------- Datadog */

export interface DatadogSignIn {
  /** O que dizer de quem entrou: o site e, quando o Datadog diz, a organização. */
  account: string;
  method: ConnectionMethod;
  /** Quantas ferramentas de leitura o servidor MCP ofereceu: o que os agentes podem usar. */
  tools: number;
}

/**
 * O Datadog, só lido: a API para a Sala (os monitores e os erros nos logs,
 * números exatos) e o servidor MCP para os agentes investigarem. O login do
 * navegador (ou um token, ou as chaves antigas) fica cifrado e nunca chega à tela.
 */
export interface DatadogService {
  /**
   * Entra: abre o MCP, lista as ferramentas e lê um monitor, para provar que a
   * entrada e o site estão certos. `browser` faz antes o login do Datadog no
   * navegador (mostrado por `step`); `token` troca esse login pelo token
   * guardado. Sem `login`, a entrada que já está guardada.
   */
  signIn(input: { signal: AbortSignal; step?: StepReporter; login?: 'browser' | 'token' }): Promise<DatadogSignIn>;
  /** Os monitores que batem com o filtro (o da tela Manage Monitors), até algumas centenas. */
  monitors(input: { query: string }): Promise<DatadogMonitor[]>;
  /** Quantos logs batem com a consulta entre dois momentos, por serviço. null: sem permissão de ler logs. */
  errorCounts(input: { query: string; from: string; to: string }): Promise<Record<string, number> | null>;
  /** Os logs que batem com a consulta entre dois momentos: quantos (até um limite) e alguns de exemplo. */
  errorLogs(input: { query: string; from: string; to: string }): Promise<{ count: number; samples: string[]; more: boolean }>;
  /** Esquece a sessão do MCP. O token fica guardado até a pessoa apagá-lo em Administração. */
  signOut(): Promise<void>;
}

/**
 * A atualização do próprio app (`domain/app/update`): procura, baixa em
 * segundo plano e instala ao fechar. Só o app instalado tem uma de verdade.
 */
/**
 * Quanto o Maestro consulta: o app de computador conta cada pedido que sai para
 * um serviço de fora (o endereço vira só o nome do serviço) e diz se o
 * computador está na bateria. O motor busca o que foi contado a cada minuto.
 */
export interface UsageMeter {
  /** Os pedidos contados desde a última vez, e esvazia a lista. */
  drain(): UsageEvent[];
  onBattery(): boolean;
}

export interface UpdaterService {
  /**
   * Procura agora; o andamento chega por `onChange`. `auto`: baixa sozinho
   * quando acha. O token de um repositório privado, o próprio atualizador lê
   * do cofre (ATUALIZACOES_TOKEN): o motor nunca vê segredos.
   */
  check(options: { feed: UpdateFeed; auto: boolean }): Promise<void>;
  /** Fecha o app, instala a versão baixada e abre de novo. */
  install(): void;
  /** Como está agora ("unsupported" fora do app instalado no Windows). */
  state(): AppUpdateState;
  onChange(listener: (state: AppUpdateState) => void): () => void;
}

/* ------------------------------------------------------ bancos de dados */

/**
 * Os bancos de dados (MySQL, MariaDB, Aurora, PostgreSQL), só lidos. Cada
 * consulta passa antes pela conferência de SQL só de leitura
 * (`domain/databases/sql-guard`) e roda numa transação só de leitura, com o
 * limite de linhas e de tempo do banco. A senha (ou o login da AWS) é pedida
 * pelo próprio serviço ao cofre: nunca passa pelo motor.
 */
export interface DatabaseService {
  /** Entra, diz a versão, quantas tabelas o usuário vê e se ele pode escrever. */
  /**
   * Com túnel SSH: sem `ssh.hostKey`, aceita o servidor e devolve a impressão
   * digital dele em `sshHostKey` para guardar; com ela, recusa outro servidor
   * (`ssh-host-key`).
   */
  test(input: { database: DatabaseConnection; signal?: AbortSignal }): Promise<{ version: string; tables: number; canWrite: boolean; sshHostKey?: string }>;
  /** Roda uma consulta só de leitura. Lança `DatabaseError` (`refused` quando o SQL não é só de leitura). */
  query(input: { database: DatabaseConnection; sql: string; signal?: AbortSignal }): Promise<QueryResult>;
  /** As tabelas que o usuário vê; `filter` procura no nome. */
  tables(input: { database: DatabaseConnection; filter?: string; signal?: AbortSignal }): Promise<DatabaseTable[]>;
  /** As colunas de uma tabela ("schema.tabela" ou só "tabela"). */
  columns(input: { database: DatabaseConnection; table: string; signal?: AbortSignal }): Promise<DatabaseColumn[]>;
  /** As conexões do DBeaver deste computador (sem as senhas: elas nunca saem do processo principal). */
  readDbeaver(): Promise<DbeaverScan>;
  /** Traz a senha que o DBeaver guardou para uma conexão (e a do túnel SSH, quando há) direto para o cofre do app, com o nome do banco novo. Diz se trouxe a senha do banco. */
  adoptDbeaverPassword(input: { dbeaverId: string; project: string; databaseId: string }): Promise<boolean>;
  /** Apaga a senha guardada de um banco. */
  forgetPassword(databaseId: string): Promise<void>;
}

/**
 * As leituras de "Pôr à prova" do que não é um serviço do motor: o
 * CloudFormation do especialista, as skills dos agentes e o
 * servidor MCP do VS Code. Todas só leem; cada uma responde ou dá erro.
 */
export interface ExtraProbes {
  /** Quem é a conta (STS) e um modelo mínimo validado pela AWS (ValidateTemplate). Não cria nada. */
  cloudformation?(): Promise<{ account: string; region: string }>;
  /** As skills que os agentes receberiam, de todos os repositórios clonados e do Cérebro. */
  skills?(): Promise<{ count: number; repositories: number }>;
  /** O servidor MCP responde como o VS Code pediria (initialize e tools/list), com o token. Desligado: `on: false`. */
  mcp?(): Promise<{ on: false } | { on: true; tools: number; address: string }>;
}

/**
 * Os agentes do VS Code deste computador, pelo Agent Host Protocol
 * (`domain/vscode/agents`). Só lê o estado e responde a um pedido que a pessoa
 * aprovou ou recusou no Maestro; nunca começa trabalho no VS Code.
 */
export interface VsCodeAgentsService {
  /** Liga ao host (o endereço guardado) e chama `onChange` a cada mudança; `null` quando não há endereço. */
  watch(onChange: (reading: VsCodeAgentsReading | null) => void): void;
  /** Liga de novo: o endereço mudou, ou a pessoa pediu. */
  refresh(): Promise<void>;
  /** Aprova ou recusa um pedido do agente. false: o pedido já não está esperando. */
  answer(input: { session: string; chat: string; turnId: string; toolCallId: string; approve: boolean }): Promise<boolean>;
  stop(): Promise<void>;
}

/**
 * As sessões do GitHub Copilot que a pessoa abriu no VS Code (chat, modo agente,
 * janela de agentes) e no Copilot CLI, lidas dos arquivos que o VS Code guarda
 * neste computador (`domain/vscode/sessions`). Só leitura.
 */
export interface CodeSessionsService {
  /** As sessões usadas desde `since`, as mais novas primeiro, e onde o Maestro procurou. */
  scan(input: { since: string; max: number }): Promise<{ sessions: CodeSession[]; places: Array<{ app: string; found: number }> }>;
}

/**
 * A esteira abre a dev para conferir a tarefa: um GET sem login, só lendo.
 * `status` 0: não respondeu (fora do ar, nome errado, tempo esgotado).
 */
export interface WebLookService {
  look(input: { url: string; signal?: AbortSignal }): Promise<{ status: number; ms: number; title?: string; text: string }>;
}

export interface Services {
  /** Abrir a dev para a esteira conferir a tarefa (só leitura). */
  web?: WebLookService;
  /** Leituras extras de "Pôr à prova" (só o app de computador). */
  probes?: ExtraProbes;
  /** Os bancos de dados, só lidos, para os agentes analisarem. */
  databases?: DatabaseService;
  /** As bibliotecas de cada clone: as velhas e as com falha conhecida. */
  dependencies?: DependencyService;
  /** Os alarmes e os logs da AWS, para a saúde de produção depois da Subida. */
  health?: HealthService;
  azure?: AzureService;
  repos?: ReposService;
  /** O GitHub Copilot. */
  ai?: AiService;
  /** A entrada na AWS (a conexão de id `bedrock`): a saúde de produção, os custos, o CloudFormation. Não é IA. */
  aws?: AwsAccountService;
  calendar?: CalendarService;
  /** As conversas do Teams, para os pedidos chegarem sozinhos. */
  teams?: TeamsService;
  /** Os e-mails do Outlook, só lidos, pelo mesmo login do Microsoft 365 (18/12). */
  mail?: MailService;
  /** O Datadog: a saúde dos serviços, os monitores em alerta e, para os agentes, o MCP. */
  datadog?: DatadogService;
  /** Os agentes do VS Code deste computador (Agent Host Protocol). */
  vscodeAgents?: VsCodeAgentsService;
  /** As sessões do Copilot no VS Code e no Copilot CLI, lidas do disco (só leitura). */
  codeSessions?: CodeSessionsService;
  localAi?: LocalAiService;
  voice?: VoiceService;
  /** A atualização do próprio app. */
  updater?: UpdaterService;
  /** Quantos pedidos o app faz a cada serviço (só o app de computador conta). */
  usage?: UsageMeter;
  /** Os prints guardados na pasta do app (os que vieram no Teams), para mostrar, mandar à IA e anexar ao card. */
  images?: ImageStore;
}

/**
 * Os prints dos pedidos, na pasta do próprio app (`platform/images`): só PNG,
 * JPEG, GIF e WebP, de até alguns megabytes. Apagados quando nada mais se
 * refere a eles.
 */
export interface ImageStore {
  /** Guarda e devolve o print como os pedidos o guardam. `null`: não é uma imagem que o app aceita. */
  save(input: { bytes: Uint8Array; type: string }): Promise<CapturedImage | null>;
  /** Os bytes de um print (ou anexo) guardado (para a IA e para o anexo do card). */
  read(src: string): Promise<{ bytes: Uint8Array; type: string } | null>;
  /**
   * Guarda um anexo que não é print (17/12): PDF, planilha, log... só das extensões que o app aceita
   * (`FILE_TYPES`), até `FILE_BYTES_MAX`. `null`: não é um arquivo que o app guarda.
   */
  saveFile?(input: { bytes: Uint8Array; type: string; name: string }): Promise<AttachedFile | null>;
}

export type { PrevalidationInput, PrevalidationAnswer };

export type { ReproduceAnswer, FixAnswer, TestPlanAnswer };

export type { ReleaseNotesInput };

export type { RememberIdea };

export type { OrganizeInput };

export type { AzureCard, CardFieldChange, CardState, CardStatus, CardTarget, CardTypeInfo };

export type { ReviewAnswer };

export type { AzureDiscovery, AzureRepository, FoundRepository };
export type { SentNote };
