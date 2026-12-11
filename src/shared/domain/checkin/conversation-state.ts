import type { Snapshot } from '../snapshot';
import type { ChangeUndo, Conversation, ConversationChange, ConversationUpdate, Question, Task, TaskDetails, Turn, TurnReading } from '../model';
import type { Candidate } from '../brain/brain-judge';
import { canUndo as canUndoTask, waitsForPerson } from '../tasks/auto';
import { MOST_FOLLOW_UPS, MOST_UPDATES, agendaOf, dayQuestion, planUpdate, stillAskable } from './conversation';
import { markDayLogDone } from './day-log';
import { createTaskFromRequest, editTask } from '../tasks/auto-state';
import { changeTask } from '../connections/connected-state';
import { withBoard } from '../tasks/board-state';
import { canUndo, judgeFinding, learn, undoBrain } from '../brain/brain-state';
import { seenCard } from '../connections/connected-state';
import { focusTask } from '../tasks/focus-state';
import { addInboxItem, addPending, releaseHeldNotes, removePending, saveStoppedNote, setPendingDone } from '../tasks/transitions';
import type { ChangeContext } from '../tasks/transitions';

/**
 * A Conversa como mudanças simples no retrato: abrir, fazer uma pergunta de
 * cada vez, receber a resposta, fazer cada mudança (da lista fechada, conferida
 * pelas regras) com o que é preciso para desfazê-la, e fechar.
 *
 * Nada aqui fala com o lado de fora: o motor lê as respostas com a IA, envia o
 * que chega aos cards e desfaz o movimento de um card no Azure.
 */

const conversationOf = (snapshot: Snapshot): Conversation | undefined =>
  snapshot.conversation && !snapshot.conversation.endedAt ? snapshot.conversation : undefined;

const withConversation = (snapshot: Snapshot, conversation: Conversation): Snapshot => ({ ...snapshot, conversation });

/** A rodada que espera uma resposta, se houver. */
export function currentTurn(snapshot: Snapshot): Turn | undefined {
  const conversation = conversationOf(snapshot);
  return conversation?.current ? conversation.turns.find((turn) => turn.id === conversation.current) : undefined;
}

/**
 * Uma Conversa nova, com as perguntas deste horário do dia, e a primeira já
 * feita. Uma de cada vez. Para registrar o dia (`day`), ela começa por "O que
 * você fez hoje?"; com uma Conversa já aberta, essa pergunta vem logo depois da
 * que está na tela.
 */
export function openConversation(snapshot: Snapshot, context: ChangeContext, { day = false }: { day?: boolean } = {}): Snapshot {
  const open = conversationOf(snapshot);
  if (open) {
    if (!day || open.day) return snapshot;
    const asked = open.turns.some((turn) => turn.question.kind === 'day') || open.next.some((question) => question.kind === 'day');
    return askNext(withConversation(snapshot, { ...open, day: true, next: asked ? open.next : [dayQuestion(), ...open.next] }), context);
  }
  const conversation: Conversation = {
    id: context.newId('cv'),
    startedAt: context.now,
    turns: [],
    next: agendaOf(snapshot, new Date(context.now), { day }),
    changes: [],
    credits: 0,
    ...(day ? { day: true as const } : {}),
  };
  return askNext(withConversation(snapshot, conversation), context);
}

/** A próxima pergunta que ainda faz sentido: o assunto dela pode ter mudado enquanto a Conversa seguia. */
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

/** A resposta à pergunta da tela: a rodada deixa de ser a atual (quem chamou faz a próxima pergunta). */
export function answerCurrent(snapshot: Snapshot, text: string, by: 'voice' | 'typed', context: ChangeContext): { snapshot: Snapshot; turn: Turn | null } {
  const conversation = conversationOf(snapshot);
  const turn = currentTurn(snapshot);
  const said = text.trim();
  if (!conversation || !turn || !said) return { snapshot, turn: null };
  const answered: Turn = { ...turn, answer: { text: said, by, at: context.now } };
  const { current: _answered, ...rest } = conversation;
  const next = withConversation(snapshot, { ...rest, turns: conversation.turns.map((each) => (each.id === turn.id ? answered : each)) });
  // "O que você fez hoje?" respondida: o dia está registrado, e o lembrete não volta hoje.
  return { snapshot: turn.question.kind === 'day' ? markDayLogDone(next, new Date(context.now)) : next, turn: answered };
}

