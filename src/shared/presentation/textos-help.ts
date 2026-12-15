import type { GlossaryTermId, HelpTopicId } from '../domain/help/help';
import type { EmptyNeed } from '../domain/help/empty';

/**
 * As palavras da ajuda (`t.help`): o "O que é isso?" de cada bloco, o glossário
 * e as telas vazias que ensinam. As frases dos blocos da Sala são as mesmas do
 * passeio da primeira vez, mais curtas: quem viu o passeio reconhece; quem
 * pulou, aprende aqui. Cada uma diz o que o bloco mostra e o que fazer com ele.
 */

export const helpTexts = {
  /** O botão "?" ao lado de um título. */
  what: (title: string) => `O que é ${title}?`,
  whatShort: 'O que é isso?',
  related: 'Palavras deste bloco',
  openGlossary: 'Abrir o glossário',
  close: 'Fechar',

  topics: {
    slicing: {
      title: 'Fatiar o card grande',
      what: 'Divide uma feature grande em partes que sobem sozinhas, cada uma com o seu card no Azure, filho deste, e a ordem entre elas.',
      todo: 'Proponha as partes, mude o que quiser e crie os cards. Nada vai para o Azure antes do seu clique.',
    },
    agentQueue: {
      title: 'Agentes ao mesmo tempo',
      what: 'Quantos agentes automáticos trabalham juntos, quem está trabalhando e quem espera vaga. Cada um trabalha na sua cópia do repositório.',
      todo: 'Escolha o limite. Mais agentes gastam os créditos do dia mais rápido.',
    },
    prEnvironments: {
      title: 'Ambientes de teste por PR',
      what: 'Um ambiente temporário para cada pull request, criado pela pipeline do seu time, com quanto ele custa. O Maestro desliga sozinho o que não está em uso.',
      todo: 'Configure a pipeline e o custo por hora uma vez. Depois, suba um ambiente pelo PR e desligue quando acabar o teste.',
    },
    weekPlan: {
      title: 'Plano da semana',
      what: 'Os cards abertos do time, quem deve pegar cada um (pelo que cada pessoa mexeu) e quais podem andar juntos sem esbarrar na mesma pasta.',
      todo: 'Monte o plano no começo da semana, copie para a reunião e passe cada card para a pessoa com um clique.',
    },
    firstDay: {
      title: 'Primeiro dia',
      what: 'Um guia para quem chega no time: como roda o sistema, onde fica cada coisa, regras, quem sabe o quê e uma primeira tarefa pequena.',
      todo: 'Escolha o sistema, monte o guia e mande para a pessoa nova. Quanto mais o Cérebro sabe, melhor o guia.',
    },
    tasks: {
      title: 'Minhas tarefas',
      what: 'Em cima, a tarefa em que você está e onde parou. Embaixo, as outras em árvore: iniciativa, épico, feature.',
      todo: 'Comente direto no card, anote um pedido que chegou ou abra a árvore inteira em "Ver maior".',
    },
    team: {
      title: 'O time agora',
      what: 'Em que branch cada colega está mexendo, lido do Azure DevOps.',
      todo: 'Antes de testar em homologação, avise o time daqui, para ninguém subir por cima do seu teste.',
    },
    checkin: {
      title: 'Check-in com o Maestro',
      what: 'Uma conversa de um minuto: o que você fez e o que vem depois, escrevendo ou falando.',
      todo: 'O Maestro anota em cada tarefa. No horário dos Ajustes, ele lembra de registrar o dia.',
    },
    followUps: {
      title: 'Parado e prazos',
      what: 'As tarefas que esperam alguém (uma pessoa ou o card de outro time) e os pedidos com prazo perto ou passado.',
      todo: 'Copie a cobrança pronta ou avise quem pediu. Nada é enviado sozinho: o texto vai para a área de transferência.',
    },
    news: {
      title: 'Novidades',
      what: 'O que mudou desde o seu último "Visto": build quebrado, card que mudou no Azure, PR esperando você, Subida que entrou no ar. Com a IA ligada, ela diz por onde começar.',
      todo: 'Siga a ordem do "Comece por" e clique em "Visto" quando terminar de ler.',
    },
    myDay: {
      title: 'Meu dia',
      what: 'A daily pronta, as horas de hoje em cada tarefa e a sua semana em números, tudo a partir do que você fez no app.',
      todo: 'Copie a daily, lance as horas no card do Azure ou passe uma tarefa para um colega com o resumo.',
    },
    incidents: {
      title: 'Erros em produção',
      what: 'Os alarmes de produção que acabaram de disparar, com os erros do log e a Subida que pode ter causado. Só aparece quando há um.',
      todo: 'Crie o card de bug com um clique, ou deixe o Maestro criar e começar a investigação sozinho (Ajustes).',
    },
    services: {
      title: 'Serviços no Datadog',
      what: 'Cada serviço que o Datadog olha, com o pior estado dos monitores dele e os erros nos logs da última hora. Os que pedem atenção vêm primeiro. Só aparece com o Datadog conectado.',
      todo: 'Clique em "Ver erros no Datadog" para abrir os logs do serviço. Um monitor em alerta também aparece em "Erros em produção" e pode virar card de bug.',
    },
    awsCost: {
      title: 'Custo da AWS',
      what: 'Quanto cada sistema custou na AWS na última semana, comparado com a semana anterior, lido do Cost Explorer pela tag de custo dos recursos. Um aumento grande logo depois de uma Subida aparece em destaque e vira aviso.',
      todo: 'Defina a tag (AWS_CUSTO_TAG) e o quanto a mais vira aviso (AWS_CUSTO_ALERTA) em Ajustes › Avançado. Cada leitura custa US$ 0,01; o Maestro lê no máximo a cada 6 horas.',
    },
    timeline: {
      title: 'Linha do tempo',
      what: 'O dia ou a semana em raias coloridas por tipo: pipelines, Subidas, PRs, cards, pedidos e agentes. A linha do "agora" mostra onde você está.',
      todo: 'Clique num bloco para ver o detalhe. Use as setas para ir a outro dia ou semana.',
    },
    feed: {
      title: 'Fluxo ao vivo',
      what: 'Tudo o que acaba de acontecer, o mais novo primeiro: pipelines, pedidos, PRs, Subidas.',
      todo: 'Quando algo pede uma ação, o botão aparece na própria linha.',
    },
    health: {
      title: 'Saúde por repositório',
      what: 'Cada repositório em desenvolvimento, homologação e produção: verde, rodando, quebrado ou divergente.',
      todo: 'O que tem problema vem primeiro. Clique numa célula para ver o log ou levar um commit de volta para a dev.',
    },
    approvals: {
      title: 'Para aprovar',
      what: 'Tudo o que o Maestro faria lá fora e espera o seu ok: PR de correção, respostas a revisões, card novo ou mudado, comentário, post no Teams, pipeline de novo, PR de volta para a dev, a mensagem para quem pediu e a página da wiki. Nada disso acontece sozinho.',
      todo: 'No sino, aba "Para aprovar": veja o que cada um vai fazer e aprove ou recuse, um a um ou marcando vários. Em "Deixar rodar sozinho" você libera um tipo, se quiser; tudo vem desligado.',
    },
    wiki: {
      title: 'Wiki do sistema',
      what: 'Quando uma entrega chega em produção, a IA propõe como a página do sistema na wiki do Azure DevOps fica, a partir da página de hoje, do card e do que o Cérebro sabe.',
      todo: 'Confira o que muda, ajuste o texto e publique. Nada vai para a wiki sem você aprovar; a página anterior fica no histórico da wiki.',
    },
    homologGroup: {
      title: 'Teste no grupo do Teams',
      what: 'A funcionalidade em homologação foi postada no grupo de homologação do Teams, com o roteiro de teste em Excel e quem pediu. Quem testa responde lá, e a resposta aparece aqui sozinha.',
      todo: '"Aprovado" (ou 👍) libera para produção: o de acordo fica registrado com quem aprovou. "Falhou" volta a tarefa para você e vai como comentário no card. Para subir sem a aprovação, registre o de acordo com o motivo.',
    },
    forecasts: {
      title: 'Projetos',
      what: 'Quanto falta em cada projeto e se ele está no prazo, pelos cards e prazos de cada sistema.',
      todo: 'Clique num projeto para ver o card que pode atrasar.',
    },
    promotions: {
      title: 'Subidas',
      what: 'O caminho até a produção: as Subidas marcadas, o que está pronto para subir e o histórico.',
      todo: 'Agende uma Subida para a melhor hora. O Maestro respeita as janelas de congelamento.',
    },
    environments: {
      title: 'Ambientes',
      what: 'O que está em desenvolvimento, homologação e produção, lado a lado, e o que só existe num deles.',
      todo: 'Quando aparecer um commit fora do lugar, leve-o de volta para a dev.',
    },
    pipelines: {
      title: 'Pipelines',
      what: 'Uma pipeline por linha, agrupadas por projeto do Azure DevOps: a última execução de cada uma (de qualquer pessoa) e a etapa em que parou.',
      todo: 'Use "Pedem atenção" para ver as que falharam ou esperam aprovação. Clique numa linha para ver as etapas e rodar.',
    },
    agents: {
      title: 'Agentes',
      what: 'Os agentes de IA que trabalham com você, o que cada um deve e não deve fazer, e o modelo de cada um.',
      todo: 'Edite um agente ou o fluxo de um tipo de card para mudar como a IA trabalha.',
    },
    brain: {
      title: 'Cérebro',
      what: 'O que a IA sabe dos seus projetos: o que ela leu dos repositórios e o que você ensinou.',
      todo: 'Ensine algo novo ou corrija uma nota; os agentes leem daqui antes de trabalhar.',
    },
    costs: {
      title: 'Custos',
      what: 'Quanto a IA gastou, se o mês cabe no orçamento e em que trabalho, sistema e tarefa o dinheiro foi.',
      todo: 'Defina um orçamento para o sino avisar antes de passar. Se um trabalho gasta demais, troque o modelo do agente em Agentes.',
    },
    learning: {
      title: 'Qualidade',
      what: 'Onde o trabalho fica parado: quanto tempo as suas tarefas passaram em cada etapa (programando, esperando revisão, homologação, a próxima subida, outra pessoa) e qual foi o maior gargalo. Conta em horas úteis, a partir do que o Maestro já registra.',
      todo: 'Olhe o maior gargalo e a dica embaixo dele. Clique numa tarefa parada para destravar. Os bugs que voltaram e as regras da revisão ficam logo abaixo.',
    },
    rework: {
      title: 'Bugs que voltaram',
      what: 'Um bug que aparece num sistema que recebeu uma entrega há pouco (até 30 dias) é ligado à entrega mais parecida. Cards feitos que voltaram a andar contam como reabertos.',
      todo: 'Confirme se o bug veio daquela entrega ou diga que não. Confirmado, o Cérebro guarda a armadilha para quem mexer ali de novo. Sistema com muito retrabalho pede mais testes.',
    },
    lessons: {
      title: 'Regras que a revisão aprendeu',
      what: 'Comentários que se repetem nas revisões (da IA e dos revisores do time), como "faltou tratar nulo" ou "log sem contexto", viram sugestões de regra.',
      todo: 'Ajuste o texto e clique em "Virar regra do time". O Revisor de código passa a cobrar a regra e o Cérebro a guarda. "Deixar de cobrar" desfaz.',
    },
    connections: {
      title: 'Conexões',
      what: 'Onde o Maestro se liga ao Azure DevOps, à IA (o seu GitHub Copilot), à AWS, às pastas e ao calendário.',
      todo: 'Cada conexão diz o que ela liga no app. Sem nenhuma, o Maestro guarda tudo neste computador.',
    },
    databases: {
      title: 'Bancos de dados',
      what: 'Os bancos (MySQL, Aurora, MariaDB, PostgreSQL) que os agentes podem consultar para analisar pedidos e bugs. Sempre só leitura: o Maestro confere o SQL, abre uma transação só de leitura e corta por linhas e por tempo. A senha fica no cofre do Windows.',
      todo: 'Traga as conexões do DBeaver ou adicione à mão, clique em Testar e ligue "Agentes podem consultar" nos bancos que fizerem sentido. Produção pede uma confirmação a mais. Em "Consultas feitas" você vê o SQL de tudo o que foi consultado.',
    },
    functions: {
      title: 'O que eu vejo',
      what: 'Um lugar só para o que aparece no app: o seu papel (que monta a Sala), cada bloco da Sala com a ordem, as telas e funções que dá para esconder, e como a Sala se comporta. Uma tela desligada some do menu, da busca e do passeio.',
      todo: 'Escolha o seu papel e desligue o que você não usa. Nada é apagado: ao ligar de novo, volta como estava. "Mostrar tudo" desfaz tudo de uma vez.',
    },
    needsMe: {
      title: 'Agora e Precisa de mim',
      what: 'No alto da Sala, "Agora" mostra a coisa mais importante do momento, com o botão que resolve: o que espera você na caixa (aprovar, revisar PR, prazos, novidades, avisos), o próximo passo da sua tarefa e, conforme a hora, a daily ou registrar o dia. Embaixo, as próximas. O sino abre a caixa inteira.',
      todo: 'Aperte o botão do cartão: resolveu, aparece a próxima. "Depois" tira da frente só por hoje. A meta é chegar a "Nada esperando você agora".',
    },
    ready: {
      title: 'Antes da homologação',
      what: 'As tarefas abertas e o que falta na lista de pronto de cada uma (testes, revisão, roteiro). É a aba Qualidade de cada tarefa, vista de cima.',
      todo: 'Comece pela tarefa com mais itens faltando. Clique nela para abrir direto na aba Qualidade.',
    },
    dataAnalysis: {
      title: 'Analisar com o banco',
      what: 'O analista de dados lê a pergunta (o que o card ou o pedido do Teams diz), consulta os bancos liberados só lendo e, quando há, lê o código do sistema para entender as tabelas.',
      todo: 'Ajuste a pergunta, escolha os bancos e clique em Analisar. A resposta vem com as consultas usadas: copie e confira no DBeaver antes de responder a quem pediu.',
    },
    taskAgents: {
      title: 'Agentes da tarefa',
      what: 'Todos os agentes que trabalham nesta tarefa, um por linha, na ordem do fluxo: o nome, em que pé está, quanto já gastou e um botão. Abra a linha para ver o resultado ou pedir de novo. O CloudFormation e o analista de dados sobem para o alto quando o card fala de AWS ou de dados. O resultado de cada um fica guardado no computador; da análise no banco fica só a conclusão e o SQL, nunca o que o banco devolveu.',
      todo: 'Para tudo andar sozinho, use "Deixar os agentes fazerem". Se o app fechou no meio, a linha diz "Parou quando o app fechou": clique em Retomar. O que é do Automático (validar e corrigir um bug, o roteiro em homologação) volta sozinho, uma vez só.',
    },
    cloudCheck: {
      title: 'Conferir CloudFormation',
      what: 'O especialista em CloudFormation acha os modelos (CloudFormation e SAM) nos repositórios da tarefa, confere cada um no computador (as armadilhas do API Gateway), confere em que conta a conexão da AWS entra e faz um rascunho da subida (change set) que é apagado em seguida. Ele nunca cria, muda ou apaga recurso.',
      todo: 'Clique em Conferir antes de subir. Se souber, diga o nome da pilha e a região. Corrija o que ele apontar e confira de novo. Para o rascunho na AWS, a conexão da AWS precisa de cloudformation:ValidateTemplate, DescribeStacks, CreateChangeSet, DescribeChangeSet, DeleteChangeSet, DescribeEvents e DeleteStack (só para a pilha vazia em revisão que o rascunho cria).',
    },
    usage: {
      title: 'Quanto o Maestro consulta',
      what: 'Quantos pedidos o app faz a cada serviço (Azure DevOps, Microsoft 365, Datadog, AWS, GitHub), hora a hora. A situação vem do próprio serviço: quando ele diz que está perto do limite ou manda esperar, aparece aqui e no sino.',
      todo: 'Nada a fazer quando está tudo "Tranquilo". Perto do limite, o Maestro já confere menos vezes sozinho até passar. Na bateria, deixe ligado "Conferir menos vezes na bateria" para economizar.',
    },
    proof: {
      title: 'Pôr à prova',
      what: 'Mostra o que funciona no seu ambiente de verdade. "Conferir de verdade" faz uma leitura inofensiva em cada serviço conectado. O modo ensaio segura o que seria escrito lá fora (post no Teams, card, PR, pipeline, push, o rascunho do CloudFormation na AWS) e mostra o que iria. A conferência também cobre a voz do Polly, as skills dos agentes e o Maestro no VS Code. "Já rodou de verdade" lista cada função e se ela já deu certo neste computador.',
      todo: 'Clique em Conferir de verdade e resolva o que ficar vermelho. Ligue o ensaio dos serviços em que ainda não confia, use o app normalmente e veja em "O que o ensaio segurou". Quando estiver certo, desligue a chave daquele serviço.',
    },
  } satisfies Record<HelpTopicId, { title: string; what: string; todo: string }>,

  glossary: {
    title: 'Glossário do Maestro',
    intro: 'As palavras que o Maestro usa num sentido próprio. Cada coisa tem um nome só no app: o glossário é a regra.',
    search: 'Procurar uma palavra',
    noMatch: 'Nenhuma palavra com isso. Tente outro jeito de escrever.',
    /** O glossário é a regra: cada coisa tem um nome só no app. */
    avoid: (words: readonly string[]) => `No Maestro não se diz: ${words.map((word) => `"${word}"`).join(', ')}.`,
    count: (shown: number, total: number) => (shown === total ? `${total} palavras` : `${shown} de ${total} palavras`),
    terms: {
      subida: {
        term: 'Subida',
        meaning: 'A ida de um conjunto de tarefas para produção. Pode ser agora ou agendada; o Maestro monta a branch de release só com os commits dessas tarefas.',
        aliases: ['deploy', 'release', 'produção'],
        avoid: ['deploy', 'implantação'],
      },
      promocao: {
        term: 'Subir para homologação',
        meaning: 'Levar uma tarefa de um ambiente para o próximo antes da produção: de desenvolvimento para homologação, por pull request e pipeline. Para produção, é uma Subida.',
        aliases: ['promoção', 'promover', 'subir para homolog'],
        avoid: ['promoção', 'promover', 'promovida'],
      },
      homologacao: {
        term: 'Homologação',
        meaning: 'O ambiente de teste antes da produção, onde quem pediu confere a tarefa e dá o de acordo.',
        aliases: ['homolog', 'hml', 'teste'],
        avoid: ['homolog', 'hml'],
      },
      'aviso-de-homologacao': {
        term: 'Aviso de homologação',
        meaning: 'Um card no Azure que avisa o time que você está testando em homologação. Enquanto ele vale, ninguém sobe nada por cima.',
        aliases: ['travar homologação'],
      },
      congelamento: {
        term: 'Congelamento',
        meaning: 'Uma janela em que nada sobe para produção, como o fim do mês ou uma data crítica. Uma exceção fica registrada com o motivo.',
        aliases: ['freeze', 'janela'],
      },
      pipeline: {
        term: 'Pipeline',
        meaning: 'A automação do Azure DevOps que compila, testa e publica o código de um repositório.',
        aliases: ['build', 'esteira'],
        avoid: ['esteira'],
      },
      divergencia: {
        term: 'Divergência',
        meaning: 'Um commit que está num ambiente (homologação ou produção) e não está na dev. O Maestro avisa e oferece "Levar para a dev".',
        aliases: ['divergente', 'commit fora do lugar'],
      },
      entrega: {
        term: 'Entrega',
        meaning: 'Uma tarefa que chegou em produção (ou foi concluída sem Subida). "Entregas" no menu é onde ficam as Subidas, os ambientes e as pipelines.',
        aliases: ['entregue', 'entregas'],
      },
      card: {
        term: 'Card',
        meaning: 'Um item do Azure Boards: iniciativa, épico, feature, história, tarefa ou bug. Cada tarefa do Maestro segue o card dela.',
        aliases: ['work item', 'item'],
        avoid: ['work item', 'ticket'],
      },
      tarefa: {
        term: 'Tarefa',
        meaning: 'O seu trabalho no Maestro sobre um card: a branch, o onde parei, os agentes e a subida. Um pedido vira card, e o card vira tarefa quando você começa.',
        aliases: ['minhas tarefas', 'atividade'],
      },
      pedido: {
        term: 'Pedido',
        meaning: 'Algo que chegou por mensagem, Teams ou conversa e ainda não é card. A IA organiza e você cria o card com um clique.',
        aliases: ['pedido solto', 'demanda'],
        avoid: ['demanda', 'solicitação'],
      },
      'onde-parei': {
        term: 'Onde parei',
        meaning: 'Uma nota curta do ponto em que você deixou a tarefa, para voltar a ela sem precisar lembrar.',
      },
      'check-in': {
        term: 'Check-in',
        meaning: 'Uma conversa curta com o Maestro sobre o que você fez e o que vem depois. O que mudou vai para as tarefas.',
        aliases: ['registrar o dia'],
      },
      agente: {
        term: 'Agente',
        meaning: 'Uma IA com uma função só: organizar pedidos, revisar código, corrigir um build, escrever um roteiro de teste.',
        aliases: ['ia', 'robô'],
      },
      'fluxo-de-agentes': {
        term: 'Fluxo de agentes',
        meaning: 'A sequência de agentes que trabalha num tipo de card, como bug ou feature, com as paradas em que espera o seu ok.',
        aliases: ['fluxo'],
      },
      automatico: {
        term: 'Automático',
        meaning: 'O modo em que os agentes trabalham sozinhos e deixam tudo pronto em "Para aprovar". Nada é enviado sem você.',
        aliases: ['piloto automático'],
      },
      cerebro: {
        term: 'Cérebro',
        meaning: 'O que a IA sabe dos seus projetos: notas que ela monta lendo os repositórios e o que você ensina. Os agentes leem daqui.',
        aliases: ['memória', 'conhecimento'],
      },
    } satisfies Record<GlossaryTermId, { term: string; meaning: string; aliases?: readonly string[]; avoid?: readonly string[] }>,
  },

  /** O aviso do alto da Sala quando falta conectar o principal. */
  setup: {
    title: (names: string[]) => `Falta conectar ${names.join(' e ')}`,
    names: { azure: 'o Azure DevOps', ai: 'uma IA' } as Record<'azure' | 'ai', string>,
    why: {
      azure: 'Azure DevOps: traz seus cards, repositórios, pipelines e Subidas para a Sala.',
      ai: 'IA (o seu GitHub Copilot): deixa os agentes organizarem pedidos, revisarem e corrigirem para você aprovar.',
    } as Record<'azure' | 'ai', string>,
  },

  /** As telas vazias que ensinam: por que está vazio e o que fazer. */
  empty: {
    connect: {
      azure: 'Conecte o Azure DevOps',
      ai: 'Conecte uma IA',
      folders: 'Escolha as pastas dos repositórios',
      calendar: 'Conecte o calendário',
    } satisfies Record<EmptyNeed, string>,
    connectButton: 'Ir para Conexões',
    /** Por que cada bloco fica vazio quando falta a conexão dele: o que apareceria ali. */
    blocks: {
      tasks: 'Com ele, os seus cards aparecem aqui em árvore. Enquanto isso, anote os pedidos que chegam: eles viram tarefas neste computador.',
      timeline: 'Com ele, as pipelines, Subidas, PRs e prazos do dia aparecem aqui, cada um na sua raia.',
      feed: 'Com ele, cada pipeline que roda, cada PR que pede você e cada Subida aparece aqui na hora.',
      health: 'Com ele, cada repositório aparece aqui em desenvolvimento, homologação e produção.',
      approvals: 'Com ela, os agentes deixam aqui correções, respostas a revisões e cards prontos para o seu ok.',
      forecasts: 'Com ele, cada projeto aparece aqui com quanto falta e se está no prazo.',
      team: 'Com ele, você vê aqui em que branch cada colega está mexendo.',
    },
    /** Quando está tudo conectado e só não há nada: o que vai aparecer e como fazer aparecer. */
    quiet: {
      tasks: 'Nada mais na sua fila. Um pedido anotado acima, ou um card novo seu no Azure, aparece aqui.',
      timeline: 'Nada hoje ainda. Quando uma pipeline rodar ou uma Subida for marcada, aparece na raia dela.',
      feed: 'Nada novo nas últimas horas. Pipelines, PRs e pedidos aparecem aqui assim que acontecem.',
      health: 'Nenhum sistema com repositórios ainda. Escolha os repositórios de cada projeto em Conexões.',
      approvals: 'Nada esperando você. Quando um agente deixar algo pronto, aparece aqui.',
      forecasts: 'Nenhum projeto com tarefas ainda. Quando um card seu tiver prazo, o projeto dele aparece aqui.',
      releases: 'Nenhuma Subida marcada. Agende uma quando houver tarefa aprovada em homologação.',
      brain: 'O Cérebro ainda está vazio. Ensine a primeira nota, ou deixe o Maestro ler os repositórios dos seus projetos.',
    },
    scheduleRelease: 'Agendar Subida',
    capture: 'Novo pedido ou card',
    teach: 'Ensinar algo',
    toConnections: 'Escolher repositórios',
  },
};
