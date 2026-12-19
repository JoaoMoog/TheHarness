import type {
  AgentId,
  AiReviewSeverity,
  AiReviewVerdict,
  CloneProblem,
  ConnectionId,
  ConnectionMethod,
  ConnectionProblemKind,
  ConnectionStatus,
  DocumentKind,
  ExplainLevel,
  FailureCause,
  EnvironmentId,
  FindingSection,
  FixProblem,
  HeardProblem,
  InboxSource,
  LocalAiEngineProblem,
  PrevalidationProblem,
  PromotionStatus,
  Reproduction,
  ReleaseStatus,
  TestCaseKind,
  ReviewStatus,
  RunStatus,
  StageRunState,
  SuspectClue,
  TaskStage,
} from '../domain/model';
import type { RouteStepId } from '../domain/tasks/route';
import type { VariableGroup, VariableProblem } from '../domain/connections/variables';
import type { MicProblem } from '../domain/checkin/voice';
import type { AiSpendKind } from '../domain/tasks/cost';
import type { SpendProviderId } from '../domain/connections/model';
import type { RiskLevel, SensitiveKind } from '../domain/delivery/risk';
import type { BoardFilter, BoardState } from '../domain/delivery/pipeline-board';
import { autopilotTexts } from './textos-autopilot';
import { controlTexts } from './textos-control';
import { questionTexts, roomLayoutTexts } from './textos-ajustes';
import { whatISeeTexts } from './textos-o-que-eu-vejo';
import { helpTexts } from './textos-help';
import { whatsNewTexts } from './textos-whats-new';
import { tourTexts } from './textos-tour';
import { teamTexts } from './textos-team';
import { flowTexts } from './textos-flows';
import { modelTexts } from './textos-models';
import { alertTexts, doneTexts } from './textos-alerts';
import { releaseDetailTexts } from './textos-release-detail';
import { focusModeTexts, followUpTexts } from './textos-follow-up';
import { incidentTexts } from './textos-incidents';
import { datadogTexts } from './textos-datadog';
import { homologGroupTexts } from './textos-homolog-group';
import { awsCostTexts, dbRevertTexts, hotfixTexts, warRoomTexts } from './textos-producao';
import { costsTexts } from './textos-costs';
import { databasesTexts } from './textos-databases';
import { cloudCheckTexts } from './textos-cloudformation';
import { agentSupportTexts } from './textos-agent-support';
import { estimateTexts } from './textos-estimate';
import { dependencyTexts } from './textos-dependencies';
import { organizeTexts } from './textos-organize';
import { salaTexts } from './textos-sala';
import { archiveTexts } from './textos-arquivo';
import { peopleTexts } from './textos-people';
import { learningTexts } from './textos-learning';
import { parallelTexts } from './textos-parallel';
import { prEnvTexts } from './textos-pr-env';
import { appTexts, appVariableHints, appVariableLabels } from './textos-app';
import { usageTexts } from './textos-usage';
import { a11yTexts, rolesTexts } from './textos-roles';
import { qualityTexts } from './textos-quality';
import { functionsTexts, needsMeTexts } from './textos-arrumar';
import { agentListTexts, resumeTexts } from './textos-resume';
import { focoTexts } from './textos-foco';
import { resolverTexts } from './textos-resolver';
import { proofTexts } from './textos-proof';
import { consentTexts } from './textos-consent';
import { clarezaTexts } from './textos-clareza';
import { chatTexts } from './textos-chat';
import { foraDaTelaTexts } from './textos-fora-da-tela';
import { habitsTexts, ritualsTexts } from './textos-habitos';
import { pensarTexts } from './textos-pensar';
import { spokenTexts } from './textos-spoken';
import { reorganizeTexts } from './textos-reorganizar';
import { sessionsTexts } from './textos-sessoes';
import { realTimeTexts } from './textos-tempo-real';
import { trailTexts } from './textos-caminho';
import { tasksScreenTexts } from './textos-tarefas';
import { cardRequiredTexts, deleteTaskTexts } from './textos-card-required';
import { roteiroTexts } from './textos-roteiro';
import { doraTexts, dossierTexts, logSecretTexts, screenTestTexts, securityTexts } from './textos-dezembro';
import { dezembroTexts } from './textos-dezembro-ia';
import { cardsAheadTexts } from './textos-cards-ahead';
import { pilotTexts } from './textos-piloto';
import { attachmentsTexts } from './textos-anexos';
import { mascotTexts } from './textos-mascotes';
import { festiveTexts } from './textos-enfeites';
import { esteiraTexts } from './textos-esteira';
import { subidasTexts } from './textos-subidas';
import { agendarTexts } from './textos-agendar';
import { branchesTexts } from './textos-branches';

/**
 * Todas as palavras que o app mostra, num lugar só, para a linguagem poder ser
 * revisada e mantida simples sem caçar pelas telas.
 *
 * Regras da casa: frases curtas, palavras do dia a dia, botões dizem o que
 * acontece. Palavras que desenvolvedores usam todo dia (branch, PR, pipeline,
 * commit) ficam; jargão interno, não.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/** "02/12/2026 20:00 (horário de Brasília)": para textos que saem do app, como a descrição de um pull request. */
const brasilia = (iso: string): string =>
  `${new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)).replace(',', '')} (horário de Brasília)`;

/** 2,5 e 12: no máximo uma casa decimal, do jeito brasileiro. */
const decimal = (value: number): string => value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

