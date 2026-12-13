import type { CheckId, CheckStatus, ProofConnection, RealFeatureId, RehearsalTarget } from '../domain/proof/model';

/**
 * As palavras de "Pôr à prova" (`t.proof`), em Ajustes › Conexões: a
 * conferência de verdade, o modo ensaio e o que já rodou de verdade. Mesmas
 * regras da casa: frases curtas, botões dizem o que acontece.
 */

const plural = (count: number, one: string, many: string): string => `${count.toLocaleString('pt-BR')} ${count === 1 ? one : many}`;

export const proofTexts = {
  title: 'Pôr à prova',
  intro: 'Saiba o que funciona no seu ambiente de verdade, ensaie antes de escrever lá fora e veja o que já rodou.',
  tabs: { check: 'Conferir', rehearsal: 'Modo ensaio', use: 'Já rodou de verdade' },

  connection: {
    azure: 'Azure DevOps',
    git: 'Repositórios (git)',
    teams: 'Teams',
    calendar: 'Calendário',
    aws: 'AWS',
    datadog: 'Datadog',
    databases: 'Bancos de dados',
    copilot: 'GitHub Copilot',
    bedrock: 'Entrada na AWS',
    updater: 'Atualização do app',
    internet: 'Internet',
  } satisfies Record<ProofConnection, string>,

  /* ------------------------------------------------------- a conferência */
  check: {
    button: 'Conferir de verdade',
    again: 'Conferir de novo',
    running: 'Conferindo…',
    explain:
      'Uma leitura inofensiva em cada serviço: nada é criado, mudado ou apagado. Leva menos de um minuto. A leitura do custo da AWS custa US$ 0,01 na conta da AWS.',
    never: 'Ainda não conferido neste computador.',
    at: (when: string) => `Conferido ${when}`,
    summary: (ok: number, warn: number, fail: number, skipped: number) =>
      [
        ok > 0 ? plural(ok, 'funcionando', 'funcionando') : '',
        warn > 0 ? plural(warn, 'com cuidado', 'com cuidado') : '',
        fail > 0 ? plural(fail, 'com problema', 'com problema') : '',
        skipped > 0 ? plural(skipped, 'pulada', 'puladas') : '',
      ]
        .filter(Boolean)
        .join(' · '),
    status: {
      waiting: 'Na fila',
      running: 'Lendo…',
      ok: 'Funciona',
      warn: 'Funciona, com cuidado',
      fail: 'Não funcionou',
      skipped: 'Pulado',
    } satisfies Record<CheckStatus, string>,
    took: (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`),
    label: {
      'azure-card': 'Ler um card',
      'azure-pipeline': 'Ler as pipelines',
      'teams-messages': 'Ler as conversas',
      'teams-approval': 'Achar o grupo de homologação',
      calendar: 'Ler as reuniões de hoje',
      'aws-alarms': 'Ler os alarmes do CloudWatch',
      'aws-cost': 'Ler o custo de ontem',
      'datadog-monitors': 'Ler os monitores',
      'datadog-logs': 'Contar os erros nos logs',
      copilot: 'Listar os modelos',
      bedrock: 'Conferir de quem é a conta',
      updater: 'Procurar versão nova',
    } satisfies Record<Exclude<CheckId, `database:${string}`>, string>,
    database: (name: string) => `Entrar no banco ${name}`,
    interrupted: 'Interrompido: o app fechou no meio da conferência.',
    detailsShow: 'O que o serviço disse',
    showOnlyProblems: 'Só o que precisa de atenção',
    showAll: 'Mostrar tudo',

    /* O que foi lido. */
    readCard: (id: number, title: string) => `Card #${id}: ${title}`,
    readCards: (count: number, project: string) => `${plural(count, 'card seu', 'cards seus')} em ${project}`,
    readPipelines: (count: number, project: string) => `${plural(count, 'pipeline', 'pipelines')} em ${project}`,
    readMessages: (count: number) => `${plural(count, 'mensagem nova', 'mensagens novas')} nas últimas 24 horas`,
    readGroup: (name: string, members: number) => `${name} (${plural(members, 'pessoa', 'pessoas')})`,
    groupMissing: (name: string) => `O grupo "${name}" não está entre as suas conversas.`,
    groupMissingFix: 'Escolha o grupo de novo em Ajustes › Perguntas (grupo de homologação). Talvez você tenha saído dele.',
    readMeetings: (count: number) => (count === 0 ? 'Nenhuma reunião hoje' : `${plural(count, 'reunião', 'reuniões')} hoje`),
    readAlarms: (count: number, alarm: number) => `${plural(count, 'alarme', 'alarmes')}${alarm > 0 ? `, ${alarm} em alerta` : ''}`,
    readCost: (amount: string, day: string) => `${amount} em ${day}`,
    readCostEmpty: (day: string) => `Nenhum custo com a tag em ${day}`,
    readMonitors: (count: number) => plural(count, 'monitor', 'monitores'),
    readErrors: (count: number) => `${plural(count, 'erro', 'erros')} na última hora`,
    noLogsPermission: 'Sem permissão de ler logs (logs_read_data). Os monitores continuam valendo.',
    readModels: (count: number) => plural(count, 'modelo disponível', 'modelos disponíveis'),
    readAwsAccount: (account: string) => `Conta ${account}`,
    readDatabase: (version: string, tables: number) => `${version} · ${plural(tables, 'tabela', 'tabelas')}`,
    databaseCanWrite: 'O usuário deste banco pode escrever. O Maestro só lê, mas é mais seguro usar um usuário só de leitura.',
    updaterUpToDate: 'Você está na versão mais nova',
    updaterNewer: (version: string) => `Versão ${version} disponível`,

    /* Por que foi pulado. */
    skip: {
      notConnected: (name: string) => `${name} não está conectado.`,
      noOrg: 'Falta o endereço da organização do Azure DevOps.',
      noProject: 'Nenhum projeto do Azure escolhido ainda.',
      noGroup: 'Nenhum grupo de homologação escolhido.',
      noCostTag: 'Falta a tag de custo da AWS (AWS_CUSTO_TAG em Ajustes › Avançado).',
      noAws: 'A AWS não está conectada (Claude no Bedrock).',
      noDatabases: 'Nenhum banco cadastrado.',
      noPassword: 'A senha deste banco não está guardada.',
      updaterUnsupported: 'Só o app instalado no Windows procura versão nova.',
      notOffered: 'Esta versão do app não lê isso.',
    },

    /* Por que não funcionou, em palavras simples. */
    reason: {
      login: 'O login não vale mais. Conecte de novo em Conexões.',
      permission: (what: string) => `Falta permissão: ${what}.`,
      notFound: 'O serviço não achou o que foi pedido. Confira o endereço, a organização ou o nome em Ajustes › Avançado.',
      network: 'Não deu para chegar ao serviço. Confira a rede, a VPN ou o proxy (Ajustes › Avançado).',
      timeout: (seconds: number) => `O serviço não respondeu em ${seconds} segundos.`,
      throttled: 'O serviço pediu para esperar: muitas leituras seguidas. Tente de novo em alguns minutos.',
      said: (what: string) => `O serviço respondeu: ${what}`,
    },
    /** A permissão de que cada leitura precisa, dita no "Falta permissão". */
    permission: {
      'azure-card': 'Work Items (Read) no Azure DevOps',
      'azure-pipeline': 'Build (Read) no Azure DevOps',
      'teams-messages': 'Chat.Read no aplicativo do Entra ID',
      'teams-approval': 'Chat.Read no aplicativo do Entra ID',
      calendar: 'Calendars.ReadBasic no aplicativo do Entra ID',
      'aws-alarms': 'cloudwatch:DescribeAlarms na AWS',
      'aws-cost': 'ce:GetCostAndUsage na AWS',
      'datadog-monitors': 'monitors_read no token do Datadog',
      'datadog-logs': 'logs_read_data no token do Datadog',
      copilot: 'a licença do Copilot',
      bedrock: 'uma entrada na AWS que valha (perfil, chaves ou login no navegador)',
      updater: 'acesso ao repositório das versões (ATUALIZACOES_TOKEN)',
      database: 'SELECT nas tabelas do banco',
    },
  },

  /* ------------------------------------------------------------- o ensaio */
  rehearsal: {
    title: 'Modo ensaio',
    explain:
      'Com a chave ligada, o Maestro mostra o que faria naquele serviço, sem fazer. Ligue uma de cada vez quando confiar. A leitura continua normal.',
    target: {
      azure: 'Azure DevOps: cards, comentários, PRs, pipelines e wiki',
      git: 'Repositórios: enviar branches (git push)',
      teams: 'Teams: posts no grupo e planilha no OneDrive',
      calendar: 'Calendário: blocos de foco',
    } satisfies Record<RehearsalTarget, string>,
    on: 'Ensaiando',
    off: 'Valendo',
    switchLabel: (name: string) => `Ensaiar ${name}`,
    banner: (count: number) => `Ensaio ligado em ${plural(count, 'serviço', 'serviços')}: o que seria escrito lá fora fica só aqui.`,
    heldTitle: 'O que o ensaio segurou',
    heldEmpty: 'Nada ainda. Quando algo for segurado, aparece aqui com o que iria junto.',
    clear: 'Limpar a lista',
    times: (count: number) => (count > 1 ? `${count} vezes` : ''),
    /** O começo de toda frase do ensaio: é por ele que a tela reconhece um pedido segurado. */
    mark: 'Modo ensaio: nada foi enviado.',
    /** O que a tela mostra quando um botão esbarra no ensaio. */
    stopped: (what: string) => `Modo ensaio: nada foi enviado. O Maestro faria: ${what}.`,
    alertTitle: (what: string) => `Ensaio: ${what}`,
    alertBody: 'Nada foi enviado. Veja o que iria junto em Ajustes › Conexões › Pôr à prova.',
  },

  /* ----------------------------------------------- o que já rodou de verdade */
  use: {
    title: 'O que já rodou de verdade',
    explain: 'Só neste computador. Use como roteiro de teste: o que nunca rodou ainda não foi provado no seu ambiente.',
    filter: { all: 'Tudo', never: 'Nunca usadas', failed: 'Falharam', ok: 'Funcionaram' },
    status: { never: 'Nunca usada', ok: 'Funcionou', failed: 'Falhou da última vez', rehearsed: 'Só ensaiada' },
    last: (when: string) => `Última vez ${when}`,
    firstOk: (when: string) => `Primeira vez que deu certo: ${when}`,
    counts: (ok: number, failed: number, never: number) =>
      `${plural(ok, 'funcionou', 'funcionaram')} · ${plural(failed, 'falhou', 'falharam')} · ${plural(never, 'nunca usada', 'nunca usadas')}`,
    writes: 'escreve lá fora',
    empty: 'Nenhuma função neste filtro.',
    feature: {
      'azure-read-cards': 'Ler os seus cards e os do time',
      'azure-create-card': 'Criar card',
      'azure-change-card': 'Mudar o card (estado, horas, onde parei)',
      'azure-comment': 'Comentar no card',
      'azure-attach': 'Anexar o roteiro de teste no card',
      'azure-wiki-read': 'Ler a wiki',
      'azure-wiki-write': 'Publicar na wiki',
      'azure-read-prs': 'Ler pull requests e branches',
      'azure-pr': 'Abrir e completar pull request',
      'azure-pr-comment': 'Comentar no pull request',
      'azure-pr-vote': 'Votar em pull request',
      'azure-read-pipelines': 'Ler pipelines e execuções',
      'azure-run-pipeline': 'Rodar pipeline (e ambiente por PR)',
      'azure-scheduler': 'Subida agendada (agendador)',
      'azure-approval-notice': 'Aviso de homologação',
      'git-push': 'Enviar branch (correção, Subida, hotfix)',
      'teams-read': 'Ler as conversas (pedidos)',
      'teams-approval-read': 'Ler respostas e planilha da homologação',
      'teams-post': 'Postar no grupo de homologação',
      'teams-file': 'Guardar a planilha no OneDrive',
      'calendar-read': 'Ler as reuniões',
      'calendar-block': 'Marcar bloco de foco no calendário',
      'aws-alarms': 'Ler os alarmes do CloudWatch',
      'aws-logs': 'Ler os erros nos logs do CloudWatch',
      'aws-cost': 'Ler o custo da AWS (Cost Explorer)',
      'datadog-monitors': 'Ler os monitores do Datadog',
      'datadog-logs': 'Ler os erros nos logs do Datadog',
      'db-test': 'Testar a entrada no banco',
      'db-query': 'Consultar o banco (agentes e análise)',
      'db-dbeaver': 'Trazer as conexões do DBeaver',
      copilot: 'Usar a IA pelo GitHub Copilot',
      bedrock: 'Entrar na AWS (voz do Polly, produção, custos)',
      updater: 'Procurar e baixar versão nova',
      libraries: 'Conferir as bibliotecas (npm, NuGet, OSV)',
    } satisfies Record<RealFeatureId, string>,
  },

  /* ------------------------------------------------ o que o ensaio descreve */
  write: {
    createCard: (type: string, project: string, title: string) => `criar ${type ? `um card ${type}` : 'um card'} em ${project}: "${title}"`,
    changeCard: (id: number) => `mudar o card #${id}`,
    comment: (id: number) => `comentar no card #${id}`,
    deleteComment: (id: number) => `apagar um comentário do card #${id}`,
    attach: (id: number, name: string) => `anexar ${name} no card #${id}`,
    wiki: (path: string) => `publicar a página ${path} na wiki`,
    pr: (source: string, target: string, repository: string) => `abrir um pull request de ${source} para ${target} em ${repository}`,
    prAuto: (id: number, on: boolean) => (on ? `ligar o "completar sozinho" do PR #${id}` : `desligar o "completar sozinho" do PR #${id}`),
    prAbandon: (id: number) => `abandonar o PR #${id}`,
    prComment: (id: number) => `comentar no PR #${id}`,
    prVote: (id: number, vote: string) => `votar "${vote}" no PR #${id}`,
    vote: { 10: 'Aprovado', 5: 'Aprovado com sugestões', 0: 'Sem voto', '-5': 'Esperando o autor', '-10': 'Rejeitado' } as Record<string, string>,
    runPipeline: (id: number, branch: string) => `rodar a pipeline ${id} na branch ${branch}`,
    scheduler: (project: string) => `preparar o agendador de Subidas em ${project}`,
    queueScheduler: (minutes: number) => `agendar a Subida para daqui a ${minutes} minutos`,
    cancelRun: (id: number) => `cancelar a execução ${id}`,
    homologNotice: (start: string, end: string) => `marcar aviso de homologação de ${start} a ${end}`,
    endHomologNotice: (id: number) => `encerrar o aviso de homologação (card #${id})`,
    push: (branch: string) => `enviar a branch ${branch}`,
    teamsPost: (group: string) => `postar no grupo ${group}`,
    teamsFile: (name: string) => `guardar ${name} no seu OneDrive e compartilhar com a empresa`,
    calendarBlock: (subject: string) => `marcar "${subject}" no calendário`,
    calendarEnd: 'encerrar o bloco de foco no calendário',
    other: (what: string) => what,
    field: (name: string, value: string) => `${name}: ${value}`,
    text: (value: string) => `Texto: ${value}`,
    file: (name: string) => `Arquivo: ${name}`,
    reviewers: (names: string) => `Revisores: ${names}`,
    skipped: (stages: string) => `Pulando: ${stages}`,
    parameters: (list: string) => `Parâmetros: ${list}`,
  },

  diagnostics: {
    button: 'Gerar diagnóstico de todas as conexões',
    explain: 'Uma pasta com o que cada serviço respondeu (Azure, Teams, AWS, Datadog, bancos, IA e atualização), sem senha nem token, com os nomes trocados por x e 9. Mande para quem for ajudar.',
    done: 'Diagnóstico gravado. A pasta abriu no seu computador.',
  },
};
