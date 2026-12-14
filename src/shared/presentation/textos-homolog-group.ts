/**
 * As palavras do grupo de homologação no Teams (`t.homologGroup`): o post que
 * vai para o grupo, o que aparece na tarefa e nos Ajustes. Mesmas regras da
 * casa: frases curtas, botões dizem o que acontece.
 */

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

export const homologGroupTexts = {
  /** O post no Teams. */
  post: {
    heading: 'Para testar em homologação',
    code: (code: string) => `(${code})`,
    requestedBy: (who: string) => `Pedido por ${who}`,
    requestedNobody: 'Quem pediu não foi anotado',
    requestedAt: (when: string) => `em ${when}`,
    requestedIn: (chat: string) => `na conversa "${chat}"`,
    request: 'O pedido',
    what: 'O que muda',
    card: (number: number) => `Card ${number}`,
    system: (name: string) => `Sistema ${name}`,
    sheet: 'O roteiro de teste está no Excel abaixo. Abra, siga os passos e marque a coluna "Resultado" de cada linha.',
    noSheet: 'O roteiro de teste ainda não está pronto: teste o que o pedido descreve.',
    howTitle: 'Como responder',
    how: [
      'Deu tudo certo: responda a esta mensagem com "aprovado" (ou reaja com 👍). Aí pode seguir para produção.',
      'Achou um problema: responda com "falhou" e conte o que aconteceu.',
      'Uma observação ou dúvida: responda normalmente, ela chega a quem está fazendo.',
      'Se for escrever fora da resposta, ponha o código {code} na mensagem.',
    ],
  },
  /** Os textos que viram notas a partir da planilha e das reações. */
  liked: 'Reagiu com 👍',
  someone: 'Alguém do grupo',
  failedCase: (number: string, title: string, remark: string) => `Caso ${number}${title ? ` (${title})` : ''} falhou na planilha${remark ? `: ${remark}` : '.'}`,
  allPassed: (total: number) => `Todos os ${total} casos da planilha passaram.`,
  evidence: (chat: string, code: string, said: string) => `Aprovado no grupo do Teams "${chat}" (${code}): ${said}`,
  cardComment: (chat: string) => `Do grupo de homologação "${chat}" no Teams`,
  verdict: { approved: 'aprovou', rejected: 'reprovou', note: 'ponderação' },
  history: {
    posted: (chat: string) => `Postada no grupo de homologação "${chat}" do Teams.`,
    approved: (who: string) => `${who} aprovou no grupo de homologação. Pode seguir para produção.`,
    rejected: (who: string) => `${who} reprovou no grupo de homologação.`,
    failed: 'Não deu para postar no grupo de homologação do Teams.',
  },
  /** Na tarefa. */
  task: {
    title: 'Teste no grupo do Teams',
    help: 'Quem testa responde no grupo: "aprovado" libera para produção, "falhou" volta para você, e o resto vira ponderação.',
    status: {
      posting: 'Postando no grupo…',
      waiting: 'Esperando quem testa',
      approved: 'Aprovado',
      rejected: 'Reprovado',
      failed: 'Não foi postado',
    },
    postedIn: (chat: string, when: string) => `Postado em "${chat}" ${when}`,
    decided: (who: string, when: string, approved: boolean) => `${approved ? 'Aprovado' : 'Reprovado'} por ${who} ${when}`,
    sheet: (passed: number, failed: number, blocked: number, total: number) =>
      `Planilha: ${passed} de ${total} ${plural(passed, 'passou', 'passaram')}${failed > 0 ? `, ${failed} ${plural(failed, 'falhou', 'falharam')}` : ''}${blocked > 0 ? `, ${blocked} sem testar` : ''}`,
    sheetEmpty: 'Ninguém marcou a planilha ainda',
    openSheet: 'Abrir a planilha',
    openChat: 'Abrir o grupo',
    notesTitle: (count: number) => `O que disseram (${count})`,
    noNotes: 'Ninguém respondeu ainda. As respostas aparecem aqui sozinhas.',
    source: { reply: 'resposta', reaction: 'reação', sheet: 'planilha' },
    post: 'Postar no grupo do Teams',
    postAgain: 'Postar de novo',
    posted: 'Postado no grupo do Teams.',
    noGroup: 'Escolha o grupo de homologação em Ajustes › Conexões › Teams para postar lá.',
    noTeams: 'Conecte o Microsoft 365 (que traz o Teams) em Conexões para postar no grupo de homologação.',
    approvedNote: 'Liberado para produção: o de acordo ficou registrado com quem aprovou e o que disse, e foi para o card. Se alguém achar um problema depois, a tarefa volta.',
    gate: 'Produção espera a aprovação do grupo. Para subir sem ela, registre o de acordo com o motivo.',
    more: (count: number) => `Ver mais ${count}`,
    waitingGroup: (chat: string) => `Esperando quem testa no grupo "${chat}". A resposta aparece aqui sozinha; se vier por outro caminho, registre.`,
  },
  /** Em Ajustes › Conexões › Teams. */
  settings: {
    title: 'Grupo de homologação',
    intro:
      'Cada funcionalidade que chega em homologação é postada num grupo do Teams, com o roteiro de teste em Excel e quem pediu. Quem testa responde ali: "aprovado" libera para produção, "falhou" volta para a tarefa.',
    groupLabel: 'Grupo',
    none: 'Nenhum (não postar)',
    load: 'Ver os meus grupos',
    loading: 'Lendo os grupos…',
    noGroups: 'Nenhuma conversa em grupo achada. Crie o grupo no Teams, mande uma mensagem nele e tente de novo.',
    members: (count: number) => plural(count, '1 pessoa', `${count} pessoas`),
    modeLabel: 'Quando postar',
    mode: { fazer: 'Sozinho, quando a tarefa chega em homologação', propor: 'Pede o meu ok em "Para aprovar" (ou eu clico em "Postar no grupo")' },
    saved: 'Pronto. Vale para as próximas tarefas em homologação.',
    cleared: 'Pronto. Nada mais vai para o grupo.',
    permissions: 'Pede duas permissões a mais no aplicativo do Entra ID: ChatMessage.Send e Files.ReadWrite. Depois de adicionar, conecte o Microsoft 365 de novo.',
  },
};
