import type { TaskPilot } from './pilot';
import type { RequestTriage } from '../ai/decisions';
import type { TaskSpec } from '../ai/spec';
import type { TaskSecurity } from '../quality/security-alerts';
import type { TaskDossier } from './dossier';
import type { Slicing } from './slicing';
import type { AgentSolve } from '../ai/agent-solve';
/** O modelo deste contexto: tarefas, o que a pessoa está fazendo agora, a Caixa de entrada e as pendências. O resto do modelo está em `domain/model.ts`. */
import type { EnvironmentId } from '../model';
import type { FixProblem, FixWork, FlowRun, Prevalidation, Reproduction, TestPlan } from '../ai/model';
import type { Lane } from '../ai/esteira';
import type { TaskRehearsals } from '../delivery/rehearsal';
import type { TaskReach } from '../delivery/branch-health';
import type { PipelinePick } from '../delivery/release-desk';
import type { DefectScore } from '../quality/defects';
import type { ReleaseConsent } from '../delivery/model';
import type { HomologPost } from '../delivery/homolog-group';
import type { TaskSpend } from './cost';
import type { BugOrigin } from './bug-origin';
import type { SecretFinding } from '../review/secret-scan';
import type { DataAnalysis } from '../databases/analysis';
import type { CloudCheck } from '../cloudformation/model';
import type { TaskQuality } from '../quality/model';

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
  /** Quanto a suíte inteira levou, em segundos. */
  seconds?: number;
  /**
   * "Primeiro os testes do que mudou": só os testes ligados aos arquivos que a
   * branch muda, rodados antes da suíte inteira (`domain/quality/quick-tests`).
   */
  quick?: { status: 'passed' | 'failed' | 'not-run'; command?: string; targets?: number; seconds?: number; output?: string[]; reason?: 'not-checked-out' | 'no-command' | 'timeout' | 'no-related' };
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
  /** A revisão está rodando agora: os testes do que mudou, a suíte inteira ou a leitura da IA. Só na memória. */
  running?: 'quick' | 'full' | 'ai';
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

/** O caminho do hotfix de uma tarefa: branch de produção, correção, Subida fora da data, volta para a dev. */
export interface TaskHotfix {
  startedAt: string;
  /** O erro em produção de onde ele saiu. */
  incidentId?: string;
  /** A branch de produção de cada repositório, de onde a do hotfix saiu. */
  bases: Array<{ repositoryId: string; base: string }>;
  /** A Subida do hotfix, depois de "Subir agora". */
  releaseId?: string;
  problem?: string;
}

