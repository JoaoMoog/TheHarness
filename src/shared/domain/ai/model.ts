/** O modelo deste contexto: a pré-validação, os agentes e a IA local. O resto do modelo está em `domain/model.ts`. */
import type { AiReviewFinding, AiReviewVerdict } from '../tasks/model';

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
  /** O resumo do que foi lido (`prevalidationKey`): com o mesmo, ler de novo não muda nada e não é pago de novo. */
  key?: string;
  /** Quando a pessoa (ou o Automático) pediu de novo e nada tinha mudado: a leitura anterior foi mantida, sem gastar. */
  keptAt?: string;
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
  | 'pr-failed'
  /** O que o agente escreveu parece ter senha ou chave: nada foi enviado (`domain/review/secret-scan`). */
  | 'secret-found'
  /** Teste de tela: o agente acha que a tela quebrou de verdade, não o teste (`domain/quality/screen-test`). */
  | 'screen-broken'
  /** Teste de tela: o agente mudou o teste, mas ele não passou neste computador. */
  | 'screen-not-passing';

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
  /** A execução da pipeline que quebrou e fez a correção começar. */
  fromRunId?: string;
  /** Começou sozinha, porque o build quebrou (BUILD_CORRECAO_IA=fazer), e não pelo botão. */
  auto?: boolean;
  /** O agente de bug abriu o pull request como rascunho: ele não pede revisão até a pessoa dizer. */
  draft?: boolean;
  /** A revisão da IA do pull request da correção: vai como comentário nele, a pessoa decide. */
  review?: FixReview;
  /** Por que a correção começou, quando não é a correção comum: um alerta de segurança, um teste de tela. */
  why?: 'security' | 'screen-test';
  /** No conserto de teste de tela: o que o agente achou. */
  verdict?: 'test-outdated' | 'app-broken' | 'unsure';
  /**
   * A esteira (18/12): o código ficou pronto só neste computador, nas pastas
   * à parte, esperando o ok da pessoa para ser enviado (`sendHeldFix`).
   */
  held?: Array<{ repositoryId: string; worktree: string }>;
}

/** A IA revisa o pull request que o agente abriu, como revisa o de uma subida. */
export interface FixReview {
  status: 'running' | 'done' | 'failed';
  at: string;
  verdict?: AiReviewVerdict;
  summary?: string;
  findings: AiReviewFinding[];
  credits?: number;
  model?: string;
  /** O que deu errado, quando não deu para revisar ou comentar. */
  detail?: string;
}

/** De que tipo é um caso do roteiro: o que a tarefa pede, uma variação dele, ou algo que já funcionava e não pode quebrar. */
export type TestCaseKind = 'main' | 'variation' | 'regression';

/** Um caso do roteiro de teste manual, escrito para quem não é técnico. */
export interface TestCase {
  /** O que se está testando, em uma frase ("Pagar um pedido com cupom de desconto"). */
  title: string;
  kind: TestCaseKind;
  /** Os dados que a pessoa precisa ter à mão (usuário, pedido, valor). Vazio quando não precisa de nada. */
  data?: string;
  /** O passo a passo, em ordem, com os nomes que aparecem na tela. */
  steps: string[];
  /** O que deve acontecer, para marcar como "Passou". */
  expected: string;
}

