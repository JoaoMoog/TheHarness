import type { CloseStep } from '../domain/tasks/trail';
import type {
  AgentModelChoice,
  BrainNote,
  CapturedImage,
  AttachedFile,
  CloneProblem,
  ConsentKind,
  ConnectableId,
  EnvironmentId,
  ExplainTarget,
  FindingVerdict,
  FocusHow,
  Heard,
  InboxItem,
  InboxSource,
  LocalAiPurpose,
  NoteKind,
  PendingItem,
  PipelineRun,
  PipelineStage,
  Release,
  RepositoryDef,
  Settings,
  SystemDef,
  Task,
  TaskDraft,
  TaskStage,
  ReviewVote,
  ReviewVoteResult,
  DatabaseColumn,
  DatabaseDraft,
  DatabaseTable,
  DbeaverScan,
  QueryResult,
} from '../domain/model';
import type { Snapshot } from '../domain/snapshot';
import type { DeadBranchRepo } from '../domain/delivery/branch-health';
import type { PipelinePick } from '../domain/delivery/release-desk';
import type { SwitchInput, TodaySuggestion } from '../domain/control/thread';
import type { CloudAsk } from '../domain/cloudformation/model';
import type { RehearsalTarget } from '../domain/proof/model';
import type { DemoRequest, DemoScript } from '../domain/delivery/demo-script';
import type { HistoryAnswer } from '../domain/control/history';
import type { ChatContext, ChatReply, ChatRequest, ChatRequestDraft, ChatTurn } from '../domain/chat/model';
import type { Recipe, RecipeSkip, RecipeStepKind } from '../domain/habits/recipes';
import type { Pin } from '../domain/habits/pins';
import type { Retro, RetroMetric } from '../domain/rituals/retro';
import type { CommandReading } from '../domain/control/command';
import type { CardSlice } from '../domain/tasks/slicing';
import type { ParentOption, SpokenCreated, SpokenDraft } from '../domain/tasks/spoken-cards';
import type { CardResearch } from '../domain/tasks/card-research';
import type { SessionDecision } from '../domain/vscode/sessions';
import type { ReorgAnswer, ReorgChange, ReorgMemory, ReorgQuestion, ReorgRemember, ReorgSession } from '../domain/tasks/reorganize';
import type { DeleteTaskHow } from '../domain/tasks/card-required';
import type { BranchFrom } from '../domain/tasks/naming';
import type { SolveInput } from '../domain/ai/agent-solve';
import type { WeekPlan } from '../domain/delivery/week-plan';
import type { FirstDayGuide } from '../domain/brain/first-day';
import type { AlertGroup } from '../domain/control/alerts';
import type { RiskFacts } from '../domain/delivery/risk';
import type { ReleaseContents } from '../domain/delivery/release-contents';
import type { TaskCommits } from '../domain/tasks/task-board';
import type { CardStateResult, CardStatus } from '../domain/tasks/cards';
import type { AssignResult, AllCardsAnswer, AllCardsQuery, AllCardsFacets, CardPerson } from '../domain/tasks/all-cards';
import type { SpecLists } from '../domain/ai/spec';
import type { Premortem } from '../domain/delivery/premortem';
import type { ReleaseRunbook } from '../domain/delivery/runbook';
import type { DbPackage, DbPackageEnvironment } from '../domain/delivery/db-package';
import type { TimelineDay } from '../domain/control/time-machine';
import type { CardForecast } from '../domain/tasks/forecast';
import type { LocalSettings, TransferPartId, TransferPartSummary, TransferProblem, TransferResult } from '../domain/settings/transfer';

export type { Snapshot };


export interface NewInboxItem {
  text: string;
  from?: string;
  source: InboxSource;
  systemId?: string;
  images?: CapturedImage[];
  /** Os anexos que não são print (17/12), já guardados pelo `saveAttachment`. */
  files?: AttachedFile[];
  /** As mensagens do chat de que ele foi feito, quando o leitor as reconheceu. */
  messageIds?: string[];
}

/** Uma correção numa tarefa, feita na própria tarefa. Um valor vazio apaga aquilo a que ele se refere. */
export interface TaskPatch {
  title?: string;
  summary?: string;
  acceptance?: string[];
  systemId?: string | null;
  priority?: 1 | 2 | 3;
  dueOn?: string | null;
  requestedBy?: string;
}

export interface InboxItemPatch {
  text?: string;
  from?: string;
}

export interface NewPendingItem {
  text: string;
  from?: string;
  source: InboxSource;
}

export interface RunPipelineInput {
  pipelineId: string;
  branch: string;
  upToStageId: string;
  taskId?: string;
  /** Etapas que a pessoa tirou, mesmo antes do "até" (Gestão de release). */
  skipStageIds?: string[];
}

export interface StartTaskInput {
  taskId: string;
  /** Os repositórios que esta tarefa muda; cada um recebe a branch da tarefa. */
  repositoryIds: string[];
  /** A branch a criar, com o mesmo nome em todos os repositórios. */
  branch: string;
  /** De onde ela parte. Sem isto, de produção. */
  from?: BranchFrom;
}

/** O que "Começar" fez nos repositórios: onde a branch ficou esperando o checkout, e o que abriu. */
export interface StartTaskResult {
  /** Repositórios com arquivos mudados: a branch foi criada, e o checkout fica para a pessoa. */
  keptChanges: string[];
  /** O que abriu: o VS Code, a pasta, ou nada (sem repositórios, ou no exemplo). */
  editor: 'vscode' | 'folder' | 'none';
}

/** O que "Clonar" fez: os nomes clonados, e os que não deram, com o motivo. */
export interface ClonedRepositories {
  cloned: string[];
  failed: Array<{ name: string; problem: CloneProblem }>;
}

export interface ConnectInput {
  /** O endereço da organização, digitado no card do Azure. */
  org?: string;
  /** A resposta a "Em quais projetos você trabalha?" */
  projects?: string[];
  /** Os repositórios marcados de cada projeto novo, pelo nome. Um projeto que não está aqui usa todos. */
  repositories?: Record<string, string[]>;
  /** O projeto que só guarda os cards de todos (vazio: cada projeto guarda os seus). Ausente: fica como está. */
  cardsProject?: string;
  /** Copilot e Microsoft 365: entrar com um código digitado no site, em vez de entrar pelo navegador. */
  deviceCode?: boolean;
  /** GitHub Copilot: qual conta (github.com, ghe.com ou EMU pelo login da Microsoft) e, com ghe.com, o endereço. */
  githubLogin?: 'github' | 'ghe' | 'entra';
  githubHost?: string;
  /** Microsoft 365: o ID do app que a TI da empresa registrou, digitado no card. */
  clientId?: string;
  /** AWS: a região e o perfil do AWS CLI, digitados no card. Vazio apaga. */
  region?: string;
  profile?: string;
  /** AWS: "browser" entra pelo login da AWS no navegador (o app faz o aws login); "profile" usa o perfil ou as chaves. */
  awsLogin?: 'browser' | 'profile';
  /** Datadog: o site da conta (datadoghq.com, datadoghq.eu…), escolhido no card. O token vai à parte, cifrado. */
  datadogSite?: string;
  /** Datadog: o endereço que a pessoa usa no navegador (https://suaempresa.datadoghq.com), colado no card. O site vem dele. */
  datadogUrl?: string;
  /** Datadog: "browser" entra pelo login do Datadog no navegador (o recomendado); "token" usa o token (ou as chaves) guardado. */
  datadogLogin?: 'browser' | 'token';
}

/** Como a pessoa resolve uma nota que espera por ela. */
export type ReviewChoice = 'keep' | 'drop' | 'both';

export interface NoteInput {
  /** Presente para mudar uma nota que já existe. */
  id?: string;
  text: string;
  /** O que a nota diz; uma nota nova sem isso diz como algo funciona. */
  kind?: NoteKind;
  systemId?: string;
  repositoryIds?: string[];
  paths?: string[];
}

/** Como o card vai ficar no Azure, mostrado antes de ser criado. */
export interface CardPreview {
  project: string;
  board: string;
  type: string;
  /** O que o card vai dizer, campo por campo, com os nomes que o Azure mostra. */
  fields: Array<{ label: string; value: string }>;
  /** A mudança exata enviada ao Azure, para quem quiser ver. */
  technical: string;
}

export interface ImportedConfiguration {
  applied: number;
  /** Os nomes deixados de fora: desconhecidos, secretos ou com um valor que não serve. */
  skipped: string[];
}

export interface PromoteInput {
  taskId: string;
  environment: EnvironmentId;
  /** Data e hora ISO. Quando presente, a subida só fica agendada. */
  scheduledFor?: string;
  /** Subir mesmo durante um aviso de homologação: o motivo, que vai como comentário no card do aviso. */
  noticeOverride?: string;
  /** Homologação: entra na fila (um por vez por repositório), com o ensaio da junção antes de subir. */
  queue?: boolean;
  /** A pipeline e as etapas escolhidas na Gestão de release. */
  pipelines?: PipelinePick[];
}

export interface HomologNoticeInput {
  /** O projeto do Azure DevOps onde o card do aviso fica. */
  project: string;
  /** ISO. */
  start: string;
  /** ISO. */
  end: string;
  reason: string;
}

