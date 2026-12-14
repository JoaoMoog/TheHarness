import { mayActAlone } from '../../domain/control/consent';
import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { CardCategory, CardNote, Task } from '../../domain/model';
import { endsWork, openChildrenIn } from '../../domain/tasks/cards';
import type { CardStateResult, CardStatus } from '../../domain/tasks/cards';
import { cardNoteText, homologationStateFor, isNoteOf, projectOfCard, stageOfCard, stateFor } from '../../domain/tasks/cards';
import { toLocalDateString } from '../../kernel/time';
import { variableValue } from '../../domain/connections/variables';
import { withBoard } from '../../domain/tasks/board-state';
import * as connected from '../../domain/connections/connected-state';
import { endFocusOn } from '../../domain/tasks/focus-state';
import { moveTask } from '../../domain/tasks/transitions';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { recordDone } from '../../domain/control/done';
import { t } from '../../presentation/textos';
import { CardChangedError, CardRefusedError, ConnectError } from '../ports';
import type { AzureService, CardNow, Services } from '../ports';

/**
 * O que o app escreve no card da própria pessoa, e nada mais: o estado dele
 * quando uma tarefa começa (e quando a pessoa a conclui, com um clique), e o
 * "onde parei" como um comentário por dia. Cada mudança é anotada na tarefa
 * antes de o Azure ser chamado, enviada uma vez, e só se o card ainda estiver
 * como foi lido: uma mudança interrompida é terminada depois, nunca duas vezes.
 * Além disso, o estado que a própria pessoa escolhe para um card (o dela ou um
 * de cima, como um Épico), entre os que o processo dele deixa ir.
 */

export interface BoardHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Resolve quando o que mudou até agora está no disco. */
  kept(): Promise<void>;
}

/** Depois de uma recusa, não se pede de novo por este tempo: o mesmo "não" voltaria. */
const REFUSED_WAIT_MS = 6 * 3_600_000;
/** Problemas que são da conexão com o Azure: Conexões os mostra, com o que fazer. */
const CONNECTION_PROBLEMS: ReadonlySet<ConnectError['kind']> = new Set(['token-invalid', 'no-access', 'az-login-failed', 'az-missing']);

/** Como concluir move o card da tarefa, mostrado antes. `null`: a tarefa não tem card para mover. */
export interface ConcludePreview {
  from: string;
  to: string;
}

export type BoardActions = Pick<MaestroApi, 'concludeTask' | 'undoCardMove' | 'previewConclude' | 'cardStatus' | 'setCardState'> & {
  /** Envia o que espera pelo card de uma tarefa, ou de todas. Nunca lança erro: o que falha espera a próxima vez. */
  send(taskId?: string): Promise<void>;
};

/** Se a tarefa ainda tem algo para o card dela. */
function waiting(task: Task, settings: Snapshot['settings']): boolean {
  const board = task.board;
  if (!board || task.cardId === undefined || !task.card) return false;
  return board.move !== undefined || (settings.cardNotes && (board.notes ?? []).some((note) => note.sent < note.lines.length));
}

