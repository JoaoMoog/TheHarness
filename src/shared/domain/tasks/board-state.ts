import type { CardNote, CardSync, Task } from '../model';
import { toLocalDateString } from '../../kernel/time';

/**
 * O que o app precisa escrever no card da pessoa, como mudanças simples na
 * tarefa. Escrever é trabalho do `application/tasks/board`; aqui isso só é anotado, para
 * uma mudança interrompida ser terminada depois e nunca feita duas vezes.
 */

/** Quantos dias de comentários de "onde parei" ficam guardados até chegarem ao card. */
export const NOTES_KEPT_DAYS = 3;

/** A tarefa com a sincronização do card mudada; uma sincronização vazia some. */
export function withBoard(task: Task, change: (board: CardSync) => CardSync): Task {
  const next = change(task.board ?? {});
  const { board: _was, ...without } = task;
  return Object.keys(next).length === 0 ? without : { ...task, board: next };
}

/** "Onde parei" entra no comentário de hoje no card. As mesmas palavras duas vezes seguidas viram uma linha só. */
export function noteForCard(task: Task, note: string, now: string): Task {
  const day = toLocalDateString(new Date(now));
  return withBoard(task, (board) => {
    const notes = board.notes ?? [];
    const today = notes.find((entry) => entry.day === day);
    if (today?.lines.at(-1)?.note === note) return board;
    const changed: CardNote = today ? { ...today, lines: [...today.lines, { at: now, note }] } : { day, lines: [{ at: now, note }], sent: 0 };
    const others = notes.filter((entry) => entry.day !== day);
    return { ...board, notes: [...others, changed].sort((a, b) => a.day.localeCompare(b.day)).slice(-NOTES_KEPT_DAYS) };
  });
}

