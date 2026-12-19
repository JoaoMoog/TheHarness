import type { SpendProviderId } from '../domain/connections/model';
import type { Budget, BudgetState, CostPeriod } from '../domain/costs/dashboard';
import type { SpendArea } from '../domain/costs/spend-log';

/**
 * As palavras do painel de custos (`t.costs`), em Inteligência › Custos.
 * Mesmas regras da casa: frases curtas, números em dólar como a fatura mostra,
 * e sempre dizendo de onde o número vem.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/** US$ 1.234,56; abaixo de um centavo, "menos de US$ 0,01". */
export const usd = (value: number): string =>
  value > 0 && value < 0.01 ? 'menos de US$ 0,01' : `US$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Para o eixo e os rótulos curtos: US$ 12, US$ 1,2 mil. */
export const usdShort = (value: number): string => {
  if (value >= 1000) return `US$ ${(value / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
  if (value >= 10 || value === 0) return `US$ ${Math.round(value).toLocaleString('pt-BR')}`;
  return `US$ ${value.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}`;
};

const percent = (share: number): string => `${Math.round(share * 100).toLocaleString('pt-BR')}%`;

const day = (iso: string): string => {
  const [, month, date] = iso.split('-');
  return `${Number(date)}/${Number(month)}`;
};

export const costsTexts = {
  title: 'Custos',
  intro: 'Quanto a IA e a AWS estão custando, se o mês cabe no orçamento e para onde o dinheiro vai.',
  periodLabel: 'Período',
  period: {
    month: 'Este mês',
    'last-month': 'Mês passado',
    quarter: 'Últimos 3 meses',
  } satisfies Record<CostPeriod, string>,
  periodRange: (from: string, to: string) => `${day(from)} a ${day(to)}`,

  tiles: {
    total: 'Gasto com IA',
    forecast: 'Previsão para o mês',
    average: 'Média por dia',
    budget: 'Orçamento do mês',
    perDelivery: 'Custo de IA por entrega',
  },
  vsPrevious: (period: CostPeriod) =>
    period === 'month' ? 'que no mesmo trecho do mês passado' : period === 'last-month' ? 'que no mês anterior' : 'que nos 3 meses antes',
  up: (pct: string) => `${pct} a mais`,
  down: (pct: string) => `${pct} a menos`,
  same: 'igual',
  noPrevious: 'Sem base para comparar ainda.',
  forecastHow: (days: number) => `No ritmo dos ${plural(days, 'último dia', `${days} dias`)} até agora.`,
  forecastFewDays: 'Pouca base ainda: a previsão melhora com os dias.',
  averageHow: (days: number) => `${plural(days, '1 dia', `${days} dias`)} no período.`,
  noBudget: 'Sem orçamento',
  setBudget: 'Definir orçamento',
  budgetUsed: (used: number) => `${percent(used)} usado`,
  budgetOf: (spent: number, limit: number) => `${usd(spent)} de ${usd(limit)}`,
  budgetState: {
    ok: 'Dentro do orçamento',
    near: 'Perto do limite',
    'heading-over': 'No ritmo de passar',
    over: 'Passou do orçamento',
  } satisfies Record<BudgetState, string>,
  deliveries: (count: number) => (count === 0 ? 'Nenhuma entrega no período.' : `${plural(count, '1 entrega', `${count} entregas`)} no período.`),
  deliveriesHow: 'Entrega: tarefa que chegou em produção (ou foi concluída, sem subida). Conta o que a IA gastou nela desde o começo.',

  budgetBanner: {
    'heading-over': (forecast: number, limit: number) =>
      `No ritmo de agora, o mês fecha em ${usd(forecast)}, acima do orçamento de ${usd(limit)}. Veja abaixo o que mais gasta.`,
    over: (spent: number, limit: number) => `A IA já gastou ${usd(spent)} neste mês, acima do orçamento de ${usd(limit)}.`,
    near: (spent: number, limit: number) => `A IA já gastou ${usd(spent)} de ${usd(limit)} neste mês.`,
    tip: 'Para gastar menos: em Agentes, troque o modelo dos agentes que mais gastam por um mais barato, ou deixe o Automático em "Propor".',
  },

  /** O gráfico único (18/12): acumulado ou por dia, um de cada vez. */
  chartLabel: 'Como ver o gasto',
  chartViews: { cumulative: 'Acumulado', daily: 'Por dia' },
  cumulative: {
    title: 'Acumulado no mês',
    hint: 'O gasto somado dia a dia. A linha tracejada é a previsão; a de traço e ponto, o orçamento.',
    actual: 'Gasto até o dia',
    forecast: 'Previsão',
    budget: 'Orçamento',
    point: (date: string, value: string) => `${day(date)}: ${value}`,
  },
  daily: {
    title: 'Gasto por dia',
    titleWeek: 'Gasto por semana',
    hint: 'Cada coluna é um dia, dividida pela IA que gastou.',
    hintWeek: 'Cada coluna é uma semana, dividida pela IA que gastou.',
    day: (date: string) => day(date),
    week: (from: string, to: string) => `${day(from)} a ${day(to)}`,
    future: 'ainda não chegou',
    empty: 'Nenhum gasto de IA neste período.',
  },
  table: { show: 'Ver em tabela', hide: 'Ver o gráfico', when: 'Quando', total: 'Total' },

  providers: { copilot: 'GitHub Copilot', bedrock: 'AWS Bedrock (até a 0.33)' } satisfies Record<SpendProviderId, string>,

  /** "Para onde vai" (0.128.0): as divisões, a média e as tarefas num bloco com abas. */
  where: {
    title: 'Para onde vai',
    tabs: { area: 'Trabalho', system: 'Sistema', type: 'Tipo de card', tasks: 'Tarefas' },
    budgetOpen: 'O que fazer',
  },
  breakdown: {
    byArea: 'Por trabalho da IA',
    byAreaHint: 'Qual trabalho mais gasta: é aqui que vale trocar de modelo ou desligar uma automação.',
    bySystem: 'Por sistema',
    bySystemHint: 'Somado pelas tarefas de cada sistema. "Fora de sistema" é o que não é de tarefa nenhuma.',
    byType: 'Por tipo de card',
    byTypeHint: 'Bugs, histórias, features: onde a IA trabalha mais.',
    share: (share: number) => percent(share),
    noSystem: 'Fora de sistema',
    noType: 'Sem card',
    unknownSystem: 'Sistema que não existe mais',
    more: (count: number) => `Mostrar mais ${count}`,
    less: 'Mostrar menos',
  },
  area: {
    prevalidation: 'Pré-validação',
    reproduction: 'Validar com IA',
    fix: 'Correção',
    'test-plan': 'Roteiro de teste',
    review: 'Revisão antes do PR',
    'pull-request': 'Texto do pull request',
    'promotion-review': 'Revisão do PR da subida',
    failure: 'Explicar build quebrado',
    'release-notes': 'Notas de versão',
    'review-replies': 'Resposta à revisão do PR',
    assist: 'Agentes automáticos',
    organize: 'Organizar pedidos',
    teams: 'Ler o Teams',
    news: 'Resumo das novidades',
    explain: 'Explica pra mim',
    'pr-review': 'Revisar PR de colegas',
    checkin: 'Check-in (até a 0.60)',
    brain: 'Cérebro lendo repositórios',
    people: 'Histórico, wiki e avisos',
    'connection-test': 'Testar conexão',
    chat: 'Conversa com o Maestro',
    analysis: 'Análise no banco',
    'cloud-check': 'Conferir CloudFormation',
  } satisfies Record<SpendArea, string>,

  tasks: {
    title: 'Tarefas que mais gastaram',
    hint: 'O que a IA gastou em cada tarefa dentro do período.',
    delivered: 'Entregue',
    gone: 'Tarefa apagada',
    what: 'Em quê (desde o começo da tarefa)',
    open: (title: string) => `Abrir a tarefa ${title}`,
    empty: 'Nenhuma tarefa com gasto de IA neste período.',
    columns: { task: 'Tarefa', cost: 'Custo' },
  },
  outside: (value: string) => `Fora de tarefa (organizar pedidos, Teams, conversa, Cérebro): ${value}`,

  empty: {
    title: 'Ainda não há gasto de IA para mostrar',
    body: 'O painel começa a contar a partir desta versão: cada resposta da IA entra aqui, com o dia, a IA, o trabalho e o sistema. Volte depois da primeira pré-validação, correção ou revisão.',
  },
  since: (date: string) => `O livro de custos começou em ${day(date)}: antes disso não há o que somar.`,

  aws: {
    title: 'Custo da AWS',
    /** A AWS recolhida (18/12): o total numa linha, o resto ao abrir. */
    fold: 'AWS',
    foldTotal: (aws: string, together: string) => `${aws} no período · ${together} com a IA`,
    foldOff: 'Não ligado',
    foldWaiting: 'Ainda não lido',
    hint: 'A conta inteira da AWS (servidores, banco, CloudWatch...), pelo Cost Explorer, separada pela tag de custo de cada recurso.',
    off: 'O custo da AWS não está ligado. Diga qual tag de custo os recursos usam (AWS_CUSTO_TAG, por exemplo "sistema") em Ajustes › Avançado, com a AWS conectada.',
    openAdvanced: 'Abrir o Avançado',
    waiting: 'Ainda não foi lido. O Maestro lê o Cost Explorer no máximo a cada 6 horas (cada leitura custa US$ 0,01).',
    problem: (said: string) => `A última leitura não deu: ${said}`,
    total: 'AWS no período',
    together: (value: string) => `IA e AWS juntas no período: ${value}`,
    partial: (date: string) => `A leitura da AWS começa em ${day(date)}: o total é desde aí.`,
    estimated: 'Os últimos dias ainda são estimativa da AWS e podem mudar.',
    bySystem: 'Por sistema (tag de custo)',
    noTag: 'Recursos sem a tag',
    read: (when: string) => `Lido ${when}`,
    inRoom: 'Ver o bloco no Dashboard',
  },

  how: {
    title: 'De onde vêm os números',
    copilot: 'GitHub Copilot: os créditos que o próprio Copilot informa em cada resposta (1 crédito = US$ 0,01). Quando uma resposta vem sem os créditos, a conta usa o preço por token que o Copilot publica daquele modelo, em vez de contar zero. No plano Free nada é cobrado, então o valor é o que custaria.',
    cache: (share: number) =>
      `Cache: ${Math.round(share * 100)}% do que a IA leu neste período veio do cache, que custa bem menos. Quanto mais alto, melhor.`,
    bedrock: 'Até a versão 0.33 a IA também podia ser o Claude no AWS Bedrock; esses gastos antigos aparecem à parte. Hoje toda a IA passa pelo seu GitHub Copilot, e a AWS só cuida da saúde de produção, dos custos e do CloudFormation.',
    forecast: 'Previsão: o gasto do mês até hoje dividido pelos dias que passaram, vezes os dias do mês. É o ritmo, não uma promessa.',
    aws: 'AWS: o valor que o Cost Explorer informa por dia (UnblendedCost), por valor da tag de custo. Não é dividido por tarefa: não há base para isso sem estimar no chute.',
    licenses: 'Licenças fixas (assinatura do Copilot por pessoa, por exemplo) também não entram: são o mesmo valor todo mês.',
  },

  /** O aviso do sino. */
  alert: (state: Exclude<BudgetState, 'ok'>, budget: Budget, forecast?: number): { title: string; body: string } =>
    state === 'over'
      ? { title: 'A IA passou do orçamento do mês', body: `${usd(budget.spent)} gastos, de ${usd(budget.limit)}. O Automático pausou até o mês virar; o que você pede com um clique continua.` }
      : state === 'heading-over'
        ? { title: 'A IA está no ritmo de passar do orçamento', body: `O mês deve fechar em ${usd(forecast ?? budget.spent)}; o orçamento é ${usd(budget.limit)}.` }
        : { title: 'A IA está perto do orçamento do mês', body: `${usd(budget.spent)} gastos, de ${usd(budget.limit)} (${percent(budget.used)}).` },
};
