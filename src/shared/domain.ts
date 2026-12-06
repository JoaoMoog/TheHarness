/**
 * As palavras sobre as quais o app inteiro é construído. Telas, regras e (mais
 * tarde) o motor compartilham estes tipos, então uma mudança aqui é uma mudança
 * em todo lugar ao mesmo tempo.
 */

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
  /** Se a IA pode ler o código deste sistema. Desligado até a pessoa permitir: o contrato de um cliente pode proibir. */
  aiAllowed: boolean;
}

/* ----------------------------------------------------------------- tarefas */

export type TaskStage = 'todo' | 'doing' | 'homologation' | 'ready' | 'done';

export const TASK_STAGE_ORDER: readonly TaskStage[] = [
  'todo',
  'doing',
  'homologation',
  'ready',
  'done',
];

export type ReviewStatus = 'none' | 'approved' | 'outdated' | 'changes-requested';

/** Os testes de um repositório da tarefa, rodados neste computador antes do pull request. */
export interface TaskReviewTests {
  repository: string;
  status: 'passed' | 'failed' | 'not-run';
  command?: string;
  reason?: 'not-checked-out' | 'no-command' | 'timeout';
  output?: string[];
}

/**
 * A revisão antes do pull request: a IA lê o que a branch muda sobre a de
 * desenvolvimento, e os testes rodam neste computador. Aprovada quando a IA
 * não achou nada que segure e nenhum teste falhou.
 */
export interface TaskReview {
  status: ReviewStatus;
  at?: string;
  summary?: string;
  findings?: Array<{ severity: 'blocker' | 'warning' | 'suggestion'; text: string; repository?: string; path?: string; line?: number }>;
  tests?: TaskReviewTests[];
  credits?: number;
  model?: string;
}

export type PromotionStatus =
  | 'not-started'
  | 'scheduled'
  /** O pull request está aberto, sem juntar sozinho: a IA está revisando a mudança antes. */
  | 'reviewing'
  /** A revisão da IA achou algo que segura a subida: a pessoa corrige e pede de novo, ou sobe mesmo assim. */
  | 'review-blocked'
  | 'pr-open'
  | 'waiting-pipeline'
  | 'pipeline-running'
  | 'pipeline-failed'
  | 'live';

/** O que a revisão da IA diz da mudança, no todo. */
export type AiReviewVerdict = 'approve' | 'attention' | 'blocking';
export type AiReviewSeverity = 'blocker' | 'warning' | 'suggestion';

export interface AiReviewFinding {
  severity: AiReviewSeverity;
  text: string;
  repository?: string;
  path?: string;
  line?: number;
}

/**
 * A revisão que a IA faz do pull request de uma subida, antes de ele juntar.
 * O resultado vai como comentário no pull request do Azure DevOps e fica aqui
 * para a tela.
 */
export interface PromotionReview {
  /** Uma revisão mais nova substitui esta. */
  runId: string;
  status: 'running' | 'done' | 'failed';
  startedAt: string;
  finishedAt?: string;
  /** O que a IA está lendo agora. */
  progress?: string;
  verdict?: AiReviewVerdict;
  summary?: string;
  findings: AiReviewFinding[];
  /** Os arquivos que mudaram, por repositório. */
  changedFiles?: number;
  credits?: number;
  model?: string;
  problem?: FixProblem;
  /** O que o Git, o Azure ou a IA disseram, quando não deu. */
  detail?: string;
  /** Os comentários escritos no Azure, um por pull request. */
  threads?: Array<{ repository: string; pullRequestId: number; threadId: number }>;
  /** A pessoa mandou subir mesmo com o que a revisão achou. */
  overriddenAt?: string;
}

export type ClientValidation = 'not-sent' | 'waiting' | 'approved' | 'rejected';

export interface TaskRepository {
  repositoryId: string;
  branch: string;
  /** Gravadas no computador, mas ainda não enviadas ao servidor. */
  unsentChanges: number;
  changedFiles: number;
  /** O quanto a branch está atrás da de desenvolvimento, e se juntar as duas daria conflito. */
  freshness?: BranchFreshness;
}

/** A branch da tarefa comparada com a de desenvolvimento como está no servidor. */
export interface BranchFreshness {
  checkedAt: string;
  /** A branch com que foi comparada (a de desenvolvimento do repositório). */
  base: string;
  /** Quantos commits da base a branch ainda não tem. */
  behind: number;
  /** Os arquivos que dariam conflito ao juntar a base na branch. */
  conflicts: string[];
}

export interface Promotion {
  status: PromotionStatus;
  /** Data e hora ISO, presente quando a pessoa marcou um horário para ela. */
  scheduledFor?: string;
  pullRequestId?: number;
  updatedAt?: string;
  /** Os pull requests desta subida, um por repositório da tarefa. */
  pullRequests?: Array<{ repository: string; id: number; url: string; done?: boolean }>;
  /** As execuções de pipeline que esta subida começou, uma por repositório. */
  runIds?: string[];
  /** O que deu errado, nas palavras do Azure, para a tela e o diagnóstico. */
  problem?: string;
  /** A revisão da IA do pull request desta subida. */
  aiReview?: PromotionReview;
}

export type DocumentKind = 'test-script' | 'client-message' | 'database-package';

export interface TaskDocument {
  id: string;
  kind: DocumentKind;
  title: string;
  updatedAt: string;
}

export interface HistoryEntry {
  at: string;
  text: string;
}

export interface Task {
  id: string;
  /** O número do card no Azure Boards. Ausente enquanto a tarefa só existe neste computador. */
  cardId?: number;
  title: string;
  /** Ausente quando a pessoa não disse a qual sistema ela pertence. */
  systemId?: string;
  /** Quem pediu, quando isso foi anotado. */
  requestedBy?: string;
  /** A descrição em linguagem simples, como está escrita no card. */
  summary: string;
  acceptance: string[];
  /** 1 é a mais urgente. */
  priority: 1 | 2 | 3;
  /** Data ISO (sem hora). */
  dueOn?: string;
  stage: TaskStage;
  /**
   * Onde a pessoa parou. `cardHeld`: dito numa Conversa ainda aberta, o comentário
   * dele no card espera a Conversa terminar (assim o "Desfazer" é exato).
   */
  stoppedAt?: { note: string; at: string; cardHeld?: true };
  lastActivityAt: string;
  repositories: TaskRepository[];
  review: TaskReview;
  promotions: Record<EnvironmentId, Promotion>;
  clientValidation: ClientValidation;
  clientValidationSince?: string;
  /** Mudanças que pertencem à tarefa de outra pessoa e acabaram nesta branch. */
  mixedChanges?: { count: number; author: string };
  documents: TaskDocument[];
  history: HistoryEntry[];
  /** O card no Azure, como foi lido da última vez. Presente quando a tarefa segue um card. */
  card?: CardInfo;
  /**
   * Um card sendo criado para a tarefa: anotado antes de pedir ao Azure, para
   * que uma criação interrompida (o app fechou, a rede caiu) seja procurada e
   * ligada, nunca feita duas vezes.
   */
  cardCreation?: { startedAt: string; project: string; title: string };
  /** O que a IA achou quando leu o pedido comparando com o código. */
  prevalidation?: Prevalidation;
  /** "Validar com IA": o cenário seguido pelo código. */
  reproduction?: Reproduction;
  /** "Pode iniciar": a correção numa branch própria e o pull request dela. */
  fix?: FixWork;
  /** O de acordo para produção: do cliente (pelo Teams) ou uma autorização do dev, com a evidência. */
  consent?: ReleaseConsent;
  /** O pedido de onde a tarefa veio, e como ela foi feita. Ausente nas tarefas anteriores à 0.5.0 e nos cards. */
  origin?: TaskOrigin;
  /** O que ainda precisa chegar ao card da tarefa no Azure, e o que já chegou. */
  board?: CardSync;
}