export interface ConsentInput {
  taskId: string;
  kind: ConsentKind;
  /** O cliente que deu o de acordo, ou o dev que autorizou. */
  by: string;
  /** A conversa colada do Teams, ou o motivo da autorização. */
  evidence: string;
}

export interface RescheduleReleaseInput {
  releaseId: string;
  /** Data e hora ISO, no futuro. Sem ela, a Subida sobe agora. */
  scheduledFor?: string;
  /** Num dia congelado, o motivo para subir mesmo assim; sem ele, a Subida é recusada. */
  freezeOverride?: string;
  /** Para onde a Subida vai, com o mesmo nome em todos os repositórios. Sem isto, a branch de produção de cada um. */
  target?: string;
}

export interface ReleaseInput {
  taskIds: string[];
  /** Data e hora ISO. Quando presente, a Subida só fica agendada. */
  scheduledFor?: string;
  /** Num dia congelado, o motivo para subir mesmo assim; sem ele, a Subida é recusada. */
  freezeOverride?: string;
  /** Para onde a Subida vai, com o mesmo nome em todos os repositórios. Sem isto, a branch de produção de cada um. */
  target?: string;
  /** O pré-mortem visto ao agendar; com `watch`, o app vigia os sinais depois que ela ficar no ar. */
  premortem?: Premortem;
  /** O passo a passo conferido pela pessoa: a ordem e a hora de cada passo. */
  runbook?: ReleaseRunbook;
  /** A pipeline e as etapas escolhidas na Gestão de release. */
  pipelines?: PipelinePick[];
  /** Produção antes das 18 h: o motivo da subida emergencial. */
  emergency?: string;
}

/** As horas de uma tarefa num dia, conferidas pela pessoa, para o campo Completed Work do card. */
export interface HoursEntry {
  taskId: string;
  /** O dia local, "2026-11-25". */
  day: string;
  hours: number;
  /** A estimativa do card: com ela, o trabalho restante baixa para o que sobra. */
  estimate?: number;
}

/** O que aconteceu com as horas de uma tarefa: somadas no card (com o total que ele ficou), ou recusadas, nas palavras do Azure. */
export interface HoursResult {
  taskId: string;
  ok: boolean;
  total?: number;
  said?: string;
}

/** O resumo de uma tarefa para a passagem de bastão: escrito pela IA, ou pelas regras (sem IA, ou quando ela não respondeu). */
export interface HandoffDraft {
  taskId: string;
  summary: string;
  by: 'ai' | 'rules';
}

export interface HandoffInput {
  /** O colega, como o Azure o reconhece: o e-mail, de preferência. */
  to: string;
  items: Array<{ taskId: string; summary: string }>;
}

export interface HandoffResult {
  taskId: string;
  ok: boolean;
  said?: string;
}

/**
 * O único contrato entre as telas e quem quer que as alimente. O protótipo
 * responde a ele a partir da memória; o motor vai responder por IPC. As telas
 * nunca sabem com qual dos dois estão falando.
 */
/** Um lado de "Comparar com outro modelo": o que o modelo disse que faria, o custo, o tempo e a nota do juiz. */
export interface ModelComparisonSide {
  /** O modelo pedido (como os Ajustes guardam: "nome#effort=..."). */
  model: string;
  /** O modelo que respondeu, quando o Copilot diz. */
  answered?: string;
  status: 'done' | 'failed';
  said?: string;
  findings?: number;
  files?: number;
  credits: number;
  seconds: number;
  /** A nota do juiz, de 0 a 10, e por quê. */
  score?: number;
  why?: string;
  problem?: string;
}

export interface ModelComparison {
  agent: string;
  taskId: string;
  /** O atual primeiro, depois o outro. */
  sides: [ModelComparisonSide, ModelComparisonSide];
}

/** O AGENTS.md que o Cérebro propôs, para a pessoa conferir e editar antes de mandar para aprovar. */
export interface AgentsMdProposal {
  repositoryId: string;
  repository: string;
  text: string;
  /** `ai`: o Copilot escreveu, com o Cérebro; `rules`: as regras, sem IA. */
  by: 'ai' | 'rules';
  /** O repositório já tem um AGENTS.md: o proposto atualiza. */
  exists: boolean;
  /** Para que branch o PR vai. */
  target: string;
}

/** A resposta de "Quem pega este card": a chance de cada fluxo, a mais alta primeiro. */
export type WhoTakesCard =
  | { kind: 'answered'; model: string; picks: Array<{ flowId: string; certainty: number }> }
  /** A conta ainda não tem as perguntas rápidas (prévia do Copilot). */
  | { kind: 'unavailable' }
  | { kind: 'no-ai' }
  | { kind: 'failed' };

export interface MaestroApi {
  /** Precisa devolver o mesmo objeto até alguma coisa mudar. */
  getSnapshot(): Snapshot;
  subscribe(listener: () => void): () => void;

  addInboxItem(input: NewInboxItem): Promise<InboxItem>;
  /** Corrige o que um pedido diz ou quem pediu, para quando ele foi pego da tela sem o texto. */
  editInboxItem(id: string, patch: InboxItemPatch): Promise<void>;
  discardInboxItem(id: string): Promise<void>;
  /** Um pedido vira uma tarefa escrita pela pessoa, a partir de `draft`. */
  convertInboxItem(id: string, draft: TaskDraft): Promise<Task>;
  /**
   * "Virar tarefa": a IA escreve a tarefa a partir do pedido (com regras simples
   * quando há `withoutAi` ou quando não há IA), e o código da tarefa é lido
   * quando dá. `null` quando o pedido sumiu.
   */
  makeTask(inboxId: string, options?: { withoutAi?: boolean }): Promise<Task | null>;
  /** "Desfazer" numa tarefa que o app fez: ela some, e o pedido volta para a Caixa de entrada como estava. */
  undoTask(taskId: string): Promise<void>;
  /** Uma correção feita na própria tarefa. */
  editTask(taskId: string, patch: TaskPatch): Promise<void>;
  /**
   * Exclui a tarefa do Maestro. Com `azure`, o card dela também é excluído no
   * Azure DevOps (vai para a Lixeira do projeto); com `maestro`, o card fica lá
   * e não volta para a lista.
   */
  deleteTask(taskId: string, how: DeleteTaskHow): Promise<void>;

  /** Põe um pedido dentro de uma tarefa, como algo que ainda falta fazer nela. */
  attachRequestToTask(inboxId: string, taskId: string): Promise<PendingItem>;
  /** O desfazer exato de `attachRequestToTask`: a pendência volta para a Caixa de entrada. */
  detachPending(pendingId: string): Promise<InboxItem>;
  addPending(taskId: string, input: NewPendingItem): Promise<PendingItem>;
  setPendingDone(pendingId: string, done: boolean): Promise<void>;
  removePending(pendingId: string): Promise<void>;

  /** Move uma tarefa à mão, para quando nada está conectado para dizer onde ela está. */
  moveTask(taskId: string, stage: TaskStage): Promise<void>;
  /** Cria a branch da tarefa em cada repositório e a pasta dela no computador. */
  startTask(input: StartTaskInput): Promise<StartTaskResult>;
  /** Abre os repositórios da tarefa no editor. */
  openTaskInEditor(taskId: string): Promise<StartTaskResult['editor']>;
  /** Guarda onde a pessoa parou, para a tarefa poder ser retomada depois. */
  saveStoppedNote(taskId: string, note: string): Promise<void>;

  /* A tarefa em que a pessoa está agora. */

  /** "Fazer agora": a partir de agora, é a tarefa em que a pessoa está. Nada é cronometrado. */
  focusTask(taskId: string, how?: FocusHow): Promise<void>;

  /* "O fio" (`domain/control/thread`): uma coisa por vez, sem perder onde parou. */

