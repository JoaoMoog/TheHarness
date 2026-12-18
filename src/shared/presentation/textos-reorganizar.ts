import type { ReorgCard, ReorgSignal, ReorgWords } from '../domain/tasks/reorganize';

/**
 * As palavras de "Reorganizar o board" (16/12): o Maestro conversa como um PO,
 * passa card a card pelo que está desatualizado e deixa as mudanças para a
 * pessoa aprovar.
 */

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const ref = (card: Pick<ReorgCard, 'cardId' | 'title'>): string => `#${card.cardId} “${card.title}”`;
const days = (n: number): string => plural(n, 'dia', 'dias');

/** As perguntas e os botões, como o PO falaria. */
export const reorgWords: ReorgWords = {
  ask(signal: ReorgSignal, card: ReorgCard): string {
    switch (signal) {
      case 'live-open':
        return `O ${ref(card)} já está em produção, mas o card segue em “${card.state}”. Posso concluir?`;
      case 'children-done':
        return `Tudo o que está dentro do ${ref(card)} já fechou, e ele segue em “${card.state}”. Concluo ele também?`;
      case 'started-not-moved':
        return `Você já começou o ${ref(card)}, mas o card ainda está em “${card.state}”. Passo para em andamento?`;
      case 'idle':
        return `O ${ref(card)} está em “${card.state}” e nada acontece nele há ${days(card.idleDays)}. Como ele está?`;
      case 'rtb-twin':
        return `O ${ref(card)} parece repetir outro card de RTB. Fecho um dos dois?`;
      case 'loose':
        return `O ${ref(card)} está solto no board, sem ninguém acima dele na árvore. Coloco dentro de qual?`;
      case 'thin':
        return card.summary.trim()
          ? `O ${ref(card)} diz pouco sobre o que entregar. Escrevi uma descrição e critérios de aceite a partir do que ele já tem: quer usar?`
          : `O ${ref(card)} está sem descrição. Escrevi uma, com critérios de aceite, a partir do título e de onde ele fica: quer usar?`;
    }
  },
  option: {
    done: (to) => `Concluir (vai para “${to}”)`,
    start: (to) => `Mover para “${to}”`,
    back: (to) => `Voltar para a fila (“${to}”)`,
    under: (title) => `Dentro de ${title}`,
    detail: 'Usar a descrição nova',
    keep: 'Deixar como está',
    stillDoing: 'Ainda estou fazendo',
    notMine: 'Não sou responsável',
  },
  twin: {
    ask: (card, other, shared) =>
      `O ${ref(card)} e o ${ref(other)} são de RTB e falam da mesma coisa (${shared.join(', ')}). Quer fechar este e continuar no outro?`,
    closeThis: (other) => `Fechar este e seguir no #${other.cardId}`,
    closeOther: (other) => `Fechar o #${other.cardId} e seguir neste`,
    different: 'São coisas diferentes',
    why: (other) => `Repetia o RTB #${other.cardId}.`,
    note: (other) => `RTB repetido: o trabalho continua no #${other.cardId} “${other.title}”.`,
  },
  why(signal: ReorgSignal, card: ReorgCard): string {
    switch (signal) {
      case 'live-open':
        return 'Já está em produção.';
      case 'children-done':
        return 'Tudo dentro dele já fechou.';
      case 'started-not-moved':
        return 'O trabalho já começou.';
      case 'idle':
        return `Sem mexer há ${days(card.idleDays)}.`;
      case 'rtb-twin':
        return 'Outro card de RTB já cuida disso.';
      case 'loose':
        return 'Estava solto na árvore.';
      case 'thin':
        return 'Tinha pouca descrição.';
    }
  },
};

