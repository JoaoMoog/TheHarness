import type { Likelihood, PremortemSignal } from '../domain/delivery/premortem';
import type { TimeMark } from '../domain/control/time-machine';
import type { ReleaseStatus } from '../domain/delivery/model';

/**
 * As palavras de "IA que pensa antes" e "Ver o tempo" (15/12, ideias 4 a 8):
 * a especificação antes do código, o pré-mortem da Subida, os arquivos quentes,
 * a máquina do tempo da Sala e o "quando fica pronto".
 */

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const shortDay = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

const specTexts = {
  title: 'Especificação antes do código',
  intro: 'Antes de o agente mexer no código, confira o plano. Ele segue o que você aprovar e para se precisar sair disso.',
  writing: 'Escrevendo a especificação pelo card…',
  byRules: 'Feita pelas regras (sem a IA): complete o que faltar antes de aprovar.',
  byAi: (model?: string) => (model ? `Escrita pelo Copilot (${model.split('#')[0]}). Mude o que quiser.` : 'Escrita pelo Copilot. Mude o que quiser.'),
  aiUnreadable: 'A IA respondeu fora do formato; a folha saiu pelas regras.',
  aiFailed: 'A IA não respondeu; a folha saiu pelas regras.',
  sections: {
    changes: 'O que muda',
    keeps: 'O que não muda',
    done: 'Pronto quando',
    files: 'Arquivos que vai tocar',
    steps: 'Plano',
  },
  placeholders: {
    changes: 'Escreva mais uma mudança…',
    keeps: 'Escreva algo que não pode mudar…',
    done: 'Escreva mais um critério…',
    files: 'repositório:caminho/do/arquivo',
    steps: 'Escreva mais um passo…',
  },
  add: 'Adicionar',
  remove: (item: string) => `Tirar "${item}"`,
  empty: 'Nada aqui ainda.',
  approveAndStart: 'Aprovar e começar',
  approve: 'Aprovar',
  againLabel: 'O que mudar na próxima versão?',
  againPlaceholder: 'Ex.: não mexa no PDF, só na regra do juros',
  again: 'Pedir outra versão',
  skip: 'Começar sem especificação',
  close: 'Fechar',
  approved: (at: string) => `Aprovada em ${at}`,
  approvedShort: 'Especificação aprovada',
  open: 'Ver especificação',
  write: 'Escrever especificação',
  edited: 'Você mudou a folha: aprove de novo para o agente seguir esta versão.',
  toCard: 'Comentar no card',
  toCardAsked: 'Pedido em "Para aprovar": o comentário só vai para o card quando você aprovar.',
  noCard: 'A tarefa não tem card no Azure: dá para copiar a folha.',
  copy: 'Copiar',
  copied: 'Especificação copiada.',
  started: 'Especificação aprovada. O agente começou.',
  prHeading: 'Especificação aprovada antes do código',
  cardHeading: 'Especificação aprovada no Maestro',
  labels: { changes: 'O que muda', keeps: 'O que não muda', done: 'Pronto quando', files: 'Arquivos', steps: 'Plano' },
  criteriaNote: (n: number) => `${plural(n, 'critério vira', 'critérios viram')} teste na aba Agentes e qualidade.`,
  promised: {
    title: 'Prometido × feito',
    kept: (n: number, total: number) => `${n} de ${plural(total, 'arquivo prometido', 'arquivos prometidos')} mudaram`,
    missing: 'Prometidos e não tocados',
    extra: 'Tocados fora da especificação',
    noExtra: 'Nenhum arquivo fora do combinado.',
    done: 'Confira os critérios de pronto',
  },
  history: {
    approved: (n: number) => `Especificação aprovada (${plural(n, 'critério', 'critérios')} de pronto).`,
  },
};

const signalText = (signal: PremortemSignal): string => {
  switch (signal.kind) {
    case 'errors':
      return signal.service ? `Erros de ${signal.service} acima de ${signal.above}/h` : `Erros nos logs acima de ${signal.above}/h`;
    case 'monitor':
      return `Monitor de ${signal.service} em alerta`;
    case 'alarm':
      return 'Alarme da AWS disparou';
    case 'slow':
      return `Não ficou no ar em ${signal.minutes} min`;
    case 'pipeline':
      return 'Pipeline de produção falhou';
  }
};

