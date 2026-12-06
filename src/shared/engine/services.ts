import type { PairVerdict } from '../rules/brain-ai';
import type { SimilarTask } from '../rules/brain-search';
import type {
  AzureProject,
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
  NoteKind,
  PrevalidationProblem,
  QuestionKind,
  StageRunState,
  TaskStage,
} from '../domain';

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

/** O card mudou no Azure desde que foi lido, então a mudança não foi feita: leia de novo antes. */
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

/** Um repositório no Azure, com os endereços para onde os clones dele apontam. */
export interface AzureRepository {
  id: string;
  name: string;
  project: string;
  remoteUrl: string;
  sshUrl?: string;
  /** "main", sem "refs/heads/". */
  defaultBranch?: string;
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
}

export interface SchedulerRunState {
  state: 'waiting' | 'succeeded' | 'failed' | 'canceled';
  tags: string[];
  url: string;
}

export interface AzureDiscovery {
  projects: AzureProject[];
  repositories: AzureRepository[];
}

/** Um card atribuído à pessoa, como está agora no Azure DevOps. */
export interface AzureCard {
  id: number;
  /** Sobe a cada mudança: um card cuja revisão não mudou não foi mudado. */
  rev: number;
  project: string;
  /** A área em que ele está classificado, como "Pagamentos\\Squad Boletos". */
  area: string;
  type: string;
  title: string;
  /** Do jeito que o Azure guarda: HTML. */
  description: string;
  acceptance: string;
  state: string;
  /** Em que ponto da vida do card está o estado, igual em todo processo (Agile, Scrum, CMMI, um da própria empresa). */
  category: CardCategory;
  priority?: number;
  /** "2026-11-27", quando o card tem data. */
  dueOn?: string;
  /** A página do card no Azure DevOps. */
  url: string;
  changedAt: string;
}

/** Uma mudança nos campos de um card, do jeito que o Azure DevOps aceita (JSON Patch). */
export interface CardFieldChange {
  op: 'add';
  path: string;
  value: string | number;
}

/** Um estado de um tipo de card, com o ponto da vida do card em que ele fica. */
export interface CardState {
  name: string;
  category: CardCategory;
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
}