/* ------------------------------------------------------------------ agora */

/** Como uma tarefa virou aquela em que a pessoa está: um clique, ou a branch em que ela fez checkout. */
export type FocusHow = 'click' | 'branch';

/**
 * A única tarefa em que a pessoa está. Nada é cronometrado: isto só diz o que a
 * pessoa está fazendo, para o app (e o card) acompanharem sem um clique.
 */
export interface Focus {
  taskId: string;
  /** Quando ela passou a ser a atual. */
  since: string;
  how: FocusHow;
}

/**
 * O que o app escreve no card da própria pessoa, anotado antes de ser enviado:
 * uma mudança interrompida (o app fechou, a rede caiu) é terminada depois, e
 * nunca feita duas vezes.
 */
export interface CardSync {
  /** Uma mudança de estado por fazer. `state` fica ausente ao começar: vale o estado "em andamento" do próprio card. */
  move?: { why: 'start' | 'done' | 'undo' | 'homologation'; from: string; state?: string; at: string };
  /** O último estado que o app definiu sozinho, para o "Desfazer" voltar atrás enquanto o card ainda estiver lá. */
  moved?: { from: string; to: string; at: string };
  /** "Onde parei" como comentários no card: um por dia, só dos últimos dias. */
  notes?: CardNote[];
  /** A última vez que o Azure recusou, nas palavras dele. Some quando a mesma coisa dá certo. */
  problem?: { what: 'move' | 'note'; said: string; at: string };
}

/** Um dia de "onde parei" no card: um único comentário, feito uma vez e depois alterado. */
export interface CardNote {
  /** O dia local, "2026-11-25". */
  day: string;
  /** O número do comentário no Azure, depois que ele existe. */
  id?: number;
  lines: Array<{ at: string; note: string }>;
  /** Quantas das linhas o comentário no card já mostra. */
  sent: number;
}

/** Por que uma pré-validação não começou sozinha, dito na tarefa até ela começar. */
export type PrevalidationWait = 'system' | 'not-allowed' | 'no-code' | 'daily-limit' | 'ai-off';

/**
 * De onde uma tarefa veio. O pedido é guardado como estava, com os prints, para
 * que eles fiquem com a tarefa e o "Desfazer" possa devolver o pedido exatamente.
 */
export interface TaskOrigin {
  request: {
    id: string;
    text: string;
    from?: string;
    source: InboxSource;
    receivedAt: string;
    systemId?: string;
    images?: CapturedImage[];
    /** As mensagens do chat de que ele foi feito, para a mesma mensagem não ser registrada duas vezes. */
    messageIds?: string[];
  };
  /** Quem escreveu o título, a descrição e o resto: a IA, regras simples ou a pessoa. */
  draftBy: 'ai' | 'rules' | 'person';
  /** Feita pelo Automático, sem clique. */
  automatic: boolean;
  createdAt: string;
  waiting?: PrevalidationWait;
}

/** Onde um card está, seja qual for o nome que o processo dele dá ao estado. */
export type CardCategory = 'proposed' | 'in-progress' | 'resolved' | 'completed' | 'removed';

export interface CardInfo {
  url: string;
  /** O nome do estado, como o Azure mostra ("Active", "Em andamento"…). */
  state: string;
  category: CardCategory;
  /** "User Story", "Product Backlog Item", "Bug"… */
  type: string;
  /** O número de revisão do Azure, para perceber uma mudança. */
  rev?: number;
  /** Quando o card chegou pela primeira vez; presente até a pessoa vê-lo. */
  arrivedAt?: string;
}

/* -------------------------------------------------------- Caixa de entrada */

/** De onde um pedido veio. `conversation`: dito numa Conversa (uma versão mais antiga lê isso como `other`). */
export type InboxSource = 'teams' | 'meeting' | 'other' | 'conversation';

/**
 * O pedaço da tela de onde um pedido foi pego. `src` é algo que um elemento de imagem
 * consegue mostrar: um arquivo servido pelo app, ou uma data URL nos dados de exemplo.
 */
export interface CapturedImage {
  src: string;
  width: number;
  height: number;
}

export interface TaskDraft {
  title: string;
  summary: string;
  acceptance: string[];
  systemId?: string;
  dueOn?: string;
  /** 1 é a mais urgente. Se ficar de fora, a tarefa é criada com prioridade normal. */
  priority?: 1 | 2 | 3;
}

export interface InboxItem {
  id: string;
  text: string;
  /** Quem pediu. Opcional, para um pedido poder ser anotado às pressas. */
  from?: string;
  source: InboxSource;
  receivedAt: string;
  systemId?: string;
  /** Preenchido quando o agente organizador já leu o pedido. */
  suggestion?: TaskDraft;
  /** Presente quando o pedido foi pego da tela. */
  images?: CapturedImage[];
  /** As mensagens do chat de que ele foi feito, quando o leitor as reconheceu. */
  messageIds?: string[];
  /** Presente enquanto o app o transforma numa tarefa, ou quando decidiu não fazer isso. */
  auto?: InboxAuto;
}

/** Em que pé o app está com um pedido que ele está transformando sozinho numa tarefa. */
export type InboxAutoStep = 'queued' | 'organizing' | 'not-a-request' | 'failed';

export interface InboxAuto {
  step: InboxAutoStep;
  /** `click`: a pessoa pediu uma tarefa. `auto`: o Automático pegou o pedido por conta própria. */
  trigger: 'auto' | 'click';
  /** Em palavras simples: por que não é um pedido, ou o que deu errado. */
  why?: string;
  attempts: number;
  at: string;
}

/* ---------------------------------------------------------------- pendências */

/**
 * Algo que ainda falta fazer numa tarefa ("pendência"): em geral, um ajuste que
 * alguém pediu quando a tarefa já estava em andamento. Ela nasce como pedido e
 * mantém o mesmo id, então levá-la de volta é um desfazer exato.
 */
export interface PendingItem {
  id: string;
  taskId: string;
  text: string;
  from?: string;
  source: InboxSource;
  createdAt: string;
  images?: CapturedImage[];
  /** As mensagens do chat de que ela foi feita, para a mesma mensagem não ser registrada duas vezes. */
  messageIds?: string[];
  /** Presente depois que a pessoa a marcou como feita. */
  doneAt?: string;
}

/* ---------------------------------------------------------------- Conversa */

