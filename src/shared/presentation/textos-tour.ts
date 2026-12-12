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
  againHint: 'Mostra de novo, parte por parte, o que cada coisa da Sala de controle faz.',
  stops: {
    welcome: {
      title: 'Boas-vindas ao Maestro',
      body: [
        'O Maestro junta o seu dia de dev numa tela só: os cards do Azure DevOps, as branches, as pipelines, as Subidas e os agentes de IA que trabalham com você.',
        'Em um minuto mostramos cada parte. Dá para pular agora e rever quando quiser.',
      ],
    },
    places: {
      title: 'Os lugares do app',
      body: [
        'A Sala de controle é a tela inicial. Hoje é o quadro das suas tarefas; Subidas, Ambientes e Pipelines cuidam do caminho até a produção; Agentes e Cérebro são a IA.',
        'Conexões e Ajustes ficam por último.',
      ],
    },
    actions: {
      title: 'Ações rápidas',
      body: [
        'Busque qualquer coisa ou mande um pedido em palavras (Ctrl K). Anote um pedido que chegou, faça o check-in, rode uma pipeline, suba para homologação ou agende uma Subida.',
      ],
    },
    stats: {
      title: 'Os números de agora',
      body: ['O que precisa de você, suas tarefas, pipelines rodando, a próxima Subida. Clique num número para ver a lista por trás dele.'],
    },
    tasks: {
      title: 'Minhas tarefas',
      body: [
        'Em cima, a tarefa em que você está e onde parou; dá para comentar direto no card. Embaixo, as outras em árvore: iniciativa, épico, feature.',
        '"Ver maior" abre a árvore inteira numa janela.',
      ],
    },
    team: {
      title: 'O time agora',
      body: ['Em que branch cada colega está mexendo, pelo Azure. Daqui também sai o aviso de homologação, para ninguém subir por cima de um teste.'],
    },
    checkin: {
      title: 'Check-in com o Maestro',
      body: ['Conte o que fez e o que vem depois, escrevendo ou falando. No horário dos Ajustes o Maestro lembra de registrar o dia.'],
    },
    timeline: {
      title: 'Linha do tempo',
      body: ['O dia ou a semana em raias coloridas por tipo: pipelines, Subidas, PRs, cards, pedidos e agentes. A linha do "agora" mostra onde você está.'],
    },
    feed: {
      title: 'Fluxo ao vivo',
      body: ['Tudo o que acaba de acontecer, na ordem. Quando algo pede uma ação, o botão aparece ali mesmo.'],
    },
    health: {
      title: 'Saúde por repositório',
      body: ['Cada repositório em desenvolvimento, homologação e produção. O que tem problema aparece primeiro.'],
    },
    approvals: {
      title: 'Para aprovar',
      body: ['O que os agentes de IA fizeram e espera o seu ok: correções, PRs, textos. Nada sobe sem você aprovar.'],
    },
    forecasts: {
      title: 'Projetos',
      body: ['Quanto falta em cada projeto e se ele está no prazo.'],
    },
    connections: {
      title: 'As conexões',
      body: ['Cada ponto é uma conexão: verde ligada, vermelho com problema. Clique para conectar o Azure DevOps, a IA e o calendário.'],
    },
    help: {
      title: 'Rever quando quiser',
      body: ['Este botão abre o passeio de novo. Ao lado dele, o tema claro ou escuro.'],
    },
    done: {
      title: 'Pronto',
      body: ['Comece pela Sala de controle: o que pede você aparece primeiro. Tudo se atualiza sozinho enquanto o app está aberto.'],
    },
  } satisfies Record<TourStopId, { title: string; body: string[] }>,
  /** Na última parada, quando falta conectar algo. */
  missing: {
    azure: 'Conecte o Azure DevOps para ver seus cards, repositórios e pipelines.',
    ai: 'Conecte uma IA (GitHub Copilot ou AWS Bedrock) para os agentes trabalharem.',
  },
};
