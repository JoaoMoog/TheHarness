/**
 * As palavras da produção (`t.warRoom`, `t.hotfix`, `t.dbRevert`, `t.awsCost`):
 * a sala de guerra do incidente, o relatório pós-incidente, o hotfix guiado,
 * o script de banco com volta e o custo da AWS por sistema. Mesmas regras da
 * casa: frases curtas, botões dizem o que acontece.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/** "11/12 às 22:40", no horário deste computador. */
const when = (iso: string): string =>
  new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)).replace(',', ' às');
/** "22:40". */
const hour = (iso: string): string => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** "35 min", "2 h 10 min", "3 dias". */
export const duration = (minutes: number): string => {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m > 0 ? `${h} h ${m} min` : `${h} h`;
  }
  return `${Math.round(minutes / 1440)} dias`;
};

const SOURCE = { cloudwatch: 'CloudWatch', datadog: 'Datadog' } as const;
const CONFIDENCE = { high: 'quase certo', medium: 'provável', low: 'pouca pista' } as const;
const ROLLBACK = { preparing: 'preparando', 'pr-open': 'pull request aberto', 'pipeline-running': 'pipeline rodando', done: 'concluída', failed: 'falhou' } as const;

export const warRoomTexts = {
  title: 'Sala de guerra',
  alarmTitle: 'O alarme',
  screenTitle: (alarm: string) => `Incidente: ${alarm}`,
  back: 'Voltar para o Dashboard',
  open: 'Abrir a sala de guerra',
  openNamed: (alarm: string) => `Abrir a sala de guerra de ${alarm}`,
  goTo: 'Sala de guerra',
  opened: (alarm: string) => `Sala de guerra aberta para ${alarm}.`,
  notFound: 'Este incidente não existe mais. Os erros em produção mais velhos saem da lista com o tempo.',
  state: { open: 'Aberto', closed: 'Fechado' },
  inAlarm: (minutes: number) => `Em alarme há ${duration(minutes)}`,
  lasted: (minutes: number) => `Durou ${duration(minutes)}`,
  hint: 'Tudo do incidente num lugar só: o que aconteceu, o que cada um fez, a mensagem para o time e, no fim, o relatório.',
  actions: {
    title: 'O que fazer agora',
    rollback: (release: string) => `Reverter ${release}`,
    rollbackHint: 'Abre o pull request que desfaz a Subida suspeita e roda a pipeline de produção quando ele entrar.',
    rollbackConfirm: (release: string) => `Reverter ${release} agora? O Maestro abre um pull request que desfaz o que ela levou e, quando ele entrar, roda a pipeline de produção.`,
    rollbackStarted: (release: string) => `Reversão de ${release} começou.`,
    rollingBack: (status: keyof typeof ROLLBACK) => `Reversão: ${ROLLBACK[status]}`,
    hotfix: 'Começar hotfix',
    hotfixHint: 'Branch a partir de produção, correção, Subida fora da data e a volta para a dev, passo a passo.',
    openHotfix: 'Ver o hotfix',
    openTask: 'Abrir a tarefa de bug',
    makeCard: 'Criar o card de bug',
    close: 'Fechar o incidente',
    closeHint: 'Quando produção estiver bem de novo. O Maestro escreve o relatório pós-incidente.',
    noRelease: 'Sem Subida suspeita para reverter.',
  },
  timeline: {
    title: 'Linha do tempo',
    hint: 'Montada sozinha: o alarme, a Subida suspeita e o que cada um fez no Maestro. Suas anotações entram aqui também.',
    empty: 'Nada ainda.',
    fired: (alarm: string, source: keyof typeof SOURCE, reason?: string) => `O alarme ${alarm} (${SOURCE[source]}) disparou${reason ? `: ${reason.slice(0, 160)}` : '.'}`,
    releaseLive: (release: string, commit?: string) => `${release} entrou no ar${commit ? ` (commit mais suspeito: ${commit})` : ''}.`,
    detected: 'O Maestro viu o alarme.',
    opened: 'Sala de guerra aberta.',
    rollback: (release: string, status: keyof typeof ROLLBACK) => `Reversão de ${release}: ${ROLLBACK[status]}.`,
    hotfixStarted: (release: string, reason: string) => `Hotfix ${release} subindo fora da data. Motivo: ${reason}`,
    hotfixLive: (release: string) => `Hotfix ${release} no ar.`,
    audit: (what: string, status: string) => `Produção: ${what} (${status}).`,
    update: 'Mensagem de status enviada ao time.',
    cleared: 'O alarme voltou ao normal.',
    closed: 'Incidente fechado.',
    kind: {
      fired: 'Alarme',
      'release-live': 'Subida',
      detected: 'Maestro',
      opened: 'Maestro',
      task: 'Tarefa',
      note: 'Anotação',
      update: 'Status',
      rollback: 'Reversão',
      hotfix: 'Hotfix',
      audit: 'Produção',
      cleared: 'Alarme',
      closed: 'Maestro',
    },
    by: (who: string) => `por ${who}`,
    page: 'Linha do tempo',
  },
  note: {
    label: 'Anotar na linha do tempo',
    placeholder: 'O que você viu ou fez. Ex.: "reiniciei o serviço de boletos, erros caíram"',
    add: 'Anotar',
    added: 'Anotado na linha do tempo.',
    tooLong: (max: number) => `No máximo ${max} caracteres.`,
  },
  status: {
    title: 'Mensagem para o time',
    hint: 'Pronta para colar no Teams. O Maestro lembra de mandar de tempos em tempos (INCIDENTE_STATUS_MIN).',
    copy: 'Copiar e marcar como enviada',
    copied: 'Mensagem copiada. Cole no canal do time.',
    due: 'Hora de mandar a atualização para o time.',
    nextAt: (iso: string) => `Próxima às ${hour(iso)}`,
    sentAt: (iso: string) => `Última enviada às ${hour(iso)}`,
    never: 'Nenhuma enviada ainda.',
    heading: (alarm: string, system?: string) => `[Incidente em produção] ${alarm}${system ? ` (${system})` : ''}`,
    since: (iso: string, minutes: number) => `Desde ${hour(iso)}, há ${duration(minutes)}.`,
    situation: {
      investigating: 'Situação: investigando a causa.',
      'rolling-back': 'Situação: revertendo a Subida suspeita.',
      hotfix: 'Situação: hotfix em andamento.',
      watching: 'Situação: o alarme voltou ao normal; seguimos de olho.',
      closed: 'Situação: resolvido.',
    },
    cause: (release: string, commit?: string) => `Provável causa: ${release}${commit ? `, commit ${commit}` : ''}.`,
    noCause: 'Causa ainda não identificada.',
    doing: (text: string) => `Último passo: ${text}`,
    next: (iso: string) => `Próxima atualização às ${hour(iso)}.`,
    closed: 'Este é o último aviso: o relatório sai em seguida.',
    alertTitle: (alarm: string) => `Atualize o time sobre ${alarm}`,
    alertBody: 'Já passou o tempo da próxima mensagem de status. Ela está pronta na sala de guerra.',
  },
  close: {
    title: 'Fechar o incidente',
    impactLabel: 'O que quem usa sentiu (opcional)',
    impactPlaceholder: 'Ex.: "boletos não abriam para cerca de 300 clientes por 40 minutos"',
    hint: 'A IA escreve o relatório com o que aconteceu, o impacto, a causa e o que fazer para não repetir. Sem IA, sai o das regras, para você completar.',
    confirm: 'Fechar e escrever o relatório',
    cancel: 'Cancelar',
    done: 'Incidente fechado. O relatório está na sala de guerra.',
    stillFiring: 'O alarme ainda está disparando. Pode fechar mesmo assim, se já está resolvido.',
  },
  facts: {
    alarm: (alarm: string, source: keyof typeof SOURCE, system?: string) => `Alarme: ${alarm} (${SOURCE[source]})${system ? `, sistema ${system}` : ''}.`,
    window: (since: string, end?: string) => (end ? `Em alarme de ${when(since)} até ${when(end)}.` : `Em alarme desde ${when(since)}.`),
    reason: (reason: string) => `Motivo do alarme: ${reason.slice(0, 300)}`,
    errors: (count: number, groups: string[]) => `${count} erros nos logs (${groups.join(', ')}).`,
    sample: (line: string) => `Um dos erros: ${line}`,
    cause: (release: string, commit: string | undefined, confidence: keyof typeof CONFIDENCE) => `Provável causa: ${release}${commit ? `, commit ${commit}` : ''} (${CONFIDENCE[confidence]}).`,
    noCause: 'O Maestro não achou uma Subida suspeita.',
    impact: (text: string) => `Impacto, nas palavras do time: ${text}`,
    event: (at: string, text: string) => `${when(at)}: ${text}`,
  },
  report: {
    title: 'Relatório pós-incidente',
    hint: 'Escrito quando o incidente fechou. Confira, copie e crie os cards de ação.',
    writing: 'Escrevendo o relatório...',
    byAi: 'Escrito pela IA',
    byRules: 'Escrito pelas regras (sem IA)',
    summaryTitle: 'O que aconteceu',
    impactTitle: 'Impacto',
    causeTitle: 'Causa',
    timelineTitle: 'Linha do tempo',
    lessonsTitle: 'O que aprendemos',
    actionsTitle: 'O que fazer para não repetir',
    noActions: 'Nenhuma ação sugerida.',
    copy: 'Copiar o relatório',
    copied: 'Relatório copiado.',
    makeCards: (count: number) => plural(count, 'Criar o card de ação no Azure', `Criar os ${count} cards de ação no Azure`),
    makingCards: 'Criando os cards...',
    madeCards: (count: number) => plural(count, '1 card de ação criado.', `${count} cards de ação criados.`),
    cardMade: 'Card criado',
    openCard: 'Abrir',
    textTitle: (alarm: string) => `Relatório pós-incidente: ${alarm}`,
    timelineLine: (at: string, text: string, by?: string) => `${when(at)} ${text}${by ? ` (${by})` : ''}`,
    summary: (alarm: string, since: string, minutes: number) => `O alarme ${alarm} disparou em ${when(since)} e ficou ${duration(minutes)} em alarme.`,
    noImpact: 'Não informado. Complete com o que quem usa sentiu.',
    cause: (release: string, commit?: string) => `Provável causa: ${release}${commit ? `, commit ${commit}` : ''}.`,
    noCause: 'O Maestro não achou uma causa. Complete com o que o time descobriu.',
    actionTest: (subject: string) => `Escrever um teste que pegue o erro de "${subject.slice(0, 80)}" antes de subir`,
    actionTestWhy: 'o erro passou pela homologação',
    actionAlarm: (alarm: string) => `Revisar o alarme ${alarm}: ele avisou a tempo?`,
    actionAlarmWhy: 'avisar antes de quem usa perceber',
    cardSummary: (alarm: string, why?: string) => `Ação do relatório pós-incidente de ${alarm}.${why ? ` Por quê: ${why}.` : ''}`,
    history: (alarm: string) => `Criada pelo relatório pós-incidente de ${alarm}.`,
  },
  problem: {
    notOpen: 'Abra a sala de guerra antes.',
    closed: 'Este incidente já foi fechado.',
  },
};

