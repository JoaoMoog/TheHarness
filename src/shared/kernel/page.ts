/** Uma lista longa, mostrada de uma página por vez. */

export interface Page<T> {
  items: T[];
  /** A página mostrada, de 0; corrigida quando passa do fim. */
  page: number;
  pages: number;
  total: number;
  /** Posição do primeiro e do último item mostrados, de 1 (0 numa lista vazia). */
  first: number;
  last: number;
}

/** Uma página de uma lista. */
export function pageOf<T>(items: readonly T[], page: number, size: number): Page<T> {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(Math.max(0, page), pages - 1);
  const slice = items.slice(current * size, current * size + size);
  return { items: slice, page: current, pages, total: items.length, first: slice.length > 0 ? current * size + 1 : 0, last: current * size + slice.length };
}

/** Se o texto procurado aparece em algum dos nomes (sem diferença de maiúsculas). */
export function matches(query: string, ...names: Array<string | undefined>): boolean {
  const wanted = query.trim().toLocaleLowerCase('pt-BR');
  return !wanted || names.some((name) => name?.toLocaleLowerCase('pt-BR').includes(wanted));
}