/** "Pular": a pergunta fica sem resposta, e vem a próxima. */
export function skipCurrent(snapshot: Snapshot, context: ChangeContext): Snapshot {
  const conversation = conversationOf(snapshot);
  const turn = currentTurn(snapshot);
  if (!conversation || !turn) return snapshot;
  const { current: _skipped, ...rest } = conversation;
  const skipped = withConversation(snapshot, { ...rest, turns: conversation.turns.map((each) => (each.id === turn.id ? { ...each, skipped: true as const } : each)) });
  return askNext(skipped, context);
}

/** Como uma resposta está sendo entendida e, depois que a IA a leu, o que ela entendeu. */
export function setReading(snapshot: Snapshot, turnId: string, reading: TurnReading, heard?: string): Snapshot {
  return changeTurn(snapshot, turnId, (turn) => ({ ...turn, reading, ...(heard ? { heard } : {}) }));
}

/** Os créditos que a IA usou na Conversa: eles contam no mês, nunca no dia do Automático. */
export function addConversationCredits(snapshot: Snapshot, credits: number): Snapshot {
  const conversation = conversationOf(snapshot);
  return conversation && credits > 0 ? withConversation(snapshot, { ...conversation, credits: conversation.credits + credits }) : snapshot;
}

/** A pergunta de volta da IA, feita em seguida; no máximo quatro num check-in. */
export function followUp(snapshot: Snapshot, turnId: string, text: string, context: ChangeContext): Snapshot {
  const conversation = conversationOf(snapshot);
  const turn = conversation?.turns.find((each) => each.id === turnId);
  const said = text.trim();
  if (!conversation || !turn || !said) return snapshot;
  const asked = [...conversation.turns.map((each) => each.question), ...conversation.next].filter((question) => question.kind === 'follow-up').length;
  if (asked >= MOST_FOLLOW_UPS) return snapshot;
  // Uma tarefa que esta resposta acabou de criar: a pergunta de volta é sobre ela (o Product Owner completando o que falta).
  const created = [...conversation.changes].reverse().find((change) => change.turnId === turnId && change.state === 'applied' && change.undo?.kind === 'task');
  const taskId = created?.undo?.kind === 'task' ? created.undo.taskId : turn.question.taskId;
  const question: Question = {
    id: context.newId('fq'),
    kind: 'follow-up',
    text: said,
    expects: 'text',
    ...(taskId ? { taskId } : {}),
  };
  // Logo depois das perguntas de volta que já estão esperando, na ordem em que vieram.
  const waiting = conversation.next.findIndex((each) => each.kind !== 'follow-up');
  const at = waiting === -1 ? conversation.next.length : waiting;
  const next = [...conversation.next.slice(0, at), question, ...conversation.next.slice(at)];
  return askNext(withConversation(snapshot, { ...conversation, next }), context);
}

/* -------------------------------------------------------------- mudanças */

const taskOf = (snapshot: Snapshot, taskId: string): Task | undefined => snapshot.tasks.find((task) => task.id === taskId);

/** O que o check-in pode completar numa tarefa, como está agora. */
function detailsOf(task: Task): TaskDetails {
  return {
    summary: task.summary,
    acceptance: [...task.acceptance],
    ...(task.requestedBy ? { requestedBy: task.requestedBy } : {}),
    ...(task.systemId ? { systemId: task.systemId } : {}),
  };
}

const sameDetails = (a: TaskDetails, b: TaskDetails): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Faz uma mudança e diz o que é preciso para desfazê-la; `refused` quando o juiz do segundo cérebro não quis guardá-la. */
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
    case 'task': {
      const said = update.summary.trim() || update.title;
      const asked = addInboxItem(
        snapshot,
        { text: said, source: 'conversation', ...(update.from ? { from: update.from } : {}), ...(update.systemId ? { systemId: update.systemId } : {}) },
        context,
      );
      const created = createTaskFromRequest(
        asked.snapshot,
        asked.result.id,
        {
          title: update.title,
          summary: update.summary,
          acceptance: update.acceptance,
          ...(update.systemId ? { systemId: update.systemId } : {}),
          ...(update.priority ? { priority: update.priority } : {}),
          ...(update.dueOn ? { dueOn: update.dueOn } : {}),
        },
        { automatic: false, draftBy: 'ai', ...(update.from ? { requestedBy: update.from } : {}) },
        context,
      );
      const taskId = created.result.id;
      const next = update.start ? focusTask(created.snapshot, taskId, 'click', context) : created.snapshot;
      return {
        snapshot: next,
        undo: { kind: 'task', taskId, started: Boolean(update.start), ...(update.start && snapshot.focus ? { focusBefore: snapshot.focus } : {}) },
      };
    }
    case 'details': {
      const task = taskOf(snapshot, update.taskId);
      if (!task) return { snapshot };
      const before = detailsOf(task);
      const next = editTask(
        snapshot,
        update.taskId,
        {
          ...(update.summary !== undefined ? { summary: update.summary } : {}),
          ...(update.acceptance !== undefined ? { acceptance: update.acceptance } : {}),
          ...(update.systemId !== undefined ? { systemId: update.systemId } : {}),
          ...(update.requestedBy !== undefined ? { requestedBy: update.requestedBy } : {}),
        },
        context,
      );
      const after = taskOf(next, update.taskId);
      return { snapshot: next, undo: { kind: 'details', taskId: update.taskId, before, written: after ? detailsOf(after) : before } };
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
      // Concluir é sempre um clique da pessoa, com a prévia do card: nunca é feito aqui.
      return { snapshot };
  }
}

