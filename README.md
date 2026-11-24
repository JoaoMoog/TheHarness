# Harness

Uma mesa de controle para quem toca várias tarefas ao mesmo tempo: anota o que
foi pedido, mostra onde cada tarefa parou, ajuda a subir para Desenvolvimento,
Homologação e Produção sem erro, e deixa ver e rodar as pipelines.

É um aplicativo de computador (Electron). A mesma interface também abre no
navegador.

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
| 4 · Pré-validação (0.5.0) | A IA lê o código da tarefa; correções viram notas no segundo cérebro; seus cards do Azure viram tarefas | a fazer |
| 5 · Criar card (0.6.0) | "Virar tarefa" cria o card no Azure, com prévia e confirmação | a fazer |
| Depois | Branches, pipelines, subidas, homologação, VS Code | a fazer |

O app instalado trabalha com **os seus dados**, guardados no seu computador. Ele
só fala com o Azure DevOps e com o GitHub Copilot depois que você conecta, e no
Azure só lê. O que ainda não funciona de verdade (cards, branches, pipelines,
subidas, pré-validação) não aparece nele; o desenho dessas telas está no
protótipo, com dados de exemplo.

## Instalar no Windows

Não precisa compilar nada nem ser administrador.

1. No GitHub, abra **Actions → windows** e entre na execução mais recente (o
   instalador sai mesmo quando algum teste falha).
2. No fim da página, em **Artifacts**, baixe **Harness-Windows** e abra o `.zip`.
3. Rode o `Harness-Setup-….exe`. O instalador não é assinado, então o Windows
   mostra "O Windows protegeu o computador": clique em **Mais informações** e
   depois em **Executar assim mesmo**.

Instalar por cima de uma versão anterior mantém os seus dados.
Se a sua empresa bloquear o instalador, dá para abrir pelo código (veja abaixo).

## Como usar

| Para | Faça |
|---|---|
| Guardar uma mensagem do Teams | `Ctrl + Alt + P` (ou **Pegar mensagem**) e clique na mensagem. Ela vai para a Caixa de entrada com o print. |
| Transformar em pendência | No aviso que aparece no canto, clique na tarefa. Dá para desfazer ali mesmo. |
| Anotar um pedido | `Ctrl + Alt + A` de qualquer janela, ou escreva na caixa da primeira tela. Colar uma mensagem copiada do Teams já preenche quem pediu. |
| Criar uma tarefa | Na Caixa de entrada, **Virar tarefa**. |
| Dizer em que pé está | **Começar** e **Concluir** no quadro, ou "Andamento" dentro da tarefa. |
| Não perder o fio | Dentro da tarefa, **Anotar onde parei**. Aparece na primeira tela. |

Fechar a janela **não encerra o app**: ele continua ao lado do relógio, e os
atalhos continuam valendo. Para encerrar de verdade, clique no ícone com o botão
direito e escolha **Sair**. Em Ajustes dá para trocar os atalhos e pedir que o
app abra junto com o Windows.

Se o app não conseguir ler o texto de uma mensagem, ele guarda o print e o
aviso pede uma linha dizendo o que foi pedido.

### Roteiro de teste

1. **Pegar e virar pendência.** Crie uma tarefa e comece. No Teams, aperte
   `Ctrl + Alt + P`, clique em uma mensagem e, no aviso do canto, clique na
   tarefa. Confira a pendência na primeira tela, com o print.
2. **Fechar e abrir.** Feche a janela, use o atalho de novo (deve funcionar),
   depois saia pelo ícone ao lado do relógio e abra o app outra vez. Tudo deve
   estar lá.
3. **Segundo monitor.** Repita o passo 1 com o Teams no outro monitor. O print
   deve sair recortado na mensagem certa, e o aviso no canto daquele monitor.
4. **Compartilhando a tela.** Em uma reunião de teste, compartilhe a tela e
   pegue uma mensagem. Quem assiste não deve ver nem o escurecido nem o aviso.
5. **Sem texto.** Pegue algo que não é mensagem (uma imagem, por exemplo). O
   app deve guardar o print e pedir uma linha.

## Conectar (0.4.0)

Tudo fica em **Conexões**. O que o botão descobre vai para **Ajustes →
Administração**, onde dá para corrigir à mão, como num arquivo `.env`.

| Conexão | Como entra | O que precisa |
|---|---|---|
| Azure DevOps | Pelo **Azure CLI** (`az`): usa o login que você já tem; se precisar, abre o login da Microsoft com o MFA do cliente. O app descobre sozinho o diretório (tenant) pelo endereço da organização. | O Azure CLI instalado. Se o cliente bloquear o `az`, um token pessoal (PAT) em Administração, com leitura de Code, Work Items, Project e Build. |
| Repositórios | O app procura os clones na pasta de `PASTA_REPOSITORIOS` ou nos lugares de costume (`source\repos`, `C:\src`…) e liga cada um ao do Azure. | Nada. |
| GitHub Copilot | Usa o login que você já tem (GitHub CLI ou um "Conectar" anterior). Senão, abre o login do GitHub no navegador; se o navegador não voltar para o app, **Usar um código**. Por último, um token em Administração. | Licença do Copilot da consultoria, com a política **Copilot CLI** ligada. |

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