/** Para onde vai um card novo no quadro de um time: o tipo que o backlog dele usa, e a área. */
export interface CardTarget {
  type: string;
  areaPath: string;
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
  /** Entra do jeito que as variáveis dizem: o login da Microsoft da pessoa (com `deviceCode`, por um código), o Azure CLI ou o token pessoal. */
  signIn(input: { org: string; tenantId?: string; step: StepReporter; signal: AbortSignal; deviceCode?: boolean }): Promise<AzureSignIn>;
  /** Os projetos, quadros, repositórios e pipelines que a pessoa vê. */
  discover(org: string): Promise<AzureDiscovery>;
  /** Uma chamada barata que prova que a conexão ainda funciona. */
  check(org: string): Promise<void>;
  /** Os cards atribuídos à pessoa nestes projetos, mudados nos últimos 90 dias. Só leitura. */
  myCards(org: string, projects: string[], signal?: AbortSignal): Promise<AzureCard[]>;
  /** Um card, pelo número: para ligar uma tarefa a um card que já existe. */
  card(org: string, id: number): Promise<AzureCard>;
  /** Para onde vai um card do quadro de um time: lido das configurações do time, guardado depois da primeira vez. */
  cardTarget(org: string, project: string, team: string): Promise<CardTarget>;
  /**
   * Cria um card. Com `validateOnly`, só pergunta ao Azure se ele aceitaria.
   * Uma criação nunca é enviada duas vezes: uma que pode ter acontecido é
   * procurada com `findCreated`.
   */
  createCard(org: string, project: string, type: string, fields: CardFieldChange[], options?: { validateOnly?: boolean }): Promise<CreatedCard>;
  /** Os cards que a pessoa criou desde ontem com este título: para achar um cuja criação foi interrompida. */
  findCreated(org: string, project: string, title: string): Promise<number[]>;
  /** Os estados de um tipo de card, na ordem do Azure: o primeiro "em andamento" é para onde vai um card começado. */
  statesOf(org: string, project: string, type: string): Promise<CardState[]>;
  /** O card como está neste momento. */
  cardNow(org: string, id: number): Promise<CardNow>;
  /**
   * Muda o card da própria pessoa, só se ele ainda estiver na revisão `rev`
   * (senão, `CardChangedError`). Nunca enviado duas vezes: uma mudança que pode
   * ter acontecido é conferida com `cardNow`. Um não das regras do Azure é um
   * `CardRefusedError`.
   */
  changeCard(org: string, id: number, changes: CardFieldChange[], rev: number): Promise<CardNow>;
  /** Os últimos comentários de um card, os mais recentes primeiro. */
  comments(org: string, project: string, id: number): Promise<CardComment[]>;
  /** Escreve um comentário num card, ou muda um que o app escreveu (`commentId`). Devolve o número dele. */
  saveComment(org: string, project: string, id: number, text: string, commentId?: number): Promise<number>;
  /**
   * Abre um pull request de `source` para `target` num repositório, ligado ao
   * card (`workItemId`). Um que já está aberto para as mesmas branches é só
   * devolvido: nunca dois.
   */
  createPullRequest?(
    org: string,
    project: string,
    repository: string,
    input: { source: string; target: string; title: string; description: string; workItemId?: number; workItemIds?: number[]; autoComplete?: boolean; reviewers?: string[] },
  ): Promise<{ id: number; url: string }>;
  /**
   * Quem costuma revisar neste repositório: os revisores (pessoas, não grupos)
   * dos últimos pull requests juntados, os mais frequentes primeiro, sem a
   * própria pessoa.
   */
  usualReviewers?(org: string, project: string, repository: string, signal?: AbortSignal): Promise<Array<{ id: string; name: string }>>;
  /** As branches de um repositório, sem "refs/heads/". */
  branches?(org: string, project: string, repository: string): Promise<string[]>;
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
    input: { text: string; status: 'active' | 'closed' | 'wontFix'; threadId?: number },
  ): Promise<number>;
  /** As pipelines de um projeto e o repositório de cada uma. */
  pipelines?(org: string, project: string, signal?: AbortSignal): Promise<AzurePipeline[]>;
  /** Os stages de uma pipeline YAML, como a definição dela os diz para esta branch. */
  pipelineStages?(org: string, project: string, pipelineId: number, branch: string): Promise<Array<{ name: string; displayName?: string }>>;
  /** Roda uma pipeline numa branch (num commit exato dela, com `commit`), pulando os stages indicados. */
  runPipeline?(org: string, project: string, pipelineId: number, input: { branch: string; stagesToSkip: string[]; commit?: string }): Promise<{ id: number; url: string }>;
  /** Como está uma execução, stage por stage. */
  pipelineRun?(org: string, project: string, runId: number): Promise<AzureRunState>;
  /** Os pull requests ativos, de outras pessoas, em que quem está conectado é revisor. */
  reviewRequests?(org: string, projects: string[], signal?: AbortSignal): Promise<Array<Omit<ReviewRequest, 'id' | 'ai'>>>;
  /** O passo que falhou numa execução e o fim do log dele; null quando o Azure não diz qual foi. */
  runFailureLog?(org: string, project: string, runId: number): Promise<{ stage?: string; step: string; lines: string[] } | null>;
  signOut(): Promise<void>;
}

/* ------------------------------------------------------------ repositórios */

