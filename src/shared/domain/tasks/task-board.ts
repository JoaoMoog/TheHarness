import type { Task } from './model';
import type { TreeRow } from './card-tree';
import { pathOf, workTasks } from './card-tree';
import { underUppers } from './uppers';
import { calendarDaysBetween, parseLocalDate } from '../../kernel/time';
import { matches, pageOf } from '../../kernel/page';
import type { Page } from '../../kernel/page';

/**
 * A tela "Tarefas": tudo o que a pessoa está fazendo, com filtros, busca e
 * páginas. A Sala mostra o resumo (a tarefa de agora e a árvore); aqui fica a
 * lista inteira para manejar: por estado, por tipo do card, pelo que precisa
 * de atenção, e a árvore Iniciativa › Épico › Feature recortada em páginas.
 */

/** Em que parte do caminho: as abertas (todas), cada estado, ou as concluídas. */
export type BoardStage = 'open' | 'todo' | 'doing' | 'homologation' | 'ready' | 'done';
export const BOARD_STAGES: readonly BoardStage[] = ['open', 'todo', 'doing', 'homologation', 'ready', 'done'];

/** Rápidas, demoradas ou todas: o tamanho que a IA deu. */
export type BoardEffort = 'all' | 'quick' | 'long';

export interface BoardFilter {
  stage: BoardStage;
  /** Título, número do card, branch, quem pediu ou um card de cima (a Iniciativa, o Épico). */
  query: string;
  /** O tipo do card como o Azure chama ("Bug", "User Story"); null: todos. */
  type: string | null;
  effort: BoardEffort;
  /** Só as que precisam de atenção (atrasadas, paradas, sem card, esperando alguém). */
  attention: boolean;
  /** As Iniciativas e os Épicos escolhidos: só o que está dentro deles. Vazio: todos. */
  uppers: number[];
}

export const EMPTY_FILTER: BoardFilter = { stage: 'open', query: '', type: null, effort: 'all', attention: false, uppers: [] };

/** Por que uma tarefa precisa de atenção, do mais grave para o mais leve. */
export type AttentionReason = 'late' | 'due-soon' | 'stalled' | 'no-card' | 'waiting';

/** Quantos dias sem mexer contam como parada. */
export const STALLED_DAYS = 3;

/**
 * O que pede atenção numa tarefa aberta. `cardRequired`: com o Azure ligado,
 * uma tarefa sem card é uma pendência (precisa virar card ou sair).
 */
export function attentionOf(task: Task, now: Date, cardRequired = false): AttentionReason[] {
  if (task.stage === 'done') return [];
  const reasons: AttentionReason[] = [];
  if (task.dueOn) {
    const days = calendarDaysBetween(now, parseLocalDate(task.dueOn));
    if (days < 0) reasons.push('late');
    else if (days <= 1) reasons.push('due-soon');
  }
  if (calendarDaysBetween(new Date(task.lastActivityAt), now) >= STALLED_DAYS && task.stage !== 'ready') reasons.push('stalled');
  if (cardRequired && task.cardId === undefined && !task.cardCreation) reasons.push('no-card');
  if (task.waitingOn) reasons.push('waiting');
  return reasons;
}

/** As branches da tarefa, em todos os repositórios dela. */
export const branchesOf = (task: Pick<Task, 'repositories'>): string[] => [...new Set(task.repositories.map((entry) => entry.branch).filter(Boolean))];