O app continua sendo o **Harness**: não usa o nome, o logo nem a letra do BTG
Pactual, só a paleta e o estilo.

### Roteiro de teste da 0.4.1

1. Instale por cima da 0.4.0. Seus dados continuam lá.
2. Passe pelas telas nos temas claro e escuro (Ajustes → Aparência).
3. Abra e feche janelas com o mouse e com Esc: Anotar pedido, Virar tarefa,
   Começar, a busca (Ctrl K).
4. Me conte o que ficou estranho, difícil de ler ou fora do lugar.

## Teste de captura

Em **Ajustes → Teste de captura**, o botão **Testar agora** faz uma captura que
só mostra o resultado (não guarda nada na Caixa de entrada) e deixa uma pasta
com o diagnóstico:

| Arquivo | O que tem |
|---|---|
| `captura.png` | O print recortado. É o único arquivo que mostra a conversa. |
| `leitura.json` | Como a janela está montada por dentro. O que estava escrito sai trocado: letras viram `x`, números viram `9`. |
| `LEIA-ME.txt` | Esta explicação. |

Se o texto veio errado ou vazio, o `leitura.json` é o que permite acertar.

A primeira captura depois de abrir o Teams pode levar até uns 3 segundos: é o
tempo de o Teams descrever o que está na tela. As seguintes são imediatas.
`Esc`, ou o atalho de novo, desiste de uma captura.

## Onde ficam os dados

Tudo em `%LOCALAPPDATA%\Harness`, no seu computador.

| Lugar | O que tem |
|---|---|
| `dados\state.json` | Seus pedidos, pendências, tarefas, sistemas e ajustes. Nunca tem tokens. |
| `dados\state.json.bak` | A versão de antes da última mudança. |
| `dados\backups\` | Como cada dia começou (os últimos 14). |
| `dados\segredos.json` | Os tokens, cifrados pelo Windows para o seu usuário. |
| `dados\anexos\` | Os prints. Descartar um pedido apaga o print dele. |
| `dados\copilot\` | A pasta de trabalho do motor do Copilot. O login do GitHub fica no Gerenciador de Credenciais do Windows. |
| `dados\diagnostico\` | Os 20 testes de captura mais recentes, os 10 diagnósticos de conexão e, se houver, o `erros.log`. |
| `motor\copilot\` | O motor do Copilot baixado (uns 370 MB). Pode apagar: ele é baixado de novo no próximo Conectar. |

O que sai do computador: as chamadas de leitura ao Azure DevOps e, ao GitHub
Copilot, só o que você pedir à IA (nesta versão, a pergunta do **Testar IA**).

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

No Windows, para o app conseguir ler o texto das mensagens, gere antes o leitor:
`npm run build:reader` (usa o compilador que já vem no Windows).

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
| `npm run test:ui` | Testa as telas no navegador (Playwright) |
| `npm run test:desktop` | Abre o app de verdade e testa captura, tokens e conexões (Playwright + Electron) |
| `npm run smoke:electron` | Abre o app gerado, confere que a tela apareceu e fecha |
| `npm run build:prototype` | Gera a página única do protótipo em `dist-prototype/` |
| `npm run test:prototype` | Abre a página pronta do protótipo, com o React servido daqui no lugar da CDN |
| `npm run build:reader` | Só no Windows: compila o leitor de tela em `resources/bin/` |
| `npm run test:reader` | Só no Windows: o leitor de verdade contra uma janela de verdade |
| `npm run dist:win` | Só no Windows: gera o instalador em `release/` |

O GitHub roda dois conjuntos a cada envio: `ci` (Linux: tudo o que não precisa
de Windows) e `windows` (gera o instalador, abre o programa instalado e testa o
leitor num Windows de verdade).

## Como o código está organizado

```
src/shared/     O que telas e app têm em comum (roda no navegador e no computador)
  domain.ts       as palavras do app: sistema, tarefa, pedido, pendência…
  api.ts          o contrato entre as telas e quem fornece os dados
  textos.ts       todos os textos do app, num arquivo só
  rules/          regras puras: o que precisa de atenção, pendências, o que dá
                  para fazer com o que está conectado, nomes de branch e de pasta
  state/          o que muda quando você faz algo (anotar, virar pendência, começar…)
  engine/         o app de verdade: responde o contrato e guarda os dados onde
                  o armazenamento guardar; formato do arquivo e leitura que perdoa
  capture/        entender o que foi clicado na tela: quem escreveu, o texto,
                  onde recortar o print, e como tirar o conteúdo do diagnóstico
  format/         datas do jeito que se fala ("hoje 14:00", "há 4 dias")
  sample/         dados de exemplo e um fornecedor em memória (o protótipo)