  /** O rascunho do fio de uma tarefa antes de sair dela: onde parou e o próximo passo, pela IA (o Copilot) quando dá. Nada é guardado. */
  draftThread(taskId: string): Promise<{ note?: string; step?: string; by: 'ai' | 'rules' }>;
  /** Guarda o fio da tarefa de que a pessoa sai (onde parou, próximo passo) e, se a troca foi por prioridade, guarda-a para voltar. Não troca a tarefa atual. */
  switchThread(input: SwitchInput): Promise<void>;
  /** O próximo passo pequeno de uma tarefa, escrito pela pessoa (vazio tira). */
  setNextStep(taskId: string, text: string): Promise<void>;
  /** Pede à IA o próximo passo e o guarda; null sem IA. */
  suggestNextStep(taskId: string): Promise<string | null>;
  /** "Feito": o passo vai para o "Feito hoje" e a IA sugere o seguinte (null sem IA). */
  finishNextStep(taskId: string): Promise<string | null>;
  /** Tira uma tarefa da lista de voltar. */
  unparkTask(taskId: string): Promise<void>;
  /** "Anotar para depois", sem sair da tarefa. */
  addLater(text: string, taskId?: string): Promise<void>;
  dropLater(id: string): Promise<void>;
  /** As tarefas de hoje (até três) e o plano mínimo. */
  /** As de hoje sugeridas: pelo Copilot, olhando as sessões do VS Code, os commits e os cards; sem ele, pelas regras. Nada é guardado. */
  suggestTodayPlan(): Promise<TodaySuggestion>;
  chooseToday(taskIds: string[], minimal?: string, said?: { why?: Record<string, string>; headline?: string }): Promise<void>;
  /** "Hoje não": a pergunta não volta hoje. */
  skipToday(): Promise<void>;
  /** "A ordem mudou": aceitar a tarefa entre as de hoje, ou manter como está. */
  acceptOrderChange(taskId: string): Promise<void>;
  keepOrder(taskId: string): Promise<void>;
  /** "Ainda é a mais importante?" "Sim": a pergunta volta só daqui a 90 minutos. */
  stillOnTask(taskId: string): Promise<void>;
  /** Como "Concluir" move o card da tarefa ("Active" para "Resolved"), mostrado antes. `null` se não há card a mover. */
  previewConclude(taskId: string): Promise<{ from: string; to: string } | null>;
  /** "Concluir": a tarefa está feita. O card se move como mostrado, e a tarefa vai junto quando o Azure aceita. */
  concludeTask(taskId: string): Promise<void>;
  /** Um card pelo número (da pessoa ou de cima, como um Épico): o estado, para onde o processo deixa ir agora e os filhos com o estado de cada um. `null` sem Azure. */
  cardStatus(cardId: number): Promise<CardStatus | null>;
  /** Muda o estado de um card para um que a pessoa escolheu, só se ele ainda estiver na revisão `rev`. As tarefas do card acompanham. */
  setCardState(cardId: number, state: string, rev: number): Promise<CardStateResult>;
  /** "Todo o board" (Tarefas): os cards de qualquer pessoa nos boards à vista, com os filtros (vários estados, pessoa ou sem responsável, ano, tipo). `null` sem Azure. Só leitura. */
  allCards(query: AllCardsQuery, systemId?: string | null): Promise<AllCardsAnswer | null>;
  /** Os estados e tipos dos processos e as pessoas dos boards à vista, para os filtros e para "Pôr responsável". `null` sem Azure. */
  allCardsFacets(systemId?: string | null): Promise<AllCardsFacets | null>;
  /** "Pôr responsável", depois do "Confirmar" da pessoa: cada card vai para a pessoa só se ainda estiver como foi lido. */
  assignCards(cardIds: number[], person: CardPerson): Promise<AssignResult[]>;
  /** "Desfazer" depois que o card se moveu sozinho: ele volta, e a tarefa deixa de ser aquela em que a pessoa está. */
  undoCardMove(taskId: string): Promise<void>;
  requestReview(taskId: string): Promise<void>;
  /** Sugestões de como testar um repositório (do package.json, .csproj, pom.xml...), para o aviso "não achei como testar". */
  suggestTestCommands(repositoryId: string): Promise<string[]>;
  /** "Enviar alterações": os commits da branch da tarefa vão para o servidor. Devolve, por repositório, os arquivos que ficaram sem commit. */
  sendTaskChanges(taskId: string): Promise<Array<{ repository: string; uncommitted: number }>>;
  /** "Reverter a Subida": abre, em cada repositório, um pull request para produção que desfaz o que ela levou, e sobe quando ele entrar. */
  rollbackRelease(releaseId: string): Promise<void>;
  /** "Card bem escrito": os critérios de aceite sugeridos vão para a tarefa e para o card, com "Como testar" abaixo. */
  completeCard(taskId: string): Promise<void>;
  /** As dúvidas da pré-validação viram um comentário no card, para quem pediu. */
  askCardAuthor(taskId: string): Promise<void>;
  /**
   * "Horas no card": soma as horas conferidas ao campo Completed Work do card de
   * cada tarefa (uma vez por dia: o que já foi não vai de novo). O que o Azure
   * recusar volta nas palavras dele, tarefa por tarefa.
   */
  sendHours(entries: HoursEntry[]): Promise<HoursResult[]>;
  /** "Passagem de bastão": o resumo de cada tarefa, pela IA quando `ai` e ela pode ler o sistema; senão, pelas regras. Nada muda. */
  draftHandoff(taskIds: string[], to: string, options?: { ai?: boolean }): Promise<HandoffDraft[]>;
  /** Passa os cards para o colega: o resumo vira comentário no card, e o card passa a ser dele. A tarefa sai da sua lista. */
  handOff(input: HandoffInput): Promise<HandoffResult[]>;
  /** "Critérios viram testes": a IA lê o código e escreve os cenários e os testes que ainda falham (sem IA, só os cenários). */
  writeAcceptanceTests(taskId: string): Promise<void>;
  stopAcceptanceTests(taskId: string): Promise<void>;
  /** Cria os arquivos de teste dos critérios na branch aberta da tarefa, sem commit. Um arquivo que já existe fica. */
  placeAcceptanceTests(taskId: string): Promise<void>;
  /** "Conferir a mudança": mede o tamanho (e a nota de risco) e procura quem pode ser afetado. Só Git e Cérebro, nada de IA. */
  checkChange(taskId: string): Promise<void>;
  /** A pessoa olhou a lista de quem pode ser afetado (ou desmarcou). */
  markImpactChecked(taskId: string, checked: boolean): Promise<void>;
  /** Marca (ou desmarca) um item manual da lista de pronto da tarefa. */
  tickDoneItem(taskId: string, itemId: string, done: boolean): Promise<void>;
  /** "Como dividir?": sugere partes menores para um PR grande (a IA só vê nomes e tamanhos de arquivos). */
  suggestSplit(taskId: string): Promise<void>;
  /** Avisar quem pediu que chegou em produção: a pessoa copiou a mensagem (`told`), ou disse que não precisa (`skipped`). */
  tellRequester(taskId: string, how: 'told' | 'skipped'): Promise<void>;
  /** O roteiro da demo da sprint: o que subiu no período, na ordem e com o que mostrar (pela IA, quando há). Fica guardado. */
  makeDemoScript(request: DemoRequest): Promise<DemoScript>;
  /** A IA propõe como a página do sistema na wiki do Azure DevOps fica depois da tarefa. Nada é gravado. */
  proposeWiki(taskId: string, path?: string): Promise<void>;
  /** Grava na wiki a proposta aprovada (com o texto que a pessoa ajustou). O que o Azure recusar volta nas palavras dele. */
  publishWiki(taskId: string, content: string): Promise<{ ok: true } | { ok: false; said: string }>;
  /** Deixa a wiki como está: a proposta sai da lista. */
  dismissWiki(taskId: string): Promise<void>;
  /** "Pergunte ao histórico": a resposta, só com o que o app guarda, e os registros de onde ela saiu. */
  askHistory(question: string): Promise<HistoryAnswer>;
  /* A conversa com o Maestro (`application/chat`). */

  /** Uma pergunta no chat: a resposta só com os fatos do app (pelo Copilot, modelo básico; sem ele, pelas regras), dizendo de onde saiu. Nada muda. */
  chatAsk(input: { text: string; context: ChatContext; recent?: ChatTurn[] }): Promise<ChatReply>;
  /** O chat pediu para escrever fora do app: o pedido fica esperando o "Aprovar" (no chat e no sino). Nada é enviado. */
  requestFromChat(draft: ChatRequestDraft, asked: string): Promise<ChatRequest>;
  /** Muda o texto de um pedido do chat que ainda espera aprovação. */
  editChatRequest(id: string, text: string): Promise<void>;
  /** "Aprovar e enviar": o pedido do chat vai (a mensagem no Teams, o comentário no card, o card do erro). O que der errado volta como erro e fica no pedido. */
  approveChatRequest(id: string): Promise<void>;
  /** "Não enviar": o pedido do chat sai da fila, sem enviar nada. */
  refuseChatRequest(id: string): Promise<void>;

  /* ------------- o Maestro aprende com você e para o time (0.50.0) */
  /** Guarda (ou muda) uma receita: os passos ligados e o nome. */
  saveRecipe(input: { id?: string; name: string; steps: RecipeStepKind[] }): Promise<Recipe>;
  removeRecipe(id: string): Promise<void>;
  /** "Agora não" (volta em uma semana) ou "Nunca sugerir isso", pela chave dos passos. */
  snoozeRecipe(key: string, how: 'later' | 'never'): Promise<void>;
  /** Junta os pedidos da receita para uma Subida em "Para aprovar", como um lote. Nada sai sem aprovação. */
  runRecipe(recipeId: string, options?: { releaseId?: string; cardImage?: string }): Promise<{ created: number; skipped: RecipeSkip[]; batchId?: string }>;
  /** A pessoa fez um passo de receita fora do que o app vê sozinho (copiou as notas, copiou o cartão). */
  didThis(step: RecipeStepKind, releaseId: string): Promise<void>;
  /** Fixa uma pergunta da conversa como bloco da Sala (no máximo 3; `replace` troca um). */
  pinQuestion(question: string, options?: { replace?: string }): Promise<{ ok: true; pin: Pin } | { ok: false; why: 'full' | 'not-understood' }>;
  unpin(id: string): Promise<void>;
  /** A pessoa usou o bloco: ele não sai por falta de uso. */
  usedPin(id: string): Promise<void>;
  /** Monta a retrospectiva de `days` dias; com `ai`, o Copilot reescreve as perguntas. */
  makeRetro(days: number, options?: { ai?: boolean }): Promise<Retro>;
  saveRetroAgreement(input: { text: string; metric: RetroMetric }): Promise<void>;
  /** Um post no grupo do time: vira pedido em "Para aprovar". Sem grupo escolhido, `Error('no-team-group')`. */
  postToTeam(input: { origin: 'daily' | 'retro' | 'notes' | 'delivery'; text: string; image?: string; releaseId?: string }): Promise<ChatRequest>;
  /* IA que pensa antes e ver o tempo (15/12, ideias 4 a 8). */

