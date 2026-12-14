/**
 * As palavras do "Erro em produção vira card" (`t.incidents`). Mesmas regras
 * da casa: frases curtas, botões dizem o que acontece.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/** "11/12 às 22:40", no horário deste computador. */
const when = (iso: string): string =>
  new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)).replace(',', ' às');

const CONFIDENCE = { high: 'quase certo', medium: 'provável', low: 'pouca pista' } as const;

export const incidentTexts = {
  title: 'Erros em produção',
  hint: 'Quando um alarme do CloudWatch ou um monitor do Datadog dispara, o Maestro escreve o card de bug com os erros dos logs e a provável causa, e chama o agente de bug.',
  empty: 'Nenhum alarme disparou em produção. Quando disparar, ele aparece aqui.',
  off: 'Desligado em Ajustes › Administração (PRODUCAO_ERRO_CARD).',
  noAws: 'Conecte a AWS (login no navegador, chaves de acesso ou um perfil) para o Maestro olhar os alarmes de produção.',
  modeHint: {
    propor: 'Você decide: cada alarme espera o seu clique para virar card.',
    fazer: 'Automático: cada alarme vira card e o agente de bug começa sozinho.',
  },
  since: (iso: string) => `Em alarme desde ${when(iso)}`,
  source: { cloudwatch: 'CloudWatch', datadog: 'Datadog' },
  openSource: { cloudwatch: 'Abrir no CloudWatch', datadog: 'Abrir no Datadog' },
  cleared: (iso: string) => `Voltou ao normal às ${when(iso).split(' às ')[1] ?? ''}`,
  errors: (count: number, more: boolean) => plural(count, '1 erro nos logs', `${count}${more ? '+' : ''} erros nos logs`),
  noErrors: 'sem erros nos logs',
  cause: (release: string) => `Provável causa: ${release}`,
  causeCommit: (sha: string, subject: string) => `commit ${sha.slice(0, 7)}, "${subject}"`,
  noCause: 'Nenhuma Subida nos três dias antes do alarme.',
  status: {
    new: 'Esperando você',
    working: 'Criando o card',
    started: 'Agente de bug trabalhando',
    ignored: 'Deixado de lado',
    failed: 'Não deu',
  },
  make: 'Criar card e chamar o agente',
  /** Na linha curta da Sala: o nome inteiro fica no aria-label (makeNamed). */
  makeShort: 'Criar card',
  errorsShort: (count: number, more: boolean) => plural(count, '1 erro', `${count}${more ? '+' : ''} erros`),
  times: (count: number) => `${count}×`,
  timesLong: (count: number) => `Disparou ${count} vezes`,
  seeAll: (count: number) => `Ver todos (${count})`,
  quiet: 'Nada em alarme agora.',
  seeBefore: (count: number) => plural(count, 'Ver o anterior', `Ver os ${count} anteriores`),
  filter: { active: 'Pedem atenção', all: 'Todos' },
  noneActive: 'Nenhum erro pede atenção agora.',
  openSourceNamed: (source: 'cloudwatch' | 'datadog', alarm: string) => `${source === 'datadog' ? 'Abrir no Datadog' : 'Abrir no CloudWatch'}: ${alarm}`,
  makeNamed: (alarm: string) => `Criar card e chamar o agente: ${alarm}`,
  ignore: 'Não é nada',
  ignoreNamed: (alarm: string) => `Não é nada: ${alarm}`,
  openTask: 'Ver a tarefa',
  seeLogs: 'Ver os erros',
  made: (alarm: string) => `Card de bug de "${alarm}" a caminho, com o agente de bug.`,
  ignored: (alarm: string) => `"${alarm}" deixado de lado.`,
  needsYou: (count: number) => plural(count, '1 erro em produção esperando você', `${count} erros em produção esperando você`),
  problem: {
    'no-system': 'Não deu para saber de qual sistema é. A tarefa foi criada: escolha o sistema nela e crie o card.',
    'no-card': (said: string) => `A tarefa foi criada, mas o card não: ${said}`,
    'no-flow': (said: string) => `O card foi criado, mas o agente de bug não começou: ${said}`,
  },
  history: {
    created: (alarm: string) => `Criada a partir do alarme de produção "${alarm}".`,
    createdDatadog: (alarm: string) => `Criada a partir do monitor do Datadog "${alarm}".`,
  },
  card: {
    title: (alarm: string) => `Erro em produção: ${alarm}`,
    what: (alarm: string, since: string, source: 'cloudwatch' | 'datadog' = 'cloudwatch') =>
      source === 'datadog' ? `O monitor ${alarm} do Datadog entrou em alerta em produção em ${when(since)}.` : `O alarme ${alarm} do CloudWatch disparou em produção em ${when(since)}.`,
    reason: (reason: string, source: 'cloudwatch' | 'datadog' = 'cloudwatch') =>
      source === 'datadog' ? `O que o monitor olha: ${reason}` : `Motivo dado pelo CloudWatch: ${reason}`,
    link: (url: string) => `Ver no Datadog: ${url}`,
    logsTitle: 'Erros nos logs de produção perto do disparo:',
    logGroup: (group: string, count: number, more: boolean) => `- ${group}: ${plural(count, '1 erro', `${count}${more ? '+' : ''} erros`)}`,
    noLogs: 'Nenhum erro encontrado nos grupos de logs de SAUDE_LOGS perto do disparo.',
    noLogsDatadog: 'Nenhum erro encontrado nos logs do Datadog dos serviços do monitor perto do disparo.',
    causeTitle: 'Provável causa:',
    causeRelease: (release: string, liveAt: string) => `- A Subida ${release}, no ar desde ${when(liveAt)}.`,
    causeCommit: (repository: string, sha: string, subject: string, confidence: keyof typeof CONFIDENCE) =>
      `- O commit ${sha.slice(0, 7)} em ${repository}, "${subject}" (${CONFIDENCE[confidence]}).`,
    noCause: 'Provável causa: nenhuma Subida nos três dias antes do alarme. Pode ser dado, carga ou algo de fora.',
    footer: 'Card escrito pelo Maestro a partir do alarme. Confira antes de corrigir.',
    acceptAlarm: (alarm: string) => `O alarme ${alarm} volta ao normal e não dispara de novo com o uso normal.`,
    acceptLogs: (groups: string[]) => `O erro não aparece mais nos logs de ${groups.join(', ')}.`,
    acceptTest: 'Um teste cobre o caso que quebrou.',
  },
};