export const reorganizeTexts = {
  /** O botão ao lado de "Minhas tarefas" e o título do modal. */
  open: 'Reorganizar',
  openHint: 'O Maestro revisa os seus cards no Azure com você, como um PO, e propõe o que mudar. Nada muda sem o seu ok.',
  title: 'Reorganizar o board',
  /** O nome do lote em "Para aprovar". */
  batchName: 'Reorganizar o board',
  lotTitle: (n: number) => `Reorganizar o board · ${plural(n, 'mudança', 'mudanças')}`,
  /** O botão do rodapé da conversa. */
  seeChanges: (n: number) => (n === 0 ? 'Nenhuma mudança ainda' : `Ver ${plural(n, 'mudança', 'mudanças')}`),
  reading: 'Lendo os seus cards no Azure…',
  offline: 'Ligue o Azure DevOps em Conexões para o Maestro ler os seus cards.',
  noCards: 'Você não tem cards abertos no Azure agora. Se falta algum, conte abaixo e eu proponho.',
  /** O panorama pelas regras, quando a IA não escreveu. */
  overview(counts: { cards: number; doing: number; todo: number; idle: number; live: number; loose: number; thin: number }): string {
    const parts = [
      `Você tem ${plural(counts.cards, 'card aberto', 'cards abertos')}: ${counts.doing} em andamento e ${counts.todo} para fazer.`,
      counts.live > 0 ? `${plural(counts.live, 'já está', 'já estão')} em produção e ainda aberto${counts.live === 1 ? '' : 's'}.` : '',
      counts.idle > 0 ? `${plural(counts.idle, 'está parado', 'estão parados')} há mais de duas semanas.` : '',
      counts.loose > 0 ? `${plural(counts.loose, 'está solto', 'estão soltos')} na árvore.` : '',
      counts.thin > 0 ? `${plural(counts.thin, 'tem', 'têm')} pouca descrição.` : '',
    ].filter(Boolean);
    return parts.join(' ');
  },
  allGood: 'Está tudo em dia: nenhum card parado, solto ou desatualizado.',
  startQuestions: (n: number) => `Vou passar por ${plural(n, 'ponto', 'pontos')} com você. Responda com os botões, ou escreva (ou fale) do seu jeito.`,
  byAi: (model?: string) => (model ? `Panorama escrito pelo Copilot (${model.split('#')[0]}).` : 'Panorama escrito pelo Copilot.'),
  byRules: {
    'no-ai': 'Sem IA (o Copilot não está ligado): só as regras, e sem descrições novas.',
    budget: 'Sem IA (o orçamento do mês acabou): só as regras, e sem descrições novas.',
    failed: 'O Copilot não respondeu: segui só com as regras.',
  } as Record<'no-ai' | 'budget' | 'failed', string>,
  /** O que o Maestro diz depois de cada resposta. */
  noted: (n: number) => (n === 0 ? 'Certo, fica como está.' : n === 1 ? 'Anotado.' : `Anotei ${n} mudanças.`),
  understanding: 'Entendendo…',
  /** A última pergunta: os cards que faltam. */
  missingAsk: 'Por último: tem algo que você está fazendo (ou vai fazer) e ainda não tem card? Conte e eu proponho o card no lugar certo da árvore.',
  missingNone: 'Não falta nada',
  missingNoneSaid: 'Não falta nada.',
  missingFound: (n: number) => `Proponho ${plural(n, 'card novo', 'cards novos')}.`,
  missingNothing: 'Não consegui montar um card com isso. Tente dizer de outro jeito, ou siga sem.',
  /** A caixa de resposta. */
  answerLabel: 'Sua resposta',
  answerPlaceholder: 'Escreva do seu jeito, ou clique no microfone…',
  missingPlaceholder: 'Ex.: “estou fazendo o relatório de boletos pagos e falta card para isso”',
  send: 'Responder',
  skip: 'Pular',
  talk: 'Falar',
  /** A lista no fim. */
  reviewTitle: (n: number) => (n === 0 ? 'Nenhuma mudança proposta' : `${plural(n, 'mudança proposta', 'mudanças propostas')}`),
  reviewHint: 'Desmarque o que não quiser. Aprovar aplica agora no Azure; “Deixar para depois” guarda em Para aprovar, no sino.',
  nothing: 'O board ficou como está. Pode fechar.',
  applyNow: (n: number) => (n === 1 ? 'Aprovar e aplicar 1' : `Aprovar e aplicar ${n}`),
  later: 'Deixar para depois',
  applying: 'Aplicando no Azure…',
  back: 'Voltar à conversa',
  /** Cada mudança, numa linha. */
  change: {
    state: (from: string, to: string) => `Mudar de “${from}” para “${to}”`,
    parent: (parent: string) => `Colocar dentro de ${parent}`,
    detail: 'Escrever a descrição e os critérios de aceite',
    new: (type: string) => (type ? `Criar card novo (${type})` : 'Criar card novo'),
    comment: 'Comentar no card',
    before: 'Hoje',
    after: 'Fica',
    empty: '(vazio)',
    acceptance: 'Critérios de aceite',
  },
  /** O resultado. */
  doneTitle: 'Pronto',
  applied: (ok: number, failed: number) =>
    failed === 0 ? `${plural(ok, 'mudança aplicada', 'mudanças aplicadas')} no Azure.` : `${plural(ok, 'mudança aplicada', 'mudanças aplicadas')}; ${plural(failed, 'não entrou', 'não entraram')}.`,
  queued: (n: number) => `${plural(n, 'mudança ficou', 'mudanças ficaram')} em Para aprovar, no sino.`,
  failedLine: (why: string) => `Não entrou: ${why}`,
  okLine: 'Aplicada',
  close: 'Fechar',
  /** Os erros ao aplicar. */
  changed: 'alguém mudou o card enquanto isso. Abra Reorganizar de novo para ver como ele está.',
  stateGone: (to: string) => `o card não pode mais ir para “${to}” a partir de onde está.`,
  noAzure: 'o Azure DevOps não está ligado.',
  noParentLink: 'o Maestro não consegue mudar o pai por aqui.',
  /** A memória: o que o Maestro guarda das respostas para a próxima conversa (só neste computador). */
  memory: {
    notMineNoted: 'Anotado: este card não é seu. Não pergunto mais dele nas próximas vezes.',
    keepNoted: (days: number) => `Certo, fica como está. Só volto a perguntar daqui a ${days} dias, ou se o card mudar.`,
    noteNoted: 'Anotado. Lembro disso da próxima vez.',
    skipped: (n: number) => `Deixei de fora ${plural(n, 'card', 'cards')} que você disse não ser seu${n === 1 ? '' : 's'}.`,
    before: (said: string) => `Da última vez você disse: “${said}”`,
    open: (n: number) => `O que eu lembro (${n})`,
    hint: 'O que você respondeu nas outras vezes. Fica só neste computador; esqueça o que não vale mais.',
    kind: {
      'not-mine': 'Não é seu',
      keep: 'Deixar como está',
      note: 'Recado',
    } as Record<'not-mine' | 'keep' | 'note', string>,
    forget: 'Esquecer',
    forgetLabel: (card: string) => `Esquecer o que lembro de ${card}`,
    empty: 'Ainda não lembro de nada: o que você responder aqui fica guardado para a próxima vez.',
  },
  /** Em "Para aprovar". */
  request: {
    state: (card: string, to: string) => `Mudar ${card} para “${to}”`,
    parent: (card: string, parent: string) => `Colocar ${card} dentro de ${parent}`,
    detail: (card: string) => `Escrever a descrição de ${card}`,
    new: (title: string) => `Criar o card “${title}”`,
    effect: {
      state: 'Muda o estado do card no Azure DevOps.',
      parent: 'Muda o card de lugar na árvore do Azure DevOps.',
      detail: 'Troca a descrição e os critérios de aceite do card no Azure DevOps.',
      new: 'Cria o card no Azure DevOps, atribuído a você.',
    },
  },
};