  /** Especificação antes do código: a IA (ou as regras, sem ela) escreve a folha da tarefa; `asked` pede outra versão. Volta quando está pronta. Nada sai do app. */
  writeSpec(taskId: string, asked?: string): Promise<void>;
  /** Guarda o que a pessoa mudou na folha (volta a pedir aprovação). */
  saveSpec(taskId: string, lists: SpecLists): Promise<void>;
  /** "Aprovar": a folha vale para o agente de código; os critérios de pronto entram na aba Qualidade. */
  approveSpec(taskId: string, lists: SpecLists): Promise<void>;
  /** Joga fora a folha da tarefa. */
  dropSpec(taskId: string): Promise<void>;
  /** O pré-mortem de uma Subida antes de agendar: os três jeitos mais prováveis de dar errado, com sinal e plano. Nada é guardado. */
  premortemFor(input: { taskIds: string[] }): Promise<Premortem>;
  /** O passo a passo de uma Subida antes de agendar: a ordem e a hora de cada passo, pelas regras ou pelo Copilot. Nada é guardado. */
  runbookFor(input: { taskIds: string[]; premortem?: boolean }): Promise<ReleaseRunbook>;
  /** Guarda o passo a passo mudado de uma Subida que ainda não começou. */
  saveRunbook(input: { releaseId: string; runbook: ReleaseRunbook }): Promise<void>;
  /** O pacote H (homologação) ou N (produção) de banco: os scripts da entrega num arquivo, com a volta comentada. Só lê o Git; nada roda no banco. */
  dbPackageFor(input: { environment: DbPackageEnvironment; taskIds: string[]; releaseId?: string }): Promise<DbPackage>;
  /** Marca (ou desmarca) um passo da pessoa como feito: o Maestro segue para o próximo. */
  markRunbookStep(input: { releaseId: string; stepId: string; done: boolean }): Promise<void>;
  /** Lê de novo o Git dos repositórios (todos, sem `repositoryIds`) para os arquivos quentes, quando a leitura está velha (ou com `force`). */
  readHotspots(input?: { repositoryIds?: string[]; force?: boolean }): Promise<void>;
  /** Quer (ou não quer mais) alguém como revisor do pull request da tarefa: entra primeiro quando ele abrir. Nada é enviado agora. */
  wantReviewer(taskId: string, name: string, wanted: boolean): Promise<void>;
  /** A máquina do tempo: os dias com retrato da Sala e os retratos de um dia (o mais novo, sem `day`). Só leitura. */
  timeMachine(day?: string): Promise<TimelineDay>;
  /** "Quando fica pronto?": a previsão com chance de uma Feature ou Épico, pelo ritmo do time. Só leitura do Azure. */
  forecastCard(cardId: number, options?: { fresh?: boolean }): Promise<CardForecast>;
  /** "Peça ao Maestro", quando a regra fixa não entende: o Copilot (modelo barato) lê o pedido; o app confere a ordem antes de mostrar. Nada acontece sem a pessoa confirmar. */
  understandCommand(text: string): Promise<CommandReading>;
  /** Uma tarefa concluída há muito tempo: traz de volta do arquivo o que os agentes fizeram nela. */
  bringBackArchived(taskId: string): Promise<void>;
  /* Aprender (`application/learning`): as regras que a revisão aprendeu e a origem dos bugs. */

