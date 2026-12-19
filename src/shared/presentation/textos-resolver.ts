/**
 * As palavras de "Resolver com o agente" (`domain/ai/agent-solve`, `t.resolver`):
 * as perguntas antes de começar (a branch e a pendência) e a linha "Antes de
 * começar" da Sala. Frases curtas, botões que dizem o que acontece.
 */

export const resolverTexts = {
  /** O botão, na tarefa, na tela Tarefas e na Sala. */
  open: 'Resolver com o agente',
  openFor: (title: string) => `Resolver com o agente: ${title}`,
  hint: 'O agente pergunta de qual branch partir e se falta alguma resposta antes de começar.',

  /* ------------------------------------------------------------- o modal */
  title: 'Resolver com o agente?',
  intro: (kind: string) => `Este card parece ser ${kind.toLowerCase()}. Antes de o agente começar, duas perguntas.`,
  branchLabel: 'De qual branch o agente parte?',
  branchPrefix: 'O agente parte de ',
  branchKept: 'A tarefa já começou: o agente usa a branch dela.',
  pendingLabel: 'Falta alguma resposta ou alguém para consultar antes?',
  pendingNo: 'Não, pode começar',
  pendingYes: 'Sim, esperar antes',
  found: 'A leitura do card deixou estas dúvidas:',
  who: 'Quem pode responder',
  whoHint: 'Uma pessoa ou um time. Opcional.',
  what: 'O que falta',
  whatPlaceholder: 'Ex.: confirmar com o financeiro se o desconto vale para boleto vencido',
  whatNeeded: 'Escreva o que falta, ou diga quem pode responder.',
  cardState: (to: string) => `Pôr o card em "${to}" no Azure`,
  cardStateHint: 'Vai para "Para aprovar" no sino: o card só muda quando você aprovar.',
  cardStateLoading: 'Lendo os estados do card no Azure…',
  noPendingState: 'O board deste card não tem um estado de pendente. A pendência fica guardada só no Maestro.',
  noCard: 'A tarefa não tem card no Azure. A pendência fica guardada só no Maestro.',
  start: 'Começar com o agente',
  wait: 'Deixar pendente',
  started: (name: string) => `${name} começou a partir da branch escolhida. Acompanhe na tarefa.`,
  waiting: 'Pendência guardada. Ela aparece no Dashboard, em "Antes de começar".',
  waitingWithCard: 'Pendência guardada. A mudança do card espera você em "Para aprovar".',

  /** O motivo do pedido "Para aprovar" do card. */
  request: (who?: string) => (who ? `Esperando ${who} responder antes de o agente começar.` : 'Falta uma resposta antes de o agente começar.'),

  /* ----------------------------------------------------------- histórico */
  history: {
    asked: 'Resolver com o agente: sem pendência, o agente começou.',
    waiting: (who?: string) => (who ? `Resolver com o agente: esperando ${who} antes de começar.` : 'Resolver com o agente: pendência antes de começar.'),
    answered: 'Pendência respondida: o agente começou.',
    answeredWith: (answer: string) => `Pendência respondida: “${answer}”. O agente começou.`,
    dropped: 'Pendência de "Resolver com o agente" retirada.',
  },

  /* ------------------------------------------------------------- na Sala */
  room: {
    title: 'Antes de começar',
    intro: (count: number) => (count === 1 ? '1 tarefa espera uma resposta para o agente começar.' : `${count} tarefas esperam uma resposta para o agente começar.`),
    waitingFor: (who: string) => `esperando ${who}`,
    noWho: 'falta uma resposta',
    from: 'O agente parte de ',
    less: 'Mostrar menos',
    cardAsked: (to: string) => `card para "${to}" em Para aprovar`,
    start: 'Pode começar',
    startFor: (title: string) => `Pode começar: ${title}`,
    copy: 'Copiar pergunta',
    copied: 'Pergunta copiada. Cole no Teams ou no e-mail.',
    drop: 'Tirar pendência',
    dropped: 'Pendência retirada. O agente não começou.',
    open: 'Abrir tarefa',
    more: (count: number) => (count === 1 ? 'mais 1' : `mais ${count}`),
    startedToast: 'O agente começou. Acompanhe na tarefa.',
    /** A resposta que destrava: opcional, vira memória do Maestro. */
    answer: 'O que responderam?',
    answerPlaceholder: 'O que responderam? (opcional, fica na memória)',
    answerFor: (title: string) => `O que responderam sobre: ${title}`,
  },

  /** Na tela da tarefa e no detalhe da tela Tarefas. */
  task: {
    waiting: (who?: string) => (who ? `Antes de o agente começar: esperando ${who}.` : 'Antes de o agente começar: falta uma resposta.'),
  },
};