/**
 * Sobre o que é uma pergunta da Conversa. As regras do app escolhem as perguntas,
 * pelo horário do dia; só a pergunta de volta vem da IA.
 */
export type QuestionKind =
  /** Um card que acabou de chegar: começar por ele? */
  | 'new-card'
  /** "Por onde começo?": começar por esta tarefa? */
  | 'start'
  /** Uma tarefa com prazo para hoje: como está indo? */
  | 'due'
  /** Perguntas da pré-validação, ainda por enviar a quem pediu. */
  | 'questions'
  /** As pendências abertas de uma tarefa: alguma delas foi resolvida? */
  | 'pending'
  /** Onde a pessoa parou numa tarefa. */
  | 'stopped'
  /** A primeira do check-in: o que há de novo, que tarefas chegaram ou começaram? */
  | 'news'
  /** A pergunta de volta da IA, quando faltou algo essencial. */
  | 'follow-up';

export interface Question {
  id: string;
  kind: QuestionKind;
  /** Só títulos de tarefas e números de cards: nunca o nome de uma reunião. */
  text: string;
  /** Basta "sim" ou "não", ou a resposta precisa de palavras. */
  expects: 'yes-no' | 'text';
  taskId?: string;
  pendingIds?: string[];
  findingIds?: string[];
}

/**
 * Como uma resposta está sendo entendida: só pelas regras, esperando a vez na IA,
 * sendo lida por ela, pronta, com falha, ou sem IA para lê-la.
 */
export type TurnReading = 'rules' | 'waiting' | 'reading' | 'done' | 'failed' | 'no-ai';

/** Uma pergunta e o que a pessoa disse, por voz ou digitando. */
export interface Turn {
  id: string;
  question: Question;
  askedAt: string;
  answer?: { text: string; by: 'voice' | 'typed'; at: string };
  /** "Pular". */
  skipped?: true;
  reading?: TurnReading;
  /** O que a IA entendeu, numa frase curta ("Entendi: …"). */
  heard?: string;
}

/** Uma mudança que a Conversa pode fazer, de uma lista fechada. */
export type ConversationUpdate =
  | { kind: 'stopped'; taskId: string; text: string }
  | { kind: 'focus'; taskId: string }
  | { kind: 'conclude'; taskId: string }
  | { kind: 'pending-add'; taskId: string; text: string }
  | { kind: 'pending-done'; pendingId: string }
  | { kind: 'request'; text: string; from?: string; systemId?: string }
  /**
   * Uma tarefa nova, dita no check-in: o app a cria na hora, escrita pela IA
   * como um Product Owner escreveria. `start`: a pessoa já está fazendo.
   */
  | {
      kind: 'task';
      title: string;
      summary: string;
      acceptance: string[];
      from?: string;
      systemId?: string;
      dueOn?: string;
      priority?: 1 | 2 | 3;
      start?: boolean;
    }
  /** O que faltava numa tarefa (descrição, critérios de pronto, quem pediu, sistema), coletado no check-in. */
  | { kind: 'details'; taskId: string; summary?: string; acceptance?: string[]; requestedBy?: string; systemId?: string }
  | { kind: 'due'; taskId: string; dueOn: string | null }
  | { kind: 'priority'; taskId: string; priority: 1 | 2 | 3 }
  | { kind: 'remember'; text: string; systemId?: string; noteKind: NoteKind }
  | { kind: 'questions-sent'; taskId: string; findingIds: string[] }
  | { kind: 'seen-card'; taskId: string };

export type ConversationUpdateKind = ConversationUpdate['kind'];

/** Os campos de uma tarefa que o check-in completa, como estavam e como ficaram. */
export interface TaskDetails {
  summary: string;
  acceptance: string[];
  requestedBy?: string;
  systemId?: string;
}

/** Por que o app não fez uma mudança pedida pela Conversa. Dito em palavras simples, com "Abrir no Azure" quando o card manda. */
export type ChangeRefusal =
  /** A tarefa está feita, ou não existe mais. */
  | 'task-gone'
  /** A pendência não é desta tarefa. */
  | 'unknown-pending'
  /** O prazo e a urgência de uma tarefa com card são do card, no Azure. */
  | 'card-owns-it'
  /** O mesmo pedido já está na Caixa de entrada. */
  | 'already-there'
  /** Nada a fazer: já está assim. */
  | 'nothing-to-do'
  /** O juiz do segundo cérebro não quis guardar. */
  | 'judge'
  /** Mais mudanças do que uma resposta pode fazer. */
  | 'too-many';

/** O que é preciso para desfazer uma mudança, enquanto a Conversa está aberta. */
export type ChangeUndo =
  | { kind: 'stopped'; taskId: string; before?: { note: string; at: string }; written: string }
  | { kind: 'focus'; before?: Focus; taskId: string; stageBefore: TaskStage; cardMoved: boolean }
  | { kind: 'pending-add'; pendingId: string }
  | { kind: 'pending-done'; pendingId: string }
  | { kind: 'request'; inboxId: string }
  | { kind: 'task'; taskId: string; started: boolean; focusBefore?: Focus }
  | { kind: 'details'; taskId: string; before: TaskDetails; written: TaskDetails }
  | { kind: 'due'; taskId: string; before: string | null; written: string | null }
  | { kind: 'priority'; taskId: string; before: 1 | 2 | 3; written: 1 | 2 | 3 }
  | { kind: 'remember'; eventIds: string[] }
  | { kind: 'questions-sent'; taskId: string; findingIds: string[] }
  | { kind: 'seen-card'; taskId: string; arrivedAt: string };

export interface ConversationChange {
  id: string;
  turnId: string;
  update: ConversationUpdate;
  /** Entendida pelas regras ("sim" a um card novo) ou pela IA. */
  by: 'rules' | 'ai';
  /** Feita; esperando o clique da pessoa (ao concluir); clicada; recusada; ou desfeita. */
  state: 'applied' | 'proposed' | 'accepted' | 'refused' | 'undone';
  refused?: ChangeRefusal;
  undo?: ChangeUndo;
  at: string;
}

/**
 * Uma Conversa que a pessoa abriu. Guardada só na memória: nunca no arquivo de
 * dados, no diagnóstico ou no log de erros. O que ela mudou fica guardado onde
 * deve ficar (a tarefa, as pendências, a Caixa de entrada, o segundo cérebro).
 */
export interface Conversation {
  id: string;
  startedAt: string;
  turns: Turn[];
  /** A rodada que está na tela, enquanto uma pergunta espera a resposta. */
  current?: string;
  /** As perguntas que ainda faltam fazer, em ordem. */
  next: Question[];
  changes: ConversationChange[];
  /** Os créditos de IA que a Conversa usou. Eles contam no mês, nunca no dia do Automático. */
  credits: number;
  endedAt?: string;
}

/* ----------------------------------------------------------- pré-validação */

/** Onde um achado fica na tela. */
export type FindingSection = 'where' | 'changes' | 'questions' | 'risks';

/**
 * O que a pessoa disse sobre um achado. `wrong` e `answered` levam as palavras
 * da própria pessoa, que viram uma nota no segundo cérebro.
 */
