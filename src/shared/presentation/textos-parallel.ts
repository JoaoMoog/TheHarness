import type { AgentJobKind } from '../domain/ai/parallel';

/**
 * As palavras do grupo "em paralelo" (`t.parallel`): vários agentes ao mesmo
 * tempo, ambiente de teste por PR, fatiar o card grande, o plano da semana e
 * o primeiro dia de quem chega. Mesmas regras da casa: frases curtas, botões
 * dizem o que acontece.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

export const parallelTexts = {
  /* -------------------------------------------- vários agentes ao mesmo tempo */
  queue: {
    title: 'Agentes ao mesmo tempo',
    intro: 'Os trabalhos longos dos agentes (bug, revisão, conflito, roteiro) andam juntos até o limite. Cada um trabalha na sua cópia do repositório, e nunca dois na mesma tarefa. O que passa do limite espera na fila.',
    limitLabel: 'Quantos ao mesmo tempo',
    limitHint: 'Mais agentes juntos gastam os créditos do dia mais rápido e pesam mais no computador. 3 é um bom começo.',
    slots: (used: number, limit: number) => `${used} de ${limit} ${plural(limit, 'vaga', 'vagas')} em uso`,
    waitingCount: (count: number) => plural(count, '1 na fila', `${count} na fila`),
    running: 'Trabalhando',
    waiting: 'Esperando vaga',
    free: 'Vaga livre',
    empty: 'Nenhum agente automático trabalhando agora. Eles entram sozinhos quando aparece um bug pré-validado, um comentário de revisão, um conflito com a dev ou uma tarefa em homologação.',
    since: (ago: string) => `desde ${ago}`,
    waitingSince: (ago: string) => `esperando ${ago}`,
    kind: {
      review: 'Resposta à revisão',
      branch: 'Conflito com a dev',
      bug: 'Agente de bug',
      testPlan: 'Roteiro de teste',
    } satisfies Record<AgentJobKind, string>,
    options: (count: number) => plural(count, '1 agente', `${count} agentes`),
    saved: (count: number) => `Agora até ${plural(count, '1 agente trabalha', `${count} agentes trabalham`)} ao mesmo tempo.`,
  },

  /* ------------------------------------------------------ o que é de todos */
  common: {
    you: 'Você',
    offline: 'Não deu para falar com o Azure DevOps agora. Tente de novo em instantes.',
    changed: 'O card mudou no Azure enquanto isso. Tente de novo.',
    copy: 'Copiar',
    copied: 'Copiado.',
    download: 'Baixar .md',
    byAi: 'Pela IA',
    byRules: 'Pelas regras',
    openCard: 'Abrir card',
  },

  /* ------------------------------------------------- fatiar o card grande */
  slicing: {
    title: 'Fatiar o card grande',
    intro: 'Este card parece grande. Dividido em partes que sobem sozinhas, ele anda em paralelo, é revisado mais rápido e, se uma parte der problema, as outras sobem.',
    propose: 'Propor as partes',
    proposing: 'Lendo o card e pensando nas partes…',
    again: 'Propor de novo',
    review: 'Rever e criar os cards',
    ready: (count: number) => plural(count, '1 parte proposta', `${count} partes propostas`),
    waves: (count: number) => plural(count, 'Tudo pode começar junto', `${count} levas: o que está na mesma leva anda junto`),
    wave: (number: number) => (number === 1 ? 'Começa já' : `Leva ${number}: depois da leva ${number - 1}`),
    size: { P: 'até 1 dia', M: '2 a 3 dias' } as Record<'P' | 'M', string>,
    created: (count: number) => plural(count, '1 card criado no Azure, filho deste.', `${count} cards criados no Azure, filhos deste.`),
    createdNote: 'Os cards novos estão sem ninguém: o plano da semana sugere quem pega cada um.',
    dismiss: 'Não fatiar',
    noCriteria: 'O card tem menos de dois critérios de aceite e a IA não respondeu. Escreva os critérios ou tente de novo.',
    nothing: 'Não há partes para criar.',
    noCard: 'Para criar as partes, a tarefa precisa de um card no Azure DevOps.',
    history: (ids: readonly number[]) => `Card fatiado em ${ids.length} partes: ${ids.map((id) => `#${id}`).join(', ')}.`,
    dialog: {
      title: 'Partes do card',
      intro: 'Mude o que quiser antes de criar. Cada parte vira um card filho deste no Azure, com a ordem ("depois de") como predecessor.',
      part: (index: number) => `Parte ${index}`,
      name: 'Título',
      summary: 'O que entrega',
      criteria: 'Critérios de aceite (um por linha)',
      after: 'Depois de',
      afterNone: 'Pode começar já',
      sizeLabel: 'Tamanho',
      remove: 'Tirar esta parte',
      add: 'Acrescentar parte',
      up: 'Subir',
      down: 'Descer',
      save: 'Guardar',
      create: (count: number) => plural(count, 'Criar 1 card no Azure', `Criar ${count} cards no Azure`),
      creating: 'Criando os cards…',
      newTitle: 'Nova parte',
      type: (type: string) => `Os cards serão do tipo "${type}", filhos deste.`,
    },
  },

  /* --------------------------------------------------- o plano da semana */
  plan: {
    title: 'Plano da semana',
    intro: 'Quem faz o quê nesta semana: o Maestro olha os cards abertos do time, vê quais mexem na mesma pasta (pelo Cérebro e pelo que cada pessoa mexeu) e sugere o que anda junto e com quem. É sugestão: um card só passa para alguém quando você pede.',
    make: 'Montar o plano',
    again: 'Montar de novo',
    making: 'Lendo os cards do time…',
    empty: 'Ainda não há plano. Clique em "Montar o plano" para o Maestro sugerir quem faz o quê.',
    week: (week: string) => `Semana de ${week.split('-').reverse().slice(0, 2).join('/')}`,
    copyTitle: (week: string) => `Plano da semana de ${week.split('-').reverse().slice(0, 2).join('/')}`,
    wave: (number: number) => (number === 1 ? 'Leva 1: começa já, tudo junto' : `Leva ${number}: depois de um card da leva ${number - 1} (mexem na mesma pasta)`),
    waveShort: (number: number) => `Leva ${number}`,
    nobody: 'Sem sugestão',
    people: 'Quem fica com quanto',
    cardsCount: (count: number) => plural(count, '1 card', `${count} cards`),
    clashes: (ids: readonly number[]) => `Esbarra em ${ids.map((id) => `#${id}`).join(', ')}`,
    areas: 'Pastas',
    noAreas: 'O Cérebro ainda não sabe as pastas',
    why: {
      knows: 'Mais mexeu nessas pastas nas últimas semanas.',
      clash: 'Já fica com um card que mexe na mesma pasta.',
      assigned: 'Já está com o card no Azure.',
      free: 'Ninguém mexeu nessa parte; é quem está com menos cards.',
    } as Record<string, string>,
    assign: (name: string) => `Passar para ${name}`,
    assigned: (name: string) => `Com ${name} no Azure`,
    assignedToast: (card: number, name: string) => `#${card} agora está com ${name} no Azure.`,
    already: (name: string) => `Já com ${name}`,
    notes: {
      'no-team': 'O time não foi lido ainda (Dashboard › O time agora): as sugestões de pessoa ficam mais fracas.',
      'no-brain': 'O Cérebro ainda não sabe onde mexer para estes cards: os esbarrões vêm só dos nomes das pastas.',
      cut: 'Há mais cards do que o plano lê de uma vez: ficaram os mais urgentes.',
    } as Record<string, string>,
    filter: 'Mostrar',
    filterAll: 'Todos',
    filterNobody: 'Sem ninguém',
    filterClash: 'Que esbarram',
    countOf: (shown: number, total: number) => `${shown} de ${total}`,
  },

  /* --------------------------------------------------- o primeiro dia */
  firstDay: {
    title: 'Primeiro dia',
    intro: 'Um passeio pelo sistema para quem chega: como roda, onde fica cada coisa, regras e armadilhas, quem sabe o quê e uma primeira tarefa pequena já separada. Sai do Cérebro e do que o time mexeu; a IA só organiza o roteiro do dia.',
    system: 'Sistema',
    newcomer: 'Quem chega',
    newcomerHint: 'Opcional: o nome aparece no roteiro.',
    make: 'Montar o guia',
    again: 'Montar de novo',
    making: 'Juntando o que o Cérebro e o time sabem…',
    empty: 'Escolha o sistema e clique em "Montar o guia".',
    welcome: 'Boas-vindas',
    steps: 'O roteiro do dia',
    repositories: 'Repositórios',
    howTo: 'Como rodar, testar e liberar',
    where: 'Onde fica cada coisa',
    rules: 'Regras do sistema',
    careful: 'Cuidado com',
    who: 'Quem sabe o quê',
    firstTask: 'Primeira tarefa',
    otherTasks: 'Outras boas para começar',
    noTask: 'Nenhum card pequeno e sem ninguém neste sistema agora. Peça um ao time.',
    nothing: 'O Cérebro ainda não sabe nada disto. Ensine em Inteligência › Cérebro.',
    taskWhy: {
      'small-change': 'Mudança pequena (texto, campo, mensagem), num lugar só.',
      'small-type': 'É um bug ou uma tarefa: escopo fechado.',
      short: 'Card curto e sem prazo apertado.',
    } as Record<string, string>,
    copy: 'Copiar o guia',
    titleFor: 'Primeiro dia no',
    branch: (branch: string) => `branch ${branch}`,
    areasOf: (areas: readonly string[]) => areas.join(', '),
  },
};
