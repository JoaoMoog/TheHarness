import { withDue } from './follow-up';
import type { Snapshot } from '../snapshot';
import type { InboxItemPatch, NewInboxItem, NewPendingItem, StartTaskInput } from '../../contracts/api';
import type {
  InboxItem,
  PendingItem,
  PipelineStage,
  RepositoryDef,
  Settings,
  SystemDef,
  Task,
  TaskDraft,
  TaskOrigin,
  TaskStage,
} from '../model';
import { t } from '../../presentation/textos';
import { noteForCard } from './board-state';
import { endFocusOn } from './focus-state';

/**
 * Cada mudança que uma pessoa faz nos próprios dados, como uma função simples que
 * leva de um retrato do app ao próximo. O exemplo e o app de verdade passam os
 * dois por aqui, então uma regra é escrita, e testada, uma vez só.
 *
 * Nada neste arquivo fala com o lado de fora: nada de Azure, de git ou de IA.
 */

/** O que uma mudança precisa do mundo lá fora: a hora e um id novo. */
export interface ChangeContext {
  now: string;
  newId: (prefix: string) => string;
}

export interface Changed<T> {
  snapshot: Snapshot;
  result: T;
}

function requireTask(snapshot: Snapshot, taskId: string): Task {
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  if (!task) throw new Error(`Unknown task "${taskId}".`);
  return task;
}

function requireRequest(snapshot: Snapshot, inboxId: string): InboxItem {
  const item = snapshot.inbox.find((candidate) => candidate.id === inboxId);
  if (!item) throw new Error(`Unknown request "${inboxId}".`);
  return item;
}

function requirePending(snapshot: Snapshot, pendingId: string): PendingItem {
  const item = snapshot.pending.find((candidate) => candidate.id === pendingId);
  if (!item) throw new Error(`Unknown follow-up "${pendingId}".`);
  return item;
}

function changeTask(snapshot: Snapshot, taskId: string, change: (task: Task) => Task): Snapshot {
  requireTask(snapshot, taskId);
  return { ...snapshot, tasks: snapshot.tasks.map((task) => (task.id === taskId ? change(task) : task)) };
}

/** Uma linha no histórico da tarefa. Ela registra o que aconteceu; não conta como trabalho na tarefa. */
const noted = (task: Task, text: string, now: string): Task => ({
  ...task,
  history: [{ at: now, text }, ...task.history],
});

/** Uma linha no histórico para algo que a pessoa fez na própria tarefa. */
const worked = (task: Task, text: string, now: string): Task => ({ ...noted(task, text, now), lastActivityAt: now });

/* ----------------------------------------------------------------- pedidos */

export function addInboxItem(snapshot: Snapshot, input: NewInboxItem, context: ChangeContext): Changed<InboxItem> {
  const item: InboxItem = { id: context.newId('in'), receivedAt: context.now, ...input };
  return { snapshot: { ...snapshot, inbox: [item, ...snapshot.inbox] }, result: item };
}

/** Corrige um pedido. Um texto vazio não é uma correção, e um nome vazio quer dizer que ninguém foi citado. */
export function editInboxItem(snapshot: Snapshot, inboxId: string, patch: InboxItemPatch): Snapshot {
  requireRequest(snapshot, inboxId);
  return {
    ...snapshot,
    inbox: snapshot.inbox.map((item) => {
      if (item.id !== inboxId) return item;
      const text = patch.text?.trim();
      const { from: _was, ...unnamed } = item;
      const named = patch.from === undefined ? item : patch.from.trim() ? { ...item, from: patch.from.trim() } : unnamed;
      return text ? { ...named, text } : named;
    }),
  };
}

export function discardInboxItem(snapshot: Snapshot, inboxId: string): Snapshot {
  return { ...snapshot, inbox: snapshot.inbox.filter((item) => item.id !== inboxId) };
}

/**
 * Um pedido vira uma tarefa. `cardId` vem quando um card foi criado para ela; sem
 * ele, a tarefa só existe neste computador, por enquanto.
 */
export function convertInboxItem(
  snapshot: Snapshot,
  inboxId: string,
  draft: TaskDraft,
  context: ChangeContext,
  card?: { cardId: number },
): Changed<Task> {
  const item = requireRequest(snapshot, inboxId);
  const task: Task = {
    ...taskFrom(item, draft, context, card),
    history: [{ at: context.now, text: card ? t.history.cardCreated(item.from) : t.history.taskCreated(item.from) }],
    origin: originOf(item, { draftBy: 'person', automatic: false }, context.now),
  };
  return {
    snapshot: { ...snapshot, tasks: [task, ...snapshot.tasks], inbox: snapshot.inbox.filter((candidate) => candidate.id !== inboxId) },
    result: task,
  };
}

