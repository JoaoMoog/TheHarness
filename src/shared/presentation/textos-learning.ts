import type { FlowStep } from '../domain/tasks/flow-time';
import type { RemarkSource } from '../domain/review/lessons';

/**
 * As palavras de "Aprender" (`t.learning`): onde o trabalho espera, os bugs
 * que voltaram e as regras que a revisão aprendeu. Mesmas regras da casa:
 * frases curtas, botões dizem o que acontece.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);
const num = (value: number, digits = 1): string => value.toLocaleString('pt-BR', { maximumFractionDigits: digits });
const percent = (share: number): string => `${Math.round(share * 100)}%`;

/** As horas úteis, curtas: "45 min", "3 h", "2,5 dias" (com o tamanho do dia de trabalho). */
export function workTime(hours: number, hoursPerDay = 8): string {
  if (hours < 1) return `${Math.max(5, Math.round((hours * 60) / 5) * 5)} min`;
  if (hours < hoursPerDay) return `${num(hours)} h`;
  const days = hours / hoursPerDay;
  return `${num(days)} ${plural(Math.round(days * 10) / 10, 'dia útil', 'dias úteis')}`;
}

const STEP: Record<FlowStep, string> = {
  queue: 'Na fila (não começou)',
  coding: 'Programando',
  review: 'Esperando revisão do PR',
  fixing: 'Corrigindo o que voltou',
  blocked: 'Esperando outra pessoa',
  pipeline: 'Pipeline rodando',
  homolog: 'Esperando a homologação',
  release: 'Esperando a próxima subida',
  done: 'Feita',
};

/** O que fazer quando a espera maior está nesta etapa. */
const TIP: Partial<Record<FlowStep, string>> = {
  review: 'Peça a revisão assim que abrir o PR, deixe a IA revisar antes e mantenha os PRs pequenos.',
  homolog: 'Mande o roteiro de teste junto com a entrega e combine com quem valida um horário fixo para testar.',
  release: 'Suba com mais frequência: Subidas menores e agendadas fazem as tarefas prontas não ficarem paradas.',
  blocked: 'Use "Esperando alguém" com o card do outro time e cobre cedo: a cobrança já fica pronta.',
};

const SOURCE: Record<RemarkSource, string> = {
  'task-review': 'Revisão da IA antes do PR',
  'release-review': 'Revisão da IA na subida',
  'pr-review': 'Revisão da IA num PR de colega',
  person: 'Comentário de revisor',
};

