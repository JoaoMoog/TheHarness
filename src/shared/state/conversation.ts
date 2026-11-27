import type { Snapshot } from '../api';
import type { ChangeUndo, Conversation, ConversationChange, ConversationUpdate, Question, Task, Turn, TurnReading } from '../domain';
import type { Candidate } from '../rules/brain-judge';
import { canUndo as canUndoTask, waitsForPerson } from '../rules/auto';
import { MOST_FOLLOW_UPS, MOST_UPDATES, agendaOf, planUpdate, stillAskable } from '../rules/conversation';
import { editTask } from './auto';
import { withBoard } from './board';
import { canUndo, judgeFinding, learn, undoBrain } from './brain';
import { seenCard } from './connected';
import { focusTask } from './focus';
import { addInboxItem, addPending, releaseHeldNotes, removePending, saveStoppedNote, setPendingDone } from './transitions';
import type { ChangeContext } from './transitions';

/**
 * The Conversa as plain changes to the picture: open it, ask one question at
 * a time, take the answer, make each change (from the closed list, checked
 * by the rules) with what it takes to undo it, and close it.
 *
 * Nothing here talks to the outside: the engine reads the answers with the
 * AI, sends what reaches the cards, and undoes a card's move in Azure.
 */

const conversationOf = (snapshot: Snapshot): Conversation | undefined =>
  snapshot.conversation && !snapshot.conversation.endedAt ? snapshot.conversation : undefined;

const withConversation = (snapshot: Snapshot, conversation: Conversation): Snapshot => ({ ...snapshot, conversation });

/** The turn waiting for an answer, if any. */
export function currentTurn(snapshot: Snapshot): Turn | undefined {
  const conversation = conversationOf(snapshot);
  return conversation?.current ? conversation.turns.find((turn) => turn.id === conversation.current) : undefined;
}

/** A new Conversa, with the questions of this time of the day, and the first one asked. One at a time. */
export function openConversation(snapshot: Snapshot, context: ChangeContext): Snapshot {
  if (conversationOf(snapshot)) return snapshot;
  const conversation: Conversation = {
    id: context.newId('cv'),
    startedAt: context.now,
    turns: [],
    next: agendaOf(snapshot, new Date(context.now)),
    changes: [],
    credits: 0,
  };
  return askNext(withConversation(snapshot, conversation), context);
}

/** The next question that still makes sense: what it was about may have changed while the Conversa went on. */
export function askNext(snapshot: Snapshot, context: ChangeContext): Snapshot {
  const conversation = conversationOf(snapshot);
  if (!conversation || currentTurn(snapshot)) return snapshot;
  const next = [...conversation.next];
  while (next.length > 0) {
    const question = next.shift() as Question;
    if (!stillAskable(question, snapshot)) continue;
    const turn: Turn = { id: context.newId('tn'), question, askedAt: context.now };
    return withConversation(snapshot, { ...conversation, turns: [...conversation.turns, turn], current: turn.id, next });
  }
  const { current: _done, ...rest } = conversation;
  return withConversation(snapshot, { ...rest, next: [] });
}

function changeTurn(snapshot: Snapshot, turnId: string, change: (turn: Turn) => Turn): Snapshot {
  const conversation = conversationOf(snapshot);
  if (!conversation?.turns.some((turn) => turn.id === turnId)) return snapshot;
  return withConversation(snapshot, { ...conversation, turns: conversation.turns.map((turn) => (turn.id === turnId ? change(turn) : turn)) });
}

/** The answer to the question on the screen: the turn is no longer current (the next one is asked by the caller). */
export function answerCurrent(snapshot: Snapshot, text: string, by: 'voice' | 'typed', context: ChangeContext): { snapshot: Snapshot; turn: Turn | null } {
  const conversation = conversationOf(snapshot);
  const turn = currentTurn(snapshot);
  const said = text.trim();
  if (!conversation || !turn || !said) return { snapshot, turn: null };
  const answered: Turn = { ...turn, answer: { text: said, by, at: context.now } };
  const { current: _answered, ...rest } = conversation;
  return {
    snapshot: withConversation(snapshot, { ...rest, turns: conversation.turns.map((each) => (each.id === turn.id ? answered : each)) }),
    turn: answered,
  };
}

/** "Pular": the question stays unanswered, and the next one comes. */
export function skipCurrent(snapshot: Snapshot, context: ChangeContext): Snapshot {
  const conversation = conversationOf(snapshot);
  const turn = currentTurn(snapshot);
  if (!conversation || !turn) return snapshot;
  const { current: _skipped, ...rest } = conversation;
  const skipped = withConversation(snapshot, { ...rest, turns: conversation.turns.map((each) => (each.id === turn.id ? { ...each, skipped: true as const } : each)) });
  return askNext(skipped, context);
}

