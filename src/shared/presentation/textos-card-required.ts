/**
 * As palavras de "tarefa sempre no Azure" e de excluir tarefa (15/12): com o
 * Azure ligado, uma tarefa nasce como card; e uma tarefa pode ser excluída,
 * só do Maestro ou também no Azure (o card vai para a Lixeira do projeto).
 */

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const cardRequiredTexts = {
  /** O botão que, com o Azure ligado, faz o pedido virar card (no lugar de "Virar tarefa"). */
  makeCard: 'Criar card no Azure',
  /** No rascunho, quando veio de um pedido anotado. */
  fromRequest: 'Este pedido vira card no seu board do Azure. Criado o card, ele sai dos pedidos e aparece em “Minhas tarefas” como tarefa.',
  /** No rascunho, quando é o card de uma tarefa que só existe no Maestro. */
  forTask: 'Esta tarefa existe só no Maestro. O card criado passa a ser o dela.',
  /** A marca na tarefa sem card. */
  badge: 'Só no Maestro',
  badgeHint: 'Esta tarefa ainda não tem card no Azure DevOps. Crie o card ou exclua a tarefa.',
  /** O aviso das tarefas antigas sem card, em "Minhas tarefas". */
  oldTitle: (n: number) => (n === 1 ? '1 tarefa só no Maestro, sem card no Azure' : `${plural(n, 'tarefa', 'tarefas')} só no Maestro, sem card no Azure`),
  oldHint: 'Toda tarefa agora fica registrada no Azure DevOps. Para cada uma, crie o card ou exclua a tarefa. Nada é criado sem o seu clique.',
  oldSee: 'Ver quais',
  oldHide: 'Esconder',
  /** Na caixa "Para aprovar". */
  approvalTitle: 'Tarefa só no Maestro: criar o card no Azure',
  approvalEffect: 'Abre o rascunho do card (tipo, título e onde fica na árvore) para você conferir e criar no Azure.',
  /** No "Card no Azure" da tarefa. */
  taskWarning: 'Esta tarefa ainda não está no Azure DevOps. Crie o card para ela ficar registrada, ou exclua a tarefa.',
  draftCard: 'Montar o card no Azure',
  /** O rascunho que veio do que já estava escrito. */
  kept: 'Montado com o que já estava escrito. Confira o tipo e onde fica na árvore, e mude o que quiser.',
};

export const deleteTaskTexts = {
  action: 'Excluir tarefa',
  short: 'Excluir',
  title: 'Excluir esta tarefa?',
  /** Sem card: só some do Maestro. */
  localOnly: 'Ela existe só no Maestro: sai da sua lista, com as pendências e anotações dela. Não dá para desfazer.',
  /** Com card: as duas escolhas. */
  withCard: (cardId: number) => `Esta tarefa está ligada ao card #${cardId} no Azure DevOps. O que fazer com ele?`,
  alsoAzure: 'Excluir também no Azure',
  alsoAzureHint: 'O card vai para a Lixeira do projeto no Azure DevOps (Boards › Work items › Lixeira). Lá ele pode ser restaurado; quem o acompanha deixa de vê-lo no board.',
  onlyMaestro: 'Só tirar do Maestro',
  onlyMaestroHint: 'O card continua no Azure, do jeito que está. O Maestro para de mostrá-lo e não o traz de volta.',
  confirm: 'Excluir',
  confirmAzure: (cardId: number) => `Excluir a tarefa e o card #${cardId}`,
  deleting: 'Excluindo…',
  done: 'Tarefa excluída.',
  doneAzure: (cardId: number) => `Tarefa excluída. O card #${cardId} foi para a Lixeira do Azure DevOps.`,
  creating: 'O card desta tarefa está sendo criado agora. Espere terminar para excluir.',
  noPermission: 'O Azure DevOps não deixou excluir o card: sua conta não tem a permissão “Excluir e restaurar itens de trabalho” neste projeto. Peça a quem administra o projeto, ou escolha “Só tirar do Maestro”.',
  failed: 'Não deu para excluir agora. Confira o Azure DevOps em Conexões e tente de novo.',
};