export interface TaskRepository {
  repositoryId: string;
  branch: string;
  /** A branch de onde a da tarefa nasceu, escolhida ao começar (produção, por padrão). */
  from?: string;
  /** Gravadas no computador, mas ainda não enviadas ao servidor. */
  unsentChanges: number;
  changedFiles: number;
  /** O quanto a branch está atrás da de desenvolvimento, e se juntar as duas daria conflito. */
  freshness?: BranchFreshness;
  /** O conflito com a dev que a IA resolveu, esperando para entrar (ou já dentro). */
  resolution?: BranchResolution;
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

/**
 * O conflito com a dev resolvido pela IA, numa pasta à parte: um commit de
 * junção pronto para entrar na branch da tarefa (sozinho, ou com "Usar a
 * resolução da IA"). Nunca enviado ao servidor pelo app.
 */
export interface BranchResolution {
  status: 'running' | 'ready' | 'applied' | 'failed';
  at: string;
  /** A base com que a junção foi feita. */
  base: string;
  /** O commit de junção, quando a IA terminou. */
  commit?: string;
  /** Os arquivos que estavam em conflito. */
  files: string[];
  /** O que a IA fez em cada um, em palavras simples. */
  summary?: string;
  /** Por que não deu: a IA não resolveu, ou a branch mudou, ou há arquivos mudados. */
  problem?: string;
  credits?: number;
  model?: string;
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
  /** A pessoa subiu durante um aviso de homologação, com este motivo (o comentário foi para o card do aviso). */
  noticeOverride?: { noticeId: string; reason: string; at: string };
  /** Na fila da homologação desde (ISO): entra quando ninguém estiver na frente nos mesmos repositórios e o ensaio passar. */
  queued?: string;
  /** A pipeline e as etapas que a pessoa escolheu na Gestão de release; sem isto, as de sempre. */
  pipelines?: PipelinePick[];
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
  /** O tipo do card a criar no board, quando a IA o escolheu ("Bug", "Feature"...). Sem ele, o padrão do time. */
  cardType?: string;
  /** Rápida ou demorada, quando a IA disse. */
  effort?: TaskEffort;
  stage: TaskStage;
  /** Onde a pessoa parou. `by: 'ai'`: escrito pelo agente, a partir do que aconteceu na tarefa. */
  stoppedAt?: { note: string; at: string; by?: 'ai' };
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
  /** Quem a pessoa quer como revisor (quem conhece um arquivo quente): entra primeiro quando o pull request abrir (`domain/delivery/hotspots`). */
  wantedReviewers?: string[];
  /** A especificação antes do código (`domain/ai/spec`): escrita antes do "Pode iniciar", aprovada pela pessoa. */
  spec?: TaskSpec;
  /** "Pode iniciar": a correção numa branch própria e o pull request dela. */
  fix?: FixWork;
  /** "Roteiro de teste": os testes manuais para quem valida, prontos para virar uma planilha. */
  testPlan?: TestPlan;
  /**
   * "Analisar com o banco": o que o analista de dados achou consultando os
   * bancos liberados, só lendo. No arquivo fica só a conclusão e o SQL usado,
   * nunca o que o banco devolveu (`trimmed`).
   */
  dataAnalysis?: DataAnalysis;
  /** "Conferir CloudFormation": o que o especialista achou nos modelos e no rascunho da subida na AWS. Fica guardado inteiro. */
  cloudCheck?: CloudCheck;
  /** O fluxo de agentes rodando nesta tarefa ("Deixar os agentes fazerem"), passo a passo. */
  flowRun?: FlowRun;
  /** "Resolver com o agente": a branch de onde ele parte e o que falta antes de começar (`domain/ai/agent-solve`). */
  solve?: AgentSolve;
  /** A esteira (18/12): a pista desta tarefa, da leitura até a homologação (`domain/ai/esteira`). */
  lane?: Lane;
  /** O trabalho de agente que parou quando o app fechou: o que já voltou sozinho e o que a pessoa deixou de lado (`domain/ai/resume`). */
  resume?: TaskResume;
  /** O de acordo para produção: do cliente (pelo Teams) ou uma autorização do dev, com a evidência. */
  consent?: ReleaseConsent;
  /** O post no grupo de homologação do Teams, e o que quem testou respondeu (`domain/delivery/homolog-group`). */
  homologPost?: HomologPost;
  /** O pedido de onde a tarefa veio, e como ela foi feita. Ausente nas tarefas anteriores à 0.5.0 e nos cards. */
  origin?: TaskOrigin;
  /** O que ainda precisa chegar ao card da tarefa no Azure, e o que já chegou. */
  board?: CardSync;
  /** O que a IA já gastou nesta tarefa, somado (`domain/tasks/cost`). */
  aiSpend?: TaskSpend;
  /** O que mudou no card no Azure desde que a pessoa viu da última vez (`domain/tasks/card-change`). */
  cardChange?: CardChange;
  /** O que os agentes automáticos já fizeram nesta tarefa, para nunca fazer duas vezes. */
  autopilot?: TaskAutopilot;
  /** Os comentários dos revisores nos pull requests da tarefa, e o que o agente respondeu. */
  prReplies?: PrReplies;
  /** Os comentários de outras pessoas no card, lidos pela IA. */
  cardMessages?: CardMessages;
  /** As horas que já foram para o campo Completed Work do card, por dia (`domain/tasks/work-log`). */
  hours?: TaskHours;
  /** Um hotfix: a branch sai de produção e sobe fora da data (`domain/delivery/hotfix`). */
  hotfix?: TaskHotfix;
  /** "Passagem de bastão": o card foi passado para um colega, com o resumo da tarefa. */
  handoff?: TaskHandoff;
  /** O prazo foi o Maestro que deu, porque o pedido não dizia: a pessoa muda quando quiser. */
  dueGuessed?: true;
  /** O dia (local, "2026-12-11") em que o app avisou que o prazo está perto: um aviso por dia, no máximo. */
  dueWarnedOn?: string;
  /** A tarefa está travada esperando outra pessoa ou outro time (`domain/tasks/follow-up`). */
  waitingOn?: WaitingOn;
  /** "Parecidas levaram 1 a 2 dias": quanto tarefas parecidas que a pessoa já fez levaram (`domain/tasks/estimate`). */
  estimate?: TaskEstimate;
  /** Quem pediu já foi avisado de que a tarefa chegou em produção (ou a pessoa disse que não precisa) (`domain/delivery/tell-requester`). */
  requesterTold?: RequesterTold;
  /** A atualização da página do sistema na wiki do Azure DevOps, proposta pela IA depois que a tarefa chegou em produção (`domain/brain/wiki`). */
  wikiDraft?: WikiDraft;
  /** Num bug: a entrega de onde ele veio, confirmada pela pessoa, e as que ela disse que não são (`domain/tasks/bug-origin`). */
  bugOrigins?: BugOrigin[];
  /** Segredo barrado antes do PR: o que foi achado no que ia sair, e o que a pessoa disse ser falso alarme (`domain/review/secret-scan`). */
  secretScan?: TaskSecretScan;
  /** "Fatiar o card grande": as partes propostas e os cards criados a partir delas (`domain/tasks/slicing`). */
  slicing?: Slicing;
  /** A qualidade antes da homologação: critérios em testes, quem é afetado, o tamanho e a lista de pronto (`domain/quality`). */
  quality?: TaskQuality;
  /** O dossiê anexado ao card: as versões (`domain/tasks/dossier`). */
  dossier?: TaskDossier;
  /** Os alertas de segurança do Azure que importam para a tarefa (`domain/quality/security-alerts`). */
  security?: TaskSecurity;
  /** O que já foi ligado no próprio card do Azure, na parte "Desenvolvimento" (`domain/tasks/trail` artifactKey). */
  trailSent?: string[];
  /** O piloto do card (18/12): respostas lidas, cobranças propostas, o conserto da homologação (`domain/tasks/pilot`). */
  pilot?: TaskPilot;
  /** O ensaio antes de juntar na homologação e antes da Subida, numa pasta à parte deste computador (`domain/delivery/rehearsal`). */
  rehearsal?: TaskRehearsals;
  /** A nota dos testes: quantos defeitos plantados eles pegaram (`domain/quality/defects`). */
  defects?: DefectScore;
  /** Onde a tarefa está, pelo git: já em homologação, já em produção (`domain/delivery/branch-health`). */
  reach?: TaskReach;
  /** Concluída há muito tempo: o que os agentes fizeram nela foi para o arquivo (`domain/tasks/archive`). */
  archivedAt?: string;
  /** Quando a pessoa trouxe de volta do arquivo: fica inteira por um tempo. */
  broughtBackAt?: string;
}

/* ------------------------------------------ avisar quem pediu, e a wiki */

/** Quando a pessoa avisou quem pediu (copiou a mensagem), ou disse que não precisa. */
export interface RequesterTold {
  at: string;
  how: 'told' | 'skipped';
}

/** Em que pé está a proposta para a wiki. */
export type WikiDraftStatus = 'writing' | 'ready' | 'published' | 'dismissed' | 'failed';

/**
 * A página do sistema na wiki do Azure DevOps, como a IA propõe que ela fique
 * depois desta tarefa. Nada vai para a wiki sem a pessoa aprovar.
 */
export interface WikiDraft {
  status: WikiDraftStatus;
  /** O projeto do Azure e a wiki onde a página fica. */
  project: string;
  wikiId?: string;
  /** O caminho da página na wiki ("/Portal de pagamentos"). */
  path: string;
  /** A página como estava quando a IA leu (vazia quando ainda não existia). */
  before: string;
  /** A página como a IA propõe, já editável pela pessoa. */
  after: string;
  /** O que muda, em frases curtas. */
  changes: string[];
  /** A versão da página que a IA leu: o Azure recusa a gravação se alguém mudou depois. */
  version?: string;
  /** O endereço da página, depois de publicada. */
  url?: string;
  startedAt: string;
  finishedAt?: string;
  /** O que deu errado, em palavras simples. */
  problem?: string;
  by?: 'ai' | 'rules';
  credits?: number;
  model?: string;
}

/* ------------------------------------------------- o tempo em cada tarefa */

/**
 * Um pedaço de tempo em que a tarefa foi a atual: de quando a pessoa entrou nela
 * até quando saiu (outra tarefa, concluiu, ou o app fechou). O pedaço que está
 * aberto agora não está aqui: é o `focus`.
 */
export interface WorkSpan {
  taskId: string;
  from: string;
  to: string;
}

/** As horas de um dia que foram para o card. */
export interface HoursSent {
  /** O dia local, "2026-11-25". */
  day: string;
  hours: number;
  at: string;
}

export interface TaskHours {
  sent: HoursSent[];
  /** A última vez que o Azure recusou, nas palavras dele. Some quando der certo. */
  problem?: { said: string; at: string };
}

/** Para quem a tarefa foi passada, quando, e o resumo que foi junto. */
export interface TaskHandoff {
  to: string;
  at: string;
  summary: string;
}

/* ------------------------------------------------ esperando alguém */

/**
 * A tarefa espera alguém: uma resposta de uma pessoa, ou um card de outro
 * projeto ou time. Com um card, o app o vigia e avisa quando ele andar.
 */
export interface WaitingOn {
  /** Quem a tarefa espera: o nome de uma pessoa ou de um time. */
  who: string;
  /** O que falta, nas palavras da pessoa ("a API de boletos em homologação"). */
  what?: string;
  /** Desde quando ela espera. */
  since: string;
  /** O card de outro projeto ou time que a tarefa espera. */
  card?: WatchedCard;
  /** A última vez que a pessoa copiou a cobrança. */
  nudgedAt?: string;
}

/** Um card de outra pessoa ou time, vigiado de tempos em tempos. */
export interface WatchedCard {
  id: number;
  project: string;
  type: string;
  title: string;
  url: string;
  /** O estado como o Azure mostra ("Active", "Resolved"…). */
  state: string;
  category: CardCategory;
  /** Com quem o card está, como o Azure mostra o nome. */
  assignedTo?: string;
  checkedAt: string;
  /** O card andou desde que a pessoa viu: de que estado para qual. Some com "Entendi". */
  moved?: { from: string; to: string; at: string };
  /** A última leitura não deu certo, nas palavras do Azure. */
  problem?: string;
}

/* ------------------------------------------------------------ modo foco */

/**
 * "Foco por 1h": durante o bloco, os avisos esperam e a Sala mostra só a
 * tarefa atual. No fim, o que chegou nesse tempo aparece de uma vez, até a
 * pessoa dizer "Visto".
 */
export interface FocusMode {
  startedAt: string;
  /** Quando o bloco acaba. */
  until: string;
  /** A tarefa em que a pessoa estava quando começou, se havia uma. */
  taskId?: string;
  /** O bloco no calendário do Microsoft 365, quando deu para marcar; ou por que não deu. */
  calendar?: { eventId?: string; problem?: string };
  /** Quando o bloco terminou (na hora, ou antes, por "Terminar foco"). */
  endedAt?: string;
}

/* ------------------------------------------------ a estimativa pelo histórico */

/** Uma tarefa já terminada, do jeito que a estimativa compara: um card fechado no Azure, ou uma tarefa feita só aqui. */
export interface FinishedWork {
  /** "c-4521" para um card, ou o id da tarefa. */
  id: string;
  cardId?: number;
  title: string;
  /** O tipo do card ("Bug", "User Story"...). */
  type?: string;
  /** O projeto do Azure, para comparar com o do sistema. */
  project?: string;
  systemId?: string;
  startedAt: string;
  finishedAt: string;
  /** As horas lançadas no card (Completed Work), quando há. */
  completedWork?: number;
  url?: string;
}

/** Uma tarefa parecida e quanto ela levou, em horas de trabalho. */
export interface SimilarWork {
  id: string;
  cardId?: number;
  title: string;
  type?: string;
  url?: string;
  /** Horas de trabalho: as lançadas no card ou, sem elas, os dias úteis entre começar e terminar. */
  hours: number;
  basis: 'completed-work' | 'calendar';
  finishedAt: string;
}

/**
 * Quanto tarefas parecidas levaram: o mais rápido e o mais demorado do meio
 * delas, em horas de trabalho (8 por dia útil). Sem nada parecido, `none`.
 */
export interface TaskEstimate {
  at: string;
  status: 'done' | 'running' | 'failed';
  low?: number;
  high?: number;
  similar: SimilarWork[];
  /** O que a IA disse em uma frase: por que essas são parecidas e o que pode fazer demorar mais. */
  note?: string;
  /** `history`: só pelo histórico (palavras do título, tipo, sistema); `ai`: a IA escolheu as parecidas. */
  by: 'history' | 'ai';
  /** Quantas tarefas terminadas havia para comparar. */
  compared: number;
  none?: true;
  credits?: number;
  model?: string;
  problem?: string;
}

/* ------------------------------------------------ os agentes automáticos */

/** O que os agentes automáticos já fizeram numa tarefa (`domain/ai/autopilot`). */
export interface TaskAutopilot {
  /** Quando o agente de bug pediu a validação. */
  reproducedAt?: string;
  /** Quando o agente de bug pediu a correção. */
  fixedAt?: string;
  /** Quando o roteiro foi pedido sozinho. */
  testPlanAt?: string;
  /** Quando o roteiro foi anexado sozinho. */
  attachedAt?: string;
}

/** O trabalho de agente que parou quando o app fechou (`domain/ai/resume`). */
export interface TaskResume {
  /** O que o Automático já retomou sozinho, e quando: cada tipo de trabalho volta sozinho uma vez só. */
  auto?: Partial<Record<ResumeKind, string>>;
  /** As execuções interrompidas que a pessoa deixou de lado ("Deixar assim"): não aparecem mais no Agora. */
  left?: string[];
}

/** Os trabalhos de agente de uma tarefa que podem parar no meio e voltar. */
export type ResumeKind = 'flow' | 'prevalidation' | 'reproduction' | 'fix' | 'testPlan' | 'cloudCheck' | 'dataAnalysis';

/** Um comentário de revisor num pull request da tarefa, e a resposta do agente. */
export interface PrReply {
  repository: string;
  pullRequestId: number;
  threadId: number;
  /** O último comentário da conversa que o agente leu. */
  commentId: number;
  author: string;
  comment: string;
  /** O arquivo e a linha comentados, quando o comentário é numa linha. */
  path?: string;
  line?: number;
  /** O que o agente responde (ou vai responder) na conversa. */
  reply: string;
  /** O agente mudou o código por causa dele. */
  changed: boolean;
  /** Quando a resposta foi escrita no Azure. */
  sentAt?: string;
}

/**
 * "Responder a revisão": o agente lê os comentários novos dos revisores, ajusta
 * a branch do pull request e responde cada conversa. Com o modo `propor`, fica
 * `ready` até a pessoa mandar.
 */
export interface PrReplies {
  runId: string;
  status: 'running' | 'ready' | 'done' | 'failed';
  startedAt: string;
  finishedAt?: string;
  progress?: string;
  replies: PrReply[];
  /** O que o agente mudou, em palavras simples. */
  summary?: string;
  /** Por repositório: a pasta à parte com os ajustes e a branch para onde eles vão. */
  places?: Array<{ repository: string; worktree: string; branch: string; changedFiles: string[] }>;
  problem?: string;
  credits?: number;
  model?: string;
  /** Por conversa (`repositório#pr#conversa`): o último comentário já tratado, para não responder duas vezes. */
  handled: Record<string, number>;
}

/** Como a IA entendeu um comentário no card. */
export type CardMessageKind = 'answer' | 'request' | 'question' | 'info';

/** Um comentário de outra pessoa no card, lido pela IA. */
export interface CardMessage {
  id: number;
  by: string;
  at: string;
  text: string;
  kind: CardMessageKind;
  /** O que o comentário diz, em uma frase. */
  summary: string;
  /** Uma resposta que vira critério de aceite: os critérios novos. */
  acceptance?: string[];
  /** Um pedido que vira pendência: o texto dela. */
  pending?: string;
  /** Uma pergunta para a pessoa: um rascunho de resposta, que só vai ao card com o clique dela. */
  reply?: string;
  /** `applied`: virou critério ou pendência; `replied`: a resposta foi ao card; `dismissed`: a pessoa deixou de lado. */
  status: 'new' | 'applied' | 'replied' | 'dismissed';
}

/** Os comentários do card de uma tarefa, conferidos de tempos em tempos. */
export interface CardMessages {
  checkedAt: string;
  /** O maior número de comentário já lido. */
  lastId?: number;
  items: CardMessage[];
  /** Quando a IA não conseguiu ler da última vez. */
  problem?: string;
}

/* ------------------------------------------------------ o card mudou */

/** O que um card diz, do jeito que a pessoa viu da última vez. */
export interface CardSaid {
  title: string;
  summary: string;
  acceptance: string[];
  priority: 1 | 2 | 3;
  dueOn?: string;
  /** O estado do card no Azure ("Active", "Resolved"…). */
  state?: string;
}

/**
 * Alguém mudou o card no Azure (o PO, o QA, quem pediu): o que ele dizia antes,
 * para a tela mostrar o que mudou até a pessoa dizer "Entendi". Várias mudanças
 * seguidas viram uma só, comparada com o que a pessoa viu.
 */
export interface CardChange {
  /** Quando chegou a primeira mudança ainda não vista. */
  since: string;
  /** Quando chegou a última. */
  at: string;
  before: CardSaid;
  /** A IA explica, em uma ou duas frases, o que a mudança no texto muda para quem faz a tarefa. */
  ai?: CardChangeAi;
}

export interface CardChangeAi {
  status: 'running' | 'done' | 'failed';
  at: string;
  /** O que mudou, em linguagem simples. */
  summary?: string;
  /** O que fazer por causa disso, quando há algo. */
  action?: string;
  problem?: string;
  credits?: number;
  model?: string;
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
    /** Os anexos (PDF, planilha, log...) que vieram com o pedido. */
    files?: AttachedFile[];
    /** As mensagens do chat de que ele foi feito, para a mesma mensagem não ser registrada duas vezes. */
    messageIds?: string[];
    /** Teams: a conversa de onde ele veio. E-mail: o assunto e o link para abrir no Outlook. */
    chat?: { name: string; url?: string };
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
  /**
   * Onde o card fica na árvore do Azure, da raiz até o pai dele: Iniciativa,
   * Épico, Feature... Vazio, ou ausente, num card sem pai.
   */
  path?: CardAncestor[];
  /**
   * Quantos cards logo abaixo deste ainda estão abertos no Azure, de qualquer
   * pessoa: enquanto houver algum, ele não fecha. Ausente quando não foi lido.
   */
  openChildren?: number;
  /** A estimativa original do card, em horas, quando ele tem. */
  estimate?: number;
}

/** Um card acima de outro na árvore do Azure (o pai, o pai do pai...): só o que o app mostra dele. */
export interface CardAncestor {
  id: number;
  /** "Initiative", "Epic", "Feature", "User Story"... como o Azure chama o tipo. */
  type: string;
  title: string;
  /** A página do card no Azure DevOps. */
  url: string;
}

/* -------------------------------------------------------- Caixa de entrada */

/** De onde um pedido veio. `conversation`: dito numa Conversa (uma versão mais antiga lê isso como `other`). */
/** De onde veio um pedido. `email`: um e-mail do Outlook que marcou a pessoa (18/12). */
export type InboxSource = 'teams' | 'email' | 'meeting' | 'other' | 'conversation';

/**
 * O pedaço da tela de onde um pedido foi pego. `src` é algo que um elemento de imagem
 * consegue mostrar: um arquivo servido pelo app, ou uma data URL nos dados de exemplo.
 */
export interface CapturedImage {
  src: string;
  width: number;
  height: number;
}

/**
 * Um anexo que não é print (PDF, planilha, documento, log, zip...), anotado com
 * o pedido ou vindo numa mensagem do Teams (17/12). `src` é o arquivo guardado
 * na pasta do app; sem ele, o anexo não pôde ser baixado e fica só o `url` de
 * onde ele está (o OneDrive/SharePoint de quem mandou), para o card levar o link.
 */
export interface AttachedFile {
  /** O arquivo guardado pelo app; ausente quando só se sabe onde ele está. */
  src?: string;
  /** O nome como a pessoa o vê ("planilha de preços.xlsx"). */
  name: string;
  /** O tipo (MIME), quando se sabe. */
  type: string;
  /** Em bytes; 0 quando não se sabe. */
  size: number;
  /** Onde ele está fora do app (Teams/SharePoint), quando veio de lá. */
  url?: string;
}

export interface TaskDraft {
  title: string;
  summary: string;
  acceptance: string[];
  systemId?: string;
  dueOn?: string;
  /** 1 é a mais urgente. Se ficar de fora, a tarefa é criada com prioridade normal. */
  priority?: 1 | 2 | 3;
  /** O tipo do card no board ("Bug", "User Story", "Epic"...), um dos que o processo do projeto tem. Ausente: o padrão do time. */
  cardType?: string;
  /** Se é rápido de fazer (algumas horas) ou demorado (dias). */
  effort?: TaskEffort;
  /** O prazo foi o Maestro que deu, porque o pedido não dizia. */
  dueGuessed?: true;
}

/** `quick`: algumas horas, sai hoje ou amanhã. `long`: dias, precisa ser quebrado ou planejado. */
export type TaskEffort = 'quick' | 'long';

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
  /** As perguntas rápidas do Copilot (vira card? tipo? urgente? sistema?), cada resposta com a certeza. */
  triage?: RequestTriage;
  /** Presente quando o pedido foi pego da tela. */
  images?: CapturedImage[];
  /** Os anexos que não são print (17/12): vão anexados ao card criado do pedido. */
  files?: AttachedFile[];
  /** As mensagens do chat de que ele foi feito, quando o leitor as reconheceu. */
  messageIds?: string[];
  /** Teams: a conversa de onde ele veio ("Marina Duarte", "Time de Boletos") e o endereço para abri-la no Teams. */
  chat?: { name: string; url?: string; /** O id da conversa no Teams, para a conversa com o Maestro poder responder nela (com aprovação). */ id?: string };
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
  files?: AttachedFile[];
  /** As mensagens do chat de que ela foi feita, para a mesma mensagem não ser registrada duas vezes. */
  messageIds?: string[];
  /** Presente depois que a pessoa a marcou como feita. */
  doneAt?: string;
}

/** O que a procura de segredos achou no último envio de uma tarefa. Os valores nunca ficam guardados, só o começo e a impressão digital. */
export interface TaskSecretScan {
  at: string;
  /** O que foi parado: o pull request para um ambiente, o envio da branch, ou o envio de um agente. */
  where: 'pr' | 'send' | 'agent';
  environment?: EnvironmentId;
  findings: Array<SecretFinding & { repository: string }>;
  /** Verdadeiro quando o envio foi parado; falso quando só avisou (o modo "avisar"). */
  blocked: boolean;
  /** As impressões digitais que a pessoa disse serem falso alarme: não param mais o envio desta tarefa. */
  allowed?: string[];
}
