import type { Task } from '../domain';

/**
 * Which task a branch belongs to. The card number in its name says it
 * ("feature/4521-limite-pix", "bugfix/AB#4521", "users/ana/4521-ajuste"), or
 * the branch is the one the app made for the task. Only one task may match:
 * two is a guess, and a guess never moves anything.
 */

/** The numbers in a branch's name that can be a card's: 3 to 7 digits, on their own. */
export function cardNumbersIn(branch: string): number[] {
  return [...branch.matchAll(/(?<!\d)(\d{3,7})(?!\d)/g)].map((match) => Number(match[1]));
}

/** The task a branch belongs to, among those not finished; nothing when it is not exactly one. */
export function taskOfBranch(tasks: readonly Task[], branch: string): string | undefined {
  const open = tasks.filter((task) => task.stage !== 'done');
  const own = open.filter((task) => task.repositories.some((repository) => repository.branch === branch));
  if (own.length === 1) return own[0]?.id;
  if (own.length > 1) return undefined;
  const numbers = new Set(cardNumbersIn(branch));
  const carded = open.filter((task) => task.cardId !== undefined && numbers.has(task.cardId));
  return carded.length === 1 ? carded[0]?.id : undefined;
}

/** The tasks whose branch is checked out in one of the person's clones right now. */
export function tasksCheckedOut(tasks: readonly Task[], branches: readonly (string | undefined)[]): Set<string> {
  const found = new Set<string>();
  for (const branch of branches) {
    const taskId = branch ? taskOfBranch(tasks, branch) : undefined;
    if (taskId) found.add(taskId);
  }
  return found;
}