/**
 * As mudanças entendidas a partir de uma resposta, cada uma conferida pelas
 * regras: feita (com o que é preciso para desfazê-la), esperando um clique
 * (concluir, ou o que foi oferecido sem a IA), ou recusada, dizendo por quê.
 * No máximo seis.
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
 * "Começar", "Virar pedido", "Guardar como onde parou": uma mudança que esperava
 * o clique da pessoa é feita agora, se as regras ainda deixarem. Concluir não é
 * feito aqui: a tela faz isso com a prévia do card.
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
 * Se uma mudança ainda pode ser desfeita: a Conversa está aberta, e nada mudou
 * desde então o que ela mudou (a nota, a data, a pendência, a tarefa em que a
 * pessoa está). Um movimento do card no Azure é o motor que confere.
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
      // Ainda na Caixa de entrada, sem nada sendo feito com ele; ou já uma tarefa que o Automático consegue devolver.
      const item = snapshot.inbox.find((each) => each.id === undo.inboxId);
      if (item) return waitsForPerson(item);
      const task = snapshot.tasks.find((each) => each.origin?.request.id === undo.inboxId);
      return Boolean(task && canUndoTask(snapshot, task));
    }
    case 'task': {
      // A tarefa criada ainda é só o que o check-in escreveu: sem card, sem pendências, sem nada andado além de começar.
      const task = taskOf(snapshot, undo.taskId);
      if (!task || task.card || task.cardId !== undefined) return false;
      if (snapshot.pending.some((item) => item.taskId === task.id)) return false;
      return task.stage === 'todo' || (undo.started && task.stage === 'doing');
    }
    case 'details': {
      const task = taskOf(snapshot, undo.taskId);
      return Boolean(task && sameDetails(detailsOf(task), undo.written));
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

/** "Desfazer": volta o que a mudança mudou, enquanto nada mexeu nisso desde então. */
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
          // Nada chegou ao card: o comentário ficou guardado para o fim da Conversa.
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
          // Um movimento do card que ainda espera para ser enviado é só descartado; um que já foi feito, o motor desfaz.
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
      // Um pedido que já virou tarefa é devolvido antes à Caixa de entrada pelo motor (o "Desfazer" do Automático).
      if (!next.inbox.some((item) => item.id === undo.inboxId)) return next;
      next = { ...next, inbox: next.inbox.filter((item) => item.id !== undo.inboxId) };
      break;
    case 'task': {
      const focus = next.focus?.taskId === undo.taskId ? undo.focusBefore : next.focus;
      const { focus: _was, ...rest } = next;
      next = { ...rest, ...(focus ? { focus } : {}), tasks: next.tasks.filter((task) => task.id !== undo.taskId) };
      break;
    }
    case 'details':
      next = changeTask(next, undo.taskId, (task) => {
        const { requestedBy: _r, systemId: _s, ...without } = task;
        return { ...without, ...undo.before, acceptance: [...undo.before.acceptance] };
      });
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
 * A Conversa termina: o que ela disse sobre onde a pessoa parou vai agora para
 * os cards, uma vez só. Ela fica na memória, encerrada, para o resumo.
 */
export function closeConversation(snapshot: Snapshot, context: ChangeContext): Snapshot {
  const conversation = conversationOf(snapshot);
  if (!conversation) return snapshot;
  const { current: _current, ...rest } = conversation;
  const ended = withConversation(snapshot, { ...rest, next: [], endedAt: context.now });
  return releaseHeldNotes(ended);
}
