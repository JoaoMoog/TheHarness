import type { DeadWhy } from '../domain/delivery/branch-health';

/**
 * As palavras de "onde está" e das branches mortas (`t.branches`, 18/12):
 * o agente que confere no git se a subida já está em homologação ou em
 * produção, e a lista do que ninguém usa mais.
 */
export const branchesTexts = {
  reach: {
    title: 'Onde está',
    hint: 'O agente busca as branches no servidor e confere, neste computador, se todo o trabalho da tarefa já está na homologação e em produção. Só lê.',
    check: 'Conferir onde está',
    checkAll: 'Conferir onde cada uma está',
    checking: 'Conferindo…',
    hml: 'Homologação',
    prod: 'Produção',
    yes: 'já está',
    no: 'ainda não',
    unknown: 'não deu para saber',
    when: (ago: string) => `Conferido ${ago}`,
    never: 'Ainda não conferido.',
    inProd: 'Já está em produção',
    inHml: 'Já está em homologação',
    line: (where: string, state: string) => `${where}: ${state}`,
  },
  dead: {
    title: 'Branches mortas',
    hint: 'Branches que já foram todas para produção, ou sem commit há mais de 60 dias. Ficam de fora as dos ambientes, as de release e as das suas tarefas abertas. Apagar espera o seu "Aprovar".',
    find: 'Procurar branches mortas',
    finding: 'Procurando…',
    none: 'Nenhuma branch morta nos repositórios clonados.',
    why: { merged: 'já em produção', old: 'parada' } satisfies Record<DeadWhy, string>,
    days: (days: number) => (days === 1 ? 'há 1 dia' : `há ${days} dias`),
    selectAll: 'Marcar todas',
    more: (count: number) => `Ver mais ${count}`,
    ask: (count: number) => (count === 1 ? 'Pedir para apagar 1' : `Pedir para apagar ${count}`),
    asked: 'Pedido em "Para aprovar". Nada foi apagado ainda.',
    failed: 'Não deu para procurar agora.',
  },
  request: {
    title: (repository: string, names: readonly string[]) =>
      `Apagar ${names.length === 1 ? 'a branch' : `${names.length} branches`} de ${repository}: ${names.slice(0, 4).join(', ')}${names.length > 4 ? '…' : ''}`,
    effect: 'Apaga as branches no Azure DevOps, só as que ainda estão no mesmo commit.',
  },
};