/** O pedido como estava, guardado na tarefa que ele virou: os prints dele ficam, e o "Desfazer" pode devolvê-lo exatamente. */
export function originOf(item: InboxItem, how: Pick<TaskOrigin, 'draftBy' | 'automatic'>, now: string): TaskOrigin {
  return {
    request: {
      id: item.id,
      text: item.text,
      from: item.from,
      source: item.source,
      receivedAt: item.receivedAt,
      systemId: item.systemId,
      images: item.images,
      messageIds: item.messageIds,
      ...(item.chat ? { chat: item.chat } : {}),
    },
    ...how,
    createdAt: now,
  };
}

/** Uma tarefa nova a partir de um pedido e do que ela deve dizer. */
function taskFrom(item: InboxItem, given: TaskDraft, context: ChangeContext, card?: { cardId: number }): Omit<Task, 'history'> {
  // Um pedido do Teams sempre ganha prazo: o que a mensagem disse, ou um que o Maestro dá pelo tamanho.
  const draft = item.source === 'teams' ? withDue(given, new Date(context.now)) : given;
  return {
    id: card ? `t-${card.cardId}` : context.newId('t'),
    cardId: card?.cardId,
    title: draft.title,
    systemId: draft.systemId,
    requestedBy: item.from,
    summary: draft.summary,
    acceptance: draft.acceptance,
    priority: draft.priority ?? 2,
    dueOn: draft.dueOn,
    ...(draft.dueOn && draft.dueGuessed ? { dueGuessed: true as const } : {}),
    ...(draft.cardType ? { cardType: draft.cardType } : {}),
    ...(draft.effort ? { effort: draft.effort } : {}),
    stage: 'todo',
    lastActivityAt: context.now,
    repositories: [],
    review: { status: 'none' },
    promotions: { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } },
    clientValidation: 'not-sent',
    documents: [],
  };
}

/* --------------------------------------------------------------- pendências */

/** O pedido sai da Caixa de entrada e vira algo a fazer na tarefa. Ele mantém o id. */
export function attachRequestToTask(
  snapshot: Snapshot,
  inboxId: string,
  taskId: string,
  context: ChangeContext,
): Changed<PendingItem> {
  const item = requireRequest(snapshot, inboxId);
  const pending: PendingItem = {
    id: item.id,
    taskId,
    text: item.text,
    from: item.from,
    source: item.source,
    createdAt: item.receivedAt,
    images: item.images,
    messageIds: item.messageIds,
  };
  const withNote = changeTask(snapshot, taskId, (task) => noted(task, t.history.pendingAdded, context.now));
  return {
    snapshot: {
      ...withNote,
      inbox: withNote.inbox.filter((candidate) => candidate.id !== inboxId),
      pending: [pending, ...withNote.pending],
    },
    result: pending,
  };
}

/** O desfazer de `attachRequestToTask`: de volta para a Caixa de entrada, como estava. */
export function detachPending(snapshot: Snapshot, pendingId: string): Changed<InboxItem> {
  const pending = requirePending(snapshot, pendingId);
  const task = snapshot.tasks.find((candidate) => candidate.id === pending.taskId);
  const item: InboxItem = {
    id: pending.id,
    text: pending.text,
    from: pending.from,
    source: pending.source,
    receivedAt: pending.createdAt,
    systemId: task?.systemId,
    images: pending.images,
    messageIds: pending.messageIds,
  };
  return {
    snapshot: {
      ...snapshot,
      pending: snapshot.pending.filter((candidate) => candidate.id !== pendingId),
      inbox: [item, ...snapshot.inbox],
    },
    result: item,
  };
}

export function addPending(
  snapshot: Snapshot,
  taskId: string,
  input: NewPendingItem,
  context: ChangeContext,
): Changed<PendingItem> {
  requireTask(snapshot, taskId);
  const pending: PendingItem = { id: context.newId('pe'), taskId, createdAt: context.now, ...input };
  return { snapshot: { ...snapshot, pending: [pending, ...snapshot.pending] }, result: pending };
}

export function setPendingDone(snapshot: Snapshot, pendingId: string, done: boolean, context: ChangeContext): Snapshot {
  requirePending(snapshot, pendingId);
  return {
    ...snapshot,
    pending: snapshot.pending.map((item) => {
      if (item.id !== pendingId) return item;
      const { doneAt: _was, ...open } = item;
      return done ? { ...open, doneAt: context.now } : open;
    }),
  };
}

export function removePending(snapshot: Snapshot, pendingId: string): Snapshot {
  return { ...snapshot, pending: snapshot.pending.filter((item) => item.id !== pendingId) };
}

/* ------------------------------------------------------------------ tarefas */

/** Move uma tarefa à mão, para quando nada está conectado para dizer onde ela está. */
export function moveTask(snapshot: Snapshot, taskId: string, stage: TaskStage, context: ChangeContext): Snapshot {
  // Uma tarefa terminada deixa de ser aquela em que a pessoa está: o tempo dela para aqui.
  const before = stage === 'done' ? endFocusOn(snapshot, taskId, context) : snapshot;
  return changeTask(before, taskId, (task) =>
    task.stage === stage ? task : worked({ ...task, stage }, t.history.moved(t.stage[stage]), context.now),
  );
}