const premortemTexts = {
  title: 'Pré-mortem',
  question: 'Se der errado amanhã, provavelmente será por:',
  intro: 'Antes de agendar, o Maestro imagina que deu errado e diz como perceber cedo.',
  thinking: 'Imaginando o que pode dar errado…',
  failed: 'Não deu para fazer o pré-mortem agora. A Subida pode ser agendada mesmo assim.',
  byRules: 'Pelas regras (sem a IA), pelo que muda e pelo passado do sistema.',
  likelihood: { high: 'mais provável', medium: 'médio', low: 'menos provável' } satisfies Record<Likelihood, string>,
  signal: signalText,
  how: 'Como perceber',
  plan: 'Plano',
  watch: 'Vigiar esses sinais',
  watchHint: 'Na primeira hora depois de subir, o Maestro confere os sinais e avisa se algum disparar.',
  watching: 'Vigiando os sinais do pré-mortem',
  watched: (n: number) => `${plural(n, 'sinal vigiado', 'sinais vigiados')} na primeira hora`,
  tripped: (at: string) => `disparou às ${at}`,
  calm: 'nenhum disparou',
  trippedCount: (n: number) => (n === 1 ? '1 disparou' : `${n} dispararam`),
  inWar: 'O pré-mortem da Subida que provavelmente causou',
  rules: {
    database: { title: 'Script de banco lento ou com erro', how: (minutes: number) => `A Subida passa de ${minutes} minutos sem ficar no ar.`, plan: 'Rodar o script de volta (Subida › Banco) e subir de novo fora do horário.' },
    config: { title: 'Configuração faltando em produção', how: 'A pipeline de produção falha logo no começo.', plan: 'Conferir as variáveis do ambiente e rodar a pipeline de novo.' },
    hot: { title: (file: string) => `Bug volta em ${file}`, how: (service?: string) => (service ? `Erros de ${service} acima de 20 por hora.` : 'Erros nos logs acima de 20 por hora.'), plan: 'Reverter a Subida e abrir a sala de guerra.' },
    incident: { title: (alarm: string) => `O erro "${alarm}" volta`, how: (service: string) => `Monitor de ${service} em alerta.`, plan: 'Abrir a sala de guerra e comparar com o incidente anterior.' },
    returned: { title: (bug: string) => `Volta o bug "${bug.length > 40 ? `${bug.slice(0, 39)}…` : bug}"`, how: 'Erros nos logs acima de 20 por hora.', plan: 'Reverter a Subida e reabrir o card do bug.' },
    big: { title: 'Mudança grande demais para conferir', how: (alarms: boolean) => (alarms ? 'Um alarme da AWS dispara depois de subir.' : 'Erros nos logs acima de 20 por hora.'), plan: 'Reverter a Subida e dividir em entregas menores.' },
    pipeline: { title: 'Pipeline de produção falha', how: 'A pipeline de produção fica vermelha.', plan: 'Ler o log com "Explica pra mim" e corrigir antes de tentar de novo.' },
  },
  trip: {
    title: (risk: string) => `Sinal do pré-mortem: ${risk}`,
    body: (how: string, plan: string, release: string) => `${release}: ${how} Plano: ${plan}`,
  },
};

const hotspotsTexts = {
  title: 'Arquivos que mais quebram',
  short: 'Onde dói',
  system: 'Sistema',
  intro: (days: number) => `Pelo Git dos últimos ${days} dias: quanto cada arquivo mudou, quantas vezes foi correção de bug e quem mais mexeu. Conta feita neste computador, sem IA.`,
  open: 'Ver onde dói',
  reading: 'Lendo o histórico do Git…',
  readAgain: 'Ler de novo',
  readAt: (when: string) => `Lido ${when}`,
  none: 'Nenhum arquivo mudou mais de uma vez no período.',
  noRepos: 'Nenhum repositório deste sistema está clonado neste computador.',
  problem: (what: string) => `Não deu para ler: ${what}`,
  changes: (n: number) => plural(n, 'mudança', 'mudanças'),
  fixes: (n: number, days: number) => `${plural(n, 'bug', 'bugs')} em ${days} dias`,
  who: 'Quem conhece',
  share: (name: string, share: number) => `${name} ${share}%`,
  legend: { cold: 'muda pouco', hot: 'muda e quebra mais' },
  taskNotice: (fixes: number, days: number) => `teve ${plural(fixes, 'bug', 'bugs')} em ${days} dias.`,
  taskWho: 'Quem mais mexeu:',
  ask: (name: string) => `Pedir revisão de ${name.split(' ')[0]}`,
  asked: (name: string) => `${name.split(' ')[0]} vai como revisor`,
  askedHint: 'Entra primeiro como revisor quando o pull request abrir (se for um dos revisores do repositório). Nada é enviado agora.',
  undo: 'Desfazer',
  page: (from: number, to: number, total: number) => `${from}–${to} de ${total}`,
  history: {
    wanted: (name: string) => `${name} vai como revisor quando o pull request abrir (conhece os arquivos quentes).`,
    dropped: (name: string) => `${name} não vai mais como revisor pedido.`,
  },
};

const markWhat: Record<TimeMark['what'], string> = {
  live: 'ficou no ar',
  'release-failed': 'deu problema',
  'release-started': 'começou',
  'errors-started': 'começou a dar erro',
  alarm: 'entrou em alerta',
  'pipeline-failed': 'falhou',
  'pipeline-fixed': 'voltou a passar',
  'task-moved': 'mudou de etapa',
};

