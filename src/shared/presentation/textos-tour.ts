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
    environments: {
      title: 'O que sobe e a homologação',
      body: ['A próxima subida, se está pronta e o que falta, e a semana embaixo. Depois, o que está em homologação e há quanto tempo. Os números no alto dizem o resto de uma olhada; clique em qualquer um.'],
    },
    needsMe: {
      title: 'Agora',
      body: ['O que pede você agora, uma linha cada: os erros em produção, a coisa mais importante e as próximas. Um clique abre o detalhe, com os botões que resolvem e o "Depois".'],
    },
    team: {
      title: 'O time',
      body: ['Uma linha por pessoa: no que cada um está mexendo agora. Um clique mostra tudo da pessoa; "Ver o time todo" abre as frentes e as branches.'],
    },
    alerts: {
      title: 'O sino',
      body: ['Tudo o que espera você (aprovar, revisar PR, prazos) e o que o Maestro fez sozinho, com Desfazer.'],
    },
    help: {
      title: 'Dúvida? O "?" responde',
      body: ['Cada bloco tem um "?" que diz o que ele é e o que fazer. Este aqui mostra o caminho do trabalho de ponta a ponta, este passeio de novo e o glossário.', 'O que aparece no Dashboard você escolhe em "O que eu vejo".'],
    },
  } satisfies Record<TourStopId, { title: string; body: string[] }>,
  /** Na última parada, quando falta conectar algo. */
  missing: {
    azure: 'Conecte o Azure DevOps para ver seus cards, repositórios e pipelines.',
    ai: 'Conecte o seu GitHub Copilot para os agentes trabalharem.',
  },
};
