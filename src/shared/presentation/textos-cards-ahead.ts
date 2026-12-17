const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * Cards que chegam prontos (17/12): os rascunhos que o Maestro prepara sozinho,
 * a reunião que vira cards, o card que se mantém em dia e a busca do agente no
 * modal de criar card.
 */
export const cardsAheadTexts = {
  /** O lote em "Para aprovar". */
  batch: 'Rascunhos de card',
  storyBatch: 'Atualizar cards',
  lotTitle: (name: string, n: number) => `${name} · ${plural(n, 'item', 'itens')}`,
  asked: {
    teams: (from: string) => `${from || 'Alguém'} pediu no Teams; o card já está escrito.`,
    vscode: 'Trabalho grande no VS Code sem card; o card já está escrito.',
    meeting: (subject: string) => `Combinado na reunião “${subject}”; o card já está escrito.`,
    incident: 'Erro em produção; o card já está escrito.',
    request: 'Pedido em Minhas tarefas; o card já está escrito.',
  },
  storyAsked: 'O caminho do card mudou: “O que foi feito” e “Como está” novos na descrição.',
  /** O que entra no card quando a descrição não está no padrão. */
  storyComment: (done: string, next: string, progress: number) => `<p><b>O que foi feito</b></p><p>${done}</p><p><b>Como está</b></p><p>Andamento: ${progress}%${next ? `. ${next}` : ''}</p>`,
  /** As frases do caminho (domain/tasks/card-story). */
  story: {
    done: {
      code: (counts: { branches?: number; sessions?: number }) => `Código em ${plural(counts.branches ?? 1, 'branch', 'branches')}${counts.sessions ? `, ${plural(counts.sessions, 'sessão', 'sessões')} no VS Code` : ''}.`,
      pr: (counts: { prs?: number; merged?: number }) => ((counts.merged ?? 0) > 0 ? 'PR juntado.' : `${plural(counts.prs ?? 1, 'PR aberto', 'PRs abertos')}.`),
      pipeline: () => 'Pipeline passou.',
      homolog: () => 'Homologação aprovada.',
      release: () => 'Subiu para produção.',
      prod: () => 'Conferido em produção, sem erro novo.',
    },
    now: { pr: 'PR em revisão.', pipeline: 'Pipeline rodando.', homolog: 'Em homologação.', release: 'Subida agendada.', prod: 'Em produção, em observação.' },
    next: { code: 'Começar o código.', pr: 'Abrir o PR.', pipeline: 'Rodar a pipeline.', homolog: 'Levar para homologação.', release: 'Agendar a Subida.', prod: 'Conferir em produção.' },
    finished: 'Pronto.',
  },
  /** Os rascunhos em "Para aprovar" (approvals.tsx). */
  draftTitle: (title: string, n: number) => (n > 1 ? `Criar ${n} cards: ${title}` : `Criar o card: ${title}`),
  draftEffect: 'Cria no Azure, como no “Criar” do modal.',
  draftOpen: 'Abrir para mexer',
  draftFrom: { teams: 'Teams', vscode: 'VS Code', meeting: 'Reunião', incident: 'Produção', request: 'Pedido' },
  draftGone: 'Esse rascunho não está mais em “Para aprovar”.',
  storyTitle: (cardId: number, progress: number) => `Atualizar o card #${cardId} (${progress}%)`,
  storyEffect: 'Troca só “O que foi feito” e “Como está” na descrição do card.',
  /** Reunião sem permissão para a transcrição: o aviso de uma vez. */
  noTranscript: 'Para a reunião virar card, o aplicativo do Microsoft 365 da empresa precisa das permissões OnlineMeetings.Read e OnlineMeetingTranscript.Read.All.',
  /** Ajustes. */
  setting: 'Deixar rascunhos de card prontos',
  settingHint: 'Pedidos do Teams, sessões grandes do VS Code e reuniões com transcrição viram rascunhos em “Para aprovar”. Nada vai para o Azure sem você.',

  /** O painel do agente no modal. */
  research: {
    title: 'O agente procurou',
    running: 'Procurando…',
    sources: { board: 'Board', requests: 'Pedidos', code: 'Código', database: 'Banco', logs: 'Logs', history: 'Histórico' },
    states: { found: 'achou', none: 'nada', off: 'não olhou', failed: 'sem resposta' },
    similarTitle: 'Já existe algo parecido',
    similarClosed: 'fechado',
    commentOn: 'Comentar nele',
    commentText: (said: string) => `Pedido de novo: ${said}`,
    commented: (id: number) => `Comentado no #${id}. Nada mais foi criado.`,
    putInside: 'Fica dentro dele',
    createAnyway: 'Criar mesmo assim',
    repeatedTitle: 'Pedidos repetidos',
    join: 'Juntar',
    joined: 'Junto',
    joinedAsked: (names: string) => `Também pediram: ${names}.`,
    foundTitle: 'Vai no card',
    foundHint: 'Marque o que deve ir em “O que o agente achou”.',
    hoursHint: (n: number, low: number, high: number) => `${plural(n, 'parecida levou', 'parecidas levaram')} ${low}–${high} h`,
    useHours: (hours: number) => `Usar ${hours} h`,
  },
  /** O que o rascunho ganhou (planejamento). */
  priority: 'Prioridade',
  priorities: { 1: 'Urgente', 2: 'Normal', 3: 'Pode esperar' } as Record<1 | 2 | 3, string>,
  requester: 'Quem pediu',
  due: 'Prazo',
  tasks: 'Tarefas de dentro',
  tasksSum: (hours: number) => `${hours} h no total`,
  taskKinds: { dev: 'Código', test: 'Teste', 'db-h': 'Script H', 'db-n': 'Script N', sre: 'SRE', other: 'Outra' },
  taskAdd: 'Mais uma tarefa',
  taskNew: 'Tarefa nova',
  taskRemove: 'Tirar esta tarefa',
  taskHours: 'Horas',
  questions: 'Falta saber',
  questionsHint: 'Sem resposta, a pergunta vai como comentário para quem pediu.',
  questionOther: 'Outra resposta',
  child: 'tarefa',
};
