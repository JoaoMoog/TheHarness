import type { DayMoment } from '../domain/control/moment';

/**
 * Os textos da Sala mais simples (0.30.0): o cartão "Agora", os blocos que só
 * falam quando têm algo a dizer, a Sala que acompanha o dia, o caminho de cada
 * tarefa e a caixa "Peça ao Maestro".
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

export const salaTexts = {
  now: {
    title: 'Agora',
    hint: 'A coisa mais importante do momento. Resolveu, aparece a próxima.',
    position: (at: number, total: number) => `${at} de ${total}`,
    later: 'Depois',
    laterHint: 'Sai da frente só por hoje. Amanhã volta, se ainda valer.',
    laterDone: 'Ficou para depois. A próxima já está aqui.',
    next: 'A seguir',
    restore: (count: number) => plural(count, 'Trazer de volta 1 deixado para depois', `Trazer de volta ${count} deixados para depois`),
    empty: 'Nada esperando você agora.',
    emptyHint: 'Bom momento para o modo foco na sua tarefa.',
    openBox: 'Abrir a caixa',
    seeAll: (count: number) => `Ver tudo na caixa (${count})`,
    kind: {
      task: 'Sua tarefa: próximo passo',
      suggest: 'Por onde começar',
      daily: 'Manhã',
      'log-day': 'Fim do dia',
    },
    daily: {
      title: 'Sua daily está pronta',
      why: 'O que você fez ontem, o que vai fazer hoje e o que está travado, montado sozinho. Leia, ajuste e copie.',
      action: 'Ver a daily',
    },
    logDay: {
      title: 'Registrar o dia',
      why: 'Dois minutos: o que você fez hoje vira comentário e horas nos cards, enquanto está fresco.',
      action: 'Registrar agora',
    },
    suggest: { action: 'Começar' },
    open: 'Abrir a tarefa',
  },

  calm: {
    allGood: 'Tudo certo',
    allGoodHint: 'Estes blocos não têm nada a dizer agora. Clique num nome para ver mesmo assim.',
    later: 'Para depois',
    laterHint: 'Estes blocos são de outra hora do dia. Clique num nome para ver agora.',
    back: { morning: 'volta de manhã', day: 'volta durante o dia', evening: 'volta no fim do dia' } satisfies Record<DayMoment, string>,
    show: (name: string) => `Mostrar ${name}`,
    showAll: 'Mostrar todos',
    label: 'Blocos guardados',
  },

  moment: {
    label: 'Momento do dia',
    names: { morning: 'Manhã', day: 'Durante o dia', evening: 'Fim do dia' } satisfies Record<DayMoment, string>,
    why: {
      morning: 'No alto: a daily e por onde começar.',
      day: 'No alto: sua tarefa e o que os agentes estão fazendo.',
      evening: 'No alto: registrar o dia e passar o bastão.',
    } satisfies Record<DayMoment, string>,
    seeing: (name: string) => `Vendo como a Sala fica: ${name}.`,
    backToNow: 'Voltar para agora',
    off: 'Deixar a Sala sempre igual',
    offDone: 'A Sala não muda mais com a hora. Dá para ligar de novo em Sala do meu jeito.',
  },

  settings: {
    title: 'Como a Sala se arruma',
    quiet: 'Esconder o que não tem nada a dizer',
    quietHint: 'Um bloco sem novidade vira um nome na linha "Tudo certo", no pé da Sala. Um clique abre.',
    followDay: 'Acompanhar o momento do dia',
    followDayHint: 'De manhã, a daily no alto; durante o dia, sua tarefa e os agentes; no fim do dia, registrar o dia.',
  },

  trail: {
    more: 'Mais',
    moreFor: (task: string) => `Mais ações de ${task}`,
  },

  ask: {
    label: 'Peça ao Maestro',
    placeholder: 'Peça ao Maestro ou busque…',
    placeholderShort: 'Peça ou busque',
    willDo: 'O Maestro vai',
    how: {
      confirm: 'Abre a janela já preenchida. Nada acontece até você confirmar lá.',
      open: 'Só abre para você ver. Nada muda.',
      start: 'Começa agora. Dá para parar quando quiser.',
    },
    doIt: 'Fazer',
    clear: 'Limpar',
    search: (query: string) => `Buscar "${query}"`,
    question: (query: string) => `Perguntar ao histórico: "${query}"`,
    notUnderstood: 'Não reconheci um pedido. Busque, ou veja o que dá para pedir.',
    askAi: 'Pedir ao Copilot para entender',
    askAiHint: 'Usa o modelo barato do seu Copilot. Ele só traduz o pedido; nada acontece sem você confirmar.',
    asking: 'O Copilot está lendo o pedido…',
    byAi: 'Entendido pelo Copilot',
    aiNotUnderstood: 'O Copilot também não entendeu como um pedido. Busque, ou escreva de outro jeito.',
    aiFailed: 'O Copilot não respondeu agora. Busque, ou tente de novo.',
    examples: 'Dá para pedir',
    exampleList: [
      'sobe o #4521 para homologação',
      'agenda a Subida do #4521 sexta às 22h',
      'roda a pipeline do boletos',
      'foco 30 min',
      'anota: o Carlos pediu o extrato em CSV',
      'registrar o dia',
      'daily',
    ],
  },
};
