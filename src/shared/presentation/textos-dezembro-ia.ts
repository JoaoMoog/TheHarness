/**
 * As palavras das novidades de dezembro, ideias 1 a 6 (15/12): perguntas
 * rápidas com certeza, comparar dois modelos, revisão que mostra só o que
 * trava, os agentes do VS Code, as respostas com cartão no Copilot do VS Code
 * e o AGENTS.md escrito pelo Cérebro.
 */

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const dezembroTexts = {
  /** 1 · Perguntas rápidas de sim ou não. */
  certainty: {
    title: 'O que o Copilot respondeu',
    hint: 'Perguntas rápidas de sim ou não, cada resposta com a certeza. Abaixo de 75% fica em amarelo e o Maestro espera você conferir.',
    isRequest: 'Vira card?',
    cardType: 'Tipo',
    urgent: 'Urgente?',
    system: 'Sistema',
    yes: 'Sim',
    no: 'Não',
    percent: (value: number) => `${value}%`,
    /** O selo curto da lista, ao lado do título do pedido. */
    chip: (value: number) => `certeza ${value}%`,
    chipLow: (value: number) => `certeza ${value}% · confira`,
    lowNote: 'Uma das respostas ficou com pouca certeza: o Maestro não transformou o pedido sozinho. Confira e escolha.',
    model: (model: string) => `Modelo de decisão: ${model}`,
    /** "Quem pega este card" (aba Agentes da tarefa). */
    whoTitle: 'Quem pega este card',
    whoHint: 'Uma pergunta rápida por agente, todas de uma vez. Nenhuma conversa gasta.',
    whoAsk: 'Perguntar ao Copilot',
    whoAsking: 'Perguntando…',
    whoUnavailable: 'Sua conta do Copilot ainda não tem as perguntas rápidas (estão em prévia). Quando tiver, aparecem aqui.',
    whoFailed: 'O Copilot não respondeu agora. Tente de novo em instantes.',
    whoNoAi: 'Ligue o Copilot em Conexões para perguntar.',
    whoUse: 'Rodar este agente',
    whoOne: (n: number) => `1 pergunta, ${plural(n, 'resposta', 'respostas')}.`,
  },

  /** 2 · Comparar dois modelos no mesmo card. */
  compare: {
    open: 'Comparar com outro modelo',
    title: (agent: string) => `Comparar modelos · ${agent}`,
    intro: 'Os dois modelos leem o mesmo card, só lendo, e dizem o que fariam. Você vê o que cada um disse, quanto custou, quanto demorou e a nota do juiz.',
    card: 'Card',
    pickCard: 'Escolha o card',
    noCards: 'Nenhuma tarefa com repositório para comparar. Comece uma tarefa e volte aqui.',
    current: 'Atual',
    other: 'Comparar com',
    run: 'Comparar',
    running: 'Os dois estão lendo o card…',
    stop: 'Parar',
    cost: (dollars: string) => `US$ ${dollars}`,
    credits: (credits: number) => `${credits} ${credits === 1 ? 'crédito' : 'créditos'}`,
    took: (seconds: number) => `${seconds} s`,
    score: (score: string) => `nota ${score}`,
    noScore: 'sem nota',
    judgeWhy: 'Por que essa nota',
    keep: 'Manter o atual',
    use: (model: string) => `Usar ${model} neste agente`,
    used: (model: string, agent: string) => `${agent} agora usa ${model}.`,
    failed: 'Este modelo não respondeu.',
    sameModel: 'Escolha um modelo diferente do atual.',
    readOnly: 'Só leitura: nada muda no código nem no Azure.',
    noAi: 'Ligue o Copilot em Conexões para comparar.',
    notAllowed: 'A IA ainda não pode ler o código deste sistema. Libere em Conexões, no sistema.',
    budget: 'O orçamento do mês acabou: comparar gasta créditos dos dois modelos.',
  },

  /** 3 · Revisão que mostra só o que trava. */
  reviewFilter: {
    label: 'Mostrar',
    all: 'Tudo',
    blockersAndWarnings: 'Trava e atenção',
    blockers: 'Só o que trava',
    hint: 'Vale para este repositório. Nos PRs dos colegas, o filtro vale só para você.',
    hidden: (warnings: number, suggestions: number) =>
      [warnings > 0 ? plural(warnings, 'de atenção', 'de atenção') : '', suggestions > 0 ? plural(suggestions, 'sugestão', 'sugestões') : ''].filter(Boolean).join(' e ') + ' recolhidas',
    showHidden: 'Ver',
    hideAgain: 'Recolher',
    settingsTitle: 'O que a revisão mostra',
    settingsHint: 'O resto fica recolhido numa linha, que abre se você quiser.',
  },

  /** 4 · Os agentes do VS Code no "Trabalhando agora". */
  vscode: {
    connection: 'Agentes do VS Code',
    connectionHint: 'Mostra no “Trabalhando agora” os agentes que você abriu no VS Code, com o card ligado pela branch. Só o host deste computador.',
    how: 'No terminal, rode “code agent host” e cole aqui o endereço que ele mostrar (com o token).',
    address: 'Endereço do host',
    addressPlaceholder: 'ws://127.0.0.1:…',
    connect: 'Ligar',
    disconnect: 'Desligar',
    change: 'Trocar',
    connecting: 'Ligando ao VS Code…',
    onlyLocal: 'Só endereço deste computador (127.0.0.1 ou localhost).',
    connected: (sessions: number) => (sessions === 0 ? 'Ligado. Nenhum agente aberto agora.' : `Ligado. ${plural(sessions, 'agente aberto', 'agentes abertos')}.`),
    unreachable: 'O host do VS Code não respondeu. Ele está aberto (“code agent host”)?',
    badVersion: 'Esta versão do VS Code fala outra versão do protocolo. Atualize o VS Code.',
    tag: 'VS Code',
    working: 'trabalhando',
    idle: 'parado',
    waiting: 'esperando você',
    failed: 'com erro',
    wants: (what: string) => `Quer ${what}`,
    branch: (branch: string) => `branch ${branch}`,
    open: 'Abrir no VS Code',
    approve: 'Aprovar',
    refuse: 'Recusar',
    approved: 'Aprovado no VS Code.',
    refused: 'Recusado no VS Code.',
    approvalTitle: (title: string) => `VS Code · ${title}`,
    approvalFrom: 'Agente do VS Code',
    gone: 'Esse pedido já não está esperando no VS Code.',
    effect: (agent: string, tool: string) => `O ${agent} do VS Code segue e usa ${tool}. Recusar diz não a ele, lá.`,
    experimental: 'Experimental: o protocolo do VS Code é novo (nov/2026).',
  },

  /** 5 · Respostas com cartão no Copilot do VS Code. */
  mcpApps: {
    openInMaestro: 'Abrir no Maestro',
    state: 'Estado',
    pullRequest: (n: string | number, state: string) => `PR ${n} ${state}`,
    pipeline: (state: string) => `pipeline ${state}`,
    release: (when: string) => `sobe ${when}`,
    noRelease: 'sem Subida marcada',
    nothing: 'Nada encontrado.',
    hint: 'O VS Code mostra as respostas do Maestro em cartão, com um botão que abre o Maestro no lugar certo. Nada é escrito pelo VS Code.',
  },

  /** 6 · AGENTS.md escrito pelo Cérebro. */
  agentsMd: {
    open: 'Escrever AGENTS.md',
    title: (repo: string) => `AGENTS.md proposto · ${repo}`,
    intro: 'AGENTS.md é um arquivo na raiz do repositório que diz a qualquer agente (o Copilot dos colegas no VS Code, inclusive) como o projeto funciona. O Cérebro escreveu com o que já sabe; confira e edite.',
    writing: 'O Cérebro está escrevendo…',
    edit: 'Editar',
    preview: 'Ver',
    send: 'Mandar para aprovar',
    sent: 'Foi para “Para aprovar”. Aprovado, vira um PR no repositório.',
    already: 'Este repositório já tem um AGENTS.md: o proposto atualiza o que existe.',
    branchTarget: (branch: string) => `vira PR para ${branch}`,
    noRepos: 'Nenhum repositório clonado para escrever o AGENTS.md.',
    pickRepo: 'Repositório',
    approvalTitle: (repo: string) => `Abrir PR com o AGENTS.md em ${repo}`,
    approvalDetail: 'O AGENTS.md que o Cérebro escreveu e você conferiu.',
    prTitle: 'Adicionar AGENTS.md (regras para agentes)',
    prBody: 'AGENTS.md escrito pelo Cérebro do Maestro e conferido por quem abriu o PR: como rodar, como testar, o que não mexer. Lido pelo Copilot, Claude e Codex.',
    opened: (n: number) => `PR ${n} aberto com o AGENTS.md.`,
    byAi: 'Escrito pelo Copilot a partir do Cérebro.',
    byRules: 'Escrito pelas regras (sem IA): confira com cuidado.',
    empty: 'O texto está vazio.',
  },
} as const;
