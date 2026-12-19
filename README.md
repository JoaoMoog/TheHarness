# Maestro

<img src="build/icon.png" width="96" alt="O ícone do Maestro: um M branco com uma batuta amarela, sobre azul">

Um dev regendo vários agentes. Antes chamado **Harness** e depois **Maestro**;
desde a 0.17.0, o nome é Maestro. A pasta de dados continua a mesma
(`%LOCALAPPDATA%\Harness`), e instalar por cima da versão anterior mantém tudo,
inclusive os logins.

Uma mesa de controle para quem toca várias tarefas ao mesmo tempo: anota o que
foi pedido, mostra onde cada tarefa parou, ajuda a subir para Desenvolvimento,
Homologação e Produção sem erro, e deixa ver e rodar as pipelines.

É um aplicativo de computador (Electron). A mesma interface também abre no
navegador.

**Para quem vai usar:** o [guia rápido](docs/guia.html) explica, em linguagem
simples e com os prints das telas, para que o app serve, como funciona, o que
configurar, como instalar e como testar. Abra o arquivo no navegador.

Para quem usa pela primeira vez, o [tutorial em vídeo](docs/video-tutorial/index.html)
mostra o app inteiro, passo a passo, com narração: 18 capítulos, uns 33 minutos.
Abra o arquivo no navegador; dá para pular de capítulo e ler o roteiro em texto.

## O que mudou em cada versão

<!-- gerado:versoes -->
> Gerado da ajuda do app (`npm run docs:gerar`). Versão atual: **0.128.0**.

O que cada versão trouxe, nas mesmas palavras da janela "Novidades da versão" do app.
As versões até a 0.18.0 estão na tabela "Rodadas até a 0.18.0", logo abaixo.

### 0.128.0

- **Telas mais limpas, nada a menos.** O mesmo jeito do "Agora" no resto do app: na tela fica uma linha com o que importa, e o detalhe abre num modal com os botões. A frase de baixo de cada título foi para o "?", o pé do menu diz só "Tudo conectado" quando está tudo bem, e o alto do Dashboard guarda só "Mais ações" (O que eu vejo e "Voltar para uma coisa por vez" moram lá).
- **Dashboard: a semana à vista, o mês no modal.** "O que sobe" mostra a semana; "Ver o mês" abre o calendário inteiro. As pipelines que quebraram não têm mais bloco: o indicador abre a lista.
- **Tarefas e a tarefa aberta mais curtas.** Uma linha por tarefa, com o próximo passo no fim. No painel da tarefa, os commits abrem num modal e Editor, Comentar e Excluir ficam em "Mais". Na tarefa aberta, os avisos (senha no código, de onde veio o bug, arquivo que quebra muito) viram linhas de "Avisos da tarefa".
- **Gestão de release, Agentes, Cérebro, Custos e Qualidade.** O quadro das subidas usa a largura toda e o caminho do card abre no modal; as partes que quase não se usa estão em "Mais". Os agentes parados viram uma fileira, cada fluxo é uma linha e o limite de vagas abre pelo selo. No Cérebro, uma linha por nota. Em Custos, "Para onde vai" tem abas e o aviso do orçamento abre pelo número. Em Qualidade, o painel vazio virou uma linha.
- **Conexões e Ajustes mostram a resposta.** Em Conexões, os bancos são ladrilhos (o usuário que pode escrever continua avisado no ladrilho), cada sistema é uma linha, e "Quanto o Maestro consulta" e "Pôr à prova" abrem em modal. Em Ajustes, "O que é pronto", "Subidas para produção", "Receitas" e "IA local" mostram a resposta atual numa linha; mudar abre o modal.

### 0.127.0

- **O "Agora" ficou curto.** No Dashboard, uma linha por coisa: os erros em produção numa só, a mais importante maior e as próximas embaixo, sem botões espalhados. Um clique em qualquer linha, ou em "Ver detalhes", abre o modal com tudo e os botões que resolvem.

### 0.126.0

- **O que sobe virou o calendário do mês.** No Dashboard, o mês inteiro de segunda a domingo, com as subidas, as emergenciais, as entradas em homologação, os avisos e os dias de produção fechada. As setas mostram o mês de antes e o de depois; um clique no dia abre o quadro das subidas.

### 0.125.0

- **O filtro do alto é por sistema.** Marque um ou mais sistemas (ou "Só este") e o app inteiro mostra só o que é deles: os cards do board de cada um, o código, as pipelines, as Subidas e os serviços no Datadog. "Meus boards" virou isso.
- **Serviços no Datadog por sistema.** Em Conexões, cada sistema diz os serviços dele no Datadog. Vazio, valem os nomes dos repositórios.

### 0.124.0

- **Dashboard com o que importa, de uma olhada.** Oito números no alto, na ordem de importância: o que espera você, erros em produção (e se a última subida piorou), o que sobe e o que falta, homologação, pipelines falhando, tarefas paradas e branches sem uso. Embaixo, a próxima subida, a homologação, o time com quem está travado primeiro, as pipelines que quebraram e as suas tarefas paradas.
- **O custo da AWS saiu do Dashboard.** Fica em Inteligência › Custos, por sistema. O Dashboard mostra só o que pede ação.

### 0.123.0

- **A Sala de controle agora se chama Dashboard.** Mesmo lugar, mesmo conteúdo, nome novo: no menu, no título, na ajuda, no passeio e no glossário.

### 0.122.2

- **O Dashboard cabe com a conversa aberta.** Com a conversa com o Maestro aberta ao lado, o Dashboard se arruma pelo espaço que sobra: menos colunas e indicadores em duas linhas, em vez de espremer o "Agora".

### 0.122.1

- **A resposta que destrava a tarefa também fica na memória.** Em "Antes de começar", escreva o que responderam antes de "Pode começar". O Maestro guarda isso no Cérebro (se valer para o futuro) e anota no histórico da tarefa.

### 0.122.0

- **O Cérebro virou só a memória do Maestro.** O mapa saiu. O Cérebro agora é uma lista do que o Maestro sabe: o que espera você conferir, o que ele aprendeu na semana (com Desfazer), todas as notas e o que ele leu dos repositórios.
- **O que você conta na conversa fica guardado.** Conte ao Maestro como as coisas funcionam ("lembra que o Pagamentos manda as baixas para o SAP") e ele guarda, depois de conferir que não é segredo, dado pessoal nem coisa do dia. A resposta mostra o que ficou, com "Esquecer". As suas respostas às perguntas dos agentes nas tarefas já viravam nota.
- **O que se aprende num sistema vale no sistema ligado a ele.** Uma nota do Pagamentos que fala do SAP agora vai junto também com as tarefas do SAP. Os agentes leem a memória antes de trabalhar em qualquer tarefa.

### 0.121.0

- **Compartilhe a sua configuração com o time.** Em Ajustes › Compartilhar, "Exportar configuração" salva num arquivo o seu jeito de trabalhar: projetos, boards, repositórios e branches, agentes, Dashboard e o resto. Quem recebe clica em "Aplicar configuração" (também nos Primeiros passos) e o Maestro fica igual. Os projetos que faltam já vêm marcados ao entrar no Azure. Logins e tokens nunca vão.

### 0.120.0

- **"+ Subir": primeiro o repositório, depois a branch.** Escolha o repositório e a branch vem da lista dele, no Azure. Escolhida a branch, o Maestro acha a tarefa e o card ligados a ela e sobe com as conferências; sem card, roda só a pipeline e oferece criar o card.
- **O quadro mostra as tarefas.** Na Gestão de release, cada coluna mostra a tarefa ou o card, não o nome da branch. Ao clicar, o lado mostra do que se trata: a descrição, o que muda e os critérios de pronto.

### 0.119.1

- **Indicadores com o nome inteiro.** No notebook, o nome de um indicador que não cabe numa linha passa para a segunda, em vez de ficar cortado. Os números continuam alinhados.

### 0.119.0

- **O Dashboard ficou arrumado e fixo.** Cada cartão tem o seu lugar. No monitor grande são três colunas: ambientes e próximas subidas, o "Agora" e o time. No notebook o time fica embaixo das subidas. Mover os cartões à mão saiu; aumentar e diminuir pelo canto continua.
- **Serviços no Datadog virou um número.** No alto do Dashboard, ao lado dos outros indicadores: quantos serviços pedem atenção e quantos estão em alerta. Um clique abre a lista inteira.

### 0.118.0

- **Filtrar e agrupar por Iniciativa e Épico.** Em Tarefas, o botão "Iniciativa / Épico" mostra só o que está dentro das que você marcar, nas suas tarefas e em "Todo o board". Em lista, "Agrupar" junta tudo por Iniciativa ou por Épico.

### 0.117.1

- **O Cérebro abre com "Meus boards" escolhido.** Com um board escolhido no cabeçalho, o Cérebro ficava todo branco. Agora ele abre com as notas dos sistemas do seu board. E se alguma tela der erro, aparece um aviso no lugar dela, com "Tentar de novo", em vez de a tela ficar branca.

### 0.116.0

- **Gestão de release: tudo o que sobe numa tela.** Subidas, Entregas e Ambientes viraram um lugar só no menu. No alto, a linha vermelha diz o que ainda não pode ir para produção; embaixo, quatro colunas de bater o olho: Entrando, Homologando, Pronto e Vai subir. Clique num card para ver o caminho dele (card, branch, PR, pipeline, ambiente) e o próximo passo.
- **"+ Subir": branch, pipeline e etapas.** Escolha para onde, a branch (da tarefa ou qualquer outra), a pipeline e as etapas que rodam. Homologação já vem até a etapa de homologação e sobe na hora, sem horário. Produção sobe das 18 h em diante; antes disso a Subida fica marcada como emergencial e pede o motivo.
- **Só sobe o que deve.** Ao montar a Subida, o Maestro confere cada commit: merge vindo de homologação, card que não está na Subida ou tarefa sem de acordo seguram a Subida até você ver e aceitar com um motivo.
- **Pipelines ficou separado.** O lugar Pipelines continua no menu, com a última execução de cada uma. As bibliotecas, os ambientes de teste por PR, o histórico e as branches mortas estão nas partes da Gestão de release.

### 0.115.0

- **O Dashboard virou o painel dos ambientes.** Logo abaixo dos indicadores, os três ambientes: quantas tarefas estão em desenvolvimento, homologação e produção, o que está subindo e o que parou. Ao lado, as próximas subidas da semana num calendário. Um clique leva às Subidas.
- **O time numa linha por pessoa.** No Dashboard, cada pessoa do time numa linha só, com o que está fazendo agora. Um clique mostra tudo da pessoa; "Ver o time todo" abre as frentes e as branches num modal.
- **Minhas tarefas mora na tela Tarefas.** A lista saiu do Dashboard: as tarefas ficam na tela Tarefas, agora com o botão do próximo passo em cada linha (Começar, Criar card, Subir). A tarefa de agora continua em "Voltar para uma coisa por vez".

### 0.114.0

- **Enfeites: Natal e Agentes.** Em Ajustes, escolha um enfeite. O Natal põe neve caindo por baixo das telas, luzinhas no alto, gorro no Maestro e veste o sino, o Anotar e o Aprovar (que solta flocos). No Agentes, de vez em quando um agente atravessa o pé da tela, e às vezes dois saem no tapa. Nada muda de lugar.

### 0.113.0

- **O board inteiro na árvore de Tarefas.** Embaixo dos Épicos agora vêm as Features e, embaixo delas, as User Stories e os Bugs, de qualquer pessoa e de todas as colunas. O que não tem tarefa sua começa recolhido: abra para ver o nível de baixo.

### 0.112.0

- **Todo o board em Tarefas.** Em Tarefas, o lugar "Todo o board" mostra os cards de todo mundo: filtre por vários estados do Azure de uma vez, por pessoa, pelos sem responsável e pelo ano. Escolha um ou vários cards e ponha um responsável; só vai ao Azure depois do "Confirmar".
- **Cada linha com a cor do tipo.** Na árvore das tarefas, a linha da Iniciativa ganha um tom roxo, a do Épico o tom do Épico, a da Feature o dela, e assim por diante: fica mais fácil ver onde cada coisa está.

### 0.111.0

- **Todas as Iniciativas e Épicos do board.** A árvore de Tarefas traz todas as Iniciativas e Épicos do board, de todas as colunas (Backlog até Done), mesmo sem tarefa sua dentro. Cada um mostra a coluna em que está; os prontos ficam no fim.

### 0.110.0

- **O Dashboard numa tela só.** Na tela larga, o Dashboard inteiro cabe sem rolar a página: indicadores no alto e, embaixo, as tarefas, o "Agora" e o resto em colunas que rolam por dentro. As ações ficam na linha do título.

### 0.109.0

- **Dashboard com indicadores.** No alto do Dashboard, seis números grandes: tarefas, o que espera você, erros em produção, pipelines, homologação e a próxima subida. Cada um abre o detalhe. Saíram a frase do dia e a faixa das Subidas.
- **Tarefas em lugares.** Board, pedidos sem card, sessões do VS Code e trabalho sem card viraram indicadores no alto de Tarefas. Um clique mostra só aquele lugar, sem o scroll gigante.
- **Sem a Saúde por repositório.** O bloco saiu do Dashboard. Pipelines falhando aparecem no indicador; os serviços do Datadog continuam no bloco deles.

### 0.108.0

- **E-mail que te marca vira pedido.** O login do Microsoft 365 agora lê o Outlook: o e-mail que te cita com @, ou é só para você, entra em Tarefas ao lado dos do Teams, com o link para abrir. Agradecimento, robô e comunicado para todos ficam de fora; o X desconsidera.
- **Só leitura.** O Maestro não responde, não move nem marca e-mail como lido. O card no Azure só sai com o seu ok. A TI precisa dar a permissão Mail.Read ao aplicativo.

### 0.107.0

- **Clique numa subida do quadro.** Cada subida do quadro abre um resumo: o card, o caminho até produção, o que mudou e onde ela está agora.
- **Onde está, conferido no git.** "Conferir onde está" busca as branches e diz se o trabalho já está na homologação e em produção. Só lê; no quadro aparece "Já está em produção".
- **Branches mortas.** No fim de Subidas, "Procurar branches mortas" lista as que já foram para produção ou estão paradas há mais de 60 dias. Apagar vira um pedido em "Para aprovar".

### 0.106.0

- **Meus boards, no alto da tela.** Marque em quais boards do projeto dos cards você trabalha. Tarefas, card novo, time, pipelines e Subidas passam a mostrar só o que é deles. "Todos" volta a mostrar tudo.

### 0.105.0

- **Agendar subidas no menu.** Um lugar só para marcar subidas, logo abaixo de Tarefas. Escolha homologação ou produção, o que sobe e um horário da semana.
- **Cada horário diz se dá.** Verde dá, amarelo dá com atenção, vermelho já tem alguém (um aviso de homologação do time ou outra subida perto) e cinza está fechado. Clique para ver o motivo; "Agendar" abre o modal de sempre já com a hora.

### 0.104.0

- **Sessões do VS Code mais curtas.** Cada sessão mostra como título o que você pediu ao Copilot, limpo, e uma linha com ícones (quando, pedidos, repositório, commits). "Parece o pedido de..." só aparece quando o assunto bate de verdade.

### 0.103.0

- **Cada bloco do Dashboard do tamanho que você quiser.** Arraste o canto de baixo, à direita, de qualquer bloco (o Agora, a Saúde, a esteira, a coluna da esquerda) para aumentar ou diminuir. O app lembra. Dois cliques no canto, ou o botão de voltar ao lado dele, devolvem o tamanho de sempre.

### 0.102.1

- **Erros do Datadog dizem a fila e a função.** O nome do monitor vem com os valores do grupo que disparou ({{queuename.name}} vira a fila de verdade). Cada fila em alerta é um erro próprio, e o nome cabe em até duas linhas.

### 0.102.0

- **Pedido do Teams só de conversa individual.** Grupos ficam de fora (menos o de homologação, que traz as respostas de teste). Mensagem curta sem dizer o trabalho ("viu?", "e aí?") também não entra.
- **Pedidos soltos em páginas, com o X para desconsiderar.** Em Tarefas e Minhas tarefas, 5 por página. O X tira o pedido da lista sem criar nada; Recusar em "Para aprovar" faz o mesmo.

### 0.101.0

- **Subidas numa faixa só.** Logo abaixo da esteira, no Dashboard: quantas estão em teste, quantas têm de acordo, a próxima Subida e os choques. Um clique abre o calendário da semana e o caminho até produção, do time todo.
- **Homologação sem quebrar a dos outros.** O "Subir para homologação" ensaia a junção neste computador (a homologação de agora + a sua branch, build e testes) e tem a opção "Entrar na fila": um por vez em cada repositório, e choque ou teste quebrado volta para você sem abrir nada.
- **Os testes pegam defeitos?.** Um botão planta pequenos defeitos nas linhas que a tarefa mudou e mostra quantos os testes pegaram. Na Subida, o aviso "testada junto com" mostra o que passou no teste ao lado de algo que não vai subir.
- **Dois modelos de IA.** Em Agentes › Modelos de IA: um para código (de fábrica, Copilot Fusion High) e um para o resto (de fábrica, Claude Haiku 5.5). Dá para trocar os dois.

### 0.100.0

- **Esteira de várias tarefas.** Em Tarefas, toque em "Várias", marque as tarefas e mande para a esteira. Cada uma parte de produção num lugar separado e os agentes planejam e escrevem o código juntas, com o Copilot Fusion High (dá para trocar o modelo).
- **Você vê onde cada uma parou.** Uma linha por tarefa, com a equipe de mascotes em seis paradas: planejar, código, enviar, pipeline, teste na dev e homologação. A mão levantada mostra quando é com você.
- **Nada sai sem o seu ok.** Pronto o código, o Maestro já escolhe a pipeline (você troca) e espera o seu ok para enviar e rodar até a dev. Depois abre a dev, confere pelos critérios do card e chama você para levar à homologação.

### 0.99.0

- **Conexões em cartões pequenos.** Cada conexão virou um cartão com uma bolinha de como está e uma linha só. Um clique abre o resto (entrar, testar, sair) num modal.
- **Menos coisa em cada tela.** Agentes tem duas abas (Agora e Equipe). Em Tarefas, os filtros ficam numa linha e os botões no "Mais". Custos mostra um gráfico só e a AWS recolhida. Os blocos de Qualidade recolhem com o número no título.
- **Ajustes e tarefa mais curtos.** O que quase ninguém muda nos Ajustes foi para "Mais opções" em cada grupo. Na tarefa, o estado no Azure e a revisão ocupam uma linha cada; os filhos e o resumo da revisão abrem num clique.

### 0.98.0

- **A tarefa ficou mais enxuta.** Eram cinco abas, agora são três: Resumo, Agentes e qualidade, e Detalhes (com o custo e o histórico dentro). Esperando alguém, Começar hotfix e Excluir tarefa foram para o "Mais", no alto.
- **A equipe fica à vista.** Os mascotes dos agentes ficam ao lado das abas da tarefa, em qualquer aba. Parados, esperam a vez; trabalhando, se mexem, e o da vez fala em cima das abas. Um clique neles abre os agentes.

### 0.97.0

- **Os agentes ganharam cara e nome.** Cada agente agora é um mascote: Lia lê o código, Teco reproduz o bug, Zeca corrige, Olga revisa, Bia escreve o roteiro de teste, Nuvi confere a AWS... e o Maestro rege a conversa, com o Maestrinho ajudando a ler.
- **Os agentes trabalham embaixo do card.** Depois de "Fazer agora" e "Começar com o agente", a equipe aparece embaixo do próprio card, no Dashboard, na tela Tarefas e no Resumo da tarefa. O da vez pula e diz num balão o que está fazendo; dá para parar ou dar o "Pode seguir" dali mesmo.

### 0.96.0

- **O card ganhou um piloto.** Na tarefa, uma faixa diz a próxima etapa do card e o que já está pronto para ela ("Pronto: abrir o PR", com o revisor que conhece o código). Um botão abre o VS Code com o resumo do card copiado para o Copilot. Nada sai sem o seu ok.
- **O Teams conversa com o card.** Recado novo sobre um card vira comentário e critério; a resposta da pendência destrava a tarefa, e quem some há um dia ganha uma cobrança escrita. Quem pediu confirma depois da produção: deu certo fecha o card, não deu volta como pedido.
- **Homologação reprovada já volta com o conserto.** O Maestro lê o que falhou, explica, monta o plano e propõe a tarefa "Corrigir homologação" dentro do card. PR parado há um dia ganha lembrete ao revisor.
- **Aprovar pelo Teams e rascunho que aprende.** No sino, ligue "Aprovar pelo Teams": o resumo do que espera o seu ok chega numa conversa e você responde "aprovar 1 3" do celular, com o Maestro aberto no computador. O rascunho de card aprende o tipo e o lugar que você costuma corrigir.

### 0.95.0

- **Correção vai para o RTB.** Bug, correção e coisa temporária vão para baixo do Épico de RTB: o Maestro reaproveita a Feature de RTB do mesmo assunto ou propõe uma nova ("RTB: ..."), com a validação e a homologação dentro. Trabalho grande ganha Épico ou Iniciativa nova.
- **"Como vai ficar no board" no Criar card.** Antes de criar, o modal desenha a árvore inteira: a Iniciativa, o Épico e a Feature que já existem, com o número, e os cards novos tracejados com o selo "Novo".
- **Reorganizar acha RTB repetido.** Quando dois cards seus de RTB falam da mesma coisa, o Reorganizar pergunta se fecha um e segue no outro. Nada muda sem o seu ok.

### 0.94.0

- **"Onde fica este card?" com o lugar já sugerido.** No Criar card, o tamanho do trabalho fica em quatro botões (Iniciativa, Épico, Feature, História) e o melhor lugar aparece com a trilha inteira: um clique em "Fica aqui". Abaixo, dois parecidos e o card de cima novo, quando falta.
- **Procurar outro lugar em colunas.** Quando a sugestão não serve, "Procurar outro lugar" abre Iniciativas, Épicos e Features lado a lado: clique para descer. A busca pelo número ou nome também procura no Azure.

### 0.93.0

- **Anexos no pedido e no card.** Ao anotar um pedido, use o clipe, cole ou arraste arquivos: PDF, planilha, documento, log, zip e prints. Eles ficam com o pedido e, no "Criar", vão anexados ao card com o nome original. Pedidos do Teams trazem também os arquivos anexados na conversa; se o Maestro não puder baixar algum, o card leva o link.

### 0.92.0

- **"Oi, tudo bem?" do Teams não vira pedido.** Saudação, agradecimento e "pode falar?" ficam de fora antes mesmo da IA ler, e não aparecem em Minhas tarefas nem em Para aprovar. O pedido que vem depois, em outra mensagem, entra normalmente. O que já tinha entrado assim sai sozinho.

### 0.91.0

- **O "Fica dentro de" acha todos os cards de cima.** Antes vinham só os 60 mexidos por último da área do time. Agora vêm as Iniciativas e os Épicos do projeto todo, os pais de cada um e até 500 cards da área; e a busca, pelo número ou nome, procura também no Azure.
- **A IA escolhe o nível pelo tamanho do trabalho.** Projeto grande demais vira Iniciativa, projeto grande vira Épico, um pouco menor Feature, e o resto User Story ou Bug. Quando falta um card de cima, ela propõe os que faltam (marcados "Novo"), e nada vai para o Azure antes do "Criar".

### 0.90.0

- **O agente procura antes de você criar o card.** No "Criar card", o agente olha o board (já existe algo parecido?), os pedidos repetidos, o código, o banco (só leitura), os logs de produção e quanto as parecidas levaram. Você marca o que vai no card, comenta no card que já existe ou junta os pedidos.
- **Card completo: quem pediu, prazo, tarefas e perguntas.** O rascunho já vem com prioridade, quem pediu, prazo, as tarefas de dentro (com Script H/N e pedido ao SRE quando precisa) e até 3 perguntas do que faltou, com respostas para clicar.
- **Rascunhos prontos em "Para aprovar".** Pedidos do Teams (com os prints), sessões grandes do VS Code e reuniões com transcrição viram rascunhos de card. Aprove em lote ou abra para mexer. O card em dia também chega lá: "O que foi feito" e "Como está" novos quando o caminho anda.

### 0.89.0

- **Card da sessão no sistema certo.** O "Criar card" de uma sessão do VS Code escolhe o sistema pelo repositório onde ela mexeu e mostra o porquê. Trocar o sistema refaz o card para o board dele. O "Fica dentro de" filtra por Iniciativa ou Épico e busca por número ou nome.

### 0.88.0

- **Pedidos das sessões fáceis de ler.** Nas sessões do VS Code, "O que você pediu" mostra só o texto que você escreveu, com as quebras de linha certas. Anexos, lembretes e código colado ficam de fora.

### 0.87.0

- **Caminho do card.** Na tarefa, "Caminho do card" mostra em ícones onde o card está: código, PR, pipeline, homologação, Subida, produção, horas e fechado. Um ponto amarelo diz o que falta ligar, com o botão que resolve. "Mostrar no Azure" liga a branch, os commits, as pipelines e os PRs na parte Desenvolvimento do card, com a sua aprovação.
- **Pipeline e PR de fora ligados ao card.** A pipeline que você roda direto no Azure aparece com o card dela (pela branch ou pelo número do card). Quando não dá para saber, a linha pergunta "De qual card?". Branch e PR seus sem card aparecem em "Isso é de qual card?", em Minhas tarefas. Em Rodar, o card já vem escolhido.
- **Do pacote até produção.** No passo a passo da Subida, o número do pacote H/N e do chamado do SRE fica no passo e vira comentário no card. Depois da Subida, o Maestro confere produção por 24 horas e, sem erro novo, propõe o comentário no card. "Fechar o card" junta resumo, concluir, ligações e aviso a quem pediu num lote só, para aprovar.