export function boardActions(host: BoardHost): BoardActions {
  const { read, write, services } = host;
  /** Um envio por tarefa de cada vez: um segundo pedido espera por ele e depois olha de novo. */
  const sending = new Map<string, Promise<void>>();
  const again = new Set<string>();

  const changeTask = (taskId: string, change: (task: Task) => Task): void => {
    const snapshot = read();
    write({ ...snapshot, tasks: snapshot.tasks.map((task) => (task.id === taskId ? change(task) : task)) });
  };
  const taskOf = (taskId: string): Task | undefined => read().tasks.find((task) => task.id === taskId);
  const orgOf = (): string | undefined => variableValue(read().variables, 'AZURE_DEVOPS_ORG');

  /** Um problema que é da conexão aparece nela. */
  function connectionProblem(error: unknown): void {
    if (!(error instanceof ConnectError) || !CONNECTION_PROBLEMS.has(error.kind)) return;
    const current = connected.connectionOf(read(), 'azure');
    write(connected.patchConnection(read(), 'azure', { status: 'attention', account: current?.account, detail: current?.detail ?? '', problem: { kind: error.kind, detail: error.detail } }));
  }

  /** O que o Azure recusou fica na tarefa, nas palavras dele, e não é pedido de novo por um tempo. */
  function refused(taskId: string, what: 'move' | 'note', said: string): void {
    const at = host.context().now;
    changeTask(taskId, (task) => withBoard(task, (board) => ({ ...board, problem: { what, said, at } })));
  }
  const recentlyRefused = (task: Task, what: 'move' | 'note'): boolean =>
    task.board?.problem?.what === what && Date.parse(host.context().now) - Date.parse(task.board.problem.at) < REFUSED_WAIT_MS;
  const clearProblem = (task: Task, what: 'move' | 'note'): Task =>
    task.board?.problem?.what === what ? withBoard(task, ({ problem: _gone, ...rest }) => rest) : task;

  /** O card como está agora no Azure vai para a tarefa: o estado, a revisão e onde ele está. */
  const followCard = (task: Task, now: CardNow): Task =>
    task.card ? { ...task, card: { ...task.card, state: now.state, category: now.category, rev: now.rev } } : task;

  async function sendMove(azure: AzureService, org: string, taskId: string): Promise<void> {
    const task = taskOf(taskId);
    const move = task?.board?.move;
    if (!task?.card || task.cardId === undefined || !move || recentlyRefused(task, 'move')) return;
    const project = projectOfCard(task.card.url);
    if (!project) return;
    const goal: CardCategory[] =
      move.why === 'start' ? ['in-progress', 'resolved', 'completed'] : move.why === 'done' ? ['resolved', 'completed'] : move.why === 'homologation' ? ['resolved', 'completed'] : [];
    const states = move.state ? [] : await azure.statesOf(org, project, task.card.type);
    const to =
      move.state ??
      (move.why === 'homologation'
        ? homologationStateFor(states, variableValue(read().variables, 'CARD_ESTADO_HOMOLOGACAO'))
        : stateFor(states, move.why === 'done' ? 'done' : 'start'));
    const drop = (current: Task): Task => withBoard(current, ({ move: _sent, ...rest }) => rest);
    if (!to) {
      // Um tipo sem estado "em andamento": não há para onde movê-lo.
      changeTask(taskId, drop);
      return;
    }
    await host.kept();
    for (let attempt = 0; attempt < 2; attempt++) {
      const current = taskOf(taskId);
      if (!current?.card) return;
      let rev = current.card.rev;
      if (rev === undefined || attempt > 0) {
        const now = await azure.cardNow(org, task.cardId);
        // Alguém já o moveu até onde ele ia: nada para enviar.
        if (now.state === to || goal.includes(now.category)) {
          changeTask(taskId, (latest) => drop(followCard(latest, now)));
          return;
        }
        rev = now.rev;
      }
      try {
        const now = await azure.changeCard(org, task.cardId, [{ op: 'add', path: '/fields/System.State', value: to }], rev);
        const at = host.context().now;
        changeTask(taskId, (latest) => {
          const moved: Task = {
            ...clearProblem(drop(followCard(latest, now)), 'move'),
            history: [{ at, text: t.board.moved(task.cardId ?? 0, to) }, ...latest.history],
          };
          // Começada: "Desfazer" pode voltá-lo. Concluída: a tarefa termina quando o card diz que terminou.
          if (move.why === 'start') return withBoard(moved, (board) => ({ ...board, moved: { from: move.from, to, at } }));
          const settled = withBoard(moved, ({ moved: _gone, ...rest }) => rest);
          return move.why === 'done' ? { ...settled, stage: stageOfCard(now.category) } : settled;
        });
        // O card andou sozinho (a tarefa começou, ou chegou em homologação): vai para "O que o Maestro fez", com "Desfazer".
        if ((move.why === 'start' || move.why === 'homologation') && move.from && move.from !== to) {
          write(
            recordDone(
              read(),
              {
                kind: 'card-moved',
                text: t.done.did.cardMoved(task.cardId, move.from, to),
                taskId,
                url: task.card.url,
                undo: { kind: 'card-move', taskId, from: move.from, to },
              },
              host.context(),
            ),
          );
        }
        return;
      } catch (error) {
        if (error instanceof CardChangedError) continue;
        if (error instanceof CardRefusedError) {
          changeTask(taskId, drop);
          refused(taskId, 'move', error.reason);
          return;
        }
        throw error;
      }
    }
  }

  async function sendNotes(azure: AzureService, org: string, taskId: string): Promise<void> {
    const task = taskOf(taskId);
    if (!task?.card || task.cardId === undefined || !read().settings.cardNotes || recentlyRefused(task, 'note')) return;
    const project = projectOfCard(task.card.url);
    if (!project) return;
    const cardId = task.cardId;
    for (const note of task.board?.notes ?? []) {
      if (note.sent >= note.lines.length) continue;
      let id = note.id;
      // Criado antes mas não anotado (o app fechou no meio): o comentário do dia do próprio app é encontrado.
      if (id === undefined) id = (await azure.comments(org, project, cardId)).find((comment) => isNoteOf(note.day, comment.text))?.id;
      let saved: number;
      try {
        saved = await azure.saveComment(org, project, cardId, cardNoteText(note), id);
      } catch (error) {
        if (error instanceof CardRefusedError) {
          refused(taskId, 'note', error.reason);
          return;
        }
        throw error;
      }
      const sentLines = note.lines.length;
      changeTask(taskId, (current) =>
        clearProblem(
          withBoard(current, (board) => ({
            ...board,
            notes: (board.notes ?? []).map((each): CardNote => (each.day === note.day ? { ...each, id: saved, sent: Math.max(each.sent, sentLines) } : each)),
          })),
          'note',
        ),
      );
    }
    // Dias que já estão inteiros no card, antes de hoje, deixam de ser guardados.
    const today = toLocalDateString(new Date(host.context().now));
    changeTask(taskId, (current) =>
      withBoard(current, (board) => {
        const notes = (board.notes ?? []).filter((note) => note.day >= today || note.sent < note.lines.length);
        const { notes: _all, ...rest } = board;
        return notes.length > 0 ? { ...rest, notes } : rest;
      }),
    );
  }

  async function sendFor(taskId: string): Promise<void> {
    const azure = services.azure;
    const org = orgOf();
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    if (!azure || !org || !snapshot.features.cardsMove || !task || !waiting(task, snapshot.settings)) return;
    try {
      await sendMove(azure, org, taskId);
      await sendNotes(azure, org, taskId);
    } catch (error) {
      // O que não deu para enviar espera a próxima vez; um problema de conexão aparece na conexão.
      connectionProblem(error);
    }
  }

  function send(taskId: string): Promise<void> {
    const running = sending.get(taskId);
    if (running) {
      again.add(taskId);
      return running;
    }
    const started = (async () => {
      do {
        again.delete(taskId);
        await sendFor(taskId);
      } while (again.has(taskId));
    })().finally(() => sending.delete(taskId));
    sending.set(taskId, started);
    return started;
  }

  /** Como concluir a tarefa move o card dela. */
  async function preview(taskId: string): Promise<ConcludePreview | null> {
    const snapshot = read();
    const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
    const org = orgOf();
    if (!task?.card || !snapshot.features.cardsMove || !services.azure || !org) return null;
    const project = projectOfCard(task.card.url);
    if (!project) return null;
    const to = stateFor(await services.azure.statesOf(org, project, task.card.type), 'done');
    return to && to !== task.card.state ? { from: task.card.state, to } : null;
  }

  /** O card no Azure, os estados para onde pode ir e os filhos. `null` sem conexão com o Azure. */
  async function cardStatus(cardId: number): Promise<CardStatus | null> {
    const org = orgOf();
    if (!services.azure?.cardStatus || !org) return null;
    try {
      return await services.azure.cardStatus(org, cardId);
    } catch (error) {
      connectionProblem(error);
      throw error;
    }
  }

  /**
   * A pessoa escolheu o estado de um card: vai para o Azure só se o card ainda
   * estiver na revisão que ela viu. As tarefas desse card acompanham (concluída
   * quando o trabalho dele acabou, de volta quando reaberto), e o card pai, se
   * for de uma tarefa, recontam os filhos abertos.
   */
  async function setCardState(cardId: number, state: string, rev: number): Promise<CardStateResult> {
    const azure = services.azure;
    const org = orgOf();
    if (!azure?.cardStatus || !org || !read().features.cardsMove) return { ok: false, why: 'offline' };
    let now: CardNow;
    try {
      now = await azure.changeCard(org, cardId, [{ op: 'add', path: '/fields/System.State', value: state }], rev);
    } catch (error) {
      if (error instanceof CardChangedError) return { ok: false, why: 'changed' };
      if (error instanceof CardRefusedError) return { ok: false, why: 'refused', said: error.reason };
      connectionProblem(error);
      throw error;
    }
    const status = await azure.cardStatus(org, cardId).catch(() => undefined);
    // O pai que é de uma tarefa reconta: um filho que fechou (ou reabriu) muda o "N abertos dentro".
    const parentId = status?.parentId;
    const parent =
      parentId !== undefined && read().tasks.some((each) => each.cardId === parentId && each.card) ? await azure.cardStatus(org, parentId).catch(() => undefined) : undefined;
    const context = host.context();
    let next = read();
    for (const task of next.tasks.filter((each) => each.cardId === cardId)) {
      // O que estava a caminho do card perde o sentido: a pessoa acabou de dizer onde ele fica.
      const followed = withBoard(followCard(task, now), ({ move: _old, moved: _undo, problem: _refused, ...rest }) => rest);
      next = { ...next, tasks: next.tasks.map((each) => (each.id === task.id ? { ...followed, history: [{ at: context.now, text: t.board.moved(cardId, now.state) }, ...followed.history] } : each)) };
      if (endsWork(now.category) && task.stage !== 'done') next = moveTask(next, task.id, 'done', context);
      else if (!endsWork(now.category) && task.stage === 'done') next = moveTask(next, task.id, stageOfCard(now.category), context);
    }
    if (parent) {
      const open = openChildrenIn(parent.children).length;
      next = { ...next, tasks: next.tasks.map((each) => (each.cardId === parentId && each.card ? { ...each, card: { ...each.card, openChildren: open } } : each)) };
    }
    write(next);
    return {
      ok: true,
      status: status ?? { id: cardId, rev: now.rev, project: '', type: '', title: '', url: '', state: now.state, category: now.category, moves: [], children: [] },
    };
  }

  return {
    cardStatus,
    setCardState,

    send(taskId) {
      if (taskId) return send(taskId);
      // Sozinho (sem uma tarefa pedida pela pessoa), o card só muda com os cards liberados; senão, espera o ok em "Para aprovar".
      if (!mayActAlone(read().settings, 'cards')) return Promise.resolve();
      return Promise.all(read().tasks.map((task) => (waiting(task, read().settings) ? send(task.id) : Promise.resolve()))).then(() => undefined);
    },

    previewConclude: preview,

    async concludeTask(taskId) {
      const task = taskOf(taskId);
      if (!task) throw new Error(`Unknown task "${taskId}".`);
      // Um card que se move: antes se pergunta para onde ele vai; sem acesso ao Azure, isso é dito e nada muda.
      const shown = task.card && read().features.cardsMove ? await preview(taskId) : null;
      const context = host.context();
      if (!shown) {
        // Nenhum card para mover (ou ele já está lá): concluída aqui.
        write(moveTask(read(), taskId, 'done', context));
        return;
      }
      const stopped = endFocusOn(read(), taskId, context);
      // O card se move como mostrado; a tarefa fica concluída quando o Azure aceitar.
      write({
        ...stopped,
        tasks: stopped.tasks.map((each) => (each.id === taskId ? withBoard(each, (board) => ({ ...board, move: { why: 'done', from: shown.from, state: shown.to, at: context.now } })) : each)),
      });
      await send(taskId);
    },

    async undoCardMove(taskId) {
      const task = taskOf(taskId);
      const moved = task?.board?.moved;
      if (!task?.card || !moved || task.card.state !== moved.to) return;
      const context = host.context();
      // "Não é esta": a tarefa deixa de ser a tarefa atual, e o card dela volta.
      write(endFocusOn(read(), taskId, context));
      changeTask(taskId, (current) => withBoard(current, ({ moved: _undone, ...rest }) => ({ ...rest, move: { why: 'undo', from: moved.to, state: moved.from, at: context.now } })));
      await send(taskId);
    },
  };
}