/** "Roteiro de teste": o especialista em teste lê a tarefa e o código e escreve os testes manuais para quem vai validar. */
export interface TestPlan {
  runId: string;
  status: AgentWorkStatus;
  startedAt: string;
  finishedAt?: string;
  progress?: string;
  /** Uma ou duas frases dizendo o que mudou e o que o roteiro confere, sem termos técnicos. */
  intro?: string;
  /** O que preparar antes de começar (acesso, perfil, dados), um item por linha. */
  before?: string[];
  cases?: TestCase[];
  /** Quando a planilha foi anexada ao card, e com que nome. Escrever de novo pede um novo anexo. */
  attached?: { at: string; file: string };
  credits?: number;
  model?: string;
  problem?: PrevalidationProblem;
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
  | 'fixer'
  | 'tester'
  /** "Analisar com o banco": responde pedidos de análise consultando os bancos de dados, só lendo. */
  | 'analyst'
  /** "Conferir CloudFormation": confere os modelos, a conexão da AWS e o rascunho da subida (sem criar nada). */
  | 'cloudformation'
  /** O ajudante de leitura: procura no código, com um modelo barato, para o agente caro que o chama, e devolve só o resumo. */
  | 'helper';

/* ------------------------------------------------ os modelos de cada agente */

/** O peso do trabalho de um agente: decide o modelo sugerido para ele. */
export type WorkWeight = 'light' | 'medium' | 'heavy';

/** Quanto o modelo aguenta, nas palavras do provedor (ou deduzido do nome quando ele não diz). */
export type ModelStrength = 'light' | 'balanced' | 'strong';

/** Quanto o modelo custa perto dos outros da mesma lista. */
export type ModelPrice = 'low' | 'medium' | 'high' | 'very_high';

/**
 * Um modelo que a conta da pessoa pode usar, como o provedor o descreve. A
 * Fusion do Copilot e o Automático entram como modelos também: o `id` é o que
 * vai para o provedor ("fusion", "auto") e `tier` é o nível deles.
 */
export interface AiModelInfo {
  id: string;
  name: string;
  tier?: string;
  /** Um roteador (Fusion, Automático): o provedor escolhe o modelo de cada pedido. */
  router?: boolean;
  strength: ModelStrength;
  price?: ModelPrice;
  /** Copilot: quanto ele cobra perto do modelo base (1 = o preço base). */
  multiplier?: number;
  /** US$ por milhão de tokens (entrada, saída): o preço por token que o Copilot informa de cada modelo. */
  dollars?: { input: number; output: number };
  /** Os níveis de raciocínio que o modelo aceita, do mais leve ao mais forte. Vazio: não aceita. */
  efforts?: string[];
  defaultEffort?: string;
  /** A empresa (ou a conta) não liberou: aparece na lista, mas não dá para escolher. */
  disabled?: boolean;
}

/** A lista de modelos que o provedor devolveu, e quando. */
export interface AiModelCatalog {
  fetchedAt: string;
  models: AiModelInfo[];
}

/** O modelo que um agente usa: qual, o nível (Fusion) e o raciocínio. */
export interface AgentModelChoice {
  model: string;
  tier?: string;
  effort?: string;
}

/**
 * O nível do modelo de um agente (0.36.0): Econômico, Equilibrado ou
 * Caprichado. O app escolhe o modelo da lista real do Copilot para o nível, e
 * o nível continua valendo quando a lista muda.
 */
export type ModelLevel = 'economy' | 'balanced' | 'premium';
export const MODEL_LEVELS: readonly ModelLevel[] = ['economy', 'balanced', 'premium'];

/** O nível que a pessoa escolheu em cada agente. Ausente: o do tamanho do trabalho dele. */
export type AgentLevels = Partial<Record<AgentId, ModelLevel>>;

/**
 * Os dois modelos que a pessoa escolhe (18/12): um para código (escrever,
 * corrigir, revisar, criar testes) e um para o resto (resumos, Teams, cards,
 * conversa). Ausente: os de fábrica (a Fusion High e o Haiku 5.5, quando a
 * conta tem).
 */
export type ModelRole = 'code' | 'general';
export type RoleModels = Partial<Record<ModelRole, AgentModelChoice>>;

/** O que a pessoa fixou em cada agente, por provedor (os nomes dos modelos mudam de um para o outro). Ausente: o do nível. */
export type AgentModels = Partial<Record<'copilot', Partial<Record<AgentId, AgentModelChoice>>>>;

/* ------------------------------------------- o jeito de cada agente e os fluxos */

/**
 * O que um agente deve e não deve fazer, nas palavras da pessoa. Cada linha
 * vira uma regra no pedido à IA (`domain/ai/agent-guides`).
 */
export interface AgentGuide {
  /** O que ele deve fazer, uma regra por linha. */
  does: string;
  /** O que ele não deve fazer, uma regra por linha. */
  avoid: string;
}

/** O modelo padrão, que vale para todos os agentes, e o jeito de cada um. Ausente: os textos de fábrica. */
export interface AgentGuides {
  base?: AgentGuide;
  agents?: Partial<Record<AgentId, AgentGuide>>;
}

/** Os agentes que entram num fluxo: os que trabalham numa tarefa, um depois do outro. */
export type FlowAgentId = 'prevalidator' | 'reproducer' | 'fixer' | 'code-reviewer' | 'cloudformation' | 'tester';

/** De que tipo é o trabalho de um card: cada tipo tem o seu fluxo. */
export type WorkKind = 'bug' | 'feature' | 'other';

export interface FlowStep {
  agent: FlowAgentId;
  /** O fluxo para antes deste passo e espera o "Pode seguir" da pessoa. */
  waitForMe?: boolean;
}

/** Uma sequência de agentes para um tipo de trabalho, editável na tela Agentes. */
export interface AgentFlow {
  id: string;
  name: string;
  kind: WorkKind;
  steps: FlowStep[];
}

export type FlowStepStatus = 'pending' | 'running' | 'waiting' | 'done' | 'skipped' | 'failed';

export interface FlowRunStep {
  agent: FlowAgentId;
  status: FlowStepStatus;
  waitForMe?: boolean;
  /** A pessoa já disse "Pode seguir" neste passo. */
  approved?: boolean;
  startedAt?: string;
  finishedAt?: string;
  /** O que o agente achou ou por que parou, numa frase. */
  note?: string;
  /** O agente não trabalhou de novo: o resultado já estava na tarefa. */
  reused?: boolean;
}

/** Um fluxo rodando numa tarefa: em que passo está e o que cada agente deixou. */
export interface FlowRun {
  runId: string;
  flowId: string;
  name: string;
  kind: WorkKind;
  /** `waiting`: parou e espera a pessoa (um passo com "esperar meu ok", ou algo que pede olhar). */
  status: 'running' | 'waiting' | 'done' | 'stopped' | 'failed';
  startedAt: string;
  finishedAt?: string;
  steps: FlowRunStep[];
  /** Por que o fluxo parou, quando parou. */
  note?: string;
  /** O app fechou com o fluxo andando: ele parou aqui e pode ser retomado. */
  interruptedAt?: string;
}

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
  /** Quando o modelo falta: o que o app pode baixar sozinho, o nome e o tamanho. */
  available?: { name: string; bytes: number };
  /** Enquanto o app baixa o modelo sozinho: o andamento, de 0 a 100. */
  downloading?: number;
  /** Por que a última vez que o app tentou baixar o modelo não deu certo. */
  downloadProblem?: LocalAiDownloadProblem;
}

/** Por que um modelo não foi baixado: falta espaço, a rede não deixou, ou chegou outro arquivo. */
export type LocalAiDownloadProblem = 'no-space' | 'offline' | 'wrong-file';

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