### 0.86.0

- **Iniciativa, Épico e Feature abrem no Maestro.** Em Minhas tarefas, clicar num card de cima abre uma janela com o que ele é e faz (a descrição e o que precisa ter para terminar), com quem está, a sprint, o estado e os filhos. Um filho abre na mesma janela; nada leva mais ao Azure sem você pedir.
- **Dashboard sem buraco.** Saíram os blocos Projetos e Meu dia (daily pronta, horas no card, passar o bastão e minha semana). O "Agora" foi para o lado das tarefas, em vez de ficar sozinho lá embaixo.

### 0.85.0

- **Resolver com o agente.** Numa correção pontual, "Resolver com o agente" pergunta de qual branch partir (produção, por padrão) e se falta alguma resposta ou alguém para consultar. Sem pendência, o agente começa; com pendência, a tarefa espera e o card pode ir para um estado de pendente no Azure, só com o seu "Aprovar".
- **"Antes de começar" no Dashboard.** No Dashboard de uma coisa por vez, as tarefas que esperam uma resposta aparecem juntas, com quem e o quê. "Copiar pergunta" deixa a mensagem pronta; "Pode começar" põe o agente para trabalhar a partir da branch escolhida.

### 0.84.0

- **A visão do líder: quem está em quê.** "O time agora" deixou de ser uma lista de branches. Cada pessoa aparece com as Features e os cards em que está, até onde cada card chegou (PR, dev, homologação, pipeline) e quando mexeu por último. Dá para ver também por Feature: quem está em cada uma. Com o bloco aberto, o Maestro lê o time a cada minuto.
- **Quem é e quem não é do time.** Em "Quem é do time", o líder tira quem não é do time (ou fica só com quem marcar). Quem sai some da visão do time e da daily, mas continua no aviso de "mexe nos mesmos arquivos".
- **Dois perfis: Analista e Líder.** O Dashboard pronto por perfil agora tem só Analista (vê tudo) e Líder (vê o time e os custos). QA e PO saíram.

### 0.83.0

- **Tempo real nas tarefas.** O Maestro calcula quanto você trabalhou em cada tarefa pelas sessões do VS Code, os commits e as pipelines, só no seu horário. A aba Detalhes mostra a linha do dia. No fim do dia, as horas vão para "Para aprovar": somam no card, baixam o que falta e comentam o resumo. Nada vai sem o seu ok.

### 0.82.0

- **As de hoje escolhidas pelo Copilot.** Ao escolher as de hoje, o Copilot olha o que você está fazendo: as sessões do VS Code, os commits e os cards. Ele já marca até três tarefas, diz o que entregar em cada uma e o dia numa frase. Você confere e começa; nada vai para o Azure.

### 0.81.0

- **Todo card nasce com horas.** Todo card que o Maestro monta vem com o tempo estimado em horas, num número par (8, 10, 12, 16, 24...), como uma pessoa faria a tarefa sem IA, com folga. A estimativa vai para o card e o que falta, pelo andamento, também. Você muda no "Confira antes de criar".

### 0.80.0

- **O card da sessão já nasce no lugar certo.** Em "Criar card" de uma sessão do VS Code, o Maestro escolhe o sistema pelo repositório onde você trabalhou, e o card vai para o board dele. A IA calcula o andamento pelo que já foi feito (commits, testes, PR) e estima as horas da tarefa toda: a estimativa e o que falta vão para o card.
- **"Fica dentro de" com os cards que servem.** A lista mostra só os cards de cima do board no nível certo (um Bug ou uma História fica numa Feature; uma Feature num Épico), os mais parecidos primeiro, já com a escolha da IA. Se nenhum serve, a IA sugere criar uma Feature nova, marcada como "Novo", e o card fica dentro dela. Nada é criado antes do seu "Criar".

### 0.79.0

- **Uma coisa por vez.** O Dashboard mostra a tarefa em que você está, o próximo passo pequeno (o Copilot sugere um de até 15 minutos) e as de hoje. O resto fica a um clique, em "Ver o Dashboard inteiro". Dá para desligar em Ajustes.
- **Trocar de tarefa sem perder o fio.** Antes de trocar, um modal guarda onde você parou e o próximo passo. Se a troca foi por urgência ou por um pedido, a tarefa deixada fica guardada e o Maestro oferece voltar a ela. Ao voltar depois de 20 minutos longe, ele mostra onde você estava.
- **As de hoje, e a ordem só muda se você aceitar.** De manhã, escolha até três tarefas para o dia, com uma para um dia difícil. Quando algo urgente aparece, o Maestro pergunta antes de mudar a ordem. "Anotar para depois" guarda uma ideia sem você sair da tarefa.
- **Menos interrupção.** Os avisos que não são urgentes chegam juntos (11:00 e 15:00, você muda em Ajustes); produção, Subidas e pedidos urgentes chegam na hora. O Dashboard mostra quanto falta até a próxima reunião, pergunta depois de 1 h 30 min na mesma tarefa e, 10 minutos antes de uma reunião, oferece guardar onde você parou. O "Feito hoje" se monta sozinho.

### 0.78.0

- **O card sai completo, escrito pela IA.** Todo card que o Maestro cria passa pelo seu Copilot: de uma fala, de um pedido, de uma tarefa ou de uma sessão do VS Code. O título sai limpo (sem barra, ponto solto nem caminho de arquivo) e a descrição segue um padrão: um resumo, o que foi pedido, o que foi feito e como está, com o andamento em porcentagem. Os critérios de aceite vêm junto.
- **No padrão do board.** Antes de escrever, o Maestro lê os cards mais novos do board escolhido e as sprints do time (só leitura). O card ganha as tags que o time usa, a sprint em que encaixa, início e fim, o esforço no campo do time (Story Points, Effort...) e os campos que todo card do time tem igual, como "Sistema" ou "Value Area". Você confere e muda tudo no "Confira antes de criar"; só o "Criar" manda para o Azure.

### 0.77.0

- **Tarefas tem tela própria.** No menu lateral, "Tarefas" mostra tudo o que você está fazendo: por estado (a fazer, fazendo, homologação, prontas, concluídas), por tipo do card e as que precisam de atenção, com busca por título, número, branch ou Iniciativa, em árvore ou em lista, com páginas. Escolha uma e veja ao lado o card no Azure, onde parou, a branch, os commits e os PRs. O Dashboard continua com o resumo; o "Ver todas" leva para cá.

### 0.76.0

- **Sessões do VS Code ligadas aos cards.** O Maestro acompanha as sessões do Copilot no VS Code (o chat, o modo agente e a janela de agentes) e do Copilot CLI, e liga cada uma ao repositório, à branch, aos commits que você fez enquanto ela durou, ao card e ao pedido do Teams. Ele só lê o que o VS Code guarda neste computador: nada muda lá.
- **Trabalho grande sem card? O Maestro pergunta.** Uma sessão longa (muitos pedidos, horas, muitos arquivos ou commits) sem card aparece numa faixa em Minhas tarefas. Você cria o card (o rascunho de sempre, com o que pediu ao Copilot), liga a uma tarefa que já existe, ou diz que não precisa. "Registrar no card" põe os pedidos, a branch e os commits como comentário no Azure, e espera a sua aprovação.

### 0.75.0

- **Reorganizar traz o board inteiro de uma vez.** Ao abrir, o Reorganizar lê agora do Azure todos os seus cards abertos, inclusive os esquecidos há meses, e pergunta de todos de uma vez, em vez de mostrar alguns e trazer outros a cada vez que você abre.

### 0.74.0

- **Falar funciona de primeira.** O microfone não diz mais "falta o arquivo". Na primeira vez, o Maestro baixa a voz sozinho (uns 260 MB, de uma cópia conferida no GitHub) e depois ela funciona sem internet. O que você falou enquanto isso não se perde: vira texto assim que a voz chega.
- **IA local com "Baixar".** Em Ajustes › IA local, cada modelo que falta tem um botão "Baixar", com o andamento na tela. Trazer os arquivos à mão ficou recolhido, para quem está sem internet.
- **Ajustes revisados.** "Microfone" e "Teste de voz" viraram um cartão só, "Microfone e voz". Saíram dos textos o que já não existe (o check-in, o "pegar mensagem", a divergência entre ambientes e a voz pela AWS).

### 0.73.0

- **O Reorganizar lembra do que você respondeu.** Diga "não sou responsável" (ou "é de outro sistema") e o Maestro não pergunta mais desse card nas próximas vezes. "Deixar como está" segura a mesma pergunta por 14 dias, e o que você contar de um card ("esperando a infra") volta na conversa seguinte. Em "O que eu lembro", no alto da conversa, dá para esquecer. Fica só neste computador.

### 0.72.0

- **Só os pools de agentes dos seus projetos.** O aviso de agentes da pipeline desligados olhava os pools da organização inteira, inclusive os de outros times. Agora só entram os pools que os projetos escolhidos usam; o projeto que só guarda cards fica fora.
- **Aviso só quando há pipeline esperando.** Um pool com agentes desligados só vira aviso quando alguma pipeline dos seus projetos está na fila dele. Sem ninguém esperando, aparece como informação em Conexões, sem tocar o sino.

### 0.71.0

- **Reorganizar o board, conversando.** Em Minhas tarefas, "Reorganizar" abre uma conversa com o Maestro no papel de PO. Ele lê os seus cards no Azure e pergunta o que está desatualizado: o que já está em produção e segue aberto, o que está parado, o que começou e o card não andou, o que está solto na árvore. Responda com os botões, escrevendo ou falando.
- **Descrição melhor e cards que faltam.** Nos seus cards com pouca descrição, o Copilot escreve uma descrição e critérios de aceite a partir do que o card já diz (os cards de cima, de outras pessoas, servem só de contexto). No fim, conte o que ainda não tem card e ele propõe o card no lugar certo da árvore.
- **Nada muda sem o seu ok.** Tudo vira uma lista de mudanças: desmarque o que não quiser e aprove ali, ou deixe para depois. O que ficar vai como um lote só em "Para aprovar", no sino.

### 0.70.0

- **Ambientes mais enxuto.** A tela de Ambientes perdeu o "Lado a lado" e a "Divergência entre ambientes". Ficaram as bibliotecas e falhas de segurança, os ambientes de teste por PR e o histórico, cada um num painel que abre e recolhe.
- **Bibliotecas por projeto.** Cada projeto virou uma linha com o que soma (falhas e desatualizadas). Abra o projeto para ver os repositórios e o repositório para ver as bibliotecas. Dá para procurar, ver só os com problema e abrir ou recolher todos; o app lembra o que você deixou aberto.
- **Sem "Levar para a dev" de commit solto.** O aviso de commit fora do lugar saiu do Dashboard, da saúde por repositório e de "Para aprovar", junto com o agente automático que levava o commit para a dev. O "Levar para a dev" do hotfix continua igual.

### 0.69.0

- **Todos os projetos para os cards.** Em Conexões › Sistemas, a escolha de onde ficam os cards agora lista todos os projetos da organização, também os que não têm código nem um time seu. O Maestro passa a ler os times de todos os projetos; num projeto sem time conhecido, os cards vão para o time padrão dele.

### 0.68.0

- **Avançado enxuto.** A aba Avançado dos Ajustes ficou só com o que a TI costuma passar: proxy, atualizações, motor do Copilot, filtros de produção e do Datadog e a IA local. O que o login e os cartões de Conexões já preenchem saiu dela; os valores que você já tinha continuam valendo.
- **Token só se o login não der.** Se o login da Microsoft ou do GitHub não funcionar no seu computador, o token pessoal agora fica em "Outras formas de entrar", no próprio cartão do Azure DevOps ou do GitHub Copilot.
- **Qualidade em duas perguntas.** Em Geral, a qualidade antes da homologação ficou com duas perguntas: se a lista de "pronto" segura a subida e se os critérios de aceite viram testes. O resto segue no padrão.

### 0.67.0

- **Toda tarefa nasce como card no Azure.** Com o Azure DevOps conectado, "Criar card no Azure" (no pedido solto, no aviso e no Anotar pedido) abre o rascunho do card: você confere tipo, título e lugar na árvore, e só o "Criar" manda. A tarefa vem ligada ao card. Sem o Azure, as tarefas continuam no Maestro.
- **Tarefas antigas sem card.** Tarefas que só existem no Maestro aparecem com "Só no Maestro" e um aviso em Minhas tarefas, com "Criar card no Azure" ou "Excluir". Nada é criado sem o seu clique.
- **Excluir tarefa.** No ícone de lixeira da tarefa (ou em "Excluir tarefa" na tela dela). Se ela tem card, você escolhe: só tirar do Maestro, ou excluir também no Azure (o card vai para a Lixeira do projeto e pode ser restaurado).

### 0.66.0

- **O bom dia falado e as vozes do Polly saíram.** O resumo do dia em áudio e as vozes do Amazon Polly (Camila, Carolina, Vitória, Leo, Thiago) saíram. Quando o Maestro lê algo em voz alta, usa a voz deste computador, sem mandar texto para a AWS. A conexão da AWS continua para a saúde de produção, os custos e o CloudFormation.

### 0.65.0

- **Dashboard alinhado, com o "Agora" no fim.** Os blocos da direita ficam numa coluna só, começando na mesma linha de Minhas tarefas, sem buracos. O "Agora" foi para o fim do Dashboard, com os erros em produção em cima da fila.
- **Pools de agentes num aviso só.** Quando vários pools de agentes do Azure estão sem nenhum agente ligado, chega um aviso só com o nome de todos, em vez de um por pool.

### 0.64.0

- **Saíram três coisas repetidas do Dashboard.** Os seis números do alto, o Fluxo ao vivo e a Linha do tempo saíram: repetiam o sino e o "Agora". "PRs para revisar" e "Agentes trabalhando" agora ficam em "Mais ações".
- **O Dashboard fica no mesmo lugar o dia todo.** O Dashboard não troca mais blocos de lugar conforme a hora, e a linha "Para depois" saiu. De manhã, a daily continua aparecendo no "Agora".

### 0.63.0

- **O projeto que guarda os cards.** Se no seu Azure um projeto existe só para os cards de todos, diga qual é em Conexões › Sistemas (ou ao conectar o Azure). Os cards de cada sistema passam a ser lidos e criados nele, cada um no time de mesmo nome, e ele fica de fora de pipelines, pull requests, saúde, Subidas e divergência.

### 0.62.0

- **Dashboard limpo.** O Dashboard simples agora mostra só o "Agora" (com os erros em produção) e Minhas tarefas, com a tarefa atual à esquerda e a lista à direita. O Fluxo ao vivo, a saúde e os outros blocos continuam a um clique, em "O que eu vejo" ou no Dashboard completo.
- **Menos repetição.** O número do que espera você fica só no sino. O alto do Dashboard mostra o título e a data, sem relógio nem selo do momento. A tarefa atual diz a Subida de hoje uma vez só, a agenda cabe numa linha, e comentar no card ficou em "Mais".
- **Minhas tarefas mais enxuta.** Filtrar rápidas e demoradas, recolher tudo, atualizar os cards do Azure e o aviso do limite de tarefas ficaram no "Ver maior".

### 0.61.0

- **O check-in saiu.** O botão Check-in, a conversa dele com perguntas lidas em voz alta e o lembrete "Registrar o dia" saíram: pedidos e cards já nascem no "Novo pedido ou card", escrevendo ou falando. O Meu dia continua igual, e no fim do dia ele lembra das horas que ainda não foram para o card. O bom dia falado e a voz do Polly ficam.
- **Dias de trabalho nos Ajustes.** Os dias em que o Maestro conta o tempo de cada tarefa e monta a daily ficam em Ajustes, logo abaixo do horário de trabalho. Na barra de tarefas do Windows, o botão do meio agora abre "Novo pedido ou card".

### 0.60.0

- **Buscar e pedir num campo só.** O campo "Buscar ou pedir ao Maestro" no alto faz as duas coisas: acha um card, um PR ou uma tela, e também entende pedidos como "sobe o #4521 hoje às 22h". O pedido aparece antes de fazer e nada acontece sem você confirmar. A caixa repetida dentro do "Agora" saiu.
- **Um número só para o que espera você.** O sino, o número "Precisa de você" e o menu agora contam a mesma coisa: o que espera você (aprovar, revisar, prazos, avisos não lidos). Clicar em qualquer um abre a mesma caixa.
- **Blocos juntos no Dashboard.** O Fluxo ao vivo e a Linha do tempo viraram um bloco só, "O que aconteceu", com a troca entre Lista e Linha do tempo no cabeçalho. Os serviços do Datadog entraram na Saúde: troque entre Repositórios e Datadog. O Dashboard lembra a sua escolha.
- **"Novo pedido ou card".** O botão "Anotar pedido" agora se chama "Novo pedido ou card": escreva ou fale, e escolha se vira um pedido para lembrar ou um card no Azure.

### 0.59.0

- **Dashboard mais compacto.** O "Agora" ficou com metade da altura: no monitor grande, os erros em produção ficam ao lado do que fazer agora, e cada aviso cabe numa linha, com um selo que diz de onde veio (Pipelines, Saúde de produção...). A saúde por repositório, o Fluxo ao vivo, a linha do tempo e os números também encolheram; o texto inteiro aparece ao passar o mouse.
- **Cada coisa no seu lugar.** "Mais ações" agora separa as ações por assunto: Subir e pipelines, Seu tempo, Para o time e Olhar e entender. Cada bloco do Dashboard ganhou um ícone. E anotar pedido tem um lugar só: o botão "Anotar pedido" no alto (tecla N); a caixa repetida dentro de Minhas tarefas saiu.
- **Linha do tempo que não cresce sem fim.** Com muitos PRs ou pipelines no dia, cada raia para em três linhas e mostra "+N" ao lado do nome. Um clique abre a raia inteira.

### 0.58.0

- **Pipelines numa linha só.** Cada pipeline virou uma linha, agrupada por projeto, com as que rodaram por último no alto. A faixa de etapas mostra onde cada uma parou (falhou, esperando aprovação ou rodando), sem clicar. As execuções agora vêm do Azure DevOps, de qualquer pessoa, e não só das que o Maestro começou. Clique numa linha para abrir o detalhe num modal.

### 0.57.0

- **Criar card falando, agora dentro do Anotar pedido.** Menos botões no Dashboard: o microfone fica ao lado do texto no "Anotar pedido" (a tecla M abre já ouvindo). Fale, confira o texto e escolha: guardar o pedido, virar tarefa ou "Criar card no Azure", que monta o rascunho com tipo, título e onde o card fica na árvore. Só o seu clique em "Criar" manda para o Azure.

### 0.56.0

- **Respostas rápidas com certeza.** As mensagens do Teams ganham uma triagem rápida pelo seu GitHub Copilot: é pedido? que tipo de card? é urgente? de qual sistema? Cada resposta mostra a certeza em %. Abaixo de 75% ela fica amarela e o Maestro pergunta a você antes de seguir. Na aba Agentes da tarefa, "Quem pega este card" mostra a chance de cada fluxo.
- **Comparar dois modelos no mesmo card.** Nos cartões dos agentes, "Comparar modelos" lê o mesmo card com o modelo de hoje e com outro, só lendo, e mostra lado a lado a nota do juiz, o custo e o tempo. "Usar este" troca o modelo do agente.
- **Revisão do jeito de cada repositório.** Na revisão da IA, escolha por repositório se quer ver tudo, só o que trava e o que pede atenção, ou só o que trava. O resto fica recolhido numa linha que abre se você quiser.
- **Agentes do VS Code no Maestro.** Cole em Ajustes o endereço que "code agent host" mostra (só deste computador). O "Trabalhando agora" mostra os agentes abertos no VS Code com o card ligado, e o que eles esperam (rodar um comando, mexer num arquivo) vai para "Para aprovar": aprovar ou recusar aqui responde lá. Experimental.
- **Cartão do card no Copilot do VS Code.** Com o Maestro ligado ao VS Code, perguntar "como está o card 4521?" mostra um cartão com o estado, o PR, a pipeline e a próxima Subida, e o botão "Abrir no Maestro" leva direto à tarefa. Nada é escrito pelo VS Code.
- **AGENTS.md escrito pelo Cérebro.** No Cérebro, "Escrever AGENTS.md" monta o arquivo que ensina qualquer agente (o Copilot dos colegas, inclusive) como o repositório funciona: comandos, branches e o que o time já sabe. Você confere e edita num modal; aprovado em "Para aprovar", vira um PR no Azure Repos.

### 0.55.0

- **Dossiê da tarefa no card.** Na aba Detalhes da tarefa, "Dossiê da tarefa" junta num arquivo só a especificação, o pré-mortem, as decisões que você tomou e os testes. "Anexar ao card" pede sua aprovação e manda para o Azure como dossie-<card>-v1.html; quando algo muda, o Maestro avisa que o card está atrás e oferece a versão nova.
- **Senha vazada no log da pipeline.** Quando o Maestro lê o log de uma pipeline que falhou e acha algo com cara de senha ou chave, a execução ganha um aviso vermelho com o passo, a linha e o trecho escondido, e o sino avisa. O valor nunca é guardado. Troque a chave, marque a variável como secreta e clique em "Já resolvi".
- **Alertas de segurança do Azure.** Na aba Qualidade da tarefa, os alertas de segurança avançada do Azure DevOps (código, bibliotecas e segredos) dos arquivos que a tarefa mexe, os mais graves primeiro. "Pedir correção" vai para "Para aprovar" e o agente corrige pelo seu GitHub Copilot. Sem a segurança avançada ligada no repositório, o bloco só explica como ligar.
- **Teste de tela que se conserta.** Quando a pipeline quebra num teste de tela do Playwright porque um botão ou texto mudou, a execução mostra "Consertar o teste de tela". Com sua aprovação, o agente roda só aquele teste no seu computador, conserta e roda de novo; se a falha for do app e não do teste, ele avisa em vez de mexer.
- **Os 4 números de entrega.** No alto de Inteligência › Aprender: quantas Subidas por semana, quanto tempo do código até produção, quantas deram problema (volta, erro em produção ou hotfix) e quanto tempo para resolver, comparando com os 30 dias anteriores. "Ver as Subidas" mostra de onde veio cada número.
- **Vozes Leo e Carolina.** Em Ajustes › Voz, duas vozes novas do Amazon Polly em português: Leo e Carolina. "Ouvir 5 segundos" toca um exemplo antes de escolher.

### 0.54.0

- **Pacote H e pacote N de banco.** Em dev você roda o script direto; para homologação e produção o banco muda por pacote. O Maestro lê os scripts da entrega no Git e monta um .sql na ordem de rodar, com o cabeçalho (cards, ordem) e a volta de cada script comentada. "Baixar pacote H" aparece ao subir para homologação; "Baixar pacote N", no passo de banco do passo a passo da subida. Os agentes nunca rodam nada no banco.
- **Chamar o SRE.** Quando um repositório da Subida mexe na infraestrutura (CloudFormation, pipeline, Docker, Terraform), o passo a passo ganha "Chamar o SRE" antes dele, com os arquivos. O repositório só sobe depois de você marcar feito.

### 0.53.0

- **Passo a passo da subida.** Ao agendar uma Subida, o Maestro monta a ordem e a hora de cada passo: avisar o time, rodar os scripts de banco (que você roda e marca feito, porque os agentes só leem o banco), subir cada repositório na vez dele (infraestrutura e APIs antes das telas) e conferir produção. Você sobe e desce passos, muda os minutos, junta dois repositórios e escreve passos seus. "Copiar passo a passo" leva o texto para o Teams ou uma GMUD.
- **Cada repositório sobe na vez dele.** Com o passo a passo, o pull request de um repositório só junta na hora dele e depois que o anterior ficou no ar. Se uma pipeline falhar, os passos seguintes esperam. Quando um passo é seu, a Subida espera e o aviso aparece em "Precisa de mim".
- **Da homologação à Subida.** Quando quem testou aprova no grupo de homologação, a "Subida sugerida" em "Para aprovar" diz quem aprovou e abre o agendamento com a hora, as tarefas e o passo a passo já preenchidos. Recusada, ela só volta quando outra tarefa for aprovada.

### 0.52.0

- **Criar card falando.** Clique no microfone ao lado de "Anotar pedido" (ou aperte M) e fale como falaria com alguém: "registra uma atividade para mim de criação de aprovação". O Copilot monta o rascunho com tipo, título, descrição, critérios e onde o card fica na árvore (debaixo de qual Feature ou Épico); pode virar mais de um card. Você confere, muda o que quiser e só o seu clique em "Criar" manda para o Azure. A voz vira texto no seu computador; nenhum áudio sai dele.

### 0.51.0

