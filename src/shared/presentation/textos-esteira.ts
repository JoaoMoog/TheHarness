import type { LaneStation, LaneStatus } from '../domain/ai/esteira';

/**
 * As palavras da esteira (`domain/ai/esteira`, `t.esteira`): pouco texto na
 * tela (o João pediu "bem visual, sem muito texto"), então quase tudo aqui é
 * nome curto de estação, dica de quando o mouse para em cima e o que vai para
 * leitor de tela.
 */
export const esteiraTexts = {
  title: 'Esteira',
  /** O "?" da esteira. */
  hint: 'Cada linha é uma tarefa andando sozinha. O bonequinho mostra onde ela está; a mãozinha amarela é a sua vez.',
  stations: {
    plan: 'Planejar',
    code: 'Codificar',
    send: 'Enviar',
    pipeline: 'Pipeline',
    'dev-test': 'Testar na dev',
    staging: 'Homologação',
  } satisfies Record<LaneStation, string>,
  /** O que acontece em cada estação, na dica. */
  stationHint: {
    plan: 'O agente lê o card e o código e monta o plano.',
    code: 'O agente programa numa cópia à parte, a partir de produção. Nada sai do seu computador.',
    send: 'Seu ok: enviar a branch, abrir o PR como rascunho e rodar a pipeline da dev.',
    pipeline: 'A pipeline roda até a etapa da dev.',
    'dev-test': 'O agente abre a dev e confere se a tarefa funciona.',
    staging: 'Passou na dev: leve para homologação quando quiser.',
  } satisfies Record<LaneStation, string>,
  status: {
    queued: 'Na fila',
    working: 'Trabalhando',
    waiting: 'Sua vez',
    failed: 'Parou',
    done: 'Pronta',
    stopped: 'Fora da esteira',
  } satisfies Record<LaneStatus, string>,
  /** O que a pista diz para leitor de tela e na dica da linha. */
  laneLabel: (title: string, station: string, status: string) => `${title}: ${station}, ${status.toLowerCase()}`,
  counts: {
    moving: (count: number) => `${count} andando`,
    needsMe: (count: number) => `${count} na sua vez`,
    done: (count: number) => `${count} pronta${count === 1 ? '' : 's'}`,
  },
  empty: 'Escolha tarefas em Tarefas › "Várias" e ponha na esteira.',
  base: 'Parte de produção',
  model: 'Modelo',
  modelHint: 'Usado para planejar e codificar. De fábrica, o mais forte da sua conta.',
  modelDefault: (name: string) => `${name} (padrão)`,
  /** Os botões da pista: curtos, com ícone. */
  actions: {
    approve: 'Enviar',
    approveHint: 'Aprova: envia a branch, abre o PR como rascunho e roda a pipeline da dev.',
    review: 'Ver o que mudou',
    retry: 'De novo',
    retryHint: 'Volta à estação onde parou.',
    fix: 'Corrigir',
    fixHint: 'O agente volta a codificar com o que faltou na dev.',
    skipTest: 'Já testei',
    skipTestHint: 'Pula a conferência na dev.',
    toStaging: 'Homologação',
    toStagingHint: 'Abre o "Subir para homologação" desta tarefa.',
    stop: 'Tirar da esteira',
    open: 'Abrir tarefa',
    more: 'Mais',
    pipeline: 'Pipeline',
    pipelineHint: 'O agente escolheu esta pipeline. Troque se for outra.',
    noPipeline: 'Sem pipeline',
    noPipelineHint: 'Nenhuma pipeline deste repositório chega na dev. Escolha uma em Pipelines, ou envie sem.',
    devAddress: 'Endereço da dev',
  },
  /** Escolher várias na tela Tarefas. */
  pick: {
    toggle: 'Várias',
    toggleHint: 'Escolher várias tarefas para a esteira.',
    check: (title: string) => `Escolher ${title}`,
    chosen: (count: number) => `${count} escolhida${count === 1 ? '' : 's'}`,
    send: 'Pôr na esteira',
    clear: 'Limpar',
    already: 'Já na esteira',
  },
  /** O modal "Pôr na esteira". */
  dialog: {
    title: (count: number) => `Pôr ${count} tarefa${count === 1 ? '' : 's'} na esteira`,
    steps: 'Planejar e codificar sozinhos; enviar, só com o seu ok.',
    together: (slots: number) => `${slots} trabalham juntas; as outras esperam vaga.`,
    noAi: 'Conecte o GitHub Copilot para os agentes trabalharem.',
    notAllowed: (system: string) => `A IA não pode ler o código de ${system}: libere em Sistemas.`,
    start: 'Pôr na esteira',
    started: (count: number) => `${count} na esteira.`,
  },
  /** O pedido em "Para aprovar". */
  request: {
    title: (title: string) => `Enviar e rodar a pipeline: ${title}`,
    detail: (branch: string, pipelines: string) => (pipelines ? `${branch} · PR rascunho · ${pipelines}` : `${branch} · PR rascunho · sem pipeline`),
    lot: 'Esteira',
    lotTitle: (count: number) => `Esteira: ${count} para enviar`,
  },
  history: {
    joined: (model?: string) => (model ? `Entrou na esteira (${model}).` : 'Entrou na esteira.'),
    held: (branch: string) => `O agente terminou o código em ${branch}, só neste computador. Espera o seu ok para enviar.`,
    sent: (pipelines: string) => (pipelines ? `Enviada com o seu ok; pipeline da dev: ${pipelines}.` : 'Enviada com o seu ok, sem pipeline.'),
    devPassed: 'O agente conferiu na dev: funcionou.',
    devFailed: 'O agente conferiu na dev: algo não funcionou.',
    stopped: 'Saiu da esteira.',
    done: 'Chegou em homologação pela esteira.',
  },
  notes: {
    noAi: 'Sem o GitHub Copilot conectado.',
    planFailed: 'A leitura do card não terminou.',
    codeFailed: 'O agente não terminou o código.',
    noChanges: 'O agente não mudou nada.',
    sendFailed: 'O envio falhou.',
    refused: 'Você recusou o envio.',
    pipelineFailed: 'A pipeline falhou.',
    noAddress: 'Falta o endereço da dev deste sistema.',
    devDown: 'A dev não abriu.',
    devFailed: 'Na dev, algo não funcionou.',
    devUnsure: 'O agente não teve certeza: confira você.',
    waitingSend: 'Esperando o seu ok para enviar.',
    waitingStaging: 'Passou na dev.',
  },
  interrupted: 'O Maestro fechou no meio: tente de novo.',
  nothingToSend: 'Não há código guardado para enviar.',
  sendFailed: 'Não deu para enviar.',
  /** O que volta para o agente codificar de novo. */
  redoLine: (line: string) => `Na dev não funcionou: ${line}`,
  /** As frases da conferência sem IA. */
  devRules: {
    up: (url: string) => `${url} abriu`,
    down: (url: string, status: number) => (status > 0 ? `${url} respondeu ${status}` : `${url} não respondeu`),
    summaryUp: 'A dev está no ar; sem a IA, não deu para conferir a tarefa em si.',
    summaryDown: 'A dev não abriu.',
  },
  devTest: {
    title: 'Na dev',
    by: { ai: 'conferido pelo agente', rules: 'só conferi se abre' },
    verdict: { pass: 'Funcionou', fail: 'Não funcionou', unsure: 'Sem certeza' },
  },
} as const;