/** Um clone achado neste computador. */
export interface FoundRepository {
  path: string;
  /** O endereço para onde o "origin" dele aponta. */
  remoteUrl: string;
  branch?: string;
  /** Quando veio código do servidor pela última vez. */
  fetchedAt?: string;
}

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
export interface LocalTestRun {
  status: 'passed' | 'failed' | 'not-run';
  command?: string;
  /** Por que não rodou: a branch não está aberta no clone, ou o repositório não diz como testar. */
  reason?: 'not-checked-out' | 'no-command' | 'timeout';
  /** O fim do que os testes escreveram. */
  output?: string[];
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
  reviewCheckout?(input: { path: string; source: string; target: string; signal?: AbortSignal; local?: boolean }): Promise<ReviewCheckout>;
  /**
   * Roda os testes do repositório no clone da pessoa, só com a branch da
   * tarefa aberta nele (é ali que as dependências estão). O comando é o da
   * pessoa (`command`) ou o que o repositório usa (npm test, dotnet test...).
   */
  runTests?(input: { path: string; branch: string; command?: string; signal?: AbortSignal }): Promise<LocalTestRun>;
  /**
   * O trabalho na branch, só olhando este computador (nada vai à rede): os
   * arquivos que ela muda sobre a base e o que ainda não foi enviado
   * (arquivos sem commit e commits que o servidor não tem).
   */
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
  /** Compara a branch com a base como está no servidor: quantos commits faltam e o que daria conflito. Não muda nada. */
  branchFreshness?(input: { path: string; branch: string; base: string; signal?: AbortSignal }): Promise<{ behind: number; conflicts: string[] }>;
  /**
   * Junta a base na branch, só neste computador (nada é enviado). Com a branch
   * aberta e arquivos mudados, ou com conflito, não muda nada e diz por quê.
   */
  updateBranch?(input: { path: string; branch: string; base: string; signal?: AbortSignal }): Promise<{ result: 'merged' | 'up-to-date' | 'conflict' | 'dirty'; conflicts: string[] }>;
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
  /** O login do GitHub; no Bedrock, a conta e o papel da AWS. */
  account: string;
  method: ConnectionMethod;
  /** "Business", "Enterprise"… quando o serviço diz. */
  plan?: string;
  /** O que mostrar no cartão, quando não é um plano: no Bedrock, o modelo e a região. */
  detail?: string;
}

/**
 * Algo que a IA diz que vale lembrar para os próximos pedidos: um fato que uma
 * mensagem trouxe, ou algo não óbvio que ela achou no código. É só uma ideia: o
 * juiz decide o que o Cérebro guarda, se é que guarda algo.
 */
export interface RememberIdea {
  kind: NoteKind;
  text: string;
  /** Para algo achado no código: o repositório, e o arquivo ou a pasta. */
  repository?: string;
  path?: string;
}

/** Uma nota do Cérebro, do jeito que vai para a IA: com o que ela é e de onde veio. */
export interface SentNote {
  id: string;
  text: string;
  /** "onde fica · você ensinou", "como funciona · dito por Marina, não confirmado". */
  label?: string;
  /** Parte do resumo do sistema, que vai com todo pedido dele. */
  summary?: boolean;
}

/** O que vai para a IA numa pré-validação. Nada mais sai do computador. */
export interface PrevalidationInput {
  task: {
    title: string;
    summary: string;
    acceptance: string[];
    requestedBy?: string;
    /** Pendências pedidas depois, nas palavras em que chegaram. */
    followUps: string[];
  };
  systemName?: string;
  /** O código que ela pode ler; o primeiro é onde ela começa. */
  repositories: Array<{ name: string; path: string; branch?: string }>;
  /** Do Cérebro: o resumo do sistema (`summary`), depois o que combina com este pedido. */
  notes: SentNote[];
  /** Tarefas terminadas parecidas com esta. */
  similar?: SimilarTask[];
  /** Pede o que vale lembrar, quando o Cérebro aprende sozinho. */
  remember: boolean;
  /** "auto" deixa o serviço escolher. */
  model: string;
  maxCredits: number;
}

export interface PrevalidationAnswer {
  understanding: string;
  size: 'small' | 'medium' | 'large';
  sizeWhy: string;
  confidence: 'low' | 'medium' | 'high';
  findings: Array<{ section: FindingSection; text: string; repository?: string; path?: string }>;
  /** As notas que ela diz que usou. */
  usedNoteIds: string[];
  /** O que ela achou que vale lembrar, no máximo umas poucas coisas. */
  remember: RememberIdea[];
  /** Num card vago: os critérios de aceite e os passos de teste que ela sugere. Vazios num card bem escrito. */
  acceptance?: string[];
  testSteps?: string[];
  credits: number;
  model: string;
}