export const hotfixTexts = {
  title: 'Hotfix',
  hint: 'O caminho para corrigir produção com pressa, sem esquecer nenhum passo.',
  start: 'Começar hotfix',
  startHint: 'A branch sai de produção, não da dev. A Subida vai fora da data, com o motivo registrado.',
  started: (branch: string) => `Branch ${branch} criada a partir de produção.`,
  startedShort: 'Hotfix começado: a branch saiu de produção.',
  steps: {
    branch: 'Branch a partir de produção',
    fix: 'Correção',
    ship: 'Subir agora, fora da data',
    back: 'Levar para a dev',
  },
  stepHint: {
    branch: (branches: string) => `Criada: ${branches}.`,
    fix: 'Corrija no editor (e envie) ou chame o agente de bug: ele trabalha na mesma branch.',
    ship: 'Abre o pull request para produção, que entra sozinho, e roda a pipeline. Fica registrado como exceção.',
    shipping: (status: string) => `Subindo: ${status}.`,
    live: 'No ar em produção.',
    back: 'Pull request da branch do hotfix para a dev, para a correção não sumir na próxima Subida.',
    backDone: 'Pull request aberto para a dev.',
  },
  openEditor: 'Abrir no editor',
  callAgent: 'Chamar o agente de bug',
  agentStarted: 'O agente de bug começou na branch do hotfix.',
  reasonLabel: 'Por que subir agora (fica registrado)',
  reasonPlaceholder: 'Ex.: "boleto não abre para nenhum cliente desde 10h"',
  ship: 'Subir agora',
  shipping: 'Subindo...',
  shipped: 'Pull request para produção aberto. O Maestro acompanha até o fim.',
  needReason: 'Escreva o motivo: ele fica registrado como exceção.',
  openRelease: 'Ver a Subida',
  bringBack: 'Levar para a dev agora',
  broughtBack: 'Pull request para a dev aberto.',
  done: 'Hotfix concluído: em produção e a caminho da dev.',
  failed: (problem?: string) => `A Subida do hotfix não foi até o fim${problem ? `: ${problem}` : '.'}`,
  noProd: (names: string) => `Não achei a branch de produção de: ${names}. Confira em Sistemas › Branches e testes por repositório.`,
  noRepositories: 'Esta tarefa não tem repositórios. Escolha o sistema dela antes.',
  freezeRule: 'Hotfix fora da data',
  prTitle: (title: string) => `Hotfix: ${title}`,
  prDescription: (title: string, reason: string, incident?: string) =>
    [`Hotfix fora da data, aberto pelo Maestro.`, '', `Tarefa: ${title}`, `Motivo: ${reason}`, ...(incident ? [`Incidente: ${incident}`] : []), '', 'Depois de entrar em produção, o Maestro abre o pull request desta branch para a dev.'].join('\n'),
  backTitle: (title: string) => `Hotfix de volta para a dev: ${title}`,
  backDescription: (release: string) => `Leva para a dev a correção que subiu direto para produção em ${release}, para ela não sumir na próxima Subida.`,
  history: {
    started: (branches: string) => `Hotfix começado: ${branches} a partir de produção.`,
    shipped: (release: string, reason: string) => `Hotfix subindo fora da data (${release}). Motivo: ${reason}`,
    back: (repository: string, id: number) => `Hotfix levado para a dev: pull request !${id} em ${repository}.`,
    backFailed: (repository: string) => `Não deu para abrir o pull request do hotfix para a dev em ${repository}.`,
  },
  release: 'hotfix',
  badge: 'Hotfix',
};

