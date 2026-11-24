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
| 2 · App de verdade | Pedidos, pendências, tarefas e "onde parei" guardados no computador | para testar |
| 2 · Captura ligada | Atalho → clique → pedido guardado com print → aviso no canto → pendência | para testar |
| Depois | Conexões (Azure DevOps, pastas, Copilot), pipelines, subidas, homologação, VS Code | a fazer |

O app instalado trabalha com **os seus dados**, guardados só no seu computador,
e **sem conectar em nada**. O que depende de conexão (cards do Azure, branches,
pipelines, subidas, IA) ainda não aparece nele; o desenho dessas telas está no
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

Tudo em `%LOCALAPPDATA%\Harness`, só no seu computador. Nada é enviado para fora.

| Lugar | O que tem |
|---|---|
| `dados\state.json` | Seus pedidos, pendências, tarefas e ajustes. |
| `dados\state.json.bak` | A versão de antes da última mudança. |
| `dados\backups\` | Como cada dia começou (os últimos 14). |
| `dados\anexos\` | Os prints. Descartar um pedido apaga o print dele. |
| `dados\diagnostico\` | Os 20 testes de captura mais recentes e, se houver, o `erros.log`. |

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
| `npm run test:desktop` | Abre o app de verdade e testa a captura (Playwright + Electron) |
| `npm run smoke:electron` | Abre o app gerado, confere que a tela apareceu e fecha |
| `npm run build:prototype` | Gera a página única do protótipo em `dist-prototype/` |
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
- **As telas só oferecem o que funciona.** `rules/capabilities.ts` diz o que dá
  para fazer com o que está conectado; sem conexão, o que depende de Azure,
  pastas ou IA simplesmente não aparece.
- **As regras não dependem de tela.** O que decide se uma tarefa pode subir, ou
  o que merece atenção, está em `src/shared/rules/` e é testado sozinho.
- **Os textos ficam juntos.** Para mudar uma palavra do app, o lugar é
  `src/shared/textos.ts`.

## Notas técnicas

- **Electron + React + TypeScript + Vite + Tailwind.** As cores dos dois temas
  ficam em `src/renderer/src/styles/app.css`, e só elas viram classes: uma tela
  não consegue usar uma cor que só funciona num tema.
- **React 18.3.1.** A página do protótipo carrega o React de uma CDN, que só
  oferece o formato pronto para uso até essa versão. Subir para a 19 é simples
  quando o protótipo em página única deixar de ser necessário.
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
11. A inteligência artificial só trabalha quando você pede.

## O que havia aqui antes

Este repositório foi recomeçado do zero. O TheHarness antigo e as outras pastas
continuam no histórico do git e na branch `main`.

Se o TheHarness antigo estiver ligado aos seus repositórios de trabalho, desfaça
a ligação com a versão antiga antes de trocar: `node bin/harness.mjs unlink --all`.
