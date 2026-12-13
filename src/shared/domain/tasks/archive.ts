import type { Task } from './model';

/**
 * O arquivo das tarefas concluídas há muito tempo. A tarefa continua no app
 * (a busca, o histórico, as estimativas e os custos continuam achando), mas o
 * que os agentes fizeram nela (a pré-validação, a correção, o roteiro de teste,
 * as mensagens do card…) vai para um arquivo à parte, e o arquivo de dados que
 * é regravado a cada mudança fica leve. "Trazer de volta" devolve tudo.
 */

/** Concluída há mais que isto (sem nenhuma atividade), a tarefa vai para o arquivo. */
export const ARCHIVE_AFTER_DAYS = 90;
/** Trazida de volta, ela fica inteira por este tempo antes de poder ir de novo. */
export const KEEP_BROUGHT_BACK_DAYS = 30;
/** O histórico de uma tarefa arquivada fica com estas linhas, as mais novas; o resto vai junto para o arquivo. */
export const ARCHIVED_HISTORY = 30;

/** O que vai para o arquivo: o que os agentes fizeram, e não o que identifica a tarefa. */
export const ARCHIVED_FIELDS = [
  'prevalidation',
  'reproduction',
  'fix',
  'testPlan',
  'cardChange',
  'prReplies',
  'cardMessages',
  'wikiDraft',
  'slicing',
  'quality',
  'secretScan',
  'handoff',
  'flowRun',
  'homologPost',
] as const satisfies ReadonlyArray<keyof Task>;

type Kept = Record<string, unknown>;

const DAY = 86_400_000;

/** Se a tarefa já pode ir para o arquivo agora. */
export function archivable(task: Task, now: Date): boolean {
  if (task.stage !== 'done' || task.archivedAt) return false;
  if (task.broughtBackAt && now.getTime() - Date.parse(task.broughtBackAt) < KEEP_BROUGHT_BACK_DAYS * DAY) return false;
  const quiet = now.getTime() - Date.parse(task.lastActivityAt);
  if (!(quiet >= ARCHIVE_AFTER_DAYS * DAY)) return false;
  return ARCHIVED_FIELDS.some((field) => task[field] !== undefined) || task.history.length > ARCHIVED_HISTORY;
}

/**
 * As tarefas que vão para o arquivo agora: o que sai de cada uma (`fields`) e
 * como cada uma fica (`tasks`). Quem chama grava `entries` no disco primeiro e
 * só depois troca as tarefas.
 */
export function archiveOld(tasks: readonly Task[], now: Date): { tasks: Task[]; entries: Array<{ taskId: string; at: string; fields: Kept }> } {
  const at = now.toISOString();
  const entries: Array<{ taskId: string; at: string; fields: Kept }> = [];
  const next = tasks.map((task) => {
    if (!archivable(task, now)) return task;
    const fields: Kept = {};
    const slim: Kept = { ...task };
    for (const field of ARCHIVED_FIELDS) {
      if (task[field] === undefined) continue;
      fields[field] = task[field];
      delete slim[field];
    }
    if (task.history.length > ARCHIVED_HISTORY) {
      fields['historyOlder'] = task.history.slice(ARCHIVED_HISTORY);
      slim['history'] = task.history.slice(0, ARCHIVED_HISTORY);
    }
    delete slim['broughtBackAt'];
    entries.push({ taskId: task.id, at, fields });
    return { ...(slim as unknown as Task), archivedAt: at };
  });
  return { tasks: entries.length > 0 ? next : [...tasks], entries };
}

/** A tarefa inteira de novo, com o que estava no arquivo. Um campo que a tarefa já tem de novo não é sobrescrito. */
export function bringBack(task: Task, fields: Kept, now: Date): Task {
  const back: Kept = { ...task };
  for (const field of ARCHIVED_FIELDS) if (back[field] === undefined && fields[field] !== undefined) back[field] = fields[field];
  const older = Array.isArray(fields['historyOlder']) ? (fields['historyOlder'] as Task['history']) : [];
  const seen = new Set(task.history.map((entry) => `${entry.at}|${entry.text}`));
  back['history'] = [...task.history, ...older.filter((entry) => !seen.has(`${entry.at}|${entry.text}`))];
  delete back['archivedAt'];
  return { ...(back as unknown as Task), broughtBackAt: now.toISOString() };
}