export const dbRevertTexts = {
  title: 'Volta do banco',
  hint: 'Cada script de banco precisa do script que o desfaz, para o rollback voltar o banco junto com o código.',
  required: 'Exigido (BANCO_VOLTA): o pull request só entra quando todos tiverem volta.',
  warnOnly: 'Só aviso (BANCO_VOLTA em "avisar").',
  coverage: {
    pair: (undo: string) => `Volta no repositório: ${undo}`,
    framework: 'Volta pela ferramenta (o Down() da migração)',
    given: (by: 'ai' | 'person') => (by === 'ai' ? 'Volta sugerida pela IA, conferida por você' : 'Volta escrita por você'),
    missing: 'Falta o script que desfaz',
  },
  missingCount: (count: number) => plural(count, 'Falta a volta de 1 script de banco', `Falta a volta de ${count} scripts de banco`),
  allCovered: 'Todos os scripts de banco têm volta.',
  holding: (count: number) => plural(count, 'O pull request espera: falta a volta de 1 script de banco.', `O pull request espera: falta a volta de ${count} scripts de banco.`),
  write: 'Escrever a volta',
  edit: 'Editar',
  suggest: 'Pedir à IA',
  suggesting: 'A IA está escrevendo...',
  suggested: 'A IA sugeriu a volta. Confira antes de salvar.',
  noAi: 'Sem IA conectada (ou o sistema não permite): escreva a volta à mão.',
  label: (path: string) => `Script que desfaz ${path}`,
  placeholder: 'Ex.: DROP INDEX ix_boletos_vencimento;',
  save: 'Salvar a volta',
  saved: 'Volta salva. Ela entra no rollback.',
  remove: 'Tirar',
  removed: 'Volta tirada. O script voltou a ficar sem volta.',
  cancel: 'Cancelar',
  aiNote: (note: string) => `Atenção, pela IA: ${note}`,
  tooLong: (max: number) => `No máximo ${max} caracteres.`,
  released: 'Todos com volta: o pull request vai entrar sozinho.',
  rollback: {
    title: 'O banco também volta',
    hint: 'Rode estes scripts no banco de produção, nesta ordem, junto com a reversão. O Maestro não tem acesso ao banco.',
    framework: (path: string) => `${path}: volte pela ferramenta de migração (ex.: dotnet ef database update <migração anterior>).`,
    undo: (path: string, undo: string) => `${path}: rode ${undo}`,
    script: (path: string) => `${path}: rode o script abaixo`,
    copy: 'Copiar os scripts',
    copied: 'Scripts copiados.',
    done: 'Rodei os scripts de volta',
    doneAt: (iso: string) => `Rodados em ${when(iso)}.`,
    prSection: 'Banco: rode também os scripts que desfazem os da Subida, nesta ordem:',
  },
};