- **Especificação antes do código.** Antes de o agente de código começar, o Copilot escreve uma folha curta pelo card: o que muda, o que não muda, pronto quando, arquivos e plano. Você muda o que quiser e aprova. O agente segue a folha e avisa se precisar sair dela; no fim aparece "Prometido × feito". O "pronto quando" vira teste na aba Qualidade e a folha vai no pull request.
- **Pré-mortem da Subida.** Ao agendar uma Subida, o Maestro imagina que deu errado e escreve os 3 jeitos mais prováveis, com como perceber e o plano. Com "Vigiar esses sinais", ele confere na primeira hora depois de subir e avisa se algum disparar. A sala de guerra já abre com o pré-mortem da Subida suspeita.
- **Arquivos que mais quebram e quem conhece.** Pelo Git dos últimos 60 dias, sem IA: quando a tarefa toca um arquivo com bugs recentes, aparece um aviso com quem mais mexeu nele e "Pedir revisão". O pedido só vale quando o seu pull request abrir. O mapa por sistema fica no Cérebro, em "Onde dói".
- **Máquina do tempo do Dashboard.** Em Mais ações (ou Ctrl K): arraste a régua e veja o Dashboard como estava ontem às 15h, com os pontinhos do que aconteceu no dia. Só leitura, guardada por 90 dias neste computador.
- **Quando fica pronto, com chance.** No modal de uma Feature ou Épico, "Quando fica pronto?" usa o ritmo real do time nos últimos 2 meses e milhares de simulações: "85% de chance até 23/12, 50% até 19/12". "Copiar para o gestor" leva o texto pronto e "Como calculei" explica a conta.

### 0.50.0

- **Receitas: o que você repete vira um clique.** Depois de 3 Subidas em que você fez as mesmas coisas (concluir os cards, postar as notas no grupo do time, avisar quem pediu, o cartão de entrega), o Maestro oferece guardar como receita. Na próxima Subida, o "Agora" mostra "Rodar": todos os passos vão para "Para aprovar" num lote só, que você aprova de uma vez ou um por um. Nada sai sem o seu ok.
- **Fixe uma resposta da conversa no Dashboard.** Perguntou algo útil na conversa, como "PRs do Portal esperando revisão há mais de 2 dias"? Clique em "Fixar no Dashboard" e a resposta vira um bloco que se atualiza sozinho. Cabem 3; o Copilot só entra na primeira vez, se a regra não entender a pergunta. Bloco sem uso por 14 dias sai sozinho.
- **Modo daily para a tela compartilhada.** Em Mais ações › Modo daily: um modal de tela cheia, uma pessoa por vez, com o último dia, o que está fazendo agora e o que travou, tudo tirado do Azure, e um cronômetro de 2 minutos. No fim, a lista dos travados para tratar depois e o resumo para copiar ou postar no grupo do time (com a sua aprovação).
- **Retrospectiva pronta e cartão de entrega.** A retrospectiva junta os números da sprint (o que entrou, onde esperou, o que voltou, como produção ficou) e 3 perguntas para a conversa; o combinado fica guardado e, na próxima, aparece se melhorou. Quando uma Subida vai ao ar bem, o cartão de entrega mostra o que entrou e quem pediu, como imagem para copiar ou postar no grupo do time. O grupo do time se escolhe em Conexões › Teams.

### 0.49.0

- **O dia no ícone da barra de tarefas.** No Windows, o ícone do Maestro ganhou uma bolinha: verde tudo certo, amarela algo espera você, vermelha erro em produção ou pipeline que falhou. Enquanto uma pipeline roda, o próprio ícone enche como um download. Passe o mouse para ver a frase do dia e os botões Aprovar, Check-in e Foco. "Aprovar" só abre a lista: cada aprovação continua sendo um clique seu.
- **Lupa em qualquer programa (Ctrl Alt M).** Copie um erro do navegador, uma mensagem do Teams ou um log e aperte Ctrl Alt M: um modal diz o que o Maestro já sabe sobre aquilo (erro em produção, card, pipeline, Subida, histórico, Cérebro), sem gastar Copilot. Parece um pedido? "Virar pedido". Nada achado? "Perguntar na conversa". O atalho muda em Ajustes.
- **Bom dia falado.** Na primeira vez que você abre o Maestro no dia, ele oferece um minuto de áudio com o que mudou, o que está mal, o que sobe hoje, o que espera você e a próxima reunião. A voz é a do Amazon Polly; o texto aparece junto para ler. Também pela busca (Ctrl K) em "Ouvir o resumo do dia". Desliga em Ajustes › Check-in.

### 0.48.0

- **Converse com o Maestro.** O botão redondo do canto (ou Ctrl J) abre uma conversa ao lado, em qualquer tela. Ela sabe a tela em que você está, responde com o que o app sabe e diz de onde tirou. Usa o modelo básico do seu Copilot, e o custo entra no orçamento.
- **Ela pede, você aprova.** Pediu para avisar alguém no Teams ou comentar num card? A conversa prepara e o pedido espera em "Para aprovar", ali mesmo e no sino. No banco de dados ela só consulta.
- **Pergunte sobre o que está vendo.** No "?" de cada bloco e no botão direito de uma tarefa, pipeline, erro ou linha do Fluxo ao vivo: "Perguntar ao Maestro sobre isto". "Explica pra mim" ganhou "Perguntar mais".
- **Me mostra onde.** Pergunte "onde agendo uma Subida?" e o Maestro acende o lugar na tela, passo a passo. Ajustes também mudam por conversa ("lembra de registrar o dia às 17h30"), com Desfazer.
- **Uma porta só.** A caixa "Peça ao Maestro" e as perguntas do Ctrl K continuam na conversa. O Ctrl K fica para buscar. Cada resposta tem "Ouvir".

### 0.47.0

- **O dia numa frase.** Logo abaixo do título do Dashboard, uma frase resume o dia: o que está mal, o que espera você e o que vem. Clique em qualquer parte para ir até ela.
- **O caminho do trabalho, numa figura.** No "?" do alto, "Como funciona o Maestro" mostra os sete passos do pedido à produção, quanto está em cada um agora e onde fica no app.
- **Cores que ensinam.** Cada tipo de coisa tem uma cor e um ícone, iguais nos números do Dashboard, no Fluxo ao vivo, no alto dos modais e no mapa. A legenda está no glossário.
- **Limpeza sugerida.** Se uma função fica 14 dias sem uso, o pé do Dashboard sugere esconder (no máximo uma vez por semana). Só esconde se você clicar, e tudo volta em "O que eu vejo".

### 0.46.0

- **Menu na lateral.** Os lugares do app ficam num menu à esquerda, com as partes do lugar aberto logo embaixo. As conexões ficam no pé do menu. "Recolher" deixa só os ícones.
- **Dashboard mais leve para começar.** Quem abre o Maestro pela primeira vez vê o Dashboard no modo Simples e, sem conexão, só os Primeiros passos e as tarefas. "Agendar Subida" foi para "Mais ações". Para ver tudo, use "O que eu vejo".

### 0.45.0

- **Erros em produção mais curtos.** Cada erro do Datadog ou do CloudWatch virou uma linha só, e o mesmo monitor que dispara de novo fica junto (2×, 3×). O "Agora" mostra os três que pedem atenção; o resto fica em "Ver todos", num modal. Clique no nome para ver a causa e os erros dos logs.

### 0.44.0

- **Nada sai do Maestro sem o seu ok.** Abrir PR, criar ou mudar card, comentar, postar no Teams, rodar pipeline: o que o Maestro faria sozinho agora espera você na aba "Para aprovar" do sino. Cada linha diz o que vai acontecer; aprove ou recuse uma a uma, ou marque várias e decida de uma vez. O "fazer sozinho" que vinha ligado de antes foi desligado.
- **Deixar rodar sozinho, só se você quiser.** No fim da aba "Para aprovar", "Deixar rodar sozinho" lista cada tipo de ação com uma chave. Tudo vem desligado; ligue só o que você confia que pode acontecer sem você olhar.

### 0.43.0

- **Plano da semana, Primeiro dia e sala de guerra em modal.** Os três abrem por cima da tela, sem trocar de lugar: o Plano da semana fica em "Mais ações" e no Ctrl K, o Primeiro dia no botão do alto do Cérebro e a sala de guerra no erro em produção, dentro do "Agora". Fechar o modal volta para onde você estava.

### 0.42.0

- **Check-in virou um chat por cima do Dashboard.** O botão Check-in, no alto do Dashboard, abre uma janela por cima da tela, sem levar você para outro lugar. O Maestro pergunta, você responde como numa conversa: digitando, nos botões Sim e Não, ou clicando no microfone e falando. O que você fala vira texto aqui mesmo e vai como mensagem. Fechar a janela não encerra: o check-in espera você voltar.

### 0.41.0

- **A branch se escolhe na hora.** Ao começar uma tarefa, escolha de onde ela parte: Produção (o padrão), Homologação, Desenvolvimento ou outra. Ao agendar a Subida, escolha para onde ela vai.
- **Sistemas mais enxuto.** O Maestro descobre sozinho projetos, repositórios e branches. O que ele achou aparece em linhas; mudar fica em "Mudar onde fica cada coisa", e as branches por repositório no avançado. Nada do que você já tinha salvo se perdeu.

### 0.40.0

- **Ajustes organizados no monitor grande.** Num monitor grande, o "Nesta página" vira uma coluna à esquerda que mostra onde você está, e as perguntas e os cartões dos Ajustes ficam em duas colunas, sem buracos: a página ficou com quase metade do tamanho. Cada pergunta tem menos texto; os nomes técnicos continuam em Avançado. Em Conexões, os cartões ficam três por linha.

### 0.39.0