/** How an answer is being understood, and, once the AI read it, what it understood. */
export function setReading(snapshot: Snapshot, turnId: string, reading: TurnReading, heard?: string): Snapshot {
  return changeTurn(snapshot, turnId, (turn) => ({ ...turn, reading, ...(heard ? { heard } : {}) }));
}

/** Credits the AI used for the Conversa: they count in the month, never in Automático's day. */
export function addConversationCredits(snapshot: Snapshot, credits: number): Snapshot {
  const conversation = conversationOf(snapshot);
  return conversation && credits > 0 ? withConversation(snapshot, { ...conversation, credits: conversation.credits + credits }) : snapshot;
}

/** The AI's question back, asked next; at most two in a Conversa. */
export function followUp(snapshot: Snapshot, turnId: string, text: string, context: ChangeContext): Snapshot {
  const conversation = conversationOf(snapshot);
  const turn = conversation?.turns.find((each) => each.id === turnId);
  const said = text.trim();
  if (!conversation || !turn || !said) return snapshot;
  const asked = [...conversation.turns.map((each) => each.question), ...conversation.next].filter((question) => question.kind === 'follow-up').length;
  if (asked >= MOST_FOLLOW_UPS) return snapshot;
  const question: Question = {
    id: context.newId('fq'),
    kind: 'follow-up',
    text: said,
    expects: 'text',
    ...(turn.question.taskId ? { taskId: turn.question.taskId } : {}),
  };
  // Right after the questions back already waiting, in the order they came.
  const waiting = conversation.next.findIndex((each) => each.kind !== 'follow-up');
  const at = waiting === -1 ? conversation.next.length : waiting;
  const next = [...conversation.next.slice(0, at), question, ...conversation.next.slice(at)];
  return askNext(withConversation(snapshot, { ...conversation, next }), context);
}

/* --------------------------------------------------------------- changes */

const taskOf = (snapshot: Snapshot, taskId: string): Task | undefined => snapshot.tasks.find((task) => task.id === taskId);

/** Makes one change and says what it takes to undo it; `refused` when the second brain's judge would not keep it. */
function make(snapshot: Snapshot, update: ConversationUpdate, context: ChangeContext): { snapshot: Snapshot; undo?: ChangeUndo; refused?: 'judge' } {
  switch (update.kind) {
    case 'stopped': {
      const before = taskOf(snapshot, update.taskId)?.stoppedAt;
      const next = saveStoppedNote(snapshot, update.taskId, update.text, context, { holdCard: true });
      return {
        snapshot: next,
        undo: { kind: 'stopped', taskId: update.taskId, written: update.text, ...(before ? { before: { note: before.note, at: before.at } } : {}) },
      };
    }
    case 'focus': {
      const task = taskOf(snapshot, update.taskId);
      const next = focusTask(snapshot, update.taskId, 'click', context);
      const after = taskOf(next, update.taskId);
      const cardMoved = Boolean(after?.board?.move?.why === 'start' && task?.board?.move === undefined);
      return {
        snapshot: next,
        undo: { kind: 'focus', taskId: update.taskId, stageBefore: task?.stage ?? 'todo', cardMoved, ...(snapshot.focus ? { before: snapshot.focus } : {}) },
      };
    }
    case 'pending-add': {
      const added = addPending(snapshot, update.taskId, { text: update.text, source: 'conversation' }, context);
      return { snapshot: added.snapshot, undo: { kind: 'pending-add', pendingId: added.result.id } };
    }
    case 'pending-done':
      return { snapshot: setPendingDone(snapshot, update.pendingId, true, context), undo: { kind: 'pending-done', pendingId: update.pendingId } };
    case 'request': {
      const added = addInboxItem(snapshot, { text: update.text, source: 'conversation', ...(update.from ? { from: update.from } : {}), ...(update.systemId ? { systemId: update.systemId } : {}) }, context);
      return { snapshot: added.snapshot, undo: { kind: 'request', inboxId: added.result.id } };
    }
    case 'due': {
      const before = taskOf(snapshot, update.taskId)?.dueOn ?? null;
      return { snapshot: editTask(snapshot, update.taskId, { dueOn: update.dueOn }, context), undo: { kind: 'due', taskId: update.taskId, before, written: update.dueOn } };
    }
    case 'priority': {
      const before = taskOf(snapshot, update.taskId)?.priority ?? 2;
      return {
        snapshot: editTask(snapshot, update.taskId, { priority: update.priority }, context),
        undo: { kind: 'priority', taskId: update.taskId, before, written: update.priority },
      };
    }
    case 'remember': {
      const candidate: Candidate = {
        kind: update.noteKind,
        text: update.text,
        ...(update.systemId ? { systemId: update.systemId } : {}),
        repositoryIds: [],
        paths: [],
        source: { kind: 'conversation' },
      };
      const known = new Set(snapshot.brainLog.map((event) => event.id));
      const learned = learn(snapshot, candidate, context);
      const events = learned.snapshot.brainLog.filter((event) => !known.has(event.id));
      if (!learned.result) return { snapshot: learned.snapshot, refused: 'judge' };
      return { snapshot: learned.snapshot, undo: { kind: 'remember', eventIds: events.map((event) => event.id) } };
    }
    case 'questions-sent': {
      let next = snapshot;
      for (const findingId of update.findingIds) next = judgeFinding(next, update.taskId, findingId, { kind: 'asked' }, context).snapshot;
      return { snapshot: next, undo: { kind: 'questions-sent', taskId: update.taskId, findingIds: update.findingIds } };
    }
    case 'seen-card': {
      const arrivedAt = taskOf(snapshot, update.taskId)?.card?.arrivedAt ?? context.now;
      return { snapshot: seenCard(snapshot, update.taskId), undo: { kind: 'seen-card', taskId: update.taskId, arrivedAt } };
    }
    case 'conclude':
      // Concluding is always the person's click, with the card's preview: never made here.
      return { snapshot };
  }
}

