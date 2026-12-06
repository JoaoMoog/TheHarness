import type { Snapshot } from '../snapshot';
import type { FocusHow, Task } from '../model';
import { t } from '../../presentation/textos';
import { withBoard } from './board-state';
import type { ChangeContext } from './transitions';

/**
 * A tarefa em que a pessoa está agora, como mudanças simples no retrato. Nada é
 * cronometrado: isto só diz o que a pessoa está fazendo, para o app (e o card da
 * tarefa) acompanharem sem um clique.
 */

/** O retrato sem a tarefa em que a pessoa está. A chave fica, vazia: um retrato mesclado sobre o anterior (como faz o exemplo) também a perde. */
function withoutFocus(snapshot: Snapshot): Snapshot {
  return snapshot.focus === undefined ? snapshot : { ...snapshot, focus: undefined };
}

/**
 * "Fazer agora", ou a branch em que a pessoa fez checkout: a partir de agora, é a
 * tarefa em que ela está. Uma tarefa ainda por fazer é começada; o card dela,
 * quando ainda está no começo do board, fica marcado para ir para "em andamento".
 */
export function focusTask(snapshot: Snapshot, taskId: string, how: FocusHow, context: ChangeContext): Snapshot {
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  if (!task) throw new Error(`Unknown task "${taskId}".`);
  if (task.stage === 'done' || snapshot.focus?.taskId === taskId) return snapshot;
  const started = (current: Task): Task => {
    const moving = current.card?.category === 'proposed' && snapshot.features.cardsMove && current.board?.move === undefined;
    const begun: Task =
      current.stage === 'todo'
        ? { ...current, stage: 'doing', history: [{ at: context.now, text: t.history.startedPlain }, ...current.history] }
        : current;
    const active: Task = { ...begun, lastActivityAt: context.now };
    return moving && current.card
      ? withBoard(active, (board) => ({ ...board, move: { why: 'start', from: current.card?.state ?? '', at: context.now } }))
      : active;
  };
  return {
    ...snapshot,
    tasks: snapshot.tasks.map((candidate) => (candidate.id === taskId ? started(candidate) : candidate)),
    focus: { taskId, since: context.now, how },
  };
}

/** A tarefa terminou: ela deixa de ser aquela em que a pessoa está. */
export function endFocusOn(snapshot: Snapshot, taskId: string, _context?: ChangeContext): Snapshot {
  return snapshot.focus?.taskId === taskId ? withoutFocus(snapshot) : snapshot;
}

/** Quando o app abre, a tarefa em que a pessoa estava continua sendo a atual, a não ser que tenha sumido ou terminado. */
export function recoverFocus(snapshot: Snapshot, _context?: ChangeContext): Snapshot {
  const focus = snapshot.focus;
  if (!focus) return snapshot;
  const task = snapshot.tasks.find((candidate) => candidate.id === focus.taskId);
  return task && task.stage !== 'done' ? snapshot : withoutFocus(snapshot);
}
