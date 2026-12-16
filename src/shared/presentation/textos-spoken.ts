/**
 * As palavras de "Criar card falando" (15/12): o microfone que vira card no
 * Azure, com o rascunho para conferir antes de criar.
 */

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const spokenTexts = {
  /** O botão do alto e o título do modal. */
  open: 'Criar card falando',
  title: 'Criar card falando',
  intro: 'Clique no microfone e diga o que precisa virar card. O Maestro monta o rascunho e você confere antes de criar.',
  example:
    'Ex.: “registra uma atividade para mim de criação de aprovação” ou “cria uma feature de aprovação de pedidos com uma história para a tela e outra para o aviso por e-mail”.',
  talk: 'Falar',
  /** O botão no "Novo pedido ou card": o texto vira o rascunho do card. */
  fromCapture: 'Criar card no Azure',
  talkAgain: 'Falar de novo',
  /** O que foi ouvido (ou escrito), antes de entender. */
  saidLabel: 'O que você disse',
  saidPlaceholder: 'Ou escreva aqui o que precisa virar card…',
  understand: 'Montar o card',
  understanding: 'Montando o rascunho do card…',
  /** O rascunho. */
  review: 'Confira antes de criar',
  saidQuote: (said: string) => `Você disse: “${said}”`,
  byAi: (model?: string) => (model ? `Montado pelo Copilot (${model.split('#')[0]}). Mude o que quiser.` : 'Montado pelo Copilot. Mude o que quiser.'),
  byRules: {
    'no-ai': 'Montado sem IA (o Copilot não está ligado): confira o título e o tipo.',
    budget: 'Montado sem IA (o orçamento do mês acabou): confira o título e o tipo.',
    failed: 'O Copilot não respondeu; o rascunho saiu pelas regras. Confira o título e o tipo.',
  },
  goesAzure: (project: string, board: string) => `Vai para o board ${board} do projeto ${project}, no seu nome.`,
  goesInbox: 'O Azure DevOps não está ligado: os cards ficam em “Minhas tarefas” como pedidos, e viram card quando você quiser.',
  system: 'Sistema',
  card: (n: number) => `Card ${n}`,
  theCard: 'O card',
  type: 'Tipo',
  typeDefault: (name: string) => (name ? `Padrão do time (${name})` : 'Padrão do time'),
  cardTitle: 'Título',
  summary: 'Resumo',
  /** A descrição padrão: as três partes e o andamento (0.78.0). */
  story: 'Descrição no padrão',
  asked: 'O que foi pedido',
  done: 'O que foi feito',
  donePlaceholder: 'Ainda não começou',
  next: 'O que falta',
  progress: 'Andamento',
  progressValue: (n: number) => `${n}%`,
  /** Os campos do board. */
  planning: 'Como o time preenche',
  tags: 'Tags',
  tagsHint: 'Separe por vírgula. As do time aparecem ao digitar.',
  sprint: 'Sprint',
  sprintNone: 'Sem sprint',
  sprintCurrent: (name: string) => `${name} (a de agora)`,
  start: 'Início',
  target: 'Fim previsto',
  effort: (label?: string) => label ?? 'Esforço',
  /** Os campos que vão sozinhos, como o time sempre preenche. */
  habits: (list: string) => `Vai também, como nos outros cards do time: ${list}.`,
  patternRead: (n: number) => `Padrão tirado dos ${n} cards mais novos do board.`,
  patternNone: 'Não deu para ler o padrão do board agora: o card vai com o que está aqui.',
  criteria: 'Critérios de aceite',
  criteriaHint: 'Um por linha.',
  criteriaCount: (n: number) => (n === 0 ? 'Critérios de aceite (nenhum)' : `Critérios de aceite (${n})`),
  parent: 'Fica dentro de',
  parentNone: 'Nenhum (solto no board)',
  parentDraftGroup: 'Deste rascunho',
  parentCardGroup: 'Cards que já existem',
  parentDraft: (n: number, title: string) => `Card ${n}: ${title}`,
  parentCard: (id: number, type: string, title: string, inside?: string) => `#${id} ${type}: ${title}${inside ? ` (em ${inside})` : ''}`,
  parentFitGroup: (type: string) => `Que servem para ${type ? `um ${type}` : 'este card'}`,
  parentShowAll: 'Mostrar todos os cards de cima',
  parentHint: (shown: number, total: number) => `Mostrando ${shown} de ${total}: os do nível certo, os mais parecidos primeiro.`,
  proposed: 'Novo',
  proposedHint: 'Nenhum card de cima do board serve para este trabalho, então a IA sugere criar este. Ele só é criado no “Criar”; tire se não quiser.',
  hours: 'Tempo estimado (horas)',
  hoursRule: 'Em número par (8, 10, 12, 16, 24 h...), como alguém faria sem IA, com folga.',
  hoursLeft: (left: number) => `Faltam cerca de ${left.toLocaleString('pt-BR')} h, pelo andamento.`,
  remove: 'Tirar este card',
  add: 'Mais um card',
  newTitle: 'Card novo',
  /** O botão que cria: é a aprovação da pessoa. */
  create: (n: number) => (n === 1 ? 'Criar o card no Azure' : `Criar ${n} cards no Azure`),
  keep: (n: number) => (n === 1 ? 'Guardar em Minhas tarefas' : `Guardar ${n} em Minhas tarefas`),
  creating: 'Criando…',
  approval: 'Nada vai para o Azure antes de você clicar em criar.',
  /** Depois de criar. */
  created: (n: number) => (n === 1 ? 'Card criado' : `${plural(n, 'card criado', 'cards criados')}`),
  kept: (n: number) => (n === 1 ? 'Guardado em Minhas tarefas' : `${plural(n, 'pedido guardado', 'pedidos guardados')} em Minhas tarefas`),
  createdNote: 'Eles aparecem em “Minhas tarefas” na próxima leitura dos cards.',
  partial: (made: number, total: number) => `${made} de ${total} entraram; o Azure recusou o próximo:`,
  another: 'Criar outro falando',
  close: 'Fechar',
  /** Erros. */
  nothing: 'Não há card com título para criar.',
  noAzure: 'O Azure DevOps não está pronto para criar cards neste sistema. Confira em Conexões.',
  offline: 'Sem resposta do Azure DevOps. Tente de novo em instantes.',
  empty: 'Diga ou escreva o que precisa virar card.',
  nothingUnderstood: 'Não deu para tirar um card disso. Tente dizer de novo, com o que precisa ser feito.',
  /** Ctrl K e o "?" do glossário. */
  command: 'Falar um pedido ou card (microfone)',
  help: 'Clique no microfone, fale o card como falaria com alguém e confira o rascunho: tipo, título, a descrição no padrão (o que foi pedido, o que foi feito, como está), tags, sprint, datas, esforço e onde fica na árvore, como o time preenche os outros cards do board. Só o seu clique em “Criar” manda para o Azure.',
};