/** Se a tarefa é a procurada: pelo título, número (com ou sem #), branch, quem pediu ou um card de cima dela. */
export function matchesQuery(task: Task, query: string): boolean {
  const wanted = query.trim().replace(/^#/, '');
  if (!wanted) return true;
  if (task.cardId !== undefined && /^\d+$/.test(wanted)) return String(task.cardId).startsWith(wanted);
  return matches(wanted, task.title, task.requestedBy, task.card?.type ?? task.cardType, ...branchesOf(task), ...pathOf(task).map((each) => each.title));
}

const typeOf = (task: Task): string | undefined => task.card?.type ?? task.cardType;

/** Se a tarefa passa pelos filtros (menos o estado "concluídas", que é outra lista). */
export function fitsBoard(task: Task, filter: BoardFilter, now: Date, cardRequired = false): boolean {
  if (filter.stage !== 'open' && filter.stage !== 'done' && task.stage !== filter.stage) return false;
  if (filter.type !== null && typeOf(task) !== filter.type) return false;
  if (filter.effort !== 'all' && task.effort !== filter.effort) return false;
  if (filter.attention && attentionOf(task, now, cardRequired).length === 0) return false;
  if (!underUppers([...pathOf(task), ...(task.cardId === undefined ? [] : [{ id: task.cardId }])], filter.uppers)) return false;
  return matchesQuery(task, filter.query);
}

/**
 * Quantas tarefas há em cada estado. Um card que só agrupa outros da pessoa (a
 * Feature com histórias dela dentro) não conta: o trabalho é nos filhos.
 * As concluídas não contam as que já foram para o arquivo.
 */
export function stageCounts(tasks: readonly Task[]): Record<BoardStage, number> {
  const open = workTasks(tasks.filter((task) => task.stage !== 'done'));
  const counts: Record<BoardStage, number> = { open: open.length, todo: 0, doing: 0, homologation: 0, ready: 0, done: doneTasks(tasks).length };
  for (const task of open) counts[task.stage as Exclude<BoardStage, 'open' | 'done'>] += 1;
  return counts;
}

/** As concluídas que ainda não foram para o arquivo, da mais recente para a mais antiga. */
export function doneTasks<T extends Task>(tasks: readonly T[]): T[] {
  return tasks.filter((task) => task.stage === 'done' && !task.archivedAt).sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
}

/** Os tipos de card das tarefas, para o filtro: só os que aparecem, em ordem alfabética. */
export function cardTypesOf(tasks: readonly Task[]): string[] {
  return [...new Set(tasks.flatMap((task) => (typeOf(task) ? [typeOf(task)!] : [])))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/**
 * A árvore em páginas sem partir um grupo: cada página leva `size` grupos de
 * cima (uma Iniciativa com tudo o que está dentro dela, ou uma tarefa solta).
 * O total e as posições do "1–10 de 23" contam grupos.
 */
export function treePage<T extends Task>(rows: readonly TreeRow<T>[], page: number, size: number): { rows: TreeRow<T>[]; page: Page<TreeRow<T>[]> } {
  const groups: TreeRow<T>[][] = [];
  for (const row of rows) {
    if (row.depth === 0 || groups.length === 0) groups.push([row]);
    else groups.at(-1)!.push(row);
  }
  const shown = pageOf(groups, page, size);
  return { rows: shown.items.flat(), page: shown };
}

/* ------------------------------------------------------- commits da tarefa */

/** Um commit da branch da tarefa, lido do Git deste computador. */
export interface TaskCommit {
  sha: string;
  author: string;
  /** Data e hora ISO do commit. */
  at: string;
  subject: string;
}

/** Os commits da branch de uma tarefa num repositório, ou por que não deu para ler. */
export interface TaskRepoCommits {
  repositoryId: string;
  repository: string;
  branch: string;
  /** A branch com que foi comparada: só os commits que ela ainda não tem. */
  base?: string;
  commits: TaskCommit[];
  /** Há mais commits do que os mostrados. */
  more?: boolean;
  problem?: 'no-git' | 'no-clone' | 'no-branch' | 'unreadable';
}

export interface TaskCommits {
  taskId: string;
  at: string;
  repositories: TaskRepoCommits[];
}

/** Quantos commits mostrar por repositório. */
export const TASK_COMMITS_MAX = 30;

/** Lê a saída de `git log --format=%x1e%H%x1f%an%x1f%aI%x1f%s`. */
export function parseCommitLog(stdout: string): TaskCommit[] {
  return stdout
    .split('\x1e')
    .map((record) => record.trim())
    .filter(Boolean)
    .flatMap((record) => {
      const [sha, author, at, ...subject] = record.split('\x1f');
      return sha && /^[0-9a-f]{7,64}$/i.test(sha) ? [{ sha, author: author ?? '', at: at ?? '', subject: subject.join('\x1f').trim() }] : [];
    });
}