export const learningTexts = {
  title: 'Qualidade',
  intro: 'O que falta nas tarefas antes da homologação, onde o trabalho fica esperando, o que voltou com bug e o que a revisão aprendeu. Tudo com o que o Maestro já registra, sem preencher nada.',
  /** O nome da aba, no menu de Inteligência. Era "Aprender" até a 0.29.0. */
  tab: 'Qualidade',
  /** O que cada bloco recolhido ainda diz ao lado do título (18/12). */
  folds: {
    missing: (count: number) => `${count} ${plural(count, 'item faltando', 'itens faltando')}`,
    allReady: 'Tudo pronto',
    waiting: (share: number) => `${share}% do tempo esperando`,
    cases: (cases: number, toConfirm: number) =>
      [cases > 0 ? `${cases} ${plural(cases, 'caso', 'casos')}` : '', toConfirm > 0 ? `${toConfirm} para confirmar` : ''].filter(Boolean).join(' · '),
    toDecide: (count: number) => `${count} para decidir`,
    adopted: (count: number) => `${count} ${plural(count, 'regra do time', 'regras do time')}`,
  },

  /** As tarefas abertas e a lista de pronto de cada uma: a aba Qualidade de cada tarefa, vista de cima. */
  ready: {
    title: 'Antes da homologação',
    intro: 'Cada tarefa aberta e o que falta na lista de pronto dela. A lista inteira, com os testes, o tamanho da mudança e quem é afetado, fica na aba Agentes e qualidade da tarefa.',
    off: 'A lista de pronto está desligada (PRONTO_ANTES_HML). Ligue em Ajustes para ver aqui o que falta em cada tarefa.',
    empty: 'Nenhuma tarefa aberta agora.',
    allReady: (count: number) => (count === 1 ? 'A tarefa aberta está com a lista completa.' : `As ${count} tarefas abertas estão com a lista completa.`),
    ready: 'Pronta',
    missing: (missing: number, total: number) => `Falta ${missing} de ${total}`,
    andMore: (count: number) => `e mais ${count}`,
    stats: { open: 'Tarefas abertas', ready: 'Com a lista completa', missing: 'Itens faltando' },
    statsLine: (open: number, ready: number) => `${open === 1 ? '1 aberta' : `${open} abertas`} · ${ready === 1 ? '1 completa' : `${ready} completas`}`,
    open: (title: string) => `Abrir a Qualidade de ${title}`,
    modeBlock: 'Segura a subida para homologação',
    modeWarn: 'Só avisa',
  },

  period: {
    label: 'Período',
    week: '7 dias',
    month: '30 dias',
  },

  flow: {
    title: 'Onde o trabalho espera',
    intro:
      'Quanto tempo as suas tarefas ficaram em cada etapa, em horas úteis (só no seu horário de trabalho). Espera é o tempo parado entre as etapas: revisão, homologação, a próxima subida e outras pessoas.',
    step: STEP,
    tip: TIP,
    kind: { work: 'Trabalho', wait: 'Espera', machine: 'Pipeline' },
    waitShare: 'Do tempo foi espera',
    waitShareHint: (work: string, wait: string) => `${wait} esperando e ${work} trabalhando, somando as tarefas`,
    bottleneck: 'Maior gargalo',
    bottleneckNone: 'Nenhum',
    bottleneckHint: (hours: string, share: number) => `${hours}, ${percent(share)} da espera`,
    lead: 'Do começo à produção',
    leadHint: (share: number) => `em média, ${percent(share)} disso esperando`,
    leadNone: 'Sem entregas no período',
    delivered: 'Entregues no período',
    deliveredHint: 'chegaram em produção ou foram concluídas',
    changeVsBefore: (points: number) => (points === 0 ? 'igual ao período anterior' : `${points > 0 ? '+' : '−'}${Math.abs(points)} pontos vs. período anterior`),
    changeHours: (now: number, before: number) =>
      before <= 0 ? 'sem espera aqui no período anterior' : now > before ? `mais que no período anterior (${num(before)} h)` : `menos que no período anterior (${num(before)} h)`,
    stepsTitle: 'Tempo em cada etapa',
    stepsAria: 'Horas úteis em cada etapa no período',
    stepRow: (label: string, hours: string, tasks: number) => `${label}: ${hours}, ${tasks} ${plural(tasks, 'tarefa', 'tarefas')}`,
    tasks: (count: number) => `${count} ${plural(count, 'tarefa', 'tarefas')}`,
    bottleneckTitle: (step: string) => `O maior gargalo foi: ${step.toLowerCase()}`,
    bottleneckWhat: (hours: string, share: number) => `${hours} parados aqui (somando as tarefas), ${percent(share)} de toda a espera do período.`,
    whatToDo: 'O que ajuda',
    worstTitle: 'Quem mais esperou aqui',
    waitingNowTitle: 'Esperando agora',
    waitingNowEmpty: 'Nada parado agora. Tudo o que está aberto está sendo feito.',
    waitingFor: (hours: string) => `há ${hours}`,
    bySystemTitle: 'Por sistema',
    system: 'Sistema',
    waiting: 'Espera',
    working: 'Trabalho',
    worstStep: 'Espera mais em',
    noSystem: 'Sem sistema',
    empty: 'A conta começou agora. A partir desta versão o Maestro anota cada vez que uma tarefa muda de etapa; em alguns dias de trabalho aparecem os números e o maior gargalo.',
    since: (when: string) => `Registro desde ${when}.`,
  },

  rework: {
    title: 'Bugs que voltaram',
    intro:
      'Quando aparece um bug num sistema que recebeu uma entrega há pouco, o Maestro procura a entrega de onde ele pode ter vindo. Cards feitos que voltaram a andar também contam como retrabalho.',
    toConfirmTitle: 'Confirme de onde veio',
    toConfirmEmpty: 'Nenhum bug novo com origem provável para confirmar.',
    mayCome: 'Pode ter vindo de:',
    why: (days: number, words: readonly string[], sameRepository: boolean) =>
      [
        days === 0 ? 'entregue poucas horas antes' : `entregue ${days} ${plural(days, 'dia', 'dias')} antes`,
        words.length > 0 ? `fala de ${words.slice(0, 3).join(', ')}` : '',
        sameRepository ? 'mesmo repositório' : '',
      ]
        .filter(Boolean)
        .join(' · '),
    confirm: 'É dessa entrega',
    dismiss: 'Não é',
    undo: 'Desfazer',
    confirmed: 'Veio de:',
    bySystemTitle: 'Retrabalho por sistema (90 dias)',
    bySystemAria: 'Retrabalho por sistema',
    delivered: 'Entregas',
    bugs: 'Bugs ligados',
    reopened: 'Reabertos',
    rate: 'Voltaram',
    rateHint: 'bugs ligados e cards reabertos sobre as entregas',
    casesTitle: 'Casos',
    caseBug: (bug: string, origin: string) => `${bug} ← ${origin}`,
    caseReopened: (task: string) => `${task} foi reaberta`,
    suggested: 'a confirmar',
    wasReopened: 'foi reaberta',
    empty: 'Nenhum retrabalho nos últimos 90 dias.',
    emptyNoData: 'Ainda não há entregas nem bugs para comparar. Quando um bug chegar num sistema mexido há pouco, ele aparece aqui.',
    tipHigh: 'Mais de 1 em cada 5 entregas voltou: vale ter mais testes neste sistema.',
  },

  lessons: {
    title: 'Regras que a revisão aprendeu',
    intro:
      'Os comentários que se repetem nas revisões (da IA e dos revisores) viram regras do time. Aprovada, a regra entra no que o Revisor de código deve fazer e fica guardada no Cérebro.',
    suggestedTitle: 'Sugeridas',
    suggestedEmpty: 'Nenhum comentário se repetiu o bastante ainda. Uma regra aparece quando o mesmo assunto volta 3 vezes, em pelo menos 2 tarefas ou PRs, nos últimos 60 dias.',
    seen: (count: number, places: number) => `Apareceu ${count} ${plural(count, 'vez', 'vezes')}, em ${places} ${plural(places, 'lugar', 'lugares')}`,
    ruleLabel: 'A regra, como o revisor vai cobrar',
    examples: (count: number) => `Ver ${plural(count, 'o comentário', `os ${count} comentários`)}`,
    source: SOURCE,
    adopt: 'Virar regra do time',
    dismiss: 'Não é regra',
    adoptedTitle: 'Regras do time',
    adoptedEmpty: 'Nenhuma regra do time ainda.',
    adoptedSince: (when: string) => `Desde ${when}`,
    stillComing: (count: number) => `Voltou ${count} ${plural(count, 'vez', 'vezes')} depois da regra`,
    drop: 'Deixar de cobrar',
    dismissedTitle: (count: number) => `Deixadas de lado (${count})`,
    restore: 'Voltar a sugerir',
    where: 'Onde fica: no "deve" do Revisor de código (Inteligência › Agentes) e no Cérebro.',
    adoptedToast: 'Regra do time adotada: o revisor passa a cobrar.',
    droppedToast: 'O revisor deixou de cobrar esta regra.',
  },

  /** A nota do Cérebro que guarda uma regra do time. */
  noteText: (rule: string) => `Regra do time na revisão de código: ${rule}`,
  /** A nota do Cérebro de um bug que voltou: uma armadilha conhecida. */
  careful: (origin: string, bug: string) =>
    `Esta parte já voltou com bug: a entrega "${origin}" gerou o bug "${bug}". Ao mexer aqui de novo, confira esse caso e cubra com um teste.`,
  history: {
    linked: (origin: string) => `Ligado à entrega de origem: ${origin}.`,
    unlinked: 'A ligação com a entrega de origem foi desfeita.',
  },

  /** Na tela da tarefa. */
  task: {
    journeyTitle: 'Onde esta tarefa esperou',
    journeyTotal: (work: string, wait: string) => `${work} trabalhando, ${wait} esperando`,
    now: 'agora',
    originTitle: 'De onde veio este bug',
    originIntro: 'Entregas recentes do mesmo sistema que podem ter causado este bug.',
    returnedTitle: 'Esta entrega voltou',
    returned: (count: number) => `${count} ${plural(count, 'bug ligado', 'bugs ligados')} a esta entrega.`,
  },
};
