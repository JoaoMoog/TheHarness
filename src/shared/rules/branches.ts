import type { Task } from '../domain';

/**
 * De qual tarefa é uma branch. O número do card no nome dela diz
 * ("feature/4521-limite-pix", "bugfix/AB#4521", "users/ana/4521-ajuste"), ou
 * a branch é a que o app criou para a tarefa. Só uma tarefa pode bater: duas
 * já é um palpite, e um palpite nunca mexe em nada.
 */

/** Os números no nome de uma branch que podem ser de um card: de 3 a 7 dígitos, sozinhos. */
export function cardNumbersIn(branch: string): number[] {
  return [...branch.matchAll(/(?<!\d)(\d{3,7})(?!\d)/g)].map((match) => Number(match[1]));
}

/** A tarefa de uma branch, entre as que não terminaram; nada quando não é exatamente uma. */
export function taskOfBranch(tasks: readonly Task[], branch: string): string | undefined {
  const open = tasks.filter((task) => task.stage !== 'done');
  const own = open.filter((task) => task.repositories.some((repository) => repository.branch === branch));
  if (own.length === 1) return own[0]?.id;
  if (own.length > 1) return undefined;
  const numbers = new Set(cardNumbersIn(branch));
  const carded = open.filter((task) => task.cardId !== undefined && numbers.has(task.cardId));
  return carded.length === 1 ? carded[0]?.id : undefined;
}

/** As tarefas cuja branch está em checkout agora num dos clones da pessoa. */
export function tasksCheckedOut(tasks: readonly Task[], branches: readonly (string | undefined)[]): Set<string> {
  const found = new Set<string>();
  for (const branch of branches) {
    const taskId = branch ? taskOfBranch(tasks, branch) : undefined;
    if (taskId) found.add(taskId);
  }
  return found;
}
