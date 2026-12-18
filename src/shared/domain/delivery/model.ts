import type { EmergencyRelease, PipelinePick, ReleaseGuard } from './release-desk';
import type { ProdCheck } from '../tasks/trail';
import type { Premortem } from './premortem';
import type { ReleaseRunbook } from './runbook';
import type { RunLogLeak } from './log-secrets';
/** O modelo deste contexto: a Subida, a saúde de produção, o histórico e as pipelines. O resto do modelo está em `domain/model.ts`. */
import type { EnvironmentId } from '../model';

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
  pullRequest?: { id: number; url: string; done?: boolean; mergeCommit?: string; armed?: boolean };
  /** Com o roteiro passo a passo: a execução da pipeline de produção deste repositório, que começou assim que o pull request dele juntou. */
  runId?: string;
}

/** Uma Subida para produção: algumas tarefas aprovadas, numa branch de release por repositório. */
export interface Release {
  id: string;
  /** O nome da branch, "release/2026-11-30-1400". */
  name: string;
  createdAt: string;
  scheduledFor?: string;
  /** Para onde ela vai, quando a pessoa escolheu uma branch; sem isto, a de produção de cada repositório. */
  target?: string;
  status: ReleaseStatus;
  taskIds: string[];
  branches: ReleaseBranch[];
  runIds?: string[];
  /** O que deu errado, nas palavras do Git ou do Azure. */
  problem?: string;
  updatedAt?: string;
  /** A execução do agendador no Azure DevOps que espera a hora e sobe, quando a Subida está agendada por ele. */
  scheduler?: ReleaseSchedulerRun;
  /** A exceção ao congelamento: o motivo, quem decidiu, quando e a regra que estava valendo. */
  freezeOverride?: { reason: string; by: string; at: string; rule?: string };
  /** Produção antes das 18 h: subida emergencial, com o motivo (Gestão de release). */
  emergency?: EmergencyRelease;
  /** A pipeline e as etapas que a pessoa escolheu; sem isto, as de sempre. */
  pipelines?: PipelinePick[];
  /** A conferência do que vai (o agente compara a release com produção); com achados, a Subida espera a pessoa. */
  guard?: ReleaseGuard;
  /** Como produção ficou depois da Subida, pelo que a AWS diz (alarmes e logs). */
  health?: ReleaseHealth;
  /** As notas de versão: o que muda para quem usa, escritas pela IA (ou a lista das tarefas, sem ela). */
  notes?: ReleaseNotes;
  /** A reversão da Subida, pedida pela pessoa: um pull request por repositório que desfaz o que ela levou. */
  rollback?: ReleaseRollback;
  /** Quando produção piora depois da Subida: qual commit dela provavelmente causou, e por quê. */
  diagnosis?: ReleaseDiagnosis;
  /** Um hotfix: subiu fora da data, direto da branch de produção, com o motivo registrado (`domain/delivery/hotfix`). */
  hotfix?: ReleaseHotfix;
  /** O script que desfaz cada script de banco da Subida, quando o repositório não traz um: por chave `repositório\ncaminho` (`domain/delivery/db-revert`). */
  dbReverts?: Record<string, DbRevert>;
  /** O pull request espera: falta o script que desfaz destes scripts de banco (BANCO_VOLTA em "exigir"). */
  dbHold?: { missing: string[]; at: string };
  /** O pré-mortem feito ao agendar: os três jeitos de dar errado e os sinais que o app vigia depois (`domain/delivery/premortem`). */
  premortem?: Premortem;
  /** O roteiro: a ordem e a hora de cada passo, montado pelo agente e conferido pela pessoa (`domain/delivery/runbook`). */
  runbook?: ReleaseRunbook;
  /** A conferência de produção nas 24 horas depois da Subida (`domain/tasks/trail`). */
  prodCheck?: ProdCheck;
}

/** O script que desfaz um script de banco, escrito pela pessoa ou sugerido pela IA e conferido por ela. */
export interface DbRevert {
  script: string;
  by: 'ai' | 'person';
  at: string;
  /** O que a IA avisou (um dado que não volta, por exemplo). */
  note?: string;
}

/** O hotfix de uma Subida: por que subiu fora da data e a volta para a dev. */
export interface ReleaseHotfix {
  reason: string;
  /** Quem decidiu (a conta do Azure), quando se sabe. */
  by: string;
  at: string;
  incidentId?: string;
  /** "Levar para a dev": o pull request da branch do hotfix para a de desenvolvimento, por repositório. */
  bringBack?: Array<{ repository: string; branch: string; target: string; pullRequest?: { id: number; url: string }; problem?: string }>;
}