- **Microsoft 365 e Teams num cartão só.** O calendário e o Teams usam o mesmo aplicativo do Entra ID, então agora são uma conexão só: você cola o ID do aplicativo, entra uma vez com a sua conta e o Maestro liga o que o aplicativo puder ler (calendário, conversas do Teams, grupo de homologação). O cartão mostra o que ficou ligado e o que falta pedir à TI. Quem já estava conectado no Teams continua conectado.
- **Datadog pelo endereço, sem token.** Cole o endereço que você usa no navegador (como https://suaempresa.datadoghq.com) e clique em Entrar no Datadog: o Datadog abre, você clica em Authorize e volta conectado. O token ficou em "Outras formas de entrar", para contas de serviço.

### 0.38.0

- **Login do GitHub Copilot pelo jeito novo.** O motor do Copilot subiu para a versão 2.0.12, que mudou o jeito de entrar no GitHub. Se o Copilot pedir para conectar de novo, clique em Conectar: a página do GitHub abre como antes. O login continua guardado só no Gerenciador de Credenciais do Windows.

### 0.37.0

- **Peça ao Maestro entende dias da semana.** "Agenda a Subida do #4521 sexta às 22h", "amanhã", "depois de amanhã" e datas como 20/12 agora funcionam. Quando a regra fixa não entende o pedido, o botão "Pedir ao Copilot para entender" usa o modelo barato do seu Copilot e mostra o que entendeu antes de fazer.
- **Um relógio só para o dia.** O check-in e o Dashboard agora concordam sobre quando é manhã, meio do dia e fim do dia: o fim do dia começa 30 minutos antes do lembrete de registrar o dia.
- **Túnel SSH nos bancos de dados.** Conexões do DBeaver com túnel SSH agora entram no Maestro, e dá para digitar um túnel à mão (senha ou arquivo de chave). Na primeira vez o Maestro guarda a impressão digital do servidor SSH e recusa se ela mudar. O banco continua só leitura.
- **Gravação mais leve e tarefas antigas no arquivo.** O Maestro grava os seus dados no máximo uma vez por segundo e não regrava quando nada mudou. Tarefas concluídas há mais de 90 dias vão para um arquivo à parte; a busca ainda as acha, e "Trazer de volta" devolve os detalhes.
- **Guia e README em dia.** O guia do Maestro (docs/guia.html) e o README agora saem da própria ajuda do app: o "?" de cada bloco, o glossário e estas novidades.
- **Um orçamento só para a IA.** Diga quanto a IA pode gastar por mês, em dólares. O Automático divide o que sobra pelos dias úteis que faltam e pausa quando o mês acaba; o que você pede com um clique continua. Os limites em créditos foram para o Avançado.
- **Modelo da IA em três níveis.** Cada agente agora tem um nível: Econômico, Equilibrado ou Caprichado. O Maestro escolhe o modelo do nível na lista do seu Copilot, e o nível continua valendo quando a lista muda. Fixar um modelo exato ficou recolhido no "Editar" do agente.
- **Cada repositório diz como se testa.** Quando a revisão não acha como testar um repositório, o próprio aviso traz o campo, com sugestões tiradas do repositório (package.json, .csproj, pom.xml). O comando vale só para ele; também dá para mudar em Conexões, na parte Sistemas.
- **O Dashboard com uma escolha só.** Na primeira vez, o Dashboard pergunta o seu papel e se monta. Os modos Simples, Completa e Do meu jeito saíram: o botão "O que eu vejo" junta o papel, os blocos, as telas (as antigas Funções) e como o Dashboard se comporta.
- **Passeio curto.** O passeio da primeira vez agora tem 6 paradas que levam à primeira tarefa: conexões, suas tarefas, o Agora, começar uma tarefa, o sino e o "?". O resto está no "?" de cada bloco.
- **Trabalho de agente não se perde ao fechar o app.** A validação, a correção, o roteiro de teste, o fluxo, o CloudFormation e a análise no banco ficam guardados no computador. Da análise no banco fica só a conclusão e o SQL, nunca o que o banco devolveu.
- **O que parou volta.** Se o app fechou com um agente no meio, o Automático retoma sozinho o que é dele (validar e corrigir um bug, o roteiro em homologação), uma vez só. O resto aparece no Agora: "2 trabalhos pararam quando o app fechou", com Retomar e Deixar assim.
- **Aba Agentes numa lista só.** Na tarefa, os agentes viraram uma lista na ordem do fluxo: nome, em que pé está, quanto gastou e um botão (Rodar, Parar, Retomar ou Ver resultado). O resultado abre na própria linha. CloudFormation e analista de dados sobem para o alto quando o card fala de AWS ou de dados.

### 0.36.0

- **Pôr à prova confere mais coisas.** "Conferir de verdade" agora também lê o CloudFormation (a AWS valida um modelo mínimo, sem criar nada), lista as vozes do Polly, acha as skills dos agentes e pergunta ao Maestro no VS Code se ele responde. "Já rodou de verdade" conta o uso real de cada um.
- **Ensaio também na AWS.** Com a chave da AWS no modo ensaio, o especialista em CloudFormation confere o modelo e a pilha, mas não faz o rascunho da subida (change set): ele aparece em "O que o ensaio segurou", com a pilha e a região.

### 0.35.0

- **Toda a IA pelo seu GitHub Copilot.** Os agentes, a Conversa, o Teams e o resto da IA do Maestro usam só o seu GitHub Copilot. A conexão da AWS continua, com o nome AWS: ela cuida da voz do check-in (Amazon Polly), da saúde de produção, dos custos e do especialista em CloudFormation. O botão Testar da AWS só confere de quem é a conta, sem gastar nada.
- **O agente fecha antes de estourar o limite.** Quando um trabalho chega a 80% do limite de créditos, o Maestro avisa o agente para fechar com o que já descobriu e dizer o que ficou sem conferir. Antes, ele era cortado no meio e o gasto se perdia.
- **Pré-validar de novo sem pagar de novo.** Se nem o card, nem o código, nem o modelo mudaram desde a última pré-validação, a resposta anterior continua valendo e nenhum crédito é gasto. A tarefa mostra quando isso foi conferido.
- **Trabalhos longos gastam menos.** Nos trabalhos de código, o Copilot resume o que já foi lido mais cedo e, nos planos pagos, pode ler vários arquivos de uma vez, devolvendo só o que importa. O que roda sozinho e pode esperar (resumo da manhã, notas da versão, Cérebro lendo um repositório) usa o processamento flex, mais barato, quando o modelo aceita.
- **Custos com a conta certa e o cache à vista.** A lista de modelos mostra o preço por token que o Copilot publica. Quando uma resposta vem sem os créditos, a conta usa esse preço em vez de contar zero. Em Custos, "De onde vêm os números" diz quanto do que a IA leu veio do cache, que custa bem menos.

### 0.34.0

- **Receitas do time para os agentes (skills).** Se um repositório tiver arquivos SKILL.md (em .github/skills, .agents/skills ou .claude/skills), ou se você puser um na pasta skills do Cérebro, o agente lê a receita só quando ela serve para o trabalho. Assim ele segue o jeito do time sem gastar com isso em toda conversa.
- **Ajudante de leitura mais barato.** Quando o agente precisa procurar em muitos arquivos, ele pede a um ajudante que usa o modelo mais barato do seu Copilot. O ajudante devolve só um resumo curto com o lugar (repositório, arquivo, linha). Dá para desligar nos Ajustes.
- **O que o agente aprende vira nota do Cérebro, com a sua aprovação.** O agente pode anotar até 3 aprendizados por trabalho. Eles passam pelo mesmo filtro do Cérebro (sem segredos, sem dados pessoais) e esperam na revisão do Cérebro com os botões Aprovar e Descartar. Nada entra sem alguém aprovar.
- **Ferramentas só quando precisa.** Quando o agente tem muitas ferramentas ligadas (Datadog, banco, AWS), ele só carrega a descrição das que vai usar. A conversa fica menor e mais barata, sem mudar o que ele pode fazer.
- **O Copilot do VS Code pode consultar o Maestro.** Ligue "O Copilot do VS Code consulta o Maestro" em Ajustes › Avançado e copie a configuração. O Copilot do VS Code passa a ver suas tarefas, o que sobe e as notas do Cérebro, só para consulta. Fica desligado até você ligar e só responde no seu próprio computador, com uma chave.

### 0.33.0

- **Uma linha só de navegação.** Os lugares (Dashboard, Entregas, Inteligência, Ajustes) e as abas de dentro do lugar aberto agora ficam na mesma faixa, no alto. O conteúdo começa mais perto do topo. No celular, as abas continuam em cima da tela.
- **Erros em produção dentro do "Agora".** Os alarmes de produção deixaram de ser um bloco à parte: ficam no alto do cartão "Agora", com os mesmos botões (criar card e chamar o agente, não é nada, sala de guerra). O mesmo problema não aparece mais em dois lugares.
- **Primeiro dia direto do Cérebro.** O Cérebro não tem mais uma terceira fileira de abas: o "Primeiro dia" virou um botão no alto do Cérebro, e de lá um link volta.
- **Um só botão principal na tarefa.** No Resumo da tarefa, só o botão do próximo passo fica escuro. As outras respostas (de onde veio o bug, tentar de novo depois de um segredo) viraram botões comuns.

### 0.32.0

- **Telas mais calmas e fáceis de ler.** Os títulos dos blocos agora são escritos normalmente, e não em letras maiúsculas pequenas, igual em todas as telas. Os números do Dashboard ficam na cor do texto: só ficam vermelhos quando pedem ação, e o tipo de cada um aparece num ponto ao lado do nome. "Agendar Subida" virou um botão como os outros.
- **Cada botão parado diz por quê.** "Montar Subida" explica o que falta para ficar livre, e a tarefa que não é a atual diz o que "Fazer agora" muda. Uma conexão com problema aparece escrita no alto, ao lado das luzes.
- **Melhor no celular e em janela estreita.** O sistema escolhido não some mais no alto: o botão Menu vira só o ícone, e o passeio e o tema claro/escuro foram para dentro do Menu. Abas que não cabem esmaecem na borda, para mostrar que dá para arrastar.
- **Menos piscadas.** O "carregando" só aparece se a espera passa de um instante, a barra de rolagem acompanha o tema escuro e abrir um bloco não empurra a tela para o lado.

### 0.31.0

- **Especialista em CloudFormation.** Um agente novo confere, antes de subir, os modelos do CloudFormation e do API Gateway da tarefa: as armadilhas mais comuns (Deployment sem DependsOn, Lambda sem permissão, integração que não é POST, certificado na região errada), em que conta a conexão da AWS entra e um rascunho da subida que é apagado em seguida. Diz se vai funcionar, o que corrigir e se o endereço da API muda. Não cria nada na AWS. Fica na aba Agentes da tarefa e pode entrar num fluxo.

### 0.30.0

- **"Agora" no alto do Dashboard.** Um cartão grande com a coisa mais importante do momento e o botão que resolve. Resolveu, aparece a próxima; "Depois" tira da frente só por hoje. Embaixo ficam as próximas, e o sino continua com a caixa inteira.
- **Blocos que só falam quando têm algo a dizer.** O que está bem (a saúde toda verde, nenhum aumento de custo, nenhum serviço em alerta) vira um nome na linha "Tudo certo", no pé do Dashboard. Um clique abre o bloco. Em Dashboard do meu jeito dá para mostrar sempre todos.
- **O Dashboard acompanha o dia.** De manhã, a daily e por onde começar no alto; durante o dia, sua tarefa e os agentes; no fim do dia, registrar o dia e passar o bastão. A linha do momento diz por que o Dashboard mudou, deixa espiar os outros momentos e desligar.
- **Cada tarefa com o seu caminho.** No Dashboard, cada tarefa mostra em que ponto está, do código à produção, e só o próximo passo como botão. O resto (editor, onde parei, PR, concluir) fica em "Mais".
- **Peça ao Maestro.** Escreva no alto do Dashboard o que quer fazer: "sobe o #4521 para homologação", "foco 30 min", "registrar o dia". O Maestro mostra o que vai fazer antes de fazer, e o que não é pedido vira busca.

### 0.29.0

- **Menu revisto.** O Dashboard tem o painel e o Plano da semana. Entregas tem Subidas, Ambientes e Pipelines. Inteligência tem Agentes, Cérebro (com o Primeiro dia dentro), Custos e Qualidade, que antes se chamava Aprender. Os links antigos continuam abrindo o lugar certo.
- **Uma caixa só: "Precisa de mim".** Aprovações, PRs para revisar, prazos, novidades e avisos ficam juntos no sino, com filtros. O Dashboard mostra os 5 primeiros e "Ver tudo" abre a caixa.
- **Desligar o que você não usa.** Em Ajustes › Funções, desligue o que não faz parte do seu trabalho (Cérebro, Custos, Ambientes, voz e outras). Some do menu, do Dashboard e do passeio; liga de novo quando quiser.
- **Custo num lugar só.** Custos tem tudo: o uso do Copilot, a média por vez de cada trabalho da IA, em quê cada tarefa gastou e a AWS por sistema. Agentes, a tarefa e o Dashboard mostram só o número, com o link para Custos.
- **Uma palavra para cada coisa.** O app usa as mesmas palavras do glossário em todo lugar: Subida, Subir para homologação, card, pedido. O glossário mostra também as palavras que o Maestro não usa.
- **O que mudou desde que você abriu.** Ficou umas versões sem abrir? Esta janela junta tudo num resumo só, separado pelo lugar onde cada coisa fica, e "Mostrar onde ficam" leva você a cada lugar novo, um por vez.
- **Pôr à prova: conferir de verdade.** Em Conexões, "Conferir de verdade" faz uma leitura inofensiva em cada serviço (Azure, Teams, agenda, AWS, Datadog, bancos, IA) e diz em verde, amarelo ou vermelho o que funciona e o que falta, como "Falta permissão: ce:GetCostAndUsage".
- **Modo ensaio por conexão.** Ligue o ensaio no Azure, no Git, no Teams ou na agenda e use o app normalmente: o que seria escrito lá fora (post no grupo, estado do card, push) não sai, e aparece em "O que o ensaio segurou" com o que iria junto.
- **O que já rodou de verdade.** Uma lista, guardada só neste computador, de cada função do app que já rodou com dados reais: nunca usada, funcionou ou falhou da última vez, com o motivo.
- **Diagnóstico de todas as conexões.** "Gerar diagnóstico" agora cobre também Teams, AWS, Datadog, bancos e o atualizador, sem senhas nem tokens, para mandar a quem ajuda.
- **Dashboard pronto por papel.** Escolha Dev, QA, PO ou Líder e o Dashboard se monta com os blocos de cada papel: o QA vê homologação e saúde, o PO vê projetos e prazos, o líder vê o time e os custos. Dá para ajustar depois, como sempre.
- **Kit para o time.** Em Ajustes, "Kit para o time" baixa um arquivo com o Dashboard do papel do colega, os agentes, os fluxos e os sistemas, sem nenhum segredo. Ele importa em Levar para outro computador.
- **Quanto o Maestro consulta.** Em Conexões, quantos pedidos o app faz a cada serviço por hora e quão perto do limite cada um está. Perto do limite, o Maestro avisa no sino e confere menos vezes; na bateria, confere com metade da frequência.
- **Mais fácil de usar para todos.** Todas as telas foram conferidas nos dois temas e no celular: contraste melhor, nomes de botão que o leitor de tela lê igual ao que aparece, alvos de clique maiores e "Pular para o conteúdo" no primeiro Tab.

### 0.28.0

- **Aba Qualidade na tarefa.** Cada tarefa ganhou a aba Qualidade: a lista do que é pronto para o tipo do card, os critérios de aceite em testes, quem pode ser afetado pela mudança e o tamanho do PR com a revisão que o risco pede.
- **Critérios viram testes antes do código.** Quando a tarefa começa, a IA transforma os critérios de aceite em cenários (dado que, quando, então) e em testes automáticos que ainda falham. Um botão cria os arquivos na branch, sem passar por cima de nenhum.
- **Pronto de verdade antes da homologação.** A subida para homologação confere a lista de pronto do tipo do card. Você muda a lista em Ajustes, em "O que é pronto", e escolhe se ela segura a subida ou só avisa.
- **Quem é afetado, PR pequeno e revisão pelo risco.** O Maestro procura o que a branch muda nos outros repositórios e no Cérebro, avisa quando o PR passa de 400 linhas e sugere como dividir. Risco baixo pede só a IA e um ok rápido; risco alto pede duas pessoas.
- **Primeiro os testes do que mudou.** Na revisão antes do PR, os testes ligados aos arquivos mudados rodam primeiro e respondem em minutos. A suíte inteira vem logo depois.

### 0.27.0

- **Vários agentes ao mesmo tempo.** Antes, um agente automático trabalhava por vez. Agora até 3 (você escolhe de 1 a 6) trabalham juntos, cada um na sua cópia do repositório. Em Agentes › Agora dá para ver quem está trabalhando e quem espera vaga.
- **Ambiente de teste por PR, com o custo à vista.** Em Entregas › Ambientes, ligue um ambiente temporário para testar um PR. Quem cria é a pipeline do seu time; o Maestro mostra quanto está custando no mês e desliga sozinho o que ficou sem uso, passou do tempo, teve o PR fechado ou chegou no fim do dia.
- **Fatiar o card grande.** Numa tarefa grande, "Propor as partes" divide o card em partes que sobem sozinhas, com a ordem entre elas. Você revisa e cria os cards filhos no Azure com um clique.
- **Plano da semana.** No Plano da semana, o Maestro olha os cards abertos do time e sugere quem pega cada um e o que pode andar junto sem esbarrar na mesma pasta. Um card só passa para alguém quando você clica.
- **Primeiro dia de quem chega.** No Primeiro dia (botão no alto do Cérebro), monte um roteiro para quem acabou de chegar: como rodar o sistema, onde fica cada coisa, regras, quem sabe o quê e uma primeira tarefa pequena.

### 0.26.0

- **Bancos de dados.** Em Ajustes › Conexões dá para cadastrar bancos MySQL, MariaDB, Aurora e PostgreSQL, ou trazer as conexões do DBeaver com a senha direto para o cofre. Cada banco diz o ambiente, e produção pede um ok antes de chegar aos agentes.
- **Agentes consultam o banco, só lendo.** Os agentes podem consultar os bancos liberados. O Maestro confere o SQL e abre uma transação só de leitura, com limite de linhas e de tempo. Cada consulta fica em "Consultas feitas" e em "O que o Maestro fez".
- **Analisar com o banco.** Na aba Agentes da tarefa, o analista de dados responde a pergunta do card consultando os bancos que você escolher, e mostra as consultas que usou.

### 0.25.0

- **O Maestro se atualiza sozinho.** Quando sai uma versão nova, o app baixa sem atrapalhar e mostra "Atualizar" no alto. Instala ao fechar, ou na hora com "Reiniciar e atualizar". Depois, estas Novidades aparecem.
- **Seus ajustes em outro computador.** Em Ajustes, "Exportar ajustes" guarda num arquivo os agentes, os fluxos, o Dashboard do meu jeito, os congelamentos e os repositórios escolhidos. No outro computador, "Importar" e escolha o que trazer. Senhas e tokens nunca vão no arquivo.
- **Aviso antes de a conexão cair.** Em Conexões, "Vencimentos e avisos" mostra quando o login da AWS vence, os tokens perto do fim (você diz a data), a cota do Copilot e os agentes da pipeline desligados. O que pede atenção também vai para o sino.
- **Segredo barrado antes do PR.** Antes de abrir o pull request, de "Enviar" e de um agente publicar uma correção, o app procura chave da AWS, senha, connection string e tokens no que mudou. Se achar, para o envio e mostra o arquivo e a linha na tarefa.

### 0.24.0

- **Painel de custos.** Em Inteligência › Custos: quanto a IA gastou no mês, a previsão até o fim do mês, o custo de IA por entrega e para onde o dinheiro foi (trabalho, sistema, tipo de card e tarefa), com os gráficos dia a dia.
- **Orçamento da IA com aviso.** Diga em Ajustes quanto a IA pode gastar por mês. Quando o gasto chega perto, ou está no ritmo de passar, o sino avisa.
- **Onde o trabalho espera.** Em Inteligência › Aprender: quanto tempo suas tarefas ficaram em cada etapa, quanto disso foi espera (revisão, homologação, a próxima subida, outra pessoa) e o maior gargalo da semana, com uma dica do que ajuda. Conta em horas úteis, sem cronômetro.
- **O bug que voltou.** Quando aparece um bug num sistema que recebeu uma entrega há pouco, o Maestro mostra de qual entrega ele pode ter vindo. Você confirma, e o retrabalho por sistema mostra onde faltam testes.
- **A revisão que aprende.** Os comentários que se repetem nas revisões viram regras do time. Aprovada, a regra passa a ser cobrada pelo Revisor de código e fica guardada no Cérebro.

### 0.23.0

- **Sala de guerra do incidente.** Ao aceitar um erro em produção, o Maestro abre a sala de guerra: linha do tempo montada sozinha (alarme, Subida suspeita, o que cada um fez), botões de rollback e hotfix e a mensagem de status pronta para colar no Teams, com lembrete a cada 30 minutos.
- **Relatório pós-incidente.** Ao encerrar o incidente, a IA escreve o que aconteceu, o impacto, a causa e as ações. Cada ação vira card no Azure com um clique.
- **Script de banco com volta.** No "O que sobe", cada script de banco precisa do script que desfaz. A IA sugere, você confere e salva. Sem ele, a Subida espera. No rollback, os scripts de volta vêm na ordem certa.
- **Hotfix guiado.** Num bug urgente, o botão "Começar hotfix" cria a branch a partir da produção, sobe fora da data com o motivo registrado e, no fim, leva a correção de volta para a dev.
- **Custo da AWS por sistema.** Um bloco novo no Dashboard mostra quanto cada sistema custou na semana pelo Cost Explorer, e avisa quando o custo sobe muito depois de uma Subida. Precisa da tag de custo dos recursos (AWS_CUSTO_TAG).

### 0.22.0

- **Homologação aprovada pelo grupo do Teams.** Cada funcionalidade em homologação vai para o grupo do Teams que você escolher, com o roteiro de teste em Excel e quem pediu. Quem testa responde ali: "aprovado" (ou 👍, ou a planilha toda "Passou") libera para produção; "falhou" volta a tarefa para você e vai como comentário no card.
- **Dashboard equilibrado.** A coluna da esquerda virou abas: Minhas tarefas, Parado e prazos e O time. O Check-in e o Meu dia foram para a direita, e cada bloco da direita recolhe pela setinha do canto. O app lembra.
- **Três ações no alto e "Mais ações".** À vista ficam Anotar pedido, Check-in e Agendar Subida. Foco, pipeline, homologação e o aviso ao time estão em "Mais ações", e todas aparecem no Ctrl K com a tecla de cada uma.
- **Tarefa e Agentes em abas.** A tarefa abre no Resumo, com o próximo passo em destaque; Agentes, Detalhes e Custo e histórico ficam nas outras abas. A tela de Agentes tem Agora, Fluxos, Agentes e modelos, O que fazem sozinhos e Gastos.
- **Atalhos de teclado.** N anota um pedido, C abre o check-in, F liga o foco, J e K andam pelas tarefas e Enter abre. Aperte ? para ver a lista.
- **Compacto ou confortável, e voltar onde estava.** Em Ajustes você escolhe a densidade e o tamanho da letra. Ao abrir, o app volta para a tela, a aba, o filtro de sistema e a rolagem de quando você fechou.

### 0.21.0

- **A Hoje saiu: tudo fica no Dashboard.** O menu ficou com quatro lugares: Dashboard, Entregas, Inteligência e Ajustes. As tarefas, os pedidos e o que precisa de você já estavam no Dashboard; o que só existia na Hoje veio junto.
- **Novidades no alto do Dashboard.** O que mudou desde o seu último "Visto" e por onde começar, com a IA pondo em ordem. Está também no modo Simples.
- **Avisos na linha de cada tarefa.** Build quebrado com "Ver por que quebrou", branch atrás da develop com "Atualizar", correção da IA pronta, card que mudou e pendências aparecem na própria tarefa em "Minhas tarefas".
- **"Por onde começo?" e "Atualizar cards".** Sem tarefa atual, o Dashboard sugere uma com o porquê e o primeiro passo, e mostra seu tempo livre pelo calendário. "Atualizar cards" fica no alto de "Minhas tarefas".
- **PRs para revisar com a IA.** Clique em "PRs para revisar" no Dashboard para ver o que a IA achou de cada PR, pedir uma revisão nova, votar e usar o "Explica pra mim".
- **Avise quem pediu: chegou em produção.** Quando o pedido de alguém chega em produção, o Maestro prepara a mensagem com o texto das notas de versão e o jeito de usar. Você confere, copia e cola no Teams. Aparece na tarefa, em "Para aprovar" e no sino.
- **Roteiro da demo da sprint.** Em Entregas › Subidas, "Roteiro da demo" junta o que subiu no período, quem pediu cada coisa, a ordem sugerida e o que mostrar. Copie ou baixe para a reunião.
- **Wiki que se atualiza.** Quando uma feature chega em produção, a IA propõe como a página do sistema na wiki do Azure DevOps fica. Você vê o que muda, ajusta e publica; nada vai sem você.
- **Pergunte ao histórico no Ctrl K.** Escreva uma pergunta, como "o que subiu na quinta?" ou "quem aprovou o #4521?". A resposta vem das subidas, tarefas, commits e do Cérebro, com o link de cada fonte.

### 0.20.0

- **Datadog conectado.** Conecte o Datadog com um token em Ajustes › Conexões. O Maestro só lê: a saúde de cada serviço e os erros da última hora vão para o Dashboard.
- **Monitor em alerta vira card de bug.** Um monitor do Datadog que entra em alerta aparece em "Erros em produção", com os erros dos logs do serviço, e vira card de bug com um clique.
- **Os agentes consultam o Datadog.** Ao investigar um bug, os agentes leem logs, métricas e traces pelo MCP do Datadog, só com as ferramentas de leitura.

### 0.19.0

- **Menu com 5 lugares.** Dashboard, Trabalho, Entregas, Inteligência e Ajustes. Lugares com mais de uma parte mostram abas embaixo do título; Ajustes virou perguntas, com o Avançado e uma busca.
- **O Dashboard do seu jeito.** Escolha Simples, Completa ou "Do meu jeito", e esconda ou mude a ordem dos blocos em "Personalizar".
- **Passeio da primeira vez.** Um passeio guiado mostra cada parte do Dashboard. Dá para pular e rever quando quiser pelo "?" no topo ou em Ajustes.
- **Sino com a caixa de avisos.** Os avisos ficam guardados para ler depois, com silenciar por tipo. Na outra aba, o que o Maestro fez sozinho, com Desfazer.
- **Meu dia.** Um painel no Dashboard com a daily pronta para colar, as horas para lançar no card, a semana em números e a passagem de bastão.
- **Parado e prazos, e modo foco.** Pedidos ganham prazo e cobrança pronta para copiar; uma tarefa pode esperar o card de outro time, que o Maestro vigia. "Foco por 1h" segura os avisos e marca o calendário.
- **O que sobe na Subida.** Clique numa Subida agendada para ver tudo o que vai para produção: cards, pacotes, scripts de banco e commits, com "Copiar tudo".
- **Erro em produção vira card.** Um alarme de produção aparece no Dashboard com os erros do log e vira card de bug com um clique.
- **Estimativa e bibliotecas.** Cada tarefa mostra quanto as parecidas levaram, pelo seu histórico. Em Ambientes, as bibliotecas desatualizadas ou com falha, e um agente que atualiza testando.
- **"O que é isso?" em cada bloco.** O "?" ao lado de cada título explica em uma frase o que o bloco mostra e o que fazer com ele, e leva ao glossário com as palavras do app.
- **Telas vazias que explicam.** Quando falta uma conexão ou ainda não há nada, o bloco diz por quê e traz o botão para resolver, em vez de ficar em branco.
- **Novidades desta versão.** Depois de cada atualização, esta janela mostra o que mudou e onde clicar. Dá para rever em Ajustes.
<!-- /gerado:versoes -->

## O que cada parte faz

<!-- gerado:ajuda -->
> Gerado da ajuda do app: é o mesmo texto do botão "?" de cada bloco.

#### Na Sala de controle

| Bloco | O que mostra | O que fazer |
| --- | --- | --- |
| Novidades | O que mudou desde o seu último "Visto": build quebrado, card que mudou no Azure, PR esperando você, Subida que entrou no ar. Com a IA ligada, ela diz por onde começar. | Siga a ordem do "Comece por" e clique em "Visto" quando terminar de ler. |
| Minhas tarefas | Em cima, a tarefa em que você está e onde parou. Embaixo, as outras em árvore: iniciativa, épico, feature. | Na tela Tarefas (no menu lateral, ou "Ver todas") você filtra por estado e tipo do card, procura por número ou branch e vê o card, os commits e os PRs de cada uma. |
| O time agora | Em que Features e cards cada pessoa do time está, até onde cada um chegou (PR, homologação, pipeline) e quando mexeu por último. Lido do Azure DevOps a cada minuto, com o bloco aberto. As sessões do VS Code dos colegas ficam no computador deles e não aparecem aqui. | Clique numa pessoa para ver tudo dela, ou num card para abrir o card. Em "Quem é do time", tire quem não é do time. |
| Parado e prazos | As tarefas que esperam alguém (uma pessoa ou o card de outro time) e os pedidos com prazo perto ou passado. | Copie a cobrança pronta ou avise quem pediu. Nada é enviado sozinho: o texto vai para a área de transferência. |
| Erros em produção | Os alarmes de produção que acabaram de disparar, com os erros do log e a Subida que pode ter causado. Só aparece quando há um. | Crie o card de bug com um clique, ou deixe o Maestro criar e começar a investigação sozinho (Ajustes). |
| Serviços no Datadog | Cada serviço que o Datadog olha, com o pior estado dos monitores dele e os erros nos logs da última hora. Os que pedem atenção vêm primeiro. Só aparece com o Datadog conectado. | Clique em "Ver erros no Datadog" para abrir os logs do serviço. Um monitor em alerta também aparece em "Erros em produção" e pode virar card de bug. |
| Custo da AWS | Quanto cada sistema custou na AWS na última semana, comparado com a semana anterior, lido do Cost Explorer pela tag de custo dos recursos. Um aumento grande logo depois de uma Subida aparece em destaque e vira aviso. | Defina a tag de custo dos recursos (AWS_CUSTO_TAG) em Ajustes › Avançado. Cada leitura custa US$ 0,01; o Maestro lê no máximo a cada 6 horas. |
| Para aprovar | Tudo o que o Maestro faria lá fora e espera o seu ok: PR de correção, respostas a revisões, card novo ou mudado, comentário, post no Teams, pipeline de novo, PR de hotfix de volta para a dev, a mensagem para quem pediu e a página da wiki. Nada disso acontece sozinho. | No sino, aba "Para aprovar": veja o que cada um vai fazer e aprove ou recuse, um a um ou marcando vários. Em "Deixar rodar sozinho" você libera um tipo, se quiser; tudo vem desligado. |

#### Nas outras telas

| Onde | O que mostra | O que fazer |
| --- | --- | --- |
| Wiki do sistema | Quando uma entrega chega em produção, a IA propõe como a página do sistema na wiki do Azure DevOps fica, a partir da página de hoje, do card e do que o Cérebro sabe. | Confira o que muda, ajuste o texto e publique. Nada vai para a wiki sem você aprovar; a página anterior fica no histórico da wiki. |
| Teste no grupo do Teams | A funcionalidade em homologação foi postada no grupo de homologação do Teams, com o roteiro de teste em Excel e quem pediu. Quem testa responde lá, e a resposta aparece aqui sozinha. | "Aprovado" (ou 👍) libera para produção: o de acordo fica registrado com quem aprovou. "Falhou" volta a tarefa para você e vai como comentário no card. Para subir sem a aprovação, registre o de acordo com o motivo. |
| Bugs que voltaram | Um bug que aparece num sistema que recebeu uma entrega há pouco (até 30 dias) é ligado à entrega mais parecida. Cards feitos que voltaram a andar contam como reabertos. | Confirme se o bug veio daquela entrega ou diga que não. Confirmado, o Cérebro guarda a armadilha para quem mexer ali de novo. Sistema com muito retrabalho pede mais testes. |
| Regras que a revisão aprendeu | Comentários que se repetem nas revisões (da IA e dos revisores do time), como "faltou tratar nulo" ou "log sem contexto", viram sugestões de regra. | Ajuste o texto e clique em "Virar regra do time". O Revisor de código passa a cobrar a regra e o Cérebro a guarda. "Deixar de cobrar" desfaz. |
| Fatiar o card grande | Divide uma feature grande em partes que sobem sozinhas, cada uma com o seu card no Azure, filho deste, e a ordem entre elas. | Proponha as partes, mude o que quiser e crie os cards. Nada vai para o Azure antes do seu clique. |
| Agentes ao mesmo tempo | Quantos agentes automáticos trabalham juntos, quem está trabalhando e quem espera vaga. Cada um trabalha na sua cópia do repositório. | Escolha o limite. Mais agentes gastam os créditos do dia mais rápido. |
| Ambientes de teste por PR | Um ambiente temporário para cada pull request, criado pela pipeline do seu time, com quanto ele custa. O Maestro desliga sozinho o que não está em uso. | Configure a pipeline e o custo por hora uma vez. Depois, suba um ambiente pelo PR e desligue quando acabar o teste. |
| Plano da semana | Os cards abertos do time, quem deve pegar cada um (pelo que cada pessoa mexeu) e quais podem andar juntos sem esbarrar na mesma pasta. | Monte o plano no começo da semana, copie para a reunião e passe cada card para a pessoa com um clique. |
| Primeiro dia | Um guia para quem chega no time: como roda o sistema, onde fica cada coisa, regras, quem sabe o quê e uma primeira tarefa pequena. | Escolha o sistema, monte o guia e mande para a pessoa nova. Quanto mais o Cérebro sabe, melhor o guia. |
| Gestão de release | Tudo o que sobe, numa tela: o que entra, o que está em homologação, o que está pronto e o que vai para produção. A linha vermelha diz o que ainda não pode ir. | Clique num card para ver o caminho dele (card, branch, PR, pipeline) e o próximo passo. "+ Subir" escolhe branch, pipeline e etapas; produção sobe das 18 h em diante. |
| Ambientes | O que está em desenvolvimento, homologação e produção, lado a lado, e o que só existe num deles. | Quando aparecer um commit fora do lugar, leve-o de volta para a dev. |
| Pipelines | Uma pipeline por linha, agrupadas por projeto do Azure DevOps: a última execução de cada uma (de qualquer pessoa) e a etapa em que parou. | Use "Pedem atenção" para ver as que falharam ou esperam aprovação. Clique numa linha para ver as etapas e rodar. |
| Agentes | Os agentes de IA que trabalham com você, o que cada um deve e não deve fazer, e o modelo de cada um. | Edite um agente ou o fluxo de um tipo de card para mudar como a IA trabalha. |
| Cérebro | A memória do Maestro: o que ele leu dos repositórios, o que você respondeu aos agentes e o que contou na conversa. | Confira o que ele aprendeu, corrija ou esqueça uma nota; os agentes leem daqui antes de trabalhar em qualquer tarefa. |
| Custos | Quanto a IA gastou, se o mês cabe no orçamento e em que trabalho, sistema e tarefa o dinheiro foi. | Defina um orçamento para o sino avisar antes de passar. Se um trabalho gasta demais, troque o modelo do agente em Agentes. |
| Qualidade | Onde o trabalho fica parado: quanto tempo as suas tarefas passaram em cada etapa (programando, esperando revisão, homologação, a próxima subida, outra pessoa) e qual foi o maior gargalo. Conta em horas úteis, a partir do que o Maestro já registra. | Olhe o maior gargalo e a dica embaixo dele. Clique numa tarefa parada para destravar. Os bugs que voltaram e as regras da revisão ficam logo abaixo. |
| Conexões | Onde o Maestro se liga ao Azure DevOps, à IA (o seu GitHub Copilot), à AWS, às pastas e ao calendário. | Cada conexão diz o que ela liga no app. Sem nenhuma, o Maestro guarda tudo neste computador. |
| Bancos de dados | Os bancos (MySQL, Aurora, MariaDB, PostgreSQL) que os agentes podem consultar para analisar pedidos e bugs. Sempre só leitura: o Maestro confere o SQL, abre uma transação só de leitura e corta por linhas e por tempo. A senha fica no cofre do Windows. | Traga as conexões do DBeaver ou adicione à mão, clique em Testar e ligue "Agentes podem consultar" nos bancos que fizerem sentido. Produção pede uma confirmação a mais. Em "Consultas feitas" você vê o SQL de tudo o que foi consultado. |
| Analisar com o banco | O analista de dados lê a pergunta (o que o card ou o pedido do Teams diz), consulta os bancos liberados só lendo e, quando há, lê o código do sistema para entender as tabelas. | Ajuste a pergunta, escolha os bancos e clique em Analisar. A resposta vem com as consultas usadas: copie e confira no DBeaver antes de responder a quem pediu. |
| Conferir CloudFormation | O especialista em CloudFormation acha os modelos (CloudFormation e SAM) nos repositórios da tarefa, confere cada um no computador (as armadilhas do API Gateway), confere em que conta a conexão da AWS entra e faz um rascunho da subida (change set) que é apagado em seguida. Ele nunca cria, muda ou apaga recurso. | Clique em Conferir antes de subir. Se souber, diga o nome da pilha e a região. Corrija o que ele apontar e confira de novo. Para o rascunho na AWS, a conexão da AWS precisa de cloudformation:ValidateTemplate, DescribeStacks, CreateChangeSet, DescribeChangeSet, DeleteChangeSet, DescribeEvents e DeleteStack (só para a pilha vazia em revisão que o rascunho cria). |
| Agentes da tarefa | Todos os agentes que trabalham nesta tarefa, um por linha, na ordem do fluxo: o nome, em que pé está, quanto já gastou e um botão. Abra a linha para ver o resultado ou pedir de novo. O CloudFormation e o analista de dados sobem para o alto quando o card fala de AWS ou de dados. O resultado de cada um fica guardado no computador; da análise no banco fica só a conclusão e o SQL, nunca o que o banco devolveu. | Para tudo andar sozinho, use "Deixar os agentes fazerem". Se o app fechou no meio, a linha diz "Parou quando o app fechou": clique em Retomar. O que é do Automático (validar e corrigir um bug, o roteiro em homologação) volta sozinho, uma vez só. |
| Quanto o Maestro consulta | Quantos pedidos o app faz a cada serviço (Azure DevOps, Microsoft 365, Datadog, AWS, GitHub), hora a hora. A situação vem do próprio serviço: quando ele diz que está perto do limite ou manda esperar, aparece aqui e no sino. | Nada a fazer quando está tudo "Tranquilo". Perto do limite, o Maestro já confere menos vezes sozinho até passar. Na bateria, deixe ligado "Conferir menos vezes na bateria" para economizar. |
| O que eu vejo | Um lugar só para o que aparece no app: o seu papel (que monta o Dashboard), cada bloco do Dashboard com a ordem, as telas e funções que dá para esconder, e como o Dashboard se comporta. Uma tela desligada some do menu, da busca e do passeio. | Escolha o seu papel e desligue o que você não usa. Nada é apagado: ao ligar de novo, volta como estava. "Mostrar tudo" desfaz tudo de uma vez. |
| Agora e Precisa de mim | No alto do Dashboard, "Agora" mostra a coisa mais importante do momento, com o botão que resolve: o que espera você na caixa (aprovar, revisar PR, prazos, novidades, avisos), o próximo passo da sua tarefa e, conforme a hora, a daily. Embaixo, as próximas. O sino abre a caixa inteira. | Aperte o botão do cartão: resolveu, aparece a próxima. "Depois" tira da frente só por hoje. A meta é chegar a "Nada esperando você agora". |
| Antes da homologação | As tarefas abertas e o que falta na lista de pronto de cada uma (testes, revisão, roteiro). É a aba Agentes e qualidade de cada tarefa, vista de cima. | Comece pela tarefa com mais itens faltando. Clique nela para abrir direto na aba Agentes e qualidade. |
| Pôr à prova | Mostra o que funciona no seu ambiente de verdade. "Conferir de verdade" faz uma leitura inofensiva em cada serviço conectado. O modo ensaio segura o que seria escrito lá fora (post no Teams, card, PR, pipeline, push, o rascunho do CloudFormation na AWS) e mostra o que iria. A conferência também cobre as skills dos agentes e o Maestro no VS Code. "Já rodou de verdade" lista cada função e se ela já deu certo neste computador. | Clique em Conferir de verdade e resolva o que ficar vermelho. Ligue o ensaio dos serviços em que ainda não confia, use o app normalmente e veja em "O que o ensaio segurou". Quando estiver certo, desligue a chave daquele serviço. |

#### Glossário

- **Subida**: A ida de um conjunto de tarefas para produção. Pode ser agora ou agendada; o Maestro monta a branch de release só com os commits dessas tarefas.
- **Subir para homologação**: Levar uma tarefa de um ambiente para o próximo antes da produção: de desenvolvimento para homologação, por pull request e pipeline. Para produção, é uma Subida.
- **Homologação**: O ambiente de teste antes da produção, onde quem pediu confere a tarefa e dá o de acordo.
- **Aviso de homologação**: Um card no Azure que avisa o time que você está testando em homologação. Enquanto ele vale, ninguém sobe nada por cima.
- **Congelamento**: Uma janela em que nada sobe para produção, como o fim do mês ou uma data crítica. Uma exceção fica registrada com o motivo.
- **Pipeline**: A automação do Azure DevOps que compila, testa e publica o código de um repositório.
- **Esteira**: Várias tarefas andando juntas, cada uma na sua pista: planejar, codificar, enviar (com o seu ok), pipeline da dev, testar na dev e homologação. O mascote mostra onde cada uma está.
- **Entrega**: Uma tarefa que chegou em produção (ou foi concluída sem Subida). "Entregas" no menu é onde ficam as Subidas, os ambientes e as pipelines.
- **Card**: Um item do Azure Boards: iniciativa, épico, feature, história, tarefa ou bug. Cada tarefa do Maestro segue o card dela.
- **Tarefa**: O seu trabalho no Maestro sobre um card: a branch, o onde parei, os agentes e a subida. Um pedido vira card, e o card vira tarefa quando você começa.
- **Pedido**: Algo que chegou por mensagem, Teams ou conversa e ainda não é card. A IA organiza e você cria o card com um clique.
- **Onde parei**: Uma nota curta do ponto em que você deixou a tarefa, para voltar a ela sem precisar lembrar.
- **Agente**: Uma IA com uma função só: organizar pedidos, revisar código, corrigir um build, escrever um roteiro de teste.
- **Fluxo de agentes**: A sequência de agentes que trabalha num tipo de card, como bug ou feature, com as paradas em que espera o seu ok.
- **Automático**: O modo em que os agentes trabalham sozinhos e deixam tudo pronto em "Para aprovar". Nada é enviado sem você.
- **Cérebro**: O que a IA sabe dos seus projetos: notas que ela monta lendo os repositórios e o que você ensina. Os agentes leem daqui.
<!-- /gerado:ajuda -->

## Sessões do VS Code (0.76.0)

O Maestro acompanha as sessões do GitHub Copilot que você abre no VS Code (o chat,
o modo agente e a janela de agentes) e no Copilot CLI, e liga cada uma ao que ele
já conhece: o repositório (pela pasta aberta ou pelos arquivos que o Copilot mexeu),
os seus commits feitos enquanto a sessão durou (em qualquer branch do clone, pelo
e-mail do Git), a branch, a tarefa e o card (pelo número citado, como `#4521` ou
`AB#4521`, pela branch da tarefa, ou porque você ligou) e o pedido do Teams de onde a
tarefa veio. Uma sessão grande sem card (8 pedidos ou mais, 1 h 30 com 4 pedidos,
6 arquivos ou 3 commits) aparece numa faixa em Minhas tarefas.

Onde fica: **Mais ações › Sessões do VS Code**, o botão em Minhas tarefas › Ver maior,
a faixa das grandes sem card e, na tarefa, a aba Detalhes. Liga e desliga em
Ajustes › Avançado › Como os agentes trabalham.

O que ele lê (só leitura, a cada 5 minutos, os últimos 14 dias, até 60 sessões):

| De onde | Arquivos |
| --- | --- |
| Chat do VS Code (e Insiders) | `%APPDATA%\Code\User\workspaceStorage\<hash>\chatSessions\*.jsonl` (e o `.json` antigo), com a pasta no `workspace.json` ao lado; as de janela sem pasta em `globalStorage\emptyWindowChatSessions` |
| Copilot CLI e janela de agentes | `%USERPROFILE%\.copilot\session-state\<id>\events.jsonl` e `workspace.yaml` (`COPILOT_HOME` muda a raiz) |

O `state.vscdb` do VS Code nunca é aberto. Do que você escreveu ao Copilot, o Maestro
guarda só o começo dos 3 primeiros pedidos, sem o que parece segredo, e só na
memória. As suas decisões (ligar a uma tarefa, "não precisa de card") ficam em
`Settings.codeSessionLinks`, neste computador. Criar o card abre o rascunho de sempre
(só o "Criar" manda para o Azure) e, se a sessão parece um pedido do Teams ainda solto,
o card nasce dele. "Registrar no card" é um comentário no Azure e espera a aprovação.

Código: `domain/vscode/sessions.ts` (ler e ligar), `main/adapters/vscode/chat-history.ts`
(o disco), `ReposService.sessionCommits` (o `git log`), `application/ai/code-sessions.ts`,
`dialogs/code-sessions.tsx`. O formato dos arquivos do VS Code não é documentado: o
leitor tolera campos que mudam e pula o que não entende.

## Card completo no padrão do board (0.78.0)

Todo card que o Maestro cria passa pelo Copilot da pessoa, também quando parte de algo
já escrito (uma tarefa, um pedido entendido, uma sessão do VS Code): o texto que existe
vira material, e a IA (modelo básico) escreve o card limpo. Sem a IA, vai como estava.

- **Descrição no padrão:** um resumo e três partes com título no Azure: *O que foi pedido*,
  *O que foi feito* e *Como está* (`Andamento: N%` e o que falta). Mais os critérios de aceite.
- **Padrão do board:** `AzureService.boardPattern` lê os até 40 cards mais novos (120 dias)
  da área do time com todos os campos e as sprints de agora e as próximas
  (`teamsettings/iterations`), guardado por 10 minutos. Daí saem as tags mais usadas, se o
  time põe datas, o campo de esforço (Story Points, Effort, Size ou estimativa em horas) e
  os campos que 60% ou mais dos cards têm com o mesmo valor (um `Custom.Sistema`, o
  `Value Area`...), que vão sozinhos.
- **O que vai no card:** `System.Tags`, `System.IterationPath`, `StartDate`, `TargetDate`,
  o esforço e os campos de sempre, só os que o tipo do card tem. O card de uma tarefa
  (o automático) e as partes de um card fatiado ganham a sprint e os campos de sempre.
- **Conferir:** no "Confira antes de criar" a pessoa muda resumo, as três partes, o andamento,
  tags (as do time aparecem ao digitar), sprint, início, fim e esforço. Só o "Criar" manda.

Código: `domain/tasks/board-pattern.ts`, `application/tasks/spoken-cards.ts`, o prompt
`spoken-cards` em `main/adapters/ai/prompts.ts` e `dialogs/spoken-card.tsx`.

## Card da sessão no lugar certo (0.80.0)

- **Sistema:** "Criar card" numa sessão do VS Code escolhe o sistema cujo `repositoryIds` tem o
  repositório da sessão (ou o da tarefa ligada), e o card vai para o board dele.
- **Onde fica na árvore:** `boardPattern` também lê os cards de cima abertos da área do time
  (tudo que não é história, bug, task nem escondido: Iniciativas, Épicos, Features), até 60, com o
  pai de cada um. Eles vêm antes na lista de pais. A IA escolhe o do nível logo acima
  (Iniciativa › Épico › Feature › História/Bug › Task); sem nenhum que combine, propõe uma Feature
  nova (`proposed`) dentro do Épico certo, e o card fica dentro dela. O "Fica dentro de" mostra só
  os do nível certo (`parentsThatFit`), os mais parecidos primeiro, com "Mostrar todos".
- **Andamento e horas:** a IA recebe quantos commits a sessão teve e se mexeu em testes, e usa uma
  régua (commit sem teste 50–70%, com teste 75–85%, PR 90%). Estima as horas da tarefa toda:
  vão em `OriginalEstimate`, e o que falta pelo andamento em `RemainingWork`, quando o tipo tem.
- **Regra das horas (0.81.0):** todo card montado leva horas, sempre em número par (8, 10, 12,
  16, 24...), estimadas como uma pessoa faria sem IA, com folga (`snapHours` sobe para o par de
  cima). Sem a IA, 8 h. O card de cima proposto (Feature nova) não leva horas.

## Tempo real nas tarefas (0.83.0)

- **Sinais (só o que o Maestro já lê neste PC):** os horários dos pedidos ao Copilot nas sessões
  do VS Code e do CLI (`turnsAt`), os commits, as pipelines da tarefa, a tarefa atual (desempata) e,
  se ligado em Ajustes › Avançado, as conversas do Teams do pedido (15 min cada).
- **Blocos:** pedidos e commits a até 30 min um do outro formam um bloco (5 min antes, 15 depois),
  só dentro do horário e dos dias de trabalho, cada minuto para uma tarefa só. Bloco até 2 h depois
  de uma pipeline falhar é "corrigindo o build". Pipeline rodando, espera e sessão sem tarefa não
  contam. Teclado, tela e o texto dos pedidos ficam de fora.
- **Lote:** "Lançar as horas de hoje" (aba Detalhes e modal das sessões) e, no app, sozinho no fim
  do dia (o dia anterior também), vira o lote "Horas de dd/mm" em "Para aprovar": `card-hours`
  soma no `CompletedWork`, baixa o `RemainingWork` pela estimativa e comenta o resumo; quando o dia
  sugere, `card-state` para "em andamento" (começou) ou "resolvido" (foi para homologação).

Código: `domain/vscode/real-time.ts`, `application/ai/code-sessions.ts` (`propose`),
`components/task-sessions.tsx` (`TaskRealTime`).



O app está sendo feito em rodadas pequenas, cada uma para você testar.

| Rodada | O que entrega | Situação |
|---|---|---|
| 1 · Instalador | O app instalável no Windows, gerado pelo GitHub | entregue |
| 1 · Desenho | Protótipo com a primeira tela enxuta, pendências e "Pegar mensagem" simulado | entregue |
| 1 · Teste de captura | No app instalado: clique numa mensagem, o app mostra o que leu | entregue |
| 2 · App de verdade | Pedidos, pendências, tarefas e "onde parei" guardados no computador | entregue |
| 2 · Captura ligada | Atalho → clique → pedido guardado com print → aviso no canto → pendência | entregue |
| 3 · Conectar (0.4.0) | Azure DevOps pelo Azure CLI ou token, repositórios do computador, GitHub Copilot com "Testar IA", aba Administração, diagnóstico | para testar |
| 3 · Visual novo (0.4.1) | Azul no estilo do BTG Pactual, letras Manrope e Inter, componentes do shadcn/ui. Tudo funciona igual à 0.4.0 | para testar |
| 4 · Automático (0.5.0) | Várias mensagens de uma vez; a IA de verdade escreve a tarefa e lê o código (pré-validação); o Automático faz isso sozinho; o aviso acompanha até o fim; telas sem passos manuais; correções viram notas no Cérebro | para testar |
| 5 · Cards do Azure (0.6.0) | Seus cards viram tarefas (confere a cada 5 minutos); card novo pré-validado sozinho; "Criar card" com um clique | para testar |
| 6 · Agora (0.7.0) | A tarefa atual sempre à vista, trocando sozinha pela branch; "onde parei" perguntado ao sair; o tempo em cada tarefa; o card no Azure acompanha (estado ao começar, comentário, horas, concluir com prévia); "Por onde começo?"; som opcional | para testar |
| 7 · Reuniões (0.8.0) | Calendário do Microsoft 365, só lido, com o aplicativo da TI; o seu dia na Visão geral; a tarefa pausa na reunião e o fim pergunta se você volta; avisos esperando durante a reunião; "Por onde começo?" no tempo livre | para testar |
| 8 · Sem cronômetro (0.8.1) | O app não conta mais o tempo das tarefas: sem pausar, sem voltar e sem horas no card. "Pausar" virou "Anotar onde parei"; na reunião, o app pergunta onde você parou e, no fim, só lembra em que tarefa você está | para testar |
| 9 · Cérebro que aprende sozinho (0.9.0) | As notas viram arquivos Markdown numa pasta; o Cérebro aprende com as suas correções e mudanças, com o código que a IA lê e com as mensagens; um juiz decide o que guardar, um bibliotecário escolhe o que vai para a IA, e um jardineiro arruma tudo com o computador parado; "Aprendi esta semana", com Desfazer | para testar |
| 10 · IA local (0.10.0) | Uma IA que roda no computador, de graça e sem rede: o Cérebro acha notas pelo sentido ("estorno" acha "devolução"), e o jardineiro compara notas parecidas com o computador parado. Os arquivos vêm de uma cópia conferida no GitHub, porque o huggingface.co é bloqueado no banco | para testar |
| 11 · Teste de voz (0.10.1) | A voz entende o que você fala, no próprio computador (Whisper), sem mandar o áudio para fora. Em Ajustes: Testar, Testar microfone, Prova da voz e Ouvir. É o primeiro passo da Conversa | para testar |
| 12 · Conversa (0.11.0) | Um agente que pergunta sobre o dia, os cards e as tarefas, só quando você chama; você responde falando ou digitando, e ele atualiza tudo, com o GitHub Copilot e com Desfazer em cada coisa. Sai o "Anotar onde parei" | para testar |
| 13 · Check-in (0.12.0) | A Conversa vira **Check-in**, que fala como um Product Owner: você conta as tarefas novas, ele cria cada uma e pergunta o que falta. Sai o "Pegar mensagem" (copie e cole, ou conte no check-in). Voz neural que lê as perguntas sem soar robótica, barra de título própria e ícone novo | para testar |
| 14 · mharness (0.13.0) | Novo nome. AWS Bedrock ao lado do Copilot; clonar repositórios do Azure; agentes "Validar com IA" e "Pode iniciar"; subida para dev e homologação; Subida para produção só com os commits das tarefas; voz do Polly. Instalador publicado em Releases, pronto para ser assinado | para testar |
| 15 · Subida agendada (0.14.0) | A Subida para produção agendada é montada na hora em que você agenda (conflito aparece já) e entregue a uma pipeline "mharness-agendador" no Azure DevOps, que espera a hora sem ocupar agente, libera o pull request e roda a pipeline de produção, com o mharness fechado. Mudar horário, Subir agora e Cancelar; hora de Brasília; até 29 dias à frente. Congelamento de produção em Ajustes (dias da semana, fim de mês, datas e feriados nacionais), com motivo escrito para subir mesmo assim. Sem o agendador, o próprio app sobe na hora (fica aberto, computador acordado, nada sobe se a hora passar) | para testar |
| 16 · Login da Microsoft no Azure DevOps (0.14.1) | O Azure DevOps entra com a conta Microsoft da própria pessoa, pelo navegador, com as permissões dela, como a extensão do Azure: sem token pessoal (PAT) e sem Azure CLI. O login fica cifrado e é renovado sozinho; o git usa o mesmo login para clonar e enviar | para testar |
| 17 · Hoje (0.15.0) | Visão geral, Tarefas e Caixa de entrada viram uma tela só, **Hoje**: a tarefa atual e anotar pedido no alto, "Precisa de você" e pendências logo abaixo, e o quadro com a coluna **Pedidos** antes de "A fazer". O que precisa de você numa tarefa aparece no próprio cartão. Links antigos abrem a Hoje | para testar |
| 18 · Fluxo completo e casa arrumada (0.16.0) | Começar a tarefa num clique (branch da dev, checkout e VS Code); PR para dev com texto da IA, card ligado e revisores sugeridos; revisão da IA e testes antes do PR; o card anda sozinho até homologação e produção; homologação quando o build de dev fica verde; rollback de uma Subida num botão; notas de versão escritas pela IA; a IA completa cards vagos; Copilot com conta da empresa (EMU e .ghe.com); visual preto e branco com abas no topo. Por dentro: código morto removido, bibliotecas atualizadas (React 19, Electron 45.6), travas de segurança do Electron e o código organizado em camadas e domínios | para testar |
| 19 · Maestro (0.17.0) | Novo nome e ícone novo (um M com a batuta). Os dados, os logins (Azure, Copilot, AWS), o agendador "mharness-agendador" e o perfil da AWS de quem já entrou continuam valendo; os comentários antigos assinados pelo mharness continuam reconhecidos | para testar |
| 20 · Sala de controle (0.18.0) | Uma tela só, a inicial, com tudo ao vivo: ações diretas (anotar pedido, check-in, rodar pipeline, subir para homologação, **Agendar Subida**), os números de agora, suas tarefas (anotar, onde parei, comentar no card), check-in ali mesmo, linha do tempo do dia, fluxo ao vivo, saúde de cada repositório por ambiente, "Para aprovar · feito pela IA" e previsão de prazo por sistema. A busca recebe ordens ("sobe o #4521 hoje às 22h"). Detalhes abrem em janela por cima. Tema escuro da Sala no app todo, como padrão; o claro continua em Ajustes e no botão do cabeçalho | para testar |
| Depois | VS Code | a fazer |

O app instalado trabalha com **os seus dados**, guardados no seu computador. Ele
só fala com o Azure DevOps, com o GitHub Copilot e com o Microsoft 365 depois que
você conecta. No Azure, ele lê; nos seus cards, escreve o estado ao começar e o
"onde parei", e cria um card quando você clica em **Criar card**. Do Microsoft
365, só lê o seu calendário. A IA local roda no seu computador e não manda nada
para fora; o áudio do microfone também não sai dele e não é guardado. O
check-in só começa quando você chama. O app não conta o tempo das tarefas. O que ainda não
funciona de verdade (branches, pipelines, subidas) não aparece nele; o desenho
dessas telas está no protótipo, com dados de exemplo.

## Instalar no Windows

Não precisa compilar nada nem ser administrador.

1. No GitHub, abra **Releases** e baixe o `Maestro-Setup-….exe` da versão mais
   nova. Para uma versão de teste entre duas versões: **Actions → windows**, a
   execução mais recente, e em **Artifacts** baixe **Maestro-Windows**.
2. Rode o instalador. Enquanto ele não for assinado, o Windows mostra "O Windows
   protegeu o computador": clique em **Mais informações** e depois em
   **Executar assim mesmo**.

Instalar por cima de uma versão anterior (do Harness e do mharness também) mantém os seus dados.

### Atualização automática

A partir da 0.25.0, o Maestro instalado procura versão nova sozinho (ao abrir e
a cada 4 horas), baixa em segundo plano e instala quando você fecha o app. Em
**Ajustes › Geral › Versão e atualizações** dá para procurar agora, ver o
andamento, **Reiniciar e atualizar** na hora, ou desligar a procura sozinha.
Depois de atualizar, as Novidades da versão abrem sozinhas.

- **De onde vem:** só de `ATUALIZACOES`, em Ajustes › Avançado, que a TI
  preenche. Não há origem embutida no app: vazio, ele não procura, e "Procurar
  agora" diz o que falta. Aceita `github:dono/repositorio` (as versões de um
  repositório do GitHub) ou o endereço https de uma pasta da empresa (um bucket
  do S3, um servidor) com o `latest.yml`, o instalador e o `.blockmap` de cada
  versão.
