import type { MapStepId } from '../domain/control/work-map';

/**
 * Os textos da Sala mais clara (0.47.0): a frase do dia no alto da Sala, o
 * mapa do caminho do trabalho, as cores de cada tipo de coisa e a limpeza
 * sugerida.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/** "a, b e c". */
export function joinParts(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}`;
}

export const clarezaTexts = {
  /** Os indicadores do alto da Sala (0.109.0): um número por coisa, o detalhe curto e para onde o clique leva. */
  kpis: {
    label: 'Indicadores',
    tasks: 'Tarefas agora',
    waiting: 'Esperando você',
    production: 'Erros em produção',
    failed: 'Pipelines falhando',
    testing: 'Em homologação',
    next: 'Próxima subida',
    datadog: 'Serviços no Datadog',
    datadogAlert: (count: number) => plural(count, '1 em alerta', `${count} em alerta`),
    datadogOf: (total: number) => plural(total, 'de 1 serviço', `de ${total} serviços`),
    datadogNone: 'sem leitura ainda',
    urgent: (count: number) => plural(count, '1 urgente', `${count} urgentes`),
    allGood: 'tudo certo',
    none: 'nada',
    consent: (count: number) => plural(count, '1 com de acordo', `${count} com de acordo`),
    clashes: (count: number) => plural(count, '1 choque', `${count} choques`),
    nextNone: 'nada marcado',
    waitingDetail: (reviews: number, requests: number) =>
      [reviews > 0 ? plural(reviews, '1 PR', `${reviews} PRs`) : '', requests > 0 ? plural(requests, '1 pedido sem card', `${requests} pedidos sem card`) : ''].filter(Boolean).join(' · '),
    worse: 'a última subida piorou',
    nextReady: (when: string) => `${when} · pronta`,
    nextMissing: (when: string, count: number) => `${when} · ${plural(count, 'falta 1 coisa', `faltam ${count} coisas`)}`,
    testingDetail: (noConsent: number, stale: number) =>
      [noConsent > 0 ? `${noConsent} sem de acordo` : '', stale > 0 ? plural(stale, '1 esquecida', `${stale} esquecidas`) : ''].filter(Boolean).join(' · '),
    stalled: 'Tarefas paradas',
    stalledDetail: (days: number) => `a mais parada: ${plural(days, '1 dia', `${days} dias`)}`,
    branches: 'Branches sem uso',
    branchesDetail: (merged: number) => plural(merged, '1 já em produção', `${merged} já em produção`),
    branchesNone: 'ainda não procurei',
    branchesLooking: 'procurando…',
    nextCount: (when: string, count: number) => `${when} · ${plural(count, '1 tarefa', `${count} tarefas`)}`,
    open: {
      tasks: 'Abrir Tarefas',
      waiting: 'Abrir o que espera você',
      production: 'Ver os erros em produção',
      failed: 'Ver as pipelines',
      testing: 'Abrir as subidas',
      next: 'Abrir as subidas',
      datadog: 'Ver os serviços no Datadog',
      stalled: 'Ver as tarefas paradas',
      branches: 'Ver as branches sem uso',
    },
  },
  /**
   * O painel da Sala (0.115.0, pedido do João: "transforma essa sala de controle em um dashboard"):
   * os três ambientes, a semana das subidas e o time numa linha por pessoa.
   */
  dashboard: {
    label: 'Painel dos ambientes',
    environments: 'Ambientes',
    environmentsHint: 'O que está em cada ambiente agora, o que está subindo e o que parou. Um clique abre as subidas.',
    here: (count: number) => plural(count, '1 tarefa', `${count} tarefas`),
    hereProd: (count: number, days: number) => `${plural(count, '1 subiu', `${count} subiram`)} em ${days} dias`,
    moving: (count: number) => plural(count, '1 subindo', `${count} subindo`),
    stuck: (count: number) => plural(count, '1 parou', `${count} pararam`),
    empty: 'nada aqui',
    openEnvironment: (name: string) => `Abrir as subidas de ${name}`,
    openTask: (title: string) => `Abrir a tarefa ${title}`,
    week: 'Próximas subidas',
    weekHint: 'Os próximos dias úteis: subidas, correções urgentes e o que entra em homologação.',
    openWeek: 'Ver as subidas',
    free: 'livre',
    frozen: 'fechada',
    more: (count: number) => `+${count}`,
    calendar: 'Calendário das subidas',
    monthPrevious: 'Mês anterior',
    monthNext: 'Próximo mês',
    monthToday: 'Hoje',
    /** 0.128.0: no Dashboard fica a semana; o mês inteiro abre num modal. */
    monthOpen: 'Ver o mês',
    pipelinesOpenAll: 'Abrir Pipelines',
    monthReleases: (count: number) => (count === 0 ? 'nenhuma subida' : count === 1 ? '1 subida' : `${count} subidas`),
    legend: { release: 'Subida', hotfix: 'Emergencial', homolog: 'Homologação', notice: 'Aviso', frozen: 'Produção fechada' },
    team: 'O time',
    teamAll: 'Ver o time todo',
    teamNothing: 'sem nada aberto',
    teamFailed: (count: number) => plural(count, '1 falha', `${count} falhas`),
    teamEmpty: 'Ninguém do time mexeu em nada nos últimos dias.',
    teamMore: (count: number) => `+${count} no time todo`,
    teamStuck: 'travado',
    teamStuckHint: 'Pipeline quebrada, ou trabalho aberto sem mexer há dias.',
    /** O que sobe (0.124.0): a próxima Subida, se está pronta e o que falta, com a semana embaixo. */
    release: 'O que sobe',
    releaseHint: 'A próxima Subida, se está pronta e o que falta. Embaixo, os próximos dias úteis.',
    releaseReady: 'Pronta para subir',
    releaseTasks: (count: number) => plural(count, '1 tarefa', `${count} tarefas`),
    issue: {
      consent: (count: number) => `${count} sem de acordo`,
      conflict: 'conflito com produção',
      failing: 'a execução falhou',
      missed: 'passou da hora sem subir',
      emergency: 'emergencial',
      guard: 'conferência pede você',
    },
    homolog: 'Homologação',
    homologHint: 'O que está em homologação, há quanto tempo, e o que está sem de acordo ou esquecido.',
    homologEmpty: 'Nada em homologação agora.',
    days: (count: number) => (count === 0 ? 'hoje' : plural(count, '1 dia', `${count} dias`)),
    stale: 'esquecida',
    noConsent: 'sem de acordo',
    clash: 'choque',
    homologMore: (count: number) => `+${count} na Gestão de release`,
    pipelines: 'Pipelines falhando',
    pipelinesEmpty: 'Nenhuma pipeline quebrada.',
    pipelinesAt: (stage: string) => `parou em ${stage}`,
    pipelinesMore: (count: number) => `+${count} em Pipelines`,
    stalled: 'Tarefas paradas',
    stalledHint: 'Suas tarefas que não andam há dias.',
    stalledEmpty: 'Nenhuma tarefa parada.',
    stalledMore: (count: number) => `+${count} em Tarefas`,
  },
  /** "a, b e c". */
  list: joinParts,
  day: {
    label: 'O dia, numa frase',
    production: (count: number) => plural(count, '1 erro em produção', `${count} erros em produção`),
    failed: (count: number) => plural(count, '1 pipeline falhou hoje', `${count} pipelines falharam hoje`),
    waiting: (count: number) => plural(count, '1 coisa esperando você', `${count} coisas esperando você`),
    release: (when: 'today' | 'tomorrow', time: string) => (when === 'today' ? `uma Subida hoje às ${time}` : `uma Subida amanhã às ${time}`),
    tasks: (count: number) => plural(count, '1 tarefa aberta com você', `${count} tarefas abertas com você`),
    calm: 'Tudo calmo: nada esperando você e nenhum erro em produção.',
    calmLead: 'Tudo calmo.',
    open: {
      production: 'Ver os erros em produção',
      failed: 'Ver as pipelines',
      waiting: 'Abrir o que espera você',
      release: 'Abrir a Subida',
      tasks: 'Abrir Tarefas',
    },
  },

  map: {
    open: 'Como funciona o Maestro',
    openHint: 'O caminho do trabalho, do pedido à produção, numa figura.',
    title: 'O caminho do trabalho',
    intro: 'Todo trabalho passa por estes sete passos. O número é quanto está em cada um agora. Clique num passo para ir até ele.',
    stepsLabel: 'Os sete passos, do pedido à produção',
    step: {
      request: 'Pedido',
      card: 'Card',
      code: 'Branch',
      review: 'PR',
      environments: 'Dev e Homologação',
      release: 'Subida',
      production: 'Produção',
    } satisfies Record<MapStepId, string>,
    what: {
      request: 'Chega pelo Teams ou você anota.',
      card: 'Vira card no Azure Boards.',
      code: 'Você começa: o Maestro cria a branch.',
      review: 'O pull request espera a revisão.',
      environments: 'Sobe para dev e depois para Homologação.',
      release: 'Agendada para produção.',
      production: 'No ar, com os erros vigiados.',
    } satisfies Record<MapStepId, string>,
    where: {
      request: 'Tarefas',
      card: 'Tarefas',
      code: 'Tarefas',
      review: 'PRs para revisar',
      environments: 'Entregas › Ambientes',
      release: 'Entregas › Subidas',
      production: 'Erros em produção',
    } satisfies Record<MapStepId, string>,
    whereNoRequest: 'Novo pedido ou card',
    count: (count: number) => plural(count, '1 agora', `${count} agora`),
    none: 'nada agora',
    reviews: (count: number) => plural(count, '+1 para você revisar', `+${count} para você revisar`),
    nextRelease: (when: string) => `próxima ${when}`,
    attention: 'pede você',
    go: (step: string, where: string) => `${step}: ir para ${where}`,
    colors: 'Cada passo tem a cor do tipo de coisa. A mesma cor aparece em todo o app.',
    glossary: 'Ver o glossário',
  },

  colors: {
    legend: 'As cores do Maestro',
    title: 'As cores',
    intro: 'Cada tipo de coisa tem uma cor e um ícone, iguais em todo o app.',
    kind: {
      request: 'Pedido',
      card: 'Card',
      pr: 'PR',
      pipeline: 'Pipeline',
      release: 'Subida',
      agent: 'Agente',
      danger: 'Produção com problema',
      ok: 'Tudo certo',
    },
  },

  help: {
    label: 'Ajuda',
    tour: 'Passeio pelo app',
    glossary: 'Glossário',
  },

  cleanup: {
    label: 'Sugestão de limpeza',
    offer: (names: string, days: number) => `Você não usa ${names} há ${days} dias. Quer esconder?`,
    hint: 'Nada é apagado. Volta quando quiser em "O que eu vejo".',
    hide: (count: number) => (count === 1 ? 'Esconder' : count === 2 ? 'Esconder as duas' : `Esconder as ${count}`),
    keep: 'Manter',
    hidden: (names: string) => `Pronto, escondido: ${names}. Volta em "O que eu vejo".`,
    undo: 'Desfazer',
    kept: 'Certo, fica. Não pergunto de novo tão cedo.',
    dismiss: 'Fechar',
  },
} as const;