/** Uma pista de que um commit causou o problema, tirada dos alarmes e dos erros nos logs. */
export type SuspectClue =
  /** Um arquivo que o commit mexeu aparece nos erros (num stack trace, por exemplo). */
  | { kind: 'file-in-errors'; file: string }
  /** Uma palavra do commit (do título ou de uma pasta) aparece nos erros. */
  | { kind: 'word-in-errors'; word: string }
  /** Uma palavra do nome de um alarme que disparou aparece no commit. */
  | { kind: 'alarm'; alarm: string; word: string }
  /** O commit mexe em configuração, banco ou dependências. */
  | { kind: 'sensitive'; file: string }
  /** O commit é grande. */
  | { kind: 'large'; lines: number }
  /** É o único commit da Subida. */
  | { kind: 'only' };

/** Um commit da Subida que pode ter causado o problema. */
export interface ReleaseSuspect {
  repository: string;
  sha: string;
  subject: string;
  /** A tarefa que levou o commit, quando dá para saber. */
  taskId?: string;
  score: number;
  clues: SuspectClue[];
  /** Os arquivos que ele mexeu (alguns), quando o git deixou ler. */
  files: string[];
}

/** O diagnóstico de uma Subida que piorou produção: os commits dela, do mais para o menos suspeito. */
export interface ReleaseDiagnosis {
  at: string;
  /** 'high': há uma pista forte e ela aponta para um commit só; 'medium': há pistas; 'low': nada nos erros aponta para um commit. */
  confidence: 'high' | 'medium' | 'low';
  suspects: ReleaseSuspect[];
  /** Por que não deu para ler os arquivos dos commits (o diagnóstico fica só pelos títulos). */
  problem?: string;
}

export interface ReleaseRollback {
  status: 'preparing' | 'pr-open' | 'pipeline-running' | 'done' | 'failed';
  at: string;
  branches: Array<{ repository: string; branch: string; base: string; pullRequest?: { id: number; url: string; done?: boolean; mergeCommit?: string } }>;
  runIds?: string[];
  problem?: string;
  /** O banco também volta: os scripts que desfazem os da Subida, na ordem de rodar, e quando a pessoa disse que rodou. */
  database?: { scripts: Array<{ repository: string; path: string; undo?: string; script?: string }>; doneAt?: string };
}

