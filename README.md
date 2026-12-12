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

## Em que pé está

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

- **De onde vem:** `ATUALIZACOES`, em Ajustes › Avançado. O padrão,
  `github:JoaoMoog/TheHarness`, são as versões deste repositório. Também aceita
  o endereço https de uma pasta da empresa (um bucket do S3, um servidor) com o
  `latest.yml`, o instalador e o `.blockmap` de cada versão.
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
`POLLY_VOZ` troca a voz (Camila, Vitória ou Thiago) e `POLLY_REGIAO` a região,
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
`npm run prova:voz`. O arquivo vem pela mesma release
[ia-local-1](https://github.com/JoaoMoog/TheHarness/releases/tag/ia-local-1), e
a TI também pode indicar o caminho em Administração (`IA_LOCAL_VOZ`).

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
impressão digital (sha256) e publica uma cópia na release
[ia-local-1](https://github.com/JoaoMoog/TheHarness/releases/tag/ia-local-1),
junto com as licenças. O arquivo do jardineiro vai em 2 partes, porque o GitHub
aceita até 2 GB por arquivo. Você baixa no navegador e clica em **Escolher
arquivos**: o app reconhece cada arquivo pelo conteúdo (mesmo que o navegador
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
docs/             O guia rápido para quem vai usar (guia.html) e os prints das telas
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