export type FindingVerdict =
  | { kind: 'right' }
  | { kind: 'wrong'; correction: string }
  | { kind: 'asked' }
  | { kind: 'answered'; answer: string };

export interface Finding {
  id: string;
  section: FindingSection;
  text: string;
  /** Para "where": o repositório e o arquivo ou a pasta. */
  repository?: string;
  path?: string;
  verdict?: FindingVerdict;
  /** A nota que as palavras da pessoa viraram. */
  noteId?: string;
}

/** `queued`: o Automático vai começá-la quando a anterior terminar. */
export type PrevalidationStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted' | 'stale';

/** Por que uma pré-validação não terminou. Dito em palavras simples. */
export type PrevalidationProblem =
  | 'not-allowed'
  | 'no-code'
  | 'over-limit'
  | 'policy'
  | 'unreadable-answer'
  | 'timeout'
  | 'offline'
  | 'unexpected';

export interface Prevalidation {
  /** A execução a que este resultado pertence; uma execução mais nova o substitui. */
  runId: string;
  status: PrevalidationStatus;
  startedAt: string;
  finishedAt?: string;
  /** Durante a execução: o que ela está lendo agora. */
  progress?: string;
  understanding?: string;
  size?: 'small' | 'medium' | 'large';
  sizeWhy?: string;
  confidence?: 'low' | 'medium' | 'high';
  findings: Finding[];
  /** As notas do segundo cérebro que foram junto com o pedido. */
  usedNoteIds: string[];
  /** As tarefas terminadas parecidas com esta que foram junto com o pedido. */
  similarTaskIds?: string[];
  /** Os créditos de IA que ela usou. */
  credits?: number;
  model?: string;
  /** Qual código foi lido: a branch, e quando ela foi trazida do servidor pela última vez. */
  codeRead: Array<{ repository: string; branch: string; fetchedAt?: string }>;
  problem?: PrevalidationProblem;
  /** Começada pelo Automático; os créditos dela contam no limite do dia. */
  automatic?: boolean;
  /** Um card vago: os critérios de aceite e os passos de teste que a IA sugere. Ausente quando o card já estava bem escrito. */
  cardDraft?: CardDraft;
}

/** "Card bem escrito": o que a IA sugere para um card vago, e o que a pessoa já fez com isso. */
export interface CardDraft {
  acceptance: string[];
  testSteps: string[];
  /** Quando os critérios e os passos foram para a tarefa (e para o card, quando ela tem um). */
  appliedAt?: string;
  /** Quando as dúvidas foram perguntadas a quem pediu, num comentário no card. */
  askedAt?: string;
}

/* ------------------------------------------------- agentes de uma tarefa */

/** Como terminou o trabalho de um agente numa tarefa. */
export type AgentWorkStatus = 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted';

/** Por que o agente que corrige não terminou. Os da leitura, mais os do Git e do Azure. */
export type FixProblem =
  | PrevalidationProblem
  | 'git-missing'
  | 'no-base'
  | 'no-changes'
  | 'push-failed'
  | 'pr-failed';

/** "Validar com IA": a IA segue o cenário da tarefa pelo código e diz se ele acontece, e onde. */
export interface Reproduction {
  runId: string;
  status: AgentWorkStatus;
  startedAt: string;
  finishedAt?: string;
  progress?: string;
  /** `reproduced`: o código faz o que a tarefa descreve; `not-reproduced`: não faz; `unclear`: falta algo para dizer. */
  verdict?: 'reproduced' | 'not-reproduced' | 'unclear';
  explanation?: string;
  /** Os passos para ver o cenário acontecer, como uma pessoa os faria. */
  steps?: string[];
  /** Onde, no código, o cenário acontece. */
  where?: Array<{ repository?: string; path?: string; line?: number; text: string }>;
  credits?: number;
  model?: string;
  problem?: PrevalidationProblem;
}

/** Uma branch com a correção, num repositório, e o pull request dela. */
export interface FixBranch {
  repository: string;
  branch: string;
  base: string;
  changedFiles: string[];
  pullRequest?: { id: number; url: string };
}

/** "Pode iniciar": a IA corrige numa branch própria, o app grava, envia e abre o pull request. */
export interface FixWork {
  runId: string;
  status: AgentWorkStatus;
  startedAt: string;
  finishedAt?: string;
  progress?: string;
  /** O que a IA diz que mudou, em palavras simples. */
  summary?: string;
  /** O que a pessoa deve conferir antes de aprovar. */
  check?: string[];
  branches: FixBranch[];
  credits?: number;
  model?: string;
  problem?: FixProblem;
  /** O que deu errado, nas palavras do Git ou do Azure, para o diagnóstico. */
  detail?: string;
}

/* ---------------------------------------------- pull requests para revisar */

/** O voto da pessoa num pull request, como o Azure DevOps diz. */
export type ReviewVote = 'none' | 'approved' | 'suggestions' | 'waiting' | 'rejected';

/** Um pull request de outra pessoa em que quem usa o app é revisor. */
export interface ReviewRequest {
  /** `<repositório>#<número>`: único entre os projetos. */
  id: string;
  pullRequestId: number;
  repository: string;
  project: string;
  title: string;
  description?: string;
  author: string;
  createdAt: string;
  url: string;
  source: string;
  target: string;
  vote: ReviewVote;
  /** O último commit da branch: uma revisão da IA de um commit antigo fica desatualizada. */
  commit?: string;
  /** O que a IA achou do que o pull request muda. */
  ai?: ReviewRequestAi;
}

export interface ReviewRequestAi {
  status: 'running' | 'done' | 'failed';
  at: string;
  /** O commit que a IA leu. */
  commit?: string;
  progress?: string;
  verdict?: AiReviewVerdict;
  summary?: string;
  findings?: AiReviewFinding[];
  /** Por que não deu, em palavras simples. */
  problem?: string;
  credits?: number;
}

/* ------------------------------------------------------------- a Subida */

/** Quem deu o de acordo para a tarefa ir para produção. */
export type ConsentKind = 'client' | 'developer';

export interface ReleaseConsent {
  kind: ConsentKind;
  /** Quem disse: o nome do cliente, ou do dev que autorizou. */
  by: string;
  /** A conversa colada do Teams, ou o motivo da autorização. */
  evidence: string;
  at: string;
  /** O comentário com a evidência no card, depois que ele existe. */
  commentId?: number;
}

export type ReleaseStatus =
  /** Marcada para uma hora; a branch de release ainda não foi montada. */
  | 'scheduled'
  | 'preparing'
  /**
   * Agendada e pronta: a branch de release foi montada e o pull request está
   * aberto, sem juntar sozinho. Na hora marcada, o app liga o "juntar sozinho".
   */
  | 'armed'
  /** A hora marcada passou com o app fechado (ou o computador dormindo): nada subiu, a pessoa decide. */
  | 'missed'
  /** Um commit de uma tarefa não entra limpo sobre produção: a pessoa decide. */
  | 'conflict'
  | 'pr-open'
  /** Juntado em produção, mas sem uma pipeline que diga como publicar lá. */
  | 'waiting-pipeline'
  | 'pipeline-running'
  | 'pipeline-failed'
  | 'live'
  | 'failed'
  | 'canceled';