/**
 * The changes understood from one answer, each checked by the rules: made
 * (with what it takes to undo it), waiting for a click (concluding, or what
 * was offered without the AI), or refused, saying why. At most six.
 */
export function applyUpdates(
  snapshot: Snapshot,
  turnId: string,
  updates: readonly ConversationUpdate[],
  by: 'rules' | 'ai',
  context: ChangeContext,
  options: { propose?: boolean } = {},
): Snapshot {
  let next = snapshot;
  for (const update of updates) {
    const conversation = conversationOf(next);
    if (!conversation) return next;
    const made = conversation.changes.filter((change) => change.turnId === turnId && change.state !== 'refused').length;
    const plan = made >= MOST_UPDATES ? ({ state: 'refuse', refused: 'too-many' } as const) : planUpdate(update, next, conversation.changes);
    const base = { id: context.newId('ch'), turnId, update, by, at: context.now };
    let change: ConversationChange;
    if (plan.state === 'refuse') {
      change = { ...base, state: 'refused', refused: plan.refused };
    } else if (plan.state === 'propose' || options.propose) {
      change = { ...base, state: 'proposed' };
    } else {
      const result = make(next, update, context);
      next = result.snapshot;
      change = result.refused ? { ...base, state: 'refused', refused: result.refused } : { ...base, state: 'applied', ...(result.undo ? { undo: result.undo } : {}) };
    }
    const now = conversationOf(next) ?? conversation;
    next = withConversation(next, { ...now, changes: [...now.changes, change] });
  }
  return next;
}

function changeOf(snapshot: Snapshot, changeId: string): ConversationChange | undefined {
  return conversationOf(snapshot)?.changes.find((change) => change.id === changeId);
}

function markChange(snapshot: Snapshot, changeId: string, change: (each: ConversationChange) => ConversationChange): Snapshot {
  const conversation = conversationOf(snapshot);
  if (!conversation) return snapshot;
  return withConversation(snapshot, { ...conversation, changes: conversation.changes.map((each) => (each.id === changeId ? change(each) : each)) });
}

/**
 * "Começar", "Virar pedido", "Guardar como onde parou": a change that waited
 * for the person's click is made now, if the rules still allow it.
 * Concluding is not made here: the screen does it with the card's preview.
 */
export function acceptChange(snapshot: Snapshot, changeId: string, context: ChangeContext): Snapshot {
  const conversation = conversationOf(snapshot);
  const change = changeOf(snapshot, changeId);
  if (!conversation || !change || change.state !== 'proposed') return snapshot;
  if (change.update.kind === 'conclude') return markChange(snapshot, changeId, (each) => ({ ...each, state: 'accepted', at: context.now }));
  const plan = planUpdate(change.update, snapshot, conversation.changes.filter((each) => each.id !== changeId));
  if (plan.state === 'refuse') return markChange(snapshot, changeId, (each) => ({ ...each, state: 'refused', refused: plan.refused }));
  const result = make(snapshot, change.update, context);
  return markChange(result.snapshot, changeId, (each) =>
    result.refused ? { ...each, state: 'refused', refused: result.refused } : { ...each, state: 'accepted', at: context.now, ...(result.undo ? { undo: result.undo } : {}) },
  );
}

/**
 * Whether a change can still be undone: the Conversa is open, and nothing
 * changed what it changed since (the note, the date, the follow-up, the task
 * the person is on). A move of the card in Azure is the engine's to check.
 */