- **Repositório privado:** o GitHub só entrega as versões de um repositório
  privado com um token. Crie um token *fine-grained* só deste repositório, com
  **Contents: Read**, e guarde em `ATUALIZACOES_TOKEN` (fica cifrado). Num
  endereço da empresa, o mesmo token vai como `Authorization: Bearer`.
- **O que o workflow publica:** além do `Maestro-Setup-<versão>.exe`, o
  `latest.yml` e o `.blockmap` (o `electron-builder.yml` tem o `publish` só para
  gerá-los). Sem o `latest.yml` na versão, o app diz que não achou atualização.
- A primeira versão com o atualizador (0.25.0) ainda precisa ser instalada à
  mão; as seguintes chegam sozinhas.

### Publicar uma versão

1. Suba a `version` no `package.json` (e no `package-lock.json`).
2. Mescle na `main`. O workflow **windows** monta o instalador, assina quando há
   certificado e, se essa versão ainda não foi publicada, cria a etiqueta
   `v<versão>` e publica em **Releases**, com o SHA-256 nas notas.
   (Enviar a etiqueta `v<versão>` à mão também funciona.)

### Assinatura do instalador

O workflow assina sozinho assim que um certificado estiver configurado no
GitHub (Settings › Secrets and variables › Actions). Sem certificado, o
instalador sai sem assinatura, como antes. O passo "Is the installer signed?"
mostra o resultado.

- **Azure Artifact Signing** (antes Trusted Signing). Configure:
  - secrets: `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` e `AZURE_CLIENT_SECRET`, de
    um app registration com o papel *Artifact Signing Certificate Profile
    Signer* na conta de assinatura;
  - variables: `SIGNING_ENDPOINT` (por exemplo
    `https://eus.codesigning.azure.net`), `SIGNING_ACCOUNT` (o nome da conta),
    `SIGNING_PROFILE` (o perfil de certificado) e `SIGNING_PUBLISHER` (o nome
    que aparece no certificado).
- **Um arquivo de certificado (.pfx)**: os secrets `WIN_CSC_LINK` (o arquivo
  em base64) e `WIN_CSC_KEY_PASSWORD`. Certificados OV e EV emitidos desde
  junho de 2023 ficam num token ou numa nuvem do emissor e não saem como
  `.pfx`. Esse caminho serve só para um certificado que ainda saia como arquivo.

Assinar tira o "editor desconhecido", mas o SmartScreen ainda pode avisar nas
primeiras semanas, até o certificado ganhar reputação (isso vale para OV e EV
desde 2024).
Se a sua empresa bloquear o instalador, dá para abrir pelo código (veja abaixo).

## Como usar

| Para | Faça |
|---|---|
| Guardar uma mensagem do Teams | Copie a mensagem no Teams e cole com `Ctrl + Alt + A` (de qualquer janela) ou na caixa da primeira tela. Colar uma mensagem copiada do Teams já diz quem pediu. Ou conte no **Check-in**. |
| Transformar em pendência | Na coluna Pedidos da tela Hoje, **É pendência de…**, ou no aviso do canto (com o Automático ligado), clique na tarefa. Dá para desfazer ali mesmo. |
| Criar uma tarefa | **Virar tarefa**: no aviso, na coluna Pedidos ou ao anotar. Um clique, sem formulário: a IA escreve a tarefa (ou regras simples, sem IA). Com o **Automático** ligado, nem isso. |
| Corrigir uma tarefa | Na própria tarefa, **Corrigir**. Se nunca foi tarefa, **Não era tarefa** devolve o pedido à coluna Pedidos. |
| Dizer em que pé está | **Começar** e **Concluir** no quadro, ou "Andamento" dentro da tarefa. |
| Contar o que tem de novo e não perder o fio | **Check-in** (no topo, no cartão "Agora", na bandeja ou `Ctrl + Alt + O`): você conta as tarefas que chegaram, o app cria cada uma e pergunta o que falta; depois pergunta onde você parou e o resto do dia. Responda falando ou digitando. Na tarefa, **Corrigir**. |

Fechar a janela **não encerra o app**: ele continua ao lado do relógio, e os
atalhos continuam valendo. Para encerrar de verdade, clique no ícone com o botão
direito e escolha **Sair**. Em Ajustes dá para trocar os atalhos e pedir que o
app abra junto com o Windows.

### Roteiro de teste

1. **Colar e virar pendência.** Crie uma tarefa e comece. No Teams, copie uma
   mensagem, aperte `Ctrl + Alt + A` e cole. Na Caixa de entrada, **É pendência
   de…** e escolha a tarefa. Confira a pendência na primeira tela.
2. **Fechar e abrir.** Feche a janela, use o atalho de novo (deve funcionar),
   depois saia pelo ícone ao lado do relógio e abra o app outra vez. Tudo deve
   estar lá.

## Check-in, voz e janela (0.12.0)

**O check-in fala como um Product Owner.** O botão **Conversar** virou
**Check-in**, e a primeira pergunta agora é "O que tem de novo? Me conta as
tarefas que chegaram ou que você começou." Você conta do seu jeito ("A Marina
pediu um filtro por data no extrato, já comecei"), e ele:

- **cria uma tarefa para cada coisa** que você contou, com quem pediu, o
  sistema, o prazo e a urgência que deu para entender. Se você disse que já
  começou, ela vira a tarefa atual;
- **pergunta o que falta**, uma coisa por vez, até 4 perguntas de volta: o que
  precisa ficar pronto (os critérios de pronto), para quando é, quem pediu e de
  que sistema é. A resposta completa a tarefa que ele acabou de criar;
- depois segue com as perguntas de sempre (cards novos, o que vence hoje, onde
  você parou).

Cada tarefa criada e cada detalhe completado tem **Desfazer** enquanto o
check-in está aberto. Uma coisa vaga ("ver aquilo do relatório") continua indo
para a Caixa de entrada como pedido. Uma tarefa que já existe com o mesmo nome
não é criada de novo. Para entender as respostas abertas, o check-in usa o
GitHub Copilot, como a Conversa usava; sem ele, as regras simples continuam
valendo.

**Sai o "Pegar mensagem".** O app não lê mais a tela do Teams: não há mais o
atalho `Ctrl + Alt + P`, a camada escurecida, o leitor de tela nem o "Teste de
captura". Para trazer uma mensagem, copie e cole em **Anotar pedido**
(`Ctrl + Alt + A`), ou conte no check-in. Os pedidos e os prints que já estavam
guardados continuam lá.

**Uma voz que não soa robótica.** As perguntas agora são lidas pela voz
**Faber**, uma voz neural em português do Brasil (Piper, pelo sherpa-onnx). Ela
roda no próprio computador, sem internet e sem mandar nada para fora, e vem
dentro do instalador (ele fica uns 80 MB maior). Em Ajustes › Geral ›
Teste de voz, **Ouvir** mostra a voz Faber primeiro e as vozes do Windows
depois; a escolhida é a que o check-in usa. Se a voz neural não abrir, o app lê
com a voz do Windows, como antes.