/** Um commit, do jeito que a tela mostra. */
export interface CommitRef {
  sha: string;
  subject: string;
}

/** A branch de release de um repositório: produção + só os commits das tarefas da Subida. */
export interface ReleaseBranch {
  repository: string;
  branch: string;
  /** A branch de produção de onde ela saiu. */
  base: string;
  /**
   * Os commits que entraram, por tarefa, na ordem em que entraram. `head` é a
   * ponta da branch da tarefa quando a Subida foi montada: ela sobe até ali,
   * mesmo que a branch receba outros commits depois.
   */
  picked: Array<{ taskId: string; commits: CommitRef[]; head?: string }>;
  /**
   * O commit guardado: a ponta da branch de release quando ela foi montada. Na
   * hora marcada, sobe exatamente ele; se a branch tiver mudado, nada sobe.
   */
  commit?: string;
  /** O que está em homologação e não em produção, mas fica de fora desta Subida (de outras tarefas). */
  leftOut: CommitRef[];
  /** A tarefa e o commit que não entraram limpos, e os arquivos em conflito. */
  conflict?: { taskId: string; commit: CommitRef; files: string[] };
  /** `mergeCommit`: o commit que o pull request criou em produção, onde a pipeline roda. */
  pullRequest?: { id: number; url: string; done?: boolean; mergeCommit?: string };
}

/** Uma Subida para produção: algumas tarefas aprovadas, numa branch de release por repositório. */
export interface Release {
  id: string;
  /** O nome da branch, "release/2026-11-30-1400". */
  name: string;
  createdAt: string;
  scheduledFor?: string;
  status: ReleaseStatus;
  taskIds: string[];
  branches: ReleaseBranch[];
  runIds?: string[];
  /** O que deu errado, nas palavras do Git ou do Azure. */
  problem?: string;
  updatedAt?: string;
  /** A execução do agendador no Azure DevOps que espera a hora e sobe, quando a Subida está agendada por ele. */
  scheduler?: ReleaseSchedulerRun;
  /** Subiu num dia congelado: o motivo, e quem decidiu. */
  freezeOverride?: { reason: string; by: string; at: string };
  /** Como produção ficou depois da Subida, pelo que a AWS diz (alarmes e logs). */
  health?: ReleaseHealth;
  /** As notas de versão: o que muda para quem usa, escritas pela IA (ou a lista das tarefas, sem ela). */
  notes?: ReleaseNotes;
  /** A reversão da Subida, pedida pela pessoa: um pull request por repositório que desfaz o que ela levou. */
  rollback?: ReleaseRollback;
}

export interface ReleaseRollback {
  status: 'preparing' | 'pr-open' | 'pipeline-running' | 'done' | 'failed';
  at: string;
  branches: Array<{ repository: string; branch: string; base: string; pullRequest?: { id: number; url: string; done?: boolean; mergeCommit?: string } }>;
  runIds?: string[];
  problem?: string;
}

/** As notas de versão de uma Subida, em Markdown, prontas para colar no Teams ou no e-mail. */
export interface ReleaseNotes {
  text: string;
  /** 'ai' quando a IA escreveu; 'plain' é a lista das tarefas, sem IA. */
  by: 'ai' | 'plain';
  at: string;
  model?: string;
  credits?: number;
}

export interface ReleaseSchedulerRun {
  project: string;
  pipelineId: number;
  runId: number;
  url: string;
  /** As pipelines que ele vai rodar, na ordem do plano: o índice volta nas etiquetas da execução. */
  pipelines: string[];
}

/* ------------------------------------------- a saúde de produção depois da Subida */

/** Como produção está: tudo bem, algo para olhar, ou algo ruim. */
export type HealthVerdict = 'ok' | 'attention' | 'bad';

/** A conferida da saúde: acompanhando a janela, terminada, ou sem como conferir (a AWS não está conectada). */
export type HealthStatus = 'watching' | 'done' | 'unavailable';

/** Um alarme do CloudWatch em alarme. */
export interface HealthAlarm {
  name: string;
  /** O motivo, nas palavras do CloudWatch. */
  reason?: string;
  /** Desde quando está em alarme. */
  since?: string;
}

/** Os erros de um grupo de logs desde a Subida. */
export interface HealthLogErrors {
  group: string;
  count: number;
  /** Algumas linhas de exemplo, cortadas. */
  samples: string[];
  /** Há mais erros do que os contados (a conferida parou de contar). */
  more?: boolean;
}

/** A saúde de produção numa janela depois de a Subida ficar no ar. */
export interface ReleaseHealth {
  status: HealthStatus;
  /** Quando a Subida ficou no ar: os erros e alarmes contam a partir daqui. */
  startedAt: string;
  endsAt: string;
  minutes: number;
  /** A última conferida que deu certo. */
  checkedAt?: string;
  checks: number;
  /** Como está agora, pela última conferida. */
  verdict?: HealthVerdict;
  /** O pior que se viu na janela. */
  worst?: HealthVerdict;
  /** Quantos alarmes estão sendo olhados. */
  alarmsWatched?: number;
  /** Os alarmes em alarme na última conferida. */
  firing: HealthAlarm[];
  /** Os alarmes que entraram em alarme depois da Subida, mesmo que já tenham voltado. */
  firedAfter: string[];
  /** Os erros nos logs desde a Subida. */
  errors: HealthLogErrors[];
  /** Por que a última conferida não deu, nas palavras da AWS. */
  problem?: string;
  /** Quando a pessoa foi avisada de que algo está ruim. */
  warnedAt?: string;
}

/* ------------------------------------------------------ histórico e auditoria */

/** O que um registro do histórico conta. */
export type AuditKind =
  /** A subida de uma tarefa para Desenvolvimento ou Homologação mudou. */
  | 'promotion'
  /** Uma Subida para produção mudou. */
  | 'release'
  /** O de acordo para produção foi registrado ou trocado. */
  | 'consent'
  /** O cliente aprovou ou reprovou o teste em homologação. */
  | 'client-validation';

/**
 * Quem fez acontecer: a própria pessoa (um clique), o horário que ela marcou, o
 * Azure (um pull request juntado, uma pipeline que terminou) ou, nos registros
 * de antes do histórico existir, o que as tarefas já diziam.
 */
export type AuditHow = 'person' | 'schedule' | 'azure' | 'recovered';

/** Uma aprovação, como estava no momento do registro. */
export interface AuditApproval {
  kind: 'client' | 'developer' | 'client-validation' | 'pull-request';
  /** Quem aprovou: o cliente, o dev que autorizou, ou as regras do repositório. */
  by: string;
  at?: string;
  /** O começo da evidência (a conversa do Teams, o motivo). */
  evidence?: string;
  taskId?: string;
}

/** Uma tarefa num registro, com o título de quando aconteceu: a tarefa pode sumir depois. */
export interface AuditTask {
  id: string;
  title: string;
  cardId?: number;
}

