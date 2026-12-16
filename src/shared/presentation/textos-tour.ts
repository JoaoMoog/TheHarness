import type { TourStopId } from '../domain/tour/tour';

/**
 * As palavras do passeio da primeira vez (`t.tour`). Cada parada diz o que é a
 * parte da tela e o que dá para fazer nela, em duas ou três frases.
 */

export const tourTexts = {
  label: 'Passeio pelo Maestro',
  step: (index: number, total: number) => `${index} de ${total}`,
  next: 'Próximo',
  back: 'Voltar',
  skip: 'Pular passeio',
  start: 'Começar o passeio',
  finish: 'Começar a usar',
  goConnect: 'Ir para Conexões',
  /** O botão do cabeçalho que abre o passeio de novo. */
  again: 'Passeio pelo app',
  replay: 'Ver o passeio',
  againHint: 'Mostra de novo, em seis paradas, por onde começar.',
  stops: {
    connections: {
      title: 'Boas-vindas! Comece pelas conexões',
      body: [
        'O Maestro junta o seu dia de dev numa tela só. São seis paradas, para você sair daqui já trabalhando.',
        'Aqui embaixo, no menu da esquerda, ficam as conexões: verde ligada, vermelho com problema. Conecte o Azure DevOps primeiro: é de lá que vêm os seus cards, repositórios e pipelines.',
      ],
    },
    tasks: {
      title: 'Suas tarefas',
      body: ['Os seus cards do Azure, em árvore (iniciativa, épico, feature), e os pedidos que chegaram. "Ver todas" abre a tela Tarefas, com filtros, busca e o detalhe de cada uma.'],
    },
    needsMe: {
      title: 'Agora',
      body: ['A coisa mais importante do momento, com o botão que resolve. Resolveu, aparece a próxima; "Depois" tira da frente só por hoje.'],
    },
    startTask: {
      title: 'Começar uma tarefa',
      body: ['Aqui fica a tarefa em que você está e o próximo passo dela. "Começar" cria a branch e abre o código; o Maestro acompanha daí até a produção.'],
    },
    alerts: {
      title: 'O sino',
      body: ['Tudo o que espera você (aprovar, revisar PR, prazos) e o que o Maestro fez sozinho, com Desfazer.'],
    },
    help: {
      title: 'Dúvida? O "?" responde',
      body: ['Cada bloco tem um "?" que diz o que ele é e o que fazer. Este aqui mostra o caminho do trabalho de ponta a ponta, este passeio de novo e o glossário.', 'O que aparece na Sala você escolhe em "O que eu vejo".'],
    },
  } satisfies Record<TourStopId, { title: string; body: string[] }>,
  /** Na última parada, quando falta conectar algo. */
  missing: {
    azure: 'Conecte o Azure DevOps para ver seus cards, repositórios e pipelines.',
    ai: 'Conecte o seu GitHub Copilot para os agentes trabalharem.',
  },
};