const timeMachineTexts = {
  title: 'Máquina do tempo',
  open: 'Ver como estava o Dashboard',
  short: 'Máquina do tempo',
  intro: 'Arraste a régua para ver o Dashboard como estava. Só leitura: nada é refeito.',
  loading: 'Abrindo o passado…',
  seeing: (when: string) => `Você está vendo ${when}`,
  now: 'Voltar para agora',
  day: 'Dia',
  previousDay: 'Dia anterior',
  nextDay: 'Dia seguinte',
  slider: 'Hora do dia',
  empty: 'Ainda não há retratos guardados. O Maestro guarda um a cada poucos minutos, quando algo muda, por 90 dias.',
  nothingYet: 'Nesse horário ainda não havia retrato deste dia.',
  kept: 'Guardado por 90 dias, só neste computador.',
  marks: 'O que aconteceu neste dia',
  noMarks: 'Dia calmo: nada mudou de estado.',
  mark: (mark: TimeMark) => `${mark.name} ${markWhat[mark.what]}`,
  kinds: { release: 'Subida', error: 'Produção', pipeline: 'Pipeline', task: 'Tarefa' } satisfies Record<TimeMark['kind'], string>,
  sections: { pipelines: 'Pipelines', releases: 'Subidas', errors: 'Erros em produção', doing: 'Em andamento', waiting: 'Esperando por você' },
  pipeline: { ok: 'passando', failed: 'falhou', running: 'rodando' },
  release: (status: ReleaseStatus) =>
    status === 'live' ? 'no ar' : status === 'failed' || status === 'pipeline-failed' ? 'com problema' : status === 'scheduled' || status === 'armed' ? 'agendada' : status === 'canceled' ? 'cancelada' : 'subindo',
  errors: (n: number) => `${plural(n, 'erro', 'erros')}/h`,
  alert: 'em alerta',
  none: 'nada',
  allQuiet: 'Tudo calmo',
  waiting: (n: number) => (n === 0 ? 'nada' : plural(n, 'coisa', 'coisas')),
  agents: (n: number) => plural(n, 'agente trabalhando', 'agentes trabalhando'),
  stage: { todo: 'a fazer', doing: 'fazendo', homologation: 'em homologação', ready: 'pronta para subir', done: 'feita' },
};

const forecastTexts = {
  title: 'Quando fica pronto?',
  open: 'Quando fica pronto?',
  loading: 'Lendo os cards e o ritmo do time…',
  chance: (percent: number) => `${percent}% de chance até aqui`,
  summary: (title: string, p85: string, p50: string) => `"${title}": 85% de chance de ficar pronto até ${shortDay(p85)}, 50% até ${shortDay(p50)}.`,
  managerText: (title: string, p50: string, p85: string, p95: string, remaining: number, total: number) =>
    `Previsão de "${title}": faltam ${remaining} de ${total} cards. Com o ritmo real do time nos últimos 2 meses, há 50% de chance de ficar pronto até ${shortDay(p50)}, 85% até ${shortDay(p85)} e 95% até ${shortDay(p95)}. A previsão se atualiza quando entram ou fecham cards.`,
  copy: 'Copiar para o gestor',
  copied: 'Previsão copiada.',
  how: 'Como calculei',
  howText: (runs: number, days: number, closed: number, perDay: string) =>
    `Rodei ${runs.toLocaleString('pt-BR')} simulações neste computador. Em cada uma, sorteei dias úteis dos últimos ${days} dias do time (${plural(closed, 'card fechado', 'cards fechados')}, ${perDay} por dia útil em média) até acabar o que falta. A data de 85% é a que 85% das simulações alcançaram.`,
  weeks: 'Cards fechados por semana (últimas 8)',
  left: (remaining: number, total: number) => `Faltam ${remaining} de ${plural(total, 'card', 'cards')}`,
  done: (n: number) => `${plural(n, 'pronto', 'prontos')}`,
  people: 'Quem tem o que falta',
  nobody: 'Sem ninguém',
  finished: 'Tudo pronto: nenhum card aberto aqui dentro.',
  noPace: 'O time não fechou nenhum card deste tipo nos últimos 2 meses nesta área: sem ritmo, não dá para prever com honestidade.',
  noCards: 'Este card não tem cards dentro dele no Azure.',
  failed: 'Não deu para ler o Azure agora.',
  readAgain: 'Ler de novo',
  readAt: (when: string) => `Lido ${when}`,
  curve: 'Em quantas simulações ficou pronto em cada dia',
  day: shortDay,
};

export const pensarTexts = {
  spec: specTexts,
  premortem: premortemTexts,
  hotspots: hotspotsTexts,
  timeMachine: timeMachineTexts,
  forecast: forecastTexts,
};