/** As notas de versão de uma Subida, em Markdown, prontas para colar no Teams ou no e-mail. */
export interface ReleaseNotes {
  /** Para quem é de negócio: o que muda para quem usa. */
  text: string;
  /** Para o time técnico: o que entrou, por card e pull request, e o que conferir. Ausente nas Subidas anteriores à 0.17. */
  technical?: string;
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
  /** Quando o agente começou sozinho a corrigir esta falha: nunca duas vezes para a mesma execução. */
  autoFixAt?: string;
  /** Quando o app rodou de novo, sozinho, esta execução que falhou por instabilidade: nunca duas vezes. */
  autoRetryAt?: string;
  /** Esta execução é a repetição de outra que falhou por instabilidade: ela não é repetida de novo. */
  retryOf?: string;
  /** Senha ou chave que apareceu no log que o Maestro leu (`domain/delivery/log-secrets`). */
  logLeak?: RunLogLeak;
  /** O número que o Azure deu à execução (20261215.3). */
  number?: string;
  /** Quando terminou, se já terminou. */
  finishedAt?: string;
  /** Cancelada no Azure: o status fica `failed`. */
  canceled?: true;
  /** O stage (id) parado esperando uma aprovação no Azure. */
  awaitingApproval?: string;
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

/* ------------------------------------------------- erro em produção vira card */

/** O que aconteceu com um erro em produção: esperando a pessoa, virando card, no agente de bug, deixado de lado. */
export type IncidentStatus =
  /** Visto, esperando a pessoa decidir (PRODUCAO_ERRO_CARD em "propor"). */
  | 'new'
  /** A tarefa foi criada; o card e o agente de bug estão a caminho. */
  | 'working'
  /** A tarefa, o card e o fluxo de bug começaram. */
  | 'started'
  /** A pessoa deixou de lado ("Não é nada"). */
  | 'ignored'
  /** Não deu para criar a tarefa ou o card: `problem` diz por quê. */
  | 'failed';

/**
 * Um alarme do CloudWatch que disparou em produção, fora ou dentro da janela
 * de uma Subida: vira a tarefa (e o card) de bug, com os erros dos logs e a
 * provável causa, e o agente de bug começa por ela.
 */
export interface ProductionIncident {
  id: string;
  /** O nome do alarme (ou do monitor do Datadog). */
  alarm: string;
  /** Quem avisou: um alarme do CloudWatch (o padrão, quando ausente) ou um monitor do Datadog. */
  source?: IncidentSource;
  /** Onde ver o alarme na ferramenta que avisou (o monitor no Datadog). */
  link?: string;
  /** O motivo, nas palavras do CloudWatch (ou a consulta do monitor do Datadog). */
  reason?: string;
  /** Desde quando o alarme está em alarme: com o nome, é o que torna um disparo único. */
  since: string;
  /** Quando o app viu. */
  detectedAt: string;
  /** Os erros nos logs de produção perto do disparo. */
  logs: HealthLogErrors[];
  /** A Subida que provavelmente causou, e o commit dela mais suspeito. */
  cause?: IncidentCause;
  /** O sistema do card: o da Subida suspeita, ou o que o nome do alarme diz. */
  systemId?: string;
  status: IncidentStatus;
  taskId?: string;
  /** O alarme voltou ao normal sozinho. */
  clearedAt?: string;
  problem?: string;
  /** A sala de guerra, quando o incidente foi aceito: linha do tempo, status para o time e o relatório no fim. */
  war?: IncidentWar;
}

/** Uma anotação da pessoa na linha do tempo do incidente. */
export interface IncidentNote {
  id: string;
  at: string;
  text: string;
  by?: string;
}

/** A sala de guerra de um erro em produção (`domain/delivery/war-room`). */
export interface IncidentWar {
  openedAt: string;
  by?: string;
  notes: IncidentNote[];
  /** As mensagens de status que a pessoa copiou para o time, as mais novas primeiro. */
  updates: Array<{ at: string; text: string }>;
  /** O hotfix começado daqui. */
  hotfixTaskId?: string;
  closedAt?: string;
  /** O que quem usa sentiu, nas palavras da pessoa ao fechar. */
  impact?: string;
  report?: IncidentReport;
}

/** O relatório pós-incidente: escrito pela IA (ou pelas regras, sem ela) quando o incidente fecha. */
export interface IncidentReport {
  status: 'writing' | 'done';
  at: string;
  by: 'ai' | 'rules';
  summary: string;
  impact: string;
  cause: string;
  lessons: string[];
  /** O que fazer para não repetir: cada uma pode virar card no Azure. */
  actions: IncidentAction[];
}

export interface IncidentAction {
  id: string;
  title: string;
  why?: string;
  taskId?: string;
  problem?: string;
}

/* ------------------------------------------------ custo da AWS por sistema */

/** O custo da AWS por dia, agrupado pela tag de custo (AWS_CUSTO_TAG), lido do Cost Explorer (`domain/delivery/aws-cost`). */
export interface AwsCostReading {
  at: string;
  tagKey: string;
  unit: string;
  /** Um dia por entrada ("2026-12-10"), com o custo de cada valor da tag ("" = sem a tag). */
  days: Array<{ day: string; costs: Record<string, number>; estimated?: boolean }>;
  problem?: string;
}

/** Quem avisou do erro em produção. */
export type IncidentSource = 'cloudwatch' | 'datadog';

/** A provável causa de um erro em produção: a Subida mais recente antes dele e o commit mais suspeito. */
export interface IncidentCause {
  releaseId: string;
  release: string;
  /** Quando ela ficou no ar. */
  liveAt: string;
  suspect?: { repository: string; sha: string; subject: string; taskId?: string };
  confidence?: ReleaseDiagnosis['confidence'];
}

/* ------------------------------------------- dependências velhas ou com falha */

/** De onde vem a biblioteca: npm (Node), NuGet (.NET), PyPI (Python) ou Go. */
export type DependencyEcosystem = 'npm' | 'nuget' | 'pypi' | 'go';

/** Quão grave é uma falha conhecida, como a base de falhas (OSV) diz. */
export type VulnerabilitySeverity = 'critical' | 'high' | 'medium' | 'low' | 'unknown';

/** Uma falha de segurança conhecida numa versão de uma biblioteca. */
export interface Vulnerability {
  /** "GHSA-xxxx" ou "CVE-2026-1234". */
  id: string;
  summary?: string;
  severity: VulnerabilitySeverity;
  /** A primeira versão sem a falha, quando se sabe. */
  fixedIn?: string;
  url?: string;
}

/** Uma biblioteca que um repositório usa, a versão dele e a mais nova. */
export interface Dependency {
  name: string;
  ecosystem: DependencyEcosystem;
  /** O arquivo que a declara, relativo ao repositório ("package.json", "src/Api/Api.csproj"). */
  manifest: string;
  current: string;
  latest?: string;
  /** O quanto está atrás da mais nova. */
  behind?: 'major' | 'minor' | 'patch';
  vulnerabilities: Vulnerability[];
  /** Só para desenvolver e testar (devDependencies). */
  dev?: boolean;
}

/** O que o agente de dependências mudou num repositório: uma branch, um commit por biblioteca que passou nos testes, e o pull request. */
export interface DependencyUpdate {
  runId: string;
  status: 'running' | 'done' | 'failed';
  startedAt: string;
  finishedAt?: string;
  /** O que está fazendo agora ("Testando axios 1.8.2"). */
  progress?: string;
  branch?: string;
  /** O comando de teste que decidiu. */
  testCommand?: string;
  /** As que passaram nos testes e foram para o pull request. */
  applied: Array<{ name: string; from: string; to: string }>;
  /** As que quebraram os testes (ou a instalação) e ficaram de fora, com o fim da saída. */
  leftOut: Array<{ name: string; from: string; to: string; why: string }>;
  pullRequest?: { id: number; url: string };
  problem?: string;
}

/** As dependências de um repositório, conferidas de tempos em tempos. */
export interface DependencyReport {
  repositoryId: string;
  repository: string;
  status: 'checking' | 'done' | 'failed' | 'not-cloned';
  checkedAt?: string;
  items: Dependency[];
  /** Os arquivos lidos (package.json, .csproj, requirements.txt, go.mod). */
  manifests?: string[];
  problem?: string;
  update?: DependencyUpdate;
}

/* ---------------------------------------------------- serviços no Datadog */

/** Como um monitor do Datadog está agora, em palavras do app. */
export type DatadogMonitorState = 'alert' | 'warn' | 'nodata' | 'ok' | 'other';

/** Um monitor do Datadog, só o que o app usa. */
export interface DatadogMonitor {
  id: number;
  name: string;
  state: DatadogMonitorState;
  /** Os serviços do monitor (as etiquetas service:…). */
  services: string[];
  /** Quando disparou pela última vez. */
  triggeredAt?: string;
  /** A consulta do monitor, para dizer o que ele olha. */
  query?: string;
  /**
   * Os grupos do monitor (um por fila, função, host…), lidos só dos monitores
   * que pedem atenção. `name` é a chave do Datadog: "queuename:pedidos-dlq,functionname:pagar".
   */
  groups?: DatadogMonitorGroup[];
}

/** Um grupo de um monitor do Datadog e como ele está. */
export interface DatadogMonitorGroup {
  name: string;
  state: DatadogMonitorState;
  triggeredAt?: string;
}

/** A saúde de um serviço no Datadog: o pior estado dos monitores dele e os erros nos logs da última hora. */
export interface DatadogServiceHealth {
  name: string;
  state: Exclude<DatadogMonitorState, 'other'>;
  /** Os monitores do serviço que estão em alerta ou em aviso, pelo nome. */
  firing: string[];
  /** Quantos monitores olham o serviço. */
  monitors: number;
  /** Erros nos logs na última hora, e na hora antes dela (para dizer se está subindo). Ausente sem acesso aos logs. */
  errors?: number;
  errorsBefore?: number;
}

/** O que o app leu do Datadog da última vez: fica só na memória e é lido de novo a cada poucos minutos. */
export interface DatadogReading {
  readAt: string;
  /** O site do Datadog (datadoghq.com, datadoghq.eu…), para os links. */
  site: string;
  /** O ambiente olhado (a etiqueta env:…), quando a pessoa disse um. */
  env?: string;
  services: DatadogServiceHealth[];
  /** Os logs não puderam ser lidos (sem a permissão de ler logs): os erros por serviço ficam de fora. */
  logs: 'ok' | 'no-access';
  /** Por que a última leitura não deu, quando não deu: as anteriores continuam valendo. */
  problem?: string;
}
