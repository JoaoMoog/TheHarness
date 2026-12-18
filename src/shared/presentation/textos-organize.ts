/**
 * As palavras da arrumação das telas (`t.organize`): as abas da tarefa, da
 * tela de Agentes e da coluna da Sala, o "Mais ações", os atalhos de teclado,
 * a densidade e o "voltar onde estava". Mesmas regras da casa: frases curtas,
 * botões dizem o que acontece.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

export const organizeTexts = {
  task: {
    label: 'Partes da tarefa',
    summary: 'Resumo',
    agents: 'Agentes e qualidade',
    agentsShort: 'Agentes',
    details: 'Detalhes',
    /** O que não precisa ficar à vista no Resumo: num balão "Mais", no alto da tarefa (18/12). */
    more: 'Mais',
    moreLabel: (title: string) => `Mais ações de ${title}`,
    pending: (count: number) => `${count} ${plural(count, 'pendência aberta', 'pendências abertas')}`,
    working: 'Um agente está trabalhando nesta tarefa',
    waiting: 'O fluxo de agentes espera você',
    noAgents: 'Os agentes trabalham nesta tarefa quando a IA está conectada. Conecte em Ajustes, Conexões.',
    nextStep: 'Próximo passo',
  },
  agents: {
    label: 'Partes da tela de Agentes',
    now: 'Agora',
    team: 'Equipe',
    spend: 'Gastos',
    working: (count: number) => `${count} ${plural(count, 'agente trabalhando', 'agentes trabalhando')}`,
  },
  room: {
    sideLabel: 'Partes da coluna da esquerda',
    side: { tasks: 'Minhas tarefas', team: 'O time' } as Record<string, string>,
    collapse: (name: string) => `Recolher ${name}`,
    expand: (name: string) => `Mostrar ${name}`,
    collapsed: 'Recolhido',
    show: 'Mostrar',
    more: 'Mais ações',
    moreHint: 'As outras ações da Sala. Todas também estão no Ctrl K.',
    /** Os grupos de "Mais ações", para achar pelo assunto. */
    moreGroups: { release: 'Subir e pipelines', time: 'Seu tempo', look: 'Olhar e entender' },
    /** O tamanho de cada bloco, pelo canto de baixo (0.103.0). */
    resize: {
      handle: (name: string) => `Mudar o tamanho: ${name.split(' · ')[0]}`,
      hint: 'Arraste para aumentar ou diminuir. Dois cliques voltam ao tamanho de sempre.',
      keys: 'Setas mudam o tamanho; Home volta ao de sempre.',
      reset: (name: string) => `Tamanho de sempre: ${name.split(' · ')[0]}`,
      names: { esteira: 'Esteira', subidas: 'Subidas', side: 'Coluna da esquerda', current: 'Tarefa atual', today: 'Tarefas de hoje' } as Record<string, string>,
    },
    /** Mover os cartões da Sala (0.117.0). */
    move: {
      handle: (name: string) => `Mover: ${name}`,
      hint: 'Arraste para outro lugar da Sala. Fica lembrado.',
      keys: 'Setas para cima e para baixo mudam a posição; para os lados, mudam de coluna.',
      dropHere: 'Solte aqui',
      moved: (name: string, column: string, at: number, total: number) => `${name}: ${column}, ${at} de ${total}`,
      names: { environments: 'Ambientes', week: 'Próximas subidas', team: 'O time', needsMe: 'Agora', services: 'Serviços no Datadog', awsCost: 'Custo da AWS' },
      columns: { left: 'coluna da esquerda', center: 'coluna do meio', right: 'coluna da direita' },
    },
  },
  keys: {
    title: 'Atalhos de teclado',
    intro: 'Funcionam em qualquer tela, menos enquanto você digita num campo.',
    open: 'Ver atalhos de teclado',
    group: { actions: 'Ações', move: 'Andar pelas tarefas', app: 'O app' },
    capture: 'Novo pedido ou card',
    focus: 'Ligar ou desligar o modo foco',
    next: 'Próxima tarefa',
    previous: 'Tarefa anterior',
    openTask: 'Abrir a tarefa escolhida',
    search: 'Buscar e ver todas as ações',
    help: 'Mostrar esta lista',
    close: 'Fechar a janela aberta',
    schedule: 'Agendar Subida',
    room: 'Ir para a Sala',
    noTasks: 'Nenhuma tarefa na tela para escolher.',
  },
  commands: {
    group: 'Ações',
    capture: 'Novo pedido ou card',
    focus: 'Ligar ou desligar o modo foco',
    schedule: 'Agendar Subida',
    run: 'Rodar uma pipeline',
    toHomolog: 'Mandar a tarefa atual para homologação',
    notice: 'Avisar o time sobre homologação',
    keys: 'Ver atalhos de teclado',
    density: 'Trocar entre compacto e confortável',
  },
  density: {
    title: 'Tamanho das coisas na tela',
    hint: 'Compacto mostra mais numa tela de notebook. Letra maior ajuda a ler de longe.',
    label: 'Densidade',
    compact: 'Compacto',
    comfortable: 'Confortável',
    font: 'Tamanho da letra',
    fonts: { normal: 'Normal', large: 'Grande', larger: 'Maior' },
    changed: (name: string) => `Densidade: ${name}`,
  },
  restore: {
    title: 'Ao abrir o app',
    hint: 'Voltar para a mesma tela, aba e rolagem de quando você fechou, ou começar sempre pela Sala.',
    label: 'Ao abrir o app',
    last: 'Voltar onde eu estava',
    room: 'Abrir na Sala',
  },
} as const;