  /** "Virar regra do time": a regra (com o texto que a pessoa ajustou) entra no "deve" do revisor de código e no Cérebro. */
  adoptLesson(key: string, rule?: string): Promise<void>;
  /** "Não é regra": a sugestão sai da lista. */
  dismissLesson(key: string): Promise<void>;
  /** Desfaz a decisão: uma regra adotada sai do revisor e do Cérebro; uma deixada de lado volta a ser sugerida. */
  dropLesson(key: string): Promise<void>;
  /** O bug veio desta entrega (`confirmed`), não veio (`dismissed`), ou volta a ser só uma sugestão (`null`). Nada vai para o Azure. */
  judgeBugOrigin(bugTaskId: string, originTaskId: string, verdict: 'confirmed' | 'dismissed' | null): Promise<void>;
  /**
   * A busca do "Fica dentro de" no Azure (17/12), para quando o card de cima não
   * está na lista lida: pelo número ou por palavras do título, no projeto de cards
   * do sistema. Devolve também os pais de cada um (para a trilha). Só lê.
   */
  searchSpokenParents(input: { systemId?: string; text: string }): Promise<ParentOption[]>;
  /** "Criar card falando": o que a pessoa disse vira o rascunho de um ou mais cards (tipo, título, descrição, onde fica na árvore). Nada vai para o Azure. */
  understandSpokenCards(input: {
    text: string;
    systemId?: string;
    /**
     * O card já escrito (uma tarefa só do Maestro, um pedido que a IA já entendeu, uma sessão do VS Code). Com a IA
     * ligada, ele é o material de onde a IA escreve o card completo no padrão do board; sem ela, vai como está.
     * `facts` são fatos a mais para a IA (branch, commits, arquivos, há quanto tempo), uma linha cada.
     */
    ready?: { title: string; summary: string; acceptance: string[]; type?: string; facts?: string[] };
    /** O pedido de "Minhas tarefas" que vira card: dele vêm quem pediu, o prazo, a prioridade e os prints. */
    inboxId?: string;
    /** A tarefa só do Maestro que ganha o card: dela vêm quem pediu, o prazo e a prioridade. */
    taskId?: string;
    /** O que a pessoa anexou ao anotar (17/12), quando o texto vai direto para o card: no lugar dos anexos do pedido. */
    images?: CapturedImage[];
    files?: AttachedFile[];
  }): Promise<SpokenDraft>;
  /**
   * Guarda um anexo escolhido pela pessoa (17/12), na pasta do app: um print (PNG, JPEG, GIF, WebP) volta como
   * `image`, o resto (PDF, planilha, log...) como `file`. `null`: um tipo que o app não guarda, ou grande demais.
   */
  saveAttachment(input: { name: string; type: string; data: string }): Promise<{ image?: CapturedImage; file?: AttachedFile } | null>;
  /**
   * "Cards que chegam prontos" (17/12): enquanto a pessoa confere o rascunho, o agente busca cards parecidos no
   * board, pedidos repetidos, onde mexer no código, as tabelas do banco, o erro em produção (num Bug) e quanto as
   * parecidas levaram. Só lê: nada vai para o Azure, e o banco só é consultado pelo nome das tabelas.
   */
  researchCard(input: { title: string; summary: string; type: string; said?: string; systemId?: string; inboxId?: string; taskId?: string }): Promise<CardResearch>;
  /**
   * "Já existe?": um comentário num card que já existe (o parecido), com o pedido. É o clique da pessoa no modal:
   * vai na hora. Devolve o endereço do card.
   */
  commentOnExistingCard(input: { cardId: number; text: string; inboxId?: string }): Promise<{ url?: string }>;
  /**
   * "Rascunhos prontos" (ideia 1): o rascunho que o Maestro deixou pronto em "Para aprovar", para abrir no modal
   * e conferir antes de criar (em vez de aprovar direto).
   */
  draftOfRequest(requestId: string): Promise<SpokenDraft | null>;
  /**
   * Cria no Azure os cards do rascunho conferido, cada um debaixo do pai escolhido (ou, sem o Azure ligado, guarda
   * como pedidos em "Minhas tarefas"). Um card recusado para os seguintes: `problem` diz o que o Azure disse.
   */
  createSpokenCards(draft: SpokenDraft): Promise<{ created: SpokenCreated[]; problem?: string }>;
  /**
   * "Reorganizar o board": lê os cards da pessoa no Azure e devolve o panorama do PO e as perguntas, cada uma com as
   * mudanças que cada resposta propõe. Só leitura: nada vai para o Azure.
   */
  reorganizeStart(input?: { systemId?: string | null }): Promise<ReorgSession>;
  /** O que a pessoa respondeu (escrito ou falado) a uma pergunta do PO, em mudanças propostas. Nada vai para o Azure. */
  reorganizeAnswer(input: { question: ReorgQuestion; said: string }): Promise<ReorgAnswer>;
  /**
   * A memória do Reorganizar: guarda o que a pessoa respondeu ("não sou responsável", "deixar como está") ou esquece
   * o que ela pediu. Fica só neste computador. Devolve a memória como ficou.
   */
  reorganizeRemember(input: { add?: ReorgRemember[]; forget?: Array<{ cardId: number; kind?: ReorgMemory['kind'] }> }): Promise<ReorgMemory[]>;
  /**
   * As mudanças escolhidas viram pedidos "Para aprovar", num lote. Com `apply`, a pessoa aprovou ali mesmo: cada uma é
   * aplicada no Azure, uma de cada vez, e o que falhar fica dito (e no sino, para tentar de novo).
   */
  reorganizeSubmit(input: { changes: ReorgChange[]; apply: boolean }): Promise<{
    batchId?: string;
    results: Array<{ changeId: string; requestId: string; status: 'waiting' | 'done' | 'failed'; problem?: string }>;
  }>;
  /** Lê de novo as sessões do Copilot no VS Code e no Copilot CLI (só leitura do disco) e liga cada uma. */
  /**
   * "Tempo real": monta o lote das horas de um dia (padrão: hoje) em "Para aprovar": as horas de cada tarefa pelas
   * sessões, commits e pipelines, e o estado do card quando o dia sugere. Nada vai ao Azure sem a aprovação.
   */
  proposeRealTime(input?: { day?: string }): Promise<{ count: number; batchId?: string }>;
  /**
   * O caminho do card (17/12): liga uma execução de pipeline ou uma branch de
   * fora do Maestro a uma tarefa (`taskId`), diz que não é trabalho (`none`), ou
   * desfaz (`null`). Só neste computador.
   */
  decideTrailLink(key: string, value: string | null): Promise<void>;
  /** Monta o pedido de ligar no card do Azure as branches, os commits, as execuções e os PRs da tarefa ("Para aprovar"). */
  proposeCardLinks(taskId: string): Promise<{ count: number; waiting?: boolean }>;
  /** "Fechar o card": o resumo final, concluir, mostrar no Azure e avisar quem pediu, num lote em "Para aprovar". */
  proposeCloseCard(taskId: string, steps: CloseStep[]): Promise<{ count: number; batchId?: string; noChatWith?: string }>;
  /* O piloto do card (18/12, `domain/tasks/pilot`). */
  /** Ideia 2: o resumo do card para o Copilot e o código aberto no editor (a tela copia o resumo). */
  pilotBriefing(taskId: string): Promise<{ text: string; editor: 'vscode' | 'folder' | 'none' }>;
  /** Ideia 4: usar a resposta que chegou (tira a pendência; o card ganha o comentário, com aprovação) ou descartar. */
  pilotUseAnswer(taskId: string, use: boolean): Promise<{ started: boolean }>;
  /** Ideia 5: a tarefa filha "Corrigir homologação", com o plano, em "Para aprovar". */
  proposeHomologFix(taskId: string): Promise<{ count: number; waiting?: boolean }>;
  /** Ideia 7: quem pediu disse que não ficou certo: vira um pedido novo, ligado ao card. */
  pilotRedo(taskId: string): Promise<void>;
  /** Ideia 7: a resposta de quem pediu já foi tratada (o card fechou por outro caminho). */
  pilotHandled(taskId: string): Promise<void>;
  /** Ideia 9: o card depende de outro sistema: esperar por ele, propor o card no board deles, ou "não depende". */
  pilotDependency(taskId: string, systemId: string, action: 'wait' | 'card' | 'not'): Promise<{ count: number }>;
  /** Ideia 8: esquecer um costume do rascunho. */
  forgetDraftHabit(id: string): Promise<void>;
  /** Ideia 10: a conversa do Teams para o resumo do "Para aprovar" (`null` desliga). */
  setTeamsApprovals(input: { chatId: string; chatName: string } | null): Promise<void>;
  /** Ideia 10: manda o resumo agora. */
  sendApprovalsNow(): Promise<{ sent: boolean }>;
  /** O número ou o link do pacote H/N ou do chamado do SRE num passo da Subida (`null` tira). Vai para os cards como comentário, com aprovação. */
  setRunbookRef(input: { releaseId: string; stepId: string; text: string | null }): Promise<{ count: number }>;
  refreshCodeSessions(): Promise<void>;
  /**
   * O que a pessoa decidiu sobre uma sessão: ligar a uma tarefa (ou a um card recém-criado), "não precisa de card",
   * ou `null` para esquecer. Só neste computador: nada vai para o Azure.
   */
  decideCodeSession(input: { sessionId: string; link: Pick<SessionDecision, 'taskId' | 'cardId' | 'noCard'> | null }): Promise<void>;
  /**
   * "Registrar no card": um comentário no card da tarefa com o resumo da sessão (pedidos, branch, commits). Vira um
   * pedido "Para aprovar"; com `apply`, a pessoa aprovou ali mesmo e ele vai na hora.
   */
  commentCodeSession(input: { sessionId: string; apply: boolean }): Promise<{ status: 'no-card' | 'waiting' | 'done' | 'failed'; requestId?: string; problem?: string }>;
  /** "Fatiar o card grande": a IA (ou as regras) propõe as partes. Nada vai para o Azure. */
  proposeSlices(taskId: string): Promise<void>;
  /** Guarda as partes como a pessoa deixou (título, critérios, ordem). */
  saveSlices(taskId: string, slices: CardSlice[]): Promise<void>;
  /** Cria um card filho no Azure para cada parte, com a ordem como predecessor. O que o Azure recusar volta como erro. */
  createSlices(taskId: string): Promise<{ created: number }>;
  /** Deixa o card como está: a proposta sai. */
  dismissSlices(taskId: string): Promise<void>;
  /** O plano de quem faz o quê na semana, pelos cards abertos do time (e pela IA, quando há). Fica guardado. */
  makeWeekPlan(): Promise<WeekPlan>;
  /** Passa o card para quem o plano sugeriu, no Azure. O que o Azure recusar volta nas palavras dele. */
  assignPlanCard(cardId: number): Promise<{ ok: true } | { ok: false; said: string }>;
  /** O guia do primeiro dia de quem chega, para um sistema. Fica guardado. */
  makeFirstDay(input: { systemId: string; newcomer?: string }): Promise<FirstDayGuide>;
  /**
   * Liga o ambiente de teste de um PR (ou da branch de uma tarefa) pela pipeline do time.
   * Não liga se já há um, se o repositório não foi configurado ou se passaria do teto do mês.
   */
  startPrEnvironment(key: string): Promise<{ ok: true } | { ok: false; reason: 'cap' | 'already' | 'not-configured' | 'refused'; said?: string }>;
  /** Desliga o ambiente (a pipeline com action=destroy). */
  stopPrEnvironment(id: string): Promise<void>;
  /** "Ainda estou usando": o relógio do desligar por falta de uso recomeça. */
  keepPrEnvironment(id: string): Promise<void>;
  /** Roda de novo uma pipeline que quebrou por instabilidade (a pessoa aprovou na caixa "Para aprovar"). */
  retryFlakyRun(runId: string): Promise<void>;
  /** "Já resolvi" no aviso de senha ou chave no log da pipeline: só fecha o aviso, nada muda no Azure. */
  resolveLogLeak(runId: string): Promise<void>;
  /** Anexa o dossiê da tarefa ao card do Azure, como uma versão nova (`domain/tasks/dossier`). */
  attachDossier(taskId: string): Promise<void>;
  /** Lê os alertas de segurança do Azure dos repositórios da tarefa, só lendo (`domain/quality/security-alerts`). */
  checkSecurityAlerts(taskId: string): Promise<void>;
  /** "Pedir correção" de um alerta: vai para "Para aprovar"; aprovado, o agente corrige pelo Copilot da pessoa. */
  askSecurityFix(taskId: string, repository: string, alertId: number): Promise<void>;
  /** Desiste do pedido de correção de um alerta. */
  cancelSecurityFix(taskId: string): Promise<void>;
  /** Manda ao card da tarefa o que espera para ir: a coluna, as notas do dia e o que veio do grupo de homologação (a pessoa aprovou). */
  sendCardChanges(taskId: string): Promise<void>;
  /** Recusa coisas da caixa "Para aprovar": elas somem até mudarem (`domain/control/room` dismissKeyOf). */
  dismissApprovals(keys: string[]): Promise<void>;
  /** Um comentário da pessoa no card da tarefa (no Azure); sem card, fica só no histórico da tarefa. Devolve onde ficou. */
  commentOnCard(taskId: string, text: string): Promise<'card' | 'task'>;
  /**
   * Para a previsão de risco antes de subir: o que as tarefas mudam sobre a
   * branch do ambiente e por onde os bugs já passaram, segundo o Git. A nota
   * é feita com `scoreRisk`, para a hora escolhida. Não muda nada.
   */
  assessRisk(input: { taskIds: string[]; environment: EnvironmentId }): Promise<RiskFacts>;
  /**
   * "O que sobe": o que uma Subida leva para produção, por repositório, lido do
   * Git: os arquivos (de produção até o commit guardado) e os pacotes de
   * dependência que entram, mudam ou saem. Não muda nada.
   */
  releaseContents(releaseId: string): Promise<ReleaseContents>;
  /** A tela "Tarefas": os commits da branch da tarefa em cada repositório dela, lidos do Git deste computador. Não muda nada. */
  taskCommits(taskId: string): Promise<TaskCommits>;
  promote(input: PromoteInput): Promise<void>;
  /** O ensaio da junção (homologação, uma tarefa) ou da Subida (produção, as tarefas juntas), numa pasta à parte deste computador. */
  rehearse(input: { taskIds: string[]; environment: 'hml' | 'prod' }): Promise<void>;
  /** Planta pequenos defeitos nas linhas que a tarefa mudou e vê quantos os testes pegam. */
  plantDefects(taskId: string): Promise<void>;
  /** O agente confere no git se o trabalho de cada tarefa já está na homologação e em produção (só lê). */
  checkReach(taskIds: string[]): Promise<void>;
  /** As branches mortas dos repositórios clonados (só lê). */
  findDeadBranches(): Promise<DeadBranchRepo[]>;
  /** Pede para apagar branches mortas: espera em "Para aprovar". */
  askDeleteBranches(input: { repositoryId: string; branches: Array<{ name: string; sha: string; why: 'merged' | 'old' }> }): Promise<void>;
  /** A revisão da IA segurou o pull request de uma subida: a pessoa manda subir mesmo assim, e ele junta sozinho. */
  promoteAnyway(taskId: string, environment: EnvironmentId): Promise<void>;
  /** A IA revisa de novo o pull request de uma subida (depois de uma correção na branch da tarefa). */
  reviewPromotionAgain(taskId: string, environment: EnvironmentId): Promise<void>;
  /** Pede ao agente redator o roteiro de teste do cliente e o marca como enviado. */
  sendTestScript(taskId: string): Promise<void>;
  recordClientValidation(taskId: string, result: 'approved' | 'rejected'): Promise<void>;
  /** Guarda o de acordo para produção, com a evidência, e o escreve como comentário no card. */
  recordConsent(input: ConsentInput): Promise<void>;
  /** Monta a Subida para produção: uma branch de release por repositório, com só os commits destas tarefas. */
  createRelease(input: ReleaseInput): Promise<Release>;
  /** Desiste de uma Subida que ainda não entrou: agendada, em conflito ou que falhou. */
  /** A conferência do que vai segurou a Subida: a pessoa viu os achados e manda seguir, com o motivo. */
  acceptReleaseGuard(releaseId: string, reason: string): Promise<void>;
  cancelRelease(releaseId: string): Promise<void>;
  /** Muda a hora de uma Subida que espera (agendada ou perdida). Sem hora, ela sobe agora. */
  rescheduleRelease(input: RescheduleReleaseInput): Promise<void>;