/**
 * Um registro do histórico: quem subiu o quê, para onde, quando e com qual
 * aprovação. Só é acrescentado, nunca mudado.
 */
export interface AuditEntry {
  id: string;
  at: string;
  kind: AuditKind;
  environment: EnvironmentId;
  /** O estado novo: de uma subida (`PromotionStatus`), de uma Subida (`ReleaseStatus`), ou `approved`/`rejected`/`recorded`. */
  status: string;
  /** O estado de antes, quando havia um. */
  from?: string;
  how: AuditHow;
  /** A conta da pessoa no Azure, quando conectada. Ausente: quem usa este computador. */
  by?: string;
  systemId?: string;
  tasks: AuditTask[];
  /** O nome da Subida ("release/2026-11-30-1400"). */
  release?: string;
  repositories?: string[];
  approvals?: AuditApproval[];
  /** Os pull requests e as execuções de pipeline. */
  links?: Array<{ label: string; url: string }>;
  /** O que deu errado, nas palavras do Azure ou do Git. */
  problem?: string;
}

/* --------------------------------------------------------- segundo cérebro */

/** O que uma nota diz. */
export type NoteKind =
  /** Onde mexer para um tipo de pedido: um repositório, um arquivo, uma pasta. */
  | 'where'
  /** Uma regra do sistema ou do negócio. */
  | 'how-it-works'
  /** Como testar, liberar ou pedir alguma coisa. */
  | 'how-to'
  /** Uma armadilha conhecida. */
  | 'careful'
  /** Quem cuida do quê. Só sobre trabalho. */
  | 'who'
  /** Como a pessoa, ou o cliente, gosta que as coisas sejam feitas. */
  | 'preference';

/**
 * De onde uma nota veio. O quanto dá para confiar nela depende disso, nunca de
 * quão seguras as palavras dela parecem.
 */
export type NoteSourceKind =
  /** Escrita à mão no app ("Ensinar algo novo"). */
  | 'taught'
  /** "Não é isso" num achado de uma pré-validação. */
  | 'correction'
  /** A resposta a uma das perguntas da IA. */
  | 'answer'
  /** A pessoa mudou o que a IA rascunhou: o sistema de uma tarefa, quem pediu. */
  | 'edit'
  /** A pessoa escreveu ou mudou o arquivo da nota, fora do app. */
  | 'file'
  /** A IA achou isso lendo o código. */
  | 'code'
  /** Outra pessoa disse isso numa mensagem. */
  | 'message'
  /** A pessoa disse isso numa Conversa (falando ou digitando): o microfone pode ter pegado outra pessoa. */
  | 'conversation';

export interface NoteSource {
  kind: NoteSourceKind;
  /** Quem disse, para uma nota que veio numa mensagem. */
  by?: string;
  /** A tarefa de onde ela veio. */
  taskId?: string;
  findingId?: string;
  /** O que a IA tinha dito, para uma nota que a corrige. */
  said?: string;
}

/** O quanto dá para confiar numa nota: nunca mais do que a origem dela permite, até a pessoa confirmá-la. */
export type NoteTrust = 'high' | 'medium' | 'low';

/**
 * Só uma nota `active` vai junto com os pedidos. `review` espera pela pessoa (duas
 * notas discordam, ou um arquivo que ela cita sumiu); `archived` não foi usada por
 * muito tempo; `replaced` cedeu o lugar a uma nota mais nova. Nenhuma se perde.
 */
export type NoteStatus = 'active' | 'review' | 'archived' | 'replaced';

/** Por que uma nota espera pela pessoa. */
/**
 * Por que uma nota espera pela pessoa: ela discorda de outra (e, quando a IA
 * local olhou as duas, o motivo dela, nas próprias palavras), ou um arquivo que
 * ela cita sumiu.
 */
export type NoteReview = { why: 'conflict'; with: string; ai?: string } | { why: 'missing-path'; path: string };

/**
 * Algo que o segundo cérebro sabe: ensinado pela pessoa, corrigido por ela,
 * achado pela IA no código, ou dito por alguém numa mensagem. Guardado neste
 * computador; só as notas que combinam com um pedido vão com ele para a IA.
 */
export interface BrainNote {
  id: string;
  text: string;
  kind: NoteKind;
  systemId?: string;
  /** Os repositórios de que a nota trata (ids de `RepositoryDef`). */
  repositoryIds: string[];
  /** Os arquivos ou pastas de que a nota trata, relativos ao repositório. */
  paths: string[];
  source: NoteSource;
  trust: NoteTrust;
  status: NoteStatus;
  review?: NoteReview;
  /** A nota que tomou o lugar desta. */
  replacedBy?: string;
  createdAt: string;
  updatedAt: string;
  /** O que o arquivo da nota diz e o app não usa: escrito de volta como estava. */
  extra?: Record<string, string>;
  /* O que vem a seguir muda o tempo todo: fica guardado com os dados do app, não no arquivo da nota. */
  /** Com quantos pedidos ela foi junto. */
  uses: number;
  lastUsedAt?: string;
  /** A última vez em que se viu que ela ainda vale: os arquivos estão lá, ou ela foi com um pedido que ninguém corrigiu. */
  checkedAt?: string;
  /** Usos seguidos que ninguém corrigiu, para uma nota que ainda não tem confiança: três deles a fazem subir. */
  goodUses?: number;
  /**
   * As notas mantidas separadas desta (por id): a pessoa desfez o que o jardineiro
   * fez com as duas, ou disse que as duas valem. O jardineiro nunca mais as junta
   * numa só, nem as põe uma contra a outra.
   */
  apart?: string[];
}

/** O que de uma nota vai no arquivo dela: tudo, menos o que o app guarda sobre ela à parte. */
export type BrainNoteFile = Omit<BrainNote, 'uses' | 'lastUsedAt' | 'checkedAt' | 'goodUses' | 'apart'>;

/** O que aconteceu com uma nota. */
export type BrainAction =
  | 'added'
  | 'merged'
  | 'reinforced'
  | 'replaced'
  | 'archived'
  | 'restored'
  | 'review'
  | 'resolved'
  | 'edited'
  | 'removed'
  | 'discarded'
  | 'undone';

/** Quem mudou o segundo cérebro: a pessoa, ou um dos agentes dele. */
export type BrainActor = 'person' | 'collector' | 'judge' | 'librarian' | 'gardener';

/**
 * Uma linha do diário do segundo cérebro: o que mudou, quem mudou e por quê.
 * As mudanças feitas juntas têm o mesmo `group` e são desfeitas juntas.
 */
export interface BrainEvent {
  id: string;
  at: string;
  action: BrainAction;
  by: BrainActor;
  /** O porquê, em palavras simples. */
  why: string;
  group?: string;
  noteId?: string;
  /** A nota antes e depois da mudança, para desfazê-la. Fica de fora depois de 30 dias, e quando a nota é removida. */
  before?: BrainNoteFile;
  after?: BrainNoteFile;
  /** O que não foi guardado, para uma ideia que o juiz descartou. */
  text?: string;
  /** Para um desfazer: a mudança que ele desfez (o grupo ou o id dela). */
  undoes?: string;
  /** Decidido pela IA local (o modelo do jardineiro), não pelas regras. */
  ai?: true;
  /** O motivo da IA local, nas palavras dela. */
  reason?: string;
}

