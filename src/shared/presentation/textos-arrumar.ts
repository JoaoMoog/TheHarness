import type { AppFunctionId } from '../domain/settings/functions';

/**
 * Os textos da arrumação da 0.29.0: Ajustes › Funções (esconder o que não usa),
 * a caixa única "Precisa de mim", o custo num lugar só e "O que mudou desde que
 * você abriu".
 */

export const functionsTexts = {
  title: 'Funções',
  intro:
    'Esconda o que você não usa. A função some do menu, da Sala e do passeio; nada é apagado, e ao ligar de novo tudo volta como estava. Vale só para este computador.',
  shown: (count: number, total: number) => `${count} de ${total} ligadas`,
  showAll: 'Ligar todas',
  groups: { screens: 'Telas', room: 'Blocos da Sala', other: 'Outras' },
  toggle: (name: string) => `Mostrar ${name}`,
  hiddenNow: 'Escondida',
  where: { screens: 'Some do menu e da busca.', room: 'Some da Sala e do passeio.' },
  done: (name: string, shown: boolean) => (shown ? `${name} voltou.` : `${name} foi escondida. Dá para ligar de novo em "O que eu vejo".`),
  names: {
    plan: 'Plano da semana',
    brain: 'Cérebro',
    firstDay: 'Primeiro dia',
    costs: 'Custos',
    quality: 'Qualidade',
    environments: 'Ambientes',
    incidents: 'Erros em produção',
    datadog: 'Serviços no Datadog',
    health: 'Saúde por repositório',
    team: 'O time agora',
    myDay: 'Meu dia',
    checkin: 'Check-in',
    voice: 'Voz (falar em vez de digitar)',
    feed: 'Fluxo ao vivo',
    forecasts: 'Previsão de prazo',
  } satisfies Record<AppFunctionId, string>,
  does: {
    plan: 'Quem faz o quê na semana, na Sala.',
    brain: 'O que a IA sabe dos sistemas, em Inteligência. Esconde também o Primeiro dia.',
    firstDay: 'O guia de quem chega no time, dentro do Cérebro.',
    costs: 'Quanto a IA e a AWS custam, em Inteligência, e o custo da AWS na Sala.',
    quality: 'O que falta antes da homologação, gargalos e bugs que voltaram, em Inteligência.',
    environments: 'O que está em cada ambiente, em Entregas.',
    incidents: 'O aviso de erro em produção no alto da Sala.',
    datadog: 'Os monitores do Datadog, na Sala.',
    health: 'Build e pipelines de cada repositório, na Sala.',
    team: 'As branches dos colegas, na coluna da Sala.',
    myDay: 'Daily pronta, horas e passagem de bastão, na Sala.',
    checkin: 'A conversa do começo e do fim do dia.',
    voice: 'O botão de microfone nas caixas de texto.',
    feed: 'O que acabou de acontecer, na Sala.',
    forecasts: 'Se cada entrega chega no prazo, na Sala.',
  } satisfies Record<AppFunctionId, string>,
  group: {
    plan: 'screens',
    brain: 'screens',
    firstDay: 'screens',
    costs: 'screens',
    quality: 'screens',
    environments: 'screens',
    incidents: 'room',
    datadog: 'room',
    health: 'room',
    team: 'room',
    myDay: 'room',
    checkin: 'room',
    voice: 'other',
    feed: 'room',
    forecasts: 'room',
  } satisfies Record<AppFunctionId, 'screens' | 'room' | 'other'>,
};

/** A caixa única "Precisa de mim": o sino e o bloco no alto da Sala. */
export const needsMeTexts = {
  title: 'Precisa de mim',
  boxTitle: 'Caixa do Maestro',
  hint: 'Tudo o que espera você num lugar só, o mais urgente primeiro. Escolha um tipo para ver a lista inteira dele, com todas as ações.',
  filterLabel: 'Mostrar',
  filter: { all: 'Tudo', approve: 'Aprovar', review: 'Revisar PR', due: 'Prazos', news: 'Novidades', alert: 'Avisos' },
  kind: { approve: 'Para aprovar', review: 'PR para revisar', due: 'Prazo ou cobrança', news: 'Novidade', alert: 'Aviso' },
  empty: 'Nada esperando você agora.',
  open: 'Abrir',
  review: 'Revisar',
  read: 'Marcar como lido',
  reviewDetail: (author: string, repository: string) => `${author} · ${repository}`,
  seeAll: (count: number) => `Ver tudo (${count})`,
  openBox: 'Abrir a caixa',
  buttonCount: (count: number) => (count === 0 ? 'Caixa do Maestro: nada esperando você' : count === 1 ? 'Caixa do Maestro: 1 coisa precisa de você' : `Caixa do Maestro: ${count} coisas precisam de você`),
};