  runPipeline(input: RunPipelineInput): Promise<PipelineRun>;
  /** Guarda os nomes simples e os ambientes que a pessoa deu às etapas de uma pipeline. */
  savePipelineStages(pipelineId: string, stages: PipelineStage[]): Promise<void>;

  saveSystem(system: SystemDef): Promise<void>;
  /**
   * Diz qual projeto do Azure só guarda os cards de todos (vazio: cada projeto
   * guarda os seus). Ele sai de tudo que é de código, e os cards de cada
   * sistema passam a morar nele (`domain/connections/cards-project`).
   */
  setCardsProject(project: string): Promise<void>;
  saveRepository(repository: RepositoryDef): Promise<void>;
  /** As branches de cada repositório, como estão no Azure, para escolher de onde partir ou para onde subir. Por id do repositório. */
  repositoryBranches(repositoryIds: string[]): Promise<Record<string, string[]>>;
  saveSettings(patch: Partial<Settings>): Promise<void>;

  /* Conexões. O que o "Conectar" está fazendo aparece no `step` da conexão; um problema, no `problem` dela. */

  /** Começa o "Conectar", ou responde à etapa que ele está esperando. */
  connect(id: ConnectableId, input?: ConnectInput): Promise<void>;
  /** Para um "Conectar" em andamento, ou encerra uma conexão. O que foi configurado (sistemas, notas) fica. */
  disconnect(id: ConnectableId): Promise<void>;
  /** Prova que a conexão funciona: uma chamada barata ao Azure; uma pergunta pequenininha à IA ("Testar IA"). */
  testConnection(id: ConnectableId): Promise<void>;
  /** Pede de novo ao provedor de IA (o em uso, ou o dado) a lista de modelos da conta da pessoa, para cada agente usar o dele. */
  refreshAiModels(provider?: 'copilot'): Promise<void>;
  /** Procura de novo os repositórios neste computador. */
  findRepositories(): Promise<void>;
  /**
   * Clona do Azure os repositórios dos sistemas que ainda não estão neste
   * computador (ou só os indicados), na pasta dos repositórios, e já os liga
   * aos sistemas. Diz o que clonou e o que não deu, com o motivo.
   */
  cloneRepositories(repositoryIds?: string[]): Promise<ClonedRepositories>;
  /**
   * Anota o que o Azure e a IA responderam, sem segredos e com as palavras
   * trocadas por x e 9, e abre a pasta. Só no app de computador.
   */
  saveDiagnostics?(): Promise<void>;
  /** Abre a pasta do segundo cérebro, onde cada nota é um arquivo Markdown. Só no app de computador. */
  openBrainFolder?(): Promise<void>;
  /** Só no app de computador: o endereço e a configuração do VS Code (com o token) do Maestro como servidor MCP; `null` com ele desligado. */
  mcpConfig?(): Promise<{ url: string; config: string } | null>;
  /**
   * Uma rodada da IA local agora, sem esperar o computador descansar.
   * Só no protótipo: o app faz isso sozinho enquanto o computador descansa.
   */
  pretendLocalAiRound?(): Promise<void>;
  removeSystem(id: string): Promise<void>;

  /* Ajustes › Administração. */

  /** Guarda um valor que não é segredo; `null` volta ao padrão. */
  setVariable(name: string, value: string | null): Promise<void>;
  /**
   * Guarda um segredo. O valor só vai, não volta: ele nunca aparece no
   * snapshot. Só onde os segredos podem ser guardados com segurança (o app de computador).
   */
  setSecret?(name: string, value: string | null): Promise<void>;
  /** A configuração para passar a um colega, sem segredos. */
  exportVariables(): Promise<string>;
  importVariables(text: string): Promise<ImportedConfiguration>;

  /* A pré-validação e o segundo cérebro. */

  /** Põe a IA para ler o pedido da tarefa comparando com o código. Volta na hora; o resultado aparece na tarefa. */
  prevalidateTask(taskId: string): Promise<void>;
  cancelPrevalidation(taskId: string): Promise<void>;
  /** "Validar com IA": a IA segue o cenário da tarefa pelo código, só lendo, e diz se ele acontece. */
  validateWithAi(taskId: string): Promise<void>;
  /** "Pode iniciar": a IA corrige numa branch fix/ nova, o app grava, envia e abre o pull request ligado ao card. */
  /** A correção pela IA, numa branch própria, com o pull request (rascunho com `draft`). `why`: o que ela corrige, para a tarefa contar. */
  startFix(taskId: string, options?: { draft?: boolean; why?: 'bug' | 'build' | 'security' | 'screen-test' }): Promise<void>;
  /** "Escrever roteiro de teste": o especialista em teste lê a tarefa e o código e escreve os testes manuais. Volta na hora. */
  writeTestPlan(taskId: string): Promise<void>;
  /** Anexa a planilha do roteiro de teste ao card da tarefa no Azure, com um comentário avisando. */
  attachTestPlan(taskId: string): Promise<void>;
  /** "Atualizar com a dev": junta a branch de desenvolvimento na da tarefa, só neste computador. Diz o que aconteceu em cada repositório. */
  updateTaskBranch(taskId: string): Promise<Array<{ repository: string; result: 'merged' | 'up-to-date' | 'conflict' | 'dirty'; conflicts: string[] }>>;
  /** Lê de novo, agora, o que o time está fazendo e os avisos de homologação. */
  refreshTeam(): Promise<void>;
  /** Lê de novo, agora, as últimas execuções de cada pipeline no Azure DevOps. */
  refreshPipelineRuns(): Promise<void>;
  /** Marca um aviso de homologação para o time: um card no Azure DevOps que todo mundo vê. */
  createHomologNotice(input: HomologNoticeInput): Promise<void>;
  /** Encerra um aviso de homologação antes da hora (fecha o card dele). */
  endHomologNotice(noticeId: string): Promise<void>;
  /** "Revisar com a IA": a IA lê o que um pull request em que você é revisor muda e resume para você. Nada vai para o Azure. */
  reviewWithAi(id: string): Promise<void>;
  /** O seu voto num pull request em que você é revisor, enviado ao Azure DevOps como no botão dele. O que o Azure recusar volta nas palavras dele. */
  voteOnReview(id: string, vote: ReviewVote): Promise<ReviewVoteResult>;
  /** "Explica pra mim": a IA diz em linguagem simples o que um commit, pull request ou falha muda e o impacto. Volta na hora; a explicação aparece em `explanations`. */
  explain(target: ExplainTarget): Promise<void>;
  /**
   * "Novidades": sem esperar, a IA resume o que mudou desde a última visita (do
   * sistema escolhido, ou de todos com `null`) e explica o que mudou no texto dos
   * cards. Não faz nada quando já resumiu as mesmas novidades. O resumo aparece em `briefing`.
   */
  refreshNews(systemId?: string | null): Promise<void>;
  /** "Visto": as novidades passam a contar a partir de agora, e as mudanças nos cards saem. */
  seenNews(): Promise<void>;
  /** "Entendi": a pessoa viu o que mudou no card da tarefa. */
  seenCardChange(taskId: string): Promise<void>;
  /* Os agentes automáticos (`domain/ai/autopilot`). */

