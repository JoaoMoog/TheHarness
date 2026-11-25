import type { HarnessApi, Snapshot } from '../api';
import type { CardCategory, CardNote, Task } from '../domain';
import { cardNoteText, isNoteOf, projectOfCard, stageOfCard, stateFor } from '../rules/cards';
import { HOURS_STEP_MINUTES, wholeSteps } from '../rules/time-spent';
import { toLocalDateString } from '../rules/time';
import { variableValue } from '../rules/variables';
import { withBoard } from '../state/board';
import * as connected from '../state/connected';
import { endFocusOn } from '../state/focus';
import { moveTask } from '../state/transitions';
import type { ChangeContext } from '../state/transitions';
import { t } from '../textos';
import { CardChangedError, CardRefusedError, ConnectError } from './services';
import type { AzureService, CardNow, Services } from './services';

/**
 * What the app writes on the person's own card, and nothing else: its state
 * when a task starts (and when the person concludes it, with one click), the
 * hours worked, and "onde parei" as one comment a day. Each change is written
 * down on the task before Azure is asked, sent once, and only if the card is
 * still as it was read: a change cut short is finished later, never twice.
 */

export interface BoardHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Resolves when what was changed so far is on the disk. */
  kept(): Promise<void>;
  /** The smallest piece of time written on a card; tests make it shorter. */
  hoursStep?: number;
}

/** A refusal is not asked again for this long: the same "no" would come back. */
const REFUSED_WAIT_MS = 6 * 3_600_000;
/** Problems that are the Azure connection's: Conexões shows them, with what to do. */
const CONNECTION_PROBLEMS: ReadonlySet<ConnectError['kind']> = new Set(['token-invalid', 'no-access', 'az-login-failed', 'az-missing']);

/** How concluding moves the task's card, shown before. `null`: the task has no card to move. */
export interface ConcludePreview {
  from: string;
  to: string;
}

export type BoardActions = Pick<HarnessApi, 'concludeTask' | 'undoCardMove' | 'previewConclude'> & {
  /** Sends what waits for the card of a task, or of every task. Never throws: what fails waits for the next time. */
  send(taskId?: string): Promise<void>;
};

/** Hours as Azure keeps them: no long tails of digits. A step of 15 minutes is exactly 0.25. */
const round4 = (hours: number): number => Math.round(hours * 10_000) / 10_000;
const sameHours = (a: number | null, b: number): boolean => a !== null && Math.abs(a - b) < 0.00005;

/** Whether the task still has something for its card. */
function waiting(task: Task, settings: Snapshot['settings'], step: number): boolean {
  const board = task.board;
  if (!board || task.cardId === undefined || !task.card) return false;
  return (
    board.move !== undefined ||
    (settings.cardHours && board.hoursField !== 'no' && (board.hours?.sending !== undefined || (board.hours?.pending ?? 0) >= step)) ||
    (settings.cardNotes && (board.notes ?? []).some((note) => note.sent < note.lines.length))
  );
}