/* --------------------------------------------------------------- pipelines */

export type StageKind = 'build' | 'test' | 'deploy';

export interface PipelineStage {
  id: string;
  /** O nome como está escrito na definição da pipeline. */
  technicalName: string;
  /** O nome em linguagem simples que a pessoa deu a ela. */
  label: string;
  kind: StageKind;
  environment?: EnvironmentId;
}

export interface Pipeline {
  id: string;
  /** O número da pipeline no Azure DevOps; ausente nas de exemplo. */
  azureId?: number;
  name: string;
  systemId: string;
  repositoryId: string;
  azureProject: string;
  stages: PipelineStage[];
  /** Como a pipeline funciona, em linguagem simples. */
  explanation: string;
}

export type StageRunState = 'done' | 'running' | 'waiting' | 'failed' | 'skipped';
export type RunStatus = 'running' | 'succeeded' | 'failed';

export interface PipelineRun {
  id: string;
  pipelineId: string;
  branch: string;
  /** A última etapa que a pessoa pediu; tudo o que vem depois dela é pulado. */
  upToStageId: string;
  startedAt: string;
  startedBy: string;
  status: RunStatus;
  stages: Record<string, StageRunState>;
  taskId?: string;
  /** O número da execução no Azure DevOps e a página dela. */
  azureRunId?: number;
  url?: string;
  /** Quando falhou: o que a IA leu no log e explica em palavras simples. */
  failure?: PipelineFailure;
}

/** De onde veio a falha de uma execução, no entender da IA. */
export type FailureCause = 'code' | 'test' | 'config' | 'infra' | 'flaky' | 'unknown';

/** "Por que o build quebrou": a IA lê o fim do log do passo que falhou e explica. */
export interface PipelineFailure {
  status: 'running' | 'done' | 'failed';
  at: string;
  /** O passo que falhou, como o Azure o chama. */
  step?: string;
  /** O fim do log desse passo, sem segredos: vai junto quando a pessoa pede para a IA corrigir. */
  log?: string[];
  /** Uma frase: o que quebrou. */
  summary?: string;
  cause?: FailureCause;
  /** O que fazer, em uma ou duas frases. */
  suggestion?: string;
  credits?: number;
  model?: string;
}

/* ----------------------------------------------------------------- agentes */

export type AgentId =
  | 'organizer'
  | 'prevalidator'
  | 'code-reviewer'
  | 'release-reviewer'
  | 'pipeline-explainer'
  | 'writer'
  | 'reproducer'
  | 'fixer';

export interface AgentActivity {
  id: string;
  agentId: AgentId;
  at: string;
  taskId?: string;
  summary: string;
  outcome: 'ok' | 'attention';
}

export interface AiUsage {
  /** Os pedidos usados no mês atual. */
  used: number;
  allowance: number;
  /** Os créditos que o Automático gastou no último dia em que trabalhou ("2026-11-25"); um dia novo recomeça do zero. */
  automatic?: { day: string; used: number };
}

/* ---------------------------------------------------------------- conexões */

export type ConnectionId = 'copilot' | 'bedrock' | 'azure' | 'calendar' | 'folders' | 'teams';
/** As conexões que a pessoa conecta com um botão. */
export type ConnectableId = 'azure' | 'copilot' | 'bedrock' | 'calendar';
/** Por que um clone não deu certo, em palavras que a tela sabe dizer. */
export type CloneProblem = 'git-missing' | 'auth' | 'offline' | 'exists' | 'unexpected';
/** Quem pode ser a IA do app: o GitHub Copilot ou o Claude no AWS Bedrock. */
export type AiProviderId = 'copilot' | 'bedrock';
/**
 * `connecting` enquanto o "Conectar" está em andamento; `unavailable` é uma
 * conexão que esta versão do app ainda não oferece.
 */
export type ConnectionStatus = 'connected' | 'connecting' | 'attention' | 'disconnected' | 'manual' | 'unavailable';

/** Como o app entrou. */
export type ConnectionMethod = 'microsoft' | 'az' | 'pat' | 'gh' | 'device' | 'token' | 'github' | 'entra' | 'm365' | 'm365-code' | 'aws-profile' | 'aws-keys' | 'aws-api-key';

/** Em que ponto está o "Conectar", quando a pessoa tem algo para ver ou fazer. */
export type ConnectionStep =
  | { kind: 'starting' }
  /** O motor por trás da IA está sendo baixado; isso só acontece uma vez. */
  | { kind: 'downloading'; percent: number }
  /** O login da Microsoft está aberto, no navegador ou numa janela do Windows. */
  | { kind: 'waiting-login' }
  /** Um login (o do GitHub, ou o da Microsoft para o calendário) está aberto no navegador; `url` o abre de novo. */
  | { kind: 'waiting-browser'; url: string }
  /** Um código para digitar no site do GitHub (ou da Microsoft). */
  | { kind: 'device-code'; code: string; url: string }
  /** Em quais projetos do Azure a pessoa trabalha; os que já estão em uso vêm marcados. */
  | { kind: 'choose-projects'; projects: Array<{ name: string; chosen: boolean }> };

/** Por que uma conexão precisa de atenção. Cada motivo é dito em palavras simples, com o que fazer. */
export type ConnectionProblemKind =
  | 'org-missing'
  | 'github-host-missing'
  | 'az-missing'
  | 'az-login-failed'
  | 'blocked-by-company'
  | 'token-invalid'
  | 'no-access'
  | 'offline'
  | 'engine-download-failed'
  | 'engine-blocked'
  | 'github-login-failed'
  | 'copilot-policy'
  | 'copilot-no-seat'
  /** Microsoft 365: o ID do app que a TI da empresa registrou ainda não está lá. */
  | 'm365-app-id-missing'
  /** A TI da empresa ainda não aprovou o app (AADSTS65001, 90094). */
  | 'm365-consent'
  /** A Microsoft não conhece o app no diretório da empresa (AADSTS700016). */
  | 'm365-app-unknown'
  /** As regras de acesso da empresa recusaram o login (AADSTS53003): outro computador ou outra rede, por exemplo. */
  | 'm365-blocked'
  /** O app foi registrado como app web, não como app de computador (AADSTS7000218). */
  | 'm365-public-client'
  /** O app não tem permissão para ler o calendário: nem Calendars.ReadBasic nem Calendars.Read. */
  | 'm365-no-calendar'
  /** O login expirou ou foi revogado: é preciso entrar de novo. */
  | 'm365-login-again'
  /** O login não terminou (fechado, recusado, demorou demais). */
  | 'm365-login-failed'
  /** AWS: nenhuma credencial achada, ou a que foi achada não entra (perfil, chaves ou chave do Bedrock). */
  | 'aws-credentials'
  /** AWS: a conta entrou, mas não pode usar aquele modelo do Bedrock (acesso ao modelo ou permissão do IAM). */
  | 'bedrock-no-access'
  /** AWS: a região ou o modelo escolhido não existe no Bedrock. */
  | 'bedrock-model'
  | 'unexpected';

