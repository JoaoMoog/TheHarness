/**
 * "Pôr à prova": saber o que funciona com os serviços de verdade.
 *
 * - A conferência (`RealCheckRun`): o botão "Conferir de verdade" faz uma
 *   leitura que não muda nada em cada serviço e diz verde ou vermelho, com o
 *   motivo em português.
 * - O ensaio (`RehearsalTarget`): com a chave ligada, o que escreveria lá fora
 *   (um post no Teams, o estado de um card, um PR, uma Subida) é segurado e
 *   mostrado como "o que o Maestro faria".
 * - O uso real (`RealUse`): quais funções já rodaram de verdade, só neste
 *   computador, e se deram certo da última vez.
 */

/** Onde o ensaio segura o que seria escrito: cada um com a própria chave. */
export type RehearsalTarget = 'azure' | 'git' | 'teams' | 'calendar' | 'aws';
export const REHEARSAL_TARGETS: readonly RehearsalTarget[] = ['azure', 'git', 'teams', 'calendar', 'aws'];

/** A conexão de que uma função depende, como a tela agrupa. */
export type ProofConnection = 'azure' | 'git' | 'teams' | 'calendar' | 'aws' | 'datadog' | 'databases' | 'copilot' | 'bedrock' | 'vscode' | 'updater' | 'internet';

/** Uma função do app que fala com um serviço de fora, do jeito que a pessoa a reconhece. */
export type RealFeatureId =
  | 'azure-read-cards'
  | 'azure-create-card'
  | 'azure-change-card'
  | 'azure-comment'
  | 'azure-attach'
  | 'azure-wiki-read'
  | 'azure-wiki-write'
  | 'azure-read-prs'
  | 'azure-pr'
  | 'azure-pr-comment'
  | 'azure-pr-vote'
  | 'azure-read-pipelines'
  | 'azure-run-pipeline'
  | 'azure-scheduler'
  | 'azure-approval-notice'
  | 'git-push'
  | 'teams-read'
  | 'teams-approval-read'
  | 'teams-post'
  | 'teams-file'
  | 'calendar-read'
  | 'calendar-block'
  | 'aws-alarms'
  | 'aws-logs'
  | 'aws-cost'
  | 'datadog-monitors'
  | 'datadog-logs'
  | 'db-test'
  | 'db-query'
  | 'db-dbeaver'
  | 'aws-cfn-read'
  | 'aws-cfn-change-set'
  | 'copilot'
  | 'skills'
  | 'aws-sign-in'
  | 'polly'
  | 'mcp-server'
  | 'updater'
  | 'libraries';

/** Como uma função foi da última vez que rodou de verdade. Só no computador da pessoa. */
export interface RealUse {
  /** A primeira vez que deu certo. */
  firstOkAt?: string;
  lastOkAt?: string;
  lastFailAt?: string;
  /** O que o serviço disse na última falha, sem segredo nenhum e curto. */
  lastProblem?: string;
  /** A última vez que o ensaio segurou esta função (só as que escrevem). */
  lastRehearsedAt?: string;
}

/** O que o ensaio segurou: o que o Maestro faria, em palavras. */
export interface RehearsedAction {
  id: string;
  at: string;
  /** A última vez que o mesmo pedido voltou (uma fila que tenta de novo): não vira outra linha. */
  lastAt?: string;
  times: number;
  target: RehearsalTarget;
  feature: RealFeatureId;
  /** "Postar no grupo Homologação", "Mudar o card #12". */
  title: string;
  /** O que iria junto: o texto, o estado novo, a branch. Curto. */
  details: string[];
}

/** Como ficou cada leitura da conferência. `warn`: funcionou, com um cuidado (o usuário do banco pode escrever, por exemplo). */
export type CheckStatus = 'waiting' | 'running' | 'ok' | 'warn' | 'fail' | 'skipped';

export type CheckId =
  | 'azure-card'
  | 'azure-pipeline'
  | 'teams-messages'
  | 'teams-approval'
  | 'calendar'
  | 'aws-alarms'
  | 'aws-cost'
  | 'datadog-monitors'
  | 'datadog-logs'
  | 'aws-cloudformation'
  | 'copilot'
  | 'skills'
  | 'aws-account'
  | 'polly'
  | 'mcp-server'
  | 'updater'
  | `database:${string}`;

export interface CheckItem {
  id: CheckId;
  connection: ProofConnection;
  status: CheckStatus;
  /** O que foi lido, quando deu certo ("Card #12: Erro no juros"), ou por que foi pulado. */
  said?: string;
  /** No vermelho: o motivo em português, com o que fazer. */
  reason?: string;
  /** O que o serviço disse, para o diagnóstico. Sem segredo nenhum. */
  detail?: string;
  /** Quanto levou, em milissegundos. */
  ms?: number;
  /** O nome de um banco, quando a leitura é de um banco. */
  label?: string;
}

export interface RealCheckRun {
  startedAt: string;
  finishedAt?: string;
  items: CheckItem[];
}

/** Tudo o que "Pôr à prova" guarda. */
export interface ProofState {
  use: Partial<Record<RealFeatureId, RealUse>>;
  /** As chaves do ensaio: ligada, nada é escrito naquele serviço. */
  rehearsal?: Partial<Record<RehearsalTarget, boolean>>;
  /** O que o ensaio segurou, os mais novos primeiro. */
  rehearsed?: RehearsedAction[];
  /** A última conferência. */
  check?: RealCheckRun;
}

/** Quantas linhas do ensaio ficam guardadas. */
export const REHEARSED_KEEP = 60;
