import type { TaskStage } from '../domain/tasks/model';

/**
 * As palavras de "Parado e prazos" (`t.followUp`) e do modo foco
 * (`t.focusMode`). Mesmas regras da casa: frases curtas, botões dizem o que
 * acontece.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);
const days = (count: number): string => plural(count, '1 dia', `${count} dias`);

const STAGE_NOW: Record<TaskStage, string> = {
  todo: 'ainda não comecei',
  doing: 'está em andamento',
  homologation: 'está em homologação',
  ready: 'está pronta para produção',
  done: 'está pronta',
};

export const followUpTexts = {
  title: 'Parado e prazos',
  hint: 'O que vence, o que espera alguém e o que ninguém mexe',
  empty: 'Nada vencendo nem travado. Quando um pedido chegar perto do prazo ou uma tarefa ficar esperando alguém, aparece aqui.',
  /** O que cada motivo diz, na linha de baixo. */
  reason: {
    cardMoved: (card: number, from: string, to: string, done: boolean) => (done ? `#${card} ficou pronto (${from} → ${to}): pode destravar` : `#${card} andou: ${from} → ${to}`),
    overdue: (count: number) => `o prazo era há ${days(count)}`,
    dueSoon: (count: number, guessed: boolean) => `${count === 0 ? 'vence hoje' : count === 1 ? 'vence amanhã' : `vence em ${days(count)}`}${guessed ? ' (prazo sugerido)' : ''}`,
    waiting: (who: string, count: number) => (count === 0 ? `travada por ${who} desde hoje` : `travada por ${who} há ${days(count)}`),
    nudged: (count: number) => (count === 0 ? 'cobrado hoje' : `cobrado há ${days(count)}`),
    stalled: (count: number) => `sem mexer há ${days(count)}`,
  },
  nudge: 'Copiar cobrança',
  nudgeFor: (who: string, task: string) => `Copiar cobrança para ${who} sobre ${task}`,
  nudgeCopied: (who: string) => `Cobrança para ${who} copiada. Cole no Teams.`,
  headsUp: 'Avisar quem pediu',
  headsUpFor: (who: string, task: string) => `Copiar aviso para ${who} sobre o prazo de ${task}`,
  headsUpCopied: (who: string) => `Aviso para ${who} copiado. Cole no Teams.`,
  seen: 'Entendi',
  seenFor: (task: string) => `Entendi que o card de ${task} andou`,
  unblock: 'Destravar',
  unblockFor: (task: string) => `Destravar ${task}`,
  unblocked: 'Destravada: a tarefa não espera mais ninguém.',
  open: 'Abrir',
  preview: 'Ver o texto',
  copy: 'Copiar',
  copyFailed: 'Não deu para copiar. Selecione o texto e copie com Ctrl C.',
  previewTitle: (who: string) => `Mensagem para ${who}`,
  previewHint: 'Revise antes de colar. Nada é enviado pelo Maestro.',
  filter: { all: 'Tudo', due: 'Prazo', waiting: 'Esperando', stalled: 'Parado' },
  filterLabel: 'Mostrar',

  /** O texto da cobrança, pronto para colar no Teams. */
  nudgeText: (input: {
    name: string;
    task: string;
    what?: string;
    card?: { id: number; title: string; state: string };
    days: number;
    due?: { day: string; late: boolean };
    again: boolean;
  }) => {
    const waiting = input.card ? `o card #${input.card.id} (${input.card.title}), que ainda está em ${input.card.state}` : input.what ? input.what : 'o seu retorno';
    const since = input.days <= 0 ? '' : input.days === 1 ? ' desde ontem' : ` há ${days(input.days)}`;
    const due = input.due ? (input.due.late ? ` Ela já passou do prazo (${input.due.day}).` : ` O prazo dela é ${input.due.day}.`) : '';
    const opening = input.again ? `Oi, ${input.name}! Passando de novo sobre` : `Oi, ${input.name}! Tudo bem? Estou com`;
    return `${opening} a tarefa ${input.task}: ela está esperando ${waiting}${since}.${due} Consegue me dizer uma previsão? Se precisar de algo de mim, me avisa. Obrigado!`;
  },

  /** O aviso para quem pediu, quando o prazo chega perto ou passa. */
  headsUpText: (input: { name: string; task: string; day: string; late: boolean; stage: TaskStage; waitingOn?: string }) => {
    const when = input.late ? `O prazo era ${input.day} e ainda não terminei.` : `O prazo é ${input.day}.`;
    const why = input.waitingOn ? ` Ela está esperando ${input.waitingOn}, e já cobrei.` : ` Ela ${STAGE_NOW[input.stage]}.`;
    return `Oi, ${input.name}! Uma atualização sobre ${input.task}: ${when}${why} Te aviso assim que andar.`;
  },

  day: { today: 'hoje', tomorrow: 'amanhã', yesterday: 'ontem' },

  history: {
    waiting: (who: string) => `Esperando ${who}.`,
    waitingCard: (who: string, card: number, title: string) => `Esperando ${who}: card #${card} (${title}).`,
    unblocked: (who: string) => `Não espera mais ${who}.`,
    nudged: (who: string) => `Cobrança para ${who} copiada.`,
    cardMoved: (card: number, from: string, to: string) => `O card #${card} andou: ${from} → ${to}.`,
  },

  /** O aviso do sistema operacional. */
  notice: {
    dueTitle: (count: number) => plural(count, 'Prazo perto', `${count} prazos perto`),
    dueOne: (title: string, when: string) => `${title}: ${when}.`,
    due: (day: string) => `vence ${day}`,
    late: (day: string) => `passou do prazo (${day})`,
    dueMany: (titles: string) => `${titles}. Abra o Dashboard para ver e avisar quem pediu.`,
    movedTitle: 'Um card que você espera andou',
    moved: (card: number, from: string, to: string, task: string) => `#${card}: ${from} → ${to}. É o que trava "${task}".`,
    doneTitle: 'O card que você esperava ficou pronto',
  },

  /** A janela para marcar que a tarefa espera alguém. */
  dialog: {
    open: 'Esperando alguém',
    openFor: (task: string) => `Marcar que ${task} está esperando alguém`,
    title: 'Esta tarefa está esperando alguém?',
    intro: 'Diga quem, e o que falta. Se for um card de outro projeto ou time, ponha o número: o Maestro vigia o card e avisa quando ele andar.',
    who: 'Quem',
    whoHint: 'Uma pessoa ou um time. Com um card, pode deixar em branco: vale com quem o card está.',
    whoPlaceholder: 'Ex.: Paula, time de Pagamentos',
    what: 'O que falta (opcional)',
    whatPlaceholder: 'Ex.: a API de boletos em homologação',
    card: 'Card de outro time (opcional)',
    cardHint: 'O número do card no Azure DevOps, ou o endereço dele.',
    cardPlaceholder: 'Ex.: 7120',
    cardNotConnected: 'Conecte o Azure DevOps para o Maestro vigiar um card.',
    checking: 'Lendo o card…',
    save: 'Marcar como travada',
    cancel: 'Cancelar',
    needWho: 'Diga quem a tarefa espera, ou o número de um card.',
    badCard: 'Isso não parece o número de um card. Use só os dígitos, como 5120, ou cole o endereço do card.',
    cardFailed: (why: string) => `Não deu para ler o card: ${why}`,
    saved: (who: string) => `Marcada como travada por ${who}.`,
  },

  /** O que aparece na tarefa enquanto ela espera. */
  banner: {
    waiting: (who: string, count: number) => (count === 0 ? `Travada por ${who} desde hoje.` : `Travada por ${who} há ${days(count)}.`),
    card: (id: number, state: string, assignedTo?: string) => `Card #${id} em ${state}${assignedTo ? `, com ${assignedTo}` : ''}.`,
    checked: (when: string) => `Conferido ${when}.`,
    problem: (why: string) => `A última leitura do card não deu: ${why}`,
    chip: (who: string) => `travada por ${who}`,
  },

  /** O prazo que o Maestro deu, quando o pedido não dizia. */
  guessed: 'prazo sugerido',
  guessedHint: 'O pedido não dizia quando precisa. O Maestro deu este prazo pelo tamanho: rápido, 2 dias úteis; demorado, 10. Mude na tarefa quando quiser.',
} as const;