export interface Connection {
  id: ConnectionId;
  status: ConnectionStatus;
  account?: string;
  detail: string;
  method?: ConnectionMethod;
  /** Presente enquanto o "Conectar" está em andamento. */
  step?: ConnectionStep;
  /** Presente quando a conexão precisa de atenção. `detail` é o que o outro lado disse, para o diagnóstico. */
  problem?: { kind: ConnectionProblemKind; detail?: string };
  /** Quando a conexão funcionou pela última vez. */
  checkedAt?: string;
  /** Azure: quando os cards da pessoa foram lidos pela última vez. Ausente até a primeira vez, que os traz sem alarde. */
  cardsReadAt?: string;
}

/* ---------------------------------------------------------------- reuniões */

/** Como a pessoa aparece durante uma reunião, segundo o calendário. */
export type MeetingShowAs = 'free' | 'tentative' | 'busy' | 'oof' | 'elsewhere' | 'unknown';

/**
 * Uma reunião no calendário do Microsoft 365 da pessoa. O calendário só é lido.
 * O assunto fica neste computador: nunca vai para a IA e não é escrito no
 * arquivo de dados.
 */
export interface Meeting {
  id: string;
  subject: string;
  start: string;
  end: string;
  showAs: MeetingShowAs;
  allDay: boolean;
  cancelled: boolean;
  /** A pessoa recusou. */
  declined: boolean;
}

/** As reuniões da pessoa, do começo de hoje ao fim de depois de amanhã, como foram lidas da última vez. */
export interface Meetings {
  readAt: string;
  items: Meeting[];
}

/** Um projeto que a pessoa conectada consegue ver no Azure DevOps. */
export interface AzureProject {
  name: string;
  boards: string[];
  repositories: string[];
  pipelines: string[];
}

/* --------------------------------------------------------------- variáveis */

/**
 * Um valor que o app usa para se conectar, mostrado em Ajustes › Administração.
 * O que cada um quer dizer está em `rules/variables`.
 */
export interface Variable {
  name: string;
  /** Ausente nos segredos: depois de guardados, eles nunca voltam para a tela. */
  value?: string;
  set: boolean;
  /** Quem deu o valor: a pessoa, o botão "Conectar" ou ninguém (o padrão). */
  source: 'you' | 'connect' | 'default';
}

/* ----------------------------------------------------------------- ajustes */

/** Algo errado com o próprio app que a pessoa precisa saber. */
export type AppProblem =
  | { kind: 'shortcut-taken'; shortcut: 'capture' | 'pause' }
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
  /** Abre "Anotar pedido" de qualquer janela. */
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
  pauseShortcut: string;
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
  /** A Conversa: as perguntas lidas em voz alta, e a resposta enviada sozinha quando a pessoa para de falar. */
  conversation: { readAloud: boolean; sendAlone: boolean };
  /** Os dias em que nada sobe para produção, nem agendado. */
  releaseFreeze: ReleaseFreeze;
  /** O agendador no Azure DevOps: a pipeline que espera a hora marcada e sobe, sem o app aberto. */
  releaseScheduler: ReleaseSchedulerSettings;
}

/** O congelamento de produção, nos dias de Brasília. */
export interface ReleaseFreeze {
  /** Dias da semana congelados: 0 é domingo, 5 é sexta. */
  weekdays: number[];
  /** Os últimos dias de cada mês, congelados (0 desliga). */
  monthEndDays: number;
  /** Datas congeladas, "AAAA-MM-DD": feriados, viradas, datas do cliente. */
  dates: string[];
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

/* ------------------------------------------------------------- IA local */

/**
 * A IA local: modelos que rodam neste computador, de graça, e não mandam nada
 * para lugar nenhum. Um acha notas pelo sentido (`search`); um julga pares de
 * notas para o jardineiro (`gardener`); um transforma em texto o que a pessoa
 * diz (`voice`).
 */
export type LocalAiPurpose = 'search' | 'gardener' | 'voice';

/** Por que o motor da IA local não conseguiu fazer o que foi pedido. */
export type LocalAiEngineProblem = 'missing-runtime' | 'no-memory' | 'bad-file' | 'crashed' | 'timeout';

/** Por que o que foi dito não virou texto: não há modelo de voz aqui, o motor teve um problema, ou foi interrompido. */
export type HeardProblem = LocalAiEngineProblem | 'no-model' | 'stopped';

/** O que a pessoa disse, como texto, e quanto tempo isso levou; ou por que não deu para ouvir. */
export type Heard = { text: string; seconds: number } | { problem: HeardProblem };

/** O último "Testar" de um modelo: quanto tempo levou para carregar, e com que velocidade ele trabalha. */
export interface LocalAiTest {
  at: string;
  ok: boolean;
  loadSeconds?: number;
  /**
   * Pedaços de texto (tokens) escritos por segundo pelo modelo do jardineiro;
   * textos lidos por segundo pelo da busca; segundos de fala transformados em
   * texto por segundo pelo da voz.
   */
  perSecond?: number;
  /** O modelo de voz: quanto tempo uma resposta curta levou para virar texto, em segundos. */
  answerSeconds?: number;
  problem?: LocalAiEngineProblem;
}

export interface LocalAiModel {
  /** O modelo instalado: o nome e o tamanho dele, e se foi escolhido aqui ou definido em Administração. */
  model?: { name: string; bytes: number; from: 'chosen' | 'variable' };
  /** Administração aponta para um arquivo que não existe, ou que não é um modelo: o caminho dele. */
  badVariable?: string;
  test?: LocalAiTest;
}

/** O que resultou de "Escolher arquivos". */
export interface LocalAiChoice {
  at: string;
  /** Os modelos instalados agora. */
  kept: string[];
  /** Os arquivos escolhidos que não são da IA local, pelo nome. */
  unknown: string[];
  /** Os modelos com partes ainda faltando: quais partes (a partir de 1), de quantas. */
  incomplete: Array<{ model: string; missing: number[]; of: number }>;
  /** Não há espaço livre suficiente no disco: quanto a cópia precisa e quanto há, em bytes. */
  noSpace?: { needed: number; free: number };
}

/** A IA local, como as telas a mostram. Guardada só na memória: o que conta são os arquivos no disco. */
export interface LocalAiState {
  search: LocalAiModel;
  gardener: LocalAiModel;
  voice: LocalAiModel;
  /** Enquanto os arquivos escolhidos são conferidos e copiados: o andamento, de 0 a 100. */
  checking?: number;
  /** Enquanto o "Testar" roda. */
  testing?: boolean;
  /** O que resultou do último "Escolher arquivos", até o próximo. */
  chosen?: LocalAiChoice;
  /** A última vez que o modelo do jardineiro trabalhou, desde que o app abriu. */
  lastRound?: LocalAiRound;
}

export interface LocalAiRound {
  at: string;
  /** Os pares de notas que ele olhou pela primeira vez. */
  looked: number;
  /** Desses, os que mudaram alguma coisa (cada um pode ser desfeito). */
  changed: number;
}
