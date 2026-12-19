import type { EnvironmentId, RunStatus } from '../domain/model';
import type { RecipeSkip, RecipeStepKind } from '../domain/habits/recipes';
import type { PinSource } from '../domain/habits/pins';
import type { RetroMetric } from '../domain/rituals/retro';
import type { DeliveryCard } from '../domain/rituals/delivery-card';
import { shortDate } from './format/dates';

/**
 * As palavras do grupo "O Maestro aprende com você" (`t.habits`: receitas e
 * blocos fixados) e "Para o time" (`t.rituals`: modo daily, retrospectiva e
 * cartão de entrega), 0.50.0. Mesmas regras da casa: frases curtas, sem
 * jargão, o botão diz o que acontece.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);
const day = (iso: string): string => shortDate(new Date(iso));
const decimal = (value: number): string => value.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

const STEP: Record<RecipeStepKind, string> = {
  'cards-done': 'Concluir os cards da Subida no Azure',
  'notes-teams': 'Postar as notas da versão no grupo do time',
  'tell-requesters': 'Avisar quem pediu cada card',
  'delivery-card': 'Postar o cartão de entrega no grupo do time',
};

const STEP_SHORT: Record<RecipeStepKind, string> = {
  'cards-done': 'Azure',
  'notes-teams': 'Teams',
  'tell-requesters': 'Teams',
  'delivery-card': 'Teams',
};

const SOURCE: Record<PinSource, string> = {
  reviews: 'PRs para revisar',
  tasks: 'Tarefas',
  runs: 'Pipelines',
  incidents: 'Erros em produção',
  releases: 'Subidas',
};

const METRIC: Record<RetroMetric, string> = {
  closed: 'cards entregues',
  'review-wait': 'dias esperando revisão',
  reworks: 'bugs que voltaram',
  incidents: 'erros em produção',
  troubled: 'Subidas com problema',
};

export const habitsTexts = {
  notesPost: (release: string, notes: string) => `Subiu para produção: ${release}\n\n${notes}`,

  recipes: {
    defaultName: 'Fechar Subida',
    step: STEP,
    stepWhere: STEP_SHORT,
    title: 'Receitas',
    intro: 'O que você repete depois de toda Subida vira uma receita. Rodar junta tudo em "Para aprovar", como um lote: nada sai sem o seu ok.',
    empty: 'Nenhuma receita ainda. Quando você repetir os mesmos passos depois de 3 Subidas, o Maestro oferece guardar.',
    suggestTitle: (times: number) => `Você fez isso ${times} vezes depois das Subidas`,
    suggestBatch: (name: string) => `Nome: “${name}”. Ao rodar, vai para “Para aprovar” como um lote.`,
    nameLabel: 'Nome da receita',
    save: 'Guardar receita',
    later: 'Agora não',
    never: 'Nunca sugerir isso',
    saved: 'Receita guardada. Ela aparece quando a próxima Subida for ao ar.',
    laterDone: 'Tudo bem. Volto a sugerir daqui a uma semana.',
    neverDone: 'Não sugiro mais esta receita.',
    run: (name: string) => `Rodar “${name}”`,
    runFor: (release: string) => `Para a Subida ${release}`,
    ran: (count: number) => plural(count, '1 pedido foi para “Para aprovar”.', `${count} pedidos foram para “Para aprovar”, como um lote.`),
    ranNothing: 'Nada para pedir nesta Subida: tudo já estava feito.',
    seeBatch: 'Ver o lote',
    skipped: (skip: RecipeSkip): string => {
      if (skip.why === 'no-group') return `${STEP[skip.step]}: escolha o grupo do time em Ajustes › Conexões › Teams.`;
      if (skip.why === 'no-cards') return 'Os cards desta Subida já estão concluídos.';
      if (skip.why === 'no-requesters') return 'Ninguém para avisar nesta Subida.';
      return `Sem conversa conhecida no Teams com ${(skip.who ?? []).join(', ')}: avise pela tarefa (“Avisar quem pediu”).`;
    },
    nowTitle: (name: string, release: string) => `Rodar “${name}” para a Subida ${release}?`,
    nowSuggest: 'Você repete os mesmos passos depois das Subidas',
    nowKind: 'Receita',
    nowRunWhy: (steps: string) => `Junta em “Para aprovar”, num lote só: ${steps}. Nada sai antes do seu ok.`,
    nowSuggestWhy: (steps: string) => `${steps}. Guarde como receita e, na próxima Subida, é um clique.`,
    look: 'Ver a receita',
    remove: 'Apagar',
    removed: 'Receita apagada.',
    rename: 'Renomear',
    steps: 'Passos',
    lastRan: (release: string) => `Rodou por último para a Subida ${release}`,
    neverRan: 'Ainda não rodou',
    lotTitle: (name: string, count: number) => `Receita “${name}” · ${plural(count, '1 item', `${count} itens`)}`,
    selectLot: 'Marcar o lote',
    maxReached: 'Cabem até 8 receitas. Apague uma para guardar outra.',
  },

  pins: {
    pin: 'Fixar no Dashboard',
    pinned: 'Fixado no Dashboard',
    pinnedToast: (title: string) => `“${title}” está no Dashboard e se atualiza sozinho.`,
    understanding: 'Entendendo a pergunta…',
    notUnderstood: 'Não consegui transformar essa pergunta num bloco. Tente falar de PRs, tarefas, pipelines, erros ou Subidas.',
    full: 'O Dashboard já tem 3 blocos fixados. Qual sai para entrar este?',
    replace: (title: string) => `Trocar “${title}”`,
    unpin: 'Desafixar',
    unpinned: 'Bloco tirado do Dashboard.',
    source: SOURCE,
    byAi: 'O Copilot entendeu a pergunta uma vez; agora o bloco se atualiza pela regra, sem custo.',
    byRules: 'Atualizado pela regra, sem IA.',
    empty: 'Nada agora. O bloco se atualiza sozinho.',
    seeAll: (count: number) => `Ver todos (${count})`,
    fewer: 'Mostrar menos',
    idleHint: 'Sai sozinho depois de 14 dias sem uso.',
    asked: (question: string) => `Você perguntou: “${question}”`,
    waiting: (days: number, author: string) => `${days === 0 ? 'hoje' : plural(days, 'há 1 dia', `há ${days} dias`)} · ${author}`,
    stopped: (days: number, stage: string) => `${stage} · ${days === 0 ? 'mexida hoje' : plural(days, 'parada há 1 dia', `parada há ${days} dias`)}`,
    run: (status: RunStatus, branch: string) => `${status === 'failed' ? 'falhou' : status === 'running' ? 'rodando' : 'passou'} · ${branch}`,
    incident: (days: number) => (days === 0 ? 'desde hoje' : plural(days, 'há 1 dia', `há ${days} dias`)),
    release: (status: string, tasks: number) => `${status} · ${plural(tasks, '1 tarefa', `${tasks} tarefas`)}`,
    blockLabel: 'Bloco fixado da conversa',
    open: 'Abrir',
  },
};

const ENV: Record<EnvironmentId, string> = { dev: 'desenvolvimento', hml: 'homologação', prod: 'produção' };

export const ritualsTexts = {
  forTeam: 'Para o time',
  teamGroup: {
    title: 'Grupo do time',
    intro: 'Onde a daily, a retrospectiva, as notas da Subida e o cartão de entrega são postados. Cada post espera o seu “Aprovar”.',
    none: 'Nenhum grupo escolhido',
    saved: 'Grupo do time escolhido.',
    cleared: 'Sem grupo do time: os posts ficam só para copiar.',
    missing: 'Escolha o grupo do time em Ajustes › Conexões › Teams para postar. Enquanto isso, dá para copiar.',
  },

  post: {
    toTeam: 'Postar no grupo do time',
    queued: 'Foi para “Para aprovar”. Nada sai antes do seu ok.',
    copy: 'Copiar',
    copied: 'Copiado.',
    copyFailed: 'Não deu para copiar. Selecione o texto e copie.',
  },

  daily: {
    open: 'Modo daily',
    openHint: 'Para a tela compartilhada: pessoa por pessoa, com cronômetro',
    title: 'Modo daily',
    of: (index: number, total: number) => `${index} de ${total}`,
    yesterday: 'Último dia',
    today: 'Agora',
    stuck: 'Travado',
    nothing: 'Nada no Azure',
    me: 'Você',
    prev: 'Anterior',
    next: 'Próxima pessoa',
    end: 'Ver os travados',
    pause: 'Pausar',
    resume: 'Continuar',
    restart: 'Recomeçar o tempo',
    overTime: 'Passou dos 2 minutos',
    stuckTitle: 'Para tratar depois da daily',
    noStuck: 'Ninguém travado. Boa daily!',
    noTeam: 'O Maestro ainda não leu o time no Azure DevOps. Conecte o Azure e abra “O time agora” para trazer as branches de cada pessoa.',
    finish: 'Fechar',
    keys: 'Setas mudam de pessoa · Espaço pausa · Esc fecha',
    pipelineFailed: (pipeline: string, branch: string) => `Pipeline ${pipeline} falhou em ${branch}`,
    prTo: (title: string, environment: EnvironmentId) => `${title} (PR para ${ENV[environment]})`,
    waitingOn: (task: string, who: string) => `${task}: esperando ${who}`,
    finished: (task: string) => `Concluiu ${task}`,
    summaryTitle: (now: Date) => `Resumo da daily de ${shortDate(now)}`,
    afterDaily: 'Para tratar depois da daily:',
    asked: 'Resumo da daily',
  },

  retro: {
    open: 'Retrospectiva',
    openHint: 'Os números da sprint e 3 perguntas para a conversa',
    title: 'Retrospectiva',
    intro: 'Como foi trabalhar na sprint, com dados e não de memória: o que entrou, onde esperou, o que voltou e como produção ficou.',
    periodLabel: 'Sprint de',
    period: (days: number) => `${days} dias`,
    make: 'Montar a retrospectiva',
    remake: 'Montar de novo',
    making: 'Montando…',
    closed: 'cards entregues',
    closedDiff: (before: number) => `antes: ${before}`,
    reviewWait: 'dias esperando revisão',
    reworks: 'bugs que voltaram',
    production: 'erros e Subidas com problema',
    reviewWaitValue: (value: number) => decimal(value),
    forTalk: 'Para conversar',
    byAi: 'Perguntas escritas pelo Copilot, com os números acima.',
    byRules: 'Perguntas pela regra, a partir dos números. O Copilot pode reescrever.',
    rewrite: 'Reescrever com o Copilot',
    rewriting: 'Reescrevendo…',
    noAi: 'Sem o Copilot agora: ficam as perguntas pela regra.',
    agreementTitle: 'O combinado desta retro',
    agreementHint: 'Na próxima retro, o Maestro mostra se melhorou.',
    agreementLabel: 'O que o time combinou',
    agreementPlaceholder: 'Ex.: PR pequeno, até 400 linhas',
    metricLabel: 'Como medir',
    metric: METRIC,
    saveAgreement: 'Guardar o combinado',
    agreementSaved: 'Combinado guardado. Na próxima retro aparece se melhorou.',
    previousTitle: 'O combinado da última retro',
    previous: (text: string, metric: string, before: number, now: number) => `“${text}”: ${metric} foi de ${decimal(before)} para ${decimal(now)}.`,
    better: { true: 'Melhorou', false: 'Piorou', null: 'Ficou igual' },
    empty: 'Ainda não há registro suficiente: a conta começa quando as tarefas passam pelo Maestro.',
    textTitle: (from: string, to: string) => `Retrospectiva de ${day(from)} a ${day(to)}`,
    forTalkText: 'Para conversar:',
    asked: 'Retrospectiva da sprint',
    facts: {
      closed: (now: number, before: number) => `${plural(now, '1 card entregue', `${now} cards entregues`)} (antes: ${before})`,
      reviewWait: (days: number) => `Em média ${decimal(days)} ${days === 1 ? 'dia útil' : 'dias úteis'} esperando revisão por card`,
      reworks: (count: number) => (count === 0 ? 'Nenhum bug voltou de uma entrega' : plural(count, '1 bug voltou de uma entrega', `${count} bugs voltaram de entregas`)),
      production: (incidents: number, troubled: number) =>
        incidents === 0 && troubled === 0 ? 'Nenhum erro em produção nem Subida com problema' : `${plural(incidents, '1 erro em produção', `${incidents} erros em produção`)}, ${plural(troubled, '1 Subida com problema', `${troubled} Subidas com problema`)}`,
      bottleneck: (step: string, share: number) => `Onde mais esperou: “${step}” (${share}% da espera)`,
      agreement: (text: string, metric: string, before: number, now: number) => `Combinado anterior “${text}”: ${metric} de ${decimal(before)} para ${decimal(now)}`,
    },
    questions: {
      agreement: (text: string, metric: string, before: number, now: number, better: boolean | null) =>
        `Combinado da última retro (“${text}”): ${metric} foi de ${decimal(before)} para ${decimal(now)}. ${better === true ? 'O que ajudou e mantemos?' : better === false ? 'Por que não funcionou?' : 'Vale continuar?'}`,
      bottleneck: (step: string, share: number) => `${share}% da espera foi na etapa “${step}”. O que faz o trabalho parar ali?`,
      reworks: (count: number) => (count === 1 ? 'Um bug voltou de uma entrega. O que deixou ele passar?' : `${count} bugs voltaram de entregas. O que eles têm em comum?`),
      production: (incidents: number, troubled: number) =>
        incidents > 0 ? `Tivemos ${plural(incidents, '1 erro', `${incidents} erros`)} em produção. Havia sinal antes?` : `${plural(troubled, '1 Subida teve', `${troubled} Subidas tiveram`)} problema. O que conferir antes de subir?`,
      fewer: (now: number, before: number) => `Entregamos ${now} cards, contra ${before} antes. O que segurou?`,
      repeat: 'O que deu certo e vale repetir na próxima sprint?',
      stop: 'O que atrapalhou e dá para parar de fazer?',
      oneThing: 'Se fosse mudar uma coisa só, qual seria?',
    },
  },

  card: {
    open: 'Cartão de entrega',
    openHint: 'Para comemorar com o time e com quem pediu',
    title: 'Cartão de entrega',
    intro: 'Um cartão com o que entrou e quem pediu, pronto para o grupo do time. Postar espera o seu “Aprovar”; copiar a imagem é na hora.',
    pick: 'Subida',
    deliveredOn: (iso: string) => `Entregue em ${day(iso)}`,
    headline: (count: number, system?: string) => `${plural(count, '1 melhoria', `${count} melhorias`)} no ar${system ? ` em ${system}` : ''}`,
    changes: (count: number) => plural(count, 'melhoria', 'melhorias'),
    askedBy: (count: number) => plural(count, 'área pediu', 'áreas pediram'),
    errors: (count: number) => plural(count, 'erro após subir', 'erros após subir'),
    copyImage: 'Copiar imagem',
    imageCopied: 'Imagem copiada. Cole no Teams ou no e-mail.',
    imageFailed: 'Não deu para copiar a imagem. Use “Baixar”.',
    download: 'Baixar',
    fileName: (release: string) => `maestro-entrega-${release.replace(/[^a-z0-9-]+/gi, '-')}.png`,
    none: 'Nenhuma Subida terminou bem nos últimos 7 dias. O cartão aparece quando uma Subida vai ao ar sem problema.',
    asked: 'Cartão de entrega',
    nowTitle: (release: string) => `A Subida ${release} foi ao ar bem: comemorar com o time?`,
    nowKind: 'Entrega',
    nowWhy: 'Um cartão com o que entrou e quem pediu, para o grupo do time. Postar espera o seu “Aprovar”.',
    nowAction: 'Ver o cartão',
    text: (card: DeliveryCard) =>
      [
        `Entregue em ${day(card.liveAt)}: ${card.headline}`,
        ...card.lines.map((line) => `- ${line}`),
        '',
        `${card.changes} ${plural(card.changes, 'melhoria', 'melhorias')} · ${card.askedBy} ${plural(card.askedBy, 'área pediu', 'áreas pediram')}${card.errors === undefined ? '' : ` · ${card.errors} ${plural(card.errors, 'erro após subir', 'erros após subir')}`}`,
        ...(card.askers.length > 0 ? [`Obrigado, ${card.askers.join(', ')}!`] : []),
      ].join('\n'),
  },
};
