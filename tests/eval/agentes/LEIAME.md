# Prova dos agentes

Casos guardados com o que se espera de cada agente, para saber se uma troca de
modelo, de raciocínio ou de prompt melhorou ou piorou **antes** de ela valer
para todos. Roda pelo GitHub Copilot de quem roda e gasta créditos de verdade,
então só roda quando alguém pede.

```
npm run prova:agentes
```

Na primeira vez o motor do Copilot é baixado (uns 370 MB) e o GitHub pede login
(um código para digitar em github.com/login/device). Depois, o login fica guardado.

## O que sai

Para cada agente: a nota de 0 a 10, o custo em créditos (1 crédito = US$ 0,01),
o custo do juiz e, quando já houve uma rodada de outra versão, se **melhorou**,
**piorou** ou **ficou igual** e se ficou mais cara ou mais barata, com os casos
que mudaram. As rodadas ficam em `historico.jsonl` (fora do Git).

A nota de cada caso é metade das conferências exatas (`confere`, de graça) e
metade da nota de um modelo barato que lê a resposta e o que uma boa resposta
tem (`boaResposta`). Uma diferença menor que 0,5 ponto é o modelo oscilando.

## Comparar uma troca

```
PROVA_AGENTES=revisao npm run prova:agentes                                    # como está hoje
PROVA_AGENTES=revisao PROVA_MODELO="claude-sonnet-5.5#effort=medium" PROVA_ROTULO="sonnet médio" npm run prova:agentes
```

No Windows (PowerShell): `$env:PROVA_AGENTES="revisao"; npm run prova:agentes`.

Variáveis: `PROVA_AGENTES` (organizador, pre-validacao, revisao, falha-pipeline),
`PROVA_MODELO` e `PROVA_MODELO_REVISAO` (e assim por diante), `PROVA_JUIZ`
(o modelo do juiz, ou `nao`), `PROVA_ROTULO`, `PROVA_REGRAS` (as regras da tela
Agentes, em JSON), `PROVA_CASOS`, `PROVA_SO`, `PROVA_TETO`, `PROVA_SAIDA`,
`PROVA_GITHUB_TOKEN`. O que cada uma faz está no começo de `../agentes.test.ts`.

## Casos reais

Os casos daqui usam um código de mentira (`repositorio/portal-pedidos`). Para
casos reais da empresa, que não devem ir para o Git, crie uma pasta fora do
repositório com os mesmos nomes de arquivo (`revisao.json` e assim por diante)
e rode com `PROVA_CASOS=C:\caminho\da\pasta`. Um caso:

```json
{
  "id": "rev-sql-montado",
  "titulo": "SQL montado juntando texto",
  "entrada": { "repositorio": "portal-pedidos", "tarefa": { "titulo": "...", "resumo": "...", "aceite": ["..."] }, "troca": [{ "arquivo": "src/x.js", "de": "trecho antes", "para": "trecho depois" }] },
  "confere": [{ "campo": "verdict", "igual": "blocking" }, { "campo": "findings[].text", "falaUma": ["injeção", "sql"] }],
  "boaResposta": ["Aponta injeção de SQL", "Manda usar parâmetros"]
}
```

Conferências: `igual`, `umDe`, `fala` (todas as palavras), `falaUma`, `naoFala`,
`minimo`, `maximo`, `algumItem`, `nenhumItem`, com `peso` e `porque` opcionais.