export const focusModeTexts = {
  start: 'Foco por 1h',
  startHint: 'Segura os avisos, marca o bloco no seu calendário e mostra só a tarefa atual. No fim, entrega o que chegou de uma vez.',
  choose: 'Escolher a duração do foco',
  minutes: (count: number) => (count % 60 === 0 ? `${count / 60} h` : count > 60 ? `${Math.floor(count / 60)} h ${count % 60} min` : `${count} min`),
  startFor: (label: string) => `Foco por ${label}`,
  title: 'Modo foco',
  badge: (time: string) => `Foco até ${time}`,
  until: (time: string) => `até ${time}`,
  left: (minutes: number) => (minutes <= 1 ? 'falta 1 min' : minutes < 60 ? `faltam ${minutes} min` : `faltam ${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`),
  end: 'Terminar foco',
  held: (count: number) => (count === 0 ? 'Nenhum aviso esperando ainda.' : plural(count, '1 aviso esperando o fim do foco.', `${count} avisos esperando o fim do foco.`)),
  heldHint: 'Os avisos do Windows e o canto da tela esperam. Produção com problema avisa mesmo assim.',
  noTask: 'Nenhuma tarefa atual. Escolha uma para focar:',
  pick: 'Focar nesta',
  calendar: {
    marked: 'Bloco marcado no seu calendário.',
    marking: 'Marcando o bloco no seu calendário…',
    none: 'Sem calendário conectado: o bloco fica só no Maestro.',
    failed: (why: string) => `Não deu para marcar no calendário: ${why}`,
    noPermission: 'o aplicativo do Maestro no Entra ID precisa da permissão Calendars.ReadWrite. Peça à TI.',
    subject: 'Foco (Maestro)',
    body: 'Bloco de foco marcado pelo Maestro. Os avisos esperam até o fim.',
  },
  summary: {
    title: 'Enquanto você estava em foco',
    hint: (from: string, to: string) => `De ${from} a ${to}`,
    empty: 'Nada chegou. Pode seguir.',
    seen: 'Visto',
    kinds: {
      request: (count: number) => plural(count, '1 pedido', `${count} pedidos`),
      pending: (count: number) => plural(count, '1 pendência', `${count} pendências`),
      card: (count: number) => plural(count, '1 card novo', `${count} cards novos`),
      'card-change': (count: number) => plural(count, '1 card mudou', `${count} cards mudaram`),
      'card-message': (count: number) => plural(count, '1 comentário em card', `${count} comentários em cards`),
      'waiting-card': (count: number) => plural(count, '1 card que você espera andou', `${count} cards que você espera andaram`),
      review: (count: number) => plural(count, '1 PR para revisar', `${count} PRs para revisar`),
      pipeline: (count: number) => plural(count, '1 pipeline quebrou', `${count} pipelines quebraram`),
    },
    label: {
      request: 'Pedido',
      pending: 'Pendência',
      card: 'Card novo',
      'card-change': 'Card mudou',
      'card-message': 'Comentário',
      'waiting-card': 'Card andou',
      review: 'PR',
      pipeline: 'Pipeline',
    },
  },
  notice: {
    title: 'Fim do foco',
    nothing: 'Nada chegou enquanto você focava.',
    body: (what: string) => `Chegou: ${what}. Abra o Dashboard para ver.`,
  },
  started: (time: string) => `Foco até ${time}. Os avisos esperam.`,
  ended: 'Foco encerrado.',
} as const;