export const awsCostTexts = {
  title: 'Custo da AWS',
  hint: 'Quanto a AWS custou na última semana, pelo Cost Explorer, e o que ficou mais caro logo depois de uma Subida. O detalhe por sistema fica em Custos.',
  needsTag: 'Defina a tag de custo dos sistemas em Ajustes › Avançado (AWS_CUSTO_TAG) para ver o custo da AWS por sistema.',
  needsAws: 'Conecte a AWS com chaves de acesso ou um perfil para ler o Cost Explorer.',
  reading: 'Lendo o Cost Explorer...',
  refresh: 'Ler agora',
  refreshed: 'Custo da AWS atualizado.',
  readAt: (iso: string) => `Lido em ${when(iso)}`,
  week: 'Últimos 7 dias',
  change: (percent: number) => `${percent > 0 ? '+' : ''}${percent}% na semana`,
  noTag: 'Sem a tag',
  unknownSystem: 'sem sistema',
  money: (value: number, unit: string) => `${unit === 'USD' ? 'US$' : unit} ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
  perDay: (value: number, unit: string) => `${awsCostMoney(value, unit)}/dia`,
  jumpsTitle: 'Subiu depois de uma Subida',
  jump: (name: string, percent: number, day: string) => `${name} +${percent}% desde ${weekday(day)}`,
  jumpDetail: (release: string, before: string, after: string) => `Depois de ${release}: de ${before} para ${after} por dia.`,
  empty: 'O Cost Explorer não trouxe custo com essa tag nos últimos dias.',
  problem: (said: string) => `O Cost Explorer não respondeu: ${said}`,
  estimated: 'Os últimos dias ainda são estimativa da AWS.',
  chart: (name: string) => `Custo por dia de ${name}, últimos 14 dias`,
  alertTitle: (name: string, percent: number) => `${name}: custo da AWS +${percent}%`,
  alertBody: (release: string, day: string) => `Subiu depois de ${release} (${weekday(day)}). Vale olhar o que mudou.`,
  costNote: 'Cada leitura do Cost Explorer custa US$ 0,01; o Maestro lê no máximo a cada 6 horas.',
  page: 'Custo da AWS',
  seeInCosts: 'Por sistema, em Custos',
  weekTitle: 'Custo da AWS por sistema, na última semana',
};

function awsCostMoney(value: number, unit: string): string {
  return awsCostTexts.money(value, unit);
}

/** "terça", "ontem" não: o Cost Explorer conta em dias UTC, então o nome do dia basta. */
function weekday(day: string): string {
  return new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`)).replace('-feira', '');
}
