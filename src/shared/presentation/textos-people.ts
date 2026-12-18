import type { TaskStage } from '../domain/tasks/model';
import type { ReviewVote } from '../domain/review/model';
import type { AuditApproval } from '../domain/delivery/model';

/**
 * As palavras de "pessoas e comunicação" (`t.people`): avisar quem pediu,
 * o roteiro da demo, a wiki viva e as perguntas ao histórico. Mesmas regras da
 * casa: frases curtas, botões dizem o que acontece.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

const STAGE: Record<TaskStage, string> = {
  todo: 'a fazer',
  doing: 'em andamento',
  homologation: 'em homologação',
  ready: 'pronta para produção',
  done: 'feita',
};

const APPROVAL: Record<AuditApproval['kind'], string> = {
  client: 'de acordo do cliente',
  developer: 'autorização do dev',
  'client-validation': 'validação do cliente',
  'pull-request': 'pull request',
};

const VOTE: Record<ReviewVote, string> = {
  none: 'sem voto',
  approved: 'aprovado',
  suggestions: 'aprovado com sugestões',
  waiting: 'esperando o autor',
  rejected: 'recusado',
};

/** O estado de uma subida ou Subida, como a pessoa fala. */
const STATUS: Record<string, string> = {
  live: 'no ar',
  approved: 'aprovada',
  rejected: 'recusada',
  recorded: 'de acordo registrado',
  failed: 'falhou',
  'pipeline-failed': 'pipeline falhou',
  'pipeline-running': 'pipeline rodando',
  'pr-open': 'pull request aberto',
  scheduled: 'agendada',
  armed: 'agendada e pronta',
  canceled: 'cancelada',
  missed: 'perdida',
  conflict: 'com conflito',
  'waiting-pipeline': 'esperando pipeline',
  preparing: 'montando',
  'rolled-back': 'revertida',
};

const statusWord = (status: string): string => STATUS[status] ?? status;

