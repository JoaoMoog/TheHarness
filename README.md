# Harness

Uma mesa de controle para quem toca várias tarefas ao mesmo tempo: anota o que
foi pedido, mostra onde cada tarefa parou, ajuda a subir para Desenvolvimento,
Homologação e Produção sem erro, e deixa ver e rodar as pipelines.

É um aplicativo de computador (Electron). A mesma interface também abre no
navegador.

## Em que pé está

**Fase 1 — desenho do app.** Todas as telas existem e respondem a cliques, mas
com **dados de exemplo**. Nada conecta de verdade ainda: nem Azure DevOps, nem
Copilot, nem os repositórios do computador.

| Fase | O que entrega | Situação |
|---|---|---|
| 1. Desenho do app | Protótipo de todas as telas, tema claro e escuro | pronta para revisão |
| 2. Conexões | Azure DevOps, pastas do computador e Copilot | a fazer |
| 3. Tarefas e Caixa de entrada | Anotar pedidos, virar card, ordem de ataque | a fazer |
| 4. Pasta da tarefa e "onde parei" | Começar e retomar sem perder o fio | a fazer |
| 5. Pipelines | Ver, entender, cadastrar etapas, rodar | a fazer |
| 6. Subidas | Revisão, checagens, Pull Request, agenda | a fazer |
| 7. Homologação e Banco | Roteiro de teste, mensagem ao cliente, pacote de banco | a fazer |
| 8. VS Code | Copilot do VS Code seguindo as mesmas regras | a fazer |

## Como abrir

Precisa do [Node.js](https://nodejs.org) 22 ou mais novo.

```sh
npm install
npm run dev        # abre o aplicativo
npm run dev:web    # abre a mesma interface no navegador (http://localhost:5183)
```

Na primeira vez, `npm run dev` baixa o Electron. Se a rede bloquear esse
download, `npm run dev:web` funciona do mesmo jeito.

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | Abre o app com recarga automática |
| `npm run build` | Gera o app em `out/` |
| `npm start` | Abre o app já gerado |
| `npm run dev:web` | Abre a interface no navegador |
| `npm run typecheck` | Confere os tipos |
| `npm test` | Testa as regras (Vitest) |
| `npm run test:ui` | Testa as telas no navegador (Playwright) |
| `npm run smoke:electron` | Abre o app gerado, confere que a tela apareceu e fecha |
| `npm run build:prototype` | Gera a página única do protótipo em `dist-prototype/` |
| `npm run check` | Tipos, regras e telas, tudo de uma vez |

## Como o código está organizado

```
src/shared/     O que telas e motor têm em comum
  domain.ts       as palavras do app: sistema, tarefa, pedido, pipeline…
  api.ts          o contrato entre as telas e quem fornece os dados
  rules/          regras puras: caminho até produção, checagens, visão geral,
                  mensagem colada do chat, nomes de branch e de pasta
  format/         datas do jeito que se fala ("hoje 14:00", "há 4 dias")
  sample/         dados de exemplo e um fornecedor em memória
src/renderer/   As telas (React)
  src/textos.ts   todos os textos, num arquivo só
  src/styles/     cores e tipografia dos temas claro e escuro
  src/components/ peças usadas em mais de uma tela (o campo de anotar pedido, o caminho da tarefa…)
  src/screens/    uma tela por arquivo
  src/dialogs/    anotar pedido, virar tarefa, começar tarefa, subir, rodar pipeline, buscar
src/main/       A janela do Electron
src/preload/    A única ponte entre a interface e o computador
tests/unit/     Testes das regras
tests/ui/       Testes das telas
```

Três ideias sustentam o resto:

- **As telas não sabem de onde vêm os dados.** Elas só conhecem o contrato em
  `src/shared/api.ts`. Hoje quem responde são os dados de exemplo; depois será
  o motor do app, sem mexer nas telas.
- **As regras não dependem de tela.** O que decide se uma tarefa pode subir, ou
  o que merece atenção, está em `src/shared/rules/` e é testado sozinho.
- **Os textos ficam juntos.** Para mudar uma palavra do app, o lugar é
  `src/renderer/src/textos.ts`.

## Notas técnicas

- **Electron + React + TypeScript + Vite + Tailwind.** As cores dos dois temas
  ficam em `src/renderer/src/styles/app.css`, e só elas viram classes: uma tela
  não consegue usar uma cor que só funciona num tema.
- **React 18.3.1.** A página do protótipo carrega o React de uma CDN, que só
  oferece o formato pronto para uso até essa versão. Subir para a 19 é simples
  quando o protótipo em página única deixar de ser necessário.
- **A janela não tem acesso ao computador.** Ela roda isolada (`sandbox`,
  `contextIsolation`) e fala com o resto do app só pela ponte em `src/preload/`.

## Regras que o app segue

1. Anotar um pedido só exige o texto. Colar uma mensagem copiada do chat já
   preenche quem pediu.
2. Uma tarefa é um card, com uma pasta no computador e os repositórios daquela
   tarefa já na branch certa. Ao começar, você escolhe os repositórios e pode
   trocar o nome da branch que o app sugere.
3. O app guarda onde você parou em cada tarefa.
4. Para chegar a um ambiente: Pull Request, depois a pipeline, que você roda
   escolhendo a branch e até qual etapa vai.
5. Antes de subir, o app confere: tudo enviado, revisão em dia, nenhuma mudança
   de outra tarefa misturada e, para Produção, cliente já aprovou.
6. Abrir Pull Request, rodar pipeline, mexer em card e avisar o cliente sempre
   pedem a sua confirmação, com prévia.
7. A inteligência artificial só trabalha quando você pede.

## O que havia aqui antes

Este repositório foi recomeçado do zero. O TheHarness antigo e as outras pastas
continuam no histórico do git e na branch `main`.

Se o TheHarness antigo estiver ligado aos seus repositórios de trabalho, desfaça
a ligação com a versão antiga antes de trocar: `node bin/harness.mjs unlink --all`.