export function startTask(snapshot: Snapshot, input: StartTaskInput, context: ChangeContext, bases: Readonly<Record<string, string>> = {}): Snapshot {
  const names = new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(input.repositoryIds);
  return changeTask(snapshot, input.taskId, (task) =>
    worked(
      {
        ...task,
        stage: 'doing',
        repositories: input.repositoryIds.map((repositoryId) => ({
          repositoryId,
          branch: input.branch,
          ...(bases[repositoryId] ? { from: bases[repositoryId] } : {}),
          unsentChanges: 0,
          changedFiles: 0,
        })),
      },
      input.repositoryIds.length > 0 ? t.history.started(names) : t.history.startedPlain,
      context.now,
    ),
  );
}

/** Onde a pessoa parou. Numa tarefa com card, isso também entra no comentário de hoje no card, quando a pessoa quer. */
/**
 * "Onde parei". Com `holdCard` (uma Conversa), o comentário no card espera até a
 * Conversa terminar; uma correção feita enquanto um ainda espera também espera,
 * e toma o lugar dele.
 */
export function saveStoppedNote(snapshot: Snapshot, taskId: string, note: string, context: ChangeContext, options: { holdCard?: boolean } = {}): Snapshot {
  return changeTask(snapshot, taskId, (task) => {
    const toCard = Boolean(task.card) && snapshot.settings.cardNotes;
    const hold = toCard && (options.holdCard === true || (task.stoppedAt?.cardHeld === true && conversationOpen(snapshot)));
    const kept = worked({ ...task, stoppedAt: { note, at: context.now, ...(hold ? { cardHeld: true as const } : {}) } }, t.history.stoppedNote, context.now);
    return toCard && !hold ? noteForCard(kept, note, context.now) : kept;
  });
}

/** Uma Conversa está aberta: o que ela diz sobre onde a pessoa parou espera o fim dela para chegar aos cards. */
export const conversationOpen = (snapshot: Pick<Snapshot, 'conversation'>): boolean => Boolean(snapshot.conversation && !snapshot.conversation.endedAt);

/**
 * Os comentários segurados enquanto uma Conversa estava aberta vão para os cards
 * deles, cada um com a hora em que foi dito; uma tarefa cuja nota mudou desde
 * então fica com a nova. Chamada quando a Conversa termina, e quando o app abre
 * (ele pode ter fechado no meio de uma).
 */
export function releaseHeldNotes(snapshot: Snapshot): Snapshot {
  if (!snapshot.tasks.some((task) => task.stoppedAt?.cardHeld)) return snapshot;
  return {
    ...snapshot,
    tasks: snapshot.tasks.map((task) => {
      const stopped = task.stoppedAt;
      if (!stopped?.cardHeld) return task;
      const { cardHeld: _held, ...released } = stopped;
      const freed: Task = { ...task, stoppedAt: released };
      return task.card && snapshot.settings.cardNotes ? noteForCard(freed, released.note, released.at) : freed;
    }),
  };
}

/* ------------------------------------------------------------------ ajustes */

export function saveSettings(snapshot: Snapshot, patch: Partial<Settings>): Snapshot {
  return { ...snapshot, settings: { ...snapshot.settings, ...patch } };
}

export function saveSystem(snapshot: Snapshot, saved: SystemDef): Snapshot {
  const before = snapshot.systems.find((candidate) => candidate.id === saved.id);
  const known = Boolean(before);
  // Um repositório que a pessoa deixou de usar leva junto as pipelines dele e a divergência que se sabia dele.
  const dropped = new Set(before ? before.repositoryIds.filter((id) => !saved.repositoryIds.includes(id)) : []);
  if (dropped.size === 0) return putSystem(snapshot, saved, known);
  const pipelines = snapshot.pipelines.filter((pipeline) => !(pipeline.systemId === saved.id && dropped.has(pipeline.repositoryId)));
  const kept = new Set(pipelines.map((pipeline) => pipeline.id));
  const system = { ...saved, pipelineIds: saved.pipelineIds.filter((id) => kept.has(id)) };
  const next = putSystem({ ...snapshot, pipelines }, system, known);
  const used = new Set(next.systems.flatMap((each) => each.repositoryIds));
  return next.drift ? { ...next, drift: next.drift.filter((each) => used.has(each.repositoryId)) } : next;
}

function putSystem(snapshot: Snapshot, system: SystemDef, known: boolean): Snapshot {
  return {
    ...snapshot,
    systems: known
      ? snapshot.systems.map((candidate) => (candidate.id === system.id ? system : candidate))
      : [...snapshot.systems, system],
  };
}

export function saveRepository(snapshot: Snapshot, repository: RepositoryDef): Snapshot {
  return {
    ...snapshot,
    repositories: snapshot.repositories.map((candidate) => (candidate.id === repository.id ? repository : candidate)),
  };
}

export function savePipelineStages(snapshot: Snapshot, pipelineId: string, stages: PipelineStage[]): Snapshot {
  return {
    ...snapshot,
    pipelines: snapshot.pipelines.map((pipeline) => (pipeline.id === pipelineId ? { ...pipeline, stages } : pipeline)),
  };
}