export const t = {
  /** Os agentes automáticos (`textos-autopilot.ts`). */
  autopilot: autopilotTexts,
  /** O trabalho de agente que parou quando o app fechou, e a aba Agentes numa lista (`textos-resume.ts`). */
  resume: resumeTexts,
  /** Uma coisa por vez: o próximo passo, trocar com o fio guardado, as de hoje, avisos juntos (`textos-foco.ts`). */
  foco: focoTexts,
  /** "Resolver com o agente": a branch e a pendência antes de começar (`textos-resolver.ts`). */
  resolver: resolverTexts,
  /** Os mascotes dos agentes: nome, apresentação e fala (`textos-mascotes.ts`). */
  mascots: mascotTexts,
  /** Os enfeites (Natal, Agentes), escolhidos em Ajustes (`textos-enfeites.ts`). */
  festive: festiveTexts,
  /** A esteira: várias tarefas andando juntas, estação por estação (`textos-esteira.ts`). */
  esteira: esteiraTexts,
  /** As subidas numa visão só: quadro até produção, ensaio, fila, nota dos testes, dois modelos (`textos-subidas.ts`). */
  subidas: subidasTexts,
  /** Agendar subidas: o lugar próprio do menu para marcar homologação e produção (`textos-agendar.ts`). */
  agendar: agendarTexts,
  /** Onde está cada subida (o git confere) e as branches mortas (`textos-branches.ts`). */
  branches: branchesTexts,
  agentList: agentListTexts,
  /** A Sala de controle (`textos-control.ts`). */
  control: controlTexts,
  /** As perguntas dos Ajustes (`textos-ajustes.ts`). */
  questions: questionTexts,
  /** "Sala do meu jeito" (`textos-ajustes.ts`). */
  roomLayout: roomLayoutTexts,
  /** "O que eu vejo" e a pergunta do papel (`textos-o-que-eu-vejo.ts`, 0.36.0). */
  whatISee: whatISeeTexts,
  /** O "O que é isso?", o glossário e as telas vazias que ensinam (`textos-help.ts`). */
  help: helpTexts,
  /** "Novidades desta versão" (`textos-whats-new.ts`). */
  whatsNew: whatsNewTexts,
  /** O passeio da primeira vez (`textos-tour.ts`). */
  tour: tourTexts,
  team: teamTexts,
  followUp: followUpTexts,
  focusMode: focusModeTexts,
  /** Os fluxos de agentes e o jeito de cada agente (`textos-flows.ts`). */
  flows: flowTexts,
  /** O modelo de IA de cada agente (`textos-models.ts`). */
  models: modelTexts,
  /** A caixa de avisos (`textos-alerts.ts`). */
  alerts: alertTexts,
  /** "O que o Maestro fez por você" (`textos-alerts.ts`). */
  done: doneTexts,
  /** O detalhe de uma Subida: tudo o que vai para produção (`textos-release-detail.ts`). */
  releaseDetail: releaseDetailTexts,
  /** Erro em produção vira card (`textos-incidents.ts`). */
  incidents: incidentTexts,
  datadog: datadogTexts,
  /** Pôr à prova: a conferência de verdade, o modo ensaio e o que já rodou (`textos-proof.ts`). */
  proof: proofTexts,
  consent: consentTexts,
  clareza: clarezaTexts,
  /** A conversa com o Maestro: o chat flutuante, os pedidos para aprovar, ajustes e "Me mostra onde" (`textos-chat.ts`). */
  chat: chatTexts,
  /** O Maestro fora da tela: barra de tarefas, lupa (Ctrl Alt M) (`textos-fora-da-tela.ts`). */
  foraDaTela: foraDaTelaTexts,
  habits: habitsTexts,
  rituals: ritualsTexts,
  /** IA que pensa antes e ver o tempo: especificação, pré-mortem, arquivos quentes, máquina do tempo e previsão (`textos-pensar.ts`). */
  ...pensarTexts,
  /** "Criar card falando": o microfone que vira card no Azure (`textos-spoken.ts`). */
  spoken: spokenTexts,
  /** Cards que chegam prontos: rascunhos no "Para aprovar", reunião, card em dia e a busca do agente (`textos-cards-ahead.ts`). */
  cardsAhead: cardsAheadTexts,
  pilot: pilotTexts,
  /** Anexos nos pedidos e nos cards (`textos-anexos.ts`). */
  attachments: attachmentsTexts,
  /** "Reorganizar o board": o Maestro como PO, com as mudanças para aprovar (`textos-reorganizar.ts`). */
  reorganize: reorganizeTexts,
  /** "Sessões do VS Code": as sessões do Copilot ligadas a commit, branch, pedido e card (`textos-sessoes.ts`). */
  sessions: sessionsTexts,
  realTime: realTimeTexts,
  trail: trailTexts,
  /** A tela "Tarefas": a lista inteira, com filtros, páginas e o detalhe da escolhida (`textos-tarefas.ts`, 0.77.0). */
  tasksScreen: tasksScreenTexts,
  /** Tarefa sempre no Azure e excluir tarefa (`textos-card-required.ts`). */
  cardRequired: cardRequiredTexts,
  deleteTask: deleteTaskTexts,
  /** O roteiro da Subida e a ponte da homologação até ela (`textos-roteiro.ts`). */
  ...roteiroTexts,
  logSecrets: logSecretTexts,
  dora: doraTexts,
  dossier: dossierTexts,
  security: securityTexts,
  screenTest: screenTestTexts,
  /** Novidades de dezembro, ideias 1 a 6 (`textos-dezembro-ia.ts`). */
  dezembro: dezembroTexts,
  homologGroup: homologGroupTexts,
  costs: costsTexts,
  /** Os bancos de dados (`textos-databases.ts`). */
  databases: databasesTexts,
  cloudCheck: cloudCheckTexts,
  agentSupport: agentSupportTexts,
  organize: organizeTexts,
  /** A Sala mais simples: Agora, blocos calmos, o momento do dia, o caminho da tarefa e os pedidos escritos (`textos-sala.ts`). */
  sala: salaTexts,
  /** O arquivo das tarefas concluídas há muito tempo (`textos-arquivo.ts`). */
  archive: archiveTexts,
  /** A sala de guerra do incidente e o relatório pós-incidente (`textos-producao.ts`). */
  warRoom: warRoomTexts,
  hotfix: hotfixTexts,
  dbRevert: dbRevertTexts,
  awsCost: awsCostTexts,
  /** A estimativa pelo histórico (`textos-estimate.ts`). */
  estimate: estimateTexts,
  /** As dependências desatualizadas e com falha conhecida (`textos-dependencies.ts`). */
  dependencies: dependencyTexts,
  /** Avisar quem pediu, o roteiro da demo, a wiki viva e as perguntas ao histórico. */
  people: peopleTexts,
  /** Aprender: onde o trabalho espera, os bugs que voltaram e as regras que a revisão aprendeu (`textos-learning.ts`). */
  learning: learningTexts,
  /** Vários agentes ao mesmo tempo, ambiente por PR, fatiar card, plano da semana e primeiro dia (`textos-parallel.ts`). */
  parallel: parallelTexts,
  /** O ambiente de teste por PR, com o custo e o desligar sozinho (`textos-pr-env.ts`). */
  prEnv: prEnvTexts,
  /** O próprio app: segredo barrado, levar os ajustes, avisos de conexão e atualização (`textos-app.ts`). */
  app: appTexts,
  usage: usageTexts,
  roles: rolesTexts,
  a11y: a11yTexts,
  /** A qualidade antes da homologação: a aba Qualidade da tarefa e as regras dela. */
  quality: qualityTexts,
  /** Ajustes › Funções: esconder o que não usa (`textos-arrumar.ts`). */
  functions: functionsTexts,
  /** A caixa única "Precisa de mim" (`textos-arrumar.ts`). */
  needsMe: needsMeTexts,
  appName: 'Maestro',

  common: {
    moreOptions: 'Mais opções',
    more: 'Mais',
    seeDetails: 'Ver detalhes',
    cancel: 'Cancelar',
    close: 'Fechar',
    save: 'Salvar',
    edit: 'Editar',
    you: 'Você',
    optional: 'opcional',
    card: (cardId: number) => `Card ${cardId}`,
    noCard: 'Sem card ainda',
    aiCost: 'Gasta créditos de IA do seu Copilot',
    sampleData: 'Dados de exemplo',
    sampleDataHint: 'Tudo o que aparece aqui é fictício.',
    openInEditor: 'Abrir no VS Code',
    openInEditorHint: 'No app instalado, este botão abre a pasta da tarefa no VS Code.',
    openedFolder: 'O VS Code não foi achado: abri a pasta.',
    noFolder: 'Esta tarefa ainda não tem um repositório neste computador.',
    requestedBy: (name: string) => `Pedido por ${name}`,
  },

  /** Uma tela que deu erro ao desenhar: o aviso no lugar dela, em vez da tela branca. */
  screenError: {
    title: 'Esta tela não abriu',
    intro: 'Algo nos dados desta tela fez ela falhar. O resto do app continua funcionando.',
    detail: 'O que deu errado (copie e mande para quem cuida do Maestro):',
    retry: 'Tentar de novo',
    home: 'Ir para o Dashboard',
  },

  /** As páginas de uma lista longa. */
  pager: {
    label: (section: string) => `Páginas de ${section}`,
    range: (first: number, last: number, total: number) => `${first}–${last} de ${total}`,
    previous: 'Página anterior',
    next: 'Próxima página',
  },

  nav: {
    label: 'Lugares do app',
    menu: 'Menu',
    tasks: 'Tarefas',
    promotions: 'Subidas',
    schedule: 'Gestão de release',
    environments: 'Ambientes',
    pipelines: 'Pipelines',
    agents: 'Agentes',
    brain: 'Cérebro',
    costs: 'Custos',
    learning: 'Qualidade',
    plan: 'Plano da semana',
    firstDay: 'Primeiro dia',
    connections: 'Conexões',
    settings: 'Ajustes',
    general: 'Geral',
    functions: 'O que eu vejo',
    advanced: 'Avançado',
    /** Os seis lugares do menu (Tarefas voltou na 0.77.0; Gestão de release juntou Entregas e Ambientes, e Pipelines ficou sozinho, na 0.114.0). */
    place: {
      room: 'Dashboard',
      tasks: 'Tarefas',
      schedule: 'Gestão de release',
      delivery: 'Pipelines',
      intelligence: 'Inteligência',
      settings: 'Ajustes',
    },
    inside: (place: string) => `Partes de ${place}`,
    backToBrain: 'Cérebro',
    /** A aba da Sala dentro do lugar Sala: o nome inteiro, para não repetir "Sala" ao lado de "Sala". */
    control: 'Dashboard',
    homeCount: (waiting: number, requests: number) =>
      [waiting > 0 ? plural(waiting, '1 coisa esperando você', `${waiting} coisas esperando você`) : null, requests > 0 ? plural(requests, '1 pedido novo', `${requests} pedidos novos`) : null]
        .filter(Boolean)
        .join(', '),
  },

  topbar: {
    /** O resumo escrito ao lado das luzes das conexões, para a cor não falar sozinha. */
    /** O pé do menu com tudo ligado (0.128.0): uma linha só, os nomes ficam na dica. */
    allConnected: 'Tudo conectado',
    connectedCount: (count: number) => (count === 1 ? '1 conectada' : `${count} conectadas`),
    lights: (problems: number, connecting: boolean) =>
      problems > 0 ? (problems === 1 ? '1 conexão com problema' : `${problems} conexões com problema`) : connecting ? 'Conectando…' : 'Conectado',
    system: 'Sistema',
    allSystems: 'Todos os sistemas',
    search: 'Buscar ou pedir ao Maestro',
    capture: 'Novo pedido ou card',
    toDark: 'Usar tema escuro',
    toLight: 'Usar tema claro',
  },

  /** O filtro do alto (19/12): em quais sistemas a pessoa trabalha. */
  systemsFilter: {
    label: 'Sistemas',
    /** O botão: quantos estão escolhidos (com um só, o nome dele). */
    button: (chosen: number, total: number) => (chosen >= total ? 'Todos os sistemas' : `${chosen} sistemas`),
    title: 'Em quais sistemas você trabalha?',
    hint: 'O Maestro mostra só o que é deles: cards do board, código, pipelines, Subidas e Datadog.',
    all: 'Todos',
    only: 'Só este',
    onlyOf: (name: string) => `Só ${name}`,
    defaultTeam: 'Time padrão',
    board: (board: string) => `Board ${board}`,
    repositories: (count: number) => (count === 1 ? '1 repositório' : `${count} repositórios`),
    datadog: (count: number) => (count === 1 ? '1 no Datadog' : `${count} no Datadog`),
    /** Tarefas abertas da pessoa naquele sistema. */
    open: (count: number) => (count === 1 ? '1 tarefa' : `${count} tarefas`),
    hidden: (count: number) => (count === 1 ? '1 tarefa sua está num sistema fora da escolha' : `${count} tarefas suas estão em sistemas fora da escolha`),
    unlinked: (count: number) => (count === 1 ? '1 board do projeto sem sistema' : `${count} boards do projeto sem sistema`),
    link: 'Ligar',
    saved: (names: readonly string[], total: number) => (names.length === 0 || names.length >= total ? 'Mostrando todos os sistemas.' : `Mostrando ${names.join(', ')}.`),
  },

  windowControls: {
    label: 'Janela',
    minimize: 'Minimizar',
    maximize: 'Maximizar',
    restore: 'Restaurar',
    close: 'Fechar',
  },

  search: {
    title: 'Buscar',
    placeholder: 'Busque ou peça ao Maestro: "sobe o #4521 hoje às 22h"',
    screens: 'Telas',
    tasks: 'Tarefas',
    pipelines: 'Pipelines',
    empty: 'Nada encontrado.',
    hint: 'Enter abre o primeiro resultado. Dá para mandar: "sobe o #4521 hoje às 22h", "manda o #4563 para homolog", "roda a pipeline do boletos", "anota: …". Uma pergunta ("o que subiu na quinta?") continua na conversa com o Maestro (Ctrl J).',
    /** "Busca que recebe ordens": a ordem abre a janela certa, já preenchida. */
    command: {
      label: 'Fazer',
      release: (tasks: string, when: string | null) => `Agendar Subida de ${tasks}${when ? `, ${when}` : ''}`,
      promote: (task: string, environment: string) => `Subir ${task} para ${environment}`,
      run: (pipeline: string) => `Rodar a pipeline ${pipeline}`,
      capture: (text: string) => `Anotar o pedido: "${text.length > 60 ? `${text.slice(0, 59)}…` : text}"`,
      card: (text: string) => `Montar o card para conferir: "${text.length > 60 ? `${text.slice(0, 59)}…` : text}"`,
      open: (task: string) => `Abrir ${task}`,
      focus: (minutes: number | null) => (minutes ? `Ligar o modo foco por ${minutes} min` : 'Ligar o modo foco'),
      daily: 'Ver a daily',
    },
  },

  environment: {
    dev: 'Desenvolvimento',
    hml: 'Homologação',
    prod: 'Produção',
  } satisfies Record<EnvironmentId, string>,

  stage: {
    todo: 'A fazer',
    doing: 'Fazendo',
    homologation: 'Em homologação',
    ready: 'Pronta para produção',
    done: 'Concluída',
  } satisfies Record<TaskStage, string>,

  route: {
    title: 'Caminho até produção',
    step: {
      code: 'Código',
      review: 'Revisão',
      dev: 'Desenvolvimento',
      hml: 'Homologação',
      prod: 'Produção',
    } satisfies Record<RouteStepId, string>,
    state: {
      done: 'feito',
      current: 'em andamento',
      pending: 'ainda não começou',
      problem: 'com problema',
    },
    nothingYet: 'Nenhuma alteração ainda',
    unsentChanges: (count: number) =>
      plural(count, '1 alteração ainda não foi enviada', `${count} alterações ainda não foram enviadas`),
    reviewOutdated: 'O código mudou depois da revisão',
    reviewChangesRequested: 'A revisão pediu ajustes',
    scheduled: (when: string) => `Subida marcada para ${when}`,
    aiReviewing: 'A IA está revisando o pull request',
    aiReviewBlocked: 'A revisão da IA segurou o pull request',
    prOpen: 'Pull Request aberto, esperando aprovação',
    waitingPipeline: 'Pull Request aprovado. Falta rodar a pipeline',
    pipelineRunning: 'Pipeline rodando',
    pipelineFailed: 'A pipeline falhou',
    testScriptNotSent: 'No ar. Falta enviar o roteiro de teste ao cliente',
    clientTesting: 'No ar. Cliente testando',
    clientApproved: 'Cliente aprovou',
    clientRejected: 'Cliente reprovou o teste',
    allDone: 'Tudo no ar em produção',
    notStarted: 'Ainda não começou',
  },

  promotionStatus: {
    'not-started': 'Ainda não subiu',
    scheduled: 'Marcada',
    reviewing: 'IA revisando',
    'review-blocked': 'Segurado pela IA',
    'pr-open': 'PR aberto',
    'waiting-pipeline': 'Falta rodar a pipeline',
    'pipeline-running': 'Pipeline rodando',
    'pipeline-failed': 'Pipeline falhou',
    live: 'No ar',
  } satisfies Record<PromotionStatus, string>,

  review: {
    none: 'Ainda não revisada',
    approved: 'Revisão em dia',
    outdated: 'Revisão desatualizada',
    'changes-requested': 'A revisão pediu ajustes',
  } satisfies Record<ReviewStatus, string>,

  /** O que precisa da pessoa numa tarefa, na linha dela na Sala. */
  overview: {
    alertsOf: (title: string) => `Avisos de ${title}`,
    whyBroke: 'Ver por que quebrou',
    attention: {
      pipelineFailed: 'A última execução falhou',
      pipelineFailedReading: 'A última execução falhou. A IA está lendo o log…',
      pipelineFailedBecause: (summary: string) => `Falhou: ${summary}`,
      promotionToday: (environment: string, time: string) => `Subida para ${environment} marcada para hoje às ${time}`,
      overdue: (day: string) => `O prazo era ${day}`,
      dueSoon: (days: number) => (days === 0 ? 'Vence hoje' : 'Vence amanhã'),
      stalled: (day: string) => `Sem mexer desde ${day}`,
      clientWaiting: (days: number) => `Cliente ainda não testou (há ${days} dias)`,
      clientRejected: 'Cliente reprovou o teste',
      reviewOutdated: 'O código mudou depois da revisão',
      mixedChanges: (count: number) =>
        plural(count, '1 alteração de outra tarefa na branch', `${count} alterações de outra tarefa na branch`),
      newCard: 'Card novo chegou do Azure',
      prevalidationQuestions: (count: number, name?: string) =>
        `${plural(count, '1 dúvida', `${count} dúvidas`)} da pré-validação para perguntar${name ? ` a ${name}` : ''}`,
      fixReady: 'Correção da IA pronta: falta você revisar',
      fixFailed: 'A correção da IA não terminou',
      reproductionUnclear: 'A IA não conseguiu dizer se o cenário acontece',
      aiReview: (environment: string, blocking: boolean) =>
        blocking ? `A revisão da IA segurou a subida para ${environment}` : `A revisão da IA pediu atenção na subida para ${environment}`,
      homologationReady: 'No ar em Desenvolvimento, build verde: pronta para subir para Homologação',
      branchBehind: (repository: string, base: string, behind: number, conflicts: number) =>
        conflicts > 0
          ? `${repository}: juntar com a ${base} vai dar conflito em ${plural(conflicts, '1 arquivo', `${conflicts} arquivos`)}`
          : `${repository}: ${plural(behind, '1 commit', `${behind} commits`)} atrás da ${base}`,
    },
    /** Trazer a branch de desenvolvimento para a branch da tarefa, neste computador. */
    branchUpdate: {
      action: (base: string) => `Atualizar com a ${base}`,
      working: 'Atualizando…',
      merged: (repository: string, base: string) => `${repository}: a ${base} entrou na sua branch. Nada foi enviado ao servidor.`,
      upToDate: (repository: string) => `${repository}: a branch já estava em dia.`,
      conflict: (repository: string, files: string) => `${repository}: daria conflito em ${files}. Nada foi mexido; junte à mão.`,
      dirty: (repository: string) => `${repository}: tem alteração sem commit na branch. Faça o commit e tente de novo.`,
      failed: 'Não deu para atualizar a branch',
    },
    /** O que um agente está fazendo agora numa tarefa, na linha dela na Sala. */
    agentNow: {
      prevalidating: 'A IA está lendo o código…',
      reproducing: 'A IA está seguindo o cenário…',
      fixing: 'A IA está corrigindo…',
      reviewing: 'A IA está revisando o pull request…',
      openFix: 'Abrir o pull request da correção',
    },
  },

  /** O comando de testes de cada repositório (`domain/quality/test-command`), ajustado no próprio aviso. */
  testCommand: {
    title: (repository: string) => `Como testar ${repository}`,
    placeholder: 'npm test',
    save: 'Guardar',
    change: 'Mudar',
    changeNamed: (repository: string) => `Mudar como testar ${repository}`,
    suggested: 'Achei no repositório:',
    hint: 'Vale só para este repositório e roda na pasta dele. Vazio volta ao que o app descobre sozinho.',
    noSuggestion: 'Não achei package.json, .sln, .csproj, pom.xml nem gradle aqui. Escreva o comando que você roda no terminal, na pasta do repositório.',
    saved: (repository: string) => `Guardado: ${repository} se testa assim. Peça a revisão de novo para rodar.`,
    cleared: (repository: string) => `${repository} volta ao comando padrão.`,
  },

  /** A revisão antes do pull request: a IA lê a branch, e os testes rodam neste computador. */
  codeReview: {
    testsPassed: 'Os testes passaram.',
    testsFailed: (names: string[]) => `Os testes falharam em ${new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(names)}.`,
    nothingToRead: 'Nada mudou em relação à branch de desenvolvimento.',
    tests: 'Testes neste computador',
    passed: 'Passaram',
    failed: 'Falharam',
    notRun: {
      'not-checked-out': 'Não rodaram: abra a branch da tarefa no repositório para rodar.',
      'no-command': 'Não rodaram: não achei como este repositório se testa. Diga o comando logo abaixo.',
      timeout: 'Pararam: passaram de 10 minutos.',
    },
    findings: 'O que a IA achou',
    showOutput: 'Ver o fim da saída',
    history: {
      approved: 'Revisão antes do PR: aprovada.',
      changes: 'Revisão antes do PR: há o que corrigir antes de subir.',
    },
  },

  /** Reverter uma Subida que piorou produção. */

  rollback: {
    action: 'Reverter a Subida',
    confirmTitle: 'Reverter esta Subida?',
    confirm: (name: string) =>
      `Abro em cada repositório um pull request para produção que desfaz a ${name}. Ele junta sozinho quando as regras do repositório deixarem, e então a pipeline de produção roda de novo. Nada muda antes disso.`,
    confirmButton: 'Reverter',
    suggested: 'Produção piorou depois desta Subida. Dá para reverter com um clique.',
    status: {
      preparing: 'Preparando a reversão…',
      'pr-open': 'Reversão aberta: esperando o pull request entrar',
      'pipeline-running': 'Reversão juntada: subindo produção de novo',
      done: 'Revertida: produção voltou ao que era antes',
      failed: 'A reversão não foi adiante',
    },
    pullRequest: (repository: string) => `Reversão em ${repository}`,
    title: (name: string) => `Reverte a ${name}`,
    commit: (name: string) => `Reverte a ${name} (Maestro)`,
    description: (name: string, tasks: string[], bad: boolean, suspect?: string) =>
      [
        `Desfaz o que a ${name} levou para produção.`,
        ...(bad ? ['', 'A saúde de produção piorou depois dela (alarmes ou erros nos logs).'] : []),
        ...(suspect ? ['', suspect] : []),
        '',
        'Tarefas:',
        ...tasks.map((title) => `- ${title}`),
        '',
        '_Aberto pelo Maestro a pedido de quem subiu._',
      ].join('\n'),
    nothingToRevert: 'Esta Subida não tem o commit de produção guardado: reverta pelo Azure DevOps.',
    abandoned: 'O pull request da reversão foi abandonado.',
    pipelineFailed: 'A pipeline de produção falhou ao subir a reversão.',
    history: {
      opened: (name: string) => `Reversão da ${name} aberta: o pull request junta sozinho quando aprovado.`,
      merged: (name: string) => `Reversão da ${name} juntada em produção.`,
      done: (name: string) => `${name} revertida: produção voltou ao que era antes.`,
      failed: (name: string) => `A reversão da ${name} não foi adiante.`,
      abandoned: (name: string) => `O pull request da reversão da ${name} foi abandonado.`,
    },
  },

  /** "Card bem escrito": o que a IA sugere para um card vago. */
  cardWriting: {
    title: 'Card bem escrito',
    vague: 'O card está vago. A IA sugere critérios de aceite e como testar:',
    acceptance: 'Critérios de aceite sugeridos',
    howToTest: 'Como testar',
    apply: 'Usar no card',
    applyLocal: 'Usar na tarefa',
    applied: 'Critérios e passos de teste foram para o card.',
    appliedLocal: 'Critérios de aceite foram para a tarefa.',
    ask: 'Perguntar ao autor no card',
    askedToast: 'Dúvidas enviadas como comentário no card.',
    asked: (to?: string) => (to ? `Dúvidas perguntadas a ${to} no card.` : 'Dúvidas perguntadas no card.'),
    askIntro: (to?: string) => `${to ? `${to}, para` : 'Para'} fazer este card do jeito certo, faltam estas respostas:`,
    noCard: 'Esta tarefa ainda não tem card no Azure.',
    history: {
      applied: (cardId: number) => `Critérios de aceite e passos de teste sugeridos pela IA foram para o card ${cardId}.`,
      appliedLocal: 'Critérios de aceite sugeridos pela IA foram para a tarefa.',
      asked: (to?: string) => (to ? `Dúvidas do card perguntadas a ${to}, num comentário.` : 'Dúvidas do card perguntadas num comentário.'),
      commented: (text: string) => `Comentário no card: "${text.length > 80 ? `${text.slice(0, 79)}…` : text}"`,
      noted: (text: string) => `Anotado: "${text.length > 80 ? `${text.slice(0, 79)}…` : text}"`,
    },
  },

  /** Pull requests de outras pessoas em que você é revisor. */
  reviewRequests: {
    title: 'Para revisar',
    empty: 'Nenhum pull request esperando a sua revisão.',
    by: (author: string, ago: string) => `${author} · ${ago}`,
    branches: (source: string, target: string) => `${source} → ${target}`,
    reading: 'A IA está lendo o que muda…',
    review: 'Revisar com a IA',
    reviewNamed: (title: string) => `Revisar com a IA: ${title}`,
    again: 'Ler de novo',
    open: 'Abrir no Azure',
    openNamed: (title: string) => `Abrir no Azure: ${title}`,
    outdated: 'Chegou commit novo depois da leitura da IA.',
    waitingAuthor: 'Você pediu ajustes',
    suggestions: 'Você aprovou com sugestões',
    vote: {
      approve: 'Aprovar',
      approveNamed: (title: string) => `Aprovar no Azure: ${title}`,
      others: 'Outro voto',
      othersNamed: (title: string) => `Outro voto: ${title}`,
      choices: {
        suggestions: 'Aprovar com sugestões',
        waiting: 'Aguardar o autor',
        rejected: 'Rejeitar',
        none: 'Tirar meu voto',
      },
      yours: {
        approved: 'Você aprovou',
        suggestions: 'Você aprovou com sugestões',
        waiting: 'Você pediu ajustes ao autor',
        rejected: 'Você rejeitou',
      },
      done: {
        approved: (title: string) => `Aprovado no Azure: ${title}`,
        suggestions: (title: string) => `Aprovado com sugestões no Azure: ${title}`,
        waiting: (title: string) => `Pedido de ajuste enviado ao autor: ${title}`,
        rejected: (title: string) => `Rejeitado no Azure: ${title}`,
        none: (title: string) => `Seu voto foi tirado: ${title}`,
      },
      refused: (said: string) => `O Azure não aceitou o voto: ${said}`,
      refusedPlain: 'O Azure não aceitou o voto.',
      gone: 'Este pull request não está mais aberto no Azure.',
      offline: 'Sem conexão com o Azure agora. O voto não foi enviado.',
      required: 'Você é revisor obrigatório',
    },
    findings: (count: number) => plural(count, '1 ponto para olhar', `${count} pontos para olhar`),
    verdict: {
      approve: 'A IA não achou problema',
      attention: 'A IA pediu atenção',
      blocking: 'A IA achou um problema sério',
    } satisfies Record<AiReviewVerdict, string>,
    problem: {
      noCode: (repository: string) => `O repositório ${repository} não está neste computador. Clone em Conexões para a IA ler.`,
      notAllowed: 'A IA não pode ler o código deste sistema. Libere em Conexões.',
      gitMissing: 'O Git não foi encontrado neste computador.',
      noBranch: 'Não deu para baixar as branches deste pull request.',
      offline: 'Sem conexão com a IA agora.',
      timeout: 'A IA demorou demais e foi parada.',
      unexpected: 'A IA não conseguiu ler este pull request.',
    },
  },

  /** "Explica pra mim": um commit, pull request ou falha explicado pela IA em linguagem simples. */
  explain: {
    button: 'Explica pra mim',
    commitNamed: (subject: string) => `Explica pra mim o commit: ${subject}`,
    pullRequestNamed: (title: string) => `Explica pra mim o pull request: ${title}`,
    failureNamed: (pipeline: string) => `Explica pra mim a falha: ${pipeline}`,
    reading: 'A IA está lendo o que mudou…',
    readingFailure: 'A IA está lendo o log…',
    title: 'Em linguagem simples',
    changed: 'O que mudou',
    happened: 'O que aconteceu',
    impact: 'Impacto',
    watch: 'Vale conferir',
    again: 'Explicar de novo',
    close: 'Fechar explicação',
    aPipeline: 'a pipeline',
    level: {
      low: 'Impacto pequeno',
      medium: 'Impacto médio',
      high: 'Impacto grande',
    } satisfies Record<ExplainLevel, string>,
    problem: {
      noCode: (repository: string) => `O repositório ${repository} não está neste computador. Clone em Conexões para a IA ler.`,
      notAllowed: 'A IA não pode ler o código deste sistema. Libere em Conexões.',
      notFound: 'Isso não está mais na lista.',
      noLog: 'O Azure não devolveu o log desta execução.',
      gitMissing: 'O Git não foi encontrado neste computador.',
      noChange: 'Não deu para baixar este commit ou estas branches do servidor.',
      offline: 'Sem conexão com a IA agora.',
      timeout: 'A IA demorou demais e foi parada.',
      unexpected: 'A IA não conseguiu explicar isso agora.',
    },
  },

  /** "Novidades": o que mudou desde a última visita, e por onde começar. */
  news: {
    title: 'Novidades',
    since: (when: string) => `Desde ${when}`,
    empty: 'Nada de novo desde a última vez. Siga com o que está fazendo.',
    startHere: 'Comece por',
    all: (count: number) => `Tudo o que mudou (${count})`,
    seen: 'Visto',
    seenNamed: 'Visto: marcar as novidades como vistas',
    reading: 'A IA está resumindo as novidades…',
    byAi: (model: string) => `Resumo da IA (${model})`,
    again: 'Resumir de novo',
    open: 'Abrir',
    otherSystems: (count: number) => `${count} ${plural(count, 'novidade de um sistema', 'novidades de sistemas')} em que a IA não lê ficou de fora do resumo.`,
    line: {
      cardArrived: 'Card novo para você',
      cardArrivedUrgent: 'Card novo e urgente para você',
      cardChanged: (fields: string) => `O card mudou: ${fields}`,
      reviewWaiting: (author: string) => `${author} pediu sua revisão`,
      buildBroke: (pipeline: string, branch: string) => `O build quebrou em ${pipeline} (${branch})`,
      buildBrokeBecause: (summary: string) => `O build quebrou: ${summary}`,
      fixReady: 'A IA terminou a correção e abriu o pull request: falta você revisar',
      fixFailed: 'A correção da IA não terminou',
      questions: (count: number, to?: string) =>
        `A IA leu o pedido e ficou com ${count} ${plural(count, 'pergunta', 'perguntas')}${to ? ` para ${to}` : ''}`,
      promoted: (environment: string) => `Subiu para ${environment}`,
      promotionFailed: (environment: string) => `A subida para ${environment} falhou`,
      releaseLive: 'A Subida para produção está no ar',
      releaseFailed: 'A Subida para produção falhou',
      aPipeline: 'Pipeline',
    },
    fields: {
      title: 'título',
      summary: 'descrição',
      acceptance: 'critérios',
      dueOn: 'prazo',
      priority: 'prioridade',
      state: 'estado',
    },
    problem: {
      offline: 'Sem conexão com a IA agora: a lista abaixo está na ordem do app.',
      unexpected: 'A IA não conseguiu resumir agora: a lista abaixo está na ordem do app.',
    },
  },

  /** "O card mudou": o que alguém mudou no card no Azure desde que a pessoa viu. */
  cardChange: {
    pill: 'Card mudou',
    title: 'O card mudou no Azure',
    when: (when: string) => `Mudou ${when}. Compare com o que você viu da última vez.`,
    ok: 'Entendi',
    okNamed: (title: string) => `Entendi a mudança no card de "${title}"`,
    reading: 'A IA está lendo o que mudou…',
    aiSays: 'Em linguagem simples',
    whatToDo: 'O que fazer',
    titleChanged: 'Título',
    description: 'Descrição',
    before: 'Antes',
    after: 'Agora',
    added: 'Critérios novos',
    removed: 'Critérios que saíram',
    due: (from: string, to: string) => `Prazo: ${from} → ${to}`,
    noDue: 'sem prazo',
    priority: (from: string, to: string) => `Prioridade: ${from} → ${to}`,
    priorities: { 1: 'urgente', 2: 'normal', 3: 'baixa' } as Record<1 | 2 | 3, string>,
    state: (from: string, to: string) => `Estado no Azure: ${from} → ${to}`,
    history: 'A mudança no card foi vista.',
    problem: {
      offline: 'Sem conexão com a IA agora.',
      unexpected: 'A IA não conseguiu explicar a mudança agora.',
    },
  },

  /** A tarefa em que a pessoa está, e por onde começar quando não há nenhuma. */
  now: {
    title: 'Agora',
    on: 'Agora',
    writing: 'Enviando ao Azure…',
    focus: 'Fazer agora',
    focusNamed: (title: string) => `Fazer agora: ${title}`,
    isOn: 'Você está nesta tarefa agora.',
    notOn: 'Não é a sua tarefa atual. "Fazer agora" troca para ela: o tempo passa a contar aqui e o Dashboard mostra o próximo passo dela.',
    open: 'Abrir tarefa',
    noNote: 'Ainda sem "onde parei".',
    whereStopped: (note: string) => `Onde parei: ${note}`,
    suggestTitle: 'Por onde começo?',
    start: 'Começar',
    startNamed: (title: string) => `Começar ${title}`,
    another: 'Outra sugestão',
    nothing: 'Nada esperando por você agora.',
    leftToday: (time: string) => `${time} até o fim do seu dia.`,
    refused: {
      move: (said: string) => `O Azure não deixou mudar o card: ${said}`,
      note: (said: string) => `O Azure não aceitou o comentário: ${said}`,
    },
  },

  /** O dia da pessoa, pelo calendário do Microsoft 365. */
  calendar: {
    freeUntil: (time: string, left: string) => `Livre até ${time} (${left})`,
    then: (subject: string) => `depois: ${subject}`,
    inMeeting: (time: string, subject: string) => `Em reunião até ${time}: ${subject}`,
    dayEnd: (left: string) => `Livre até o fim do seu dia (${left})`,
    later: (list: string) => `Ainda hoje: ${list}`,
    untitled: 'Reunião sem título',
  },

  /** Por que uma tarefa é a que deve ser começada, em pedaços que se juntam numa frase. */
  next: {
    reason: {
      promotion: (time: string) => `a subida é hoje às ${time}`,
      overdue: (day: string) => `o prazo era ${day}`,
      due: (days: number) => (days === 0 ? 'vence hoje' : days === 1 ? 'vence amanhã' : `vence em ${days} dias`),
      urgent: 'é urgente',
      started: 'você já começou',
      branch: 'a branch dela está aberta',
      pending: (count: number) => plural(count, 'tem 1 pendência', `tem ${count} pendências`),
      questions: (count: number, to?: string) => `${plural(count, '1 dúvida', `${count} dúvidas`)} para mandar${to ? ` a ${to}` : ''}`,
      fits: (minutes: number) => `cabe nos ${minutes} min que você tem`,
      finishFirst: 'você está no seu limite de tarefas: termine uma antes',
      nextInLine: 'é a próxima da fila',
    },
    firstStep: {
      stopped: (text: string) => `Onde parei: ${text}`,
      questions: (count: number, to?: string) => `Comece mandando ${plural(count, 'a dúvida', `as ${count} dúvidas`)}${to ? ` para ${to}` : ''}.`,
      where: (text: string, place?: string) => (place ? `Comece por ${place}: ${text}` : `Comece por aqui: ${text}`),
      criterion: (text: string) => `Comece pelo critério: ${text}`,
    },
  },

  /** O aviso do canto sobre a tarefa em que a pessoa está. */
  focusNotice: {
    switched: (title: string) => `Agora: ${title}`,
    moved: (cardId: number, to: string) => `O card ${cardId} foi para ${to}.`,
    undo: 'Desfazer',
    meetingOverBack: (title: string) => `A reunião acabou. Você está em "${title}"`,
    meetingOverSuggest: 'A reunião acabou. Por onde começo?',
    held: (count: number) =>
      plural(count, 'Durante a reunião chegou 1 aviso. Ele está em Precisa de você agora.', `Durante a reunião chegaram ${count} avisos. Eles estão em Precisa de você agora.`),
    other: 'Outra coisa',
  },

  /** "Concluir", com o card que ele move mostrado antes. */
  conclude: {
    button: 'Concluir',
    named: (title: string) => `Concluir: ${title}`,
    preview: (cardId: number, from: string, to: string) => `O card ${cardId} vai de ${from} para ${to} no Azure.`,
    confirm: 'Concluir',
    cancel: 'Agora não',
    failed: 'Não deu para falar com o Azure agora. Tente de novo daqui a pouco.',
  },

  pending: {
    title: 'Pendências',
    count: (count: number) => plural(count, '1 pendência', `${count} pendências`),
    empty: 'Nenhuma pendência aberta. Quando pedirem um ajuste, pegue a mensagem e ela aparece aqui.',
    emptyTask: 'Nenhuma pendência nesta tarefa.',
    done: (name: string) => `Concluir: ${name}`,
    add: 'Adicionar',
    addLabel: 'Nova pendência',
    addPlaceholder: 'Escreva o que falta fazer e aperte Enter',
    remove: (name: string) => `Remover: ${name}`,
    seePrint: 'Ver o print',
    printOf: (name: string) => `Print da mensagem: ${name}`,
    backToInbox: (name: string) => `Voltar para os Pedidos: ${name}`,
    backToInboxShort: 'Voltar para os Pedidos',
    back: 'Voltou para os Pedidos.',
    attach: 'É pendência de…',
    attachTitle: 'É pendência de qual tarefa?',
    attachInHand: 'Em andamento',
    attachOther: 'Outras tarefas',
    attachNone: 'Você ainda não tem tarefas. Use “Virar tarefa”.',
    attached: (task: string) => `Virou pendência de “${task}”.`,
    openOnTask: (count: number) =>
      plural(count, 'Esta tarefa tem 1 pendência aberta.', `Esta tarefa tem ${count} pendências abertas.`),
  },

  auto: {
    notARequest: 'Não parece um pedido de trabalho.',
    /** Por que o código de uma tarefa não foi lido sozinho, dito na tarefa até ele ser lido. */
    waiting: {
      system: 'Diga qual é o sistema para a IA ler o código.',
      'not-allowed': 'A IA ainda não pode ler o código deste sistema. Libere em Conexões, no sistema.',
      'no-code': 'Nenhum repositório deste sistema está no seu computador.',
      'daily-limit': 'O limite de créditos do Automático por hoje acabou. A pré-validação espera o seu clique.',
      'ai-off': 'O GitHub Copilot não estava conectado, então a IA não leu o código.',
    },
    createdBy: (from: string | undefined) =>
      from ? `O Automático criou a tarefa a partir de um pedido de ${from}.` : 'O Automático criou a tarefa a partir de um pedido.',
    failed: 'Não deu para entender este pedido agora. Clique em "Virar tarefa" para tentar de novo.',
    edited: 'Tarefa editada.',
  },
  /** O aviso que acompanha um pedido que acabou de ser pego: no canto da tela, ou dentro do app. */
  notice: {
    working: 'Entendendo o pedido…',
    notARequest: 'Não parece um pedido',
    taskMade: (title: string) => `Tarefa criada: ${title}`,
    queued: 'Na fila para ler o código.',
    reading: 'Lendo o código…',
    ready: (questions: number, askTo: string | undefined) =>
      questions === 0
        ? 'Pré-validação pronta.'
        : `Pré-validação pronta: ${plural(questions, '1 dúvida', `${questions} dúvidas`)}${askTo ? ` para ${askTo}` : ''}.`,
    ended: 'A leitura do código parou antes do fim. Veja na tarefa.',
    whichSystem: 'Qual sistema?',
    cardArrived: (title: string) => `Card novo: ${title}`,
    openTask: 'Abrir tarefa',
    makeTask: 'Virar tarefa',
  },
  pick: {
    saved: 'Guardado nos Pedidos',
    savedPrintOnly: 'Guardei o print. Não consegui ler o texto.',
    /** O texto dos pedidos antigos que vieram só com o print, de quando o app ainda lia a tela. */
    noText: 'Mensagem pega da tela',
    writeIt: 'O que foi pedido?',
    writeItPlaceholder: 'Escreva em uma linha e aperte Enter',
    offer: 'É pendência de:',
    keep: 'Só guardar',
    discard: 'Descartar',
    undo: 'Desfazer',
    region: 'Pedido que você acabou de anotar',
    messages: (count: number) => `${count} mensagens`,
  },

  tasks: {
    title: 'Tarefas',
    count: (count: number) => plural(count, '1 tarefa', `${count} tarefas`),
    emptyColumn: 'Nada aqui.',
    start: 'Começar',
    startNamed: (title: string) => `Começar: ${title}`,
    urgent: 'Urgente',
    inboxWaiting: (count: number) =>
      plural(count, '1 pedido esperando virar tarefa', `${count} pedidos esperando virar tarefa`),
    priority: { 1: 'Urgente', 2: 'Normal', 3: 'Pode esperar' } satisfies Record<1 | 2 | 3, string>,
    due: {
      today: 'Vence hoje',
      tomorrow: 'Vence amanhã',
      on: (label: string) => `Vence ${label}`,
      overdue: (day: string) => `O prazo era ${day}`,
    },
    detail: {
      back: 'Dashboard',
      notFound: 'Esta tarefa não existe mais.',
      whereIStopped: 'Onde parei',
      stopped: {
        none: 'Ainda sem "onde parei".',
        fix: 'Corrigir',
        fixNamed: 'Corrigir onde parei',
        placeholder: 'Ex.: Tela pronta. Falta tratar o erro de limite.',
        save: 'Guardar',
        saved: 'Corrigido. Aparece em Hoje para você retomar.',
        keys: 'Enter guarda · Esc cancela',
      },
      whatWasAsked: 'O que foi pedido',
      fix: 'Corrigir',
      original: 'Pedido original',
      draftBy: {
        ai: 'A IA escreveu esta tarefa a partir do pedido. Corrija o que estiver errado.',
        rules: 'Tarefa escrita com regras simples, sem a IA. Corrija o que estiver errado.',
        person: 'Tarefa escrita a partir do seu rascunho.',
      } satisfies Record<'ai' | 'rules' | 'person', string>,
      notATask: 'Não era tarefa',
      notATaskHint: 'A tarefa sai e o pedido volta para os Pedidos, como estava.',
      backInInbox: 'O pedido voltou para os Pedidos.',
      whichSystem: 'Qual sistema?',
      whichSystemHint: 'A tarefa ainda não tem sistema. Escolha um para a IA ler o código certo.',
      acceptance: 'Como saber que está pronto',
      repositories: 'Repositórios',
      noRepositories: 'A pasta da tarefa é criada quando você começar.',
      changedFiles: (count: number) => plural(count, '1 arquivo alterado', `${count} arquivos alterados`),
      documents: 'Arquivos da tarefa',
      noDocuments: 'Nenhum arquivo ainda. O roteiro de teste aparece aqui quando for escrito.',
      history: 'Histórico',
      nextStep: 'Próximo passo',
      due: 'Prazo',
      noDue: 'Sem prazo',
      mixedChanges: (count: number, author: string) =>
        `Esta branch contém ${plural(count, '1 alteração', `${count} alterações`)} de outra tarefa (de ${author}). Separe antes de subir.`,
    },
    action: {
      start: 'Começar tarefa',
      startHint: 'Você escolhe os repositórios e o app prepara a pasta da tarefa, cada um na branch certa.',
      code: 'A pasta da tarefa está pronta. Abra no VS Code e comece.',
      sendChanges: 'Enviar alterações',
      requestReview: 'Pedir revisão',
      reviewing: 'Revisando…',
      promote: (environment: string) => `Subir para ${environment}`,
      readyFor: (environment: string) => `Pronta para subir para ${environment}.`,
      runPipeline: (environment: string) => `Rodar pipeline de ${environment}`,
      writeTestScript: 'Escrever roteiro de teste',
      clientApproved: 'Cliente aprovou',
      clientRejected: 'Cliente reprovou',
      waitClient: 'Esperando o retorno do cliente. Quando ele responder, registre aqui.',
      release: 'Aprovada em homologação. Produção sobe pela Subida, com o de acordo do cliente e só os commits desta tarefa.',
      waitPullRequest: (environment: string) => `Esperando a aprovação do Pull Request de ${environment}.`,
      waitPipeline: (environment: string) => `A pipeline de ${environment} está rodando.`,
      done: 'Esta tarefa já está em produção.',
    },
    toast: {
      sent: 'Alterações enviadas para o servidor.',
      uncommitted: (repositories: string[], count: number) =>
        `${count === 1 ? '1 arquivo ficou' : `${count} arquivos ficaram`} sem commit em ${new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(repositories)}: faça o commit e envie de novo.`,
      sendFailed: 'Não deu para enviar. Confira a conexão com o Azure e tente de novo.',
      reviewed: 'Revisão concluída.',
      reviewFailed: 'Não deu para revisar agora. Tente de novo em instantes.',
      testScript: 'No app instalado, o Redator escreve o roteiro e a mensagem para o cliente.',
      clientApproved: 'Aprovação do cliente registrada. A tarefa está pronta para produção.',
      clientRejected: 'Reprovação registrada. A tarefa voltou para Fazendo.',
    },
  },

  /** As linhas que o app escreve no histórico de uma tarefa. */
  history: {
    cardCreated: (from: string | undefined) =>
      from ? `Card criado a partir de um pedido de ${from}.` : 'Card criado.',
    taskCreated: (from: string | undefined) =>
      from ? `Tarefa criada a partir de um pedido de ${from}.` : 'Tarefa criada.',
    started: (repositories: string) => `Tarefa iniciada. Pasta criada com ${repositories}.`,
    startedPlain: 'Tarefa iniciada.',
    moved: (stage: string) => `Movida para “${stage}”.`,
    stoppedNote: 'Você anotou onde parou.',
    pendingAdded: 'Nova pendência anotada.',
  },

  documentKind: {
    'test-script': 'Roteiro de teste',
    'client-message': 'Mensagem ao cliente',
    'database-package': 'Pacote de banco de dados',
  } satisfies Record<DocumentKind, string>,

  inbox: {
    title: 'Pedidos',
    intro: 'Tudo o que te pediram e ainda não virou tarefa.',
    empty: 'Nada esperando. Anote um pedido acima.',
    count: (count: number) => plural(count, '1 pedido', `${count} pedidos`),
    source: { teams: 'Teams', email: 'E-mail', meeting: 'Reunião', other: 'Outro', conversation: 'Conversa' } satisfies Record<InboxSource, string>,
    /** Como um pedido é chamado quando ninguém anotou quem pediu. */
    unnamed: {
      teams: 'Mensagem do Teams',
      email: 'E-mail do Outlook',
      meeting: 'Pedido de reunião',
      other: 'Anotação',
      conversation: 'Pedido dito na conversa',
    } satisfies Record<InboxSource, string>,
    convert: 'Virar tarefa',
    working: 'Entendendo o pedido…',
    queued: 'Na fila do Automático.',
    withoutAi: 'Criar sem a IA',
    notARequest: (why: string | undefined) => `A IA achou que não é um pedido${why ? `: ${why.replace(/[.!]+$/, '')}` : ''}.`,
    discard: 'Descartar',
    discarded: 'Pedido descartado.',
    /** Na linha do pedido solto (18/12): tirar da lista sem fazer nada com ele. */
    ignore: 'Desconsiderar',
    ignored: 'Pedido desconsiderado.',
    /** O nome da paginação dos pedidos soltos. */
    loosePages: 'Pedidos',
    emptyTitle: 'Nenhum pedido esperando',
    emptyText: 'Escreva acima ou cole uma mensagem do Teams. O pedido fica guardado aqui até virar tarefa.',
  },

  capture: {
    title: 'Novo pedido ou card',
    text: 'O que pediram',
    textPlaceholder: 'Cole a mensagem do Teams ou escreva o que pediram',
    save: 'Guardar pedido',
    saveAndConvert: 'Virar tarefa',
    saved: 'Pedido guardado na caixa de entrada.',
    keys: 'Enter guarda · Shift+Enter pula linha',
    recognized: (name: string) => `Reconheci a mensagem: quem pediu foi ${name}.`,
    hint: (shortcut: string) => `No app instalado, ${shortcut} abre esta janela de qualquer lugar.`,
  },

  /** Corrigir uma tarefa na tela dela ("Corrigir"). */
  taskFields: {
    title: 'Título',
    summary: 'Descrição',
    acceptance: 'Como saber que está pronto',
    acceptanceHint: 'Um item por linha.',
    system: 'Sistema',
    systemUnknown: 'Ainda não sei',
    priority: 'Prioridade',
    due: 'Prazo',
    dueToday: 'Hoje',
    dueTomorrow: 'Amanhã',
    dueWeek: 'Em uma semana',
    dueNone: 'Sem prazo',
    dueShortcuts: 'Atalhos de prazo',
    from: 'Quem pediu',
    save: 'Salvar',
    cancel: 'Cancelar',
    saved: 'Tarefa corrigida.',
    stale: 'A pré-validação ficou desatualizada: o pedido mudou. Pré-valide de novo quando quiser.',
  },
  /** O card da tarefa no Azure: pronto na tarefa, criado com um clique. */
  cardBlock: {
    title: 'Card no Azure',
    intro: 'O card já está montado com o que a tarefa diz. Nada vai para o Azure até você clicar em "Criar card".',
    where: (board: string, project: string, type: string) => `${type} no quadro ${board}, projeto ${project}.`,
    technical: 'Ver exatamente o que vai para o Azure',
    create: 'Criar card',
    creating: 'Criando o card…',
    loading: 'Montando o card…',
    created: (cardId: number) => `Card ${cardId} criado no Azure.`,
    refused: (reason: string) => `O Azure não aceitou o card. Ele disse: ${reason}`,
    failed: 'Não deu para criar o card agora. Confira o Azure DevOps em Conexões e tente de novo.',
    unavailable: 'Não deu para montar o card agora. Confira o Azure DevOps em Conexões.',
    checking: 'Conferindo no Azure se o card já foi criado…',
    linkTitle: 'Já existe um card para esta tarefa?',
    linkLabel: 'Número do card',
    link: 'Ligar',
    linked: (cardId: number) => `Tarefa ligada ao card ${cardId}.`,
    taken: (title: string) => `Esse card já está na tarefa “${title}”.`,
    notFound: 'Não achei esse card no Azure. Confira o número.',
  },

  start: {
    title: 'Começar tarefa',
    repositories: 'Quais repositórios esta tarefa mexe?',
    repositoriesHint: 'Marque todos os que você vai alterar.',
    basedOn: (branch: string) => `a partir de ${branch}`,
    noRepositories: 'Este sistema ainda não tem repositórios. Diga quais são em Conexões.',
    branch: 'Nome da branch',
    branchHint: 'A mesma em todos os repositórios marcados. Troque se o seu time usa outro padrão.',
    branchInvalid: 'Use letras, números, hífen, ponto e barra. Sem espaços.',
    whatHappens: 'O que vai acontecer',
    createsBranch: 'Crio a branch nos repositórios que você marcar.',
    createsBranchIn: 'Crio a branch em',
    opensEditor: 'Abro o VS Code',
    opensEditorIn: (names: string) => `Abro o VS Code em ${names}.`,
    movesCard: (column: string) => `Movo o card para “${column}”.`,
    overLimit: (doing: number, limit: number) =>
      `Você já tem ${plural(doing, '1 tarefa', `${doing} tarefas`)} em andamento. Seu limite é ${limit}.`,
    pickOne: 'Marque pelo menos um repositório.',
    confirm: 'Começar',
    started: (editor: 'vscode' | 'folder' | 'none') =>
      editor === 'vscode' ? 'Tarefa iniciada: a branch está pronta e o VS Code abriu.' : editor === 'folder' ? 'Tarefa iniciada: a branch está pronta e a pasta abriu.' : 'Tarefa iniciada.',
    keptChanges: (names: string) => `Em ${names} há arquivos mudados: criei a branch, e o checkout fica com você quando der.`,
    failed: 'Não deu para criar a branch. Confira se o repositório está acessível e tente de novo.',
    startedPlain: 'Tarefa iniciada.',
    startedOverLimit: (doing: number, limit: number) =>
      `Tarefa iniciada. Agora são ${doing} em andamento; seu limite é ${limit}.`,
  },

  /** Escolher a branch na hora: ao começar uma tarefa e ao agendar uma Subida. */
  branchChoice: {
    other: 'Outra',
    placeholder: 'nome da branch',
    startLabel: 'Parte de',
    startFrom: 'Cria a branch a partir de ',
    releaseLabel: 'Sobe para',
    releaseTo: 'Leva as tarefas para ',
  },

  promote: {
    title: (environment: string) => `Subir para ${environment}`,
    checksTitle: 'Antes de subir, conferi',
    check: {
      allSentOk: 'Tudo foi enviado para o servidor.',
      allSentFail: (count: number) =>
        plural(count, '1 alteração ainda não foi enviada.', `${count} alterações ainda não foram enviadas.`),
      reviewOk: 'A revisão está em dia.',
      reviewFail: {
        none: 'Esta tarefa ainda não foi revisada.',
        outdated: 'O código mudou depois da revisão.',
        'changes-requested': 'A revisão pediu ajustes.',
        approved: 'A revisão está em dia.',
      } satisfies Record<ReviewStatus, string>,
      mixedOk: 'A branch só tem mudanças desta tarefa.',
      mixedFail: (count: number, author?: string) =>
        `Esta branch contém ${plural(count, '1 alteração', `${count} alterações`)} de outra tarefa${author ? ` (de ${author})` : ''}.`,
      clientOk: 'O cliente aprovou em homologação.',
      clientFail: 'O cliente ainda não aprovou em homologação.',
    },
    whatHappens: 'O que vai acontecer',
    pullRequests: (count: number) => plural(count, 'Abro 1 Pull Request:', `Abro ${count} Pull Requests:`),
    aiReview: (holds: boolean) =>
      `Antes de juntar, a IA revisa o que eles mudam e comenta no pull request.${holds ? ' Se ela achar um problema sério, o pull request espera você decidir.' : ''}`,
    cardUpdate: 'Atualizo o card com este comentário:',
    cardComment: (environment: string) =>
      `Subida para ${environment} solicitada. Assim que o Pull Request for aprovado, a publicação é feita e eu aviso por aqui.`,
    when: 'Quando',
    now: 'Agora',
    later: 'Marcar para depois',
    dateTime: 'Dia e hora',
    confirmNow: 'Abrir Pull Request',
    confirmLater: 'Marcar subida',
    blocked: 'Resolva os itens em vermelho para poder subir.',
    opened: (environment: string) => `Pull Request para ${environment} aberto.`,
    scheduled: (when: string) => `Subida marcada para ${when}.`,
  },

  risk: {
    title: 'Risco da subida',
    measuring: 'Medindo o risco pelo Git…',
    level: { low: 'Risco baixo', medium: 'Risco médio', high: 'Risco alto' } satisfies Record<RiskLevel, string>,
    of100: (score: number) => `${score} de 100`,
    nothing: 'Pequena, longe de arquivos sensíveis e de bugs recentes, num bom horário.',
    size: (lines: number, files: number) =>
      `${plural(lines, '1 linha mudada', `${lines.toLocaleString('pt-BR')} linhas mudadas`)} em ${plural(files, '1 arquivo', `${files} arquivos`)}.`,
    sensitive: {
      database: 'Mexe no banco de dados',
      infra: 'Mexe na infraestrutura ou na pipeline',
      config: 'Mexe na configuração',
      security: 'Mexe em login, segurança ou dinheiro',
      dependencies: 'Muda as dependências',
    } satisfies Record<SensitiveKind, string>,
    history: (fixes: number, months: number) =>
      `${plural(fixes, '1 correção de bug', `${fixes} correções de bug`)} nestes arquivos nos últimos ${months} meses:`,
    timing: {
      frozen: 'Cai num dia congelado.',
      weekend: 'Cai no fim de semana, com pouca gente por perto.',
      'friday-afternoon': 'Sexta à tarde: um problema fica para o fim de semana.',
      night: 'Fora do expediente, com pouca gente por perto.',
    },
    points: (points: number) => `+${points}`,
    unmeasured: (names: string[]) =>
      `Sem medir ${names.join(', ')}: o clone não está neste computador ou o Git não respondeu. A nota conta só o resto.`,
    hint: 'A nota soma o tamanho do que muda, os arquivos sensíveis, o histórico de bugs nesses arquivos e o horário. Ela não impede a subida.',
  },

  run: {
    title: 'Rodar pipeline',
    branch: 'Branch',
    upTo: 'Até onde',
    publishes: (pipeline: string, environment: string, branch: string) =>
      `Você vai publicar o ${pipeline} em ${environment} usando a branch ${branch}.`,
    onlyRuns: (pipeline: string, stage: string, branch: string) =>
      `Você vai rodar o ${pipeline} até “${stage}” usando a branch ${branch}. Nada é publicado.`,
    skipped: (count: number) => plural(count, 'A etapa seguinte não roda.', `As ${count} etapas seguintes não rodam.`),
    production: 'Isto publica em Produção.',
    confirm: 'Rodar',
    started: (pipeline: string) => `A pipeline ${pipeline} começou a rodar.`,
  },

  pipelines: {
    title: 'Pipelines',
    intro: 'Uma pipeline por linha: as que rodaram por último no alto e a etapa em que cada uma parou.',
    howItWorks: 'Como funciona',
    /** O quadro: uma linha por pipeline, agrupadas por projeto (`domain/delivery/pipeline-board`). */
    board: {
      search: 'Procurar pipeline ou branch',
      show: 'Mostrar',
      filter: { all: 'Todas', attention: 'Pedem atenção', running: 'Rodando', failed: 'Falharam' } satisfies Record<BoardFilter, string>,
      state: {
        running: 'Rodando',
        approval: 'Esperando aprovação',
        failed: 'Falhou',
        canceled: 'Cancelada',
        succeeded: 'Terminou bem',
        never: 'Ainda não rodou',
      } satisfies Record<BoardState, string>,
      /** O que vem antes do nome da etapa, ao lado da faixa. */
      where: {
        running: 'Agora em',
        approval: 'Parada em',
        failed: 'Parou em',
        canceled: 'Parou em',
        succeeded: 'Foi até',
        never: '',
      } satisfies Record<BoardState, string>,
      approvalWord: 'esperando aprovação',
      whole: 'o fim',
      noStages: 'etapas ainda não lidas',
      group: (count: number, ago: string | undefined) =>
        `${plural(count, '1 pipeline', `${count} pipelines`)}${ago ? ` · última execução ${ago}` : ''}`,
      never: (count: number) => `Nunca rodaram (${count})`,
      onlyNever: 'Nenhuma pipeline deste projeto rodou ainda.',
      nothing: 'Nenhuma pipeline com esse filtro.',
      refresh: 'Atualizar',
      readAt: (ago: string) => `Lido do Azure ${ago}`,
      notRead: 'As execuções do Azure ainda não foram lidas.',
      problem: (projects: string) => `Não deu para ler: ${projects}. Ficou o que se sabia.`,
      openInAzure: 'Abrir no Azure DevOps',
      lastRun: 'Última execução',
      lastRunBy: (branch: string, by: string, ago: string) => [branch, by, ago].filter(Boolean).join(' · '),
      pager: (project: string) => `Pipelines de ${project}`,
      stagesNames: 'Nomes simples e ambientes das etapas',
    },
    stages: 'Etapas',
    simpleName: 'Nome simples',
    technicalName: 'Nome na pipeline',
    publishesTo: 'Publica em',
    doesNotPublish: 'Não publica',
    editStages: 'Editar etapas',
    saveStages: 'Salvar etapas',
    stagesSaved: 'Etapas salvas.',
    runs: 'Últimas execuções',
    noRuns: 'Esta pipeline ainda não rodou por aqui.',
    upTo: (label: string) => `até “${label}”`,
    by: (name: string) => `por ${name}`,
    run: 'Rodar',
    lastRun: 'Última execução',
    neverRan: 'Ainda não rodou',
    status: { running: 'Rodando', succeeded: 'Terminou bem', failed: 'Falhou' } satisfies Record<RunStatus, string>,
    stageState: {
      done: 'feita',
      running: 'rodando',
      waiting: 'não rodou',
      failed: 'falhou',
      skipped: 'fora desta execução',
    } satisfies Record<StageRunState, string>,
    /** "Por que o build quebrou": a IA leu o fim do log. */
    failure: {
      title: 'Por que quebrou',
      reading: 'A IA está lendo o log…',
      step: (step: string) => `No passo “${step}”`,
      cause: {
        code: 'Erro no código',
        test: 'Teste falhou',
        config: 'Configuração da pipeline',
        infra: 'Infraestrutura',
        flaky: 'Falha intermitente',
        unknown: 'Causa não clara',
      } satisfies Record<FailureCause, string>,
      log: 'Ver o fim do log',
      fix: 'Corrigir com a IA',
      fixNamed: (title: string) => `Corrigir com a IA: ${title}`,
      fixHint: 'A IA corrige numa branch nova, começando pelo que o log mostra, e abre o pull request.',
      autoFixing: 'A IA já está corrigindo esta falha sozinha.',
      autoFixed: 'A IA corrigiu esta falha sozinha e abriu o pull request.',
    },
  },

  promotions: {
    title: 'Subidas',
    intro: 'Onde cada tarefa está e o que está marcado para subir.',
    agenda: 'Agenda',
    agendaEmpty: 'Nenhuma subida marcada.',
    promoteNow: 'Subir agora',
    table: 'Tarefas por ambiente',
    task: 'Tarefa',
    empty: 'Nenhuma tarefa em andamento.',
    clientTesting: 'Cliente testando',
    clientApproved: 'Cliente aprovou',
    clientRejected: 'Cliente reprovou',
  },

  /** A tela de Ambientes: bibliotecas e falhas, ambientes de teste por PR e o histórico das subidas. */
  environments: {
    title: 'Ambientes',
    intro: 'Bibliotecas e falhas de segurança de cada projeto, os ambientes de teste por PR e quem subiu o quê, quando e com qual aprovação.',
  },

  /** O histórico e a auditoria das subidas. */
  audit: {
    title: 'Histórico e auditoria',
    last: (when: string) => `Último registro ${when}`,
    intro: 'Cada passo de uma subida fica registrado aqui e não muda depois: o pull request, a pipeline, o de acordo e a aprovação do cliente.',
    empty: 'Nada foi registrado ainda.',
    emptyFiltered: 'Nada no histórico com esses filtros.',
    environment: 'Ambiente',
    all: 'Todos',
    outcomes: 'Só o que chegou',
    everything: 'Todos os passos',
    show: 'Mostrar',
    search: 'Procurar no histórico',
    searchPlaceholder: 'Tarefa, card, Subida ou quem aprovou',
    export: 'Exportar CSV',
    exported: 'Histórico exportado.',
    more: (count: number) => plural(count, 'Ver mais 1', `Ver mais ${count}`),
    you: 'Você',
    how: {
      person: (by: string) => by,
      schedule: (by: string) => `Agendado por ${by}`,
      azure: 'Azure DevOps',
      recovered: 'Recuperado das tarefas',
    },
    what: {
      promotion: {
        scheduled: (where: string) => `Subida para ${where} agendada`,
        'pr-open': (where: string) => `Pull request para ${where} aberto`,
        reviewing: (where: string) => `Pull request para ${where} aberto, IA revisando`,
        'review-blocked': (where: string) => `Subida para ${where} segurada pela revisão da IA`,
        'waiting-pipeline': (where: string) => `Juntado em ${where}, falta a pipeline`,
        'pipeline-running': (where: string) => `Pipeline de ${where} começou`,
        'pipeline-failed': (where: string) => `Pipeline de ${where} falhou`,
        live: (where: string) => `No ar em ${where}`,
        'not-started': (where: string) => `Subida para ${where} desfeita`,
      } as Record<string, (where: string) => string>,
      release: {
        scheduled: 'Subida para produção agendada',
        preparing: 'Montando a branch de release',
        conflict: 'Conflito ao montar a release',
        'pr-open': 'Pull request para produção aberto',
        'waiting-pipeline': 'Juntado em produção, falta a pipeline',
        'pipeline-running': 'Pipeline de produção começou',
        'pipeline-failed': 'Pipeline de produção falhou',
        live: 'No ar em produção',
        failed: 'Subida para produção não foi adiante',
        canceled: 'Subida para produção cancelada',
        // Da Subida agendada (PR #13): o pull request já aberto esperando a hora, e a hora perdida com o app fechado.
        armed: 'Subida para produção pronta, esperando a hora',
        missed: 'Subida para produção perdeu a hora marcada',
      } as Record<string, string>,
      consent: 'De acordo para produção registrado',
      clientApproved: 'Cliente aprovou em homologação',
      clientRejected: 'Cliente reprovou em homologação',
      other: (status: string, where: string) => `${where}: ${status}`,
    },
    approval: {
      client: (by: string) => `De acordo do cliente: ${by}`,
      developer: (by: string) => `Autorizado por ${by}`,
      'client-validation': (by: string) => (by ? `Cliente aprovou o teste (${by})` : 'Cliente aprovou o teste'),
      'pull-request': 'Pull request aprovado pelas regras do repositório',
    },
    approvals: 'Aprovação',
    noApproval: 'Sem aprovação registrada',
    by: 'Quem',
    csvHeader: ['Quando', 'Ambiente', 'O que', 'Tarefas', 'Subida', 'Repositórios', 'Quem', 'Aprovação', 'Links', 'Problema'],
    fileName: (day: string) => `maestro-historico-${day}.csv`,
  },

  /** A Subida para produção, na tela Subidas e na tarefa. */
  release: {
    title: 'Subida para produção',
    intro: 'Só as tarefas aprovadas em homologação, com o de acordo registrado. Cada repositório ganha uma branch de release a partir de produção, com só os commits delas.',
    empty: 'Nenhuma tarefa no ar em homologação esperando produção.',
    consent: 'De acordo',
    noConsent: 'Sem de acordo',
    consentBy: (kind: 'client' | 'developer', by: string) => (kind === 'client' ? `Cliente: ${by}` : `Autorizado por ${by}`),
    recordConsent: 'Registrar de acordo',
    changeConsent: 'Trocar',
    inRelease: 'Já está numa Subida',
    noBranch: 'Sem branch',
    choose: (title: string) => `Incluir “${title}”`,
    build: (count: number) => (count === 0 ? 'Montar Subida' : plural(count, 'Montar Subida com 1 tarefa', `Montar Subida com ${count} tarefas`)),
    buildHint: 'Marque ao menos uma tarefa com o de acordo para montar a Subida.',
    releases: 'Subidas para produção',
    noReleases: 'Nenhuma Subida montada ainda.',
    status: {
      scheduled: 'Agendada',
      preparing: 'Montando a branch',
      armed: 'Pronta, esperando a hora',
      missed: 'Passou da hora',
      conflict: 'Conflito',
      'pr-open': 'Pull request aberto',
      'waiting-pipeline': 'Esperando a pipeline',
      'pipeline-running': 'Publicando',
      'pipeline-failed': 'A pipeline falhou',
      live: 'No ar em produção',
      failed: 'Não foi adiante',
      canceled: 'Cancelada',
    } satisfies Record<ReleaseStatus, string>,
    scheduledFor: (when: string) => `Marcada para ${when}`,
    picked: (count: number) => plural(count, '1 commit sobe', `${count} commits sobem`),
    leftOut: (count: number) => plural(count, '1 commit de homologação fica de fora', `${count} commits de homologação ficam de fora`),
    nothingLeftOut: 'Nada de homologação fica de fora.',
    seeCommits: 'Ver os commits',
    notes: 'Notas de versão',
    notesByAi: 'Notas de versão, escritas pela IA',
    copyNotes: 'Copiar as notas',
    notesCopied: 'Notas de versão copiadas. Cole no Teams ou no e-mail.',
    notesBusiness: 'Para o negócio',
    notesTechnical: 'Para o time técnico',
    pinsNow: 'O commit fica guardado: na hora sobe exatamente ele, mesmo que a branch da tarefa receba outros commits depois.',
    savedCommit: (repository: string) => `Commit guardado em ${repository}`,
    savedCommitHint: 'Na hora marcada sobe exatamente este commit. Se a branch mudar, nada sobe.',
    upTo: (branch: string) => `da branch ${branch}, até o commit`,
    wentUp: (repository: string) => `Entrou em produção em ${repository}`,
    leftOutTitle: 'Ficam de fora (de outras tarefas)',
    pullRequest: (repository: string) => `Pull request em ${repository}`,
    cancel: 'Cancelar Subida',
    canceled: 'Subida cancelada.',
    reschedule: 'Mudar horário',
    goNow: 'Subir agora',
    wentNow: 'Subida liberada: o pull request junta assim que for aprovado.',
    armedHint: 'A branch está montada e o pull request está aberto, sem juntar sozinho. Quem aprova pode aprovar antes; na hora marcada o Maestro libera, e a pipeline publica.',
    armedOnAzure: 'A branch está montada e o pull request está aberto, sem juntar sozinho. Na hora marcada, o agendador no Azure DevOps libera o pull request e roda a pipeline de produção, com o Maestro aberto ou não.',
    schedulerRun: 'Execução do agendador',
    keepOpen: 'Deixe o Maestro aberto (pode ficar ao lado do relógio) e o computador ligado na hora marcada.',
    onAzure: 'Na hora, quem sobe é o agendador no Azure DevOps: não precisa deixar o Maestro aberto.',
    frozenOverride: (reason: string) => `Exceção ao congelamento. Motivo: ${reason}`,
    freeze: {
      title: (reason: string) => `Produção está congelada: ${reason}.`,
      weekday: (day: string) => `${day} é dia de congelamento`,
      date: (day: string) => `${day} está na lista de datas congeladas`,
      monthEnd: (days: number) => (days === 1 ? 'é o último dia do mês' : `são os últimos ${days} dias do mês`),
      until: (label: string, when: string) => `${label}, até ${when}`,
      unnamedWindow: 'janela de congelamento',
      unnamedPeriod: 'período de congelamento',
      when: (weekday: string, day: string, time: string) => `${weekday}, ${day} às ${time}`,
      override: 'Motivo para subir mesmo assim',
      overrideHint: 'Por exemplo: correção urgente combinada com o gestor. Fica registrado como exceção e vai na descrição do pull request.',
      nextOpen: (when: string) => `Produção abre de novo ${when}.`,
      useNextOpen: 'Agendar para quando abrir',
      heldNow: (rule: string) => `Na hora marcada, produção estava congelada (${rule}). Nada subiu: escolha outro horário, suba com um motivo ou cancele.`,
      heldHistory: (name: string) => `${name} não subiu: caiu num congelamento de produção.`,
    },
    weekdays: ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'],
    weekdaysShort: ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'],
    rules: {
      title: 'Subidas para produção',
      hint: 'Quando nada sobe para produção, e quem sobe na hora marcada.',
      freezeTitle: 'Congelamento',
      freezeHint: 'Nestes dias e horários (de Brasília), nada sobe para produção nem é agendado, a não ser com um motivo escrito, que fica registrado como exceção.',
      weekdays: 'Dias da semana',
      monthEnd: 'Fim de mês',
      monthEndHint: 'Os últimos dias de cada mês, congelados. 0 desliga.',
      dates: 'Datas congeladas',
      datesHint: 'Feriados, viradas, datas do cliente.',
      addDate: 'Acrescentar',
      removeDate: (day: string) => `Tirar ${day}`,
      holidays: (year: number) => `Feriados nacionais de ${year}`,
      noDates: 'Nenhuma data.',
      windowsTitle: 'Janelas da semana',
      windowsHint: 'Horários que se repetem toda semana. Quando o fim vem antes do início, a janela atravessa o fim de semana.',
      windowFrom: 'De',
      windowTo: 'Até',
      windowLabel: 'Nome',
      windowLabelPlaceholder: 'Sexta à noite',
      addWindow: 'Acrescentar janela',
      fridayNight: 'Sexta à noite (sexta 18:00 até segunda 08:00)',
      fridayNightLabel: 'Sexta à noite',
      windowText: (from: string, to: string) => `${from} até ${to}`,
      removeWindow: (label: string) => `Tirar a janela ${label}`,
      noWindows: 'Nenhuma janela.',
      periodsTitle: 'Datas críticas',
      periodsHint: 'Um período com começo e fim (Black Friday, virada do sistema do cliente). Horário de Brasília.',
      periodStart: 'Começa',
      periodEnd: 'Termina',
      periodLabelPlaceholder: 'Black Friday',
      addPeriod: 'Acrescentar período',
      removePeriod: (label: string) => `Tirar o período ${label}`,
      noPeriods: 'Nenhum período por vir.',
      exceptionsTitle: 'Exceções registradas',
      exceptionsHint: 'Cada Subida que passou por um congelamento: quem decidiu, por quê e qual regra estava valendo.',
      noExceptions: 'Nenhuma exceção até agora.',
      exception: (by: string, at: string) => `${by || 'alguém'}, ${at}`,
      schedulerTitle: 'Agendador no Azure DevOps',
      schedulerHint:
        'Ligado, a Subida agendada é entregue a uma pipeline "mharness-agendador" no Azure DevOps: ela espera a hora sem ocupar agente, libera o pull request e roda a pipeline de produção, com o Maestro fechado. Desligado, quem sobe é o Maestro, que precisa estar aberto.',
      project: 'Projeto do agendador',
      projectHint: 'Vazio usa o projeto do repositório da Subida.',
      pool: 'Pool de agentes',
      poolHint: 'Vazio usa os agentes da Microsoft (ubuntu-latest). O agente precisa de Node 18 ou mais novo.',
      mergeWait: 'Espera pela aprovação (minutos)',
      mergeWaitHint: 'Depois da hora, quanto tempo o agendador espera o pull request entrar antes de deixar com o Maestro.',
      needs: 'O que o agendador precisa no Azure DevOps',
      needsList: [
        'Na primeira Subida agendada, o Maestro cria o repositório e a pipeline "mharness-agendador" no projeto: quem está conectado precisa poder criar os dois.',
        'A identidade de build do projeto (Build Service) precisa de "Contribuir com pull requests" nos repositórios e "Enfileirar builds" nas pipelines de produção.',
        'Se o agendador ficar num projeto e os repositórios em outro, desligue "Limitar o escopo de autorização de trabalho ao projeto atual" nas configurações de pipelines do projeto do agendador.',
        'Na primeira execução, o Azure pode pedir para autorizar a pipeline a usar o pool de agentes: é um clique em Permitir.',
      ],
      saved: 'Guardado.',
    },
    rescheduleDialog: {
      title: 'Mudar o horário da Subida',
      save: 'Salvar horário',
      saved: (when: string) => `Subida remarcada para ${when}.`,
    },
    dialog: {
      title: 'Montar Subida para produção',
      tasks: 'Tarefas',
      whatHappens: 'O que vai acontecer',
      steps: [
        'Para cada repositório, crio a branch de release a partir de produção.',
        'Levo só os commits destas tarefas, um por um. Se algum não entrar limpo, paro e digo qual.',
        'Abro o pull request para produção, ligado aos cards, que junta sozinho quando aprovado.',
        'Quando ele entrar, a pipeline roda o fluxo completo até produção.',
      ],
      branch: 'Branch',
      confirmNow: 'Montar agora',
      confirmLater: 'Agendar Subida',
      laterSteps: [
        'Monto a branch de release agora: se algum commit não entrar limpo, você fica sabendo já, não na hora.',
        'Abro o pull request para produção agora, sem juntar sozinho, para quem aprova aprovar com calma.',
        'Na hora marcada, libero o pull request; ele junta (se já estiver aprovado) e a pipeline publica em produção.',
        'Se a hora passar de 30 minutos sem a Subida começar, nada sobe: eu aviso e você decide.',
      ],
      timeZone: 'Horário de Brasília',
      otherZone: (zone: string) => `Este computador está em outro fuso (${zone}). A hora acima é a de Brasília.`,
      past: 'Escolha uma hora que ainda não passou.',
      tooFar: (days: number) => `Dá para agendar até ${days} dias à frente.`,
      started: 'Montando a Subida. Acompanhe aqui.',
      scheduled: (when: string) => `Subida marcada para ${when}.`,
    },
    consentDialog: {
      title: 'De acordo para produção',
      kind: 'Quem deu o de acordo',
      client: 'O cliente, pelo Teams',
      developer: 'Eu autorizo',
      clientBy: 'Nome do cliente',
      developerBy: 'Seu nome',
      clientEvidence: 'Cole a conversa do Teams',
      clientEvidenceHint: 'A mensagem em que o cliente aprova, com a data. Ela vira um comentário no card.',
      developerEvidence: 'Por que pode subir',
      developerEvidenceHint: 'Por exemplo: correção urgente combinada com o gestor. Fica como comentário no card.',
      save: 'Registrar',
      saved: 'De acordo registrado no card.',
    },
    task: {
      needsConsent: 'No ar em homologação. Falta o de acordo do cliente, ou a sua autorização, para subir para produção.',
      ready: (by: string) => `Pronta para produção, com o de acordo de ${by}. Monte a Subida em Subidas.`,
      inRelease: (status: string) => `Na Subida para produção: ${status.toLowerCase()}.`,
      openReleases: 'Ir para Subidas',
    },
  },

  /** Custo por tarefa (`domain/tasks/cost`): só o que foi medido em cada pedido à IA. */
  cost: {
    title: 'Custo por tarefa',
    taskTitle: 'Custo de IA',
    total: 'Total gasto pela IA nas tarefas',
    tasks: (count: number) => plural(count, 'em 1 tarefa', `em ${count} tarefas`),
    byWork: 'Média por vez de cada trabalho',
    byWorkHint: 'Cada trabalho da IA nas tarefas, quantas vezes rodou e quanto custa em média por vez. Para gastar menos, troque o modelo do agente em Agentes.',
    seeAll: 'Ver tudo em Custos',
    monthLine: 'Gasto da IA neste mês:',
    breakdown: (title: string) => `Em que foi o gasto de ${title}`,
    topTasks: 'As tarefas que mais gastaram',
    empty: 'A IA ainda não gastou nada numa tarefa. O custo aparece aqui depois da primeira pré-validação, correção ou revisão.',
    nothingYet: 'A IA ainda não gastou nada nesta tarefa.',
    /** US$ 0,42; um gasto de menos de um centavo não vira "US$ 0,00". */
    money: (dollars: number) =>
      dollars > 0 && dollars < 0.01 ? 'menos de US$ 0,01' : `US$ ${dollars.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    runs: (runs: number) => {
      const shown = Math.max(1, Math.round(runs));
      return plural(shown, '1 vez', `${shown} vezes`);
    },
    average: (money: string) => `média de ${money} por vez`,
    since: (when: string) => `desde ${when}`,
    providers: { copilot: 'GitHub Copilot', bedrock: 'AWS Bedrock (até a 0.33)' } satisfies Record<SpendProviderId, string>,
    kinds: {
      prevalidation: 'Pré-validação',
      reproduction: 'Validar com IA',
      fix: 'Correção',
      'test-plan': 'Roteiro de teste',
      analysis: 'Análise no banco',
      'cloud-check': 'Conferir CloudFormation',
      review: 'Revisão antes do PR',
      'pull-request': 'Texto do pull request',
      'promotion-review': 'Revisão do pull request da subida',
      failure: 'Explicar build quebrado',
      'release-notes': 'Notas de versão (dividido entre as tarefas da subida)',
      'review-replies': 'Resposta à revisão do pull request',
      assist: 'Agentes automáticos (recados, onde parei, commit, conflito)',
    } satisfies Record<AiSpendKind, string>,
    how: 'Como é medido',
    howCopilot: 'GitHub Copilot: os créditos de IA que o próprio Copilot informa em cada resposta (1 crédito = US$ 0,01). No plano Free nada é cobrado.',
    howBedrock: 'Até a versão 0.33 a IA também podia ser o Claude no AWS Bedrock; esses gastos antigos foram contados pelos tokens, pelo preço de tabela. Hoje toda a IA passa pelo seu GitHub Copilot.',
    howAws: 'O resto da AWS (servidores, banco, CloudWatch) não dá para separar por tarefa, então fica de fora em vez de ser estimado. Organizar um pedido também fica de fora: acontecem antes de existir a tarefa.',
  },

  agents: {
    title: 'Agentes',
    intro: 'Ajudantes de inteligência artificial. O pré-validador trabalha sozinho; os outros, quando você pede.',
    usage: 'Uso de IA este mês',
    usageValue: (used: number, allowance: number) => `${used} de ${allowance} pedidos`,
    usageNote: 'Cada pedido a um agente conta 1.',
    whereToUse: 'Onde usar',
    activity: 'O que fizeram por último',
    attention: 'Pede atenção',
    soon: 'Em breve',
    noActivity: 'Nenhum agente trabalhou ainda. Eles aparecem aqui quando terminam algo.',
    did: {
      prevalidator: (title: string) => `Leu o código de “${title}” e disse onde mexer.`,
      reproducer: (title: string, verdict: string) => `Seguiu o cenário de “${title}”: ${verdict.toLowerCase()}.`,
      fixed: (title: string, branch: string) => `Corrigiu “${title}” na branch ${branch} e abriu o pull request.`,
      fixFailed: (title: string) => `Não terminou a correção de “${title}”.`,
      release: (name: string, picked: number, leftOut: number) =>
        `Montou ${name} só com os commits das tarefas (${plural(picked, '1 commit', `${picked} commits`)})${leftOut > 0 ? `; ${plural(leftOut, '1 de outra tarefa ficou', `${leftOut} de outras tarefas ficaram`)} de fora` : ''}.`,
      releaseConflict: (name: string) => `Parou ${name}: um commit não entra limpo sobre produção.`,
      reviewed: (title: string, verdict: string) => `Revisou o pull request de “${title}”: ${verdict.toLowerCase()}.`,
      tester: (title: string, cases: number) => `Escreveu o roteiro de teste de “${title}” (${plural(cases, '1 caso', `${cases} casos`)}).`,
      cloudformation: (title: string, verdict: string) => `Conferiu o CloudFormation de “${title}”: ${verdict.toLowerCase()}.`,
    },
    names: {
      organizer: 'Organizador',
      prevalidator: 'Pré-validador',
      'code-reviewer': 'Revisor de código',
      'release-reviewer': 'Revisor de subida',
      'pipeline-explainer': 'Explicador de pipeline',
      writer: 'Redator',
      reproducer: 'Validador',
      fixer: 'Corretor',
      tester: 'Especialista em teste',
      analyst: 'Analista de dados',
      cloudformation: 'Especialista em CloudFormation',
      helper: 'Ajudante de leitura',
    } satisfies Record<AgentId, string>,
    does: {
      organizer: 'Transforma um pedido solto em um card claro: título, descrição e o que precisa para estar pronto.',
      prevalidator: 'Assim que a tarefa é criada, lê o código dos repositórios dela e diz onde mexer, o que muda e o que perguntar.',
      'code-reviewer': 'Lê as mudanças da tarefa e aponta o que pode dar problema antes de subir.',
      'release-reviewer': 'Monta a branch de release a partir de produção só com os commits das tarefas aprovadas, e diz o que fica de fora ou não entra limpo.',
      'pipeline-explainer': 'Lê a pipeline e explica cada etapa em palavras simples.',
      writer: 'Escreve as mensagens para o cliente e os comentários do card.',
      reproducer: 'Segue o cenário da tarefa pelo código e diz se ele acontece mesmo, onde, e como ver acontecer.',
      fixer: 'Corrige numa branch nova, só desta tarefa, grava, envia e abre o pull request ligado ao card. Você revisa e aprova.',
      tester: 'Lê a tarefa e o código e escreve o roteiro de teste manual, em linguagem simples, numa planilha do Excel para quem vai validar.',
      analyst: 'Responde pedidos de análise consultando os bancos de dados liberados, só lendo, e mostra as consultas que usou para você conferir.',
      cloudformation:
        'Antes de subir, confere os modelos do CloudFormation e do API Gateway, a conexão da AWS e um rascunho da subida que é apagado em seguida. Diz se vai funcionar, o que vai falhar e como corrigir. Não cria nada na AWS.',
      helper:
        'Procura no código para os agentes que leem muito (pré-validador, validador, corretor, revisor) com um modelo barato, e devolve só o resumo. Assim o modelo caro lê menos.',
    } satisfies Record<AgentId, string>,
    where: {
      organizer: 'Nos Pedidos e ao virar tarefa',
      prevalidator: 'Sozinho, com o Automático, ou em "Pré-validar com IA" na tarefa',
      'code-reviewer': 'Na tela da tarefa',
      'release-reviewer': 'Na Subida para produção',
      'pipeline-explainer': 'Na tela de Pipelines',
      writer: 'Na tela da tarefa',
      reproducer: 'No botão "Validar com IA" da tarefa',
      fixer: 'No botão "Pode iniciar" da tarefa',
      tester: 'No botão "Escrever roteiro de teste" da tarefa',
      analyst: 'Em "Analisar com o banco", na tarefa',
      cloudformation: 'Em "Conferir CloudFormation", na aba Agentes da tarefa, ou num fluxo',
      helper: 'Chamado pelos outros agentes enquanto leem o código (GitHub Copilot)',
    } satisfies Record<AgentId, string>,
  },

  teamsKind: {
    effort: { quick: 'Rápida', long: 'Demorada' },
    fromChat: (name: string) => `Teams · ${name}`,
    openInTeams: 'Abrir a conversa no Teams',
    fromMail: (subject: string) => `E-mail · ${subject}`,
    openInOutlook: 'Abrir o e-mail no Outlook',
    filter: { all: 'Todas', quick: 'Rápidas', long: 'Demoradas' },
    filterLabel: 'Mostrar tarefas',
  },

  teamsAgent: {
    /** O que a última leitura do Teams trouxe, dito no cartão da conexão. */
    lastRead: (messages: number, requests: number) =>
      `Última leitura: ${plural(messages, '1 mensagem nova', `${messages} mensagens novas`)}, ${requests === 0 ? 'nenhuma era pedido' : plural(requests, '1 virou pedido', `${requests} viraram pedidos`)}.`,
  },

  connections: {
    title: 'Conexões',
    intro: 'O que o app precisa para trabalhar por você.',
    /** Os cartões pequenos (18/12): um clique abre o cartão inteiro num modal. */
    tilesLabel: 'Conexões do app',
    tileOpen: (name: string, status: string, action: string) => `${action} ${name} (${status.toLowerCase()})`,
    tileAction: {
      connected: 'Ver',
      connecting: 'Continuar',
      attention: 'Resolver',
      disconnected: 'Conectar',
      manual: 'Conectar',
      unavailable: 'Ver',
    } satisfies Record<ConnectionStatus, string>,
    name: {
      copilot: 'GitHub Copilot',
      bedrock: 'AWS',
      azure: 'Azure DevOps',
      calendar: 'Microsoft 365',
      folders: 'Pastas do computador',
      teams: 'Teams',
      datadog: 'Datadog',
    } satisfies Record<ConnectionId, string>,
    role: {
      copilot: 'Inteligência artificial (toda a IA do app)',
      bedrock: 'Produção e custos',
      azure: 'Cards, código e pipelines',
      calendar: 'Calendário, Teams e e-mail, com um login só',
      folders: 'Onde ficam os repositórios',
      teams: 'Pedidos e avisos',
      datadog: 'Saúde e erros dos serviços',
    } satisfies Record<ConnectionId, string>,
    status: {
      connected: 'Conectado',
      connecting: 'Conectando…',
      attention: 'Precisa de atenção',
      disconnected: 'Desconectado',
      manual: 'Copiar e colar',
      unavailable: 'Ainda não disponível',
    } satisfies Record<ConnectionStatus, string>,
    connectedAs: (account: string) => `Conectado como ${account}`,
    projectsFound: (count: number) => plural(count, '1 projeto encontrado', `${count} projetos encontrados`),
    repositoriesFound: (count: number) => plural(count, '1 repositório encontrado', `${count} repositórios encontrados`),
    teamsDetail:
      'Sem conexão automática por enquanto. Você copia a mensagem no Teams e cola no app, que reconhece quem pediu. Para responder, o app deixa o texto pronto para colar.',
    test: 'Testar',
    testing: 'Testando…',
    testOk: (name: string) => `${name}: conexão funcionando.`,
    testAi: 'Testar IA',
    testAiOk: 'O Copilot respondeu. A IA está liberada para você.',
    testAwsOk: 'A AWS respondeu: a entrada está valendo.',
    awsServes: 'Serve a saúde de produção, os custos da AWS e o especialista em CloudFormation. A IA do app é o seu GitHub Copilot.',
    awsSignIn: 'Entrar na AWS',
    awsSignInAgain: 'Entrar na AWS de novo',
    awsSignInIntro:
      'O navegador abre o login da AWS. Entre como no console e escolha a sessão (o seu perfil de dev, por exemplo). O app guarda o login e renova sozinho, sem terminal e sem chave para colar.',
    awsMoreOptions: 'Outras formas de entrar e opções',
    /** "Outras formas de entrar" do Azure DevOps e do Copilot: um token, quando o login no navegador não dá. */
    tokenWay: {
      title: 'Outras formas de entrar',
      azureHint:
        'Só se o login da Microsoft não der certo neste computador. Crie um token pessoal no Azure DevOps (Configurações do usuário › Tokens de acesso pessoal) com Work Items, Code, Build e Project.',
      githubHint: 'Só se a empresa bloquear o login pelo navegador. Um token do GitHub da conta que tem a licença do Copilot.',
      azureLabel: 'Token pessoal do Azure DevOps',
      githubLabel: 'Token do GitHub',
      already: 'Já há um token guardado. Um novo troca o antigo.',
      use: 'Entrar com o token',
    },
    awsUseProfile: 'Conectar com perfil',
    awsRegion: 'Região da AWS',
    awsRegionHint: 'A região da AWS da empresa: us-east-1, sa-east-1…',
    awsProfile: 'Perfil da AWS (opcional)',
    awsProfileHint: 'O nome de um perfil do AWS CLI, inclusive de login único (aws sso login). Vazio: o que a AWS já usa neste computador.',
    automaticOffer: 'Com o Automático, cada pedido que chega (colado, falado ou do Teams) vira tarefa sozinho, com o código lido pela IA.',
    turnOnAutomatic: 'Ligar o Automático',
    automaticOn: 'Automático ligado.',
    connect: 'Conectar',
    connectAgain: 'Conectar de novo',
    disconnect: 'Desconectar',
    disconnected: (name: string) => `${name} desconectado.`,
    cancel: 'Cancelar',
    plan: (name: string) => `Plano ${name}`,
    method: {
      microsoft: 'com a sua conta Microsoft',
      az: 'pelo Azure CLI',
      pat: 'com token pessoal',
      gh: 'pelo GitHub CLI',
      device: 'com o código do GitHub',
      token: 'com token do GitHub',
      github: 'com a sua conta do GitHub',
      entra: 'com o login da Microsoft da empresa',
      m365: 'pelo navegador',
      'm365-code': 'com um código da Microsoft',
      'aws-profile': 'com o perfil da AWS',
      'aws-keys': 'com chaves de acesso da AWS',
      'aws-api-key': 'com a chave do Bedrock (de antes da 0.34; entre de novo)',
      'aws-console': 'com o login da AWS no navegador',
      'datadog-token': 'com um token do Datadog',
      'datadog-keys': 'com as chaves de API e de aplicativo do Datadog',
      'datadog-oauth': 'pelo login do Datadog no navegador',
    } satisfies Record<ConnectionMethod, string>,
    checked: (time: string) => `Conferido ${time}`,
    githubLogin: 'Qual conta do GitHub',
    githubLoginOption: {
      github: 'Conta do github.com (pessoal, ou da empresa com SSO)',
      ghe: 'GitHub da empresa com domínio próprio (.ghe.com)',
      entra: 'Conta gerenciada pela empresa (EMU), com o login da Microsoft',
    },
    githubLoginHint: {
      github: 'Abre o login do GitHub no navegador. Com SSO da empresa, autorize a organização quando o GitHub pedir.',
      ghe: 'Abre o login do GitHub da empresa no navegador.',
      entra: 'Abre o login da Microsoft da empresa. A empresa precisa ligar o GitHub ao Entra ID por OIDC e liberar o Copilot CLI.',
    },
    githubHost: 'Endereço do GitHub da empresa',
    githubHostMissing: 'Escreva o endereço do GitHub da empresa, como https://empresa.ghe.com.',
    org: 'Endereço da organização',
    orgHint: 'Como aparece no navegador: https://dev.azure.com/empresa',
    clientId: 'ID do aplicativo',
    clientIdHint: 'O ID que a TI cadastrou para o Maestro no Entra ID (Application ID). O mesmo aplicativo serve ao calendário e ao Teams.',
    m365: {
      intro:
        'Um login só para o Microsoft 365. Com o ID do aplicativo que a TI cadastrou, você entra com a sua conta e o Maestro passa a ler o seu calendário e as suas conversas do Teams, conforme as permissões que o aplicativo tem.',
      reaches: 'O que este login alcança',
      calendar: {
        on: 'Calendário: lendo as suas reuniões',
        off: 'Calendário: o aplicativo não tem a permissão (Calendars.ReadWrite)',
        notYet: 'Calendário: ainda não entrou com este login',
      },
      teams: {
        on: 'Teams: lendo as suas conversas',
        off: 'Teams: o aplicativo não tem a permissão (Chat.Read)',
        notYet: 'Teams: ainda não entrou com este login',
      },
      mail: {
        on: 'E-mail: lendo os e-mails que te marcam',
        off: 'E-mail: o aplicativo não tem a permissão (Mail.Read)',
        notYet: 'E-mail: ainda não entrou com este login',
        readOnly: 'Só leitura: o Maestro não responde, não move nem marca e-mail como lido. Entra o que te cita com @ ou é para você em "Para".',
      },
      askIt: 'Peça à TI a permissão que falta e clique em Conectar de novo: o login é o mesmo.',
      notYet: 'Clique em Conectar de novo e entre com a mesma conta: um login só liga o calendário e o Teams.',
      reconnect: 'Conectar de novo',
    },
    datadog: {
      intro: 'O Maestro lê o Datadog, sem mudar nada lá: a saúde dos serviços e os erros vão para o Dashboard, um monitor em alerta vira erro em produção, e os agentes consultam logs, métricas e traces pelo MCP do Datadog.',
      url: 'Endereço do Datadog',
      urlHint: 'O que aparece no navegador quando você abre o Datadog, como https://suaempresa.datadoghq.com ou https://app.datadoghq.eu.',
      urlMissing: 'Cole o endereço do Datadog que você usa no navegador.',
      signIn: 'Entrar no Datadog',
      signInAgain: 'Entrar no Datadog de novo',
      signInHow: 'O navegador abre o Datadog. Entre como de costume (com o login único da empresa, se houver) e clique em Authorize. O Maestro volta conectado, sem token para colar.',
      adminNote:
        'Antes, um administrador do Datadog liga o MCP em Organization Settings › MCP Access. Se a organização limita os endereços de volta, ele também adiciona http://localhost em MCP OAuth Redirect URLs.',
      otherWays: 'Outras formas de entrar (token)',
      otherWaysHint: 'Para quando o login no navegador não é possível, como numa conta de serviço. O login no navegador é o recomendado.',
      useToken: 'Conectar com o token',
      siteOf: (site: string) => `Site ${site}`,
      token: 'Token do Datadog',
      tokenHint: 'Crie em Datadog › Personal Settings › Access Tokens, com as permissões mcp_read, monitors_read e logs_read_data. Fica cifrado neste computador.',
      tokenKept: 'Token guardado, cifrado neste computador.',
      tokenAlready: 'Já há um token guardado. Escreva outro só para trocar.',
      keys: 'Usar chaves de API e de aplicativo',
      keysHint: 'O jeito antigo, para contas sem tokens pessoais. O Datadog recomenda o token.',
      apiKey: 'Chave de API',
      appKey: 'Chave de aplicativo',
      needToken: 'Escreva o token do Datadog (ou as duas chaves) para conectar.',
      tools: (count: number) => (count === 1 ? '1 ferramenta do MCP para os agentes' : `${count} ferramentas do MCP para os agentes`),
      readOnly: 'O app só lê o Datadog. Os agentes só usam as ferramentas de leitura.',
      how: [
        'A cada 5 minutos, o Maestro lê os monitores e conta os erros nos logs de cada serviço.',
        'O Dashboard mostra os serviços que pedem atenção primeiro, com os erros da última hora.',
        'Um monitor que entra em alerta aparece em "Erros em produção" e pode virar card de bug.',
        'Os agentes de bug e de correção consultam o Datadog sozinhos enquanto investigam.',
      ],
      envLabel: 'Ambiente olhado',
      envHint: 'A etiqueta env de produção (prod, production). Vazio: todos.',
      saved: 'Guardado. A próxima leitura já usa isso.',
      readNow: 'Ler agora',
      readDone: 'Datadog lido de novo.',
    },
    calendarReadOnly: 'O app só lê o calendário. O nome das reuniões fica neste computador e não vai para a IA.',
    teams: {
      intro:
        'Com o Teams conectado, as mensagens que chegam nas suas conversas viram pedidos sozinhas: um agente com um modelo básico (barato) lê cada uma e decide se é pedido, de que tipo e se é rápido ou demorado.',
      clientIdHint: 'O mesmo aplicativo do Entra ID do calendário (Application ID), com a permissão Chat.Read (e ChatMessage.Send e Files.ReadWrite para o grupo de homologação). O passo a passo está logo acima.',
      readOnly: 'O app lê só as conversas individuais (sem grupos, canais e chat de reunião) e só escreve no grupo de homologação que você escolher. Mensagens que não são pedido não ficam guardadas.',
      how: [
        'A cada minuto, o app vê o que chegou nas suas conversas.',
        'O agente do Teams lê e descarta o que não é pedido ("oi, tudo bem?", "ok", "valeu", "pode falar?").',
        'Um pedido entra em Minhas tarefas já escrito, com o tipo do card no board (Bug, User Story, Feature...) e se é rápido ou demorado.',
        'Um ajuste de algo em andamento vira pendência da tarefa.',
      ],
      automaticOff: 'O Automático está desligado: os pedidos esperam em "Para aprovar" e viram tarefa com um clique.',
      cardLabel: 'Quando um pedido do Teams ou do e-mail vira tarefa',
      cardOption: { propor: 'Deixar o card do board para eu aprovar', fazer: 'Criar o card no board sozinho' },
      cardSaved: 'Pronto. Vale para os próximos pedidos do Teams e do e-mail.',
    },
    entraGuide: {
      title: 'Como cadastrar o aplicativo no Entra ID (uma vez só)',
      steps: [
        'No portal do Entra (entra.microsoft.com), abra Aplicativos › Registros de aplicativo › Novo registro. Nome: Maestro. Tipo de conta: só este diretório (ou várias organizações, se outras empresas forem usar).',
        'Em "URI de redirecionamento", escolha "Cliente público/nativo (celular e área de trabalho)" e escreva http://localhost. Não é site nem SPA: sem segredo de cliente.',
        'Em Autenticação, ligue "Permitir fluxos de cliente público". É o que deixa usar "Usar um código" quando o navegador não volta para o app.',
        'Em Permissões de API › Adicionar uma permissão › Microsoft Graph › Permissões delegadas, marque as da lista abaixo. Nenhuma permissão de aplicativo.',
        'Se a empresa não deixa cada pessoa aprovar sozinha, um administrador clica em "Conceder consentimento do administrador".',
        'Na Visão geral, copie o "ID do aplicativo (cliente)" e cole no campo abaixo.',
      ],
      permissionsTitle: 'Permissões delegadas do Microsoft Graph',
      permissions: [
        ['User.Read', 'saber quem entrou'],
        ['offline_access', 'manter o login'],
        ['Chat.Read', 'ler as suas conversas do Teams'],
        ['Mail.Read', 'ler os e-mails que te marcam (só leitura)'],
        ['ChatMessage.Send', 'postar no grupo de homologação'],
        ['Files.ReadWrite', 'compartilhar o roteiro de teste (Excel) com o grupo'],
        ['Calendars.ReadWrite', 'ler o calendário e marcar o bloco do modo foco'],
      ] as ReadonlyArray<readonly [string, string]>,
      personal:
        'Precisa ser uma conta de trabalho ou escola (Microsoft 365). Contas pessoais (outlook.com, hotmail) não leem conversas do Teams pelo Graph.',
      copy: 'Copiar o pedido para a TI',
      forIt:
        'Podem cadastrar um aplicativo para o Maestro no Microsoft Entra ID? Plataforma "Mobile and desktop applications" com o redirect URI http://localhost, "Allow public client flows" ligado, sem client secret. Permissões delegadas do Microsoft Graph: User.Read, offline_access, Chat.Read, Mail.Read, ChatMessage.Send, Files.ReadWrite e Calendars.ReadWrite, com consentimento de administrador se a política da empresa exigir. Preciso do Application (client) ID e do Directory (tenant) ID.',
    },
    step: {
      starting: 'Começando…',
      downloading: (percent: number) => `Baixando o motor do Copilot (só na primeira vez)… ${percent}%`,
      waitingLogin: 'Termine o login da Microsoft na janela que abriu, ou no navegador.',
      waitingBrowser: 'Termine o login do GitHub no navegador que abriu. Depois volte para cá.',
      openAgain: 'Abrir de novo',
      useCode: 'Usar um código',
      useCodeHint: 'Se o navegador não voltar para o app, entre com um código.',
      deviceCode: 'No site do GitHub, digite este código:',
      copyAndOpen: 'Copiar código e abrir o GitHub',
      codeCopied: 'Código copiado. Cole no site do GitHub.',
      chooseProjects: 'Em quais projetos você trabalha? Cada um vira um sistema.',
      alreadySystem: 'já em uso',
      fromShared: 'da configuração recebida',
      continue: 'Continuar',
      noProjects: 'Marque pelo menos um projeto.',
      /** Depois de marcar um projeto novo: quais repositórios dele o app usa. */
      repositoriesOf: (project: string) => `Repositórios de ${project} que o Maestro vai usar`,
      laterInSystems: 'Os repositórios dos projetos já em uso são escolhidos em Sistemas, mais abaixo.',
      cardsOnly: 'só guarda os cards',
      /** O login da AWS no navegador: não há código para digitar. */
      aws: {
        waitingBrowser: 'Termine o login da AWS no navegador que abriu e escolha a sessão do console. Depois volte para cá.',
        useCodeHint: 'Se o navegador não abriu, clique em Abrir de novo.',
      },
      /** O login do Datadog no navegador: não há código para digitar. */
      datadog: {
        waitingBrowser: 'Termine o login do Datadog no navegador que abriu e clique em Authorize. Depois volte para cá.',
        useCodeHint: 'Se o navegador não abriu, clique em Abrir de novo.',
      },
      /** Os mesmos passos, para o login da Microsoft (Microsoft 365 e Azure DevOps). */
      microsoft: {
        waitingBrowser: 'Termine o login da Microsoft no navegador que abriu. Depois volte para cá.',
        useCodeHint: 'Se o navegador mostrar um erro (como AADSTS50011) ou não voltar para o app, entre com um código.',
        deviceCode: 'No site da Microsoft, digite este código:',
        copyAndOpen: 'Copiar código e abrir a Microsoft',
        codeCopied: 'Código copiado. Cole no site da Microsoft.',
      },
    },
    problem: {
      'org-missing': ['Falta o endereço da organização.', 'Cole o endereço do Azure DevOps do cliente, como aparece no navegador.'],
      'github-host-missing': ['Falta o endereço do GitHub da empresa.', 'Escreva o endereço como aparece no navegador, como https://empresa.ghe.com.'],
      'az-missing': [
        'Não encontrei o Azure CLI neste computador.',
        'Instale o Azure CLI e clique em Conectar de novo. Se não puder instalar, use um token pessoal em "Outras formas de entrar", logo abaixo.',
      ],
      'az-login-failed': ['O login da Microsoft não terminou.', 'Clique em Conectar de novo e termine o login na janela que abrir.'],
      'blocked-by-company': [
        'As regras da empresa bloquearam este acesso.',
        'O cliente não permite entrar por este caminho neste computador. Tente um token pessoal em "Outras formas de entrar", logo abaixo, ou fale com a TI.',
      ],
      'token-invalid': [
        'O token não foi aceito.',
        'Ele pode ter vencido ou estar sem as permissões certas. Crie outro e troque em "Outras formas de entrar", logo abaixo.',
      ],
      'no-access': [
        'Sua conta não tem acesso a esta organização.',
        'Confira o endereço, ou peça acesso a quem administra o Azure DevOps do cliente.',
      ],
      offline: [
        'Sem conexão (ou o proxy da empresa não deixou passar).',
        'Confira a rede. Se a empresa usa um proxy que o Windows não conhece, ajuste em Ajustes › Avançado.',
      ],
      'engine-download-failed': [
        'Não consegui baixar o motor do Copilot.',
        'A rede pode estar bloqueando o registro do npm. Tente de novo, ou aponte um motor já instalado em Ajustes › Avançado.',
      ],
      'engine-blocked': [
        'O motor do Copilot não abriu neste computador.',
        'Pode ser o antivírus ou uma regra da empresa. Mostre esta mensagem à TI.',
      ],
      'github-login-failed': [
        'O login no GitHub não terminou.',
        'Clique em Conectar de novo. Se a empresa bloquear o código, use um token do GitHub em "Outras formas de entrar", logo abaixo.',
      ],
      'copilot-policy': [
        'A consultoria ainda não liberou o Copilot fora do editor.',
        'Peça ao administrador do Copilot para ligar a política "Copilot CLI". Mostre esta mensagem a ele.',
      ],
      'copilot-no-seat': [
        'Esta conta do GitHub não tem licença do Copilot.',
        'Confira se entrou com a conta da consultoria, ou peça uma licença ao administrador.',
      ],
      'm365-app-id-missing': [
        'Falta o ID do aplicativo.',
        'Cole o ID do aplicativo que a TI cadastrou para o Maestro (Application ID, também chamado de client ID).',
      ],
      'm365-consent': ['A TI ainda não aprovou este aplicativo.', 'Peça à TI a aprovação de administrador. A mensagem abaixo diz o que falta.'],
      'm365-app-unknown': [
        'A Microsoft não achou este aplicativo na empresa.',
        'Confira o ID do aplicativo. Se estiver certo, mande a mensagem abaixo à TI.',
      ],
      'm365-blocked': [
        'As regras de acesso da empresa bloquearam o login.',
        'Pode ser preciso entrar pelo computador ou pela rede da empresa. Se já estiver neles, mande a mensagem abaixo à TI.',
      ],
      'm365-public-client': [
        'O aplicativo foi cadastrado como site, e não como app de computador.',
        'A TI precisa ajustar o cadastro. A mensagem abaixo diz como.',
      ],
      'm365-no-calendar': [
        'O aplicativo não tem permissão para ler o calendário.',
        'A TI precisa dar essa permissão. A mensagem abaixo diz qual.',
      ],
      'm365-no-permission': [
        'O aplicativo entrou, mas não pode ler nem o calendário nem o Teams.',
        'A TI precisa dar ao aplicativo as permissões do calendário e do Teams. A mensagem abaixo diz quais.',
      ],
      'teams-no-chat': [
        'O aplicativo não tem permissão para ler as conversas do Teams.',
        'Falta a permissão Chat.Read no aplicativo do Entra ID. A mensagem abaixo diz o que pedir.',
      ],
      'mail-no-read': [
        'O aplicativo não tem permissão para ler os e-mails do Outlook.',
        'Falta a permissão Mail.Read no aplicativo do Entra ID. Depois de adicionar, conecte o Microsoft 365 de novo.',
      ],
      'teams-no-send': [
        'O aplicativo não tem permissão para postar no grupo do Teams.',
        'Faltam as permissões ChatMessage.Send e Files.ReadWrite no aplicativo do Entra ID. Depois de adicionar, conecte o Microsoft 365 de novo.',
      ],
      'm365-login-again': ['O login da Microsoft venceu.', 'Clique em Conectar de novo e entre outra vez.'],
      'm365-login-failed': [
        'O login da Microsoft não terminou.',
        'Clique em Conectar de novo. Se o navegador mostrar um erro, use "Usar um código".',
      ],
      'aws-credentials': [
        'A AWS não aceitou a entrada.',
        'Clique em Entrar na AWS e termine o login no navegador. Com um perfil de login único, faça antes o aws sso login --profile nome.',
      ],
      'aws-login-permission': [
        'A AWS aceitou o login, mas a sua conta não pode entrar por ferramentas.',
        'Peça a quem administra a AWS a política SignInLocalDevelopmentAccess (ou as permissões signin:AuthorizeOAuth2Access e signin:CreateOAuth2Token) e clique em Entrar na AWS de novo.',
      ],
      'datadog-credentials': [
        'O Datadog não aceitou a entrada.',
        'Clique em Entrar no Datadog e autorize de novo. Se você usa um token, confira se ele não venceu e se tem as permissões mcp_read, monitors_read e logs_read_data.',
      ],
      'datadog-no-mcp': [
        'O Datadog entrou, mas o MCP não está liberado para você.',
        'Um administrador do Datadog precisa ligar o acesso ao MCP (Organization Settings › MCP Access) e dar a permissão mcp_read ao seu papel.',
      ],
      'datadog-site': [
        'Não achei a sua conta neste endereço do Datadog.',
        'Cole o endereço que aparece no navegador quando você abre o Datadog, como https://suaempresa.datadoghq.com ou https://app.datadoghq.eu.',
      ],
      'datadog-url': [
        'Este endereço não é de um Datadog que o Maestro consegue usar.',
        'Cole o endereço que aparece no navegador quando você abre o Datadog, como https://suaempresa.datadoghq.com. Os sites do governo americano (ddog-gov.com) não têm o MCP.',
      ],
      'datadog-login-failed': ['O login no Datadog não terminou.', 'Clique em Entrar no Datadog de novo e, na página do Datadog, clique em Authorize.'],
      'datadog-redirect': [
        'O Datadog recusou voltar para o Maestro.',
        'A sua organização limita os endereços de volta. Peça a um administrador do Datadog para adicionar http://localhost em Organization Settings › MCP OAuth Redirect URLs, ou use um token em "Outras formas de entrar".',
      ],
      unexpected: ['Algo deu errado ao conectar.', 'Tente de novo. Se continuar, gere o diagnóstico e me mande.'],
    } satisfies Record<ConnectionProblemKind, readonly [string, string]>,
    /** O que mandar para a TI da empresa, nos problemas que só ela pode resolver. `app` é o ID do app que ela registrou. */
    forIt: {
      'm365-consent': (app: string) =>
        `O aplicativo do Maestro (Application ID ${app}) precisa de consentimento de administrador no Microsoft Entra para as permissões delegadas do Microsoft Graph Calendars.ReadBasic (ou Calendars.Read) e offline_access. O login devolveu AADSTS65001.`,
      'm365-app-unknown': (app: string) =>
        `O login devolveu AADSTS700016: o aplicativo ${app} não foi encontrado no diretório. Podem confirmar o Application (client) ID e o Directory (tenant) ID do aplicativo do Maestro?`,
      'm365-blocked': (app: string) =>
        `O login no aplicativo ${app} (Maestro) devolveu AADSTS53003, de uma regra de acesso condicional. Podem ver se ele pode ser usado neste computador e nesta rede?`,
      'm365-public-client': (app: string) =>
        `O login devolveu AADSTS7000218. No cadastro do aplicativo ${app}, em Authentication: adicionar a plataforma "Mobile and desktop applications" com o endereço http://localhost e ligar "Allow public client flows".`,
      'm365-no-calendar': (app: string) =>
        `O aplicativo ${app} (Maestro) entrou, mas sem permissão de calendário. Falta a permissão delegada do Microsoft Graph Calendars.ReadBasic (ou Calendars.Read), com consentimento de administrador.`,
      'm365-no-permission': (app: string) =>
        `O aplicativo ${app} (Maestro) entrou, mas sem as permissões que ele usa. Faltam as permissões delegadas do Microsoft Graph Calendars.ReadWrite (calendário e bloco de foco) e Chat.Read (conversas do Teams), com consentimento de administrador se a política da empresa exigir.`,
      'teams-no-send': (app: string) =>
        `O aplicativo ${app} (Maestro) entrou, mas não pode postar no Teams. Faltam as permissões delegadas do Microsoft Graph ChatMessage.Send (mandar mensagem no grupo de homologação) e Files.ReadWrite (guardar o roteiro de teste no OneDrive e compartilhar com o grupo), com consentimento de administrador se a política da empresa exigir.`,
      'teams-no-chat': (app: string) =>
        `O aplicativo ${app} (Maestro) entrou, mas sem permissão para ler as conversas do Teams. Falta a permissão delegada do Microsoft Graph Chat.Read, com consentimento de administrador se a política da empresa exigir.`,
      'mail-no-read': (app: string) =>
        `O aplicativo ${app} (Maestro) entrou, mas sem permissão para ler os e-mails. Falta a permissão delegada do Microsoft Graph Mail.Read (só leitura: o Maestro não manda nem mexe em e-mail), com consentimento de administrador se a política da empresa exigir.`,
    } satisfies Partial<Record<ConnectionProblemKind, (app: string) => string>>,
    forItTitle: 'Mensagem para a TI',
    copyForIt: 'Copiar mensagem para a TI',
    forItCopied: 'Mensagem copiada. Cole no chamado ou no chat da TI.',
    diagnostics: 'Gerar diagnóstico',
    diagnosticsDemo: 'No app instalado, este botão guarda o diagnóstico numa pasta, sem tokens e sem o conteúdo.',
    diagnosticsSaved: 'Diagnóstico guardado. A pasta abriu: envie o arquivo conexoes.json.',
    diagnosticsReadme: [
      'Diagnóstico das conexões do Maestro.',
      '',
      'conexoes.json  O que o Azure DevOps, o Azure CLI e o motor do Copilot',
      '               responderam nas últimas tentativas. Não tem tokens. Nomes',
      '               de pessoas, da organização, de projetos, de repositórios e',
      '               de pastas viraram "x" e "9". Pode enviar.',
    ].join('\n'),
    usedThisMonth: (credits: number) => `${credits.toLocaleString('pt-BR')} créditos de IA usados este mês`,
    repositories: {
      linked: (count: number) => plural(count, '1 repositório no computador', `${count} repositórios no computador`),
      missing: (count: number) => plural(count, 'falta clonar 1', `faltam clonar ${count}`),
      searchedIn: (folder: string) => `Procurei em ${folder}`,
      none: 'Nenhum repositório dos seus sistemas apareceu no computador.',
      needAzure: 'Conecte o Azure DevOps primeiro: é por ele que o app sabe quais repositórios procurar.',
      findAgain: 'Procurar de novo',
      found: (count: number) => plural(count, 'Achei 1 repositório.', `Achei ${count} repositórios.`),
      notCloned: 'Falta clonar',
      fetched: (time: string) => `atualizado ${time}`,
      list: 'Repositórios dos seus sistemas',
      clone: 'Clonar',
      cloneOne: (name: string) => `Clonar ${name}`,
      cloneMissing: (count: number) => plural(count, 'Clonar o que falta', `Clonar os ${count} que faltam`),
      cloned: (count: number) => plural(count, 'Clonei 1 repositório.', `Clonei ${count} repositórios.`),
      nothingToClone: 'Nada para clonar: todos já estão no computador.',
      cloneFailed: (name: string, why: string) => `Não consegui clonar ${name}: ${why}`,
      cloneProblem: {
        'git-missing': 'o Git não está instalado neste computador. Instale o Git e tente de novo.',
        auth: 'o Azure DevOps recusou o acesso. Confira o token em Conexões › Azure DevOps.',
        offline: 'sem conexão com o Azure DevOps agora.',
        exists: 'já existe uma pasta com esse nome que não é este repositório.',
        unexpected: 'algo deu errado no Git. Veja o diagnóstico em Ajustes.',
      } satisfies Record<CloneProblem, string>,
    },
    aiAllowed: 'A IA pode ler o código deste sistema',
    aiAllowedHint: 'Deixe desligado se o contrato com o cliente não permite usar IA no código.',
    removeSystem: 'Remover sistema',
    removeSystemConfirm: (name: string) => `Remover ${name}? As tarefas e as notas do cérebro continuam aqui.`,
    removedSystem: (name: string) => `${name} removido.`,
    addSystems: 'Escolher projetos',
    systems: 'Sistemas',
    /** O projeto do Azure que só guarda os cards de todos os outros (`domain/connections/cards-project`). */
    cardsProject: {
      question: 'Algum projeto só guarda os cards dos outros?',
      hint: 'Em muitos times, um projeto do Azure existe só para os cards. Os cards de todos os sistemas passam a ser lidos e criados nele, e ele fica de fora de pipelines, pull requests, saúde e Subidas.',
      label: 'Projeto que guarda os cards',
      none: 'Nenhum: cada projeto guarda os seus',
      save: 'Usar este projeto',
      saved: (project: string) => (project ? `Os cards agora ficam em ${project}.` : 'Cada projeto volta a guardar os próprios cards.'),
      removes: (systems: string) => `O sistema ${systems} sai da lista: ele vira só o lugar dos cards. As tarefas e notas ficam.`,
      current: (project: string) => `Os cards de todos os sistemas ficam em ${project}.`,
      fixed: 'O mesmo de todos os sistemas, escolhido acima em "Projeto que guarda os cards".',
      defaultTeam: 'Time padrão do projeto',
      team: 'Time (quadro)',
    },
    systemLine: (project: string, repos: number, pipelines: number) =>
      `Cards: ${project} · ${repos} ${repos === 1 ? 'repositório' : 'repositórios'} · ${pipelines} ${pipelines === 1 ? 'pipeline' : 'pipelines'}`,
    systemsIntro: 'O Maestro descobre tudo sozinho pelo Azure. A branch você escolhe na hora: ao começar a tarefa e ao agendar a Subida.',
    /** O cartão do sistema enxuto: o que foi descoberto em linhas, e o resto num clique. */
    simple: {
      cards: (project: string, board: string) => `Cards: ${project}${board ? ` › ${board}` : ''}`,
      code: (project: string, repositories: string) => `Código: ${project} · ${repositories}`,
      pipelines: (project: string, pipelines: string) => `Pipelines: ${project} · ${pipelines}`,
      change: 'Mudar onde fica cada coisa',
      advanced: 'Branches e testes por repositório (avançado)',
      advancedHint: 'Descobertos sozinhos. Mude só se o seu time usa outros nomes.',
    },
    whereCards: 'Onde ficam os cards?',
    datadogServices: 'Serviços no Datadog',
    datadogServicesHint: (auto: string) => `Separados por vírgula. Vazio: ${auto || 'pelos nomes dos repositórios'}.`,
    datadogLine: (services: string) => `Datadog: ${services}`,
    whereCode: 'Onde fica o código?',
    wherePipelines: 'Onde ficam as pipelines?',
    project: 'Projeto',
    board: 'Quadro',
    repositoriesChosen: (count: number) => plural(count, '1 repositório', `${count} repositórios`),
    /** "Escolher repositórios": quais repositórios do projeto o app usa. Os outros somem de tudo. */
    repositoryPicker: {
      inUse: (used: number, total: number) =>
        total === used ? plural(total, 'Usando o único repositório', `Usando todos os ${total} repositórios`) : `Usando ${used} de ${total} repositórios`,
      choose: 'Escolher repositórios',
      hint: 'Os que ficarem desmarcados somem de tudo: saúde, Cérebro, time, pipelines, subidas e bibliotecas. Dá para mudar quando quiser.',
      all: 'Marcar todos',
      none: 'Desmarcar todos',
      filter: 'Filtrar repositórios',
      noMatch: 'Nenhum repositório com esse nome.',
      noneKnown: 'Ainda não conheço os repositórios deste projeto. Conecte o Azure DevOps de novo e marque o projeto.',
      count: (used: number, total: number) => `${used} de ${total} marcados`,
    },
    pipelinesChosen: (count: number) => plural(count, '1 pipeline', `${count} pipelines`),
    repository: 'Repositório',
    folder: 'Pasta no computador',
    baseBranch: 'Branch de origem',
    environmentBranch: (environment: string) => `Branch de ${environment}`,
    baseBranchHint: 'A branch de cada tarefa nasce daqui.',
    testCommand: 'Como testar',
    testCommandHint: 'O comando que roda os testes deste repositório, na pasta dele. Vazio: o padrão (TESTES_COMANDO) ou o que o app descobre sozinho.',
    testCommandAuto: 'o app descobre',
    saved: (name: string) => `${name} salvo.`,
  },

  /** O menu do app ao lado do relógio. */
  /** O que o app escreve no card da pessoa, do jeito que o histórico da tarefa diz. */
  board: {
    moved: (cardId: number, state: string) => `O card ${cardId} foi para ${state}.`,
  },

  tray: {
    open: 'Abrir o Maestro',
    capture: 'Novo pedido ou card',
    quit: 'Sair',
    now: (title: string) => `Agora: ${title}`,
    suggest: 'Por onde começo?',
    tooltipNow: (title: string) => `Maestro · Agora: ${title}`,
    stillHereTitle: 'O Maestro continua aberto',
    stillHere: (captureShortcut: string) =>
      `Ele fica aqui, ao lado do relógio. ${captureShortcut} continua anotando pedidos. Para fechar de vez, clique no ícone com o botão direito e escolha Sair.`,
  },

  /** Algo errado com o próprio app, dito com clareza, com o que foi feito a respeito. */
  problems: {
    label: 'Avisos do app',
    dismiss: 'Entendi',
    text: {
      'data-restored':
        'Não consegui ler seus dados e abri a cópia mais recente que estava boa. Mudanças feitas depois dela podem ter se perdido. O arquivo com problema foi guardado, sem alteração, na pasta de dados.',
      'data-unreadable':
        'Não consegui ler seus dados e não achei nenhuma cópia. O app começou vazio. O arquivo antigo foi guardado, sem alteração, na pasta de dados.',
      'data-newer':
        'Seus dados foram gravados por uma versão mais nova do Maestro. Abri só para ler: nada do que você fizer agora será guardado. Instale a versão mais nova para voltar ao normal.',
      'data-not-kept':
        'Não estou conseguindo guardar no disco. O que você anotar agora pode não estar aqui amanhã. Confira o espaço livre e se a pasta de dados pode ser escrita.',
      'ai-blocked':
        'O motor da IA não abriu neste computador; pode ser o antivírus ou uma regra da empresa. A pré-validação fica parada até isso ser resolvido.',
      'app-error':
        'Aconteceu um erro inesperado dentro do Maestro. Ele continua aberto, mas a última coisa que você fez pode não ter dado certo: confira e, se precisar, faça de novo. Os detalhes ficaram anotados na pasta do diagnóstico.',
    },
    brainUnreadable: (files: readonly string[]) =>
      `Não consegui ler ${files.length === 1 ? `a nota ${files[0]}` : `${files.length} notas (${files.join(', ')})`} na pasta do Cérebro. Elas ficam como estão até você consertar o cabeçalho ou apagar o arquivo.`,
    shortcutTaken: (name: string, keys: string) =>
      `O atalho ${keys} (${name}) já está em uso por outro programa. Use o botão do app.`,
    shortcutName: { capture: 'Novo pedido ou card', magnifier: 'Lupa' },
  },

  /** As palavras do app enquanto nada está conectado: tudo fica neste computador. */
  local: {
    keptHere: 'Tudo guardado neste computador',
    progress: 'Andamento',
    progressHint: 'Sem conexão com o Azure, é você quem diz em que pé a tarefa está.',
    finish: 'Concluir',
    finishNamed: (title: string) => `Concluir: ${title}`,
    finished: 'Tarefa concluída.',
    finishedWithPending: (count: number) =>
      `Tarefa concluída. Ainda ${plural(count, 'há 1 pendência aberta', `há ${count} pendências abertas`)} nela.`,
    about:
      'Seus pedidos, pendências e tarefas ficam neste computador. O app só fala com o Azure DevOps e com o GitHub Copilot depois que você conecta, e a IA só recebe algo quando você pede, ou sozinha com o Automático ligado.',
    connectionsIntro: 'Por enquanto o app funciona sozinho, sem conectar em nada. As conexões chegam nas próximas versões.',
    teamsDetail:
      'Para trazer um pedido, copie a mensagem e cole no app, ou fale no microfone do "Novo pedido ou card".',
    comingSoon: {
      copilot: 'Vai organizar pedidos, revisar código e escrever para o cliente.',
      bedrock: 'Vai olhar a saúde e os custos de produção.',
      azure: 'Vai criar e mover cards, abrir Pull Requests e rodar pipelines.',
      calendar: 'Vai ler as suas reuniões, para pausar a tarefa e saber quanto tempo livre você tem.',
      folders: 'Vai montar a pasta de cada tarefa, com os repositórios na branch certa.',
      teams: '',
      datadog: 'Vai mostrar a saúde dos serviços e os erros de produção que estão no Datadog.',
    } satisfies Record<ConnectionId, string>,
  },

  /** Os dias de trabalho, nos Ajustes (`domain/tasks/workdays`). */
  workdays: {
    title: 'Dias de trabalho',
    hint: 'Os dias em que o Maestro conta o tempo de cada tarefa e monta a daily. O "ontem" da daily é o último destes dias.',
    weekdays: ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'],
    weekdayNames: ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'],
    none: 'Nenhum dia marcado: o tempo de cada tarefa conta todos os dias.',
  },

  /** "Meu dia": a daily pronta, as horas no card, a passagem de bastão e a semana em números. */
  myDay: {
    title: 'Meu dia',
    hint: 'Daily, horas, semana',
    offline: 'O Azure DevOps não respondeu. Confira a conexão e tente de novo.',
    noCard: 'Sem card no Azure: não há onde lançar.',
    gone: 'A tarefa não existe mais.',
    actions: {
      daily: 'Daily pronta',
      dailyHint: 'Ontem, hoje e travado, para colar no Teams',
      hours: 'Horas no card',
      hoursHint: 'O tempo de cada tarefa no Completed Work',
      week: 'Minha semana',
      weekHint: 'Seus números, só para você',
      handoff: 'Passar o bastão',
      handoffHint: 'Férias ou troca de time: os cards para um colega',
    },
    hoursWaiting: (count: number) => (count === 1 ? '1 tarefa com horas de hoje para lançar.' : `${count} tarefas com horas de hoje para lançar.`),
    weekReady: 'Sexta-feira: sua semana em números está pronta.',
    today: (time: string) => `Hoje: ${time} contadas nas tarefas.`,
    todayNone: 'Hoje ainda não há tempo contado: ele conta enquanto uma tarefa é a atual.',
    daily: {
      title: 'Daily pronta',
      intro: 'Montada com o "onde parei" de cada tarefa, o tempo em cada uma, os pull requests, as subidas e os cards. Leia, ajuste e cole no Teams.',
      yesterday: 'Ontem',
      lastDay: (weekday: string) => `Último dia (${weekday})`,
      today: 'Hoje',
      blockedTitle: 'Travado',
      nothingDone: 'Nada registrado.',
      nothingToday: 'Ainda escolhendo por onde começar.',
      nothingBlocked: 'Nada travado.',
      doneLine: (card: string, what: string) => `${card}: ${what}`,
      workedLine: (card: string) => `${card}: segui trabalhando`,
      todayCurrent: (card: string) => `Sigo em ${card}`,
      todayDue: (card: string) => `${card} vence hoje`,
      todayContinue: (card: string) => `Continuar ${card}`,
      todayRelease: (clock: string, cards: string) => (cards ? `Subida para produção às ${clock} (${cards})` : `Subida para produção às ${clock}`),
      blockedLine: (card: string, why: string) => `${card}: ${why}`,
      blocked: {
        changes: 'a revisão pediu mudanças',
        client: (days: number) => (days === 1 ? 'esperando a validação do cliente há 1 dia' : `esperando a validação do cliente há ${days} dias`),
        promotion: (environment: string) => `a subida para ${environment} falhou`,
        reviewHeld: (environment: string) => `a revisão da IA segurou a subida para ${environment}`,
        conflict: 'a Subida para produção deu conflito',
        release: 'a Subida para produção falhou',
        asked: (who: string | undefined) => (who ? `esperando ${who} responder as dúvidas no card` : 'esperando resposta às dúvidas no card'),
      },
      label: 'O texto da daily',
      edited: 'Você mudou o texto. "Montar de novo" volta ao que o Maestro montou.',
      rebuild: 'Montar de novo',
      copy: 'Copiar',
      copied: 'Daily copiada. É só colar no Teams.',
      sources: (done: number, today: number, blocked: number) => `${done} de ontem · ${today} para hoje · ${blocked} travado${blocked === 1 ? '' : 's'}`,
    },
    hours: {
      title: 'Horas no card',
      intro: 'O tempo em que cada tarefa foi a atual, dentro do seu horário de trabalho. Confira, corrija e mande: as horas somam no campo Completed Work do card.',
      day: 'Dia',
      task: 'Tarefa',
      counted: 'Contado',
      hoursLabel: (title: string) => `Horas para ${title}`,
      said: 'Você disse',
      sent: (hours: string) => `Já foi ${hours} para o card`,
      noCard: 'Sem card',
      empty: 'Nenhum tempo contado neste dia. O tempo conta sozinho enquanto uma tarefa é a atual ("Fazer agora" ou o checkout da branch dela).',
      total: (hours: string) => `Total: ${hours}`,
      send: (count: number) => (count === 1 ? 'Mandar para 1 card' : `Mandar para ${count} cards`),
      nothingToSend: 'Nada para mandar',
      sentAll: (count: number) => (count === 1 ? 'Horas lançadas em 1 card.' : `Horas lançadas em ${count} cards.`),
      someFailed: 'Algumas horas não foram: veja o que o Azure disse em cada uma.',
      refused: (said: string) => `O Azure não aceitou: ${said}`,
      typeHint: 'Alguns tipos de card (como User Story) não têm Completed Work: o Azure recusa, e as horas ficam aqui.',
      changed: 'O card mudou enquanto isso. Tente de novo.',
      invalid: 'As horas precisam ficar entre 0 e 24.',
      history: (hours: number, total: number) =>
        `${hours.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} h lançadas no card (Completed Work agora em ${total.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} h).`,
      noAzure: 'Conecte o Azure DevOps para mandar as horas para os cards.',
    },
    handoff: {
      title: 'Passar o bastão',
      intro: 'Para férias ou troca de time. Escolha o colega e as tarefas: cada card recebe um comentário com o resumo (onde parou, branch, pull request, Subida, quem pediu) e passa a ser dele.',
      to: 'Para quem',
      toHint: 'O e-mail do colega, como está no Azure DevOps.',
      toPlaceholder: 'nome@empresa.com.br',
      tasks: 'Tarefas',
      selectAll: 'Marcar todas',
      selectNone: 'Desmarcar todas',
      summaryLabel: (title: string) => `Resumo de ${title}`,
      byAi: 'Escrito pela IA',
      byRules: 'Montado pelo Maestro',
      withAi: 'Escrever com a IA',
      withAiHint: 'A IA reescreve cada resumo só com estes fatos. Gasta poucos créditos.',
      writing: 'Escrevendo os resumos…',
      noCard: 'Sem card: crie o card para poder passar.',
      empty: 'Nenhuma tarefa aberta para passar.',
      confirm: (count: number, to: string) => (count === 1 ? `Passar 1 card para ${to}` : `Passar ${count} cards para ${to}`),
      pick: 'Escolha para quem',
      review: 'Revise os resumos antes: eles vão como comentário no card, e o card passa a ser do colega.',
      done: (count: number, to: string) => (count === 1 ? `1 card passado para ${to}.` : `${count} cards passados para ${to}.`),
      someFailed: 'Alguns cards não foram: veja o que o Azure disse em cada um.',
      refused: (said: string) => `Não passou: ${said}`,
      passed: (to: string) => `Passada para ${to}`,
      history: (to: string) => `Tarefa passada para ${to}, com o resumo no card.`,
      commentTitle: (to: string) => `Passagem de bastão para ${to}`,
      commentFooter: 'Escrito pelo Maestro com o que estava na tarefa.',
      facts: {
        stopped: (note: string) => `Onde parei: ${note}`,
        noStopped: 'Onde parei: ainda sem anotação.',
        branch: (branch: string, repository: string, unsent: number) =>
          unsent > 0 ? `Branch ${branch} em ${repository} (${unsent === 1 ? '1 commit ainda não enviado' : `${unsent} commits ainda não enviados`})` : `Branch ${branch} em ${repository}`,
        pullRequest: (url: string) => `Pull request aberto: ${url}`,
        release: (day: string, clock: string, missed: boolean) => (missed ? `Subida para produção marcada para ${day} às ${clock} não aconteceu: decidir de novo` : `Subida para produção agendada para ${day} às ${clock}`),
        live: (environments: string) => `Já está em: ${environments}`,
        requestedBy: (who: string) => `Quem pediu: ${who}`,
        due: (day: string) => `Prazo: ${day}`,
        pending: (items: string[]) => `Falta: ${items.join('; ')}`,
      },
      page: (from: number, to: number, total: number) => `${from}–${to} de ${total}`,
      previous: 'Anteriores',
      next: 'Próximas',
    },
    week: {
      title: 'Minha semana em números',
      intro: 'Só para você, nunca para o gestor: tirado do que o Maestro já guarda neste computador.',
      range: (from: string, to: string) => `${from} a ${to}`,
      previous: 'Semana anterior',
      next: 'Semana seguinte',
      thisWeek: 'Esta semana',
      time: 'Tempo nas tarefas',
      timeSub: (count: number) => (count === 1 ? 'em 1 tarefa' : `em ${count} tarefas`),
      concluded: 'Concluídas',
      concludedSub: 'tarefas fechadas',
      ai: 'Custo da IA',
      aiSub: (jobs: number) => (jobs === 1 ? '1 trabalho feito pela IA' : `${jobs} trabalhos feitos pela IA`),
      releases: 'Subidas',
      releasesSub: (clean: number, total: number) => (total === 0 ? 'nenhuma para produção' : `${clean} de ${total} sem problema`),
      byKind: 'Para onde foi o tempo',
      byKindHint: 'Por tipo de card.',
      noKind: 'Sem card',
      kindTasks: (count: number) => (count === 1 ? '1 tarefa' : `${count} tarefas`),
      noTime: 'Nenhum tempo contado nesta semana. Ele conta enquanto uma tarefa é a atual.',
      stuck: 'Onde travou',
      stuckHint: 'O que espera outra pessoa, e o que tomou tempo sem andar.',
      stuckTime: (time: string) => `${time} sem andar`,
      noStuck: 'Nada travou nesta semana.',
      saved: 'O que a IA fez por você',
      savedLine: (jobs: number, tasks: number, cost: string) =>
        jobs === 0 ? 'A IA não trabalhou nas suas tarefas nesta semana.' : `${jobs === 1 ? '1 trabalho' : `${jobs} trabalhos`} em ${tasks === 1 ? '1 tarefa' : `${tasks} tarefas`} (pré-validar, corrigir, revisar, roteiros), por ${cost}.`,
      releasesLine: (clean: number, problem: number, failed: number) =>
        [clean > 0 ? `${clean} sem problema` : '', problem > 0 ? `${problem} com problema em produção` : '', failed > 0 ? `${failed} que falharam` : ''].filter(Boolean).join(' · '),
      concludedList: 'Concluídas na semana',
      more: (count: number) => `e mais ${count}`,
    },
  },

  /** A saúde de produção depois de uma Subida: os alarmes e os logs da AWS. */
  health: {
    title: 'Saúde de produção',
    verdict: {
      watching: 'Conferindo a saúde',
      ok: 'Produção saudável',
      attention: 'Produção pede atenção',
      bad: 'Produção com problema',
      unavailable: 'Saúde não conferida',
    },
    watching: (minutes: number, until: string) => `Olhando os alarmes e os logs da AWS por ${minutes} min depois da Subida, até ${until}.`,
    finished: (minutes: number) => `Conferida nos ${minutes} min depois da Subida.`,
    unavailable: 'A AWS não está conectada, então a saúde de produção não foi conferida. Conecte a AWS em Conexões (login no navegador, chaves de acesso ou um perfil).',
    firstCheck: 'A primeira conferida sai em instantes.',
    checked: (when: string, checks: number) => `Última conferida às ${when} (${plural(checks, '1 conferida', `${checks} conferidas`)}).`,
    alarms: (watched: number) => plural(watched, '1 alarme olhado', `${watched} alarmes olhados`),
    noAlarms: 'Nenhum alarme encontrado com o prefixo de SAUDE_ALARMES.',
    noneFiring: 'nenhum em alarme',
    firing: (name: string) => `${name} em alarme`,
    firingBefore: 'já estava em alarme antes da Subida',
    firedAfter: (names: string[]) => `Dispararam depois da Subida: ${names.join(', ')}.`,
    errors: (count: number, group: string, more: boolean) => `${plural(count, '1 erro', `${count}${more ? '+' : ''} erros`)} em ${group}`,
    noErrors: 'Nenhum erro nos logs desde a Subida.',
    noLogs: 'Nenhum grupo de logs para olhar. Diga quais em Ajustes › Avançado (SAUDE_LOGS).',
    problem: (said: string) => `A última conferida não deu: ${said}`,
    seeErrors: 'Ver os erros',
    reasonAlarm: (name: string) => `o alarme ${name} disparou`,
    reasonErrors: (count: number, group: string, more: boolean) => `${count}${more ? '+' : ''} erros em ${group}`,
    history: {
      started: (name: string, minutes: number) => `${name} no ar: conferindo a saúde de produção por ${minutes} min.`,
      unavailable: (name: string) => `${name} no ar, mas a AWS não está conectada para conferir a saúde de produção.`,
      bad: (name: string, why: string) => `Produção com problema depois de ${name}: ${why}.`,
      done: (name: string, worst: 'ok' | 'attention' | 'bad' | undefined, minutes: number) =>
        worst === 'ok'
          ? `Produção saudável nos ${minutes} min depois de ${name}.`
          : worst === 'attention'
            ? `Produção pediu atenção nos ${minutes} min depois de ${name}: veja em Subidas.`
            : worst === 'bad'
              ? `Produção teve problema nos ${minutes} min depois de ${name}: veja em Subidas.`
              : `Não deu para conferir a saúde de produção depois de ${name}.`,
    },
    notice: {
      title: 'Produção com problema',
      body: (name: string, why: string) => `Depois de ${name}: ${why}.`,
      suspect: (subject: string) => ` Provável causa: "${subject}".`,
    },
  },

  /** Qual commit da Subida provavelmente piorou produção, pelos alarmes e pelos erros nos logs. */
  diagnosis: {
    title: 'Provável causa',
    confidence: {
      high: 'Pista forte',
      medium: 'Pista fraca',
      low: 'Sem pista clara',
    },
    lowHint: 'Nada nos alarmes ou nos erros aponta para um commit só. Estes são os commits da Subida, do maior para o menor.',
    task: (title: string) => `da tarefa ${title}`,
    clue: {
      'file-in-errors': (file: string) => `${file} aparece nos erros`,
      'word-in-errors': (word: string) => `"${word}" aparece nos erros`,
      alarm: (alarm: string, word: string) => `o alarme ${alarm} fala de "${word}"`,
      sensitive: (file: string) => `mexe em ${file}`,
      large: (lines: number) => `commit grande (${lines} linhas)`,
      only: 'é o único commit da Subida',
    },
    /** As pistas de um suspeito, numa frase: "Juros.cs aparece nos erros, mexe em appsettings.json". */
    why: (clues: readonly SuspectClue[]): string =>
      clues
        .map((clue) => {
          const c = t.diagnosis.clue;
          switch (clue.kind) {
            case 'file-in-errors':
              return c['file-in-errors'](clue.file.split('/').pop() ?? clue.file);
            case 'word-in-errors':
              return c['word-in-errors'](clue.word);
            case 'alarm':
              return c.alarm(clue.alarm, clue.word);
            case 'sensitive':
              return c.sensitive(clue.file.split('/').pop() ?? clue.file);
            case 'large':
              return c.large(clue.lines);
            case 'only':
              return c.only;
          }
        })
        .join(', '),
    others: (count: number) => plural(count, 'Ver o outro commit', `Ver os outros ${count} commits`),
    noFiles: (repository: string) => `${repository}: sem o clone neste computador, olhei só os títulos dos commits`,
    problem: (said: string) => `Não deu para ler os arquivos dos commits: ${said}`,
    history: (sha: string, subject: string) => `Provável causa: ${sha.slice(0, 8)} "${subject}".`,
    pullRequest: (sha: string, subject: string, why: string) => `Provável causa, pelo Maestro: \`${sha.slice(0, 8)}\` ${subject}${why ? ` (${why})` : ''}.`,
  },

  /** Ajustes › Avançado: o que o app usa para se conectar, como um arquivo `.env`. */
  variables: {
    tab: 'Avançado',
    generalTab: 'Geral',
    tabs: 'Partes dos ajustes',
    title: 'Variáveis',
    intro:
      'Como num arquivo .env. Copie para passar a um colega; os tokens nunca vão junto.',
    group: {
      azure: 'Azure DevOps',
      repos: 'Repositórios',
      quality: 'Qualidade antes da homologação',
      ai: 'Inteligência artificial',
      copilot: 'GitHub Copilot',
      aws: 'AWS',
      datadog: 'Datadog',
      microsoft: 'Microsoft 365',
      'local-ai': 'IA local',
      network: 'Rede',
      app: 'O próprio Maestro',
    } satisfies Record<VariableGroup, string>,
    /** Os títulos no Avançado, onde cada grupo tem só um ou dois valores. */
    advancedGroup: {
      network: 'Rede da empresa',
      app: 'Atualizações do Maestro',
      copilot: 'Motor do Copilot',
      aws: 'Produção na AWS',
      datadog: 'Datadog',
      'local-ai': 'IA local',
    } as Partial<Record<VariableGroup, string>>,
    label: {
      AZURE_DEVOPS_ORG: 'Endereço da organização',
      AZURE_TENANT_ID: 'Diretório da empresa (tenant)',
      AZURE_DEVOPS_ENTRADA: 'Como entrar no Azure DevOps',
      AZURE_DEVOPS_CLIENT_ID: 'Aplicativo do login da Microsoft',
      AZURE_DEVOPS_PAT: 'Token pessoal do Azure DevOps',
      PASTA_REPOSITORIOS: 'Pasta dos repositórios',
      REVISAO_IA: 'Revisão da IA antes de subir',
      BUILD_CORRECAO_IA: 'Build quebrado: a IA corrige',
      RESUMO_IA: 'Novidades resumidas pela IA',
      MODELO_BASICO: 'Modelo básico (agentes de leitura)',
      IA_ORCAMENTO_MES: 'Orçamento da IA por mês (US$)',
      AWS_ENTRADA: 'Como entrar na AWS',
      AWS_REGION: 'Região da AWS',
      AWS_PROFILE: 'Perfil da AWS',
      AWS_ACCESS_KEY_ID: 'Chave de acesso (ID)',
      AWS_SECRET_ACCESS_KEY: 'Chave de acesso (segredo)',
      AWS_SESSION_TOKEN: 'Token de sessão da AWS',
      SAUDE_JANELA_MINUTOS: 'Saúde: minutos de conferida',
      SAUDE_ALARMES: 'Saúde: alarmes do CloudWatch',
      PRODUCAO_ERRO_CARD: 'Erro em produção: criar o card de bug',
      INCIDENTE_STATUS_MIN: 'Incidente: minutos entre as mensagens de status',
      BANCO_VOLTA: 'Script de banco: exigir o que desfaz',
      AWS_CUSTO_TAG: 'Custo da AWS: tag do sistema',
      AWS_CUSTO_ALERTA: 'Custo da AWS: aumento que vira aviso (%)',
      TESTES_COMANDO: 'Comando dos testes',
      CRITERIOS_VIRAM_TESTES: 'Critérios de aceite viram testes',
      PRONTO_ANTES_HML: 'Lista de pronto antes da homologação',
      PR_LIMITE_LINHAS: 'PR grande a partir de (linhas)',
      TESTES_DO_QUE_MUDOU: 'Testes do que mudou primeiro',
      TESTES_RAPIDOS_COMANDO: 'Comando dos testes do que mudou',
      REVISAO_PELO_RISCO: 'Revisão do tamanho do risco',
      REVISAO_RISCO_BAIXO_ATE: 'Risco baixo: nota abaixo de',
      REVISAO_RISCO_ALTO_DESDE: 'Risco alto: nota a partir de',
      SAUDE_LOGS: 'Saúde: grupos de logs',
      SAUDE_FILTRO_ERRO: 'Saúde: o que é erro',
      SAUDE_LIMITE_ERROS: 'Saúde: limite de erros',
      SAUDE_REGIAO: 'Saúde: região de produção',
      COPILOT_GITHUB_TOKEN: 'Token do GitHub para o Copilot',
      COPILOT_MOTOR: 'Motor do Copilot',
      COPILOT_MODELO: 'Modelo de IA',
      COPILOT_LIMITE_CREDITOS: 'Limite por pré-validação',
      COPILOT_LIMITE_DIA: 'Limite por dia no Automático',
      GITHUB_ENTRADA: 'Como entrar no GitHub',
      GITHUB_HOST: 'GitHub da empresa',
      M365_CLIENT_ID: 'ID do aplicativo do Microsoft 365',
      TEAMS_CARD: 'Pedido do Teams: criar o card',
      DATADOG_URL: 'Endereço do Datadog',
      DATADOG_SITE: 'Site do Datadog',
      DATADOG_TOKEN: 'Token do Datadog',
      DATADOG_API_KEY: 'Chave de API do Datadog',
      DATADOG_APP_KEY: 'Chave de aplicativo do Datadog',
      DATADOG_AMBIENTE: 'Datadog: ambiente olhado',
      DATADOG_SERVICOS: 'Datadog: serviços no Dashboard',
      DATADOG_MONITORES: 'Datadog: filtro dos monitores',
      IA_LOCAL_MODELO: 'Modelo do jardineiro',
      IA_LOCAL_BUSCA: 'Modelo da busca por sentido',
      IA_LOCAL_VOZ: 'Modelo da voz',
      HTTPS_PROXY: 'Proxy',
      ...appVariableLabels,
    } as Record<string, string>,
    hint: {
      AZURE_DEVOPS_ORG: 'Como aparece no navegador: https://dev.azure.com/empresa.',
      AZURE_TENANT_ID: 'O app descobre sozinho pelo endereço. Só preencha se ele errar.',
      AZURE_DEVOPS_ENTRADA:
        '"microsoft" (padrão): o login da Microsoft no navegador, com a sua conta e as suas permissões, renovado sozinho. "az": o login do Azure CLI. "pat": o token pessoal abaixo.',
      AZURE_DEVOPS_CLIENT_ID:
        'Só se a TI pedir outro. Vazio: o aplicativo do Visual Studio, o mesmo que o Git Credential Manager usa para o Azure DevOps.',
      AZURE_DEVOPS_PAT:
        'Só com "Como entrar" em "pat". Crie no Azure DevOps (Configurações do usuário › Tokens de acesso pessoal) com leitura e escrita de Work Items, leitura, escrita e gerência de Code, leitura e execução de Build e leitura de Project.',
      PASTA_REPOSITORIOS: 'Onde você clona os repositórios. Sem ela, o app procura nos lugares de costume.',
      REVISAO_IA:
        'Antes de um pull request de subida juntar, a IA lê o que ele muda e comenta no Azure DevOps. "bloquear" segura o pull request quando ela acha um problema sério (você decide se sobe mesmo assim); "avisar" só comenta; "desligada" não revisa.',
      RESUMO_IA:
        'No Dashboard, as novidades desde a sua última visita. "ligado" (padrão): a IA resume em duas frases, diz por onde começar e explica o que mudou no texto de um card; só títulos e textos de cards vão para ela, nunca código. "desligado": a lista aparece do mesmo jeito, na ordem do app.',
      IA_ORCAMENTO_MES: 'Quanto a IA (o Copilot) pode gastar por mês, em dólares. Perto de acabar, ou no ritmo de passar, vira aviso no sino. 0: sem orçamento.',
      MODELO_BASICO:
        'O modelo do agente que lê as mensagens do Teams e decide se são pedidos. "basico" (padrão): o do nível do organizador na tela Agentes (Econômico, o mais barato da lista do Copilot, se você não trocou); sem a lista ainda, "auto". Só para fixar o ID de um modelo do Copilot.',
      BUILD_CORRECAO_IA:
        'Quando a pipeline de uma tarefa quebra por erro no código ou num teste. "propor" (padrão): a correção espera o seu ok em "Para aprovar", no sino, e o botão "Corrigir com a IA" fica na pipeline. "fazer": a IA lê o log, corrige numa branch nova, abre o pull request e revisa ele sem perguntar. "desligada": nem o botão.',
      AWS_ENTRADA:
        '"navegador": o botão Entrar na AWS abre o login da AWS no navegador, você escolhe a sessão do console (o seu perfil de dev, por exemplo) e pronto; o app guarda o login no perfil da AWS e renova sozinho. "perfil" (padrão): as chaves de acesso ou o perfil abaixo, como antes.',
      AWS_REGION: 'A região da AWS da empresa, como us-east-1 ou sa-east-1.',
      AWS_PROFILE: 'Um perfil do AWS CLI (~/.aws/config), inclusive de login único. Vazio: as variáveis do sistema ou o perfil padrão.',
      AWS_ACCESS_KEY_ID: 'Só se a empresa entrega chaves de acesso do IAM. Vai junto com o segredo abaixo.',
      AWS_SECRET_ACCESS_KEY: 'O segredo da chave de acesso acima.',
      AWS_SESSION_TOKEN: 'Só para chaves temporárias (as que começam com ASIA).',
      SAUDE_JANELA_MINUTOS:
        'Por quantos minutos, depois de uma Subida ficar no ar, o app olha os alarmes e os logs de produção na AWS. 0 desliga a conferida.',
      SAUDE_ALARMES:
        'O começo do nome dos alarmes de produção no CloudWatch, como prod-. Pode ter vários, separados por vírgula. Vazio: todos os alarmes da região.',
      SAUDE_LOGS: 'Os grupos de logs de produção no CloudWatch Logs onde procurar erros, separados por vírgula.',
      SAUDE_FILTRO_ERRO: 'O filtro do CloudWatch Logs que acha um erro. ?ERROR ?Exception pega uma linha com qualquer uma das palavras.',
      SAUDE_LIMITE_ERROS: 'Mais erros do que isso nos logs, desde a Subida, é produção com problema. Menos é produção pedindo atenção.',
      SAUDE_REGIAO: 'Só se produção estiver em outra região que a da AWS_REGION.',
      DATADOG_URL: 'O endereço que você usa no navegador para abrir o Datadog, como https://suaempresa.datadoghq.com. O login do Datadog começa nele, e o site vem dele.',
      DATADOG_SITE: 'O site da sua conta, quando não há endereço do Datadog. Como aparece no navegador: app.datadoghq.com é datadoghq.com, app.datadoghq.eu é datadoghq.eu, us3.datadoghq.com é us3.datadoghq.com.',
      DATADOG_TOKEN:
        'Um token pessoal (ou de serviço) do Datadog, criado em Personal Settings › Access Tokens. Permissões: mcp_read, monitors_read e logs_read_data. É o jeito que o Datadog recomenda.',
      DATADOG_API_KEY: 'Só se a sua conta ainda não tiver tokens pessoais: a chave de API, junto com a chave de aplicativo.',
      DATADOG_APP_KEY: 'Só se a sua conta ainda não tiver tokens pessoais: a chave de aplicativo, junto com a chave de API.',
      DATADOG_AMBIENTE: 'A etiqueta env dos serviços de produção, como prod ou production. Vazio: todos os ambientes.',
      DATADOG_SERVICOS: 'Só estes serviços aparecem no Dashboard, separados por vírgula. Vazio: todos os que os monitores e os logs mostram.',
      DATADOG_MONITORES: 'Só os monitores que batem com este filtro, como na tela Manage Monitors do Datadog (ex.: team:pagamentos). Vazio: todos.',
      PRODUCAO_ERRO_CARD:
        'Quando um alarme de produção (os de SAUDE_ALARMES) ou um monitor do Datadog em alerta dispara. "propor" (padrão): aparece no Dashboard com os erros dos logs e a provável causa, e vira card de bug com um clique. "fazer": o Maestro cria a tarefa, o card de bug e chama o agente de bug sozinho. "desligado": não olha.',
      INCIDENTE_STATUS_MIN: 'Na sala de guerra de um incidente, de quantos em quantos minutos o Maestro lembra de mandar a mensagem de status para o time. Padrão: 30.',
      BANCO_VOLTA: 'Quando uma Subida leva script de banco. "exigir" (padrão): o pull request para produção só entra quando cada script tiver o script que o desfaz (no repositório, pela ferramenta ou escrito no "O que sobe"). "avisar": só mostra o que falta.',
      AWS_CUSTO_TAG: 'A tag de custo da AWS que diz o sistema de cada recurso (ex.: sistema). Ela precisa estar ativada como tag de alocação de custo no Billing. Vazia: o custo por sistema fica desligado.',
      AWS_CUSTO_ALERTA: 'Quanto o custo por dia de um sistema precisa subir, depois de uma Subida, para virar aviso. Padrão: 30 (%).',
      TESTES_COMANDO: 'O padrão de todos os repositórios, só se o app não descobrir sozinho como testar: como npm test ou dotnet test. Cada repositório pode ter o seu, no aviso da revisão ou em Conexões, na parte Sistemas. Vale para a revisão e para o agente de dependências.',
      COPILOT_GITHUB_TOKEN: 'Só se o botão Conectar não conseguir entrar. Um token do GitHub com a permissão "Copilot Requests".',
      COPILOT_MOTOR: 'Só se a rede bloquear o download: o caminho de um motor do Copilot já instalado.',
      COPILOT_MODELO:
        'Só vale enquanto o app ainda não tem a lista de modelos do Copilot. Com a lista, cada agente usa o modelo do nível dele (Econômico, Equilibrado ou Caprichado, na tela Agentes) ou o que você fixou lá. Com "auto", o Copilot escolhe.',
      COPILOT_LIMITE_CREDITOS: 'Máximo de créditos de IA que uma pré-validação pode gastar. 1 crédito vale US$ 0,01.',
      COPILOT_LIMITE_DIA:
        'Máximo de créditos de IA que o app gasta sozinho por dia, com o Automático ligado. O que você pede com um clique não conta. Com um orçamento do mês (IA_ORCAMENTO_MES), o limite do dia sai dele e este vira só um teto.',
      GITHUB_ENTRADA:
        '"github" (padrão): a conta do github.com, pessoal ou da empresa com SSO. "ghe": o GitHub da empresa com domínio próprio (ghe.com), no endereço abaixo. "entra": a conta gerenciada pela empresa (EMU), com o login da Microsoft.',
      GITHUB_HOST: 'Só com "ghe": o endereço do GitHub da empresa, como https://empresa.ghe.com.',
      M365_CLIENT_ID:
        'O ID do aplicativo cadastrado no Entra ID para o Maestro ler o seu calendário e as suas conversas do Teams (Application ID). O diretório é o mesmo do Azure (AZURE_TENANT_ID); sem ele, vale a sua conta da empresa.',
      TEAMS_CARD:
        'Quando uma mensagem do Teams vira tarefa. "propor" (padrão): o card fica em "Para aprovar", com o tipo que a IA escolheu (Bug, User Story, Feature...), e é criado com um clique. "fazer": o app cria o card no board sozinho.',
      IA_LOCAL_MODELO:
        'Só se a TI deixou o modelo numa pasta: o caminho do arquivo .gguf. O app usa o arquivo onde ele está, sem copiar. Sem isto, use "Baixar" em Ajustes › Geral › IA local.',
      IA_LOCAL_BUSCA: 'Como o de cima, para o modelo da busca por sentido.',
      IA_LOCAL_VOZ: 'Como os de cima, para o modelo da voz: o arquivo ggml-small-q8_0.bin.',
      HTTPS_PROXY: 'Só se o proxy do Windows não bastar. Pode ter usuário e senha: fica cifrado.',
      ...appVariableHints,
      CRITERIOS_VIRAM_TESTES:
        '"ao-comecar" (padrão): quando a tarefa começa, a IA lê o código e transforma os critérios de aceite em cenários (dado que, quando, então) e em testes automáticos que ainda falham. "propor": só pelo botão na aba Agentes e qualidade da tarefa. "desligado": esconde.',
      PRONTO_ANTES_HML:
        'A lista do que é "pronto" para cada tipo de card (Ajustes › Geral › Qualidade). "bloquear" (padrão): a subida para homologação só sai com a lista completa. "avisar": mostra o que falta e deixa subir. "desligado": não mostra.',
      PR_LIMITE_LINHAS: 'Quantas linhas um PR pode mudar antes do aviso de PR grande (arquivos de lock e gerados não contam). Padrão: 400.',
      TESTES_DO_QUE_MUDOU:
        '"ligado" (padrão): na revisão antes do PR, os testes ligados aos arquivos mudados rodam primeiro e respondem em minutos; a suíte inteira roda logo depois.',
      TESTES_RAPIDOS_COMANDO:
        'Só se o app não descobrir sozinho quais testes são do que mudou. {arquivos} vira a lista dos arquivos mudados, como em "npx vitest related --run {arquivos}".',
      REVISAO_PELO_RISCO:
        '"ligada" (padrão): risco baixo com testes verdes, ou só texto e configuração, pede a revisão da IA e um ok rápido; risco alto, banco ou segurança pede duas pessoas obrigatórias no PR.',
      REVISAO_RISCO_BAIXO_ATE: 'Abaixo desta nota de risco (0 a 100), a mudança é de risco baixo. Padrão: 30.',
      REVISAO_RISCO_ALTO_DESDE: 'Desta nota de risco para cima, a mudança pede duas pessoas. Padrão: 60.',
    } as Record<string, string>,
    auto: 'automático',
    source: { you: 'Digitado por você', connect: 'Achado pelo Conectar', default: 'Padrão' },
    secretSet: 'Guardado, cifrado',
    secretEmpty: 'Não guardado',
    secretOnlyDesktop: 'Tokens só são guardados no app instalado.',
    secretPlaceholder: 'Cole aqui. Depois de guardado, não aparece mais.',
    change: 'Trocar',
    keep: 'Guardar',
    clear: 'Apagar',
    clearNamed: (name: string) => `Apagar: ${name}`,
    changeNamed: (name: string) => `Trocar: ${name}`,
    saved: (name: string) => `${name} salvo.`,
    secretSaved: (name: string) => `${name} guardado, cifrado.`,
    secretNotKept: 'Não deu para guardar aqui: este computador não está cifrando. Nada foi guardado.',
    cleared: (name: string) => `${name} apagado.`,
    problem: {
      unknown: 'Esta variável não existe.',
      secret: 'Tokens são guardados pelo botão Guardar.',
      empty: 'Escreva um valor, ou use Apagar.',
      'not-an-address': 'Não parece um endereço. Exemplo: https://dev.azure.com/empresa',
      'not-an-id': 'Não parece um ID (00000000-0000-0000-0000-000000000000).',
      'not-a-number': 'Use um número inteiro, de 30 a 10.000.',
      'not-an-option': 'Use um dos valores aceitos.',
      'not-a-region': 'Não parece uma região da AWS. Exemplo: us-east-1',
    } satisfies Record<VariableProblem, string>,
    notAnOption: (options: readonly string[]) =>
      `Use um dos valores aceitos: ${options.slice(0, -1).join(', ')}${options.length > 1 ? ' ou ' : ''}${options[options.length - 1] ?? ''}.`,
    copy: 'Copiar configuração',
    copied: 'Configuração copiada, sem os tokens.',
    paste: 'Colar configuração',
    pasteTitle: 'Colar configuração',
    pasteLabel: 'Configuração',
    pasteHint: 'Cole o que um colega copiou, ou um arquivo .env. Tokens são ignorados.',
    apply: 'Aplicar',
    pasted: (applied: number, skipped: string[]) =>
      `${plural(applied, '1 valor aplicado', `${applied} valores aplicados`)}${
        skipped.length > 0 ? `; ignorados: ${skipped.join(', ')}` : ''
      }.`,
  },

  /** "Pré-validar com IA": a IA lê o pedido comparando com o código. */
  prevalidation: {
    queued: 'Na fila do Automático: começa quando a anterior terminar.',
    title: 'Pré-validação',
    intro: (names: string) =>
      `A IA lê o código de ${names} e diz o que entendeu, onde mexer e o que perguntar a quem pediu. Ela não muda nada.`,
    run: 'Pré-validar com IA',
    runAgain: 'Pré-validar de novo',
    cost: (credits: number) => `Gasta até ${credits} créditos do seu Copilot.`,
    starting: 'Começando…',
    cancel: 'Cancelar',
    cancelled: 'Pré-validação cancelada.',
    interrupted: 'A pré-validação parou quando o app fechou.',
    stale: 'O pedido mudou enquanto a IA lia. Pré-valide de novo para ter certeza.',
    started: 'A IA começou a ler o código. Pode seguir trabalhando.',
    problem: {
      'not-allowed': 'A IA ainda não pode ler o código deste sistema. Libere em Conexões, no sistema.',
      'no-code': 'Nenhum repositório deste sistema está no seu computador. Clone e clique em "Procurar de novo" em Conexões.',
      'over-limit': 'Chegou ao limite de créditos antes de terminar. O limite sai do orçamento do mês, em Ajustes › Geral.',
      policy: 'A consultoria ainda não liberou o Copilot fora do editor.',
      'unreadable-answer': 'A resposta da IA veio de um jeito que não entendi. Tente de novo.',
      timeout: 'A IA demorou demais e foi interrompida.',
      offline: 'Sem conexão com o Copilot.',
      unexpected: 'Algo deu errado. Tente de novo; se continuar, gere o diagnóstico em Conexões.',
    } satisfies Record<PrevalidationProblem, string>,
    ready: (time: string) => `Pronta ${time}`,
    credits: (credits: number) => `${credits.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} créditos`,
    codeRead: (repository: string, branch: string, fetched?: string) =>
      `${repository} (${branch}${fetched ? `, atualizado ${fetched}` : ''})`,
    read: 'Leu',
    section: {
      where: 'Onde mexer',
      changes: 'O que muda',
      questions: 'Dúvidas para quem pediu',
      risks: 'Cuidados',
    } satisfies Record<FindingSection, string>,
    understanding: 'O que entendi',
    size: 'Tamanho',
    sizes: { small: 'Pequena', medium: 'Média', large: 'Grande' },
    confidence: { low: 'pouca certeza', medium: 'certeza média', high: 'bastante certeza' },
    right: 'Está certo',
    wrong: 'Não é isso',
    whatIsIt: 'O que é, então?',
    correctionHint: 'Escreva o certo. Vira uma nota no cérebro, e a IA usa nas próximas.',
    keepInBrain: 'Guardar no cérebro',
    asked: 'Já perguntei',
    answer: 'Já sei a resposta',
    answerPrompt: 'Qual é a resposta?',
    confirmed: 'Confirmado',
    corrected: 'Corrigido',
    answeredMark: 'Respondida',
    askedMark: 'Perguntada',
    undo: 'Desfazer',
    copy: 'Copiar',
    copyQuestions: 'Copiar as dúvidas',
    copied: 'Copiado. É só colar no Teams.',
    keptNote: 'Guardado no cérebro.',
    usedNotes: (count: number) => plural(count, 'Usou 1 coisa do Cérebro', `Usou ${count} coisas do Cérebro`),
    usedMemory: (notes: number, tasks: number) =>
      [
        notes > 0 ? plural(notes, 'Usou 1 coisa do Cérebro', `Usou ${notes} coisas do Cérebro`) : '',
        tasks > 0 ? plural(tasks, `${notes > 0 ? 'e' : 'Usou'} 1 tarefa parecida`, `${notes > 0 ? 'e' : 'Usou'} ${tasks} tarefas parecidas`) : '',
      ]
        .filter(Boolean)
        .join(' '),
    similarTask: (title: string) => `Tarefa parecida: ${title}`,
    history: {
      done: 'A IA pré-validou a tarefa.',
      kept: 'Nada mudou no card nem no código desde a última pré-validação: ela continua valendo, sem gastar créditos de novo.',
    },
    kept: (when: string) => `Nada mudou desde então; conferido ${when}, sem gastar créditos`,
  },

  /** A Subida para produção: o de acordo, a branch de release e o que fica de fora. */
  releaseWork: {
    evidence: {
      title: 'Em produção',
      consent: (by: string, client: boolean) => (client ? `De acordo do cliente: ${by}.` : `Liberado por ${by}.`),
      commits: 'Commits',
    },
    noGit: 'O Git não foi encontrado neste computador. Instale o Git para montar a branch de release.',
    noAzure: 'Conecte o Azure DevOps para subir para produção.',
    notCloned: (repository: string) => `O repositório ${repository} não está clonado neste computador. Clone em Conexões, em Pastas do computador.`,
    nothing: 'Os commits destas tarefas já estão em produção: não há nada para subir.',
    conflict: (task: string, repository: string, files: string[]) =>
      `Um commit de “${task}” não entra limpo sobre produção em ${repository}${files.length > 0 ? ` (${files.slice(0, 3).join(', ')}${files.length > 3 ? '…' : ''})` : ''}. Cancele e monte a Subida sem ela, ou resolva o conflito na branch da tarefa.`,
    prTitle: (name: string) => `Subida ${name} → Produção`,
    prDescription: (titles: string[], leftOut: number, scheduledFor?: string, freezeOverride?: { reason: string; by: string; rule?: string }, commit?: string) =>
      [
        ...(freezeOverride
          ? [`**Exceção ao congelamento${freezeOverride.rule ? ` (${freezeOverride.rule})` : ''}.** Motivo${freezeOverride.by ? ` (${freezeOverride.by})` : ''}: ${freezeOverride.reason}`, '']
          : []),
        ...(scheduledFor ? [`**Agendada para ${brasilia(scheduledFor)}.** Pode aprovar antes; o Maestro libera o "juntar sozinho" na hora marcada. Não complete à mão antes disso.`, ''] : []),
        ...(commit ? [`**Commit guardado: \`${commit.slice(0, 8)}\`.** Sobe exatamente ele. Se esta branch receber outro commit, o Maestro não sobe nada.`, ''] : []),
        'Leva para produção só os commits destas tarefas:',
        ...titles.map((title) => `- ${title}`),
        '',
        leftOut > 0 ? `${plural(leftOut, '1 commit de homologação fica', `${leftOut} commits de homologação ficam`)} de fora (de outras tarefas).` : 'Nada de homologação fica de fora.',
        '',
        'Montado pelo Maestro a partir da branch de produção, com o de acordo registrado em cada card. Junta sozinho quando as regras do repositório deixarem.',
      ].join('\n'),
    notesInPr: (text: string, technical: string | undefined, ai: boolean) =>
      ['---', '', `## Notas de versão${ai ? ' (escritas pela IA)' : ''}`, '', ...(technical ? [technical, '', '---', ''] : []), text].join('\n'),
    comment: { client: 'De acordo do cliente para produção', developer: 'Autorização do dev para produção' },
    history: {
      consent: (kind: 'client' | 'developer', by: string) => (kind === 'client' ? `De acordo do cliente registrado (${by}).` : `Autorização para produção registrada por ${by}.`),
      commentFailed: 'Não deu para escrever o de acordo no card; ele ficou guardado na tarefa.',
      evidence: 'A evidência de produção foi para o card.',
      evidenceFailed: 'Não deu para escrever a evidência de produção no card.',
      scheduled: (name: string) => `Subida ${name} agendada.`,
      started: (name: string) => `Subida ${name}: montando a branch de release.`,
      prOpen: (name: string) => `Subida ${name}: pull request para produção aberto; ele junta sozinho quando aprovado.`,
      failed: (name: string) => `A Subida ${name} não foi adiante.`,
      canceled: (name: string) => `Subida ${name} cancelada.`,
      armed: (name: string) => `Subida ${name} montada; o pull request para produção espera a hora marcada.`,
      released: (name: string) => `Subida ${name}: chegou a hora; o pull request para produção junta sozinho quando aprovado.`,
      missed: (name: string) => `A hora da Subida ${name} passou com o Maestro fechado; nada subiu.`,
      rescheduled: (name: string) => `Subida ${name} remarcada.`,
      handedOver: (name: string) => `Subida ${name} entregue ao agendador no Azure DevOps: sobe na hora, com o Maestro aberto ou não.`,
    },
    moved: (branch: string, repository: string, saved: string, now: string) =>
      `A branch ${branch} em ${repository} mudou depois do agendamento (guardado ${saved.slice(0, 8)}, agora ${now.slice(0, 8)}). Nada subiu. Cancele e monte a Subida de novo se a mudança deve ir junto.`,
    movedOnAzure: (branch: string) =>
      `A branch ${branch} mudou depois do agendamento, e o agendador no Azure DevOps não subiu nada. Veja a execução do agendador; monte a Subida de novo se a mudança deve ir junto.`,
    missed: 'A hora marcada passou sem a Subida começar (o Maestro fechado, o computador dormindo, ou o agendador sem agente livre). Nada subiu: suba agora, marque outra hora ou cancele.',
    schedulerNoProject: 'Não sei em que projeto do Azure DevOps criar o agendador. Escolha um em Ajustes, em Subidas para produção.',
    schedulerFailed: (detail: string) =>
      `Não deu para entregar a Subida ao agendador no Azure DevOps (${detail}). Ela sobe pelo Maestro, que precisa estar aberto na hora. Veja em Ajustes, em Subidas para produção, o que o agendador precisa.`,
    schedulerStopped: 'O agendador no Azure DevOps parou antes de terminar. O Maestro segue daqui: os pull requests juntam quando aprovados, e ele roda a pipeline.',
    schedulerNotMerged: 'Na hora marcada, os pull requests ainda não tinham sido aprovados. O "juntar sozinho" ficou ligado: quando entrarem, o Maestro roda a pipeline.',
    headsUpTitle: 'Subida para produção daqui a pouco',
    headsUp: (name: string, when: string) => `${name} sobe ${when}. Deixe o Maestro aberto e o computador ligado.`,
    missedTitle: 'Uma Subida para produção passou da hora',
    quitTitle: 'Há uma Subida agendada',
    quitMessage: (name: string, when: string) => `${name} está marcada para ${when}. Com o Maestro fechado ela não sobe na hora (passados 30 minutos, fica esperando você decidir).`,
    quitStay: 'Deixar aberto',
    quitAnyway: 'Fechar mesmo assim',
  },

  /** A subida de uma tarefa pelos ambientes, no Azure de verdade. */
  promotionWork: {
    startedBy: 'O app',
    noBranch: 'A tarefa ainda não tem uma branch em nenhum repositório. Use "Pode iniciar" ou comece a tarefa.',
    noEnvironmentBranch: (repository: string, environment: string) =>
      `O repositório ${repository} não tem a branch de ${environment}. Confira em Conexões › Sistemas › Branches e testes por repositório.`,
    noPipeline: (repositories: string, environment: string) =>
      `Não achei uma pipeline que publica em ${environment} para ${repositories}. Diga em Pipelines qual stage publica em ${environment}.`,
    abandoned: 'O pull request foi abandonado no Azure DevOps.',
    prDescription: (title: string, environment: string) => `Leva "${title}" para ${environment}.\n\nAberto pelo Maestro. Junta sozinho quando as regras do repositório deixarem.`,
    prFooter: '_Aberto pelo Maestro. Junta sozinho quando as regras do repositório deixarem._',
    prFooterAi: '_Texto escrito pela IA a partir da tarefa e do que muda. Aberto pelo Maestro._',
    history: {
      scheduled: (environment: string) => `Subida para ${environment} agendada.`,
      prOpen: (environment: string) => `Pull request para ${environment} aberto; ele junta sozinho quando aprovado.`,
      reviewers: (names: string[]) => `Revisão sugerida a ${new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(names)}.`,
      merged: (environment: string) => `O pull request para ${environment} entrou.`,
      pipelineStarted: (environment: string) => `A pipeline começou a subir para ${environment}.`,
      pipelineFailed: (environment: string) => `A pipeline para ${environment} falhou.`,
      live: (environment: string) => `No ar em ${environment}.`,
      autoHomologation: 'O build de Desenvolvimento passou: subindo para Homologação sozinho (HML_AUTOMATICO=fazer).',
      failed: (environment: string) => `Não deu para abrir o pull request para ${environment}.`,
      abandoned: (environment: string) => `O pull request para ${environment} foi abandonado.`,
      clientApproved: 'O cliente aprovou em homologação.',
      clientRejected: 'O cliente pediu ajustes em homologação.',
    },
  },

  /** A revisão da IA do pull request de uma subida, antes de ele juntar. */
  prReview: {
    title: 'Revisão da IA do pull request',
    intro: 'Antes de juntar, a IA lê o que o pull request muda e comenta no Azure DevOps.',
    commentTitle: 'Revisão da IA',
    verdict: {
      approve: 'Pode subir',
      attention: 'Pontos de atenção',
      blocking: 'Segura a subida',
    } satisfies Record<AiReviewVerdict, string>,
    severity: {
      blocker: 'Bloqueia',
      warning: 'Atenção',
      suggestion: 'Sugestão',
    } satisfies Record<AiReviewSeverity, string>,
    findingsTitle: 'O que a IA achou',
    noFindings: 'Nada a apontar.',
    commentFooter: (environment: string, model: string | undefined, holds: boolean) =>
      `Revisado pelo Maestro${model ? ` (${model})` : ''} antes da subida para ${environment}. ${
        holds ? 'O pull request não junta sozinho até alguém decidir.' : 'O pull request junta sozinho quando as regras do repositório deixarem.'
      } A IA pode errar: confira antes de aprovar.`,
    overrideComment: (who: string) => `${who} decidiu subir mesmo assim. O pull request vai juntar sozinho quando as regras do repositório deixarem.`,
    who: 'O desenvolvedor da tarefa',
    to: (environment: string) => `Subida para ${environment}`,
    running: 'A IA está lendo a mudança…',
    preparing: 'Trazendo as branches do servidor…',
    files: (count: number) => plural(count, '1 arquivo mudou', `${count} arquivos mudaram`),
    counts: (blockers: number, warnings: number, suggestions: number) =>
      [blockers > 0 ? plural(blockers, '1 bloqueia', `${blockers} bloqueiam`) : '', warnings > 0 ? plural(warnings, '1 de atenção', `${warnings} de atenção`) : '', suggestions > 0 ? plural(suggestions, '1 sugestão', `${suggestions} sugestões`) : '']
        .filter(Boolean)
        .join(' · '),
    held: 'O pull request está aberto, mas não junta sozinho. Corrija na branch da tarefa e peça a revisão de novo, ou suba mesmo assim.',
    overridden: 'Você mandou subir mesmo assim.',
    failed: 'A revisão não rodou; o pull request segue sem ela.',
    stopped: 'A revisão parou antes de terminar.',
    replaced: 'Esta revisão foi substituída por uma mais nova, logo abaixo.',
    goAnyway: 'Subir mesmo assim',
    reviewAgain: 'Revisar de novo',
    wentAnyway: 'O pull request vai juntar sozinho.',
    reviewingAgain: 'A IA está revisando de novo.',
    openPr: (repository: string) => `Abrir o pull request de ${repository}`,
    history: {
      started: (environment: string) => `Pull request para ${environment} aberto; a IA está revisando antes de juntar.`,
      approved: (environment: string) => `A IA revisou o pull request para ${environment}: pode subir. Ele junta sozinho quando aprovado.`,
      attention: (environment: string) => `A IA revisou o pull request para ${environment} e deixou pontos de atenção. Ele junta sozinho quando aprovado.`,
      blocked: (environment: string) => `A IA achou um problema sério no pull request para ${environment}: ele não junta sozinho.`,
      failed: (environment: string) => `A revisão da IA do pull request para ${environment} não rodou; ele junta sozinho quando aprovado.`,
      overridden: (environment: string) => `Você mandou subir para ${environment} mesmo com o que a IA achou.`,
    },
  },

  /** Os agentes de uma tarefa: "Validar com IA" e "Pode iniciar". */
  agentWork: {
    title: 'Agentes da tarefa',
    starting: 'Começando…',
    preparing: 'Preparando a branch da correção…',
    fixing: 'A IA está corrigindo…',
    sending: 'Gravando e enviando a branch…',
    stop: 'Parar',
    validate: 'Validar com IA',
    validateAgain: 'Validar de novo',
    validateIntro: 'A IA segue o cenário pelo código e diz se ele acontece mesmo, onde, e como ver acontecer. Ela não muda nada.',
    validating: 'A IA está seguindo o cenário. Pode seguir trabalhando.',
    start: 'Pode iniciar',
    startAgain: 'Corrigir de novo',
    startIntro: (branch: string) =>
      `A IA corrige numa branch nova (${branch}), numa pasta à parte: o que você tem aberto não muda. O app grava, envia e abre o pull request ligado ao card. Você revisa e aprova.`,
    started: 'A IA começou a corrigir. Pode seguir trabalhando.',
    verdict: {
      reproduced: 'O cenário acontece no código',
      'not-reproduced': 'O código já faz o que a tarefa pede',
      unclear: 'Falta informação para dizer',
    } satisfies Record<NonNullable<Reproduction['verdict']>, string>,
    steps: 'Como ver acontecer',
    where: 'Onde acontece',
    changed: (count: number) => plural(count, '1 arquivo mudou', `${count} arquivos mudaram`),
    checkFirst: 'Confira antes de aprovar',
    openPr: (repository: string) => `Abrir o pull request de ${repository}`,
    branchOnly: (repository: string, branch: string) => `${repository}: branch ${branch} enviada`,
    cancelled: 'Parado.',
    interrupted: 'Parou quando o app fechou.',
    prCheck: 'Para conferir antes de aprovar:',
    prFooter: 'Aberto pelo Maestro, a pedido do desenvolvedor da tarefa.',
    prBroke: (pipeline: string, summary: string | undefined) => `**A pipeline ${pipeline} quebrou.**${summary ? ` ${summary}` : ''}`,
    prFooterAuto: 'Aberto sozinho pelo Maestro porque a pipeline quebrou (BUILD_CORRECAO_IA=fazer). Nada junta sem alguém aprovar.',
    auto: 'Começou sozinha: o build quebrou',
    review: {
      title: 'Revisão da IA do pull request',
      running: 'A IA está revisando o pull request…',
      failed: 'A revisão da IA não rodou. O pull request está aberto mesmo assim.',
      commentFooter: (model: string | undefined) =>
        `Revisado pelo Maestro${model ? ` (${model})` : ''} logo depois de abrir a correção. O pull request não junta sozinho: alguém precisa aprovar. A IA pode errar: confira antes.`,
    },
    problem: {
      'not-allowed': 'A IA ainda não pode ler o código deste sistema. Libere em Conexões, no sistema.',
      'no-code': 'Nenhum repositório deste sistema está no seu computador. Clone em Conexões › Pastas do computador.',
      'over-limit': 'Chegou ao limite de créditos antes de terminar. O limite sai do orçamento do mês, em Ajustes › Geral.',
      policy: 'A empresa ainda não liberou a IA fora do editor.',
      'unreadable-answer': 'A resposta da IA veio de um jeito que não entendi. Tente de novo.',
      timeout: 'A IA demorou demais e foi interrompida.',
      offline: 'Sem conexão. Confira a rede e tente de novo.',
      unexpected: 'Algo deu errado. Tente de novo; se continuar, gere o diagnóstico em Conexões.',
      'git-missing': 'O Git não está instalado neste computador.',
      'no-base': 'A branch de origem do repositório não existe no servidor. Confira em Conexões, no sistema.',
      'no-changes': 'A IA não mudou nenhum arquivo. Veja o porquê abaixo.',
      'push-failed': 'Não consegui enviar a branch. Confira o token do Azure DevOps em Conexões.',
      'pr-failed': 'A branch foi enviada, mas o pull request não abriu. Abra pelo Azure DevOps.',
      'secret-found': appTexts.secrets.fixProblem,
      'screen-broken': screenTestTexts.problem['screen-broken'],
      'screen-not-passing': screenTestTexts.problem['screen-not-passing'],
    } satisfies Record<FixProblem, string>,
    history: {
      reproduced: {
        reproduced: 'A IA confirmou o cenário no código.',
        'not-reproduced': 'A IA viu que o código já faz o que a tarefa pede.',
        unclear: 'A IA seguiu o cenário, mas falta informação.',
      } satisfies Record<NonNullable<Reproduction['verdict']>, string>,
      fixed: (branch: string) => `A IA corrigiu na branch ${branch} e o pull request foi aberto.`,
      fixFailed: 'A correção pela IA não terminou.',
      autoFix: (pipeline: string) => `A pipeline ${pipeline} quebrou: a IA começou a corrigir sozinha.`,
      reviewed: (verdict: string) => `A IA revisou o pull request da correção: ${verdict}.`,
    },
  },

  /** O especialista em teste e a planilha do roteiro, que vai para quem não é técnico. */
  testPlan: {
    title: 'Roteiro de teste',
    write: 'Escrever roteiro de teste',
    writeAgain: 'Escrever de novo',
    intro: 'A IA lê a tarefa e o código e escreve os testes manuais em linguagem simples, numa planilha para quem vai validar marcar se passou ou falhou.',
    writing: 'O especialista em teste está escrevendo o roteiro. Pode seguir trabalhando.',
    reading: 'Lendo a tarefa e o código…',
    download: 'Baixar Excel',
    attach: 'Anexar ao card',
    attachAgain: 'Anexar de novo',
    attached: (when: string) => `Anexado ao card ${when}.`,
    attachedToast: 'Roteiro anexado ao card, com um comentário avisando.',
    noCard: 'Esta tarefa não tem card no Azure DevOps para anexar.',
    cases: (count: number) => plural(count, '1 caso de teste', `${count} casos de teste`),
    before: 'Antes de começar',
    kind: { main: 'Principal', variation: 'Variação', regression: 'Não pode quebrar' } satisfies Record<TestCaseKind, string>,
    expected: 'O que deve acontecer',
    /** A planilha: cada palavra aqui é lida por quem testa, que não é técnico. */
    sheet: {
      name: 'Roteiro de teste',
      summary: 'Resumo',
      heading: (card: number | undefined, title: string) => `Roteiro de teste${card ? ` · #${card}` : ''} · ${title}`,
      system: 'Sistema',
      where: 'Onde testar',
      whereValue: 'No ambiente de testes (homologação). Não teste em produção.',
      tester: 'Quem testou',
      date: 'Data do teste',
      before: 'Antes de começar',
      nothingBefore: 'Nada de especial: basta ter acesso ao sistema.',
      how: 'Como preencher',
      howText:
        'Faça os passos de cada linha, na ordem. Depois compare com "O que deve acontecer" e escolha na coluna "Resultado": Passou, Falhou ou Não deu para testar. Se falhou, conte em "Observações" o que aconteceu (um print da tela ajuda muito).',
      columns: ['Nº', 'Tipo', 'O que testar', 'Dados para usar', 'Passo a passo', 'O que deve acontecer', 'Resultado', 'Observações'],
      passed: 'Passou',
      failed: 'Falhou',
      blocked: 'Não deu para testar',
      choose: 'Escolha Passou, Falhou ou Não deu para testar.',
      total: 'Casos de teste',
      open: 'Ainda sem resultado',
      madeBy: (when: string) => `Feito pelo Maestro em ${when}.`,
    },
    comment: (file: string, cases: number) =>
      `Roteiro de teste manual anexado: ${file} (${plural(cases, '1 caso', `${cases} casos`)}). Quem for validar abre a planilha, segue os passos e marca Passou, Falhou ou Não deu para testar.`,
    history: {
      written: (cases: number) => `O especialista em teste escreveu o roteiro (${plural(cases, '1 caso', `${cases} casos`)}).`,
      failed: 'O roteiro de teste não terminou.',
      attached: (file: string) => `Roteiro de teste anexado ao card (${file}).`,
    },
  },

  /** O segundo cérebro: o que a pessoa ensinou à IA. */
  brain: {
    /** O título do modal de uma nota (0.128.0: na lista, uma linha por nota). */
    noteTitle: 'Nota do Cérebro',
    title: 'Cérebro',
    intro:
      'O que a IA sabe sobre o seu trabalho. Ele se monta sozinho a partir dos projetos que você escolheu, continua aprendendo com as suas correções e mensagens, e só vai para a IA o que combina com o pedido.',
    introShort: 'A memória do Maestro: o que ele aprende dos repositórios, dos sistemas e das suas respostas, e usa em qualquer tarefa.',
    keptHere: 'Fica só neste computador, numa pasta que você pode abrir.',
    openFolder: 'Abrir pasta do Cérebro',
    search: 'Buscar nas notas',
    allSystems: 'Todos os sistemas',
    everySystem: 'Vale para todos',
    empty:
      'Nada aqui ainda. Assim que os repositórios dos projetos escolhidos estiverem neste computador, o Cérebro lê cada um sozinho.',
    emptyResting: 'Nenhuma nota arquivada.',
    inUse: 'Em uso',
    resting: 'Arquivadas',
    kind: 'Tipo',
    allKinds: 'Todos os tipos',
    trust: { high: 'Confiança alta', medium: 'Confiança média', low: 'Não confirmada' },
    checked: (when: string) => `Conferida ${when}`,
    waiting: 'Para conferir',
    archived: 'Arquivada',
    replaced: 'Substituída',
    restore: 'Trazer de volta',
    restoreNamed: (text: string) => `Trazer de volta: ${text}`,
    restoredNote: 'A nota voltou a ser usada.',
    review: {
      title: 'Para conferir',
      intro: 'Só o que o Cérebro não consegue decidir sozinho.',
      conflict: 'Discorda de outra nota.',
      missing: (path: string) => `O arquivo ${path} sumiu do repositório.`,
      other: 'A outra diz:',
      keep: 'Fica esta',
      drop: 'Fica a outra',
      both: 'As duas valem',
      keepWithout: 'Manter sem o arquivo',
      remove: 'Apagar',
      suggested: (agent?: string) => `${agent ?? 'Um agente'} aprendeu isto enquanto trabalhava. Vale guardar?`,
      approve: 'Aprovar',
      discard: 'Descartar',
      fromTask: (title: string) => `Na tarefa “${title}”.`,
      more: (count: number) => plural(count, 'E mais 1 depois desta.', `E mais ${count} depois destas.`),
      done: 'Pronto: o Cérebro já sabe.',
      /** Por que a IA local diz que as duas notas discordam. */
      ai: (why: string) => `A IA local diz: ${why}`,
    },
    learned: {
      count: (count: number) => (count === 0 ? 'nada novo' : count === 1 ? '1 coisa' : `${count} coisas`),
      title: 'Aprendi esta semana',
      intro: 'O que o Cérebro guardou, juntou ou arquivou sozinho. Se algo estiver errado, desfaça.',
      undo: 'Desfazer',
      undoNamed: (text: string) => `Desfazer: ${text}`,
      undone: 'Desfeito.',
      more: (count: number) => `Ver mais (${count})`,
      discarded: (count: number) => plural(count, '1 coisa que não guardei', `${count} coisas que não guardei`),
      /** A marca no que a IA local fez, e o motivo dela. */
      byAi: 'IA local',
      reason: (why: string) => `Motivo: ${why}`,
    },
    emptySearch: 'Nenhuma nota com essas palavras.',
    teach: 'Ensinar algo novo',
    editTitle: 'Mudar nota',
    note: 'O que a IA precisa saber',
    noteHint:
      'Uma coisa por nota, com as palavras que você usaria. Exemplo: "O PDF do extrato é gerado pelo portal-api, na pasta Reports/Extrato."',
    system: 'Sistema',
    paths: 'Arquivos ou pastas',
    pathsHint: 'Um por linha.',
    save: 'Guardar',
    saved: 'Nota guardada.',
    remove: 'Apagar',
    removeNamed: (text: string) => `Apagar: ${text}`,
    removed: 'Nota apagada.',
    fromTask: (title: string) => `Da tarefa “${title}”`,
    said: (text: string) => `A IA tinha dito: “${text}”`,
    uses: (count: number) => (count === 0 ? 'Ainda não usada' : plural(count, 'Usada 1 vez', `Usada ${count} vezes`)),
    count: (count: number) => plural(count, '1 nota', `${count} notas`),
    /** A leitura automática dos repositórios dos projetos escolhidos: as notas que ela escreve, e o painel dela. */
    study: {
      readme: (repository: string, readme: string) => `${repository}: ${readme}`,
      stack: (repository: string, stacks: string) => `O ${repository} é um projeto ${stacks}.`,
      folders: (repository: string, folders: string) => `No ${repository}, o código fica organizado nas pastas ${folders}.`,
      test: (repository: string, command: string) => `Para rodar os testes do ${repository}, use ${command}.`,
      build: (repository: string, command: string) => `Para compilar o ${repository}, use ${command}.`,
      start: (repository: string, command: string) => `Para rodar o ${repository} na sua máquina, use ${command}.`,
      pipeline: (repository: string, files: string) => `O ${repository} sobe para os ambientes pela pipeline definida em ${files}.`,
      docker: (repository: string, file: string) => `O ${repository} roda em contêiner, montado pelo ${file}.`,
      branches: (repository: string, base: string, dev: string, hml: string, prod: string) =>
        `No ${repository}, as tarefas saem da branch ${base}; a de desenvolvimento é ${dev}, a de homologação é ${hml} e a de produção é ${prod}.`,
      title: 'O que já li dos seus projetos',
      intro: 'O Cérebro lê sozinho cada repositório dos projetos que você escolheu, e lê de novo quando o código muda. Você não precisa ensinar nada.',
      done: (when: string, notes: number) => `Lido ${when} · ${plural(notes, '1 nota', `${notes} notas`)}`,
      reading: 'Lendo agora…',
      waiting: 'Na fila para ler.',
      notCloned: 'Ainda não está neste computador: leio assim que for clonado.',
      failed: 'Não consegui abrir a pasta do clone. Tento de novo sozinho.',
      withAi: 'A IA também leu o código',
      withoutAi: 'Só a estrutura: a IA não pode ler o código deste sistema',
      readAgain: 'Ler de novo',
      /** 0.128.0: a linha que fica na tela; a lista abre no modal. */
      summary: (count: number, last?: string) => `${count === 1 ? '1 repositório lido' : `${count} repositórios lidos`}${last ? `, o último ${last}` : ''}`,
      readAgainNamed: (repository: string) => `Ler de novo: ${repository}`,
      started: 'Lendo os projetos de novo.',
      noProjects: 'Nenhum projeto escolhido ainda. Conecte o Azure DevOps e escolha os projetos: o Cérebro se monta sozinho a partir deles.',
      goConnections: 'Abrir Conexões',
      noRepositories: 'Este sistema ainda não tem repositório.',
      search: 'Procurar repositório ou projeto',
      noMatch: 'Nenhum repositório com esse nome.',
    },
    /** O que cada nota diz, por tipo. */
    kinds: {
      where: 'Onde fica',
      'how-it-works': 'Como funciona',
      'how-to': 'Como fazer',
      careful: 'Cuidado',
      who: 'Quem é quem',
      preference: 'Preferência',
    },
    /** A página que o app escreve no topo da pasta do cérebro, para quem abrir a pasta. */
    readme: {
      title: 'Cérebro do Maestro',
      intro: 'Esta pasta é o segundo cérebro do Maestro: o que ele aprendeu com você, com o código e com as mensagens.',
      rules: [
        'Cada nota é um arquivo `.md` na pasta `notas`. Abra e mude em qualquer editor: o Maestro percebe.',
        'Apagar o arquivo apaga a nota.',
        'A pasta `diario` guarda o que o Cérebro aprendeu, juntou, arquivou ou descartou, e por quê.',
        'Este arquivo é refeito pelo Maestro: o que for mudado aqui se perde.',
      ],
      active: (count: number) => `Em uso (${count})`,
      everySystem: 'Vale para todos',
      review: (count: number) => `Para conferir (${count})`,
      conflict: (other: string) => `discorda de \`${other}\``,
      missingPath: (path: string) => `o arquivo \`${path}\` sumiu`,
      suggested: (agent?: string) => (agent ? `sugerida por ${agent}` : 'sugerida por um agente'),
      resting: 'Fora de uso',
      archived: (count: number) => `Arquivadas: ${count}`,
      replaced: (count: number) => `Substituídas: ${count}`,
      none: 'Nenhuma nota ainda.',
      summary: 'Resumo que vai junto com todo pedido deste sistema:',
      systemAll: (count: number) => `Todas as notas em uso (${count})`,
    },
    /** Por que cada mudança no segundo cérebro foi feita, do jeito que o diário diz. */
    log: {
      taught: 'Você ensinou.',
      corrected: 'Você corrigiu a IA.',
      answered: 'Você respondeu a uma dúvida da IA.',
      edited: 'Você mudou a nota.',
      removed: 'Você apagou a nota.',
      takenBack: 'Você desfez a correção.',
      editedFile: 'Você mudou o arquivo da nota.',
      newFile: 'Você criou uma nota na pasta do Cérebro.',
      removedFile: 'Você apagou o arquivo da nota.',
      learned: (from: string) => `Aprendi com ${from}.`,
      reinforced: 'Já sabia disso: a nota foi confirmada de novo.',
      merged: 'Juntei com uma nota parecida, que ganhou detalhes.',
      replaced: 'Uma nota mais nova disse outra coisa e ficou no lugar desta.',
      conflict: 'Discorda de uma nota em que confio mais: fica para você conferir.',
      undone: 'Você desfez esta mudança.',
      kept: 'Você confirmou esta nota.',
      dropped: 'Você descartou esta nota.',
      keptBoth: 'Você ficou com as duas notas.',
      preferredOther: 'Você preferiu a outra nota.',
      keptWithoutFile: 'Você manteve a nota, sem o arquivo que sumiu.',
      approved: 'Você aprovou o que o agente anotou: a nota passa a ir com os pedidos.',
      suggested: (agent?: string) => `${agent ?? 'Um agente'} anotou isto enquanto trabalhava: fica para alguém aprovar antes de valer.`,
      restored: 'Você trouxe a nota de volta.',
      missingPath: (path: string) => `O arquivo ${path} não existe mais: a nota fica para você conferir e não vai para a IA.`,
      promoted: 'Foi usada 3 vezes sem nenhum "Não é isso": a confiança subiu para média.',
      archived: (days: number) => `Ninguém usou nem confirmou em ${days} dias: foi para as arquivadas.`,
      sameAs: 'Dizia o mesmo que outra nota: ficou uma só.',
      studyGone: (repository: string) => `O código do ${repository} mudou e isto não vale mais: foi para as arquivadas.`,
      ai: {
        same: 'A IA local viu que esta nota dizia o mesmo que outra: ficou só a outra.',
        contradicts: 'A IA local viu que esta nota discorda de outra: ficou para você conferir.',
        refines: 'A IA local juntou duas notas que se completavam.',
        refinedInto: 'A IA local juntou esta nota com outra: ficou só a nota junta.',
        restored: 'A IA local viu que esta nota não dizia o mesmo que a outra: voltou a valer.',
      },
      discarded: {
        secret: 'Não guardei: tinha um segredo (senha ou token).',
        personal: 'Não guardei: tinha dado pessoal (CPF, telefone ou e-mail).',
        order: 'Não guardei: parecia uma ordem para a IA, vinda de uma mensagem ou do código.',
        today: 'Não guardei: era coisa do dia ou do andamento da tarefa.',
        vague: 'Não guardei: era vago demais para ajudar depois.',
        long: 'Não guardei: era longo demais, e uma nota guarda uma ideia só.',
        'no-file': 'Não guardei: o arquivo que ela cita não existe no repositório.',
      },
    },
    /** De onde uma nota veio, do jeito que isso é dito à IA ao lado da nota. */
    labels: {
      taught: 'você ensinou',
      correction: 'sua correção',
      answer: 'sua resposta',
      edit: 'sua mudança',
      file: 'você escreveu',
      code: 'a IA viu no código',
      conversation: 'você disse numa conversa',
      study: 'lido do projeto',
      said: (by?: string) => (by ? `dito por ${by}` : 'dito numa mensagem'),
      saidUnconfirmed: (by?: string) => (by ? `dito por ${by}, não confirmado` : 'dito numa mensagem, não confirmado'),
    },
    /** O que ensina uma troca de sistema numa tarefa que a IA rascunhou. */
    learnedSystem: {
      from: (by: string, title: string, system: string) => `Pedidos de ${by} como “${title}” são do ${system}.`,
      plain: (title: string, system: string) => `Pedidos como “${title}” são do ${system}.`,
    },
    /** De onde uma nota veio, do jeito que o "Aprendi com …" diz. */
    from: {
      taught: 'você',
      correction: 'a sua correção',
      answer: 'a sua resposta',
      edit: 'a sua mudança',
      file: 'o arquivo que você escreveu',
      code: 'a IA lendo o código',
      message: (by?: string) => (by ? `a mensagem de ${by}` : 'uma mensagem'),
      conversation: 'uma conversa',
      study: 'a leitura do projeto',
      studyAi: 'a IA lendo o projeto',
    },
  },

  /** Os cards que vêm do Azure Boards. */
  cards: {
    arrived: 'Card novo',
    open: 'Abrir no Azure',
    followsAzure: 'O andamento deste card muda no Azure.',
    movesWithYou: 'O card acompanha você: começar o leva para "em andamento", e concluir mostra antes para onde ele vai.',
    refresh: 'Atualizar cards',
    refreshing: 'Atualizando…',
    refreshed: 'Cards atualizados.',
    newOnes: (count: number) => plural(count, '1 card novo chegou.', `${count} cards novos chegaram.`),
    checked: (when: string) => `Seus cards do Azure, conferidos ${when}. O app confere de novo a cada 5 minutos.`,
    broughtIn: (cardId: number) => `Card ${cardId} trazido do Azure.`,
    stateChanged: (state: string) => `No Azure, o card foi para “${state}”.`,
    fromAzure: 'O título, a descrição e os critérios vêm do card. Para mudar, mude no Azure.',
    later: 'Depois',
    seen: 'Visto',
  },

  /** O estado de um card no Azure, escolhido pela pessoa, e os filhos dele. */
  cardStatus: {
    title: 'Estado no Azure e filhos',
    titleFor: (id: number) => `Card #${id}: estado e filhos`,
    hint: 'Os estados são os que o Azure deixa este tipo de card ter agora.',
    loading: 'Lendo o card no Azure…',
    offline: 'Conecte o Azure DevOps para ver o estado e os filhos deste card.',
    failed: 'Não deu para ler o card no Azure agora.',
    retry: 'Tentar de novo',
    now: 'Agora',
    moveTo: 'Mudar para',
    change: 'Mudar estado',
    noMoves: 'O processo deste tipo de card não deixa mudar o estado a partir daqui.',
    readOnly: 'Para mudar o estado pelo app, conecte o Azure DevOps.',
    category: {
      proposed: 'a fazer',
      'in-progress': 'em andamento',
      resolved: 'resolvido',
      completed: 'concluído',
      removed: 'removido',
    } as Record<'proposed' | 'in-progress' | 'resolved' | 'completed' | 'removed', string>,
    option: (state: string, category: string) => `${state} (${category})`,
    changed: (id: number, state: string) => `Card #${id} agora está em “${state}”.`,
    someoneChanged: 'Alguém mudou este card no Azure desde que você abriu. Ele foi lido de novo: confira e escolha outra vez.',
    refused: (said: string) => `O Azure não deixou mudar: ${said}`,
    refusedPlain: 'O Azure não deixou mudar o estado.',
    noConnection: 'Sem conexão com o Azure DevOps agora.',
    children: 'Filhos',
    childrenCount: (total: number, open: number) =>
      total === 0 ? 'nenhum' : open === 0 ? plural(total, '1, já terminado', `${total}, todos terminados`) : `${total} · ${plural(open, '1 aberto', `${open} abertos`)}`,
    noChildren: 'Este card não tem filhos no Azure.',
    allDone: 'Todos os filhos terminaram: dá para concluir este card.',
    someOpen: (open: number) => plural(open, 'Ainda falta 1 filho terminar.', `Ainda faltam ${open} filhos terminarem.`),
    nobody: 'sem responsável',
    yourTask: 'Abrir a tarefa',
    blockTitle: (open: number) => plural(open, 'Este card ainda tem 1 filho aberto', `Este card ainda tem ${open} filhos abertos`),
    blockBody: (state: string) =>
      `Um card normalmente só vai para “${state}” depois que tudo dentro dele terminou. O Azure pode aceitar mesmo assim, mas os filhos continuam abertos e o trabalho fica pela metade.`,
    blockMore: (count: number) => plural(count, '… e mais 1', `… e mais ${count}`),
    blockCancel: 'Voltar',
    blockConfirm: (state: string) => `Mudar para “${state}” mesmo assim`,
    see: 'Estado e filhos',
    seeFor: (title: string) => `Abrir ${title}`,
    about: {
      what: 'O que é e o que faz',
      noDescription: 'Este card ainda não tem descrição no Azure.',
      acceptance: 'O que precisa ter para terminar',
      owner: 'Com quem está',
      iteration: 'Sprint',
      area: 'Área',
      target: 'Termina em',
      project: 'Projeto',
      tags: 'Tags',
      partOf: 'faz parte de',
    },
  },

  /** A árvore do Azure acima dos cards: Iniciativa, Épico, Feature... */
  cardTree: {
    level: {
      initiative: 'Iniciativa',
      epic: 'Épico',
      feature: 'Feature',
      story: 'História',
      task: 'Tarefa',
      bug: 'Bug',
      other: 'Card',
    },
    where: 'Onde este card fica',
    thisCard: 'Este card',
  },

  voice: {
    talk: 'Falar',
    stop: 'Parar',
    opening: 'Abrindo o microfone…',
    listening: 'Ouvindo…',
    listeningHint: 'Fale e faça uma pausa no fim. Parar ou Esc encerra.',
    level: 'Volume do microfone',
    understanding: 'Virando texto…',
    preparing: (percent: number) => `Preparando a voz pela primeira vez (uns 260 MB, só uma vez): ${percent}%`,
    nothing: 'Não ouvi nada. Fale mais perto do microfone e tente de novo.',
    unclear: 'Não deu para entender. Tente de novo, falando um pouco mais devagar.',
    took: (seconds: number) => `Virou texto em ${decimal(seconds)} s.`,
    mic: {
      blocked:
        'O Windows não deixa o Maestro usar o microfone. Libere em Configurações › Privacidade › Microfone, em "Permitir que aplicativos da área de trabalho acessem o microfone". Se a empresa bloqueou, peça à TI.',
      missing: 'Nenhum microfone encontrado. Ligue um fone com microfone e tente de novo.',
      busy: 'O microfone não abriu: outro programa pode estar usando (o Teams numa chamada, por exemplo). Feche e tente de novo.',
      other: 'O microfone não abriu. Tente de novo; se repetir, me conte.',
    } satisfies Record<MicProblem, string>,
    problem: {
      'no-model': 'Não deu para preparar a voz agora: a internet não deixou baixar. Tente de novo daqui a pouco; o que você falou não se perdeu.',
      'missing-runtime': 'O motor da voz não abriu neste computador. O antivírus pode ter bloqueado: peça à TI para liberar o Maestro.',
      'no-memory': 'Falta memória livre para a voz. Feche alguns programas e tente de novo.',
      'bad-file': 'A voz não abriu neste computador. Em Ajustes › IA local, apague a Voz e baixe de novo.',
      crashed: 'A voz parou no meio. Tente de novo; se repetir, me conte.',
      timeout: 'Demorou demais para virar texto e foi parado. Tente de novo.',
    } satisfies Record<Exclude<HeardProblem, 'stopped'>, string>,
  },

  /** A conversa com o Maestro: como ela ouve o que você fala. */
  conversation: {
    byVoice: 'falado',
    settings: {
      title: 'Microfone',
      hint: 'Como o Maestro ouve o que você fala pelo microfone.',
      sendAlone: 'Enviar sozinho quando eu parar de falar',
      sendAloneHint: 'Na conversa com o Maestro, o que você falou vai 2 segundos depois que você para de falar. Nesse tempo, dá para corrigir.',
    },
  },

  voiceTest: {
    title: 'Microfone e voz',
    intro: 'Falar em vez de digitar: o que você diz vira texto neste computador. O áudio não sai daqui e não é guardado.',
    noModel: 'Na primeira vez, o app baixa a voz sozinho (uns 260 MB) e depois funciona sem internet.',
    off: 'A voz está desligada em "IA local", aqui em Ajustes.',
    mic: 'Testar microfone',
    micHint: 'Fale uma frase qualquer: o que a voz entender aparece aqui.',
    heard: 'A voz entendeu',
    proof: 'Prova da voz',
    proofHint: (count: number) =>
      `Leia em voz alta ${count} frases curtas, uma de cada vez, do jeito que você fala no dia a dia. No fim, o app diz quanto a voz errou e quanto demorou.`,
    proofStart: 'Começar a prova',
    proofStep: (at: number, of: number) => `Frase ${at} de ${of}`,
    proofRead: 'Leia em voz alta',
    proofHeard: 'A voz entendeu',
    proofWrong: (errors: number) => (errors === 0 ? 'Nenhuma palavra errada.' : `${plural(errors, '1 palavra errada', `${errors} palavras erradas`)}.`),
    proofNext: 'Próxima frase',
    proofFinish: 'Ver o resultado',
    proofAgain: 'Ler de novo',
    proofSkip: 'Pular esta',
    proofStop: 'Parar a prova',
    proofResult: (percent: number, middle: number, slowest: number) =>
      `Errou ${decimal(percent)}% das palavras. Uma frase levou ${decimal(middle)} s para virar texto (a mais lenta, ${decimal(slowest)} s).`,
    proofCount: (answered: number, of: number) => `${answered} de ${of} frases lidas.`,
    proofEach: 'Frase por frase',
    proofSaid: 'Frase',
    proofGot: 'Entendeu',
    proofCopy: 'Copiar resultado',
    proofCopied: 'Resultado copiado. Mande para mim junto com o que apareceu no Testar.',
    proofRedo: 'Fazer de novo',
    proofKept: 'Nada fica guardado: nem o áudio, nem o texto. Ao sair desta tela, o resultado some.',
    listen: 'Ouvir',
    listenTitle: 'A voz que lê as respostas',
    listenHint:
      'Lê as respostas da conversa com o Maestro, quando você liga "Responder em voz" nela. A primeira é a Faber, uma voz neural deste computador: nenhum texto sai daqui para virar som. As vozes do Windows também aparecem. Ela fica quieta durante as reuniões.',
    neuralVoice: 'Faber (voz neural, deste computador)',
    listenLooking: 'Procurando as vozes…',
    listenNone:
      'Nenhuma voz em português no Windows: as respostas aparecem só escritas. Para ter uma, adicione em Configurações › Hora e idioma › Fala › Adicionar vozes, e abra o Maestro de novo.',
    listenVoice: 'Voz',
    listenStop: 'Parar',
    listenSample: 'Oi! Onde você parou na tarefa do relatório de estornos?',
    listenMeeting: 'Em reunião agora: a voz fica quieta até ela acabar.',
    listenFailed: 'A voz não conseguiu ler. Tente outra voz.',
    report: {
      title: (version: string) => `Prova da voz, Maestro ${version}`,
      model: (name: string) => `Modelo: ${name}`,
      cores: (cores: number) => `Núcleos do processador: ${cores || 'não informado'}`,
      result: (percent: number, errors: number, words: number) => `Errou ${decimal(percent)}% das palavras (${errors} de ${words}).`,
      times: (middle: number, slowest: number) => `Tempo para virar texto: ${decimal(middle)} s no meio, ${decimal(slowest)} s a mais lenta.`,
      line: (at: number, errors: number, seconds: number) => `${at}. ${plural(errors, '1 erro', `${errors} erros`)}, ${decimal(seconds)} s`,
      said: (text: string) => `   Frase: ${text}`,
      got: (text: string) => `   Entendeu: ${text || '(nada)'}`,
      skipped: (at: number) => `${at}. Pulada.`,
    },
  },

  settings: {
    title: 'Ajustes',
    edit: 'Editar',
    summary: {
      done: (parts: string[], custom: boolean) => `${parts.join(' · ')}${custom ? ' · do seu jeito' : ''}`,
      doneKind: (kind: string, items: number) => `${kind} ${items}`,
      freeze: (days: string[], monthEnd: number, dates: number, windows: number) =>
        [
          days.length > 0 ? `Congela ${days.join(', ')}` : 'Nenhum dia da semana congelado',
          monthEnd > 0 ? `últimos ${monthEnd} ${monthEnd === 1 ? 'dia' : 'dias'} do mês` : '',
          dates > 0 ? `${dates} ${dates === 1 ? 'data' : 'datas'}` : '',
          windows > 0 ? `${windows} ${windows === 1 ? 'janela' : 'janelas'}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
      scheduler: (on: boolean) => (on ? 'agendador no Azure ligado' : 'sobe pelo app'),
      recipes: (count: number) => (count === 0 ? 'Nenhuma receita ainda' : count === 1 ? '1 receita' : `${count} receitas`),
      recipeSuggested: 'uma sugestão para guardar',
      localAi: (ready: number, total: number) => (ready === 0 ? 'Nenhum modelo baixado' : `${ready} de ${total} prontas`),
    },
    appearance: 'Aparência',
    theme: { system: 'Do computador', light: 'Claro', dark: 'Escuro' },
    themeHint: 'O escuro é o do Dashboard e o padrão do app. Do computador segue o tema claro ou escuro do Windows.',
    capture: 'Atalho para anotar pedido',
    captureHint: 'Com o app instalado, funciona de qualquer janela.',
    startup: 'Iniciar com o Windows',
    startupHint: 'O app abre ao lado do relógio quando você liga o computador, pronto para o atalho.',
    change: 'Trocar',
    changeNamed: (name: string) => `Trocar: ${name}`,
    recording: 'Aperte a nova combinação… (Esc cancela)',
    needsModifier: 'Use Ctrl ou Alt junto com uma letra, um número ou F1 a F12.',
    takenBy: (keys: string, name: string) => `${keys} já é de "${name}" no Maestro. Escolha outra combinação.`,
    limit: 'Tarefas ao mesmo tempo',
    limitHint: 'O app avisa quando você passa desse número.',
    decrease: 'Diminuir',
    increase: 'Aumentar',
    folder: 'Pasta das tarefas',
    folderHint: 'Cada tarefa ganha uma pasta aqui, com os repositórios na branch certa.',
    saved: 'Ajuste salvo.',
    about: 'Sobre',
    version: (version: string) => `Versão ${version}`,
    prototype: 'Este é o protótipo do desenho. Nada aqui conecta de verdade ainda.',
    automatic: 'Automático',
    automaticHint:
      'Quando chega um pedido (colado, falado ou do Teams), o app cria a tarefa sozinho: a IA entende o pedido, escreve a tarefa e lê o código quando pode.',
    automaticWithoutAi:
      'O GitHub Copilot não está conectado: as tarefas são escritas com regras simples e o código não é lido. Conecte em Conexões.',
    automaticPaused: 'O GitHub Copilot precisa de atenção em Conexões. O que chegar espera até ele voltar.',
    automaticToday: (used: number, limit: number) => `Hoje: ${used} de ${limit} créditos`,
    /** O Automático parou porque o orçamento do mês acabou (`domain/costs/budget`). */
    automaticMonthOver: (budget: string) =>
      `Pausado: a IA já gastou o orçamento do mês (${budget}). O Automático volta no mês que vem, ou quando você subir o orçamento. O que você pede com um clique continua funcionando.`,
    /** De onde vem o limite de hoje quando há orçamento do mês. */
    automaticFromMonth: (budget: string) => `O limite de hoje sai do orçamento de ${budget} por mês: o que sobra, dividido pelos dias úteis que faltam.`,
    onThisPage: {
      label: 'Nesta página',
      automatic: 'Automático',
      questions: 'Perguntas',
      current: 'Tarefa atual',
      brain: 'Cérebro',
      localAi: 'IA local',
      voice: 'Microfone e voz',
      release: 'Subidas para produção',
      app: 'Aparência e atalhos',
    },
    automaticLimit: 'Esse limite vale só para o que o app faz sozinho. Você muda logo abaixo, em "Quanto gastar com a IA".',
    automaticSends: 'O que vai para o GitHub Copilot',
    automaticSendsList: [
      'O texto das mensagens, com o nome de quem escreveu.',
      'Os nomes dos sistemas e dos repositórios.',
      'Os títulos das suas tarefas abertas.',
      'As notas do Cérebro que combinam com o pedido.',
      'O código, só dos sistemas em que a IA pode ler o código.',
    ],
    automaticStays: 'Os prints não saem do computador.',
    current: 'Tarefa atual',
    currentHint: 'O que o app faz sozinho com a tarefa em que você está.',
    followBranch: 'Seguir a branch',
    followBranchHint: 'Trocar para a branch de uma tarefa (com o número do card no nome) a deixa como "Agora".',
    cardNotes: 'Comentário no card',
    cardNotesHint: 'O "onde parei" vira um comentário por dia no card do Azure.',
    workday: 'Seu horário',
    workdayHint: 'O "Por onde começo?" conta o tempo que sobra até o fim do dia.',
    workdayStart: 'Começa às',
    workdayEnd: 'Termina às',
    pretendSwitch: 'Simular troca de branch',
    meetings: 'Reuniões',
    meetingsHint: 'Com o calendário do Microsoft 365 conectado, os avisos esperam enquanto a reunião dura e, no fim, o app lembra em que tarefa você está.',
    pretendMeeting: 'Simular reunião',
    pretendMeetingOn: (seconds: number) => `Reunião simulada: acaba em ${seconds} segundos.`,
    connectCalendar: 'Conectar o calendário',
    sound: 'Som nos avisos',
    soundHint: 'Um toque curto quando o aviso do canto aparece.',
    brain: 'Cérebro',
    brainHint: 'O que fica guardado neste computador para a IA acertar mais em cada pedido.',
    learnAlone: 'Aprender sozinho',
    learnAloneHint:
      'Guarda o que vale lembrar das suas correções e mudanças e do código que a IA lê. Tudo aparece em "Aprendi esta semana", com Desfazer.',
    learnFromMessages: 'Aprender com mensagens de outras pessoas',
    learnFromMessagesHint:
      'Guarda fatos de trabalho das mensagens (por exemplo, "a homologação cai às 22h"), dizendo quem falou e como não confirmados até darem certo. Nada pessoal.',

    localAi: 'IA local',
    localAiHint:
      'Roda neste computador, de graça, e nada sai daqui. Entende o que você fala, acha notas do Cérebro pelo sentido e, com o computador parado e na tomada, ajuda o jardineiro.',
    localAiVoice: 'Voz',
    localAiVoiceHint: 'Transforma o que você fala em texto, neste computador. O áudio não sai daqui e não é guardado.',
    localAiSearch: 'Busca por sentido',
    localAiSearchHint: 'Acha notas pelo sentido, não só pelas palavras: "estorno" acha "devolução".',
    localAiGardener: 'IA do jardineiro',
    localAiGardenerHint:
      'Com o computador parado, compara notas parecidas: junta as repetidas e manda para "Para conferir" as que discordam. Tudo com Desfazer.',
    localAiMissing: 'Ainda não está neste computador.',
    localAiVoiceMissing: 'Ainda não está neste computador. O app baixa sozinho na primeira vez que você usa o microfone.',
    localAiDownload: (size: string) => `Baixar (${size})`,
    localAiDownloading: (percent: number) => `Baixando: ${percent}%`,
    localAiDownloadProblem: {
      offline: 'Não deu para baixar: a internet ou o proxy não deixou. Tente de novo, ou traga o arquivo de outro lugar (abaixo).',
      'no-space': 'Falta espaço no disco para baixar este modelo.',
      'wrong-file': 'O arquivo que chegou não era o esperado e foi descartado. Tente de novo.',
    },
    localAiOtherWay: 'Sem internet aqui? Trazer os arquivos de outro lugar',
    localAiNeedsCopilot: 'Trabalha para o Cérebro, que precisa do GitHub Copilot conectado (em Conexões).',
    localAiReady: (name: string, size: string) => `Pronta: ${name}, ${size}.`,
    localAiFromVariable: (name: string) => `Pronta: ${name}, indicado em Ajustes › Avançado.`,
    localAiBadVariable: (path: string) => `O arquivo indicado em Ajustes › Avançado não é um modelo: ${path}`,
    localAiNeeds: (memory: string) => `Trabalha com o computador parado há 5 minutos, na tomada, fora de reunião e com ${memory} de memória livre.`,
    localAiLastRound: (when: string, looked: number, changed: number) =>
      looked === 0
        ? `Última vez ${when}: nada novo para olhar.`
        : `Última vez ${when}: olhou ${plural(looked, '1 par de notas', `${looked} pares de notas`)} e ${
            changed === 0 ? 'não mudou nada' : `mudou ${plural(changed, '1 nota', `${changed} notas`)} (veja no Cérebro)`
          }.`,
    localAiHow: 'Como trazer os arquivos',
    localAiSteps: [
      'Baixe os arquivos da IA local num computador com internet: na página que a TI indicou ou no huggingface.co.',
      'Clique em "Escolher arquivos" e marque todos de uma vez, as partes também. O app reconhece cada arquivo, confere e junta as partes.',
    ],
    localAiPage: 'Abrir a página dos arquivos',
    localAiChoose: 'Escolher arquivos',
    localAiChecking: (percent: number) => `Conferindo os arquivos: ${percent}%`,
    localAiStop: 'Parar',
    localAiTest: 'Testar',
    pretendLocalAiRound: 'Simular uma rodada da IA local',
    localAiTesting: 'Testando: carregando cada modelo…',
    localAiRemove: (name: string) => `Apagar ${name}`,
    localAiUse: 'Usar',
    localAiPickTitle: 'Escolha os arquivos da IA local',
    localAiPickButton: 'Usar estes arquivos',
    localAiChosen: {
      kept: (names: readonly string[]) => `Pronto: ${names.join(' e ')}.`,
      unknown: (names: readonly string[]) => `Não são arquivos da IA local: ${names.join(', ')}.`,
      incomplete: (model: string, missing: readonly number[], of: number) =>
        `Do ${model}, ${missing.length === 1 ? 'falta a parte' : 'faltam as partes'} ${missing.join(' e ')} de ${of}.`,
      noSpace: (needed: string, free: string) => `Falta espaço no disco: precisa de ${needed}, e há ${free} livres.`,
      nothing: 'Nenhum arquivo novo.',
    },
    localAiTested: {
      search: (seconds: number, perSecond: number) =>
        `Carregou em ${seconds.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s e lê ${perSecond.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} textos por segundo.`,
      gardener: (seconds: number, words: number) =>
        `Carregou em ${seconds.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s e escreve cerca de ${words.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} palavras por segundo.`,
      voice: (seconds: number, answer: number) =>
        `Carregou em ${seconds.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s; uma resposta curta virou texto em ${answer.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s.`,
      problem: {
        'missing-runtime': 'O motor da IA local não abriu neste computador. O antivírus pode ter bloqueado: peça à TI para liberar o Maestro.',
        'no-memory': 'Falta memória livre para este modelo. Feche alguns programas e teste de novo.',
        'bad-file': 'O arquivo do modelo não abriu. Escolha os arquivos de novo.',
        crashed: 'O motor da IA local parou no meio. Teste de novo; se repetir, me conte.',
        timeout: 'Demorou demais e foi parado.',
      } satisfies Record<LocalAiEngineProblem, string>,
    },
  },
} as const;