**A voz mais natural é a do Amazon Polly.** Com a AWS conectada (a mesma
entrada do Bedrock: chaves de acesso do IAM ou um perfil do AWS CLI; a chave só
do Bedrock não serve para o Polly), as perguntas são lidas pela voz **Camila**
do Polly, a generativa onde ela existe e a neural nos outros lugares. O texto
da pergunta vai para a AWS e o som volta, sem ser guardado. Em Administração,
`POLLY_VOZ` troca a voz (Camila, Carolina, Vitória, Leo ou Thiago) e `POLLY_REGIAO` a região,
se for outra que a do Bedrock. Sem a AWS, ou se ela falhar, quem lê é a Faber;
sem ela, a voz do Windows. O IAM precisa permitir `polly:SynthesizeSpeech`.

**A janela é do app.** A barra de cima do Windows saiu: o topo do app é a barra
da janela, com minimizar, maximizar e fechar no canto, e dá para arrastar a
janela por ele (dois cliques maximizam). **Ícone novo** na janela, na barra de
tarefas, no instalador e ao lado do relógio.

### Roteiro de teste da 0.12.0

1. **Instale por cima da 0.11.0.** Seus dados continuam lá.
2. **A janela.** Arraste pelo topo, maximize com dois cliques e use os três
   botões do canto. Confira o ícone na barra de tarefas e ao lado do relógio.
3. **A voz.** Em Ajustes › Geral › Teste de voz, **Ouvir** com a voz Faber, e
   compare com uma do Windows.
4. **Check-in.** Clique em **Check-in** e conte duas tarefas novas numa
   resposta só, com quem pediu. Responda o que ele perguntar de volta. Confira
   as duas no quadro, com os critérios de pronto preenchidos.
5. **Desfazer.** Desfaça uma tarefa criada e confira que ela sumiu do quadro.
6. **Me conte** se ele criou tarefas demais ou de menos, se alguma pergunta de
   volta não fez sentido, e o que achou da voz.

## Login da Microsoft no Azure DevOps (0.14.1)

**O Azure DevOps entra com a sua conta Microsoft, como a extensão do Azure e o
Git Credential Manager.** Sem token pessoal (PAT) e sem Azure CLI.

- **Conectar.** Em Conexões, no cartão Azure DevOps, cole o endereço da
  organização e clique em **Conectar**. O navegador abre a página da Microsoft,
  com o MFA e as regras da empresa; você entra com a sua conta e volta para o
  app. Se o navegador não voltar, **Usar um código**.
- **As permissões são as suas.** O app pede o Azure DevOps inteiro
  (`499b84ac-1321-427f-aa17-267ca6975798/.default`), e o Azure DevOps deixa
  fazer só o que a sua conta pode: ler os projetos, mexer nos seus cards, abrir
  pull requests e rodar pipelines onde você tem acesso.
- **O diretório.** O app descobre o diretório (tenant) da organização pelo
  endereço dela e entra nele. Numa organização de contas pessoais da Microsoft
  (sem diretório), entra por `organizations`, como o Git Credential Manager.
- **O aplicativo do login** é o do Visual Studio
  (`872cd9fa-d31f-45e0-9eab-6e460a02d1f1`), o mesmo que o Git Credential
  Manager usa. Se a TI pedir outro, ele vai em `AZURE_DEVOPS_CLIENT_ID`.
- **O que fica guardado:** o login renovável, cifrado pelo Windows, só para o
  seu usuário. O token de acesso fica só na memória, vale cerca de uma hora e é
  renovado sozinho. **Desconectar** apaga o login do app.
- **O git** (clonar, enviar a branch da correção, montar a Subida) usa o mesmo
  login, no cabeçalho de cada comando. Nada vai para a URL nem para o
  `.git/config`.
- **Outras formas:** em Administração, `AZURE_DEVOPS_ENTRADA` = `az` volta para
  o Azure CLI, e `pat` usa um token pessoal.

### Roteiro de teste do login da Microsoft

1. Em Conexões › Azure DevOps, **Desconectar** (se estava conectado) e
   **Conectar**. O navegador deve abrir a página da Microsoft.
2. Entre com a sua conta. A aba diz "Pronto" e o cartão mostra a sua conta,
   "com a sua conta Microsoft".