src/renderer/   As telas (React)
  src/styles/     cores e tipografia dos temas claro e escuro
  src/components/ peças usadas em mais de uma tela
  src/screens/    uma tela por arquivo
  src/dialogs/    anotar pedido, virar tarefa, começar tarefa, subir, rodar pipeline, buscar
  overlay.html    a camada transparente que recebe o clique da captura
  notice.html     o aviso que aparece no canto depois do clique
src/main/       O lado do computador (Electron)
  data.ts         os dados da pessoa e a ponte com as telas
  store/          o arquivo de dados: escrita segura, cópias, recuperação
  connect/        as conexões de verdade: tokens cifrados, Azure DevOps (pelo
                  Azure CLI ou token), repositórios do computador, o motor do
                  Copilot (download conferido) e o diagnóstico
  images.ts       os prints guardados
  tray.ts         o ícone ao lado do relógio
  capture/        a captura: camada de clique, print, conversa com o leitor,
                  aviso no canto, diagnóstico
src/preload/    A única ponte entre cada janela e o computador
native/reader/  O leitor de tela do Windows (C#), um programa pequeno à parte
tests/unit/     Testes das regras, do motor e do arquivo de dados
tests/ui/       Testes das telas, no navegador (com exemplo e sem conexão)
tests/desktop/  Testes que abrem o app de verdade
tests/win/      Testes que só rodam no Windows, com o leitor de verdade
```

Três ideias sustentam o resto:

- **As telas não sabem de onde vêm os dados.** Elas só conhecem o contrato em
  `src/shared/api.ts`. No protótipo quem responde são os dados de exemplo; no
  app instalado, o motor que guarda os dados em arquivo; no navegador com
  `?dados=locais`, o mesmo motor guardando em memória (é assim que as telas do
  app de verdade são testadas).
- **As telas só oferecem o que funciona.** `rules/features.ts` diz o que dá
  para fazer com o que está conectado e com o que esta versão já sabe fazer; o
  resto simplesmente não aparece.
- **O motor do app não vê segredos.** Azure, repositórios e IA chegam a ele como
  serviços (`engine/services.ts`): os de verdade moram em `src/main/connect/`,
  ao lado dos tokens; o protótipo e os testes usam imitações que se comportam
  igual (`sample/fake-services.ts`, `tests/fixtures/`).
- **As regras não dependem de tela.** O que decide se uma tarefa pode subir, ou
  o que merece atenção, está em `src/shared/rules/` e é testado sozinho.
- **Os textos ficam juntos.** Para mudar uma palavra do app, o lugar é
  `src/shared/textos.ts`.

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
- **Pegar uma mensagem não instala nada no Teams.** O app cobre a tela com uma
  camada transparente, recebe um clique, tira o print e pergunta ao Windows o
  que há naquele ponto, pela mesma porta que os leitores de tela usam (UI
  Automation). Quem pergunta é o `harness-reader.exe`, um programa pequeno em
  C# compilado junto com o instalador. Ele só relata o que viu; quem entende o
  que é uma mensagem é o TypeScript em `src/shared/capture/`, onde isso é testado.
- **O print é o que não pode faltar; o texto é um bônus.** Se o leitor estiver
  ausente, bloqueado ou lento, a captura termina do mesmo jeito, só com o print.

## Regras que o app segue

1. Anotar um pedido só exige o texto. Colar uma mensagem copiada do chat já
   preenche quem pediu.
2. Uma mensagem pega da tela entra na Caixa de entrada na hora. Virar pendência
   de uma tarefa é uma mudança de lugar, que pode ser desfeita.
3. Pendência aberta não impede subir nem concluir a tarefa, mas o app avisa.
4. Sem Azure conectado, é você quem move a tarefa entre A fazer, Fazendo e
   Concluída.
5. Toda captura guarda o print. O texto é um bônus.
6. Uma tarefa é um card, com uma pasta no computador e os repositórios daquela
   tarefa já na branch certa. Ao começar, você escolhe os repositórios e pode
   trocar o nome da branch que o app sugere.
7. O app guarda onde você parou em cada tarefa.
8. Para chegar a um ambiente: Pull Request, depois a pipeline, que você roda
   escolhendo a branch e até qual etapa vai.
9. Antes de subir, o app confere: tudo enviado, revisão em dia, nenhuma mudança
   de outra tarefa misturada e, para Produção, cliente já aprovou.
10. Abrir Pull Request, rodar pipeline, mexer em card e avisar o cliente sempre
   pedem a sua confirmação, com prévia.
11. A inteligência artificial só trabalha quando você pede, e só lê: não
   escreve arquivo nem roda comando.
12. Tokens nunca aparecem de novo e nunca vão para diagnósticos ou registros de
   erro.
13. No Azure DevOps, nesta versão, o app só lê.

## O que havia aqui antes

Este repositório foi recomeçado do zero. O TheHarness antigo e as outras pastas
continuam no histórico do git e na branch `main`.

Se o TheHarness antigo estiver ligado aos seus repositórios de trabalho, desfaça
a ligação com a versão antiga antes de trocar: `node bin/harness.mjs unlink --all`.