export function canUndoChange(snapshot: Snapshot, changeId: string): boolean {
  const change = changeOf(snapshot, changeId);
  if (!change || (change.state !== 'applied' && change.state !== 'accepted') || !change.undo) return false;
  const undo = change.undo;
  switch (undo.kind) {
    case 'stopped':
      return taskOf(snapshot, undo.taskId)?.stoppedAt?.note === undo.written;
    case 'focus':
      return snapshot.focus?.taskId === undo.taskId;
    case 'pending-add': {
      const item = snapshot.pending.find((each) => each.id === undo.pendingId);
      return Boolean(item && !item.doneAt);
    }
    case 'pending-done':
      return Boolean(snapshot.pending.find((each) => each.id === undo.pendingId)?.doneAt);
    case 'request': {
      // Still in the inbox, with nothing being done with it; or already a task Automático can put back.
      const item = snapshot.inbox.find((each) => each.id === undo.inboxId);
      if (item) return waitsForPerson(item);
      const task = snapshot.tasks.find((each) => each.origin?.request.id === undo.inboxId);
      return Boolean(task && canUndoTask(snapshot, task));
    }
    case 'due':
      return (taskOf(snapshot, undo.taskId)?.dueOn ?? null) === undo.written;
    case 'priority':
      return taskOf(snapshot, undo.taskId)?.priority === undo.written;
    case 'remember':
      return undo.eventIds.some((id) => {
        const event = snapshot.brainLog.find((each) => each.id === id);
        return Boolean(event && canUndo(snapshot.brainLog, event));
      });
    case 'questions-sent': {
      const findings = taskOf(snapshot, undo.taskId)?.prevalidation?.findings ?? [];
      return undo.findingIds.every((id) => findings.find((finding) => finding.id === id)?.verdict?.kind === 'asked');
    }
    case 'seen-card': {
      const task = taskOf(snapshot, undo.taskId);
      return Boolean(task?.card && !task.card.arrivedAt && task.stage !== 'done');
    }
  }
}

/** "Desfazer": puts back what the change changed, while nothing changed it since. */
export function undoChange(snapshot: Snapshot, changeId: string, context: ChangeContext): Snapshot {
  const change = changeOf(snapshot, changeId);
  if (!change?.undo || !canUndoChange(snapshot, changeId)) return snapshot;
  const undo = change.undo;
  let next = snapshot;
  switch (undo.kind) {
    case 'stopped':
      next = {
        ...next,
        tasks: next.tasks.map((task) => {
          if (task.id !== undo.taskId) return task;
          const { stoppedAt: _said, ...without } = task;
          // Nothing reached the card: the comment was held for the end of the Conversa.
          return undo.before ? { ...without, stoppedAt: undo.before } : without;
        }),
      };
      break;
    case 'focus':
      next = {
        ...next,
        focus: undo.before,
        tasks: next.tasks.map((task) => {
          if (task.id !== undo.taskId) return task;
          // A move of the card still waiting to be sent is simply dropped; one already made is the engine's to take back.
          const waiting = undo.cardMoved && task.board?.move?.why === 'start';
          const unmoved = waiting ? withBoard(task, ({ move: _move, ...board }) => board) : task;
          return undo.stageBefore === 'todo' && unmoved.stage === 'doing' ? { ...unmoved, stage: 'todo' } : unmoved;
        }),
      };
      break;
    case 'pending-add':
      next = removePending(next, undo.pendingId);
      break;
    case 'pending-done':
      next = setPendingDone(next, undo.pendingId, false, context);
      break;
    case 'request':
      // A request that already became a task is put back in the inbox by the engine first (Automático's "Desfazer").
      if (!next.inbox.some((item) => item.id === undo.inboxId)) return next;
      next = { ...next, inbox: next.inbox.filter((item) => item.id !== undo.inboxId) };
      break;
    case 'due':
      next = editTask(next, undo.taskId, { dueOn: undo.before }, context);
      break;
    case 'priority':
      next = editTask(next, undo.taskId, { priority: undo.before }, context);
      break;
    case 'remember':
      for (const id of undo.eventIds) next = undoBrain(next, id, context);
      break;
    case 'questions-sent':
      for (const findingId of undo.findingIds) next = judgeFinding(next, undo.taskId, findingId, null, context).snapshot;
      break;
    case 'seen-card':
      next = {
        ...next,
        tasks: next.tasks.map((task) => (task.id === undo.taskId && task.card ? { ...task, card: { ...task.card, arrivedAt: undo.arrivedAt } } : task)),
      };
      break;
  }
  return markChange(next, changeId, (each) => ({ ...each, state: 'undone', at: context.now }));
}

/**
 * The Conversa ends: what it said about where the person stopped goes to the
 * cards now, once. It stays in memory, ended, for its summary.
 */
export function closeConversation(snapshot: Snapshot, context: ChangeContext): Snapshot {
  const conversation = conversationOf(snapshot);
  if (!conversation) return snapshot;
  const { current: _current, ...rest } = conversation;
  const ended = withConversation(snapshot, { ...rest, next: [], endedAt: context.now });
  return releaseHeldNotes(ended);
}