export const peopleTexts = {
  /* -------------------------------------------- 13: avisar quem pediu */
  tell: {
    /** A mensagem para quem pediu. */
    text: (input: { name: string; title: string; cardId?: number; line?: string; howTo: string[] }) =>
      [
        `Oi, ${input.name}! O que você pediu já está no ar: ${input.title}${input.cardId !== undefined ? ` (#${input.cardId})` : ''}.`,
        ...(input.line && input.line !== input.title ? ['', input.line] : []),
        ...(input.howTo.length > 0 ? ['', 'É assim que usa:', ...input.howTo.map((line) => `- ${line}`)] : []),
        '',
        'Pode conferir e me dizer se ficou como você queria? Se algo não estiver certo, é só responder aqui.',
      ].join('\n'),
    /** Na Sala, em "Para aprovar". */
    approvalTitle: (who: string) => `Avisar ${who}: chegou em produção`,
    approvalAction: 'Avisar',
    /** O aviso no sino. */
    alertTitle: (ref: string) => `${ref} chegou em produção`,
    alertBody: (who: string) => `Avise ${who}: a mensagem já está pronta.`,
    /** A faixa na tela da tarefa. */
    bannerTitle: 'Chegou em produção',
    bannerText: (who: string, when: string) => `Subiu ${when}. ${who} ainda não sabe: a mensagem já está pronta.`,
    bannerTold: (who: string, when: string) => `Você avisou ${who} ${when}.`,
    bannerSkipped: 'Você disse que não precisava avisar.',
    open: 'Ver mensagem',
    /** A janela. */
    dialogTitle: (who: string) => `Avisar ${who}`,
    dialogHint: 'Confira e ajuste o texto. O Maestro não envia nada: copie e cole na conversa do Teams.',
    dialogFrom: (release: string) => `Com o texto de negócio das notas de versão da ${release}.`,
    dialogPlain: 'Sem notas de versão: o texto usa o título e os critérios de aceite do card.',
    copy: 'Copiar e marcar como avisado',
    openChat: 'Abrir a conversa no Teams',
    skip: 'Não precisa avisar',
    copied: (who: string) => `Mensagem copiada. Cole na conversa com ${who}.`,
    skipped: 'Certo, não vou lembrar mais desta.',
    copyFailed: 'Não deu para copiar. Selecione o texto e copie com Ctrl C.',
    history: (who: string) => `Avisou ${who} que chegou em produção`,
  },

  /* -------------------------------------------- 14: roteiro da demo */
  demo: {
    button: 'Roteiro da demo',
    title: 'Roteiro da demo da sprint',
    hint: 'O que subiu no período, quem pediu cada coisa, a ordem sugerida e o que mostrar. Para a reunião de revisão.',
    periodLabel: 'Período',
    period: (days: number) => (days === 7 ? '1 semana' : `${days / 7} semanas`),
    withHomologation: 'Incluir o que está em homologação',
    withHomologationHint: 'Entra no fim, marcado como "em homologação".',
    count: (count: number) => (count === 0 ? 'Nada subiu neste período.' : `${count} ${plural(count, 'item subiu', 'itens subiram')} neste período.`),
    empty: 'Nada chegou em produção neste período. Escolha um período maior ou inclua o que está em homologação.',
    make: 'Montar roteiro',
    remake: 'Montar de novo',
    making: 'Montando o roteiro…',
    byAi: 'A IA escolheu a ordem e escreveu o que mostrar. Confira antes da reunião.',
    byRules: 'Montado pelas regras (sem IA): por sistema, o que é novo antes das correções.',
    madeAt: (when: string) => `Montado ${when}`,
    copy: 'Copiar roteiro',
    copied: 'Roteiro copiado. Cole nas anotações da reunião ou no Teams.',
    download: 'Baixar (.md)',
    copyFailed: 'Não deu para copiar. Use "Baixar".',
    failed: 'Não deu para montar o roteiro agora. Tente de novo.',
    show: 'Mostrar',
    why: 'Por que importa',
    askedBy: (who: string) => `pedido por ${who}`,
    inHomologation: 'em homologação',
    step: (index: number) => `Passo ${index}`,
    mdTitle: (from: string, to: string) => `Roteiro da demo: ${from} a ${to}`,
    mdShow: 'Mostrar',
    mdWhy: 'Por que importa',
    plainOpening: (count: number, people: string[]) =>
      `Nesta sprint ${count === 1 ? 'subiu 1 entrega' : `subiram ${count} entregas`}${people.length > 0 ? `, pedidas por ${people.slice(0, 4).join(', ')}${people.length > 4 ? ' e outros' : ''}` : ''}. Vamos ver uma por uma.`,
    plainClosing: 'Dúvidas e o que vem na próxima sprint.',
    fileName: (from: string, to: string) => `roteiro-demo-${from}-a-${to}.md`,
    /** No Ctrl K. */
    searchLabel: 'Montar o roteiro da demo da sprint',
  },

  /* -------------------------------------------- 15: wiki viva */
  wiki: {
    defaultPage: 'Sistema',
    newPageTitle: 'Sistema',
    changesHeading: 'O que mudou',
    plainChange: (title: string) => `Acrescenta "${title}" na seção "O que mudou".`,
    /** Na Sala, em "Para aprovar". */
    suggestTitle: 'Atualizar a página da wiki',
    suggestDetail: (ref: string, system: string) => `${ref} chegou em produção · ${system}`,
    suggestAction: 'Propor',
    readyTitle: 'Proposta da wiki pronta',
    readyAction: 'Revisar',
    /** O bloco na tela da tarefa. */
    panelTitle: 'Wiki do sistema',
    panelHint: 'A IA propõe como a página do sistema na wiki do Azure DevOps fica depois desta entrega. Nada vai para a wiki sem você aprovar.',
    pathLabel: 'Página na wiki',
    pathHint: 'O caminho da página, como na wiki do projeto ("/Portal de pagamentos").',
    propose: 'Propor atualização',
    proposeAgain: 'Propor de novo',
    writing: 'A IA está lendo a página e escrevendo a proposta…',
    ready: (count: number) => `Proposta pronta: ${count} ${plural(count, 'mudança', 'mudanças')}.`,
    review: 'Revisar e publicar',
    published: (when: string) => `Publicada na wiki ${when}.`,
    openPage: 'Abrir a página',
    dismissed: 'Você deixou a wiki como estava.',
    failedTitle: 'Não deu para propor',
    noWiki: (project: string) => `O projeto ${project} não tem wiki. Crie a wiki do projeto no Azure DevOps (Overview › Wiki) e tente de novo.`,
    noAccess: 'O Azure não deixou ler ou gravar a wiki. Confira se o seu login pode editar a wiki do projeto.',
    offline: 'O Azure não respondeu. Tente de novo em instantes.',
    changed: 'Alguém mudou a página depois que a IA leu. Proponha de novo para partir da versão nova.',
    noAzure: 'Conecte o Azure DevOps para usar a wiki.',
    noSystem: 'A tarefa precisa de um sistema para saber qual página atualizar.',
    plainNote: 'Sem IA: a proposta só acrescenta a entrega na seção "O que mudou".',
    /** A janela de revisão. */
    dialogTitle: (path: string) => `Wiki: ${path}`,
    dialogHint: 'Leia o que muda, ajuste o texto se quiser e publique. A página atual fica no histórico da wiki.',
    tabChanges: 'O que muda',
    tabText: 'Texto da página',
    newPage: 'A página ainda não existe: ela será criada.',
    added: (count: number) => `${count} ${plural(count, 'linha entra', 'linhas entram')}`,
    removed: (count: number) => `${count} ${plural(count, 'linha sai', 'linhas saem')}`,
    noChange: 'A proposta não muda nada na página.',
    publish: 'Publicar na wiki',
    dismiss: 'Deixar como está',
    publishedNotice: 'Página publicada na wiki.',
    history: (path: string) => `Atualizou a página ${path} na wiki`,
    unchangedLines: (count: number) => `… ${count} ${plural(count, 'linha igual', 'linhas iguais')} …`,
  },

  /* -------------------------------------------- 16: pergunte ao histórico */
  history: {
    ask: (question: string) => `Perguntar ao histórico: "${question}"`,
    askBadge: 'Pergunta',
    title: 'Pergunte ao histórico',
    hint: 'Responde com o que o Maestro guarda: subidas, Subidas e commits, tarefas e o histórico delas, o que o Maestro fez, revisões e o Cérebro.',
    examples: ['quando mexemos no cálculo de juros?', 'o que subiu na quinta?', 'quem aprovou o #4521?'],
    thinking: 'Procurando no histórico…',
    byAi: 'Resposta da IA, só com o que está no histórico. Confira nas fontes.',
    bySearch: 'Sem IA agora: estes são os registros que mais combinam com a pergunta.',
    noAnswer: 'Não achei nada no histórico sobre isso. Tente outras palavras, o número do card ou um dia ("na quinta").',
    sources: (count: number) => `${count} ${plural(count, 'fonte', 'fontes')}`,
    period: (from: string, to: string) => (from === to ? `No dia ${from}` : `De ${from} a ${to}`),
    back: 'Voltar à busca',
    failed: 'Não deu para perguntar agora. Tente de novo.',
    open: 'Abrir',
    kind: {
      audit: 'Subida',
      release: 'Subida para produção',
      task: 'Tarefa',
      history: 'Histórico da tarefa',
      done: 'O Maestro fez',
      review: 'Revisão de PR',
      note: 'Cérebro',
    },
    fact: {
      audit: (input: { where: string; status: string; tasks: string; release?: string; by?: string; approvals?: string; problem?: string }) =>
        [
          `${input.where}: ${input.tasks || 'subida'} ficou ${statusWord(input.status)}`,
          input.release ? `na ${input.release}` : null,
          input.by ? `por ${input.by}` : null,
          input.approvals ? `aprovações: ${input.approvals}` : null,
          input.problem ? `problema: ${input.problem}` : null,
        ]
          .filter(Boolean)
          .join('; '),
      approval: (by: string, kind: AuditApproval['kind']) => `${by} (${APPROVAL[kind]})`,
      release: (input: { name: string; status: string; scheduledFor?: string; tasks: string; commits: string }) =>
        [`Subida ${input.name} (${statusWord(input.status)})`, input.tasks ? `levou ${input.tasks}` : null, input.commits ? `commits: ${input.commits}` : null].filter(Boolean).join('; '),
      task: (input: { ref: string; system?: string; who?: string; stage: TaskStage; summary: string; type?: string }) =>
        [`Tarefa ${input.ref}${input.type ? ` (${input.type})` : ''}`, input.system ? `sistema ${input.system}` : null, input.who ? `pedida por ${input.who}` : null, STAGE[input.stage], input.summary || null]
          .filter(Boolean)
          .join('; '),
      done: (text: string, task?: string) => `O Maestro fez: ${text}${task ? ` (${task})` : ''}`,
      review: (id: number, repository: string, title: string, author: string, vote: ReviewVote) => `Pull request !${id} em ${repository}: ${title}, de ${author}; seu voto: ${VOTE[vote]}`,
      note: (text: string) => `Cérebro: ${text}`,
    },
  },
};