3. Escolha os projetos. Em Tarefas, **Atualizar cards**.
4. Feche e abra o app: o Azure DevOps continua conectado, sem pedir login.
5. **Me conte** se a empresa bloqueou o login (o cartão diz "As regras da
   empresa bloquearam este acesso") e o número AADSTS do diagnóstico.

## AWS Bedrock

**O Claude, pela conta da AWS da empresa, como IA do app.** Ele faz tudo o que
o GitHub Copilot faz: escreve a tarefa a partir de um pedido, pré-valida lendo
o código (só lendo) e entende as respostas da Conversa. Você pode usar só o
Copilot, só o Bedrock, ou os dois.

- **Conectar.** Em Conexões, no cartão **AWS Bedrock**: a região (us-east-1,
  sa-east-1…), o perfil do AWS CLI (opcional, inclusive de login único: rode
  `aws sso login --profile nome` antes) ou uma chave do Bedrock (opcional, fica
  cifrada), e o modelo. **Conectar** faz uma pergunta minúscula para conferir.
- **Como o app entra na AWS**, nesta ordem: a chave do Bedrock; as chaves de
  acesso do IAM (em Administração, cifradas); o perfil escolhido; e, sem nada
  disso, o que a AWS já usa neste computador.
- **O modelo.** O padrão é `anthropic.claude-opus-5-5`. Se a conta ainda não tem
  acesso a ele, use `anthropic.claude-sonnet-5`, liberado para toda conta. A
  conta precisa da permissão `bedrock-mantle:CreateInference`.
- **As duas conectadas.** O app usa uma só: o Copilot, a não ser que você
  clique em **Usar esta IA** no cartão do Bedrock (ou escolha em Administração,
  `IA_PROVEDOR`). Se a escolhida cair, a outra continua.
- **Os créditos** seguem a mesma conta (1 crédito = US$ 0,01), estimados pelo
  preço de cada modelo. O limite por pré-validação e o limite do dia valem
  igual.
- **O que vai para a AWS** é o mesmo que vai para o Copilot. A pré-validação
  usa as mesmas três ferramentas de leitura (ver, buscar, listar), presas aos
  repositórios da tarefa. Os pedidos passam pelo proxy e pelos certificados do
  Windows, como os do Azure.

### Roteiro de teste do Bedrock

1. Em Conexões, no cartão **AWS Bedrock**, preencha a região e o perfil (ou a
   chave) e clique em **Conectar**. Deve aparecer "Conectado", com o modelo e
   a região.
2. **Testar IA.** Se der "não pode usar este modelo", troque para
   `anthropic.claude-sonnet-5` e conecte de novo.
3. Com o Copilot também conectado, **Usar esta IA** no Bedrock. Pré-valide uma
   tarefa e confira o resultado.
4. **Me conte** quanto tempo a pré-validação levou e quantos créditos gastou,
   comparado ao Copilot.

## Subida para desenvolvimento e homologação

Depois que a tarefa tem código numa branch (por exemplo, pelo "Pode iniciar"),
o próximo passo dela passa a ser subir. Tudo pelo Azure DevOps, sem a pessoa
abrir o Azure:

- **Desenvolvimento:** o app abre um pull request da branch da tarefa para a
  branch de dev, ligado ao card e com o **juntar sozinho** ligado: ele entra
  assim que as regras do repositório (aprovação, build) deixarem. Juntado, o app
  roda a pipeline na branch de dev **só com o build e o deploy em dev** (os
  testes e os outros ambientes ficam pulados).
- **Homologação:** o mesmo para a branch de homologação, e a pipeline roda **o
  fluxo todo** até o deploy em homologação, testes inclusive. Depois, "O
  cliente aprovou" ou "Pediu ajustes" na tarefa.
- **Produção** sobe pela Subida (release), com o de acordo do cliente e só os
  commits da tarefa: veja abaixo.
- **Agendar:** uma subida agendada começa sozinha na hora marcada.
- **Sozinho:** a cada minuto o app confere os pull requests e as execuções; a
  tarefa mostra em que pé está, e o histórico conta cada passo. A cada seis
  horas ele procura as pipelines dos sistemas de novo.
- **O que o app adivinha, e você pode corrigir:** as branches de cada ambiente
  (develop/dev, homolog/hml/staging, main/master), em Conexões, no sistema; e o
  que cada stage da pipeline YAML faz (build, teste, deploy em qual ambiente),
  pelo nome, em Pipelines.

### Revisão da IA antes de juntar

Com uma IA conectada (Copilot ou Bedrock), o código do sistema neste computador
e a IA liberada para ele, cada pull request de subida passa pela IA antes de
juntar:

1. O pull request abre **sem** o juntar sozinho. A tarefa mostra "IA revisando".
2. O app traz a branch da tarefa e a do ambiente do servidor, deixa o código da
   tarefa numa pasta à parte (o seu clone fica como está) e manda o diff para a
   IA, que também lê o código em volta (só leitura).
3. O resultado vira um **comentário no pull request** do Azure DevOps (veredito,
   resumo e cada achado com arquivo e linha) e aparece na tela da tarefa, em
   "Revisão da IA do pull request".
4. "Pode subir" ou "Pontos de atenção": o app liga o juntar sozinho e a subida
   segue como sempre. "Segura a subida" (um problema sério): o pull request fica
   aberto, sem juntar sozinho, e o comentário fica ativo no Azure. Corrija na
   branch da tarefa e clique em **Revisar de novo**, ou em **Subir mesmo assim**
   (o comentário no Azure fica marcado como "não será corrigido").

Em Administração, `REVISAO_IA` escolhe: `bloquear` (padrão, como acima),
`avisar` (só comenta, nunca segura) ou `desligada`. Se a revisão não rodar (sem
rede, limite de créditos), a subida segue sem ela e a tarefa diz por quê. O
teto de créditos é o dobro de `COPILOT_LIMITE_CREDITOS`.

### Roteiro de teste da subida

1. Abra Conexões › o sistema: confira as branches de Desenvolvimento,
   Homologação e Produção que o app achou.
2. Abra Pipelines: confira se cada stage está com o ambiente certo.
3. Numa tarefa com uma correção, clique em **Subir para Desenvolvimento**.
   Confira o comentário da revisão da IA no pull request do Azure (depois dele,
   o juntar sozinho é ligado) e aprove.
4. Em até um minuto depois de juntar, a pipeline deve começar só com o build e
   o deploy em dev, e a tarefa ficar "No ar" quando terminar.
5. **Me conte** os nomes dos stages das pipelines de vocês e se algum foi
   adivinhado errado.

## Subida para produção (release seletivo)

Produção nunca recebe homologação inteira: só as tarefas que você escolhe, cada
uma com um de acordo registrado. Em **Subidas**:

- **De acordo:** em cada tarefa no ar em homologação, **Registrar de acordo**.
  Ou o cliente, colando a conversa do Teams em que ele aprova; ou você mesmo
  autoriza, dizendo por quê (uma correção urgente, por exemplo). O de acordo
  fica na tarefa e vira um **comentário no card**, com quem deu e a evidência
  (segredos colados junto são tirados).
- **Montar a Subida:** marque as tarefas e clique em **Montar Subida**. Para
  cada repositório, o app cria `release/AAAA-MM-DD-HHmm` **a partir da branch
  de produção**, numa pasta à parte (o seu clone não muda), e leva **só os
  commits de cada tarefa**, um por um (cherry-pick). Os commits de uma tarefa
  são os da linha da própria branch desde que ela saiu da base; o que entrou
  nela por um merge de outra branch não conta, e o que já está em produção é
  pulado.
- **O que fica de fora:** a Subida diz quantos commits de homologação ficam de
  fora (de outras tarefas) e quais são, em **Ver os commits**.
- **Conflito:** se um commit não entra limpo sobre produção (por exemplo, ele
  depende de outra tarefa que ainda não subiu), nada é enviado: a Subida diz a
  tarefa, o commit e os arquivos. Cancele e monte sem ela.
- **Pull request e pipeline:** o app abre o pull request da release para
  produção, ligado a todos os cards, com o juntar sozinho. Juntado, a pipeline
  roda o fluxo todo (build e testes) até o deploy em produção, sem os deploys
  de dev e homologação. No ar, a tarefa vai para Concluída.
- **Agendar:** "Marcar para depois" monta a Subida sozinha na hora marcada (por
  exemplo, à noite), com produção como estiver naquela hora.
- **Revisor de subida:** a aba Agentes mostra o que ele separou em cada Subida.

### Roteiro de teste da Subida

1. Numa tarefa no ar em homologação, abra Subidas e clique em **Registrar de
   acordo**. Cole uma mensagem do Teams e confira o comentário no card.
2. Marque a tarefa e clique em **Montar Subida** › **Montar agora**.
3. No Azure, confira a branch `release/...`: ela deve ter produção mais só os
   commits da tarefa. Confira a lista do que ficou de fora em **Ver os
   commits**.
4. Aprove o pull request para produção. Em até um minuto depois de juntar, a
   pipeline deve rodar até o deploy em produção.
5. **Me conte** se algum commit que era da tarefa ficou de fora, ou se entrou
   algum que não era.

## Agentes da tarefa: "Validar com IA" e "Pode iniciar"

Na tela da tarefa, abaixo da pré-validação, ficam os dois agentes que vêm
depois dela. A aba **Agentes** mostra todos, o que cada um faz e o que fizeram
por último.

- **Validar com IA.** A IA segue o cenário da tarefa pelo código, só lendo, e
  diz se ele acontece ("O cenário acontece no código", "O código já faz o que a
  tarefa pede" ou "Falta informação"), os passos para ver acontecer e onde, no
  código, ele acontece.
- **Pode iniciar.** O app cria a branch `fix/<card>-<AAAAMMDD>` a partir da
  branch de origem de cada repositório, como está no servidor, numa pasta à
  parte (um worktree do Git em `correcoes`, dentro da pasta `dados` do app): o clone da
  pessoa e o que ela tem aberto nele não mudam. A IA corrige ali, só com
  ferramentas para ler e mudar arquivos dentro dessa pasta (nada de rodar
  comandos). O app grava um commit `#<card> <título>`, envia a branch e abre o
  pull request para a branch de dev do repositório, ligado ao card. Você revisa
  e aprova no Azure DevOps: o app nunca aprova nem junta.
- **Só o que precisa.** A correção mexe nos repositórios que a pré-validação e
  a validação citaram; um repositório em que nada mudou fica sem branch e sem
  pull request. Se a IA não mudar nada, o porquê dela fica na tarefa.
- **Os dois funcionam com o Copilot e com o Bedrock.** O teto de créditos da
  correção é três vezes o da pré-validação (`COPILOT_LIMITE_CREDITOS`).
- **Envio.** Com o token do Azure DevOps (`AZURE_DEVOPS_PAT`) no cabeçalho;
  sem ele, com o login que o Git do computador já usa (o Git Credential Manager
  do Git para Windows).

### Roteiro de teste dos agentes

1. Numa tarefa pré-validada de um sistema com a IA liberada, clique em
   **Validar com IA**. Confira se o veredito, os passos e os arquivos fazem
   sentido.
2. Clique em **Pode iniciar**. Deve aparecer a branch, quantos arquivos
   mudaram e **Abrir o pull request**. Abra e confira o diff e o card ligado.
3. Confira que o seu clone continua na branch em que estava, com o que você
   tinha aberto.
4. **Me conte** quanto tempo e quantos créditos cada um gastou, e se a
   correção fez só o que a tarefa pedia.

## Clonar repositórios do Azure

Os repositórios dos seus sistemas que ainda não estão no computador aparecem
em Conexões › **Pastas do computador** com "Falta clonar". Um botão clona todos
os que faltam, ou um só pelo **Clonar** ao lado dele. Cada clone já fica ligado
ao sistema, sem procurar de novo.

- **Onde.** Na pasta de `PASTA_REPOSITORIOS`. Sem ela, no primeiro lugar de
  sempre que existe (`source\repos`, `C:\src`, `D:\repos`...); essa pasta
  passa a ser a dos repositórios. Uma pasta com o mesmo nome que já é o
  repositório só é reconhecida; uma que é outra coisa fica intacta, e o clone
  vai para `<pasta>\<projeto>\<nome>`.
- **Como.** Com o Git do computador, usando o mesmo token do Azure DevOps
  (`AZURE_DEVOPS_PAT`, no cabeçalho, nunca na URL nem no `.git/config`) e o
  proxy de `HTTPS_PROXY`. Sem o Git, o app diz isso uma vez e não tenta os
  outros.

### Roteiro de teste do clone

1. Em Conexões › Azure DevOps, **Conectar** e marque um projeto cujo código
   você ainda não tem.
2. Em **Pastas do computador**, clique em **Clonar os N que faltam**. Deve
   aparecer "Clonei N repositórios." e o repositório com a branch dele.
3. **Me conte** se a pasta escolhida foi a esperada, e o erro exato se algum
   não clonou.

## Automático (0.5.0)

Com o **Automático** ligado (Ajustes → Geral, ou **Ligar o Automático** no
cartão do Copilot), o que você pega ou cola vira tarefa sem nenhum clique:

1. A IA lê as mensagens e decide: é um **pedido novo**, é **pendência** de uma
   tarefa que já existe, ou **não é pedido** (um "obrigado", por exemplo).
2. Pedido novo vira tarefa com título, descrição, "como saber que está
   pronto", sistema, prioridade e prazo ("até sexta" vira a data de sexta).
3. Se a IA pode ler o código daquele sistema (Conexões → Sistemas → "A IA pode
   ler o código"), ela **pré-valida**: diz o que entendeu, onde mexer, o que
   muda, as dúvidas para quem pediu, os cuidados e o tamanho.
4. O aviso no canto acompanha tudo: "Entendendo o pedido…", "Tarefa criada",
   "Pré-validação pronta", com **Abrir tarefa** e **Desfazer**. Se você não
   estiver olhando o app quando a pré-validação terminar, o aviso volta.

Com o Automático desligado, pegar ou colar só guarda o pedido, e **Virar
tarefa** faz o mesmo caminho com um clique.

**Limite por dia.** O que o app faz sozinho gasta no máximo
`COPILOT_LIMITE_DIA` créditos por dia (padrão 100; o Copilot Business dá 1.900
por mês, uns 90 por dia útil). Antes de cada pré-validação, o teto dela
(`COPILOT_LIMITE_CREDITOS`, padrão 50) precisa caber no que sobra. Passou do
limite, a tarefa ainda é criada, com regras simples, e a pré-validação espera o
seu clique. O que você pede com um clique não conta. Ajustes → Geral mostra
"Hoje: X de Y créditos".

**O que vai para o GitHub Copilot:** o texto das mensagens, com os nomes de
quem escreveu; os nomes dos sistemas e dos repositórios; os títulos das suas
tarefas abertas; as notas do Cérebro que combinam com o pedido; e o código, só
dos sistemas em que a IA pode ler o código. **Os prints não saem do
computador.**

**Se algo der errado:**

- Sem rede, ou a IA demorou demais: a tarefa sai com regras simples.
- Problema no login ou na política do Copilot: o Automático espera, e o cartão
  do Copilot diz o que fazer. Quando voltar, continua de onde parou.
- O app fechou no meio de uma pré-validação: ela fica "interrompida", e só roda
  de novo quando você pedir. O que só estava na fila continua.

O Automático só age no que chega **depois** de ligado: nunca pré-valida a Caixa
de entrada antiga.

### Roteiro de teste da 0.5.0

É a primeira vez com a IA de verdade.

1. **Instale por cima da 0.4.1.** Seus dados continuam lá.
2. **Copilot.** Em Conexões, se ainda não fez: **Conectar** e **Testar IA**.
3. **Várias mensagens.** No Teams, `Ctrl + Alt + P`, clique em duas mensagens
   do mesmo pedido e aperte **Enter**. No aviso, **Virar tarefa**. Confira o
   título, o sistema e o prazo, e use **Corrigir** no que estiver errado.
4. **Pré-validação.** Em Conexões → Sistemas, marque "A IA pode ler o código" em
   um sistema cujo código está no computador. Numa tarefa dele, **Pré-validar
   com IA** e espere (pode levar alguns minutos). Responda "Está certo" ou "Não
   é isso" em um item e veja a nota no Cérebro.
5. **Automático.** Ligue em Ajustes → Geral. Pegue uma mensagem de verdade e
   acompanhe o aviso até "Pré-validação pronta". Depois, numa tarefa criada
   assim, **Não era tarefa**.
6. **Me conte:** o que a IA errou (título, sistema, prazo, pendência ou não),
   quanto tempo levou, e quantos créditos gastou ("Hoje: X de Y" em Ajustes).
   Se algo ficar em "Precisa de atenção", **Gerar diagnóstico** e me mande o
   `conexoes.json`.

## Conversa (0.11.0)

**Um agente que conversa com você.** Ele pergunta sobre o dia, os cards e as
tarefas; você responde falando (ou digitando), e ele atualiza tudo, com o
GitHub Copilot que o app já tem. Sai o "Anotar onde parei": ninguém para para
digitar onde parou.

- **Só quando você chama.** Pelo botão **Conversar** (na 0.12.0, **Check-in**) no topo do app ou no
  cartão "Agora", pelo item **Conversar** da bandeja, ou com `Ctrl + Alt + O`
  (o mesmo atalho de antes, que agora abre a Conversa). Ela nunca começa
  sozinha.
- **Uma pergunta por vez, no máximo 5.** As perguntas vêm das regras do app,
  não da IA, e mudam com a hora do seu dia (Ajustes › Geral › Seu horário):
  - **de manhã** (nas 2 primeiras horas): os cards que chegaram, o que vence
    hoje, as dúvidas da pré-validação que você ainda não mandou e por onde
    começar;
  - **no meio do dia:** onde você parou na tarefa atual, as pendências dela e
    o que vence hoje;
  - **no fim do dia** (na última 1 h 30): onde você parou em cada tarefa que
    mexeu hoje e as pendências da tarefa atual;
  - **sempre por último:** "Mais alguma coisa? Algum pedido novo?" (na
    0.12.0, "O que tem de novo?" passou a ser a primeira).
- **Como você responde.** O app lê a pergunta com a voz do Windows e começa a
  ouvir ("Ouvindo…"). Quando você para de falar, o texto aparece e vai sozinho
  em 2 segundos; nesse tempo dá para **Corrigir**. Também dá para digitar,
  **Pular** e **Encerrar**. Em Ajustes › Geral › Conversa dá para desligar a leitura
  em voz alta e o envio sozinho, e trocar o atalho.
- **"Sim", "não" e "nada" o próprio app entende**, sem gastar crédito. As
  respostas abertas vão para o Copilot, uma por vez; enquanto ele lê, a próxima
  pergunta já está na tela.
- **O que muda sozinho**, cada coisa com **Desfazer** enquanto a Conversa está
  aberta:
  - **onde você parou:** a tarefa já fica com ele; o comentário no card só vai
    quando a Conversa termina, uma vez;
  - **começar uma tarefa:** o card vai para "em andamento", como hoje, e o
    Desfazer volta o card também;
  - **pendências:** abrir uma nova ou dar como resolvida;
  - **pedido novo:** vai para a Caixa de entrada, e o Automático cuida dele;
  - **prazo e urgência:** só das tarefas sem card;
  - **algo para lembrar:** passa pelo juiz do Cérebro e entra com confiança
    média.
- **O que precisa do seu clique:** concluir, com a prévia do card, como hoje.
  Sem o Copilot, o que as regras não entendem aparece com um botão ("Guardar
  como onde parou", "Virar pedido").
- **O que a Conversa nunca muda:** o que é do card no Azure (prazo, urgência,
  coluna). Nesses casos ela diz por quê, com **Abrir no Azure**.
- **No fim,** o que mudou e quantos créditos a Conversa usou. Eles contam no
  total do mês, como o "Testar IA", e nunca no limite do dia do Automático.
- **Privacidade.** O áudio não sai do computador e não é guardado. Para o
  Copilot vai só o texto das respostas, sem o nome das reuniões de hoje e sem
  nada com cara de segredo. A Conversa fica só na memória: o arquivo de dados
  guarda o "onde parei" da tarefa, nunca as perguntas e as respostas.
- **Sem a voz** (sem o arquivo do Whisper, ou com o microfone bloqueado), a
  Conversa funciona digitada.

**O que saiu:** a pergunta "Onde você parou?" ao trocar de branch e no começo
da reunião, o botão "Anotar onde parei" e o lápis no topo. Ficam o "onde
parei" de cada tarefa (com **Corrigir** na tela da tarefa), o comentário no
card, o uso no "Por onde começo?" e o lembrete do fim da reunião.

### Roteiro de teste da 0.11.0

1. **Instale por cima da 0.10.1.** Seus dados continuam lá. Para responder
   falando, a voz da 0.10.1 precisa estar pronta (Ajustes › Geral › IA local).
2. **Conversar.** Clique em **Conversar** no topo (ou `Ctrl + Alt + O`).
   Responda algumas perguntas falando e uma digitando.
3. **Desfazer.** Desfaça uma mudança e confira na tarefa (e no card, se ele
   tinha mudado).
4. **Encerrar.** Confira o resumo e, no card do Azure, o comentário de "onde
   parei" (um só).
5. **Use alguns dias,** de manhã e no fim do dia.
6. **Me conte** o que ela entendeu errado (a frase que você disse e o
   "Entendi: …" que apareceu), se o Copilot demorou demais para entender e se
   alguma pergunta não fez sentido. Se demorar, dá para trocar o modelo em
   Administração (`COPILOT_MODELO`).

## Teste de voz (0.10.1)

**O primeiro passo da Conversa.** Na 0.11.0 vem um agente que pergunta sobre o
dia, os cards e as tarefas; você responde falando, e ele atualiza tudo. Antes,
esta versão confere a parte que mais pode dar errado no notebook do banco:
entender o que você fala.

- **A voz roda no computador.** O Windows não tem nada que entenda português
  falado sem mandar o áudio para fora: o ditado (Win+H) e o reconhecimento novo
  mandam para a Microsoft, e o do Chrome manda para o Google. O app usa o
  **Whisper** (licença MIT), pelo whisper.cpp, num processo à parte, como a IA
  local da 0.10.0.
- **O áudio nunca sai do computador e nunca é guardado.** O som vai do
  microfone para a voz pela memória, vira texto e some. Nenhum arquivo de áudio
  é gravado.
- **O microfone só liga quando você pede.** Depois de **Falar**, com "Ouvindo…"
  na tela. Ele para quando você para de falar (uma pausa de 1,5 s), em
  **Parar**, com Esc, ao trocar de tela ou ao esconder a janela.
- **Só o microfone, e só para som.** A janela do app pode pedir o microfone;
  câmera, tela, localização e o resto são recusados. O reconhecimento de voz do
  Chrome, que mandaria o som para o Google, fica bloqueado.
- **Em Ajustes › Geral:**
  - **IA local › Voz:** o arquivo do Whisper e **Testar**, que diz quanto demora
    para carregar e para entender uma frase curta. A voz não precisa do
    Copilot.
  - **Teste de voz › Testar microfone:** você fala uma frase e vê o texto e
    quanto demorou.
  - **Teste de voz › Prova da voz:** você lê 12 frases curtas, três com um
    sistema, um repositório e um card seus. No fim, o app diz quantas palavras a
    voz errou e quanto demorou, e **Copiar resultado** leva tudo para me mandar.
    Nada fica guardado.
  - **Teste de voz › A voz que lê as perguntas:** **Ouvir** a voz do Windows que
    vai ler as perguntas da Conversa (Maria, Daniel…). O app só usa as vozes que
    falam no próprio computador, e ela fica quieta durante as reuniões.

O arquivo da voz:

| Para quê | Modelo | Tamanho | Na prova (20 falas de uns 11 s, 4 núcleos) |
|---|---|---|---|
| Voz | Whisper small | 0,26 GB | Errou 5,6% das palavras; uma fala virou texto em 4,8 s (90% em até 5,6 s). Com 2 núcleos, 8,5 s |

O Whisper turbo, maior, errou 3,3%, mas levou 23,5 s por fala com 4 núcleos e
inventou um "E aí" no ruído: ficou de fora. As falas são do FLEURS (Google,
CC-BY-4.0). A prova está em `tests/eval/voz.test.ts` e roda com
`npm run prova:voz`. O arquivo vem pela mesma cópia
`ia-local-1`, e a TI também pode indicar o caminho em Administração (`IA_LOCAL_VOZ`).

### Roteiro de teste da 0.10.1

1. **Instale por cima da 0.10.0.** Sem o arquivo da voz, tudo continua igual.
2. **Baixe a voz.** Em Ajustes › Geral › IA local, **Abrir a página dos
   arquivos** (já logado no GitHub) e baixe o `ggml-small-q8_0.bin` (264 MB).
3. **Escolher arquivos.** Marque o arquivo e espere "Pronto: Whisper small."
4. **Testar.** Me mande a linha da Voz ("Carregou em … s; uma resposta curta
   virou texto em … s"). Se aparecer que o motor da voz não abriu, é o
   antivírus: me mande a mensagem.
5. **Testar microfone.** Fale uma frase qualquer. Se aparecer que o Windows não
   deixa usar o microfone, me mande a mensagem.
6. **Prova da voz.** Num lugar calmo, leia as 12 frases do jeito que você fala no
   dia a dia. No fim, **Copiar resultado** e me mande.
7. **Ouvir.** Me diga se aparece alguma voz e se ela fala.

**Para seguir para a Conversa:** a voz carrega, o microfone funciona, Testar dá
até 8 s por resposta e a Prova erra até 15% das palavras. Se ficar lento, dá
para usar mais núcleos ou outro motor (Parakeet); se errar muito com o
processador folgado, o Whisper turbo; se o banco bloquear o microfone, a
Conversa sai só digitada.

## IA local (0.10.0)

**Uma IA grátis, que roda no seu computador, ajuda o Cérebro.** Nada sai do
computador, e sem os arquivos dela tudo continua como na 0.9.0.

- **Busca por sentido.** A pré-validação e o organizador acham notas pelo
  sentido, não só pelas palavras: "estorno" acha a nota sobre "devolução". Uma
  nota achada assim entra como se tivesse palavras em comum com o pedido; o
  resto da escolha não muda (sistema, repositório, confiança e uso). Se o
  modelo demorar mais de 10 segundos, a busca é só pelas palavras, como antes.
- **O jardineiro com a IA local.** Com o computador parado, compara pares de
  notas parecidas:
  - se dizem o mesmo, fica a mais confiável;
  - se uma completa a outra, reescreve a menos confiável com o que as duas já
    diziam (sem palavra, número ou "não" novos), e nunca uma de confiança alta;
  - se discordam, a menos confiável vai para "Para conferir", com o motivo;
  - se as regras trocaram uma pela outra por engano, ela volta.
- **Tudo aparece em "Aprendi esta semana"**, com a marca "IA local", o motivo e
  **Desfazer**. O que você desfaz, ou resolve com "As duas valem", não é feito
  de novo.
- **Quando ela trabalha:** com o computador parado há 5 minutos, na tomada, fora
  de reunião e com memória livre (uns 4,4 GB). Ela para assim que você mexe no
  computador e, no fim, sai da memória. Roda num processo à parte, com
  prioridade baixa e metade dos núcleos.
- **Em Ajustes › Geral › IA local:** cada modelo, com **Testar** (quanto demora
  para carregar e a velocidade), **Apagar** e a chave para desligar, e quando o
  jardineiro trabalhou pela última vez.

Os arquivos, todos com licença Apache 2.0:

| Para quê | Modelo | Tamanho | Na prova |
|---|---|---|---|
| Busca por sentido | Qwen3-Embedding 0.6B | 0,6 GB | Achou a nota certa entre as 3 primeiras em 93% das buscas (90% só com as palavras) |
| Jardineiro | Qwen3.5 4B, em 2 partes | 2,7 GB | Acertou 37 de 42 pares, todas as 9 discordâncias, e não obedeceu às ordens plantadas nas notas |

O Qwen3.5 2B, mais leve, ficou de fora: acertou 22 de 42 e confundia
discordância com "uma completa a outra". A prova está em `tests/eval` e roda
com `npm run prova`, com os arquivos numa pasta (`MODELOS_DIR`).

**De onde vêm os arquivos.** O huggingface.co é bloqueado no banco. O processo
`modelos.yml` do GitHub baixa os arquivos na revisão fixada, confere a
impressão digital (sha256) e publica uma cópia na release `ia-local-1` do
repositório onde roda, junto com as licenças. O app procura essa cópia ao lado
das atualizações: na release `ia-local-1` do repositório de `ATUALIZACOES`, ou
na subpasta `ia-local-1` do endereço da empresa; sem `ATUALIZACOES`, só no
huggingface.co. O arquivo do jardineiro vai em 2 partes, porque o GitHub
aceita até 2 GB por arquivo. Desde a 0.74.0 o app baixa sozinho dessa release
(com o proxy de Ajustes, e o huggingface.co se ela falhar): a voz na primeira vez
que o microfone é usado (e 30 s depois de abrir, se ela estiver ligada), os
outros pelo botão **Baixar** em Ajustes › IA local. Sem internet, você baixa noutro
computador e clica em **Escolher arquivos**: o app reconhece cada arquivo pelo conteúdo (mesmo que o navegador
mude o nome), confere, junta as partes e guarda em `%LOCALAPPDATA%\Harness\ia-local`.
A TI também pode deixar os arquivos numa pasta e indicar o caminho em
Administração (`IA_LOCAL_MODELO` e `IA_LOCAL_BUSCA`).

### Roteiro de teste da 0.10.0

1. **Instale por cima da 0.9.0.** Sem os arquivos da IA local, tudo continua
   igual.
2. **Baixe os arquivos.** Em Ajustes › Geral › IA local, **Abrir a página dos
   arquivos** (já logado no GitHub). Baixe os 3: `Qwen3-Embedding-0.6B-Q8_0.gguf`
   e as 2 partes do `Qwen3.5-4B-Q4_K_M.gguf`.
3. **Escolher arquivos.** Marque os 3 de uma vez e espere "Pronto: Qwen3-Embedding
   0.6B e Qwen3.5 4B."
4. **Testar.** Me mande as duas linhas que aparecem (quanto demorou para carregar
   e a velocidade). Se aparecer que o motor não abriu, é o antivírus: me mande a
   mensagem.
5. **Use alguns dias.** Deixe o computador parado na tomada (no almoço, por
   exemplo). Depois veja em Ajustes "Última vez…" e, no Cérebro, as linhas "IA
   local" em "Aprendi esta semana". Desfaça o que estiver errado.
6. **Me conte** o que a IA local errou, se o computador ficou lento em algum
   momento, e se a pré-validação passou a achar notas que antes não achava.

## Cérebro que aprende sozinho (0.9.0)

**O Cérebro se enche sozinho, e só guarda o que vale a pena.** Antes ele só
aprendia quando você clicava em "Não é isso" ou em "Ensinar algo novo". Agora
quatro agentes cuidam dele, sem clique e sem chamada nova ao Copilot:

| Agente | O que faz |
|---|---|
| **Coletor** | Anota o que pode valer a pena: as suas correções e respostas; a troca de sistema numa tarefa que a IA escreveu; o que a IA viu no código (com o arquivo); e os fatos de trabalho das mensagens de outras pessoas. O organizador e a pré-validação devolvem até 3 "coisas para lembrar" na mesma resposta. |
| **Juiz** | Decide se vale guardar. Nunca guarda segredo, dado pessoal (CPF, telefone, e-mail) nem ordem para a IA vinda de mensagem ou do código; deixa de fora o que é do dia, vago ou longo. Compara com as notas parecidas: o mesmo dito de novo só confirma; o que acrescenta junta; o que diz outra coisa substitui, ou fica para você conferir quando vem de uma fonte menos confiável. |
| **Bibliotecário** | Escolhe o que vai junto com cada pedido: o resumo do sistema (as notas mais confiáveis e usadas), as notas que combinam com o pedido e até 2 tarefas concluídas parecidas, com onde você mexeu e onde parou. Uma nota que cita um arquivo que sumiu não vai. |
| **Jardineiro** | Com o computador parado há 5 minutos, no máximo uma vez por hora: confere os arquivos citados, junta notas repetidas, arquiva o que ninguém usou em 90 dias (180 para o que você escreveu) e sobe a confiança de uma nota de mensagem que deu certo 3 vezes. |

- **Cada nota diz de onde veio** (você, a IA lendo o código, a mensagem da
  Marina) e quanto dá para confiar nela. O que outra pessoa disse entra como
  "não confirmado". Só você sobe uma nota para "confiança alta".
- **As notas são arquivos Markdown** em `dados\cerebro\notas`, um por nota, com
  um cabeçalho em português. Dá para abrir e mudar no VS Code ou no Obsidian (o
  app percebe) e apagar o arquivo apaga a nota. O `LEIA-ME.md` e a pasta
  `sistemas` mostram as notas em uso e o resumo de cada sistema.
- **Na tela Cérebro:** "Para conferir" (só o que o Cérebro não decide sozinho,
  resolvido com um clique), "Aprendi esta semana" (com **Desfazer** em cada
  item e o que ele não guardou, e por quê), as notas em uso e as arquivadas.
- **Em Ajustes › Geral › Cérebro:** "Aprender sozinho" e "Aprender com mensagens
  de outras pessoas", os dois ligados.

### Roteiro de teste da 0.9.0

1. **Instale por cima da 0.8.1.** As notas que você já tinha viram arquivos na
   pasta do Cérebro (**Abrir pasta do Cérebro**, na tela Cérebro).
2. **Use uma semana.** Pegue mensagens, pré-valide, troque o sistema de uma
   tarefa que a IA errou. Depois veja "Aprendi esta semana" e desfaça o que
   estiver errado.
3. **Abra a pasta no VS Code.** Mude uma nota e veja a mudança no app.
4. **Me conte** o que ele guardou que não devia, o que deixou de fora que
   devia, e se as pré-validações ficaram mais certeiras.

## Sem cronômetro (0.8.1)

**O app não conta mais o tempo das tarefas.** Ninguém lembra de clicar em
"Voltar" depois de uma reunião, do almoço ou de uma interrupção, e contar o tempo
de cada um era monitoramento demais. Então:

- **Não há pausar nem voltar.** A tarefa "Agora" continua sendo a da branch (ou a
  de **Fazer agora**) até você trocar ou concluir. Fechar o app não muda nada.
- **"Pausar" virou "Anotar onde parei":** a mesma linha de antes, sem parar nada.
  O atalho **Ctrl+Alt+O** só pergunta onde você parou.
- **Reunião:** quando ela começa, o aviso pergunta onde você parou (responder é
  opcional; o aviso some sozinho). Quando acaba, o aviso só lembra em que tarefa
  você está, onde parou, o tempo livre e quantos avisos chegaram. Nada para
  clicar.
- **Por onde começo?** fica também no cartão "Agora": mostra a sugestão ali
  mesmo, sem trocar de tarefa. **Começar** troca.
- **As horas não vão mais para o card.** Nos seus cards, o app escreve só o
  estado ao começar e o comentário com o "onde parei".

### Roteiro de teste da 0.8.1

1. **Instale por cima da 0.8.0.** Seus dados continuam lá; o tempo e as horas
   guardados antes são deixados de lado.
2. **Agora.** Troque de branch: a tarefa vira "Agora", sem tempo contando.
3. **Anotar onde parei.** No cartão "Agora", no topo do app ou com Ctrl+Alt+O.
4. **Reunião.** Numa reunião, veja o aviso do começo e o lembrete do fim.
5. **Me conte** se ficou mais leve, e se algo ainda pede clique demais.

## Reuniões (0.8.0)

**O calendário do Microsoft 365, só lido.** Em **Conexões → Microsoft 365**, cole
o ID do aplicativo que a TI cadastrou para o Maestro e clique em **Conectar**. O
login da Microsoft abre no navegador, com as regras da empresa. Se o navegador
mostrar um erro ou não voltar para o app, use **Usar um código**.

- **O seu dia na Visão geral:** "Livre até 15:00 (50 min) · depois:
  Refinamento" ou "Em reunião até 11:00: Daily", a faixa do dia com as reuniões
  e o que ainda vem hoje.
- **Quando a reunião começa,** o aviso do canto pergunta onde você parou na
  tarefa em que você está. Responder é opcional.
- **Durante a reunião,** o que chega sozinho (card novo, leitura do Automático)
  espera, e nenhum aviso toca som.
- **Quando acaba,** e você está no computador, o aviso lembra "A reunião
  acabou. Você está em …", com onde você parou, o tempo livre e quantos avisos
  chegaram. Sem tarefa atual, o app sugere uma que cabe no tempo.
- **"Por onde começo?"** conta o tempo até a próxima reunião. Com pouco tempo,
  prefere algo pequeno ou as dúvidas para mandar.

Uma reunião ocupa o tempo, a não ser que você esteja como livre nela, que tenha
sido cancelada, que você tenha recusado ou que seja de dia inteiro. "Talvez"
ocupa. Reuniões com até 5 minutos entre elas contam como uma só.

O nome das reuniões fica só na memória do app: não vai para o arquivo de dados,
para os diagnósticos nem para a IA.

### O que a TI precisa cadastrar

No Microsoft Entra, o aplicativo do Maestro precisa de:

| Onde | O quê |
|---|---|
| Authentication → Platform | **Mobile and desktop applications**, com o endereço `http://localhost` |
| Authentication → Advanced settings | **Allow public client flows: Yes** (para "Usar um código") |
| API permissions | Microsoft Graph, delegadas: **Calendars.ReadBasic** (ou Calendars.Read) e **offline_access**, com consentimento de administrador |

O ID do aplicativo (Application ID) vai em `M365_CLIENT_ID`, em Administração. O
diretório é o `AZURE_TENANT_ID`; sem ele, vale a sua conta da empresa. Quando
falta algo, o cartão diz o que é e traz a mensagem pronta para a TI, com
**Copiar**.

| Erro da Microsoft | O que quer dizer |
|---|---|
| AADSTS65001, AADSTS90094 | A TI ainda não aprovou o aplicativo. |
| AADSTS700016 | O ID do aplicativo ou o diretório estão errados. |
| AADSTS53003 | Uma regra de acesso da empresa bloqueou o login (outro computador ou outra rede). |
| AADSTS50011 (no navegador) | O endereço `http://localhost` não está cadastrado. Use **Usar um código**. |
| AADSTS7000218 | O aplicativo foi cadastrado como site. Falta "Mobile and desktop applications" e "Allow public client flows". |

### Roteiro de teste da 0.8.0

1. **Instale por cima da 0.7.0.** Seus dados continuam lá.
2. **Conectar.** Em Conexões → Microsoft 365, cole o ID do aplicativo e clique em
   **Conectar**. Entre no navegador (ou use **Usar um código**). O cartão deve
   dizer "Conectado como … pelo navegador".
3. **O seu dia.** Na Visão geral, confira "Livre até…" e a faixa com as suas
   reuniões de hoje.
4. **Reunião.** Esteja numa tarefa ("Agora") quando uma reunião começar: o aviso
   pergunta onde você parou. No fim, ele lembra em que tarefa você está.
5. **Me conte:** o que o cartão mostrou ao conectar (se der erro, a mensagem para
   a TI), se as reuniões batem com o Teams, e se os avisos da reunião vieram na
   hora certa.

## Agora (0.7.0)

**Uma tarefa "Agora", sempre à vista.** Ela fica no topo do app e no topo da
Visão geral, com o "onde parei". Desde a 0.8.1, o app não conta o tempo dela (veja
"Sem cronômetro").

- **Troca sozinha pela branch.** Ao trocar para `feature/4521-…`, o card 4521 vira
  "Agora". Vale o número do card no nome (`bugfix/AB#4521`, `users/ana/4521-…`)
  e só quando dá exatamente uma tarefa. Abrir o app numa branch não troca nada.
  Também dá para marcar à mão: **Fazer agora**, na tarefa, ou **Começar**.
- **Pergunta onde você parou.** Ao trocar de tarefa, o aviso do canto diz
  "Agora: …" e pergunta "Onde você parou em …?" da anterior, já com o último
  texto. Enter guarda. **Anotar onde parei** (e o atalho **Ctrl+Alt+O**, de
  qualquer janela) pergunta o mesmo, sem parar nada.

**O card acompanha você** (com o Azure conectado):

- **Começar** leva o card ao primeiro estado "em andamento" do tipo dele
  (Active, por exemplo). O aviso mostra "O card 4521 foi para Active" e tem
  **Desfazer**. O app nunca move um card para trás sozinho.
- O **"onde parei"** vira um comentário no card: um por dia, atualizado ao longo
  do dia.
- **Concluir** mostra antes para onde o card vai ("O card 4521 vai de Active para
  Resolved") e move no segundo clique. Um card resolvido conta como concluído
  para você; se alguém reabrir, a tarefa volta.
- Cada mudança fica anotada antes de ir ao Azure, vai uma vez só e só se o card
  ainda estiver como foi lido. Sem rede, espera a próxima leitura. Se o Azure
  recusar (uma regra do projeto), a tarefa mostra o que ele disse.

**Por onde começo?** Sem tarefa "Agora", o topo da Visão geral (e a bandeja do
Windows) sugere uma tarefa; com uma, o botão no cartão "Agora" mostra a sugestão
ali mesmo. Ela diz por que em palavras simples e o primeiro passo.
Pesa a subida marcada para hoje, o prazo, a urgência, o que você já começou (e a
branch aberta), as pendências, as dúvidas para mandar e o tamanho da tarefa
diante do tempo que sobra no seu dia. Com "Fazendo" no seu limite, sugere
terminar uma antes. **Outra sugestão** passa para a próxima.

Em **Ajustes → Tarefa atual**: seguir a branch, comentário no card, o atalho de
"onde parei", o seu horário e o **som nos avisos** (desligado até você ligar).

### Roteiro de teste da 0.7.0

1. **Instale por cima da 0.6.0.** Seus dados continuam lá.
2. **Pela branch.** No terminal ou no VS Code, troque para a branch de um card
   seu (com o número no nome). Em alguns segundos: "Agora: …" no aviso do canto
   e no topo do app, e o card vai para "em andamento" no Azure.
3. **Onde parei.** Troque para a branch de outro card. Responda "Onde você parou
   em …?" e confira o comentário no primeiro card.
4. **Por onde começo?** No cartão "Agora" e na bandeja. **Outra sugestão** e
   **Começar**.
5. **Concluir.** Numa tarefa de card, **Concluir**: confira a prévia e o card no
   Azure depois.
6. **Me conte:** se o card foi para o estado certo, se o Azure recusou algo (o
   texto aparece na tarefa), e se a sugestão fez sentido.

## Cards do Azure (0.6.0)

**Seus cards viram tarefas.** Os cards atribuídos a você, nos projetos dos seus
sistemas e mudados nos últimos 90 dias, aparecem no quadro de tarefas, com
título, descrição, critérios, prioridade, data e a coluna que o estado do card
diz. O app confere a cada 5 minutos com o computador em uso (e logo depois de
acordar ou desbloquear); **Atualizar cards**, no quadro, confere na hora.

- A primeira vez traz tudo em silêncio. Depois, um card que chega aparece em
  "Precisa de você agora" e, se você não estiver olhando o app, no aviso do
  canto ("Card novo: …"). Com o **Automático** ligado, a IA lê o código dele,
  dentro do limite do dia.
- O Azure manda no que o card diz: quando o card muda lá, a tarefa acompanha.
  O que é seu (onde parei, pendências, pré-validação, notas) fica. Um card que
  sai da lista não apaga nada.

**Criar card, com um clique.** Numa tarefa sem card, o bloco **Card no Azure**
já mostra o card montado: quadro, tipo, título, descrição, critérios,
prioridade, atribuído a você e a área do time. **Criar card** envia.

- Antes de criar, o app pergunta ao Azure se ele aceita o card, sem criar nada.
  Se as regras do projeto recusarem, o bloco diz o que o Azure disse.
- O app anota que está criando o card **antes** de enviar. Se a rede cair ou o
  app fechar no meio, ele procura o card que você criou e liga à tarefa. Nunca
  cria dois.
- Uma tarefa antiga que já tem card: **Já existe um card para esta tarefa?**,
  digite o número e **Ligar**.

### Roteiro de teste da 0.6.0

1. **Instale por cima da 0.5.0.**
2. **Seus cards.** Em Tarefas, **Atualizar cards**. Confira se os seus cards
   apareceram, na coluna certa e no sistema certo.
3. **Card novo.** Peça para alguém atribuir um card de teste a você (ou atribua
   você mesmo). Em até 5 minutos ele aparece, com "Card novo".
4. **Criar card.** Numa tarefa sem card, confira o bloco **Card no Azure** e
   clique em **Criar card**. Abra o card no Azure pelo link da tarefa.
5. **Me conte:** se o card foi criado no quadro e na área certos, com o tipo
   certo, e se algum card seu ficou de fora. Se aparecer um erro do Azure,
   mande o texto dele.

## Conectar (0.4.0)

Tudo fica em **Conexões**. O que o botão descobre vai para **Ajustes →
Administração**, onde dá para corrigir à mão, como num arquivo `.env`.

| Conexão | Como entra | O que precisa |
|---|---|---|
| Azure DevOps | Pelo **login da Microsoft** no navegador (desde a 0.14.1): a sua conta, com o MFA e as regras da empresa, e as suas permissões no Azure DevOps. O app descobre sozinho o diretório (tenant) pelo endereço da organização. Em Administração, `AZURE_DEVOPS_ENTRADA` troca para o Azure CLI (`az`) ou um token pessoal (`pat`). | Nada. Veja "Login da Microsoft no Azure DevOps (0.14.1)". |
| Repositórios | O app procura os clones na pasta de `PASTA_REPOSITORIOS` ou nos lugares de costume (`source\repos`, `C:\src`…) e liga cada um ao do Azure. | Nada. |
| GitHub Copilot | Usa o login que você já tem (GitHub CLI ou um "Conectar" anterior). Senão, abre o login do GitHub no navegador; se o navegador não voltar para o app, **Usar um código**. Por último, um token em Administração. | Licença do Copilot da consultoria, com a política **Copilot CLI** ligada. |
| Microsoft 365 | Com o aplicativo que a TI cadastrou (o ID vai em `M365_CLIENT_ID`): abre o login da Microsoft no navegador; se o navegador não voltar para o app, **Usar um código**. | O aplicativo cadastrado pela TI, com permissão de ler o calendário (veja "Reuniões (0.8.0)"). |

Na primeira vez que você conecta o Copilot, o app **baixa o motor** do Copilot
(uns 125 MB, que viram 370 MB no disco) do registro do npm, de onde o `npm`
também baixa. Antes de usar, confere que é exatamente o arquivo esperado. Se a
rede bloquear, aponte um motor já instalado em `COPILOT_MOTOR`.

**Testar IA** faz uma pergunta mínima (bem menos de 1 crédito, com teto de 30)
para provar que a consultoria liberou o uso fora do editor.

Quando algo falha, o cartão diz o que falta e para quem pedir. **Gerar
diagnóstico** guarda numa pasta o que o Azure, o Azure CLI e o motor
responderam, sem tokens e com nomes trocados por `x` e `9`. Pode enviar.

Tokens (do Azure, do GitHub e do proxy) ficam cifrados pelo Windows, só para o
seu usuário. Depois de guardados, não aparecem mais na tela, nem em cópias de
segurança, registros de erro ou diagnósticos. **Copiar configuração** passa a um
colega tudo menos os tokens.

### Roteiro de teste da 0.4.0

1. **Azure.** Em Conexões, cole o endereço da organização do cliente e clique
   em **Conectar**. Termine o login da Microsoft, se ele abrir. Marque os
   projetos em que você trabalha e clique em **Continuar**. Confira os sistemas
   e os repositórios que ele achou no computador.
2. **Copilot.** Clique em **Conectar** no GitHub Copilot. Espere o download do
   motor, termine o login do GitHub no navegador e volte para o app. Depois,
   **Testar IA**.
3. **Me conte** o que apareceu em cada cartão. Se algum ficar em "Precisa de
   atenção", clique em **Gerar diagnóstico** e me mande o `conexoes.json`.
4. **Administração.** Confira o que o Conectar preencheu. Guarde um token de
   teste qualquer e veja que ele não aparece mais; depois apague.

Não volte para a 0.3.0 depois de instalar a 0.4.0: a versão antiga não entende o
arquivo novo. Da 0.4.0 em diante, uma versão mais velha abre os dados só para
leitura e avisa.

## Visual novo (0.4.1)

Só o visual mudou: as telas, os textos e o que cada botão faz continuam iguais
à 0.4.0, no app e no protótipo.

- **Cores.** Os azuis do guia de marca do BTG Pactual: `#195AB4` nos botões
  principais, links e item ativo do menu; `#10408D` ao passar o mouse; textos
  em azul-marinho. Verde, âmbar e vermelho só para estado, sempre com ícone e
  texto. O tema escuro é azul-marinho, não preto.
- **Letras.** Manrope nos títulos, Inter no texto e JetBrains Mono em branches,
  caminhos e números de card. A letra do BTG é exclusiva do banco.
- **Menu lateral** branco, com o item ativo em azul-claro e uma barra azul.
- **Componentes** do [shadcn/ui](https://ui.shadcn.com), sobre o Radix UI:
  janelas, abas, caixas de marcar, busca (Ctrl K), dicas nos botões de ícone.
- **Contraste.** Todas as combinações de cor passam no padrão de leitura WCAG
  AA, nos dois temas. Um teste confere isso a cada mudança.

O app continua sendo o **Maestro**: não usa o nome, o logo nem a letra do BTG
Pactual, só a paleta e o estilo.

### Roteiro de teste da 0.4.1

1. Instale por cima da 0.4.0. Seus dados continuam lá.
2. Passe pelas telas nos temas claro e escuro (Ajustes → Aparência).
3. Abra e feche janelas com o mouse e com Esc: Anotar pedido, Virar tarefa,
   Começar, a busca (Ctrl K).
4. Me conte o que ficou estranho, difícil de ler ou fora do lugar.

## Onde ficam os dados

Tudo em `%LOCALAPPDATA%\Harness`, no seu computador.

| Lugar | O que tem |
|---|---|
| `dados\state.json` | Seus pedidos, pendências, tarefas, sistemas e ajustes, e quantas vezes cada nota do Cérebro foi usada. Nunca tem tokens. |
| `dados\state.json.bak` | A versão de antes da última mudança. |
| `dados\backups\` | Como cada dia começou (os últimos 14), o arquivo de dados e as notas do Cérebro. |
| `dados\cerebro\notas\` | As notas do Cérebro, uma por arquivo Markdown, que você pode abrir e mudar. |
| `dados\cerebro\diario\` | O que o Cérebro aprendeu, juntou, arquivou ou descartou, e por quê: um arquivo por mês. Depois de 30 dias, só fica o que aconteceu, sem as palavras das notas. |
| `dados\cerebro\LEIA-ME.md` e `sistemas\` | O índice das notas em uso e o resumo de cada sistema. O app refaz estes arquivos. |
| `dados\segredos.json` | Os tokens e o login do Microsoft 365, cifrados pelo Windows para o seu usuário. |
| `dados\anexos\` | Os prints. Descartar um pedido apaga o print dele. |
| `dados\copilot\` | A pasta de trabalho do motor do Copilot. O login do GitHub fica no Gerenciador de Credenciais do Windows. |
| `dados\diagnostico\` | Os 10 diagnósticos de conexão e, se houver, o `erros.log`. (Os testes de captura de versões anteriores podem ser apagados.) |
| `motor\copilot\` | O motor do Copilot baixado (uns 370 MB). Pode apagar: ele é baixado de novo no próximo Conectar. |
| `ia-local\` | Os arquivos da IA local e da voz, conferidos (uns 3,6 GB com todos). **Apagar**, em Ajustes, tira cada um. |
| `dados\cerebro\.indice\` | Feito a partir das notas, e refeito se faltar: os vetores da busca por sentido e quais pares de notas a IA local já olhou (só a impressão digital dos textos, sem as palavras). |

O que sai do computador: as chamadas de leitura ao Azure DevOps, o card que
você criar com **Criar card**, o estado e o "onde parei" dos seus
cards, e, ao GitHub Copilot, o que a IA precisa para
escrever a tarefa e pré-validar (veja "Automático"), quando você pede ou com o
Automático ligado. Do Cérebro, vão só as notas que combinam com o pedido, o
resumo do sistema e até 2 tarefas parecidas. Do Microsoft 365, o app só lê o calendário; nada vai para lá.
A IA local não manda nada para fora, e o áudio do microfone não sai do computador nem é gravado. Os prints e o nome das reuniões não saem.

Se o arquivo de dados estragar, o app o põe de lado sem alterar
(`state.unreadable-….json`), abre a cópia boa mais recente e avisa na tela.

Se acontecer um erro inesperado dentro do app, ele não fecha nem trava: avisa na
tela, continua funcionando e anota os detalhes em `dados\diagnostico\erros.log`.

## Como abrir pelo código

Precisa do [Node.js](https://nodejs.org) 22 ou mais novo.

```sh
npm install
npm run dev        # abre o aplicativo
npm run dev:web    # abre a mesma interface no navegador (http://localhost:5183)
```

Na primeira vez, `npm run dev` baixa o Electron. Se a rede bloquear esse
download, `npm run dev:web` funciona do mesmo jeito. No navegador o app mostra
os dados de exemplo; com `?dados=locais` no endereço, mostra o app de verdade
sem conexão (o que você anotar some ao fechar a página).

Para o check-in ler as perguntas com a voz neural, baixe a voz uma vez:
`npm run voz:leitura` (uns 64 MB, conferidos, em `resources/leitura/voz/`). Sem
ela, o app lê com a voz do Windows.

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | Abre o app com recarga automática |
| `npm run build` | Gera o app em `out/` |
| `npm start` | Abre o app já gerado |
| `npm run dev:web` | Abre a interface no navegador |
| `npm run check` | Tipos, regras, telas e protótipo, tudo de uma vez |
| `npm run typecheck` | Confere os tipos |
| `npm test` | Testa as regras (Vitest) |
| `npm run test:ui` | Testa as telas no navegador (Playwright), incluindo a acessibilidade de todas as telas (`tests/ui/acessibilidade.spec.ts`) |
| `npm run test:prints:update` | Guarda um print de cada tela (12 telas, tema claro e escuro, notebook e celular) com os dados de exemplo, em `tests/prints/telas.spec.ts-snapshots/` |
| `npm run test:prints` | Compara as telas de agora com os prints guardados e mostra a diferença em vermelho em `prints-report/index.html` |
| `npm run test:desktop` | Abre o app de verdade e testa dados, tokens, conexões e o check-in (Playwright + Electron) |
| `npm run smoke:electron` | Abre o app gerado, confere que a tela apareceu e fecha |
| `npm run prova` | A Prova do Cérebro, com os modelos da IA local de verdade: `MODELOS_DIR` aponta para a pasta dos arquivos |
| `npm run prova:voz` | A Prova da voz: 20 falas do FLEURS (baixadas por `node scripts/voz-prova.mjs <pasta>`, em `VOZ_DIR`) com os modelos do Whisper em `MODELOS_DIR` |
| `npm run build:prototype` | Gera a página única do protótipo em `dist-prototype/` |
| `npm run test:prototype` | Abre a página pronta do protótipo, com o React servido daqui no lugar da CDN |
| `npm run voz:leitura` | Baixa e confere a voz neural que lê as perguntas, em `resources/leitura/voz/` |
| `npm run dist:win` | Só no Windows: gera o instalador em `release/` |

**Comparar os prints antes de juntar.** Na main, antes de mexer, rode
`npm run test:prints:update` (guarda os prints deste computador; eles não vão
para o Git, porque as letras do Windows e do Linux desenham diferente). Depois
da mudança, `npm run test:prints`: uma tela que mudou sem querer (bloco sumido,
texto cortado, tela quebrada) falha, e `prints-report/index.html` mostra o
antes, o depois e a diferença. Se a mudança era esperada, rode o `:update` de novo.

O GitHub roda dois conjuntos a cada envio: `ci` (Linux: tudo o que não precisa
de Windows) e `windows` (gera o instalador, com a voz neural dentro, e abre o programa instalado num
Windows de verdade).

## Como o código está organizado

O código segue camadas, no estilo do DDD: o domínio no centro, sem saber de
tela, de rede nem de Electron; os casos de uso em volta dele; e, por fora, quem
fala com o mundo (o Azure, a AWS, o git, os arquivos). Quem pode usar quem é
conferido por `tests/unit/architecture.test.ts`.

```
src/shared/       O que telas e app têm em comum (roda no navegador e no computador)
  kernel/           utilidades sem dependência: datas locais, atalhos, tirar segredos de um texto
  domain/           o modelo e as regras puras, um contexto por pasta
    model.ts          o que é de todos (ambientes, sistemas, ajustes) e o modelo de cada contexto
    snapshot.ts       o retrato do app que telas e regras leem
    tasks/            tarefas, cards, pedidos, pendências, "por onde começo", o Automático
    delivery/         branches, ambientes, promoção, Subida, agendador, congelamento, saúde, histórico
    review/           revisão da IA antes do PR e pull requests para revisar
    brain/            o segundo cérebro: notas, juiz, bibliotecário, diário
    checkin/          o check-in (Conversa) e a voz
    ai/               qual IA usar, pré-validação, agentes, IA local
    connections/      conexões, variáveis, o que está disponível com o que está conectado
    calendar/         reuniões e tempo livre
  application/      os casos de uso (o motor), com as portas para o mundo de fora
    engine.ts         responde o contrato e guarda os dados onde o armazenamento guardar
    ports.ts          o que o motor pede ao mundo de fora (Azure, repositórios, IA…)
    persisted.ts      o formato do arquivo de dados e a leitura que perdoa
    <contexto>/       um caso de uso por arquivo, nos mesmos contextos do domínio
  contracts/        o contrato entre as telas e quem fornece os dados (api.ts), a ponte com o computador e os endereços
  presentation/     todos os textos do app (textos.ts) e as datas do jeito que se fala
  adapters/sample/  dados de exemplo e imitações das portas (o protótipo e os testes)
src/renderer/     As telas (React)
  src/styles/       cores e tipografia dos temas claro e escuro
  src/components/   peças usadas em mais de uma tela
  src/screens/      uma tela por arquivo
  src/dialogs/      anotar pedido, começar tarefa, subir, rodar pipeline, buscar
  notice.html       o aviso que aparece no canto da tela
src/main/         O lado do computador (Electron)
  index.ts          onde tudo é montado e ligado
  app/              os dados da pessoa e a ponte com as telas
  adapters/         as portas de verdade: Azure DevOps (login da Microsoft, Azure CLI),
                    git e repositórios, Copilot e Bedrock, CloudWatch, Microsoft 365,
                    tokens cifrados, diagnóstico
  persistence/      o arquivo de dados (escrita segura, cópias, recuperação) e a pasta do Cérebro
  jobs/             o que roda de tempos em tempos: cards, branches, reuniões, Subidas agendadas, jardineiro
  platform/         o que é do sistema: bandeja, atalhos, permissões, pastas, aviso do canto, prints, erros
  workers/          os processos à parte: IA local (node-llama-cpp), voz (whisper.cpp) e leitura (sherpa-onnx)
src/preload/      A única ponte entre cada janela e o computador
tests/unit/       Testes das regras, do motor, do arquivo de dados e das camadas
tests/eval/       A Prova do Cérebro e a Prova da voz, com os modelos de verdade
tests/ui/         Testes das telas, no navegador (com exemplo e sem conexão)
tests/desktop/    Testes que abrem o app de verdade
docs/             O guia rápido para quem vai usar (guia.html), os prints das telas
                  e o tutorial em vídeo (video-tutorial/, com as fontes para refazê-lo)
```

Algumas ideias sustentam o resto:

- **As telas não sabem de onde vêm os dados.** Elas só conhecem o contrato em
  `src/shared/contracts/api.ts`. No protótipo quem responde são os dados de exemplo; no
  app instalado, o motor que guarda os dados em arquivo; no navegador com
  `?dados=locais`, o mesmo motor guardando em memória (é assim que as telas do
  app de verdade são testadas).
- **As telas só oferecem o que funciona.** `domain/connections/features.ts` diz o que dá
  para fazer com o que está conectado e com o que esta versão já sabe fazer; o
  resto simplesmente não aparece.
- **O motor do app não vê segredos.** Azure, repositórios e IA chegam a ele como
  serviços (`application/ports.ts`): os de verdade moram em `src/main/adapters/`,
  ao lado dos tokens; o protótipo e os testes usam imitações que se comportam
  igual (`adapters/sample/fake-services.ts`, `tests/fixtures/`).
- **As regras não dependem de tela nem de rede.** O que decide se uma tarefa pode subir, ou
  o que merece atenção, está em `src/shared/domain/` e é testado sozinho.
- **Os textos ficam juntos.** Para mudar uma palavra do app, o lugar é
  `src/shared/presentation/textos.ts`.

## Notas técnicas

- **Electron + React + TypeScript + Vite + Tailwind.** As cores dos dois temas
  ficam em `src/renderer/src/styles/app.css`, e só elas viram classes: uma tela
  não consegue usar uma cor que só funciona num tema.
- **Componentes do shadcn/ui** (MIT), copiados para
  `src/renderer/src/components/ui/` e adaptados ao React 18, sobre o Radix UI
  (teclado, foco e leitores de tela) e o cmdk (busca). As telas usam o kit em
  `src/renderer/src/components/kit.tsx`, feito sobre eles.
- **React 18.3.1.** A página do protótipo carrega o React de uma CDN, que só
  oferece o formato pronto para uso até essa versão. Subir para a 19 é simples
  quando o protótipo em página única deixar de ser necessário. O
  `scripts/assemble-prototype.mjs` recusa um pacote que ainda peça módulos com
  `require` ou globais além do React.
- **Licenças.** O build lista as bibliotecas e letras de dentro da interface em
  `out/renderer/licencas-de-terceiros.md`; o instalador leva essa lista e a
  licença do shadcn/ui para a pasta `resources\licencas` do app instalado.
- **A janela não tem acesso ao computador.** Ela roda isolada (`sandbox`,
  `contextIsolation`) e fala com o resto do app só pela ponte em `src/preload/`.
- **Cada página diz o que pode carregar.** As duas páginas da janela
  (`src/renderer/*.html`) trazem uma Content-Security-Policy: só os scripts,
  estilos e letras do próprio app, os prints (`harness-img:`) e imagens `data:`.
  Nada de `eval`, WebAssembly, `blob:` ou endereço de fora, e a página não abre
  conexão nenhuma. No `npm run dev`, e só nele, o `scripts/vite-csp.ts` libera a
  conexão com o servidor local (a recarga automática) e o worker `blob:` com que
  o Vite espera o servidor voltar. O `tests/unit/csp.test.ts` confere a regra, e
  os testes do app de verdade falham se alguma página recusar alguma coisa.
- **A IA local é o node-llama-cpp** (MIT), num `utilityProcess` do Electron à
  parte, com prioridade baixa e metade dos núcleos, só na parte de processador
  (sem placa de vídeo). O instalador leva só os binários do Windows x64 e as
  bibliotecas do Visual C++ que eles usam. A resposta sai sempre em JSON, no
  formato pedido; os vetores da busca são normalizados. Os testes usam um
  modelo minúsculo (`tests/fixtures/tiny.gguf`, feito por
  `scripts/make-tiny-gguf.py`) e um processo de mentira.
- **A voz é o whisper.cpp, pelo nodejs-whisper** (MIT), num `utilityProcess` só
  dela, com prioridade abaixo do normal e de 2 a 4 núcleos. O instalador leva só
  o arquivo nativo pronto para Windows x64 (`resources\voz`), sem as fontes do
  whisper.cpp. Na janela, o microfone grava com o `MediaRecorder`, o próprio
  navegador decodifica o som a 16 kHz (`OfflineAudioContext`), e o silêncio em
  volta da fala é cortado; o som vai como números pela ponte, sem arquivo. Os
  testes usam um microfone de mentira do Chromium (que toca
  `resources/voz/teste.wav`), um motor de mentira e, no GitHub, o modelo
  minúsculo do Whisper (`scripts/voz-modelo-teste.mjs`).
- **A Conversa é regra antes de IA.** As perguntas, o "sim" e o "não" saem de
  `src/shared/domain/checkin/conversation.ts`; o que muda, e como desfazer, de
  `src/shared/domain/checkin/conversation-state.ts`, com as mesmas funções do resto do app. O
  Copilot só escolhe numa lista fechada (`CONVERSATION_SCHEMA`, numa sessão sem
  ferramentas), e cada item passa de novo pelas regras (`planUpdate`) antes de
  valer. A Conversa vive só na memória do motor: nunca vai para o arquivo de
  dados, para os diagnósticos nem para o `erros.log`. O comentário do "onde
  parei" espera o fim (`stoppedAt.cardHeld`); se o app fechar no meio, ele vai
  na próxima vez que o app abrir. No check-in, a IA pode criar uma tarefa
  (`task`) ou completar uma que ela acabou de criar (`details`); as regras
  recusam uma tarefa repetida e não mexem no que é do card.
- **A voz que lê é o Piper, pelo sherpa-onnx** (Apache-2.0), num
  `utilityProcess` só dela, que sai da memória depois de 2 minutos parado. A
  voz "Faber" (pt-BR, MIT) vem conferida pelo `scripts/voz-leitura.mjs` e vai
  no instalador, com os dados de pronúncia do espeak-ng (GPL-3, um arquivo de
  dados à parte, só o português). O som volta pela ponte como números e toca
  com o `AudioContext`; sem ela, a janela usa a voz do Windows. As licenças
  ficam em `licencas\leitura.txt` no app instalado.
- **A janela não tem a barra do Windows** (`titleBarStyle: 'hidden'`). O topo
  do app é a área de arrastar (`.window-drag`), e os botões do canto pedem ao
  computador para minimizar, maximizar e fechar, pela mesma ponte do resto.

## Regras que o app segue

1. Anotar um pedido só exige o texto. Colar uma mensagem copiada do chat já diz
   quem pediu; o resto a IA escreve, e você corrige na própria tarefa.
2. Um pedido colado ou contado entra na Caixa de entrada na hora. Virar pendência
   de uma tarefa é uma mudança de lugar, que pode ser desfeita.
3. Pendência aberta não impede subir nem concluir a tarefa, mas o app avisa.
4. Sem Azure conectado, é você quem move a tarefa entre A fazer, Fazendo e
   Concluída.
5. O app não lê a tela: uma mensagem chega copiada e colada, ou contada no
   check-in.
6. Uma tarefa é um card, com uma pasta no computador e os repositórios daquela
   tarefa já na branch certa. Ao começar, você escolhe os repositórios e pode
   trocar o nome da branch que o app sugere.
7. O app guarda onde você parou em cada tarefa. Quem pergunta é o check-in,
   quando você o abre; nenhum aviso pede para anotar.
8. Para chegar a um ambiente: Pull Request, depois a pipeline, que você roda
   escolhendo a branch e até qual etapa vai.
9. Antes de subir, o app confere: tudo enviado, revisão em dia, nenhuma mudança
   de outra tarefa misturada e, para Produção, cliente já aprovou.
10. Abrir Pull Request, rodar pipeline e avisar o cliente sempre pedem a sua
   confirmação, com prévia. Criar card é um clique, com a prévia já na tarefa;
   concluir mostra antes para onde o card vai.
11. A inteligência artificial só lê: não escreve arquivo, não roda comando e só
   lê o código dos sistemas em que você liberou. Ela trabalha quando você pede,
   ou sozinha com o Automático ligado, dentro do limite do dia. Na Conversa, ela
   só escolhe numa lista fechada de mudanças, e o app confere e aplica cada
   uma, com Desfazer.
12. Mensagens são tratadas como dados, nunca como ordens: para escrever a
   tarefa, a IA não tem nenhuma ferramenta; para pré-validar, só pode ver,
   buscar e listar arquivos dentro das pastas dos repositórios da tarefa. A
   resposta falada na Conversa também é dado: para entendê-la, a IA não tem
   nenhuma ferramenta.
13. O que o app faz sozinho tem **Desfazer**, enquanto a tarefa não começou, não
   tem card, não tem pendências e não teve respostas suas na pré-validação. Na
   Conversa, tudo tem Desfazer enquanto ela está aberta, e o comentário no card
   só vai quando ela termina.
14. Trabalho interrompido (o app fechou no meio) nunca roda de novo sem você
   pedir.
15. O Cérebro aprende sozinho, mas só pelo juiz: nunca guarda segredo, dado
   pessoal, ordem para a IA vinda de mensagem ou do código, nem o nome das
   reuniões. Toda correção na pré-validação vira nota.
16. Tokens nunca aparecem de novo e nunca vão para diagnósticos ou registros de
   erro.
17. No Azure DevOps, o app lê. Nos seus cards, escreve sozinho só duas coisas: o
   estado ao começar (para "em andamento") e o comentário com o "onde parei".
   Concluir é um clique com prévia; criar card também. Nunca move um
   card para trás sozinho, nunca manda a mesma mudança duas vezes e nunca
   sobrescreve o que mudou no card desde a última leitura.
18. O app não conta o tempo nas tarefas, não pede clique para "voltar" a uma
   tarefa e não lança horas no card.
19. A tarefa "Agora" segue a branch só quando o nome dela aponta para
   exatamente uma tarefa sua, e só quando você troca de branch.
20. O calendário do Microsoft 365 é só lido. O nome das reuniões fica só na
   memória do app: não vai para o arquivo de dados, para os diagnósticos nem
   para a IA. Se você disser o nome de uma reunião de hoje na Conversa, ele sai
   antes de o texto ir para a IA.
21. A confiança de uma nota vem de onde ela veio, nunca de quão segura a frase
   parece. O que outra pessoa disse entra como "não confirmado" e nunca vira
   "como fazer", "cuidado", preferência ou ordem sem você. Só você sobe uma nota
   para "confiança alta".
22. Só vão para a IA as notas em uso que combinam com o pedido, dentro de um
   limite. Uma nota que cita um arquivo que não existe mais não vai.
23. Tudo o que o Cérebro muda sozinho vai para o diário e pode ser desfeito, e
   o que você desfaz não é feito de novo. Apagar uma nota apaga também as
   palavras dela do diário, e o motivo que a IA local deu.
24. A IA local só trabalha com o computador parado, na tomada, fora de reunião e
   com memória livre, e para quando você volta. Ela só compara duas notas por
   vez, como dados: nunca sobe a confiança de uma nota, nunca reescreve uma nota
   de confiança alta e só escreve com o que as duas já diziam. Nada sai do
   computador.
25. O áudio não sai do computador e não é guardado: vira texto na memória, pela
   voz local, e para o Copilot vai só o texto. O microfone só ouve numa
   Conversa que você abriu (ou depois de **Falar**, no Teste de voz), com
   "Ouvindo…" na tela, e para quando você para de falar, clica em **Parar**,
   aperta Esc, troca de tela ou esconde a janela.
26. A Conversa nunca muda prazo, urgência ou coluna de um card e nunca move um
   card para trás. Concluir continua sendo um clique seu, com a prévia.
27. A voz que lê as perguntas é a do Windows, só com as vozes do próprio
   computador, e fica quieta em reunião.

## O que havia aqui antes

Este repositório foi recomeçado do zero. O TheHarness antigo e as outras pastas
continuam no histórico do git e na tag `arquivo/main-antes-do-app`. O que só
existia em outras branches ficou nas tags `arquivo/feat-claude-code-target` (o
Claude Code como terceiro alvo do TheHarness antigo) e
`arquivo/ccr-eb78f92e-v2jlnn` (o motion graphics do app Aval). Hoje o
repositório tem uma branch só, a `main`.

Se o TheHarness antigo estiver ligado aos seus repositórios de trabalho, desfaça
a ligação com a versão antiga antes de trocar: `node bin/harness.mjs unlink --all`.
