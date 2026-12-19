import type { SwitchWhy, TodayReason } from '../domain/control/thread';

/**
 * As palavras de "uma coisa por vez" (`domain/control/thread`, `t.foco`): o
 * próximo passo, trocar de tarefa com o fio guardado, voltar, anotar para
 * depois, as tarefas de hoje, o tempo visível e os avisos juntos. Regras da
 * casa: frases curtas, botões dizem o que acontece, nada de culpa ("atrasado",
 * "parado") e vermelho só para produção.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/** "25 min", "1 h", "1 h 20 min". */
export function minutesWord(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

const ref = (task: { cardId?: number; title: string }): string => (task.cardId === undefined ? task.title : `#${task.cardId} ${task.title}`);

export const focoTexts = {
  /** Ajustes › Tarefa em que você está. */
  settings: {
    oneThing: 'Uma coisa por vez',
    oneThingHint:
      'O Dashboard mostra a tarefa em que você está, o próximo passo e as de hoje. O resto fica a um clique. Os avisos que não são urgentes chegam juntos nos horários abaixo.',
    noticeTimes: 'Avisos juntos',
    noticeTimesHint: 'Erros em produção, Subidas e pedidos urgentes chegam na hora. O resto espera estes horários ou o fim do bloco de foco.',
    addTime: 'Mais um horário',
    removeTime: (time: string) => `Tirar ${time}`,
    timeLabel: (index: number) => `Horário ${index + 1}`,
  },

  /** A Sala com "uma coisa por vez" ligado. */
  room: {
    label: 'Uma coisa por vez',
    nothing: 'Nenhuma tarefa agora. Escolha uma das de hoje ou abra Minhas tarefas.',
    pickToday: 'Escolher as de hoje',
    today: 'Hoje',
    afterThis: 'Depois desta',
    minimal: 'só esta, num dia difícil',
    rest: (count: number) => plural(count, '1 tarefa guardada fora das de hoje', `${count} tarefas guardadas fora das de hoje`),
    seeAll: 'Ver todas',
    changeToday: 'Trocar as de hoje',
    switchTo: 'Trocar para esta',
    startThis: 'Começar esta',
    production: (count: number) => plural(count, '1 erro em produção agora', `${count} erros em produção agora`),
    productionSee: 'Ver',
    whole: 'Ver o Dashboard inteiro',
    wholeHint: 'Mostra todos os blocos do Dashboard. "Uma coisa por vez" continua ligado.',
    back: 'Voltar para uma coisa por vez',
  },

  /** O próximo passo pequeno, no cartão da tarefa atual. */
  step: {
    label: 'Próximo passo',
    none: 'Sem próximo passo ainda.',
    byAi: 'sugerido pelo Copilot',
    suggest: 'Sugerir',
    suggestHint: 'O Copilot lê o card, o onde parei e o que a branch muda, e sugere um passo de até 15 minutos.',
    suggesting: 'Pensando no passo…',
    write: 'Escrever',
    edit: 'Mudar',
    placeholder: 'Ex.: Rodar os testes do limite e conferir o caso das 22h',
    save: 'Guardar passo',
    done: 'Feito, qual o próximo?',
    doneOk: 'Feito. Anotado no "Feito hoje".',
    doneNext: (step: string) => `Feito. Próximo: ${step}`,
    noAi: 'Sem o Copilot agora. Escreva o passo você mesmo.',
  },

  /** O modal antes de trocar de tarefa (ideia 4). */
  switch: {
    title: 'Antes de trocar de tarefa',
    saveTitle: 'Guardar onde você parou',
    intro: (from: { cardId?: number; title: string }, to: { cardId?: number; title: string }) => `Você está em ${ref(from)} e vai para ${ref(to)}. Guarde o fio para voltar sem esforço.`,
    saveIntro: (from: { cardId?: number; title: string }) => `Você está em ${ref(from)}. Guarde o fio para voltar sem esforço.`,
    drafting: 'O Copilot está lendo o que a branch mudou…',
    byAi: 'Sugerido pelo Copilot. Confira antes de guardar.',
    noteLabel: 'Onde você parou',
    notePlaceholder: 'Ex.: A validação do valor está pronta. Falta o teste do horário.',
    stepLabel: 'Próximo passo, quando voltar',
    stepPlaceholder: 'Ex.: Rodar os testes do limite',
    whyLabel: 'Por que trocou?',
    why: {
      priority: 'A prioridade mudou',
      urgent: 'Apareceu algo urgente',
      request: 'Um pedido de alguém',
      stuck: 'Travei nesta',
      other: 'Outro motivo',
    } satisfies Record<SwitchWhy, string>,
    keepsHint: 'Esta tarefa fica guardada para você voltar quando a outra acabar.',
    confirm: 'Guardar e trocar',
    confirmSave: 'Guardar',
    skip: 'Trocar sem guardar',
    saved: 'Fio guardado.',
    savedSwitched: (to: string) => `Fio guardado. Agora: ${to}.`,
    codeStays: 'O código não muda: o que está na branch continua lá.',
  },

  /** "Voltar para onde estava" (ideia 5). */
  parked: {
    line: (task: { cardId?: number; title: string }, forTask?: { cardId?: number; title: string }) =>
      forTask ? `Você deixou ${ref(task)} para atender ${ref(forTask)}.` : `Você deixou ${ref(task)} para atender outra coisa.`,
    done: (task: { cardId?: number; title: string }, forTask?: { cardId?: number; title: string }) =>
      forTask ? `${ref(forTask)} terminou. Voltar para ${ref(task)}?` : `Voltar para ${ref(task)}?`,
    back: 'Voltar',
    backFor: (title: string) => `Voltar para ${title}`,
    drop: 'Não vou voltar',
    dropped: 'Tudo bem. Ela continua em Minhas tarefas.',
  },

  /** "Anotar para depois" (ideia 7). */
  later: {
    button: 'Anotar para depois',
    label: 'O que você quer lembrar depois?',
    placeholder: 'Ex.: Ver aquele log do boleto',
    save: 'Anotar',
    saved: 'Anotado. Está em "Para depois".',
    title: 'Para depois',
    line: (count: number) => plural(count, '1 anotação para depois', `${count} anotações para depois`),
    open: 'Ver',
    intro: 'O que você anotou sem sair da tarefa. Transforme em pedido, ou apague quando não precisar mais.',
    empty: 'Nada anotado. No cartão da tarefa atual, "Anotar para depois" guarda uma ideia sem você sair do que está fazendo.',
    toRequest: 'Virar pedido',
    drop: 'Apagar',
    dropFor: (text: string) => `Apagar "${text}"`,
    fromTask: (title: string) => `anotado em ${title}`,
  },

  /** As tarefas de hoje (ideia 2) e "a ordem mudou" (ideia 6). */
  today: {
    title: 'As de hoje',
    intro: 'Escolha até três tarefas para hoje. O resto fica guardado, sem sumir. O Maestro sugeriu estas pelo prazo, pela prioridade e pelo que já está em andamento.',
    introAi: 'O Copilot escolheu pelo que você está fazendo: as sessões do VS Code, os commits e os cards. Confira e comece; o resto fica guardado, sem sumir.',
    thinking: 'O Copilot está olhando suas sessões do VS Code, os commits e os cards…',
    byAi: 'escolhido pelo Copilot',
    count: (chosen: number, max: number) => `${chosen} de ${max}`,
    full: 'Já são três. Tire uma para pôr outra.',
    minimalLabel: 'Num dia difícil, só esta',
    minimalHint: 'O plano mínimo: se o dia apertar, esta basta.',
    showAll: (count: number) => `Ver as outras ${count}`,
    showLess: 'Mostrar menos',
    confirm: 'Começar o dia com estas',
    skip: 'Hoje não',
    saved: 'Pronto. O Dashboard mostra as de hoje.',
    reason: {
      current: 'você está nela',
      urgent: 'urgente',
      overdue: 'o prazo já passou',
      'due-today': 'vence hoje',
      'release-today': 'tem Subida hoje',
      'in-session': 'você mexeu nela no VS Code',
      'due-soon': 'vence logo',
      doing: 'em andamento',
      'waiting-me': 'esperando você',
      todo: 'a fazer',
    } satisfies Record<TodayReason, string>,
    order: (task: { cardId?: number; title: string }, reason: string) => `A ordem mudou: ${ref(task)} pede atenção (${reason}).`,
    orderAccept: 'Pôr entre as de hoje',
    orderKeep: 'Manter como está',
    orderAccepted: 'Entrou em primeiro. A última das de hoje ficou guardada.',
    orderKept: 'Mantido. Não pergunto de novo hoje.',
  },

  /** Tempo visível e "ainda é a mais importante?" (ideia 8). */
  time: {
    untilMeeting: (left: string, clock: string, subject: string) => `Faltam ${left} até ${subject} às ${clock}`,
    untilEnd: (left: string) => `Faltam ${left} para o fim do seu dia`,
    untilFocus: (left: string) => `Faltam ${left} no bloco de foco`,
    after: 'Fora do horário de trabalho',
    still: (title: string, time: string) => `Você está em ${title} há ${time}. Ainda é a mais importante?`,
    stillYes: 'Sim, continuar',
    stillChange: 'Trocar',
    stillOk: 'Ótimo. Pergunto de novo daqui a 1 h 30 min.',
  },

  /** Antes da reunião (ideia 10). */
  meeting: {
    soon: (clock: string, subject: string) => `${subject} às ${clock}. Quer guardar onde parou?`,
    save: 'Guardar onde parei',
    noticeTitle: (minutes: number) => `Reunião em ${minutes} min`,
    noticeBody: (title: string) => `Quer guardar onde parou em ${title}? Clique para guardar.`,
  },

  /** Ao voltar depois de um tempo longe (ideia 11). */
  resume: {
    title: 'Onde você estava',
    away: (minutes: number) => `Você ficou ${minutesWord(minutes)} longe.`,
    stopped: 'Onde parou',
    noStopped: 'Sem "onde parei" guardado.',
    step: 'Próximo passo',
    noStep: 'Sem próximo passo. Escreva um no cartão da tarefa.',
    changed: 'Mudou nesse tempo',
    nothingChanged: 'Nada mudou nesta tarefa enquanto você esteve longe.',
    keepGoing: 'Continuar',
    other: 'Escolher outra',
  },

  /** "Feito hoje", sem pedir nada (ideia 12). */
  done: {
    title: 'Feito hoje',
    line: (count: number) => plural(count, '1 coisa feita hoje', `${count} coisas feitas hoje`),
    finished: (title: string) => `Terminou ${title}`,
    open: 'Ver',
    hide: 'Esconder',
  },

  /** Os avisos juntos (ideia 9). */
  batch: {
    title: (clock: string) => `Avisos das ${clock}`,
    body: (count: number, first: string) => plural(count, `1 aviso esperou: ${first}`, `${count} avisos esperaram. O primeiro: ${first}`),
    held: (clock: string) => `Os avisos que não são urgentes chegam às ${clock}.`,
  },
} as const;