export function boardActions(host: BoardHost): BoardActions {
  const { read, write, services } = host;
  const step = host.hoursStep ?? HOURS_STEP_MINUTES;
  /** One sending per task at a time: a second ask waits for it, then looks again. */
  const sending = new Map<string, Promise<void>>();
  const again = new Set<string>();

  const changeTask = (taskId: string, change: (task: Task) => Task): void => {
    const snapshot = read();
    write({ ...snapshot, tasks: snapshot.tasks.map((task) => (task.id === taskId ? change(task) : task)) });
  };
  const taskOf = (taskId: string): Task | undefined => read().tasks.find((task) => task.id === taskId);
  const orgOf = (): string | undefined => variableValue(read().variables, 'AZURE_DEVOPS_ORG');

  /** A problem that is the connection's shows on it. */
  function connectionProblem(error: unknown): void {
    if (!(error instanceof ConnectError) || !CONNECTION_PROBLEMS.has(error.kind)) return;
    const current = connected.connectionOf(read(), 'azure');
    write(connected.patchConnection(read(), 'azure', { status: 'attention', account: current?.account, detail: current?.detail ?? '', problem: { kind: error.kind, detail: error.detail } }));
  }

  /** What Azure refused stays on the task, in its words, and is not asked again for a while. */
  function refused(taskId: string, what: 'move' | 'hours' | 'note', said: string): void {
    const at = host.context().now;
    changeTask(taskId, (task) => withBoard(task, (board) => ({ ...board, problem: { what, said, at } })));
  }
  const recentlyRefused = (task: Task, what: 'move' | 'hours' | 'note'): boolean =>
    task.board?.problem?.what === what && Date.parse(host.context().now) - Date.parse(task.board.problem.at) < REFUSED_WAIT_MS;
  const clearProblem = (task: Task, what: 'move' | 'hours' | 'note'): Task =>
    task.board?.problem?.what === what ? withBoard(task, ({ problem: _gone, ...rest }) => rest) : task;

  /** The card as Azure has it now goes on the task: its state, revision and where it is. */
  const followCard = (task: Task, now: CardNow): Task =>
    task.card ? { ...task, card: { ...task.card, state: now.state, category: now.category, rev: now.rev } } : task;

  async function sendMove(azure: AzureService, org: string, taskId: string): Promise<void> {
    const task = taskOf(taskId);
    const move = task?.board?.move;
    if (!task?.card || task.cardId === undefined || !move || recentlyRefused(task, 'move')) return;
    const project = projectOfCard(task.card.url);
    if (!project) return;
    const goal: CardCategory[] = move.why === 'start' ? ['in-progress', 'resolved', 'completed'] : move.why === 'done' ? ['resolved', 'completed'] : [];
    const to = move.state ?? stateFor(await azure.statesOf(org, project, task.card.type), 'start');
    const drop = (current: Task): Task => withBoard(current, ({ move: _sent, ...rest }) => rest);
    if (!to) {
      // A type with no "in progress" state: there is nowhere to move it.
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
        // Someone moved it already, as far as it was going: nothing to send.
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
          // Started: "Desfazer" can take it back. Concluded: the task is done once the card says so.
          if (move.why === 'start') return withBoard(moved, (board) => ({ ...board, moved: { from: move.from, to, at } }));
          const settled = withBoard(moved, ({ moved: _gone, ...rest }) => rest);
          return move.why === 'done' ? { ...settled, stage: stageOfCard(now.category) } : settled;
        });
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

  async function sendHours(azure: AzureService, org: string, taskId: string): Promise<void> {
    let task = taskOf(taskId);
    if (!task?.card || task.cardId === undefined || !read().settings.cardHours || recentlyRefused(task, 'hours')) return;
    const project = projectOfCard(task.card.url);
    if (!project) return;
    if (task.board?.hoursField === undefined) {
      const has = await azure.hasHours(org, project, task.card.type);
      changeTask(taskId, (current) => withBoard(current, (board) => ({ ...board, hoursField: has ? 'yes' : 'no' })));
      task = taskOf(taskId);
    }
    if (!task || task.cardId === undefined || task.board?.hoursField !== 'yes') return;
    const cardId = task.cardId;

    // A write cut short: the card itself says whether it happened.
    const cut = task.board.hours?.sending;
    if (cut) {
      const now = await azure.cardNow(org, cardId);
      const done = now.rev !== cut.rev && sameHours(now.done, round4((cut.doneBefore ?? 0) + cut.minutes / 60));
      changeTask(taskId, (current) =>
        withBoard(followCard(current, now), (board) => {
          const hours = board.hours ?? { pending: 0, logged: 0 };
          const { sending: _settled, ...rest } = hours;
          return { ...board, hours: done ? { ...rest, pending: Math.max(0, rest.pending - cut.minutes), logged: rest.logged + cut.minutes } : rest };
        }),
      );
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      const pending = taskOf(taskId)?.board?.hours?.pending ?? 0;
      const minutes = wholeSteps(pending, step);
      if (minutes < step || minutes <= 0) return;
      const now = await azure.cardNow(org, cardId);
      changeTask(taskId, (current) =>
        withBoard(followCard(current, now), (board) => ({
          ...board,
          hours: { pending, logged: board.hours?.logged ?? 0, sending: { minutes, doneBefore: now.done, leftBefore: now.left, rev: now.rev } },
        })),
      );
      // Written down before Azure is asked: a write cut short is checked, never added twice.
      await host.kept();
      const add = minutes / 60;
      try {
        const after = await azure.changeCard(
          org,
          cardId,
          [
            { op: 'add', path: '/fields/Microsoft.VSTS.Scheduling.CompletedWork', value: round4((now.done ?? 0) + add) },
            ...(now.left === null ? [] : [{ op: 'add' as const, path: '/fields/Microsoft.VSTS.Scheduling.RemainingWork', value: Math.max(0, round4(now.left - add)) }]),
          ],
          now.rev,
        );
        changeTask(taskId, (current) =>
          clearProblem(
            withBoard(followCard(current, after), (board) => {
              const hours = board.hours ?? { pending: 0, logged: 0 };
              return { ...board, hours: { pending: Math.max(0, hours.pending - minutes), logged: hours.logged + minutes } };
            }),
            'hours',
          ),
        );
      } catch (error) {
        // Not sent: nothing to check later.
        changeTask(taskId, (current) =>
          withBoard(current, (board) => {
            const { sending: _not, ...rest } = board.hours ?? { pending: 0, logged: 0 };
            return { ...board, hours: rest };
          }),
        );
        if (error instanceof CardChangedError) continue;
        if (error instanceof CardRefusedError) {
          refused(taskId, 'hours', error.reason);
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
      // Made before but not written down (the app closed in between): the app's own comment of the day is found.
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
    // Days fully on the card, before today, are not kept any more.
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
    if (!azure || !org || !snapshot.features.cardsMove || !task || !waiting(task, snapshot.settings, step)) return;
    try {
      await sendMove(azure, org, taskId);
      await sendHours(azure, org, taskId);
      await sendNotes(azure, org, taskId);
    } catch (error) {
      // What could not be sent waits for the next time; a connection problem shows on the connection.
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

  /** How concluding the task moves its card. */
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

  return {
    send(taskId) {
      if (taskId) return send(taskId);
      return Promise.all(read().tasks.map((task) => (waiting(task, read().settings, step) ? send(task.id) : Promise.resolve()))).then(() => undefined);
    },

    previewConclude: preview,

    async concludeTask(taskId) {
      const task = taskOf(taskId);
      if (!task) throw new Error(`Unknown task "${taskId}".`);
      // A card that moves is asked first where it goes; Azure out of reach says so, and nothing changes.
      const shown = task.card && read().features.cardsMove ? await preview(taskId) : null;
      const context = host.context();
      if (!shown) {
        // No card to move (or it is there already): done here.
        write(moveTask(read(), taskId, 'done', context));
        return;
      }
      const stopped = endFocusOn(read(), taskId, context);
      // The card moves as shown; the task is done once Azure took it.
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
      // "Not this one": the task is no longer the one the person is on, and its card goes back.
      write(endFocusOn(read(), taskId, context));
      changeTask(taskId, (current) => withBoard(current, ({ moved: _undone, ...rest }) => ({ ...rest, move: { why: 'undo', from: moved.to, state: moved.from, at: context.now } })));
      await send(taskId);
    },
  };
}