  /**
   * Um recado do card lido pela IA: `apply` põe na tarefa (critérios novos ou
   * uma pendência), `reply` escreve a resposta no card (o rascunho da IA, ou
   * `text`), `dismiss` deixa de lado.
   */
  cardMessageAction(taskId: string, messageId: number, action: 'apply' | 'reply' | 'dismiss', text?: string): Promise<void>;
  /** "Usar a resolução da IA": o conflito com a dev que a IA resolveu entra na branch da tarefa, só neste computador. */
  useBranchResolution(taskId: string, repositoryId: string): Promise<void>;
  /** "Enviar ajustes e respostas": os ajustes que a IA fez para a revisão vão para o pull request, e cada conversa é respondida. */
  sendReviewReplies(taskId: string): Promise<void>;
  /** Para o agente que está trabalhando na tarefa. */
  stopAgentWork(taskId: string, work: 'reproduction' | 'fix' | 'testPlan'): Promise<void>;
  /** "Comparar com outro modelo": o modelo atual do agente e `other` leem o mesmo card, só lendo. Nada é escrito; volta quando os dois terminam. */
  compareModels(input: { agent: string; taskId: string; other: string }): Promise<ModelComparison>;
  /** "Escrever AGENTS.md": o Cérebro (com o Copilot, ou as regras) escreve o arquivo do repositório. Nada sai do app. */
  proposeAgentsMd(repositoryId: string): Promise<AgentsMdProposal>;
  /** "Mandar para aprovar": o AGENTS.md conferido vira um pedido em "Para aprovar"; aprovado, abre o PR. */
  sendAgentsMd(repositoryId: string, text: string): Promise<void>;
  /** Aprova ou recusa o que um agente do VS Code espera (Agent Host Protocol). 'gone': já não esperava. */
  answerVsCodeAgent(pendingId: string, approve: boolean): Promise<'answered' | 'gone'>;
  /** "Quem pega este card": uma pergunta rápida por fluxo de agentes ao modelo de decisão do Copilot. Nada é guardado nem começa. */
  whoTakesCard(taskId: string): Promise<WhoTakesCard>;
  /** "Deixar os agentes fazerem": roda o fluxo de agentes da tarefa (o do tipo do card, ou `flowId`), um agente depois do outro. Volta na hora. */
  runAgentFlow(taskId: string, flowId?: string): Promise<void>;
  /**
   * "Resolver com o agente": guarda a branch de onde ele parte e a pendência.
   * Sem pendência, o fluxo do tipo do card começa; com pendência, a tarefa espera
   * e o estado de pendente do card vira um pedido "Para aprovar".
   */
  solveWithAgent(taskId: string, input: SolveInput): Promise<{ started: boolean; requestId?: string }>;
  /**
   * "Pode começar": a pendência foi respondida e o agente começa a partir da
   * branch guardada. A resposta, quando a pessoa escreve, vira memória do
   * Maestro (passa pelo juiz do Cérebro) e vai no histórico da tarefa.
   */
  startSolve(taskId: string, answer?: string): Promise<void>;
  /** Tira a pendência e o pedido do card que ainda esperava; o agente não começa. */
  dropSolve(taskId: string): Promise<void>;
  /**
   * A esteira (18/12): põe várias tarefas para andar juntas, cada uma na sua
   * pista (planejar, codificar, enviar com o ok, pipeline, testar na dev,
   * homologação). `model`: o de planejar e codificar; ausente, o mais forte da conta.
   */
  startLanes(input: { taskIds: string[]; model?: AgentModelChoice }): Promise<void>;
  /** Um botão da pista: tentar de novo, corrigir com o que faltou na dev, pular o teste, tirar da esteira. */
  laneAction(taskId: string, action: 'retry' | 'fix' | 'skip-test' | 'stop'): Promise<void>;
  /** Troca a pipeline que leva um repositório da pista até a dev (nula: sem pipeline). */
  setLanePipeline(taskId: string, repositoryId: string, pipelineId: string | null): Promise<void>;
  /** Para o fluxo de agentes da tarefa e o agente que estiver trabalhando nele. */
  stopAgentFlow(taskId: string): Promise<void>;
  /** "Pode seguir": o fluxo que esperava a pessoa (ou parou num passo) continua. */
  continueAgentFlow(taskId: string): Promise<void>;
  /** O que a pessoa diz sobre um achado. Uma correção ou uma resposta vira nota; `null` volta atrás. */
  judgeFinding(taskId: string, findingId: string, verdict: FindingVerdict | null): Promise<void>;
  saveNote(input: NoteInput): Promise<BrainNote>;
  removeNote(id: string): Promise<void>;
  /** Desfaz uma mudança do segundo cérebro (e as feitas junto com ela): cada nota volta a ser o que era. */
  undoBrainEvent(eventId: string): Promise<void>;
  /** "Ler de novo": o Cérebro lê de novo um repositório dos projetos escolhidos (ou todos), mesmo sem o código ter mudado. */
  studyBrain(repositoryId?: string): Promise<void>;
  /**
   * Resolve uma nota que espera pela pessoa. Para uma que discorda de outra:
   * `keep` fica com ela (a outra lhe cede o lugar), `drop` a descarta, ou `both`
   * fica com as duas. Para uma cujo arquivo sumiu: `keep` fica com ela sem o
   * arquivo, ou `drop` a descarta.
   */
  resolveReview(noteId: string, choice: ReviewChoice): Promise<void>;
  /** Traz de volta ao uso uma nota que foi arquivada, ou substituída. */
  restoreNote(noteId: string): Promise<void>;

  /* A IA local. */

  /**
   * "Escolher arquivos": a pessoa escolhe os arquivos da IA local; cada um é
   * reconhecido pelo conteúdo, conferido e guardado. O andamento e o resultado
   * aparecem em `localAi`.
   */
  chooseLocalAiFiles(): Promise<void>;
  /** Para uma conferência ou um "Testar" em andamento. */
  cancelLocalAi(): Promise<void>;
  /** Apaga o modelo guardado para este uso, para liberar o disco. */
  removeLocalAi(purpose: LocalAiPurpose): Promise<void>;
  /** "Testar": carrega cada modelo que estiver lá e diz quanto tempo levou e com que velocidade ele trabalha. */
  testLocalAi(): Promise<void>;
  /** "Baixar": o app baixa sozinho o modelo deste uso e o guarda conferido. O andamento aparece em `localAi`. */
  downloadLocalAi(purpose: LocalAiPurpose): Promise<void>;

  /* A voz: o que a pessoa disse, como texto, neste computador. */

  /**
   * Transforma em texto o que a pessoa disse (16.000 amostras por segundo, um
   * canal, no máximo um minuto), com o modelo de voz. O som nunca é guardado.
   * Quando não consegue, a resposta diz por quê, em poucas palavras que as telas conhecem.
   */
  transcribe(samples: Float32Array): Promise<Heard>;
  /** Para a transcrição em andamento. */
  cancelTranscription(): Promise<void>;

  /* Parado e prazos: quem a tarefa espera, a cobrança e o aviso de prazo (`domain/tasks/follow-up`). */

  /**
   * A tarefa passa a esperar alguém. Com `card` (o número ou o endereço de um
   * card de outro projeto ou time), o card é lido do Azure agora e vigiado
   * depois; sem `who`, vale com quem o card está.
   */
  setWaitingOn(taskId: string, input: { who?: string; what?: string; card?: string }): Promise<void>;
  /** "Destravar": a tarefa não espera mais ninguém. */
  clearWaitingOn(taskId: string): Promise<void>;
  /** "Entendi": a pessoa viu que o card que a tarefa espera andou. */
  seenWaitingMove(taskId: string): Promise<void>;
  /** A cobrança foi copiada: fica anotado quando. */
  nudgeCopied(taskId: string): Promise<void>;
  /** Lê de novo os cards de outros times que as tarefas esperam, os que estão na hora. */
  refreshWaitingCards(): Promise<void>;
  /** O aviso de prazo perto destas tarefas saiu hoje: não sai de novo até amanhã. */
  dueWarned(taskIds: string[]): Promise<void>;

  /* Modo foco (`domain/control/focus-mode`). */

  /** "Foco por 1h": os avisos esperam e, com o calendário conectado, o bloco é marcado nele. */
  startFocusMode(minutes?: number): Promise<void>;
  /** Termina o bloco agora (ou na hora marcada, quando chamado depois dela). */
  endFocusMode(): Promise<void>;
  /** "Visto": o resumo do que chegou durante o foco some. */
  dismissFocusSummary(): Promise<void>;

  /* A caixa de avisos e "O que o Maestro fez por você". */

  /** Marca como lidos estes avisos, ou todos. */
  markAlertsRead(ids: string[] | 'all'): Promise<void>;
  /** Volta um aviso para "não lido". */
  markAlertUnread(id: string): Promise<void>;
  /** Silencia (ou volta a ouvir) um grupo de avisos: guardados, sem aviso do Windows nem número no sino. */
  muteAlertGroup(group: AlertGroup, muted: boolean): Promise<void>;
  /** "Desfazer" algo que um agente ou uma automação fez sozinho. Quando não dá, o motivo fica no registro. */
  undoDone(id: string): Promise<void>;

  /* Cards. */

  /** Lê agora os cards da pessoa no Azure, em vez de esperar a próxima verificação. */
  refreshCards(): Promise<void>;

  /* Reuniões. */

  /** Lê agora as reuniões da pessoa no calendário do Microsoft 365. O calendário só é lido. */
  refreshMeetings(): Promise<void>;

  /* Teams. */

