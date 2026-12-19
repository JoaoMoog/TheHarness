/**
 * As palavras do próprio app (`t.app`): segredo barrado antes do PR, levar os
 * ajustes para outro computador, avisos antes de uma conexão cair e a
 * atualização automática. Mesmas regras da casa: frases curtas, botões dizem
 * o que acontece.
 */

import type { SecretKind } from '../domain/review/secret-scan';

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

const secretKind: Record<SecretKind, string> = {
  'aws-key': 'Chave de acesso da AWS',
  'aws-secret': 'Segredo de chave da AWS',
  'private-key': 'Chave privada',
  'connection-string': 'Senha numa connection string',
  password: 'Senha ou chave escrita no código',
  'github-token': 'Token do GitHub',
  'azure-devops-token': 'Token do Azure DevOps',
  'azure-key': 'Chave do Azure Storage ou Service Bus',
  'slack-token': 'Token do Slack',
  'google-key': 'Chave de API do Google',
  'stripe-key': 'Chave do Stripe',
  jwt: 'Token de login (JWT)',
};

export const appTexts = {
  secrets: {
    kind: secretKind,
    title: 'Segredo no código',
    blockedLead: (count: number) =>
      `O envio parou: ${count === 1 ? 'achei 1 coisa que parece senha ou chave' : `achei ${count} coisas que parecem senha ou chave`} no que ia sair. Um segredo que entra no histórico do Git dá trabalho para tirar.`,
    warnedLead: (count: number) =>
      `O envio seguiu, mas ${count === 1 ? 'achei 1 coisa que parece senha ou chave' : `achei ${count} coisas que parecem senha ou chave`}. Confira antes de alguém aprovar.`,
    where: { pr: 'no pull request', send: 'no envio da branch', agent: 'na correção do agente' },
    at: (file: string, line: number) => `${file}, linha ${line}`,
    howToFix:
      'Tire o valor do código (use uma variável de ambiente ou o cofre da empresa), faça um commit e tente de novo. Se já foi enviado antes, troque a senha ou a chave: ela já pode ter sido lida.',
    ignoreHint: (mark: string) => `Não é segredo? Escreva "${mark}" num comentário na mesma linha, ou marque como falso alarme aqui.`,
    allow: 'É falso alarme',
    allowHint: 'Estes valores não param mais os envios desta tarefa.',
    allowed: (count: number) => `${count} ${plural(count, 'valor marcado', 'valores marcados')} como falso alarme nesta tarefa.`,
    retry: 'Tentar de novo',
    dismiss: 'Fechar aviso',
    more: (count: number) => `Mais ${count}`,
    less: 'Mostrar menos',
    prBlocked: (count: number) => `Parado: ${count} ${plural(count, 'possível segredo', 'possíveis segredos')} no código. Veja "Segredo no código" na tarefa.`,
    sendBlocked: (count: number) => `Não enviei: ${count} ${plural(count, 'possível segredo', 'possíveis segredos')} no código. Veja "Segredo no código" na tarefa.`,
    history: {
      blocked: (where: string) => `Envio parado ${where}: possível segredo no código.`,
      warned: (where: string) => `Possível segredo no código ${where} (só aviso).`,
      allowed: (count: number) => `${count} ${plural(count, 'valor marcado', 'valores marcados')} como falso alarme.`,
    },
    alert: {
      title: (task: string) => `Segredo no código: ${task}`,
      body: (count: number, where: string) => `${count} ${plural(count, 'possível segredo', 'possíveis segredos')} ${where}. O envio parou.`,
      warnBody: (count: number, where: string) => `${count} ${plural(count, 'possível segredo', 'possíveis segredos')} ${where}. O envio seguiu (modo "avisar").`,
    },
    fixProblem: 'O agente escreveu algo que parece senha ou chave. Nada foi enviado: veja "Segredo no código" na tarefa.',
  },

  transfer: {
    title: 'Compartilhar configuração',
    nav: 'Compartilhar',
    intro:
      'Mande a sua configuração para um colega (ou para outro computador). Quem recebe clica em "Aplicar configuração" e o Maestro fica igual ao seu. Logins, tokens e senhas nunca vão: cada um entra com a própria conta.',
    export: 'Exportar configuração',
    import: 'Aplicar configuração',
    received: 'Recebeu a configuração de um colega?',
    exportTitle: 'O que vai no arquivo?',
    exportHint: 'Marque o que o colega deve receber. Ele ainda escolhe o que aplicar.',
    exportNoSecrets: 'Logins, tokens e senhas ficam neste computador.',
    exportNow: 'Exportar',
    exported: (removed: number) =>
      removed > 0
        ? `Arquivo salvo em Downloads. Mande para quem vai usar. ${removed} ${plural(removed, 'valor parecido com segredo ficou de fora', 'valores parecidos com segredo ficaram de fora')}.`
        : 'Arquivo salvo em Downloads. Mande para quem vai usar.',
    chooseTitle: 'Aplicar configuração',
    from: (version: string, when: string) => `Exportado do Maestro ${version}${when ? `, ${when}` : ''}.`,
    chooseHint: 'O que você marcar substitui o que está aqui. O resto fica como está.',
    apply: 'Aplicar o que marquei',
    nothingChosen: 'Marque ao menos uma parte.',
    part: {
      general: { label: 'Ajustes gerais', hint: 'Automático, horários, avisos, piloto, lista de pronto, limites.' },
      agents: { label: 'Agentes', hint: 'O que cada agente deve e não deve fazer, o modelo e quantos trabalham juntos.' },
      flows: { label: 'Fluxos de agentes', hint: 'Que agentes rodam em cada tipo de card.' },
      room: { label: 'Dashboard do meu jeito', hint: 'Que blocos aparecem no Dashboard, e em que ordem.' },
      freeze: { label: 'Congelamentos', hint: 'Dias e datas em que não se sobe para produção.' },
      repositories: { label: 'Projetos e repositórios', hint: 'Os sistemas, o board, o projeto dos cards, os repositórios e as branches de cada ambiente.' },
      variables: { label: 'Configurações avançadas', hint: 'A organização do Azure, o proxy, de onde vêm as atualizações. Sem segredos.' },
      theme: { label: 'Tema', hint: 'Claro, escuro ou do computador.' },
    },
    count: (count: number) => `${count} ${plural(count, 'item', 'itens')}`,
    problem: {
      'not-json': 'Esse arquivo não é uma configuração do Maestro: não deu para ler.',
      'not-maestro': 'Esse arquivo não veio do "Exportar configuração" do Maestro.',
      'newer-format': 'Esse arquivo veio de uma versão mais nova do Maestro. Atualize este computador e tente de novo.',
      empty: 'Esse arquivo não traz nenhuma configuração.',
    },
    done: (parts: number) => `Pronto: ${parts} ${plural(parts, 'parte aplicada', 'partes aplicadas')}.`,
    waitingTitle: 'Falta entrar no Azure DevOps',
    waiting: (names: string) =>
      `Os projetos ${names} ainda não estão neste Maestro. Ao entrar no Azure (ou em "Escolher projetos"), eles já vêm marcados, com os repositórios e as branches do arquivo.`,
    goConnections: 'Ir para Conexões',
    close: 'Fechar',
    variablesSkipped: (count: number) => `${count} ${plural(count, 'configuração não serviu', 'configurações não serviram')} e ${plural(count, 'ficou', 'ficaram')} de fora.`,
  },
  update: {
    title: 'Versão e atualizações',
    nav: 'Versão',
    checkNow: 'Procurar agora',
    install: 'Reiniciar e atualizar',
    checking: 'Procurando versão nova…',
    current: 'Esta é a versão mais nova.',
    checked: (when: string) => `Conferido ${when}`,
    idle: 'Ainda não procurei versão nova. Procuro sozinho logo depois de abrir.',
    unsupported: 'Aqui a atualização não roda: só o app instalado no Windows se atualiza sozinho.',
    downloading: (version: string, percent: number) => `Baixando a versão ${version}… ${percent}%. Você pode continuar trabalhando.`,
    ready: (version: string) => `A versão ${version} está pronta. Ela instala quando você fechar o app, ou agora, com "Reiniciar e atualizar". Depois, as Novidades abrem sozinhas.`,
    readyShort: (version: string) => `Versão ${version} pronta para instalar`,
    readyButton: 'Atualizar',
    progressLabel: 'Quanto da versão nova já baixou',
    auto: 'Procurar e baixar sozinho',
    autoHint: 'Ao abrir e a cada 4 horas. A versão nova instala quando você fecha o app; nada reinicia no meio do trabalho.',
    problem: {
      offline: 'Não consegui procurar: sem conexão com o servidor das versões.',
      'not-found': 'Não achei versões publicadas, ou a versão não tem o arquivo de atualização (latest.yml).',
      auth: 'O servidor das versões recusou a entrada. O repositório é privado?',
      feed: 'O endereço das atualizações não serve.',
      'no-feed': 'Ainda não há de onde baixar as atualizações.',
      unexpected: 'Não deu para procurar versão nova agora.',
    },
    problemHint: {
      offline: 'Confira a rede (e o proxy, em Ajustes › Avançado). O app tenta de novo daqui a pouco.',
      'not-found': 'Confira ATUALIZACOES em Ajustes › Avançado. As versões publicadas pelo workflow levam o latest.yml a partir da 0.25.0.',
      auth: 'Guarde um token com leitura do repositório (Contents: Read) em ATUALIZACOES_TOKEN, em Ajustes › Avançado.',
      feed: 'Use "github:dono/repositorio" ou um endereço https, em ATUALIZACOES (Ajustes › Avançado).',
      'no-feed': 'Peça à TI o endereço das versões e preencha ATUALIZACOES em Ajustes › Avançado: "github:dono/repositorio" ou o endereço https de uma pasta da empresa.',
      unexpected: 'O app tenta de novo daqui a pouco. Se continuar, gere o diagnóstico em Conexões.',
    },
  },

  watch: {
    title: 'Vencimentos e avisos',
    intro: 'O que pode parar de funcionar, com antecedência: logins perto de vencer, tokens, a cota do Copilot e os agentes da pipeline.',
    allGood: 'Tudo em dia. Nada perto de vencer.',
    nothingYet: 'Conecte o Azure, a IA ou o Datadog para ver aqui quando cada login vence.',
    checked: (when: string) => `Conferido ${when}`,
    checkNow: 'Conferir agora',
    calm: (count: number) => (count === 1 ? 'e 1 em dia' : `e ${count} em dia`),
    more: (count: number) => `Mostrar mais ${count}`,
    less: 'Mostrar menos',
    tokensTitle: (count: number) => `Quando vencem os tokens (${count})`,
    goTo: 'Ver a conexão',
    level: { down: 'Parou', soon: 'Atenção', ok: 'Em dia' },
    count: (down: number, soon: number) =>
      [down > 0 ? `${down} ${plural(down, 'parou', 'pararam')}` : '', soon > 0 ? `${soon} ${plural(soon, 'pede', 'pedem')} atenção` : ''].filter(Boolean).join(' · '),
    action: { reconnect: 'Conectar de novo', signIn: 'Entrar de novo', newToken: 'Trocar o token' },
    down: {
      title: (name: string) => `${name}: a conexão caiu`,
      body: 'O que depende dela parou. Conecte de novo em Conexões.',
    },
    aws: {
      soonTitle: (at: string) => `Login da AWS vence ${at}`,
      okTitle: (at: string) => `Login da AWS vale até ${at}`,
      downTitle: 'Login da AWS venceu',
      body: 'O login pelo navegador vale no máximo 12 horas (pode ser menos, pela regra da sua conta). Depois, a saúde de produção e os custos da AWS param até você entrar de novo.',
      downBody: 'Entre de novo em Conexões › AWS para a voz e a saúde de produção voltarem.',
    },
    token: {
      soonTitle: (name: string, day: string, days: number) => `${name} vence ${day}${days > 1 ? ` (em ${days} dias)` : ''}`,
      okTitle: (name: string, day: string) => `${name} vale até ${day}`,
      downTitle: (name: string) => `${name} venceu`,
      body: 'A data que você disse. Crie o token novo antes e troque no cartão da conexão, em Ajustes › Conexões.',
      downBody: 'O que usa este token parou. Crie um novo e troque no cartão da conexão, em Ajustes › Conexões.',
      when: 'Quando vence?',
      whenHint: 'Diga a data e o app avisa uma semana antes. Ele não consegue ler essa data sozinho.',
      clear: 'Esquecer a data',
      saved: (name: string) => `Data de ${name} guardada.`,
    },
    quota: {
      title: (left: number) => `Cota do Copilot: restam ${left}%`,
      body: (reset: string) => (reset ? `As requisições premium do mês renovam em ${reset}. Abaixo de 20%, prefira os modelos básicos nos agentes.` : 'As requisições premium do mês estão perto do fim.'),
      downTitle: 'Cota do Copilot acabou',
      downBody: (reset: string) => `Os agentes que usam modelos premium param${reset ? ` até ${reset}` : ''}. Troque para um modelo básico na tela Agentes.`,
    },
    pool: {
      offlineTitle: (pool: string) => `Pool "${pool}": nenhum agente ligado`,
      offlineManyTitle: (count: number) => `${count} pools sem nenhum agente ligado`,
      offlineManyBody: (pools: string, total: number) => `${pools}: ${total} ${plural(total, 'agente desligado', 'agentes desligados')}. As pipelines que usam esses pools ficam na fila sem rodar, até alguém ligar um agente.`,
      offlineBody: (total: number) => `${total} ${plural(total, 'agente desligado', 'agentes desligados')}. As pipelines que usam este pool ficam na fila sem rodar, até alguém ligar um agente.`,
      partialTitle: (pool: string, online: number, total: number) => `Pool "${pool}": ${online} de ${total} agentes ligados`,
      partialBody: 'As pipelines rodam, mas a fila pode demorar. Avise quem cuida dos agentes.',
      okTitle: (pool: string, online: number) => `Pool "${pool}": ${online} ${plural(online, 'agente ligado', 'agentes ligados')}`,
      okBody: 'Os agentes da pipeline deste pool estão ligados.',
      waiting: (count: number) => `${count} ${plural(count, 'job espera', 'jobs esperam')} na fila agora. `,
      partialIdleBody: 'Nenhuma pipeline dos seus projetos espera na fila agora, então nada atrasa.',
      idleTitle: (pools: string, count: number) => (count > 1 ? `${count} pools com agentes desligados, sem fila` : `Pool "${pools}": agentes desligados, sem fila`),
      idleBody: (pools: string, total: number, count: number) =>
        `${count > 1 ? `${pools}: ` : ''}${total} ${plural(total, 'agente desligado', 'agentes desligados')}, mas nenhuma pipeline dos seus projetos espera ${count > 1 ? 'nesses pools' : 'neste pool'}. Só vira aviso se alguma entrar na fila.`,
    },
  },
};

