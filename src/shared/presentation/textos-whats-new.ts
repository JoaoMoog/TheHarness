import type { Route } from '../contracts/routes';
import type { VersionNews } from '../domain/help/whats-new';

/**
 * "Novidades desta versão" (`t.whatsNew`): as notas de versão do próprio
 * Maestro, escritas para quem usa. Cada versão ganha uma entrada aqui na mesma
 * mudança que a faz; cada item diz o que mudou em uma ou duas frases e, quando
 * há, onde clicar para ver. Depois de atualizar, a janela mostra as versões que
 * a pessoa ainda não viu.
 */

export interface NewsItem {
  title: string;
  text: string;
  /** Onde ver: uma tela do app, o glossário ou um modal (o Plano da semana e o Primeiro dia não têm tela). */
  go?: { label: string; to: Route | 'glossary' | 'chat' | { modal: 'week-plan' | 'first-day' | 'code-sessions' } };
}

export const RELEASE_NOTES: readonly VersionNews<NewsItem>[] = [
  {
    version: '0.128.0',
    items: [
      {
        title: 'Telas mais limpas, nada a menos',
        text: 'O mesmo jeito do "Agora" no resto do app: na tela fica uma linha com o que importa, e o detalhe abre num modal com os botões. A frase de baixo de cada título foi para o "?", o pé do menu diz só "Tudo conectado" quando está tudo bem, e o alto do Dashboard guarda só "Mais ações" (O que eu vejo e "Voltar para uma coisa por vez" moram lá).',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Dashboard: a semana à vista, o mês no modal',
        text: '"O que sobe" mostra a semana; "Ver o mês" abre o calendário inteiro. As pipelines que quebraram não têm mais bloco: o indicador abre a lista.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Tarefas e a tarefa aberta mais curtas',
        text: 'Uma linha por tarefa, com o próximo passo no fim. No painel da tarefa, os commits abrem num modal e Editor, Comentar e Excluir ficam em "Mais". Na tarefa aberta, os avisos (senha no código, de onde veio o bug, arquivo que quebra muito) viram linhas de "Avisos da tarefa".',
        go: { label: 'Abrir Tarefas', to: { screen: 'tasks' } },
      },
      {
        title: 'Gestão de release, Agentes, Cérebro, Custos e Qualidade',
        text: 'O quadro das subidas usa a largura toda e o caminho do card abre no modal; as partes que quase não se usa estão em "Mais". Os agentes parados viram uma fileira, cada fluxo é uma linha e o limite de vagas abre pelo selo. No Cérebro, uma linha por nota. Em Custos, "Para onde vai" tem abas e o aviso do orçamento abre pelo número. Em Qualidade, o painel vazio virou uma linha.',
        go: { label: 'Abrir a Gestão de release', to: { screen: 'schedule' } },
      },
      {
        title: 'Conexões e Ajustes mostram a resposta',
        text: 'Em Conexões, os bancos são ladrilhos (o usuário que pode escrever continua avisado no ladrilho), cada sistema é uma linha, e "Quanto o Maestro consulta" e "Pôr à prova" abrem em modal. Em Ajustes, "O que é pronto", "Subidas para produção", "Receitas" e "IA local" mostram a resposta atual numa linha; mudar abre o modal.',
        go: { label: 'Abrir Conexões', to: { screen: 'connections' } },
      },
    ],
  },
  {
    version: '0.127.0',
    items: [
      {
        title: 'O "Agora" ficou curto',
        text: 'No Dashboard, uma linha por coisa: os erros em produção numa só, a mais importante maior e as próximas embaixo, sem botões espalhados. Um clique em qualquer linha, ou em "Ver detalhes", abre o modal com tudo e os botões que resolvem.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
    ],
  },
  {
    version: '0.126.0',
    items: [
      {
        title: 'O que sobe virou o calendário do mês',
        text: 'No Dashboard, o mês inteiro de segunda a domingo, com as subidas, as emergenciais, as entradas em homologação, os avisos e os dias de produção fechada. As setas mostram o mês de antes e o de depois; um clique no dia abre o quadro das subidas.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
    ],
  },
  {
    version: '0.125.0',
    items: [
      {
        title: 'O filtro do alto é por sistema',
        text: 'Marque um ou mais sistemas (ou "Só este") e o app inteiro mostra só o que é deles: os cards do board de cada um, o código, as pipelines, as Subidas e os serviços no Datadog. "Meus boards" virou isso.',
      },
      {
        title: 'Serviços no Datadog por sistema',
        text: 'Em Conexões, cada sistema diz os serviços dele no Datadog. Vazio, valem os nomes dos repositórios.',
        go: { label: 'Ver os sistemas', to: { screen: 'connections' } },
      },
    ],
  },
  {
    version: '0.124.0',
    items: [
      {
        title: 'Dashboard com o que importa, de uma olhada',
        text: 'Oito números no alto, na ordem de importância: o que espera você, erros em produção (e se a última subida piorou), o que sobe e o que falta, homologação, pipelines falhando, tarefas paradas e branches sem uso. Embaixo, a próxima subida, a homologação, o time com quem está travado primeiro, as pipelines que quebraram e as suas tarefas paradas.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'O custo da AWS saiu do Dashboard',
        text: 'Fica em Inteligência › Custos, por sistema. O Dashboard mostra só o que pede ação.',
        go: { label: 'Abrir Custos', to: { screen: 'costs' } },
      },
    ],
  },
  {
    version: '0.123.0',
    items: [
      {
        title: 'A Sala de controle agora se chama Dashboard',
        text: 'Mesmo lugar, mesmo conteúdo, nome novo: no menu, no título, na ajuda, no passeio e no glossário.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
    ],
  },
  {
    version: '0.122.2',
    items: [
      {
        title: 'O Dashboard cabe com a conversa aberta',
        text: 'Com a conversa com o Maestro aberta ao lado, o Dashboard se arruma pelo espaço que sobra: menos colunas e indicadores em duas linhas, em vez de espremer o "Agora".',
        go: { label: 'Ver o Dashboard', to: { screen: 'control' } },
      },
    ],
  },
  {
    version: '0.122.1',
    items: [
      {
        title: 'A resposta que destrava a tarefa também fica na memória',
        text: 'Em "Antes de começar", escreva o que responderam antes de "Pode começar". O Maestro guarda isso no Cérebro (se valer para o futuro) e anota no histórico da tarefa.',
        go: { label: 'Ver o Cérebro', to: { screen: 'brain' } },
      },
    ],
  },
  {
    version: '0.122.0',
    items: [
      {
        title: 'O Cérebro virou só a memória do Maestro',
        text: 'O mapa saiu. O Cérebro agora é uma lista do que o Maestro sabe: o que espera você conferir, o que ele aprendeu na semana (com Desfazer), todas as notas e o que ele leu dos repositórios.',
        go: { label: 'Ver o Cérebro', to: { screen: 'brain' } },
      },
      {
        title: 'O que você conta na conversa fica guardado',
        text: 'Conte ao Maestro como as coisas funcionam ("lembra que o Pagamentos manda as baixas para o SAP") e ele guarda, depois de conferir que não é segredo, dado pessoal nem coisa do dia. A resposta mostra o que ficou, com "Esquecer". As suas respostas às perguntas dos agentes nas tarefas já viravam nota.',
        go: { label: 'Abrir a conversa', to: 'chat' },
      },
      {
        title: 'O que se aprende num sistema vale no sistema ligado a ele',
        text: 'Uma nota do Pagamentos que fala do SAP agora vai junto também com as tarefas do SAP. Os agentes leem a memória antes de trabalhar em qualquer tarefa.',
      },
    ],
  },
  {
    version: '0.121.0',
    items: [
      {
        title: 'Compartilhe a sua configuração com o time',
        text: 'Em Ajustes › Compartilhar, "Exportar configuração" salva num arquivo o seu jeito de trabalhar: projetos, boards, repositórios e branches, agentes, Dashboard e o resto. Quem recebe clica em "Aplicar configuração" (também nos Primeiros passos) e o Maestro fica igual. Os projetos que faltam já vêm marcados ao entrar no Azure. Logins e tokens nunca vão.',
        go: { label: 'Ver em Ajustes', to: { screen: 'settings' } },
      },
    ],
  },
  {
    version: '0.120.0',
    items: [
      {
        title: '"+ Subir": primeiro o repositório, depois a branch',
        text: 'Escolha o repositório e a branch vem da lista dele, no Azure. Escolhida a branch, o Maestro acha a tarefa e o card ligados a ela e sobe com as conferências; sem card, roda só a pipeline e oferece criar o card.',
        go: { label: 'Abrir a Gestão de release', to: { screen: 'schedule' } },
      },
      {
        title: 'O quadro mostra as tarefas',
        text: 'Na Gestão de release, cada coluna mostra a tarefa ou o card, não o nome da branch. Ao clicar, o lado mostra do que se trata: a descrição, o que muda e os critérios de pronto.',
        go: { label: 'Abrir a Gestão de release', to: { screen: 'schedule' } },
      },
    ],
  },
  {
    version: '0.119.1',
    items: [
      {
        title: 'Indicadores com o nome inteiro',
        text: 'No notebook, o nome de um indicador que não cabe numa linha passa para a segunda, em vez de ficar cortado. Os números continuam alinhados.',
        go: { label: 'Ver o Dashboard', to: { screen: 'control' } },
      },
    ],
  },
  {
    version: '0.119.0',
    items: [
      {
        title: 'O Dashboard ficou arrumado e fixo',
        text: 'Cada cartão tem o seu lugar. No monitor grande são três colunas: ambientes e próximas subidas, o "Agora" e o time. No notebook o time fica embaixo das subidas. Mover os cartões à mão saiu; aumentar e diminuir pelo canto continua.',
        go: { label: 'Ver o Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Serviços no Datadog virou um número',
        text: 'No alto do Dashboard, ao lado dos outros indicadores: quantos serviços pedem atenção e quantos estão em alerta. Um clique abre a lista inteira.',
        go: { label: 'Ver o Dashboard', to: { screen: 'control' } },
      },
    ],
  },
  {
    version: '0.118.0',
    items: [
      {
        title: 'Filtrar e agrupar por Iniciativa e Épico',
        text: 'Em Tarefas, o botão "Iniciativa / Épico" mostra só o que está dentro das que você marcar, nas suas tarefas e em "Todo o board". Em lista, "Agrupar" junta tudo por Iniciativa ou por Épico.',
        go: { label: 'Ver Tarefas', to: { screen: 'tasks' } },
      },
    ],
  },
  {
    version: '0.117.1',
    items: [
      {
        title: 'O Cérebro abre com "Meus boards" escolhido',
        text: 'Com um board escolhido no cabeçalho, o Cérebro ficava todo branco. Agora ele abre com as notas dos sistemas do seu board. E se alguma tela der erro, aparece um aviso no lugar dela, com "Tentar de novo", em vez de a tela ficar branca.',
        go: { label: 'Ver o Cérebro', to: { screen: 'brain' } },
      },
    ],
  },
  {
    version: '0.116.0',
    items: [
      {
        title: 'Gestão de release: tudo o que sobe numa tela',
        text: 'Subidas, Entregas e Ambientes viraram um lugar só no menu. No alto, a linha vermelha diz o que ainda não pode ir para produção; embaixo, quatro colunas de bater o olho: Entrando, Homologando, Pronto e Vai subir. Clique num card para ver o caminho dele (card, branch, PR, pipeline, ambiente) e o próximo passo.',
        go: { label: 'Abrir a Gestão de release', to: { screen: 'schedule' } },
      },
      {
        title: '"+ Subir": branch, pipeline e etapas',
        text: 'Escolha para onde, a branch (da tarefa ou qualquer outra), a pipeline e as etapas que rodam. Homologação já vem até a etapa de homologação e sobe na hora, sem horário. Produção sobe das 18 h em diante; antes disso a Subida fica marcada como emergencial e pede o motivo.',
        go: { label: 'Abrir a Gestão de release', to: { screen: 'schedule' } },
      },
      {
        title: 'Só sobe o que deve',
        text: 'Ao montar a Subida, o Maestro confere cada commit: merge vindo de homologação, card que não está na Subida ou tarefa sem de acordo seguram a Subida até você ver e aceitar com um motivo.',
      },
      {
        title: 'Pipelines ficou separado',
        text: 'O lugar Pipelines continua no menu, com a última execução de cada uma. As bibliotecas, os ambientes de teste por PR, o histórico e as branches mortas estão nas partes da Gestão de release.',
        go: { label: 'Ver Pipelines', to: { screen: 'pipelines' } },
      },
    ],
  },
  {
    version: '0.115.0',
    items: [
      {
        title: 'O Dashboard virou o painel dos ambientes',
        text: 'Logo abaixo dos indicadores, os três ambientes: quantas tarefas estão em desenvolvimento, homologação e produção, o que está subindo e o que parou. Ao lado, as próximas subidas da semana num calendário. Um clique leva às Subidas.',
        go: { label: 'Ver o Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'O time numa linha por pessoa',
        text: 'No Dashboard, cada pessoa do time numa linha só, com o que está fazendo agora. Um clique mostra tudo da pessoa; "Ver o time todo" abre as frentes e as branches num modal.',
        go: { label: 'Ver o Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Minhas tarefas mora na tela Tarefas',
        text: 'A lista saiu do Dashboard: as tarefas ficam na tela Tarefas, agora com o botão do próximo passo em cada linha (Começar, Criar card, Subir). A tarefa de agora continua em "Voltar para uma coisa por vez".',
        go: { label: 'Ver Tarefas', to: { screen: 'tasks' } },
      },
    ],
  },
  {
    version: '0.114.0',
    items: [
      {
        title: 'Enfeites: Natal e Agentes',
        text: 'Em Ajustes, escolha um enfeite. O Natal põe neve caindo por baixo das telas, luzinhas no alto, gorro no Maestro e veste o sino, o Anotar e o Aprovar (que solta flocos). No Agentes, de vez em quando um agente atravessa o pé da tela, e às vezes dois saem no tapa. Nada muda de lugar.',
        go: { label: 'Escolher o enfeite', to: { screen: 'settings' } },
      },
    ],
  },
  {
    version: '0.113.0',
    items: [
      {
        title: 'O board inteiro na árvore de Tarefas',
        text: 'Embaixo dos Épicos agora vêm as Features e, embaixo delas, as User Stories e os Bugs, de qualquer pessoa e de todas as colunas. O que não tem tarefa sua começa recolhido: abra para ver o nível de baixo.',
        go: { label: 'Ver Tarefas', to: { screen: 'tasks' } },
      },
    ],
  },
  {
    version: '0.112.0',
    items: [
      {
        title: 'Todo o board em Tarefas',
        text: 'Em Tarefas, o lugar "Todo o board" mostra os cards de todo mundo: filtre por vários estados do Azure de uma vez, por pessoa, pelos sem responsável e pelo ano. Escolha um ou vários cards e ponha um responsável; só vai ao Azure depois do "Confirmar".',
        go: { label: 'Ver Tarefas', to: { screen: 'tasks' } },
      },
      {
        title: 'Cada linha com a cor do tipo',
        text: 'Na árvore das tarefas, a linha da Iniciativa ganha um tom roxo, a do Épico o tom do Épico, a da Feature o dela, e assim por diante: fica mais fácil ver onde cada coisa está.',
        go: { label: 'Ver Tarefas', to: { screen: 'tasks' } },
      },
    ],
  },
  {
    version: '0.111.0',
    items: [
      {
        title: 'Todas as Iniciativas e Épicos do board',
        text: 'A árvore de Tarefas traz todas as Iniciativas e Épicos do board, de todas as colunas (Backlog até Done), mesmo sem tarefa sua dentro. Cada um mostra a coluna em que está; os prontos ficam no fim.',
        go: { label: 'Ver Tarefas', to: { screen: 'tasks' } },
      },
    ],
  },
  {
    version: '0.110.0',
    items: [
      {
        title: 'O Dashboard numa tela só',
        text: 'Na tela larga, o Dashboard inteiro cabe sem rolar a página: indicadores no alto e, embaixo, as tarefas, o "Agora" e o resto em colunas que rolam por dentro. As ações ficam na linha do título.',
        go: { label: 'Ver o Dashboard', to: { screen: 'control' } },
      },
    ],
  },
  {
    version: '0.109.0',
    items: [
      {
        title: 'Dashboard com indicadores',
        text: 'No alto do Dashboard, seis números grandes: tarefas, o que espera você, erros em produção, pipelines, homologação e a próxima subida. Cada um abre o detalhe. Saíram a frase do dia e a faixa das Subidas.',
        go: { label: 'Ver o Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Tarefas em lugares',
        text: 'Board, pedidos sem card, sessões do VS Code e trabalho sem card viraram indicadores no alto de Tarefas. Um clique mostra só aquele lugar, sem o scroll gigante.',
        go: { label: 'Ver Tarefas', to: { screen: 'tasks' } },
      },
      {
        title: 'Sem a Saúde por repositório',
        text: 'O bloco saiu do Dashboard. Pipelines falhando aparecem no indicador; os serviços do Datadog continuam no bloco deles.',
      },
    ],
  },
  {
    version: '0.108.0',
    items: [
      {
        title: 'E-mail que te marca vira pedido',
        text: 'O login do Microsoft 365 agora lê o Outlook: o e-mail que te cita com @, ou é só para você, entra em Tarefas ao lado dos do Teams, com o link para abrir. Agradecimento, robô e comunicado para todos ficam de fora; o X desconsidera.',
        go: { label: 'Ver Tarefas', to: { screen: 'tasks' } },
      },
      {
        title: 'Só leitura',
        text: 'O Maestro não responde, não move nem marca e-mail como lido. O card no Azure só sai com o seu ok. A TI precisa dar a permissão Mail.Read ao aplicativo.',
        go: { label: 'Ver a conexão', to: { screen: 'connections' } },
      },
    ],
  },
  {
    version: '0.107.0',
    items: [
      {
        title: 'Clique numa subida do quadro',
        text: 'Cada subida do quadro abre um resumo: o card, o caminho até produção, o que mudou e onde ela está agora.',
        go: { label: 'Ver o quadro', to: { screen: 'promotions' } },
      },
      {
        title: 'Onde está, conferido no git',
        text: '"Conferir onde está" busca as branches e diz se o trabalho já está na homologação e em produção. Só lê; no quadro aparece "Já está em produção".',
      },
      {
        title: 'Branches mortas',
        text: 'No fim de Subidas, "Procurar branches mortas" lista as que já foram para produção ou estão paradas há mais de 60 dias. Apagar vira um pedido em "Para aprovar".',
        go: { label: 'Procurar', to: { screen: 'promotions' } },
      },
    ],
  },
  {
    version: '0.106.0',
    items: [
      {
        title: 'Meus boards, no alto da tela',
        text: 'Marque em quais boards do projeto dos cards você trabalha. Tarefas, card novo, time, pipelines e Subidas passam a mostrar só o que é deles. "Todos" volta a mostrar tudo.',
      },
    ],
  },
  {
    version: '0.105.0',
    items: [
      {
        title: 'Agendar subidas no menu',
        text: 'Um lugar só para marcar subidas, logo abaixo de Tarefas. Escolha homologação ou produção, o que sobe e um horário da semana.',
        go: { label: 'Agendar uma subida', to: { screen: 'schedule' } },
      },
      {
        title: 'Cada horário diz se dá',
        text: 'Verde dá, amarelo dá com atenção, vermelho já tem alguém (um aviso de homologação do time ou outra subida perto) e cinza está fechado. Clique para ver o motivo; "Agendar" abre o modal de sempre já com a hora.',
      },
    ],
  },
  {
    version: '0.104.0',
    items: [
      {
        title: 'Sessões do VS Code mais curtas',
        text: 'Cada sessão mostra como título o que você pediu ao Copilot, limpo, e uma linha com ícones (quando, pedidos, repositório, commits). "Parece o pedido de..." só aparece quando o assunto bate de verdade.',
        go: { label: 'Ver as sessões', to: { modal: 'code-sessions' } },
      },
    ],
  },
  {
    version: '0.103.0',
    items: [
      {
        title: 'Cada bloco do Dashboard do tamanho que você quiser',
        text: 'Arraste o canto de baixo, à direita, de qualquer bloco (o Agora, a Saúde, a esteira, a coluna da esquerda) para aumentar ou diminuir. O app lembra. Dois cliques no canto, ou o botão de voltar ao lado dele, devolvem o tamanho de sempre.',
        go: { label: 'Ver o Dashboard', to: { screen: 'control' } },
      },
    ],
  },
  {
    version: '0.102.1',
    items: [
      {
        title: 'Erros do Datadog dizem a fila e a função',
        text: 'O nome do monitor vem com os valores do grupo que disparou ({{queuename.name}} vira a fila de verdade). Cada fila em alerta é um erro próprio, e o nome cabe em até duas linhas.',
      },
    ],
  },
  {
    version: '0.102.0',
    items: [
      {
        title: 'Pedido do Teams só de conversa individual',
        text: 'Grupos ficam de fora (menos o de homologação, que traz as respostas de teste). Mensagem curta sem dizer o trabalho ("viu?", "e aí?") também não entra.',
      },
      {
        title: 'Pedidos soltos em páginas, com o X para desconsiderar',
        text: 'Em Tarefas e Minhas tarefas, 5 por página. O X tira o pedido da lista sem criar nada; Recusar em "Para aprovar" faz o mesmo.',
        go: { label: 'Ver as tarefas', to: { screen: 'tasks' } },
      },
    ],
  },
  {
    version: '0.101.0',
    items: [
      {
        title: 'Subidas numa faixa só',
        text: 'Logo abaixo da esteira, no Dashboard: quantas estão em teste, quantas têm de acordo, a próxima Subida e os choques. Um clique abre o calendário da semana e o caminho até produção, do time todo.',
        go: { label: 'Ver as subidas', to: { screen: 'promotions' } },
      },
      {
        title: 'Homologação sem quebrar a dos outros',
        text: 'O "Subir para homologação" ensaia a junção neste computador (a homologação de agora + a sua branch, build e testes) e tem a opção "Entrar na fila": um por vez em cada repositório, e choque ou teste quebrado volta para você sem abrir nada.',
      },
      {
        title: 'Os testes pegam defeitos?',
        text: 'Um botão planta pequenos defeitos nas linhas que a tarefa mudou e mostra quantos os testes pegaram. Na Subida, o aviso "testada junto com" mostra o que passou no teste ao lado de algo que não vai subir.',
      },
      {
        title: 'Dois modelos de IA',
        text: 'Em Agentes › Modelos de IA: um para código (de fábrica, Copilot Fusion High) e um para o resto (de fábrica, Claude Haiku 5.5). Dá para trocar os dois.',
        go: { label: 'Ver os agentes', to: { screen: 'agents' } },
      },
    ],
  },
  {
    version: '0.100.0',
    items: [
      {
        title: 'Esteira de várias tarefas',
        text: 'Em Tarefas, toque em "Várias", marque as tarefas e mande para a esteira. Cada uma parte de produção num lugar separado e os agentes planejam e escrevem o código juntas, com o Copilot Fusion High (dá para trocar o modelo).',
        go: { label: 'Ver as tarefas', to: { screen: 'tasks' } },
      },
      {
        title: 'Você vê onde cada uma parou',
        text: 'Uma linha por tarefa, com a equipe de mascotes em seis paradas: planejar, código, enviar, pipeline, teste na dev e homologação. A mão levantada mostra quando é com você.',
      },
      {
        title: 'Nada sai sem o seu ok',
        text: 'Pronto o código, o Maestro já escolhe a pipeline (você troca) e espera o seu ok para enviar e rodar até a dev. Depois abre a dev, confere pelos critérios do card e chama você para levar à homologação.',
      },
    ],
  },
  {
    version: '0.99.0',
    items: [
      {
        title: 'Conexões em cartões pequenos',
        text: 'Cada conexão virou um cartão com uma bolinha de como está e uma linha só. Um clique abre o resto (entrar, testar, sair) num modal.',
        go: { label: 'Ver as conexões', to: { screen: 'connections' } },
      },
      {
        title: 'Menos coisa em cada tela',
        text: 'Agentes tem duas abas (Agora e Equipe). Em Tarefas, os filtros ficam numa linha e os botões no "Mais". Custos mostra um gráfico só e a AWS recolhida. Os blocos de Qualidade recolhem com o número no título.',
      },
      {
        title: 'Ajustes e tarefa mais curtos',
        text: 'O que quase ninguém muda nos Ajustes foi para "Mais opções" em cada grupo. Na tarefa, o estado no Azure e a revisão ocupam uma linha cada; os filhos e o resumo da revisão abrem num clique.',
      },
    ],
  },
  {
    version: '0.98.0',
    items: [
      {
        title: 'A tarefa ficou mais enxuta',
        text: 'Eram cinco abas, agora são três: Resumo, Agentes e qualidade, e Detalhes (com o custo e o histórico dentro). Esperando alguém, Começar hotfix e Excluir tarefa foram para o "Mais", no alto.',
        go: { label: 'Ver as tarefas', to: { screen: 'tasks' } },
      },
      {
        title: 'A equipe fica à vista',
        text: 'Os mascotes dos agentes ficam ao lado das abas da tarefa, em qualquer aba. Parados, esperam a vez; trabalhando, se mexem, e o da vez fala em cima das abas. Um clique neles abre os agentes.',
      },
    ],
  },
  {
    version: '0.97.0',
    items: [
      {
        title: 'Os agentes ganharam cara e nome',
        text: 'Cada agente agora é um mascote: Lia lê o código, Teco reproduz o bug, Zeca corrige, Olga revisa, Bia escreve o roteiro de teste, Nuvi confere a AWS... e o Maestro rege a conversa, com o Maestrinho ajudando a ler.',
        go: { label: 'Conhecer a equipe', to: { screen: 'agents' } },
      },
      {
        title: 'Os agentes trabalham embaixo do card',
        text: 'Depois de "Fazer agora" e "Começar com o agente", a equipe aparece embaixo do próprio card, no Dashboard, na tela Tarefas e no Resumo da tarefa. O da vez pula e diz num balão o que está fazendo; dá para parar ou dar o "Pode seguir" dali mesmo.',
      },
    ],
  },
  {
    version: '0.96.0',
    items: [
      {
        title: 'O card ganhou um piloto',
        text: 'Na tarefa, uma faixa diz a próxima etapa do card e o que já está pronto para ela ("Pronto: abrir o PR", com o revisor que conhece o código). Um botão abre o VS Code com o resumo do card copiado para o Copilot. Nada sai sem o seu ok.',
        go: { label: 'Ver as tarefas', to: { screen: 'tasks' } },
      },
      {
        title: 'O Teams conversa com o card',
        text: 'Recado novo sobre um card vira comentário e critério; a resposta da pendência destrava a tarefa, e quem some há um dia ganha uma cobrança escrita. Quem pediu confirma depois da produção: deu certo fecha o card, não deu volta como pedido.',
      },
      {
        title: 'Homologação reprovada já volta com o conserto',
        text: 'O Maestro lê o que falhou, explica, monta o plano e propõe a tarefa "Corrigir homologação" dentro do card. PR parado há um dia ganha lembrete ao revisor.',
      },
      {
        title: 'Aprovar pelo Teams e rascunho que aprende',
        text: 'No sino, ligue "Aprovar pelo Teams": o resumo do que espera o seu ok chega numa conversa e você responde "aprovar 1 3" do celular, com o Maestro aberto no computador. O rascunho de card aprende o tipo e o lugar que você costuma corrigir.',
      },
    ],
  },
  {
    version: '0.95.0',
    items: [
      {
        title: 'Correção vai para o RTB',
        text: 'Bug, correção e coisa temporária vão para baixo do Épico de RTB: o Maestro reaproveita a Feature de RTB do mesmo assunto ou propõe uma nova ("RTB: ..."), com a validação e a homologação dentro. Trabalho grande ganha Épico ou Iniciativa nova.',
      },
      {
        title: '"Como vai ficar no board" no Criar card',
        text: 'Antes de criar, o modal desenha a árvore inteira: a Iniciativa, o Épico e a Feature que já existem, com o número, e os cards novos tracejados com o selo "Novo".',
      },
      {
        title: 'Reorganizar acha RTB repetido',
        text: 'Quando dois cards seus de RTB falam da mesma coisa, o Reorganizar pergunta se fecha um e segue no outro. Nada muda sem o seu ok.',
      },
    ],
  },
  {
    version: '0.94.0',
    items: [
      {
        title: '"Onde fica este card?" com o lugar já sugerido',
        text: 'No Criar card, o tamanho do trabalho fica em quatro botões (Iniciativa, Épico, Feature, História) e o melhor lugar aparece com a trilha inteira: um clique em "Fica aqui". Abaixo, dois parecidos e o card de cima novo, quando falta.',
      },
      {
        title: 'Procurar outro lugar em colunas',
        text: 'Quando a sugestão não serve, "Procurar outro lugar" abre Iniciativas, Épicos e Features lado a lado: clique para descer. A busca pelo número ou nome também procura no Azure.',
      },
    ],
  },
  {
    version: '0.93.0',
    items: [
      {
        title: 'Anexos no pedido e no card',
        text: 'Ao anotar um pedido, use o clipe, cole ou arraste arquivos: PDF, planilha, documento, log, zip e prints. Eles ficam com o pedido e, no "Criar", vão anexados ao card com o nome original. Pedidos do Teams trazem também os arquivos anexados na conversa; se o Maestro não puder baixar algum, o card leva o link.',
      },
    ],
  },
  {
    version: '0.92.0',
    items: [
      {
        title: '"Oi, tudo bem?" do Teams não vira pedido',
        text: 'Saudação, agradecimento e "pode falar?" ficam de fora antes mesmo da IA ler, e não aparecem em Minhas tarefas nem em Para aprovar. O pedido que vem depois, em outra mensagem, entra normalmente. O que já tinha entrado assim sai sozinho.',
      },
    ],
  },
  {
    version: '0.91.0',
    items: [
      {
        title: 'O "Fica dentro de" acha todos os cards de cima',
        text: 'Antes vinham só os 60 mexidos por último da área do time. Agora vêm as Iniciativas e os Épicos do projeto todo, os pais de cada um e até 500 cards da área; e a busca, pelo número ou nome, procura também no Azure.',
      },
      {
        title: 'A IA escolhe o nível pelo tamanho do trabalho',
        text: 'Projeto grande demais vira Iniciativa, projeto grande vira Épico, um pouco menor Feature, e o resto User Story ou Bug. Quando falta um card de cima, ela propõe os que faltam (marcados "Novo"), e nada vai para o Azure antes do "Criar".',
      },
    ],
  },
  {
    version: '0.90.0',
    items: [
      {
        title: 'O agente procura antes de você criar o card',
        text: 'No "Criar card", o agente olha o board (já existe algo parecido?), os pedidos repetidos, o código, o banco (só leitura), os logs de produção e quanto as parecidas levaram. Você marca o que vai no card, comenta no card que já existe ou junta os pedidos.',
      },
      {
        title: 'Card completo: quem pediu, prazo, tarefas e perguntas',
        text: 'O rascunho já vem com prioridade, quem pediu, prazo, as tarefas de dentro (com Script H/N e pedido ao SRE quando precisa) e até 3 perguntas do que faltou, com respostas para clicar.',
      },
      {
        title: 'Rascunhos prontos em "Para aprovar"',
        text: 'Pedidos do Teams (com os prints), sessões grandes do VS Code e reuniões com transcrição viram rascunhos de card. Aprove em lote ou abra para mexer. O card em dia também chega lá: "O que foi feito" e "Como está" novos quando o caminho anda.',
      },
    ],
  },
  {
    version: '0.89.0',
    items: [
      {
        title: 'Card da sessão no sistema certo',
        text: 'O "Criar card" de uma sessão do VS Code escolhe o sistema pelo repositório onde ela mexeu e mostra o porquê. Trocar o sistema refaz o card para o board dele. O "Fica dentro de" filtra por Iniciativa ou Épico e busca por número ou nome.',
        go: { label: 'Ver as sessões', to: { modal: 'code-sessions' } },
      },
    ],
  },
  {
    version: '0.88.0',
    items: [
      {
        title: 'Pedidos das sessões fáceis de ler',
        text: 'Nas sessões do VS Code, "O que você pediu" mostra só o texto que você escreveu, com as quebras de linha certas. Anexos, lembretes e código colado ficam de fora.',
        go: { label: 'Ver as sessões', to: { modal: 'code-sessions' } },
      },
    ],
  },
  {
    version: '0.87.0',
    items: [
      {
        title: 'Caminho do card',
        text: 'Na tarefa, "Caminho do card" mostra em ícones onde o card está: código, PR, pipeline, homologação, Subida, produção, horas e fechado. Um ponto amarelo diz o que falta ligar, com o botão que resolve. "Mostrar no Azure" liga a branch, os commits, as pipelines e os PRs na parte Desenvolvimento do card, com a sua aprovação.',
        go: { label: 'Ver as tarefas', to: { screen: 'tasks' } },
      },
      {
        title: 'Pipeline e PR de fora ligados ao card',
        text: 'A pipeline que você roda direto no Azure aparece com o card dela (pela branch ou pelo número do card). Quando não dá para saber, a linha pergunta "De qual card?". Branch e PR seus sem card aparecem em "Isso é de qual card?", em Minhas tarefas. Em Rodar, o card já vem escolhido.',
        go: { label: 'Ver as pipelines', to: { screen: 'pipelines' } },
      },
      {
        title: 'Do pacote até produção',
        text: 'No passo a passo da Subida, o número do pacote H/N e do chamado do SRE fica no passo e vira comentário no card. Depois da Subida, o Maestro confere produção por 24 horas e, sem erro novo, propõe o comentário no card. "Fechar o card" junta resumo, concluir, ligações e aviso a quem pediu num lote só, para aprovar.',
      },
    ],
  },
  {
    version: '0.86.0',
    items: [
      {
        title: 'Iniciativa, Épico e Feature abrem no Maestro',
        text: 'Em Minhas tarefas, clicar num card de cima abre uma janela com o que ele é e faz (a descrição e o que precisa ter para terminar), com quem está, a sprint, o estado e os filhos. Um filho abre na mesma janela; nada leva mais ao Azure sem você pedir.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Dashboard sem buraco',
        text: 'Saíram os blocos Projetos e Meu dia (daily pronta, horas no card, passar o bastão e minha semana). O "Agora" foi para o lado das tarefas, em vez de ficar sozinho lá embaixo.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
    ],
  },
  {
    version: '0.85.0',
    items: [
      {
        title: 'Resolver com o agente',
        text: 'Numa correção pontual, "Resolver com o agente" pergunta de qual branch partir (produção, por padrão) e se falta alguma resposta ou alguém para consultar. Sem pendência, o agente começa; com pendência, a tarefa espera e o card pode ir para um estado de pendente no Azure, só com o seu "Aprovar".',
        go: { label: 'Ver as tarefas', to: { screen: 'tasks' } },
      },
      {
        title: '"Antes de começar" no Dashboard',
        text: 'No Dashboard de uma coisa por vez, as tarefas que esperam uma resposta aparecem juntas, com quem e o quê. "Copiar pergunta" deixa a mensagem pronta; "Pode começar" põe o agente para trabalhar a partir da branch escolhida.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
    ],
  },
  {
    version: '0.84.0',
    items: [
      {
        title: 'A visão do líder: quem está em quê',
        text: '"O time agora" deixou de ser uma lista de branches. Cada pessoa aparece com as Features e os cards em que está, até onde cada card chegou (PR, dev, homologação, pipeline) e quando mexeu por último. Dá para ver também por Feature: quem está em cada uma. Com o bloco aberto, o Maestro lê o time a cada minuto.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Quem é e quem não é do time',
        text: 'Em "Quem é do time", o líder tira quem não é do time (ou fica só com quem marcar). Quem sai some da visão do time e da daily, mas continua no aviso de "mexe nos mesmos arquivos".',
      },
      {
        title: 'Dois perfis: Analista e Líder',
        text: 'O Dashboard pronto por perfil agora tem só Analista (vê tudo) e Líder (vê o time e os custos). QA e PO saíram.',
      },
    ],
  },
  {
    version: '0.83.0',
    items: [
      {
        title: 'Tempo real nas tarefas',
        text: 'O Maestro calcula quanto você trabalhou em cada tarefa pelas sessões do VS Code, os commits e as pipelines, só no seu horário. A aba Detalhes mostra a linha do dia. No fim do dia, as horas vão para "Para aprovar": somam no card, baixam o que falta e comentam o resumo. Nada vai sem o seu ok.',
        go: { label: 'Ver as sessões', to: { modal: 'code-sessions' } },
      },
    ],
  },
  {
    version: '0.82.0',
    items: [
      {
        title: 'As de hoje escolhidas pelo Copilot',
        text: 'Ao escolher as de hoje, o Copilot olha o que você está fazendo: as sessões do VS Code, os commits e os cards. Ele já marca até três tarefas, diz o que entregar em cada uma e o dia numa frase. Você confere e começa; nada vai para o Azure.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
    ],
  },
  {
    version: '0.81.0',
    items: [
      {
        title: 'Todo card nasce com horas',
        text: 'Todo card que o Maestro monta vem com o tempo estimado em horas, num número par (8, 10, 12, 16, 24...), como uma pessoa faria a tarefa sem IA, com folga. A estimativa vai para o card e o que falta, pelo andamento, também. Você muda no "Confira antes de criar".',
      },
    ],
  },
  {
    version: '0.80.0',
    items: [
      {
        title: 'O card da sessão já nasce no lugar certo',
        text: 'Em "Criar card" de uma sessão do VS Code, o Maestro escolhe o sistema pelo repositório onde você trabalhou, e o card vai para o board dele. A IA calcula o andamento pelo que já foi feito (commits, testes, PR) e estima as horas da tarefa toda: a estimativa e o que falta vão para o card.',
        go: { label: 'Ver as sessões', to: { modal: 'code-sessions' } },
      },
      {
        title: '"Fica dentro de" com os cards que servem',
        text: 'A lista mostra só os cards de cima do board no nível certo (um Bug ou uma História fica numa Feature; uma Feature num Épico), os mais parecidos primeiro, já com a escolha da IA. Se nenhum serve, a IA sugere criar uma Feature nova, marcada como "Novo", e o card fica dentro dela. Nada é criado antes do seu "Criar".',
      },
    ],
  },
  {
    version: '0.79.0',
    items: [
      {
        title: 'Uma coisa por vez',
        text: 'O Dashboard mostra a tarefa em que você está, o próximo passo pequeno (o Copilot sugere um de até 15 minutos) e as de hoje. O resto fica a um clique, em "Ver o Dashboard inteiro". Dá para desligar em Ajustes.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Trocar de tarefa sem perder o fio',
        text: 'Antes de trocar, um modal guarda onde você parou e o próximo passo. Se a troca foi por urgência ou por um pedido, a tarefa deixada fica guardada e o Maestro oferece voltar a ela. Ao voltar depois de 20 minutos longe, ele mostra onde você estava.',
      },
      {
        title: 'As de hoje, e a ordem só muda se você aceitar',
        text: 'De manhã, escolha até três tarefas para o dia, com uma para um dia difícil. Quando algo urgente aparece, o Maestro pergunta antes de mudar a ordem. "Anotar para depois" guarda uma ideia sem você sair da tarefa.',
      },
      {
        title: 'Menos interrupção',
        text: 'Os avisos que não são urgentes chegam juntos (11:00 e 15:00, você muda em Ajustes); produção, Subidas e pedidos urgentes chegam na hora. O Dashboard mostra quanto falta até a próxima reunião, pergunta depois de 1 h 30 min na mesma tarefa e, 10 minutos antes de uma reunião, oferece guardar onde você parou. O "Feito hoje" se monta sozinho.',
      },
    ],
  },
  {
    version: '0.78.0',
    items: [
      {
        title: 'O card sai completo, escrito pela IA',
        text: 'Todo card que o Maestro cria passa pelo seu Copilot: de uma fala, de um pedido, de uma tarefa ou de uma sessão do VS Code. O título sai limpo (sem barra, ponto solto nem caminho de arquivo) e a descrição segue um padrão: um resumo, o que foi pedido, o que foi feito e como está, com o andamento em porcentagem. Os critérios de aceite vêm junto.',
      },
      {
        title: 'No padrão do board',
        text: 'Antes de escrever, o Maestro lê os cards mais novos do board escolhido e as sprints do time (só leitura). O card ganha as tags que o time usa, a sprint em que encaixa, início e fim, o esforço no campo do time (Story Points, Effort...) e os campos que todo card do time tem igual, como "Sistema" ou "Value Area". Você confere e muda tudo no "Confira antes de criar"; só o "Criar" manda para o Azure.',
      },
    ],
  },
  {
    version: '0.77.0',
    items: [
      {
        title: 'Tarefas tem tela própria',
        text: 'No menu lateral, "Tarefas" mostra tudo o que você está fazendo: por estado (a fazer, fazendo, homologação, prontas, concluídas), por tipo do card e as que precisam de atenção, com busca por título, número, branch ou Iniciativa, em árvore ou em lista, com páginas. Escolha uma e veja ao lado o card no Azure, onde parou, a branch, os commits e os PRs. O Dashboard continua com o resumo; o "Ver todas" leva para cá.',
        go: { label: 'Abrir Tarefas', to: { screen: 'tasks' } },
      },
    ],
  },
  {
    version: '0.76.0',
    items: [
      {
        title: 'Sessões do VS Code ligadas aos cards',
        text: 'O Maestro acompanha as sessões do Copilot no VS Code (o chat, o modo agente e a janela de agentes) e do Copilot CLI, e liga cada uma ao repositório, à branch, aos commits que você fez enquanto ela durou, ao card e ao pedido do Teams. Ele só lê o que o VS Code guarda neste computador: nada muda lá.',
        go: { label: 'Ver as sessões', to: { modal: 'code-sessions' } },
      },
      {
        title: 'Trabalho grande sem card? O Maestro pergunta',
        text: 'Uma sessão longa (muitos pedidos, horas, muitos arquivos ou commits) sem card aparece numa faixa em Minhas tarefas. Você cria o card (o rascunho de sempre, com o que pediu ao Copilot), liga a uma tarefa que já existe, ou diz que não precisa. "Registrar no card" põe os pedidos, a branch e os commits como comentário no Azure, e espera a sua aprovação.',
      },
    ],
  },
  {
    version: '0.75.0',
    items: [
      {
        title: 'Reorganizar traz o board inteiro de uma vez',
        text: 'Ao abrir, o Reorganizar lê agora do Azure todos os seus cards abertos, inclusive os esquecidos há meses, e pergunta de todos de uma vez, em vez de mostrar alguns e trazer outros a cada vez que você abre.',
        go: { label: 'Ver no Dashboard', to: { screen: 'control' } },
      },
    ],
  },
  {
    version: '0.74.0',
    items: [
      {
        title: 'Falar funciona de primeira',
        text: 'O microfone não diz mais "falta o arquivo". Na primeira vez, o Maestro baixa a voz sozinho (uns 260 MB, de uma cópia conferida no GitHub) e depois ela funciona sem internet. O que você falou enquanto isso não se perde: vira texto assim que a voz chega.',
      },
      {
        title: 'IA local com "Baixar"',
        text: 'Em Ajustes › IA local, cada modelo que falta tem um botão "Baixar", com o andamento na tela. Trazer os arquivos à mão ficou recolhido, para quem está sem internet.',
        go: { label: 'Abrir os Ajustes', to: { screen: 'settings' } },
      },
      {
        title: 'Ajustes revisados',
        text: '"Microfone" e "Teste de voz" viraram um cartão só, "Microfone e voz". Saíram dos textos o que já não existe (o check-in, o "pegar mensagem", a divergência entre ambientes e a voz pela AWS).',
      },
    ],
  },
  {
    version: '0.73.0',
    items: [
      {
        title: 'O Reorganizar lembra do que você respondeu',
        text: 'Diga "não sou responsável" (ou "é de outro sistema") e o Maestro não pergunta mais desse card nas próximas vezes. "Deixar como está" segura a mesma pergunta por 14 dias, e o que você contar de um card ("esperando a infra") volta na conversa seguinte. Em "O que eu lembro", no alto da conversa, dá para esquecer. Fica só neste computador.',
        go: { label: 'Ver no Dashboard', to: { screen: 'control' } },
      },
    ],
  },
  {
    version: '0.72.0',
    items: [
      {
        title: 'Só os pools de agentes dos seus projetos',
        text: 'O aviso de agentes da pipeline desligados olhava os pools da organização inteira, inclusive os de outros times. Agora só entram os pools que os projetos escolhidos usam; o projeto que só guarda cards fica fora.',
        go: { label: 'Ver em Conexões', to: { screen: 'connections' } },
      },
      {
        title: 'Aviso só quando há pipeline esperando',
        text: 'Um pool com agentes desligados só vira aviso quando alguma pipeline dos seus projetos está na fila dele. Sem ninguém esperando, aparece como informação em Conexões, sem tocar o sino.',
      },
    ],
  },
  {
    version: '0.71.0',
    items: [
      {
        title: 'Reorganizar o board, conversando',
        text: 'Em Minhas tarefas, "Reorganizar" abre uma conversa com o Maestro no papel de PO. Ele lê os seus cards no Azure e pergunta o que está desatualizado: o que já está em produção e segue aberto, o que está parado, o que começou e o card não andou, o que está solto na árvore. Responda com os botões, escrevendo ou falando.',
        go: { label: 'Ver no Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Descrição melhor e cards que faltam',
        text: 'Nos seus cards com pouca descrição, o Copilot escreve uma descrição e critérios de aceite a partir do que o card já diz (os cards de cima, de outras pessoas, servem só de contexto). No fim, conte o que ainda não tem card e ele propõe o card no lugar certo da árvore.',
      },
      {
        title: 'Nada muda sem o seu ok',
        text: 'Tudo vira uma lista de mudanças: desmarque o que não quiser e aprove ali, ou deixe para depois. O que ficar vai como um lote só em "Para aprovar", no sino.',
      },
    ],
  },
  {
    version: '0.70.0',
    items: [
      {
        title: 'Ambientes mais enxuto',
        text: 'A tela de Ambientes perdeu o "Lado a lado" e a "Divergência entre ambientes". Ficaram as bibliotecas e falhas de segurança, os ambientes de teste por PR e o histórico, cada um num painel que abre e recolhe.',
        go: { label: 'Abrir Ambientes', to: { screen: 'environments' } },
      },
      {
        title: 'Bibliotecas por projeto',
        text: 'Cada projeto virou uma linha com o que soma (falhas e desatualizadas). Abra o projeto para ver os repositórios e o repositório para ver as bibliotecas. Dá para procurar, ver só os com problema e abrir ou recolher todos; o app lembra o que você deixou aberto.',
        go: { label: 'Ver as bibliotecas', to: { screen: 'environments' } },
      },
      {
        title: 'Sem "Levar para a dev" de commit solto',
        text: 'O aviso de commit fora do lugar saiu do Dashboard, da saúde por repositório e de "Para aprovar", junto com o agente automático que levava o commit para a dev. O "Levar para a dev" do hotfix continua igual.',
      },
    ],
  },
  {
    version: '0.69.0',
    items: [
      {
        title: 'Todos os projetos para os cards',
        text: 'Em Conexões › Sistemas, a escolha de onde ficam os cards agora lista todos os projetos da organização, também os que não têm código nem um time seu. O Maestro passa a ler os times de todos os projetos; num projeto sem time conhecido, os cards vão para o time padrão dele.',
        go: { label: 'Abrir Conexões', to: { screen: 'connections' } },
      },
    ],
  },
  {
    version: '0.68.0',
    items: [
      {
        title: 'Avançado enxuto',
        text: 'A aba Avançado dos Ajustes ficou só com o que a TI costuma passar: proxy, atualizações, motor do Copilot, filtros de produção e do Datadog e a IA local. O que o login e os cartões de Conexões já preenchem saiu dela; os valores que você já tinha continuam valendo.',
        go: { label: 'Abrir o Avançado', to: { screen: 'settings', part: 'advanced' } },
      },
      {
        title: 'Token só se o login não der',
        text: 'Se o login da Microsoft ou do GitHub não funcionar no seu computador, o token pessoal agora fica em "Outras formas de entrar", no próprio cartão do Azure DevOps ou do GitHub Copilot.',
        go: { label: 'Abrir Conexões', to: { screen: 'connections' } },
      },
      {
        title: 'Qualidade em duas perguntas',
        text: 'Em Geral, a qualidade antes da homologação ficou com duas perguntas: se a lista de "pronto" segura a subida e se os critérios de aceite viram testes. O resto segue no padrão.',
        go: { label: 'Abrir os Ajustes', to: { screen: 'settings' } },
      },
    ],
  },
  {
    version: '0.67.0',
    items: [
      {
        title: 'Toda tarefa nasce como card no Azure',
        text: 'Com o Azure DevOps conectado, "Criar card no Azure" (no pedido solto, no aviso e no Anotar pedido) abre o rascunho do card: você confere tipo, título e lugar na árvore, e só o "Criar" manda. A tarefa vem ligada ao card. Sem o Azure, as tarefas continuam no Maestro.',
        go: { label: 'Ver no Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Tarefas antigas sem card',
        text: 'Tarefas que só existem no Maestro aparecem com "Só no Maestro" e um aviso em Minhas tarefas, com "Criar card no Azure" ou "Excluir". Nada é criado sem o seu clique.',
      },
      {
        title: 'Excluir tarefa',
        text: 'No ícone de lixeira da tarefa (ou em "Excluir tarefa" na tela dela). Se ela tem card, você escolhe: só tirar do Maestro, ou excluir também no Azure (o card vai para a Lixeira do projeto e pode ser restaurado).',
      },
    ],
  },
  {
    version: '0.66.0',
    items: [
      {
        title: 'O bom dia falado e as vozes do Polly saíram',
        text: 'O resumo do dia em áudio e as vozes do Amazon Polly (Camila, Carolina, Vitória, Leo, Thiago) saíram. Quando o Maestro lê algo em voz alta, usa a voz deste computador, sem mandar texto para a AWS. A conexão da AWS continua para a saúde de produção, os custos e o CloudFormation.',
      },
    ],
  },
  {
    version: '0.65.0',
    items: [
      {
        title: 'Dashboard alinhado, com o "Agora" no fim',
        text: 'Os blocos da direita ficam numa coluna só, começando na mesma linha de Minhas tarefas, sem buracos. O "Agora" foi para o fim do Dashboard, com os erros em produção em cima da fila.',
      },
      {
        title: 'Pools de agentes num aviso só',
        text: 'Quando vários pools de agentes do Azure estão sem nenhum agente ligado, chega um aviso só com o nome de todos, em vez de um por pool.',
      },
    ],
  },
  {
    version: '0.64.0',
    items: [
      {
        title: 'Saíram três coisas repetidas do Dashboard',
        text: 'Os seis números do alto, o Fluxo ao vivo e a Linha do tempo saíram: repetiam o sino e o "Agora". "PRs para revisar" e "Agentes trabalhando" agora ficam em "Mais ações".',
      },
      {
        title: 'O Dashboard fica no mesmo lugar o dia todo',
        text: 'O Dashboard não troca mais blocos de lugar conforme a hora, e a linha "Para depois" saiu. De manhã, a daily continua aparecendo no "Agora".',
      },
    ],
  },
  {
    version: '0.63.0',
    items: [
      {
        title: 'O projeto que guarda os cards',
        text: 'Se no seu Azure um projeto existe só para os cards de todos, diga qual é em Conexões › Sistemas (ou ao conectar o Azure). Os cards de cada sistema passam a ser lidos e criados nele, cada um no time de mesmo nome, e ele fica de fora de pipelines, pull requests, saúde, Subidas e divergência.',
        go: { label: 'Abrir Conexões', to: { screen: 'connections' } },
      },
    ],
  },
  {
    version: '0.62.0',
    items: [
      {
        title: 'Dashboard limpo',
        text: 'O Dashboard simples agora mostra só o "Agora" (com os erros em produção) e Minhas tarefas, com a tarefa atual à esquerda e a lista à direita. O Fluxo ao vivo, a saúde e os outros blocos continuam a um clique, em "O que eu vejo" ou no Dashboard completo.',
      },
      {
        title: 'Menos repetição',
        text: 'O número do que espera você fica só no sino. O alto do Dashboard mostra o título e a data, sem relógio nem selo do momento. A tarefa atual diz a Subida de hoje uma vez só, a agenda cabe numa linha, e comentar no card ficou em "Mais".',
      },
      {
        title: 'Minhas tarefas mais enxuta',
        text: 'Filtrar rápidas e demoradas, recolher tudo, atualizar os cards do Azure e o aviso do limite de tarefas ficaram no "Ver maior".',
      },
    ],
  },
  {
    version: '0.61.0',
    items: [
      {
        title: 'O check-in saiu',
        text: 'O botão Check-in, a conversa dele com perguntas lidas em voz alta e o lembrete "Registrar o dia" saíram: pedidos e cards já nascem no "Novo pedido ou card", escrevendo ou falando. O Meu dia continua igual, e no fim do dia ele lembra das horas que ainda não foram para o card. O bom dia falado e a voz do Polly ficam.',
      },
      {
        title: 'Dias de trabalho nos Ajustes',
        text: 'Os dias em que o Maestro conta o tempo de cada tarefa e monta a daily ficam em Ajustes, logo abaixo do horário de trabalho. Na barra de tarefas do Windows, o botão do meio agora abre "Novo pedido ou card".',
      },
    ],
  },
  {
    version: '0.60.0',
    items: [
      {
        title: 'Buscar e pedir num campo só',
        text: 'O campo "Buscar ou pedir ao Maestro" no alto faz as duas coisas: acha um card, um PR ou uma tela, e também entende pedidos como "sobe o #4521 hoje às 22h". O pedido aparece antes de fazer e nada acontece sem você confirmar. A caixa repetida dentro do "Agora" saiu.',
      },
      {
        title: 'Um número só para o que espera você',
        text: 'O sino, o número "Precisa de você" e o menu agora contam a mesma coisa: o que espera você (aprovar, revisar, prazos, avisos não lidos). Clicar em qualquer um abre a mesma caixa.',
      },
      {
        title: 'Blocos juntos no Dashboard',
        text: 'O Fluxo ao vivo e a Linha do tempo viraram um bloco só, "O que aconteceu", com a troca entre Lista e Linha do tempo no cabeçalho. Os serviços do Datadog entraram na Saúde: troque entre Repositórios e Datadog. O Dashboard lembra a sua escolha.',
      },
      {
        title: '"Novo pedido ou card"',
        text: 'O botão "Anotar pedido" agora se chama "Novo pedido ou card": escreva ou fale, e escolha se vira um pedido para lembrar ou um card no Azure.',
      },
    ],
  },
  {
    version: '0.59.0',
    items: [
      {
        title: 'Dashboard mais compacto',
        text: 'O "Agora" ficou com metade da altura: no monitor grande, os erros em produção ficam ao lado do que fazer agora, e cada aviso cabe numa linha, com um selo que diz de onde veio (Pipelines, Saúde de produção...). A saúde por repositório, o Fluxo ao vivo, a linha do tempo e os números também encolheram; o texto inteiro aparece ao passar o mouse.',
      },
      {
        title: 'Cada coisa no seu lugar',
        text: '"Mais ações" agora separa as ações por assunto: Subir e pipelines, Seu tempo, Para o time e Olhar e entender. Cada bloco do Dashboard ganhou um ícone. E anotar pedido tem um lugar só: o botão "Anotar pedido" no alto (tecla N); a caixa repetida dentro de Minhas tarefas saiu.',
      },
      {
        title: 'Linha do tempo que não cresce sem fim',
        text: 'Com muitos PRs ou pipelines no dia, cada raia para em três linhas e mostra "+N" ao lado do nome. Um clique abre a raia inteira.',
      },
    ],
  },
  {
    version: '0.58.0',
    items: [
      {
        title: 'Pipelines numa linha só',
        text: 'Cada pipeline virou uma linha, agrupada por projeto, com as que rodaram por último no alto. A faixa de etapas mostra onde cada uma parou (falhou, esperando aprovação ou rodando), sem clicar. As execuções agora vêm do Azure DevOps, de qualquer pessoa, e não só das que o Maestro começou. Clique numa linha para abrir o detalhe num modal.',
        go: { label: 'Abrir Pipelines', to: { screen: 'pipelines' } },
      },
    ],
  },
  {
    version: '0.57.0',
    items: [
      {
        title: 'Criar card falando, agora dentro do Anotar pedido',
        text: 'Menos botões no Dashboard: o microfone fica ao lado do texto no "Anotar pedido" (a tecla M abre já ouvindo). Fale, confira o texto e escolha: guardar o pedido, virar tarefa ou "Criar card no Azure", que monta o rascunho com tipo, título e onde o card fica na árvore. Só o seu clique em "Criar" manda para o Azure.',
      },
    ],
  },
  {
    version: '0.56.0',
    items: [
      {
        title: 'Respostas rápidas com certeza',
        text: 'As mensagens do Teams ganham uma triagem rápida pelo seu GitHub Copilot: é pedido? que tipo de card? é urgente? de qual sistema? Cada resposta mostra a certeza em %. Abaixo de 75% ela fica amarela e o Maestro pergunta a você antes de seguir. Na aba Agentes da tarefa, "Quem pega este card" mostra a chance de cada fluxo.',
      },
      {
        title: 'Comparar dois modelos no mesmo card',
        text: 'Nos cartões dos agentes, "Comparar modelos" lê o mesmo card com o modelo de hoje e com outro, só lendo, e mostra lado a lado a nota do juiz, o custo e o tempo. "Usar este" troca o modelo do agente.',
        go: { label: 'Abrir Agentes', to: { screen: 'agents' } },
      },
      {
        title: 'Revisão do jeito de cada repositório',
        text: 'Na revisão da IA, escolha por repositório se quer ver tudo, só o que trava e o que pede atenção, ou só o que trava. O resto fica recolhido numa linha que abre se você quiser.',
      },
      {
        title: 'Agentes do VS Code no Maestro',
        text: 'Cole em Ajustes o endereço que "code agent host" mostra (só deste computador). O "Trabalhando agora" mostra os agentes abertos no VS Code com o card ligado, e o que eles esperam (rodar um comando, mexer num arquivo) vai para "Para aprovar": aprovar ou recusar aqui responde lá. Experimental.',
        go: { label: 'Ver nos Ajustes', to: { screen: 'settings' } },
      },
      {
        title: 'Cartão do card no Copilot do VS Code',
        text: 'Com o Maestro ligado ao VS Code, perguntar "como está o card 4521?" mostra um cartão com o estado, o PR, a pipeline e a próxima Subida, e o botão "Abrir no Maestro" leva direto à tarefa. Nada é escrito pelo VS Code.',
      },
      {
        title: 'AGENTS.md escrito pelo Cérebro',
        text: 'No Cérebro, "Escrever AGENTS.md" monta o arquivo que ensina qualquer agente (o Copilot dos colegas, inclusive) como o repositório funciona: comandos, branches e o que o time já sabe. Você confere e edita num modal; aprovado em "Para aprovar", vira um PR no Azure Repos.',
        go: { label: 'Abrir o Cérebro', to: { screen: 'brain' } },
      },
    ],
  },
  {
    version: '0.55.0',
    items: [
      {
        title: 'Dossiê da tarefa no card',
        text: 'Na aba Detalhes da tarefa, "Dossiê da tarefa" junta num arquivo só a especificação, o pré-mortem, as decisões que você tomou e os testes. "Anexar ao card" pede sua aprovação e manda para o Azure como dossie-<card>-v1.html; quando algo muda, o Maestro avisa que o card está atrás e oferece a versão nova.',
      },
      {
        title: 'Senha vazada no log da pipeline',
        text: 'Quando o Maestro lê o log de uma pipeline que falhou e acha algo com cara de senha ou chave, a execução ganha um aviso vermelho com o passo, a linha e o trecho escondido, e o sino avisa. O valor nunca é guardado. Troque a chave, marque a variável como secreta e clique em "Já resolvi".',
      },
      {
        title: 'Alertas de segurança do Azure',
        text: 'Na aba Qualidade da tarefa, os alertas de segurança avançada do Azure DevOps (código, bibliotecas e segredos) dos arquivos que a tarefa mexe, os mais graves primeiro. "Pedir correção" vai para "Para aprovar" e o agente corrige pelo seu GitHub Copilot. Sem a segurança avançada ligada no repositório, o bloco só explica como ligar.',
      },
      {
        title: 'Teste de tela que se conserta',
        text: 'Quando a pipeline quebra num teste de tela do Playwright porque um botão ou texto mudou, a execução mostra "Consertar o teste de tela". Com sua aprovação, o agente roda só aquele teste no seu computador, conserta e roda de novo; se a falha for do app e não do teste, ele avisa em vez de mexer.',
      },
      {
        title: 'Os 4 números de entrega',
        text: 'No alto de Inteligência › Aprender: quantas Subidas por semana, quanto tempo do código até produção, quantas deram problema (volta, erro em produção ou hotfix) e quanto tempo para resolver, comparando com os 30 dias anteriores. "Ver as Subidas" mostra de onde veio cada número.',
      },
      {
        title: 'Vozes Leo e Carolina',
        text: 'Em Ajustes › Voz, duas vozes novas do Amazon Polly em português: Leo e Carolina. "Ouvir 5 segundos" toca um exemplo antes de escolher.',
      },
    ],
  },
  {
    version: '0.54.0',
    items: [
      {
        title: 'Pacote H e pacote N de banco',
        text: 'Em dev você roda o script direto; para homologação e produção o banco muda por pacote. O Maestro lê os scripts da entrega no Git e monta um .sql na ordem de rodar, com o cabeçalho (cards, ordem) e a volta de cada script comentada. "Baixar pacote H" aparece ao subir para homologação; "Baixar pacote N", no passo de banco do passo a passo da subida. Os agentes nunca rodam nada no banco.',
      },
      {
        title: 'Chamar o SRE',
        text: 'Quando um repositório da Subida mexe na infraestrutura (CloudFormation, pipeline, Docker, Terraform), o passo a passo ganha "Chamar o SRE" antes dele, com os arquivos. O repositório só sobe depois de você marcar feito.',
      },
    ],
  },
  {
    version: '0.53.0',
    items: [
      {
        title: 'Passo a passo da subida',
        text: 'Ao agendar uma Subida, o Maestro monta a ordem e a hora de cada passo: avisar o time, rodar os scripts de banco (que você roda e marca feito, porque os agentes só leem o banco), subir cada repositório na vez dele (infraestrutura e APIs antes das telas) e conferir produção. Você sobe e desce passos, muda os minutos, junta dois repositórios e escreve passos seus. "Copiar passo a passo" leva o texto para o Teams ou uma GMUD.',
      },
      {
        title: 'Cada repositório sobe na vez dele',
        text: 'Com o passo a passo, o pull request de um repositório só junta na hora dele e depois que o anterior ficou no ar. Se uma pipeline falhar, os passos seguintes esperam. Quando um passo é seu, a Subida espera e o aviso aparece em "Precisa de mim".',
      },
      {
        title: 'Da homologação à Subida',
        text: 'Quando quem testou aprova no grupo de homologação, a "Subida sugerida" em "Para aprovar" diz quem aprovou e abre o agendamento com a hora, as tarefas e o passo a passo já preenchidos. Recusada, ela só volta quando outra tarefa for aprovada.',
      },
    ],
  },
  {
    version: '0.52.0',
    items: [
      {
        title: 'Criar card falando',
        text: 'Clique no microfone ao lado de "Anotar pedido" (ou aperte M) e fale como falaria com alguém: "registra uma atividade para mim de criação de aprovação". O Copilot monta o rascunho com tipo, título, descrição, critérios e onde o card fica na árvore (debaixo de qual Feature ou Épico); pode virar mais de um card. Você confere, muda o que quiser e só o seu clique em "Criar" manda para o Azure. A voz vira texto no seu computador; nenhum áudio sai dele.',
      },
    ],
  },
  {
    version: '0.51.0',
    items: [
      {
        title: 'Especificação antes do código',
        text: 'Antes de o agente de código começar, o Copilot escreve uma folha curta pelo card: o que muda, o que não muda, pronto quando, arquivos e plano. Você muda o que quiser e aprova. O agente segue a folha e avisa se precisar sair dela; no fim aparece "Prometido × feito". O "pronto quando" vira teste na aba Qualidade e a folha vai no pull request.',
      },
      {
        title: 'Pré-mortem da Subida',
        text: 'Ao agendar uma Subida, o Maestro imagina que deu errado e escreve os 3 jeitos mais prováveis, com como perceber e o plano. Com "Vigiar esses sinais", ele confere na primeira hora depois de subir e avisa se algum disparar. A sala de guerra já abre com o pré-mortem da Subida suspeita.',
      },
      {
        title: 'Arquivos que mais quebram e quem conhece',
        text: 'Pelo Git dos últimos 60 dias, sem IA: quando a tarefa toca um arquivo com bugs recentes, aparece um aviso com quem mais mexeu nele e "Pedir revisão". O pedido só vale quando o seu pull request abrir. O mapa por sistema fica no Cérebro, em "Onde dói".',
        go: { label: 'Abrir o Cérebro', to: { screen: 'brain' } },
      },
      {
        title: 'Máquina do tempo do Dashboard',
        text: 'Em Mais ações (ou Ctrl K): arraste a régua e veja o Dashboard como estava ontem às 15h, com os pontinhos do que aconteceu no dia. Só leitura, guardada por 90 dias neste computador.',
      },
      {
        title: 'Quando fica pronto, com chance',
        text: 'No modal de uma Feature ou Épico, "Quando fica pronto?" usa o ritmo real do time nos últimos 2 meses e milhares de simulações: "85% de chance até 23/12, 50% até 19/12". "Copiar para o gestor" leva o texto pronto e "Como calculei" explica a conta.',
      },
    ],
  },
  {
    version: '0.50.0',
    items: [
      {
        title: 'Receitas: o que você repete vira um clique',
        text: 'Depois de 3 Subidas em que você fez as mesmas coisas (concluir os cards, postar as notas no grupo do time, avisar quem pediu, o cartão de entrega), o Maestro oferece guardar como receita. Na próxima Subida, o "Agora" mostra "Rodar": todos os passos vão para "Para aprovar" num lote só, que você aprova de uma vez ou um por um. Nada sai sem o seu ok.',
        go: { label: 'Ver as receitas', to: { screen: 'settings' } },
      },
      {
        title: 'Fixe uma resposta da conversa no Dashboard',
        text: 'Perguntou algo útil na conversa, como "PRs do Portal esperando revisão há mais de 2 dias"? Clique em "Fixar no Dashboard" e a resposta vira um bloco que se atualiza sozinho. Cabem 3; o Copilot só entra na primeira vez, se a regra não entender a pergunta. Bloco sem uso por 14 dias sai sozinho.',
      },
      {
        title: 'Modo daily para a tela compartilhada',
        text: 'Em Mais ações › Modo daily: um modal de tela cheia, uma pessoa por vez, com o último dia, o que está fazendo agora e o que travou, tudo tirado do Azure, e um cronômetro de 2 minutos. No fim, a lista dos travados para tratar depois e o resumo para copiar ou postar no grupo do time (com a sua aprovação).',
      },
      {
        title: 'Retrospectiva pronta e cartão de entrega',
        text: 'A retrospectiva junta os números da sprint (o que entrou, onde esperou, o que voltou, como produção ficou) e 3 perguntas para a conversa; o combinado fica guardado e, na próxima, aparece se melhorou. Quando uma Subida vai ao ar bem, o cartão de entrega mostra o que entrou e quem pediu, como imagem para copiar ou postar no grupo do time. O grupo do time se escolhe em Conexões › Teams.',
      },
    ],
  },
  {
    version: '0.49.0',
    items: [
      {
        title: 'O dia no ícone da barra de tarefas',
        text: 'No Windows, o ícone do Maestro ganhou uma bolinha: verde tudo certo, amarela algo espera você, vermelha erro em produção ou pipeline que falhou. Enquanto uma pipeline roda, o próprio ícone enche como um download. Passe o mouse para ver a frase do dia e os botões Aprovar, Check-in e Foco. "Aprovar" só abre a lista: cada aprovação continua sendo um clique seu.',
      },
      {
        title: 'Lupa em qualquer programa (Ctrl Alt M)',
        text: 'Copie um erro do navegador, uma mensagem do Teams ou um log e aperte Ctrl Alt M: um modal diz o que o Maestro já sabe sobre aquilo (erro em produção, card, pipeline, Subida, histórico, Cérebro), sem gastar Copilot. Parece um pedido? "Virar pedido". Nada achado? "Perguntar na conversa". O atalho muda em Ajustes.',
        go: { label: 'Ver nos Ajustes', to: { screen: 'settings' } },
      },
      {
        title: 'Bom dia falado',
        text: 'Na primeira vez que você abre o Maestro no dia, ele oferece um minuto de áudio com o que mudou, o que está mal, o que sobe hoje, o que espera você e a próxima reunião. A voz é a do Amazon Polly; o texto aparece junto para ler. Também pela busca (Ctrl K) em "Ouvir o resumo do dia". Desliga em Ajustes › Check-in.',
      },
    ],
  },
  {
    version: '0.48.0',
    items: [
      {
        title: 'Converse com o Maestro',
        text: 'O botão redondo do canto (ou Ctrl J) abre uma conversa ao lado, em qualquer tela. Ela sabe a tela em que você está, responde com o que o app sabe e diz de onde tirou. Usa o modelo básico do seu Copilot, e o custo entra no orçamento.',
        go: { label: 'Abrir a conversa', to: 'chat' },
      },
      {
        title: 'Ela pede, você aprova',
        text: 'Pediu para avisar alguém no Teams ou comentar num card? A conversa prepara e o pedido espera em "Para aprovar", ali mesmo e no sino. No banco de dados ela só consulta.',
      },
      {
        title: 'Pergunte sobre o que está vendo',
        text: 'No "?" de cada bloco e no botão direito de uma tarefa, pipeline, erro ou linha do Fluxo ao vivo: "Perguntar ao Maestro sobre isto". "Explica pra mim" ganhou "Perguntar mais".',
      },
      {
        title: 'Me mostra onde',
        text: 'Pergunte "onde agendo uma Subida?" e o Maestro acende o lugar na tela, passo a passo. Ajustes também mudam por conversa ("lembra de registrar o dia às 17h30"), com Desfazer.',
      },
      {
        title: 'Uma porta só',
        text: 'A caixa "Peça ao Maestro" e as perguntas do Ctrl K continuam na conversa. O Ctrl K fica para buscar. Cada resposta tem "Ouvir".',
      },
    ],
  },
  {
    version: '0.47.0',
    items: [
      {
        title: 'O dia numa frase',
        text: 'Logo abaixo do título do Dashboard, uma frase resume o dia: o que está mal, o que espera você e o que vem. Clique em qualquer parte para ir até ela.',
        go: { label: 'Ver no Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'O caminho do trabalho, numa figura',
        text: 'No "?" do alto, "Como funciona o Maestro" mostra os sete passos do pedido à produção, quanto está em cada um agora e onde fica no app.',
      },
      {
        title: 'Cores que ensinam',
        text: 'Cada tipo de coisa tem uma cor e um ícone, iguais nos números do Dashboard, no Fluxo ao vivo, no alto dos modais e no mapa. A legenda está no glossário.',
        go: { label: 'Ver o glossário', to: 'glossary' },
      },
      {
        title: 'Limpeza sugerida',
        text: 'Se uma função fica 14 dias sem uso, o pé do Dashboard sugere esconder (no máximo uma vez por semana). Só esconde se você clicar, e tudo volta em "O que eu vejo".',
      },
    ],
  },
  {
    version: '0.46.0',
    items: [
      {
        title: 'Menu na lateral',
        text: 'Os lugares do app ficam num menu à esquerda, com as partes do lugar aberto logo embaixo. As conexões ficam no pé do menu. "Recolher" deixa só os ícones.',
        go: { label: 'Ver no Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Dashboard mais leve para começar',
        text: 'Quem abre o Maestro pela primeira vez vê o Dashboard no modo Simples e, sem conexão, só os Primeiros passos e as tarefas. "Agendar Subida" foi para "Mais ações". Para ver tudo, use "O que eu vejo".',
        go: { label: 'Abrir O que eu vejo', to: { screen: 'settings', part: 'functions' } },
      },
    ],
  },
  {
    version: '0.45.0',
    items: [
      {
        title: 'Erros em produção mais curtos',
        text: 'Cada erro do Datadog ou do CloudWatch virou uma linha só, e o mesmo monitor que dispara de novo fica junto (2×, 3×). O "Agora" mostra os três que pedem atenção; o resto fica em "Ver todos", num modal. Clique no nome para ver a causa e os erros dos logs.',
        go: { label: 'Ver no Dashboard', to: { screen: 'control' } },
      },
    ],
  },
  {
    version: '0.44.0',
    items: [
      {
        title: 'Nada sai do Maestro sem o seu ok',
        text: 'Abrir PR, criar ou mudar card, comentar, postar no Teams, rodar pipeline: o que o Maestro faria sozinho agora espera você na aba "Para aprovar" do sino. Cada linha diz o que vai acontecer; aprove ou recuse uma a uma, ou marque várias e decida de uma vez. O "fazer sozinho" que vinha ligado de antes foi desligado.',
      },
      {
        title: 'Deixar rodar sozinho, só se você quiser',
        text: 'No fim da aba "Para aprovar", "Deixar rodar sozinho" lista cada tipo de ação com uma chave. Tudo vem desligado; ligue só o que você confia que pode acontecer sem você olhar.',
      },
    ],
  },
  {
    version: '0.43.0',
    items: [
      {
        title: 'Plano da semana, Primeiro dia e sala de guerra em modal',
        text: 'Os três abrem por cima da tela, sem trocar de lugar: o Plano da semana fica em "Mais ações" e no Ctrl K, o Primeiro dia no botão do alto do Cérebro e a sala de guerra no erro em produção, dentro do "Agora". Fechar o modal volta para onde você estava.',
        go: { label: 'Ver o plano', to: { modal: 'week-plan' } },
      },
    ],
  },
  {
    version: '0.42.0',
    items: [
      {
        title: 'Check-in virou um chat por cima do Dashboard',
        text: 'O botão Check-in, no alto do Dashboard, abre uma janela por cima da tela, sem levar você para outro lugar. O Maestro pergunta, você responde como numa conversa: digitando, nos botões Sim e Não, ou clicando no microfone e falando. O que você fala vira texto aqui mesmo e vai como mensagem. Fechar a janela não encerra: o check-in espera você voltar.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
    ],
  },
  {
    version: '0.41.0',
    items: [
      {
        title: 'A branch se escolhe na hora',
        text: 'Ao começar uma tarefa, escolha de onde ela parte: Produção (o padrão), Homologação, Desenvolvimento ou outra. Ao agendar a Subida, escolha para onde ela vai.',
      },
      {
        title: 'Sistemas mais enxuto',
        text: 'O Maestro descobre sozinho projetos, repositórios e branches. O que ele achou aparece em linhas; mudar fica em "Mudar onde fica cada coisa", e as branches por repositório no avançado. Nada do que você já tinha salvo se perdeu.',
        go: { label: 'Abrir Conexões', to: { screen: 'connections' } },
      },
    ],
  },
  {
    version: '0.40.0',
    items: [
      {
        title: 'Ajustes organizados no monitor grande',
        text: 'Num monitor grande, o "Nesta página" vira uma coluna à esquerda que mostra onde você está, e as perguntas e os cartões dos Ajustes ficam em duas colunas, sem buracos: a página ficou com quase metade do tamanho. Cada pergunta tem menos texto; os nomes técnicos continuam em Avançado. Em Conexões, os cartões ficam três por linha.',
        go: { label: 'Abrir Ajustes', to: { screen: 'settings' } },
      },
    ],
  },
  {
    version: '0.39.0',
    items: [
      {
        title: 'Microsoft 365 e Teams num cartão só',
        text: 'O calendário e o Teams usam o mesmo aplicativo do Entra ID, então agora são uma conexão só: você cola o ID do aplicativo, entra uma vez com a sua conta e o Maestro liga o que o aplicativo puder ler (calendário, conversas do Teams, grupo de homologação). O cartão mostra o que ficou ligado e o que falta pedir à TI. Quem já estava conectado no Teams continua conectado.',
        go: { label: 'Abrir Conexões', to: { screen: 'connections' } },
      },
      {
        title: 'Datadog pelo endereço, sem token',
        text: 'Cole o endereço que você usa no navegador (como https://suaempresa.datadoghq.com) e clique em Entrar no Datadog: o Datadog abre, você clica em Authorize e volta conectado. O token ficou em "Outras formas de entrar", para contas de serviço.',
        go: { label: 'Abrir Conexões', to: { screen: 'connections' } },
      },
    ],
  },
  {
    version: '0.38.0',
    items: [
      {
        title: 'Login do GitHub Copilot pelo jeito novo',
        text: 'O motor do Copilot subiu para a versão 2.0.12, que mudou o jeito de entrar no GitHub. Se o Copilot pedir para conectar de novo, clique em Conectar: a página do GitHub abre como antes. O login continua guardado só no Gerenciador de Credenciais do Windows.',
        go: { label: 'Abrir Conexões', to: { screen: 'connections' } },
      },
    ],
  },
  {
    version: '0.37.0',
    items: [
      {
        title: 'Peça ao Maestro entende dias da semana',
        text: '"Agenda a Subida do #4521 sexta às 22h", "amanhã", "depois de amanhã" e datas como 20/12 agora funcionam. Quando a regra fixa não entende o pedido, o botão "Pedir ao Copilot para entender" usa o modelo barato do seu Copilot e mostra o que entendeu antes de fazer.',
      },
      {
        title: 'Um relógio só para o dia',
        text: 'O check-in e o Dashboard agora concordam sobre quando é manhã, meio do dia e fim do dia: o fim do dia começa 30 minutos antes do lembrete de registrar o dia.',
      },
      {
        title: 'Túnel SSH nos bancos de dados',
        text: 'Conexões do DBeaver com túnel SSH agora entram no Maestro, e dá para digitar um túnel à mão (senha ou arquivo de chave). Na primeira vez o Maestro guarda a impressão digital do servidor SSH e recusa se ela mudar. O banco continua só leitura.',
        go: { label: 'Abrir Conexões', to: { screen: 'connections' } },
      },
      {
        title: 'Gravação mais leve e tarefas antigas no arquivo',
        text: 'O Maestro grava os seus dados no máximo uma vez por segundo e não regrava quando nada mudou. Tarefas concluídas há mais de 90 dias vão para um arquivo à parte; a busca ainda as acha, e "Trazer de volta" devolve os detalhes.',
      },
      {
        title: 'Guia e README em dia',
        text: 'O guia do Maestro (docs/guia.html) e o README agora saem da própria ajuda do app: o "?" de cada bloco, o glossário e estas novidades.',
      },
      {
        title: 'Um orçamento só para a IA',
        text: 'Diga quanto a IA pode gastar por mês, em dólares. O Automático divide o que sobra pelos dias úteis que faltam e pausa quando o mês acaba; o que você pede com um clique continua. Os limites em créditos foram para o Avançado.',
        go: { label: 'Abrir Ajustes', to: { screen: 'settings' } },
      },
      {
        title: 'Modelo da IA em três níveis',
        text: 'Cada agente agora tem um nível: Econômico, Equilibrado ou Caprichado. O Maestro escolhe o modelo do nível na lista do seu Copilot, e o nível continua valendo quando a lista muda. Fixar um modelo exato ficou recolhido no "Editar" do agente.',
        go: { label: 'Abrir Agentes', to: { screen: 'agents' } },
      },
      {
        title: 'Cada repositório diz como se testa',
        text: 'Quando a revisão não acha como testar um repositório, o próprio aviso traz o campo, com sugestões tiradas do repositório (package.json, .csproj, pom.xml). O comando vale só para ele; também dá para mudar em Conexões, na parte Sistemas.',
      },
      {
        title: 'O Dashboard com uma escolha só',
        text: 'Na primeira vez, o Dashboard pergunta o seu papel e se monta. Os modos Simples, Completa e Do meu jeito saíram: o botão "O que eu vejo" junta o papel, os blocos, as telas (as antigas Funções) e como o Dashboard se comporta.',
        go: { label: 'Abrir O que eu vejo', to: { screen: 'settings', part: 'functions' } },
      },
      {
        title: 'Passeio curto',
        text: 'O passeio da primeira vez agora tem 6 paradas que levam à primeira tarefa: conexões, suas tarefas, o Agora, começar uma tarefa, o sino e o "?". O resto está no "?" de cada bloco.',
      },
      {
        title: 'Trabalho de agente não se perde ao fechar o app',
        text: 'A validação, a correção, o roteiro de teste, o fluxo, o CloudFormation e a análise no banco ficam guardados no computador. Da análise no banco fica só a conclusão e o SQL, nunca o que o banco devolveu.',
      },
      {
        title: 'O que parou volta',
        text: 'Se o app fechou com um agente no meio, o Automático retoma sozinho o que é dele (validar e corrigir um bug, o roteiro em homologação), uma vez só. O resto aparece no Agora: "2 trabalhos pararam quando o app fechou", com Retomar e Deixar assim.',
      },
      {
        title: 'Aba Agentes numa lista só',
        text: 'Na tarefa, os agentes viraram uma lista na ordem do fluxo: nome, em que pé está, quanto gastou e um botão (Rodar, Parar, Retomar ou Ver resultado). O resultado abre na própria linha. CloudFormation e analista de dados sobem para o alto quando o card fala de AWS ou de dados.',
      },
    ],
  },
  {
    version: '0.36.0',
    items: [
      {
        title: 'Pôr à prova confere mais coisas',
        text: '"Conferir de verdade" agora também lê o CloudFormation (a AWS valida um modelo mínimo, sem criar nada), lista as vozes do Polly, acha as skills dos agentes e pergunta ao Maestro no VS Code se ele responde. "Já rodou de verdade" conta o uso real de cada um.',
        go: { label: 'Abrir Conexões', to: { screen: 'connections' } },
      },
      {
        title: 'Ensaio também na AWS',
        text: 'Com a chave da AWS no modo ensaio, o especialista em CloudFormation confere o modelo e a pilha, mas não faz o rascunho da subida (change set): ele aparece em "O que o ensaio segurou", com a pilha e a região.',
        go: { label: 'Abrir Conexões', to: { screen: 'connections' } },
      },
    ],
  },
  {
    version: '0.35.0',
    items: [
      {
        title: 'Toda a IA pelo seu GitHub Copilot',
        text: 'Os agentes, a Conversa, o Teams e o resto da IA do Maestro usam só o seu GitHub Copilot. A conexão da AWS continua, com o nome AWS: ela cuida da voz do check-in (Amazon Polly), da saúde de produção, dos custos e do especialista em CloudFormation. O botão Testar da AWS só confere de quem é a conta, sem gastar nada.',
        go: { label: 'Abrir Conexões', to: { screen: 'connections' } },
      },
      {
        title: 'O agente fecha antes de estourar o limite',
        text: 'Quando um trabalho chega a 80% do limite de créditos, o Maestro avisa o agente para fechar com o que já descobriu e dizer o que ficou sem conferir. Antes, ele era cortado no meio e o gasto se perdia.',
      },
      {
        title: 'Pré-validar de novo sem pagar de novo',
        text: 'Se nem o card, nem o código, nem o modelo mudaram desde a última pré-validação, a resposta anterior continua valendo e nenhum crédito é gasto. A tarefa mostra quando isso foi conferido.',
      },
      {
        title: 'Trabalhos longos gastam menos',
        text: 'Nos trabalhos de código, o Copilot resume o que já foi lido mais cedo e, nos planos pagos, pode ler vários arquivos de uma vez, devolvendo só o que importa. O que roda sozinho e pode esperar (resumo da manhã, notas da versão, Cérebro lendo um repositório) usa o processamento flex, mais barato, quando o modelo aceita.',
      },
      {
        title: 'Custos com a conta certa e o cache à vista',
        text: 'A lista de modelos mostra o preço por token que o Copilot publica. Quando uma resposta vem sem os créditos, a conta usa esse preço em vez de contar zero. Em Custos, "De onde vêm os números" diz quanto do que a IA leu veio do cache, que custa bem menos.',
        go: { label: 'Ver em Custos', to: { screen: 'costs' } },
      },
    ],
  },
  {
    version: '0.34.0',
    items: [
      {
        title: 'Receitas do time para os agentes (skills)',
        text: 'Se um repositório tiver arquivos SKILL.md (em .github/skills, .agents/skills ou .claude/skills), ou se você puser um na pasta skills do Cérebro, o agente lê a receita só quando ela serve para o trabalho. Assim ele segue o jeito do time sem gastar com isso em toda conversa.',
        go: { label: 'Ver nos Ajustes', to: { screen: 'settings', part: 'advanced' } },
      },
      {
        title: 'Ajudante de leitura mais barato',
        text: 'Quando o agente precisa procurar em muitos arquivos, ele pede a um ajudante que usa o modelo mais barato do seu Copilot. O ajudante devolve só um resumo curto com o lugar (repositório, arquivo, linha). Dá para desligar nos Ajustes.',
        go: { label: 'Ver nos Ajustes', to: { screen: 'settings', part: 'advanced' } },
      },
      {
        title: 'O que o agente aprende vira nota do Cérebro, com a sua aprovação',
        text: 'O agente pode anotar até 3 aprendizados por trabalho. Eles passam pelo mesmo filtro do Cérebro (sem segredos, sem dados pessoais) e esperam na revisão do Cérebro com os botões Aprovar e Descartar. Nada entra sem alguém aprovar.',
        go: { label: 'Ver no Cérebro', to: { screen: 'brain' } },
      },
      {
        title: 'Ferramentas só quando precisa',
        text: 'Quando o agente tem muitas ferramentas ligadas (Datadog, banco, AWS), ele só carrega a descrição das que vai usar. A conversa fica menor e mais barata, sem mudar o que ele pode fazer.',
      },
      {
        title: 'O Copilot do VS Code pode consultar o Maestro',
        text: 'Ligue "O Copilot do VS Code consulta o Maestro" em Ajustes › Avançado e copie a configuração. O Copilot do VS Code passa a ver suas tarefas, o que sobe e as notas do Cérebro, só para consulta. Fica desligado até você ligar e só responde no seu próprio computador, com uma chave.',
        go: { label: 'Ver nos Ajustes', to: { screen: 'settings', part: 'advanced' } },
      },
    ],
  },
  {
    version: '0.33.0',
    items: [
      {
        title: 'Uma linha só de navegação',
        text: 'Os lugares (Dashboard, Entregas, Inteligência, Ajustes) e as abas de dentro do lugar aberto agora ficam na mesma faixa, no alto. O conteúdo começa mais perto do topo. No celular, as abas continuam em cima da tela.',
        go: { label: 'Ver no Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Erros em produção dentro do "Agora"',
        text: 'Os alarmes de produção deixaram de ser um bloco à parte: ficam no alto do cartão "Agora", com os mesmos botões (criar card e chamar o agente, não é nada, sala de guerra). O mesmo problema não aparece mais em dois lugares.',
        go: { label: 'Ver no Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Primeiro dia direto do Cérebro',
        text: 'O Cérebro não tem mais uma terceira fileira de abas: o "Primeiro dia" virou um botão no alto do Cérebro, e de lá um link volta.',
        go: { label: 'Ver no Cérebro', to: { screen: 'brain' } },
      },
      {
        title: 'Um só botão principal na tarefa',
        text: 'No Resumo da tarefa, só o botão do próximo passo fica escuro. As outras respostas (de onde veio o bug, tentar de novo depois de um segredo) viraram botões comuns.',
      },
    ],
  },
  {
    version: '0.32.0',
    items: [
      {
        title: 'Telas mais calmas e fáceis de ler',
        text: 'Os títulos dos blocos agora são escritos normalmente, e não em letras maiúsculas pequenas, igual em todas as telas. Os números do Dashboard ficam na cor do texto: só ficam vermelhos quando pedem ação, e o tipo de cada um aparece num ponto ao lado do nome. "Agendar Subida" virou um botão como os outros.',
        go: { label: 'Ver no Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Cada botão parado diz por quê',
        text: '"Montar Subida" explica o que falta para ficar livre, e a tarefa que não é a atual diz o que "Fazer agora" muda. Uma conexão com problema aparece escrita no alto, ao lado das luzes.',
      },
      {
        title: 'Melhor no celular e em janela estreita',
        text: 'O sistema escolhido não some mais no alto: o botão Menu vira só o ícone, e o passeio e o tema claro/escuro foram para dentro do Menu. Abas que não cabem esmaecem na borda, para mostrar que dá para arrastar.',
      },
      {
        title: 'Menos piscadas',
        text: 'O "carregando" só aparece se a espera passa de um instante, a barra de rolagem acompanha o tema escuro e abrir um bloco não empurra a tela para o lado.',
      },
    ],
  },
  {
    version: '0.31.0',
    items: [
      {
        title: 'Especialista em CloudFormation',
        text: 'Um agente novo confere, antes de subir, os modelos do CloudFormation e do API Gateway da tarefa: as armadilhas mais comuns (Deployment sem DependsOn, Lambda sem permissão, integração que não é POST, certificado na região errada), em que conta a conexão da AWS entra e um rascunho da subida que é apagado em seguida. Diz se vai funcionar, o que corrigir e se o endereço da API muda. Não cria nada na AWS. Fica na aba Agentes da tarefa e pode entrar num fluxo.',
        go: { label: 'Ver em Agentes', to: { screen: 'agents' } },
      },
    ],
  },
  {
    version: '0.30.0',
    items: [
      {
        title: '"Agora" no alto do Dashboard',
        text: 'Um cartão grande com a coisa mais importante do momento e o botão que resolve. Resolveu, aparece a próxima; "Depois" tira da frente só por hoje. Embaixo ficam as próximas, e o sino continua com a caixa inteira.',
        go: { label: 'Ver no Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Blocos que só falam quando têm algo a dizer',
        text: 'O que está bem (a saúde toda verde, nenhum aumento de custo, nenhum serviço em alerta) vira um nome na linha "Tudo certo", no pé do Dashboard. Um clique abre o bloco. Em Dashboard do meu jeito dá para mostrar sempre todos.',
      },
      {
        title: 'O Dashboard acompanha o dia',
        text: 'De manhã, a daily e por onde começar no alto; durante o dia, sua tarefa e os agentes; no fim do dia, registrar o dia e passar o bastão. A linha do momento diz por que o Dashboard mudou, deixa espiar os outros momentos e desligar.',
      },
      {
        title: 'Cada tarefa com o seu caminho',
        text: 'No Dashboard, cada tarefa mostra em que ponto está, do código à produção, e só o próximo passo como botão. O resto (editor, onde parei, PR, concluir) fica em "Mais".',
      },
      {
        title: 'Peça ao Maestro',
        text: 'Escreva no alto do Dashboard o que quer fazer: "sobe o #4521 para homologação", "foco 30 min", "registrar o dia". O Maestro mostra o que vai fazer antes de fazer, e o que não é pedido vira busca.',
      },
    ],
  },
  {
    version: '0.29.0',
    items: [
      {
        title: 'Menu revisto',
        text: 'O Dashboard tem o painel e o Plano da semana. Entregas tem Subidas, Ambientes e Pipelines. Inteligência tem Agentes, Cérebro (com o Primeiro dia dentro), Custos e Qualidade, que antes se chamava Aprender. Os links antigos continuam abrindo o lugar certo.',
        go: { label: 'Ver em Qualidade', to: { screen: 'learning' } },
      },
      {
        title: 'Uma caixa só: "Precisa de mim"',
        text: 'Aprovações, PRs para revisar, prazos, novidades e avisos ficam juntos no sino, com filtros. O Dashboard mostra os 5 primeiros e "Ver tudo" abre a caixa.',
      },
      {
        title: 'Desligar o que você não usa',
        text: 'Em Ajustes › Funções, desligue o que não faz parte do seu trabalho (Cérebro, Custos, Ambientes, voz e outras). Some do menu, do Dashboard e do passeio; liga de novo quando quiser.',
        go: { label: 'Abrir as Funções', to: { screen: 'settings', part: 'functions' } },
      },
      {
        title: 'Custo num lugar só',
        text: 'Custos tem tudo: o uso do Copilot, a média por vez de cada trabalho da IA, em quê cada tarefa gastou e a AWS por sistema. Agentes, a tarefa e o Dashboard mostram só o número, com o link para Custos.',
        go: { label: 'Ver em Custos', to: { screen: 'costs' } },
      },
      {
        title: 'Uma palavra para cada coisa',
        text: 'O app usa as mesmas palavras do glossário em todo lugar: Subida, Subir para homologação, card, pedido. O glossário mostra também as palavras que o Maestro não usa.',
        go: { label: 'Abrir o glossário', to: 'glossary' },
      },
      {
        title: 'O que mudou desde que você abriu',
        text: 'Ficou umas versões sem abrir? Esta janela junta tudo num resumo só, separado pelo lugar onde cada coisa fica, e "Mostrar onde ficam" leva você a cada lugar novo, um por vez.',
      },
      {
        title: 'Pôr à prova: conferir de verdade',
        text: 'Em Conexões, "Conferir de verdade" faz uma leitura inofensiva em cada serviço (Azure, Teams, agenda, AWS, Datadog, bancos, IA) e diz em verde, amarelo ou vermelho o que funciona e o que falta, como "Falta permissão: ce:GetCostAndUsage".',
        go: { label: 'Abrir Conexões', to: { screen: 'connections' } },
      },
      {
        title: 'Modo ensaio por conexão',
        text: 'Ligue o ensaio no Azure, no Git, no Teams ou na agenda e use o app normalmente: o que seria escrito lá fora (post no grupo, estado do card, push) não sai, e aparece em "O que o ensaio segurou" com o que iria junto.',
      },
      {
        title: 'O que já rodou de verdade',
        text: 'Uma lista, guardada só neste computador, de cada função do app que já rodou com dados reais: nunca usada, funcionou ou falhou da última vez, com o motivo.',
      },
      {
        title: 'Diagnóstico de todas as conexões',
        text: '"Gerar diagnóstico" agora cobre também Teams, AWS, Datadog, bancos e o atualizador, sem senhas nem tokens, para mandar a quem ajuda.',
      },
      {
        title: 'Dashboard pronto por papel',
        text: 'Escolha Dev, QA, PO ou Líder e o Dashboard se monta com os blocos de cada papel: o QA vê homologação e saúde, o PO vê projetos e prazos, o líder vê o time e os custos. Dá para ajustar depois, como sempre.',
        go: { label: 'Escolher nos Ajustes', to: { screen: 'settings' } },
      },
      {
        title: 'Kit para o time',
        text: 'Em Ajustes, "Kit para o time" baixa um arquivo com o Dashboard do papel do colega, os agentes, os fluxos e os sistemas, sem nenhum segredo. Ele importa em Levar para outro computador.',
      },
      {
        title: 'Quanto o Maestro consulta',
        text: 'Em Conexões, quantos pedidos o app faz a cada serviço por hora e quão perto do limite cada um está. Perto do limite, o Maestro avisa no sino e confere menos vezes; na bateria, confere com metade da frequência.',
        go: { label: 'Abrir Conexões', to: { screen: 'connections' } },
      },
      {
        title: 'Mais fácil de usar para todos',
        text: 'Todas as telas foram conferidas nos dois temas e no celular: contraste melhor, nomes de botão que o leitor de tela lê igual ao que aparece, alvos de clique maiores e "Pular para o conteúdo" no primeiro Tab.',
      },
    ],
  },
  {
    version: '0.28.0',
    items: [
      {
        title: 'Aba Qualidade na tarefa',
        text: 'Cada tarefa ganhou a aba Qualidade: a lista do que é pronto para o tipo do card, os critérios de aceite em testes, quem pode ser afetado pela mudança e o tamanho do PR com a revisão que o risco pede.',
      },
      {
        title: 'Critérios viram testes antes do código',
        text: 'Quando a tarefa começa, a IA transforma os critérios de aceite em cenários (dado que, quando, então) e em testes automáticos que ainda falham. Um botão cria os arquivos na branch, sem passar por cima de nenhum.',
      },
      {
        title: 'Pronto de verdade antes da homologação',
        text: 'A subida para homologação confere a lista de pronto do tipo do card. Você muda a lista em Ajustes, em "O que é pronto", e escolhe se ela segura a subida ou só avisa.',
        go: { label: 'Abrir os Ajustes', to: { screen: 'settings' } },
      },
      {
        title: 'Quem é afetado, PR pequeno e revisão pelo risco',
        text: 'O Maestro procura o que a branch muda nos outros repositórios e no Cérebro, avisa quando o PR passa de 400 linhas e sugere como dividir. Risco baixo pede só a IA e um ok rápido; risco alto pede duas pessoas.',
      },
      {
        title: 'Primeiro os testes do que mudou',
        text: 'Na revisão antes do PR, os testes ligados aos arquivos mudados rodam primeiro e respondem em minutos. A suíte inteira vem logo depois.',
      },
    ],
  },
  {
    version: '0.27.0',
    items: [
      {
        title: 'Vários agentes ao mesmo tempo',
        text: 'Antes, um agente automático trabalhava por vez. Agora até 3 (você escolhe de 1 a 6) trabalham juntos, cada um na sua cópia do repositório. Em Agentes › Agora dá para ver quem está trabalhando e quem espera vaga.',
        go: { label: 'Ver em Agentes', to: { screen: 'agents' } },
      },
      {
        title: 'Ambiente de teste por PR, com o custo à vista',
        text: 'Em Entregas › Ambientes, ligue um ambiente temporário para testar um PR. Quem cria é a pipeline do seu time; o Maestro mostra quanto está custando no mês e desliga sozinho o que ficou sem uso, passou do tempo, teve o PR fechado ou chegou no fim do dia.',
        go: { label: 'Ver em Ambientes', to: { screen: 'environments' } },
      },
      {
        title: 'Fatiar o card grande',
        text: 'Numa tarefa grande, "Propor as partes" divide o card em partes que sobem sozinhas, com a ordem entre elas. Você revisa e cria os cards filhos no Azure com um clique.',
      },
      {
        title: 'Plano da semana',
        text: 'No Plano da semana, o Maestro olha os cards abertos do time e sugere quem pega cada um e o que pode andar junto sem esbarrar na mesma pasta. Um card só passa para alguém quando você clica.',
        go: { label: 'Ver o plano', to: { modal: 'week-plan' } },
      },
      {
        title: 'Primeiro dia de quem chega',
        text: 'No Primeiro dia (botão no alto do Cérebro), monte um roteiro para quem acabou de chegar: como rodar o sistema, onde fica cada coisa, regras, quem sabe o quê e uma primeira tarefa pequena.',
        go: { label: 'Ver o guia', to: { modal: 'first-day' } },
      },
    ],
  },
  {
    version: '0.26.0',
    items: [
      {
        title: 'Bancos de dados',
        text: 'Em Ajustes › Conexões dá para cadastrar bancos MySQL, MariaDB, Aurora e PostgreSQL, ou trazer as conexões do DBeaver com a senha direto para o cofre. Cada banco diz o ambiente, e produção pede um ok antes de chegar aos agentes.',
        go: { label: 'Abrir as Conexões', to: { screen: 'connections' } },
      },
      {
        title: 'Agentes consultam o banco, só lendo',
        text: 'Os agentes podem consultar os bancos liberados. O Maestro confere o SQL e abre uma transação só de leitura, com limite de linhas e de tempo. Cada consulta fica em "Consultas feitas" e em "O que o Maestro fez".',
      },
      {
        title: 'Analisar com o banco',
        text: 'Na aba Agentes da tarefa, o analista de dados responde a pergunta do card consultando os bancos que você escolher, e mostra as consultas que usou.',
      },
    ],
  },
  {
    version: '0.25.0',
    items: [
      {
        title: 'O Maestro se atualiza sozinho',
        text: 'Quando sai uma versão nova, o app baixa sem atrapalhar e mostra "Atualizar" no alto. Instala ao fechar, ou na hora com "Reiniciar e atualizar". Depois, estas Novidades aparecem.',
        go: { label: 'Ver em Ajustes', to: { screen: 'settings' } },
      },
      {
        title: 'Seus ajustes em outro computador',
        text: 'Em Ajustes, "Exportar ajustes" guarda num arquivo os agentes, os fluxos, o Dashboard do meu jeito, os congelamentos e os repositórios escolhidos. No outro computador, "Importar" e escolha o que trazer. Senhas e tokens nunca vão no arquivo.',
        go: { label: 'Ver em Ajustes', to: { screen: 'settings' } },
      },
      {
        title: 'Aviso antes de a conexão cair',
        text: 'Em Conexões, "Vencimentos e avisos" mostra quando o login da AWS vence, os tokens perto do fim (você diz a data), a cota do Copilot e os agentes da pipeline desligados. O que pede atenção também vai para o sino.',
        go: { label: 'Ir para Conexões', to: { screen: 'connections' } },
      },
      {
        title: 'Segredo barrado antes do PR',
        text: 'Antes de abrir o pull request, de "Enviar" e de um agente publicar uma correção, o app procura chave da AWS, senha, connection string e tokens no que mudou. Se achar, para o envio e mostra o arquivo e a linha na tarefa.',
      },
    ],
  },
  {
    version: '0.24.0',
    items: [
      {
        title: 'Painel de custos',
        text: 'Em Inteligência › Custos: quanto a IA gastou no mês, a previsão até o fim do mês, o custo de IA por entrega e para onde o dinheiro foi (trabalho, sistema, tipo de card e tarefa), com os gráficos dia a dia.',
        go: { label: 'Abrir Custos', to: { screen: 'costs' } },
      },
      {
        title: 'Orçamento da IA com aviso',
        text: 'Diga em Ajustes quanto a IA pode gastar por mês. Quando o gasto chega perto, ou está no ritmo de passar, o sino avisa.',
        go: { label: 'Definir o orçamento', to: { screen: 'settings' } },
      },
      {
        title: 'Onde o trabalho espera',
        text: 'Em Inteligência › Aprender: quanto tempo suas tarefas ficaram em cada etapa, quanto disso foi espera (revisão, homologação, a próxima subida, outra pessoa) e o maior gargalo da semana, com uma dica do que ajuda. Conta em horas úteis, sem cronômetro.',
        go: { label: 'Abrir Aprender', to: { screen: 'learning' } },
      },
      {
        title: 'O bug que voltou',
        text: 'Quando aparece um bug num sistema que recebeu uma entrega há pouco, o Maestro mostra de qual entrega ele pode ter vindo. Você confirma, e o retrabalho por sistema mostra onde faltam testes.',
        go: { label: 'Abrir Aprender', to: { screen: 'learning' } },
      },
      {
        title: 'A revisão que aprende',
        text: 'Os comentários que se repetem nas revisões viram regras do time. Aprovada, a regra passa a ser cobrada pelo Revisor de código e fica guardada no Cérebro.',
        go: { label: 'Ver as regras', to: { screen: 'learning' } },
      },
    ],
  },
  {
    version: '0.23.0',
    items: [
      {
        title: 'Sala de guerra do incidente',
        text: 'Ao aceitar um erro em produção, o Maestro abre a sala de guerra: linha do tempo montada sozinha (alarme, Subida suspeita, o que cada um fez), botões de rollback e hotfix e a mensagem de status pronta para colar no Teams, com lembrete a cada 30 minutos.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Relatório pós-incidente',
        text: 'Ao encerrar o incidente, a IA escreve o que aconteceu, o impacto, a causa e as ações. Cada ação vira card no Azure com um clique.',
      },
      {
        title: 'Script de banco com volta',
        text: 'No "O que sobe", cada script de banco precisa do script que desfaz. A IA sugere, você confere e salva. Sem ele, a Subida espera. No rollback, os scripts de volta vêm na ordem certa.',
      },
      {
        title: 'Hotfix guiado',
        text: 'Num bug urgente, o botão "Começar hotfix" cria a branch a partir da produção, sobe fora da data com o motivo registrado e, no fim, leva a correção de volta para a dev.',
      },
      {
        title: 'Custo da AWS por sistema',
        text: 'Um bloco novo no Dashboard mostra quanto cada sistema custou na semana pelo Cost Explorer, e avisa quando o custo sobe muito depois de uma Subida. Precisa da tag de custo dos recursos (AWS_CUSTO_TAG).',
      },
    ],
  },
  {
    version: '0.22.0',
    items: [
      {
        title: 'Homologação aprovada pelo grupo do Teams',
        text: 'Cada funcionalidade em homologação vai para o grupo do Teams que você escolher, com o roteiro de teste em Excel e quem pediu. Quem testa responde ali: "aprovado" (ou 👍, ou a planilha toda "Passou") libera para produção; "falhou" volta a tarefa para você e vai como comentário no card.',
        go: { label: 'Escolher o grupo', to: { screen: 'connections' } },
      },
      {
        title: 'Dashboard equilibrado',
        text: 'A coluna da esquerda virou abas: Minhas tarefas, Parado e prazos e O time. O Check-in e o Meu dia foram para a direita, e cada bloco da direita recolhe pela setinha do canto. O app lembra.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Três ações no alto e "Mais ações"',
        text: 'À vista ficam Anotar pedido, Check-in e Agendar Subida. Foco, pipeline, homologação e o aviso ao time estão em "Mais ações", e todas aparecem no Ctrl K com a tecla de cada uma.',
      },
      {
        title: 'Tarefa e Agentes em abas',
        text: 'A tarefa abre no Resumo, com o próximo passo em destaque; Agentes, Detalhes e Custo e histórico ficam nas outras abas. A tela de Agentes tem Agora, Fluxos, Agentes e modelos, O que fazem sozinhos e Gastos.',
        go: { label: 'Ver os Agentes', to: { screen: 'agents' } },
      },
      {
        title: 'Atalhos de teclado',
        text: 'N anota um pedido, C abre o check-in, F liga o foco, J e K andam pelas tarefas e Enter abre. Aperte ? para ver a lista.',
      },
      {
        title: 'Compacto ou confortável, e voltar onde estava',
        text: 'Em Ajustes você escolhe a densidade e o tamanho da letra. Ao abrir, o app volta para a tela, a aba, o filtro de sistema e a rolagem de quando você fechou.',
        go: { label: 'Abrir os Ajustes', to: { screen: 'settings' } },
      },
    ],
  },
  {
    version: '0.21.0',
    items: [
      {
        title: 'A Hoje saiu: tudo fica no Dashboard',
        text: 'O menu ficou com quatro lugares: Dashboard, Entregas, Inteligência e Ajustes. As tarefas, os pedidos e o que precisa de você já estavam no Dashboard; o que só existia na Hoje veio junto.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Novidades no alto do Dashboard',
        text: 'O que mudou desde o seu último "Visto" e por onde começar, com a IA pondo em ordem. Está também no modo Simples.',
      },
      {
        title: 'Avisos na linha de cada tarefa',
        text: 'Build quebrado com "Ver por que quebrou", branch atrás da develop com "Atualizar", correção da IA pronta, card que mudou e pendências aparecem na própria tarefa em "Minhas tarefas".',
      },
      {
        title: '"Por onde começo?" e "Atualizar cards"',
        text: 'Sem tarefa atual, o Dashboard sugere uma com o porquê e o primeiro passo, e mostra seu tempo livre pelo calendário. "Atualizar cards" fica no alto de "Minhas tarefas".',
      },
      {
        title: 'PRs para revisar com a IA',
        text: 'Clique em "PRs para revisar" no Dashboard para ver o que a IA achou de cada PR, pedir uma revisão nova, votar e usar o "Explica pra mim".',
      },
      {
        title: 'Avise quem pediu: chegou em produção',
        text: 'Quando o pedido de alguém chega em produção, o Maestro prepara a mensagem com o texto das notas de versão e o jeito de usar. Você confere, copia e cola no Teams. Aparece na tarefa, em "Para aprovar" e no sino.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Roteiro da demo da sprint',
        text: 'Em Entregas › Subidas, "Roteiro da demo" junta o que subiu no período, quem pediu cada coisa, a ordem sugerida e o que mostrar. Copie ou baixe para a reunião.',
        go: { label: 'Ir para Subidas', to: { screen: 'promotions' } },
      },
      {
        title: 'Wiki que se atualiza',
        text: 'Quando uma feature chega em produção, a IA propõe como a página do sistema na wiki do Azure DevOps fica. Você vê o que muda, ajusta e publica; nada vai sem você.',
      },
      {
        title: 'Pergunte ao histórico no Ctrl K',
        text: 'Escreva uma pergunta, como "o que subiu na quinta?" ou "quem aprovou o #4521?". A resposta vem das subidas, tarefas, commits e do Cérebro, com o link de cada fonte.',
      },
    ],
  },
  {
    version: '0.20.0',
    items: [
      {
        title: 'Datadog conectado',
        text: 'Conecte o Datadog com um token em Ajustes › Conexões. O Maestro só lê: a saúde de cada serviço e os erros da última hora vão para o Dashboard.',
        go: { label: 'Ir para Conexões', to: { screen: 'connections' } },
      },
      {
        title: 'Monitor em alerta vira card de bug',
        text: 'Um monitor do Datadog que entra em alerta aparece em "Erros em produção", com os erros dos logs do serviço, e vira card de bug com um clique.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Os agentes consultam o Datadog',
        text: 'Ao investigar um bug, os agentes leem logs, métricas e traces pelo MCP do Datadog, só com as ferramentas de leitura.',
      },
    ],
  },
  {
    version: '0.19.0',
    items: [
      {
        title: 'Menu com 5 lugares',
        text: 'Dashboard, Trabalho, Entregas, Inteligência e Ajustes. Lugares com mais de uma parte mostram abas embaixo do título; Ajustes virou perguntas, com o Avançado e uma busca.',
        go: { label: 'Ir para Ajustes', to: { screen: 'settings' } },
      },
      {
        title: 'O Dashboard do seu jeito',
        text: 'Escolha Simples, Completa ou "Do meu jeito", e esconda ou mude a ordem dos blocos em "Personalizar".',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Passeio da primeira vez',
        text: 'Um passeio guiado mostra cada parte do Dashboard. Dá para pular e rever quando quiser pelo "?" no topo ou em Ajustes.',
      },
      {
        title: 'Sino com a caixa de avisos',
        text: 'Os avisos ficam guardados para ler depois, com silenciar por tipo. Na outra aba, o que o Maestro fez sozinho, com Desfazer.',
      },
      {
        title: 'Meu dia',
        text: 'Um painel no Dashboard com a daily pronta para colar, as horas para lançar no card, a semana em números e a passagem de bastão.',
        go: { label: 'Abrir o Dashboard', to: { screen: 'control' } },
      },
      {
        title: 'Parado e prazos, e modo foco',
        text: 'Pedidos ganham prazo e cobrança pronta para copiar; uma tarefa pode esperar o card de outro time, que o Maestro vigia. "Foco por 1h" segura os avisos e marca o calendário.',
      },
      {
        title: 'O que sobe na Subida',
        text: 'Clique numa Subida agendada para ver tudo o que vai para produção: cards, pacotes, scripts de banco e commits, com "Copiar tudo".',
        go: { label: 'Ver as Subidas', to: { screen: 'promotions' } },
      },
      {
        title: 'Erro em produção vira card',
        text: 'Um alarme de produção aparece no Dashboard com os erros do log e vira card de bug com um clique.',
      },
      {
        title: 'Estimativa e bibliotecas',
        text: 'Cada tarefa mostra quanto as parecidas levaram, pelo seu histórico. Em Ambientes, as bibliotecas desatualizadas ou com falha, e um agente que atualiza testando.',
        go: { label: 'Ver Ambientes', to: { screen: 'environments' } },
      },
      {
        title: '"O que é isso?" em cada bloco',
        text: 'O "?" ao lado de cada título explica em uma frase o que o bloco mostra e o que fazer com ele, e leva ao glossário com as palavras do app.',
        go: { label: 'Abrir o glossário', to: 'glossary' },
      },
      {
        title: 'Telas vazias que explicam',
        text: 'Quando falta uma conexão ou ainda não há nada, o bloco diz por quê e traz o botão para resolver, em vez de ficar em branco.',
        go: { label: 'Ver as Conexões', to: { screen: 'connections' } },
      },
      {
        title: 'Novidades desta versão',
        text: 'Depois de cada atualização, esta janela mostra o que mudou e onde clicar. Dá para rever em Ajustes.',
        go: { label: 'Ir para Ajustes', to: { screen: 'settings' } },
      },
    ],
  },
];

export const whatsNewTexts = {
  title: 'Novidades desta versão',
  version: (version: string) => `Versão ${version}`,
  intro: 'O que mudou desde a última vez que você abriu o Maestro.',
  ok: 'Entendi',
  /** Em Ajustes. */
  again: 'Novidades desta versão',
  againHint: 'Mostra de novo o que mudou nas últimas versões do Maestro.',
  replay: 'Ver as novidades',
  /** Quando a pessoa pede para ver e não há nota nenhuma. */
  none: 'Ainda não há notas de versão para mostrar.',
  /** Quem pulou versões: um resumo só, juntando todas. */
  catchUpTitle: 'O que mudou desde que você abriu',
  catchUpIntro: (count: number, versions: number) =>
    `${count} ${count === 1 ? 'novidade' : 'novidades'} de ${versions} versões, num resumo só e separadas pelo lugar do app onde ficam.`,
  singleIntro: (version: string) => `O que chegou na versão ${version}, separado pelo lugar do app onde fica.`,
  places: {
    room: 'No Dashboard',
    tasks: 'Em Tarefas',
    schedule: 'Em Gestão de release',
    delivery: 'Em Pipelines',
    intelligence: 'Em Inteligência',
    settings: 'Em Ajustes',
    everywhere: 'Em todo o app',
  },
  moreHere: (count: number) => `Mais ${count} aqui`,
  lessHere: 'Mostrar menos',
  /** O passeio curto pelos lugares novos. */
  walk: 'Mostrar onde ficam',
  walkHint: (count: number) => `Um passeio curto por ${count} ${count === 1 ? 'lugar' : 'lugares'}, um de cada vez.`,
  walkLabel: 'Onde ficam as novidades',
  walkStep: (index: number, total: number) => `${index} de ${total}`,
  walkNext: 'Próximo lugar',
  walkBack: 'Voltar',
  walkFinish: 'Terminar',
  walkLeave: 'Sair do passeio',
};