/** O que a pré-validação já achou, para o agente seguinte não começar do zero. */
export interface PriorReading {
  understanding?: string;
  findings: Array<{ section: FindingSection; text: string; repository?: string; path?: string }>;
}

export interface ReproduceInput extends Omit<PrevalidationInput, 'remember' | 'similar'> {
  prevalidation?: PriorReading;
}

export interface ReproduceAnswer {
  verdict: 'reproduced' | 'not-reproduced' | 'unclear';
  explanation: string;
  steps: string[];
  where: Array<{ repository?: string; path?: string; line?: number; text: string }>;
  credits: number;
  model: string;
}

export interface FixInput extends Omit<PrevalidationInput, 'remember' | 'similar'> {
  prevalidation?: PriorReading;
  reproduction?: { verdict: string; explanation: string; where: Array<{ repository?: string; path?: string; text: string }> };
  /** A pipeline da tarefa quebrou: o passo, o que a IA entendeu e o fim do log. A correção começa por aí. */
  buildFailure?: { pipeline: string; step?: string; summary?: string; log: string[] };
}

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

/** O que vai para a IA nas notas de versão de uma Subida: as tarefas e os assuntos dos commits, sem código. */
export interface ReleaseNotesInput {
  name: string;
  tasks: Array<{ cardId: number | null; title: string; summary: string; acceptance: string[]; system: string | null; commits: string[] }>;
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
}

export interface ReviewAnswer {
  verdict: 'approve' | 'attention' | 'blocking';
  summary: string;
  findings: Array<{ severity: 'blocker' | 'warning' | 'suggestion'; text: string; repository?: string; path?: string; line?: number }>;
  credits: number;
  model: string;
}

export interface FixAnswer {
  summary: string;
  /** O que a pessoa deve conferir antes de aprovar. */
  check: string[];
  credits: number;
  model: string;
}

/**
 * O que vai para a IA para transformar um pedido em tarefa. Nada mais sai do
 * computador: nenhum código, nenhum print, nenhum outro pedido.
 */
export interface OrganizeInput {
  /** O pedido nas palavras em que chegou; quem disse cada linha está nele. */
  request: { text: string; from?: string; receivedAt: string; systemId?: string };
  /** Hoje, para "sexta" ou "amanhã" poderem virar uma data. */
  today: { date: string; weekday: string };
  /** Os sistemas em que a pessoa trabalha, para dizer de qual deles se trata. */
  systems: Array<{ id: string; name: string; repositories: string[] }>;
  /** Tarefas em andamento, para que uma mensagem sobre uma delas vire pendência dela. */
  openTasks: Array<{ id: string; title: string; requestedBy?: string; systemId?: string }>;
  /** Do Cérebro: o que combina com este pedido. */
  notes: SentNote[];
  /** Pede os fatos de trabalho que a mensagem traz e que vale lembrar, quando a pessoa permite. */
  remember: boolean;
  /** "auto" deixa o serviço escolher. */
  model: string;
}

/**
 * Uma resposta da Conversa, para a IA dizer o que ela muda. A resposta vai sem
 * os nomes das reuniões de hoje e sem nada que pareça um segredo; ela foi
 * falada, então pode ter uma ou duas palavras erradas.
 */
export interface ConversationInput {
  today: { date: string; weekday: string };
  question: { kind: QuestionKind; text: string; taskId: string | null };
  answer: string;
  /** O que as regras já fizeram com ela, em palavras: para não ser feito duas vezes. */
  done: string[];
  /** O que a IA entendeu antes na mesma Conversa (no máximo cinco). */
  earlier: string[];
  /** No máximo trinta: a tarefa atual vem primeiro. */
  openTasks: Array<{
    id: string;
    title: string;
    stage: TaskStage;
    cardId: number | null;
    requestedBy: string | null;
    systemId: string | null;
    current: boolean;
    dueOn: string | null;
    /** A descrição, curta: o Product Owner vê o que ainda falta. */
    summary: string;
    acceptance: string[];
  }>;
  /** No máximo vinte pendências abertas. */
  pending: Array<{ id: string; taskId: string; text: string }>;
  systems: Array<{ id: string; name: string }>;
  model: string;
}