/** Os nomes e as explicações das variáveis do próprio app, em Ajustes › Avançado. */
export const appVariableLabels: Record<string, string> = {
  SEGREDOS_NO_CODIGO: 'Segredo no código antes de enviar',
  ATUALIZACOES: 'De onde vêm as atualizações',
  ATUALIZACOES_TOKEN: 'Token para baixar as atualizações',
  VSCODE_AGENT_HOST: 'Endereço do host de agentes do VS Code',
};

export const appVariableHints: Record<string, string> = {
  SEGREDOS_NO_CODIGO:
    'Antes de o app enviar código (o pull request, "Enviar", a correção de um agente), ele procura chave da AWS, senha, connection string e tokens no que vai sair. "bloquear" (padrão): o envio para e a tarefa mostra onde está. "avisar": segue e mostra. "desligado": não procura.',
  ATUALIZACOES:
    'De onde o app baixa as versões novas, como a TI indicar. Vazio, o app não procura. "github:dono/repositorio" ou o endereço https de uma pasta da empresa (um bucket do S3, um servidor) com o latest.yml e o instalador.',
  ATUALIZACOES_TOKEN:
    'Só se o repositório das versões for privado: um token do GitHub com leitura de conteúdo (Contents: Read) só daquele repositório. Num endereço da empresa, vai como "Authorization: Bearer".',
  VSCODE_AGENT_HOST:
    'O endereço que "code agent host" mostra no terminal (ws://127.0.0.1:…, com o token). Com ele, o "Trabalhando agora" mostra os agentes do VS Code e o "Para aprovar" o que eles esperam. Só endereço deste computador.',
};