  /** Lê agora as mensagens novas das conversas do Teams; o agente do Teams decide o que é pedido. O Teams só é lido. */
  refreshTeams(): Promise<void>;
  /** As conversas em grupo da pessoa no Teams, para escolher o grupo de homologação. */
  homologGroups(): Promise<Array<{ id: string; name: string; members: number; lastMessageAt?: string }>>;
  /**
   * "Postar no grupo do Teams": a tarefa em homologação vai para o grupo de
   * homologação, com o roteiro de teste em Excel (escrito antes, se ainda não
   * há) e quem pediu. Quem testa responde lá; a resposta volta sozinha.
   */
  postToHomologGroup(taskId: string): Promise<void>;
  /** A pessoa viu um card que acabou de chegar. */
  seenCard(taskId: string): Promise<void>;
  /** Como o card da tarefa vai ficar no Azure, mostrado na tarefa antes de ser criado. */
  previewCard(taskId: string): Promise<CardPreview>;
  /** "Criar card": um clique, e o card que a tarefa mostra é criado. Nada é escrito no Azure sem ele. */
  createCard(taskId: string): Promise<void>;
  /** "Ligar a um card": uma tarefa feita antes de o card existir passa a seguir esse card. */
  linkCard(taskId: string, cardId: number): Promise<void>;

  /* Datadog. */

  /** Lê agora os serviços no Datadog (monitores e erros nos logs), em vez de esperar a próxima leitura. Só lê. */
  refreshDatadog(): Promise<void>;

  /* Pôr à prova (`domain/proof`). */

  /** "Conferir de verdade": uma leitura que não muda nada em cada serviço conectado; o resultado fica em `proof.check`. */
  checkForReal(): Promise<void>;
  /** Liga ou desliga o modo ensaio de um serviço: ligado, o que seria escrito lá fora é só mostrado. */
  setRehearsal(target: RehearsalTarget, on: boolean): Promise<void>;
  /** Limpa a lista do que o ensaio segurou. */
  clearRehearsed(): Promise<void>;

  /* Bancos de dados (só leitura). */

  /** Guarda um banco novo ou as mudanças num que já existe; devolve o id. A senha vai à parte, pelo cofre (setSecret). */
  saveDatabase(draft: DatabaseDraft): Promise<string>;
  /** Tira o banco (e a senha dele do cofre). */
  removeDatabase(id: string): Promise<void>;
  /** "Testar": entra, lê a versão, quantas tabelas e se o usuário pode escrever. O resultado fica no banco. */
  testDatabase(id: string): Promise<void>;
  /** As conexões do DBeaver deste computador (sem senhas). */
  findDbeaverConnections(): Promise<DbeaverScan>;
  /** Traz as conexões escolhidas do DBeaver; as senhas vão direto ao cofre. Os agentes começam sem acesso. */
  importDbeaverConnections(picked: Array<{ dbeaverId: string; project: string }>): Promise<{ added: number; withPassword: number }>;
  /** "Experimentar uma consulta": roda um SQL só de leitura, com os limites do banco. Fica no registro. */
  runDatabaseQuery(id: string, sql: string): Promise<QueryResult>;
  /** As tabelas que o usuário do banco vê; `filter` procura no nome. */
  databaseTables(id: string, filter?: string): Promise<DatabaseTable[]>;
  /** As colunas de uma tabela. */
  databaseColumns(id: string, table: string): Promise<DatabaseColumn[]>;
  /** "Analisar com o banco": o analista de dados responde a pergunta consultando os bancos escolhidos, só lendo. */
  analyzeWithDatabase(taskId: string, ask: { question: string; databaseIds: string[] }): Promise<void>;
  /** Para a análise em andamento. */
  stopDataAnalysis(taskId: string): Promise<void>;
  /** "Conferir CloudFormation": o especialista confere os modelos, a conexão da AWS e o rascunho da subida (sem criar nada). */
  checkCloudFormation(taskId: string, ask?: CloudAsk): Promise<void>;
  /** Para a conferência em andamento (o rascunho na AWS é apagado mesmo assim). */
  stopCloudCheck(taskId: string): Promise<void>;
  /**
   * "Retomar": o trabalho de agente que parou quando o app fechou começa de
   * novo, com o que a pessoa tinha pedido. Sem `taskId`, todos os que esperam
   * no Agora. Devolve quantos voltaram.
   */
  resumeInterrupted(taskId?: string): Promise<number>;
  /** "Deixar assim": o trabalho interrompido sai do Agora; o que já tinha sido feito continua na tarefa. */
  leaveInterrupted(taskId?: string): Promise<void>;

  /* Erro em produção vira card. */

  /** "Criar card e chamar o agente": o alarme vira a tarefa de bug, o card no board e o fluxo do agente de bug. */
  makeIncidentCard(incidentId: string): Promise<void>;
  /** "Não é nada": o alarme fica de lado. */
  ignoreIncident(incidentId: string): Promise<void>;

  /* Sala de guerra do incidente e relatório pós-incidente. */

  /** Abre a sala de guerra: a linha do tempo começa a contar o que cada um faz. */
  openWarRoom(incidentId: string): Promise<void>;
  /** Uma anotação na linha do tempo do incidente. */
  addIncidentNote(incidentId: string, text: string): Promise<void>;
  /** A mensagem de status foi copiada para o time: a próxima fica para daqui a INCIDENTE_STATUS_MIN minutos. */
  incidentStatusSent(incidentId: string, text: string): Promise<void>;
  /** Fecha o incidente e escreve o relatório pós-incidente (pela IA, ou pelas regras). */
  closeIncident(incidentId: string, input?: { impact?: string }): Promise<void>;
  /** Cria no Azure os cards das ações do relatório (todas, ou só estas). */
  makeIncidentActionCards(incidentId: string, actionIds?: string[]): Promise<void>;

  /* Hotfix guiado. */

  /** Transforma a tarefa (ou cria a do incidente) em hotfix: a branch sai de produção. Devolve a tarefa. */
  startHotfix(input: { taskId?: string; incidentId?: string }): Promise<{ taskId: string }>;
  /** "Subir agora": o pull request para produção fora da data, com o motivo registrado como exceção. */
  shipHotfix(input: { taskId: string; reason: string }): Promise<void>;
  /** "Levar para a dev" do hotfix que já está no ar (sai sozinho; isto é para tentar de novo). */
  bringBackHotfix(releaseId: string): Promise<void>;

  /* Script de banco com volta. */

  /** A IA sugere o script que desfaz um script de banco da Subida. Nada é salvo: a pessoa confere. */
  suggestDbRevert(input: { releaseId: string; repository: string; path: string }): Promise<{ script: string; note?: string } | null>;
  /** Guarda (ou tira, com script vazio) o script que desfaz um script de banco da Subida. */
  saveDbRevert(input: { releaseId: string; repository: string; path: string; script: string; by: 'ai' | 'person'; note?: string }): Promise<void>;
  /** "Rodei os scripts de volta" do banco, na reversão da Subida. */
  rollbackDatabaseDone(releaseId: string): Promise<void>;

  /* Custo da AWS por sistema. */

  /** Lê agora o Cost Explorer (no máximo uma vez a cada poucos minutos). Só lê. */
  refreshAwsCost(): Promise<void>;

  /* Estimativa pelo histórico. */

  /** Compara a tarefa de novo com as que a pessoa já terminou; com `ai`, a IA escolhe as de fato parecidas. */
  estimateTask(taskId: string, ai?: boolean): Promise<void>;

  /* Bibliotecas velhas ou com falha. */

  /** Confere agora as bibliotecas de um repositório (ou de todos os dos sistemas). Só lê. */
  checkDependencies(repositoryId?: string): Promise<void>;
  /** "Atualizar com o agente": uma branch à parte, uma atualização por vez com os testes, e o pull request do que passou. */
  updateDependencies(repositoryId: string, names?: string[]): Promise<void>;

  /* O próprio app (`application/app/app-actions`). */

  /** "É falso alarme": o que a procura de segredos achou nesta tarefa não para mais os envios dela. */
  allowSecretFindings(taskId: string): Promise<void>;
  /** Fecha o aviso de segredo da tarefa (o que foi liberado continua liberado). */
  dismissSecretScan(taskId: string): Promise<void>;
  /** Os ajustes num arquivo .json, sem segredos: `local` é o que só a janela guarda (a Sala do meu jeito, o tema). */
  exportSettings(local: LocalSettings, parts?: TransferPartId[]): Promise<{ text: string; fileName: string; removed: number }>;
  /** O que há num arquivo de ajustes, para a pessoa escolher. Nada muda. */
  previewSettingsImport(text: string): Promise<SettingsImportPreview>;
  /** Aplica as partes escolhidas de um arquivo de ajustes. A Sala do meu jeito e o tema, a janela aplica. */
  importSettings(text: string, parts: TransferPartId[]): Promise<TransferResult>;
  /** Procura uma versão nova do app agora. */
  checkForUpdates(): Promise<void>;
  /** Fecha o app, instala a versão baixada e abre de novo. */
  installUpdate(): Promise<void>;
  /** Lê de novo a cota do Copilot e os agentes da pipeline, para os avisos de conexão. */
  refreshConnectionWatch(): Promise<void>;
  /** Quando vence um token guardado (o dia, "AAAA-MM-DD"), ou `null` para esquecer. */
  setTokenExpiry(variable: string, day: string | null): Promise<void>;
}

export type SettingsImportPreview =
  | { ok: true; appVersion: string; exportedAt: string; parts: TransferPartSummary[]; room?: unknown; theme?: string }
  | { ok: false; problem: TransferProblem };