/** A resposta da IA como chegou: `rules/organize` a confere antes de qualquer coisa usá-la. */
export interface OrganizeAnswer {
  answer: unknown;
  credits: number;
  model: string;
}

export interface AiService {
  /**
   * Entra no GitHub Copilot; mostra um download, o login no navegador ou um
   * código por `step` quando preciso. `deviceCode` pede o código em vez do
   * navegador (para quando o navegador não consegue voltar para o app).
   */
  signIn(input: { step: StepReporter; signal: AbortSignal; deviceCode?: boolean }): Promise<AiSignIn>;
  /** Uma pergunta minúscula que prova que a IA responde ("Testar IA"). */
  test(): Promise<{ model: string; credits: number }>;
  /** Lê um pedido e diz o que ele é: uma tarefa nova, uma pendência de uma em andamento, ou nem é um pedido. */
  organize(input: OrganizeInput, signal: AbortSignal): Promise<OrganizeAnswer>;
  /** Lê a tarefa comparando com o código dela. `progress` diz o que está lendo agora. */
  prevalidate(input: PrevalidationInput, progress: (text: string) => void, signal: AbortSignal): Promise<PrevalidationAnswer>;
  /** Lê uma resposta da Conversa e diz o que ela muda, de uma lista fechada. Sem ferramentas: a resposta é só dado. */
  interpretAnswer?(input: ConversationInput, signal: AbortSignal): Promise<OrganizeAnswer>;
  /** Lê o fim do log de uma execução que falhou e diz, em palavras simples, o que quebrou. Sem ferramentas. */
  explainFailure?(input: FailureInput, signal: AbortSignal): Promise<OrganizeAnswer>;
  /** Escreve o título e a descrição do pull request de uma tarefa, a partir dela e do que muda. Sem ferramentas. */
  describePullRequest?(input: PullRequestTextInput, signal: AbortSignal): Promise<OrganizeAnswer>;
  /** Escreve as notas de versão de uma Subida, para quem usa o sistema. Sem ferramentas: a resposta é só dado. */
  writeReleaseNotes?(input: ReleaseNotesInput, signal: AbortSignal): Promise<OrganizeAnswer>;
  /** "Validar com IA": segue o cenário da tarefa pelo código, só lendo, e diz se ele acontece. */
  reproduce?(input: ReproduceInput, progress: (text: string) => void, signal: AbortSignal): Promise<ReproduceAnswer>;
  /** "Pode iniciar": corrige a tarefa mudando arquivos, só dentro das pastas dadas (as branches da correção). */
  fix?(input: FixInput, progress: (text: string) => void, signal: AbortSignal): Promise<FixAnswer>;
  /** Revisa o que um pull request muda, só lendo, antes de ele juntar. */
  reviewChanges?(input: ReviewInput, progress: (text: string) => void, signal: AbortSignal): Promise<ReviewAnswer>;
  signOut(): Promise<void>;
}

/* -------------------------------------------------------------- calendário */

export interface CalendarSignIn {
  /** A conta Microsoft, como o login a diz (em geral um e-mail). */
  account: string;
  method: ConnectionMethod;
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
}

export interface Services {
  /** Os alarmes e os logs da AWS, para a saúde de produção depois da Subida. */
  health?: HealthService;
  azure?: AzureService;
  repos?: ReposService;
  /** O GitHub Copilot. */
  ai?: AiService;
  /** O Claude no AWS Bedrock: faz o mesmo que o Copilot, pela conta da AWS da empresa. */
  bedrock?: AiService;
  calendar?: CalendarService;
  localAi?: LocalAiService;
  voice?: VoiceService;
}
