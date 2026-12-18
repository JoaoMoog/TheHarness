import { withDue } from './follow-up';
import type { Snapshot } from '../snapshot';
import type { TaskPatch } from '../../contracts/api';
import type { InboxAuto, InboxItem, PrevalidationWait, Task, TaskDraft, TaskOrigin } from '../model';
import { t } from '../../presentation/textos';
import { originOf } from './transitions';
import type { ChangeContext, Changed } from './transitions';

/**
 * As mudanças que o Automático faz, como funções simples que levam de um retrato
 * do app ao próximo, como todas as outras mudanças (veja `transitions`). Quem faz
 * a parte lenta (perguntar à IA) está em `application/tasks/auto`.
 */

function changeRequest(snapshot: Snapshot, inboxId: string, change: (item: InboxItem) => InboxItem): Snapshot {
  return { ...snapshot, inbox: snapshot.inbox.map((item) => (item.id === inboxId ? change(item) : item)) };
}

function changeTask(snapshot: Snapshot, taskId: string, change: (task: Task) => Task): Snapshot {
  return { ...snapshot, tasks: snapshot.tasks.map((task) => (task.id === taskId ? change(task) : task)) };
}

/** Em que pé o app está com um pedido. */
export function setRequestStep(snapshot: Snapshot, inboxId: string, auto: InboxAuto | undefined): Snapshot {
  return changeRequest(snapshot, inboxId, (item) => {
    const { auto: _was, ...without } = item;
    return auto ? { ...without, auto } : without;
  });
}

/** Um pedido espera na fila para virar tarefa. */
export function queueRequest(snapshot: Snapshot, inboxId: string, trigger: InboxAuto['trigger'], now: string): Snapshot {
  return setRequestStep(snapshot, inboxId, { step: 'queued', trigger, attempts: 0, at: now });
}

/** Um pedido cuja leitura foi interrompida por um problema na conexão volta a esperar na fila; essa tentativa não conta. */
export function backInLine(snapshot: Snapshot, inboxId: string, now: string): Snapshot {
  return changeRequest(snapshot, inboxId, (item) => ({
    ...item,
    auto: { step: 'queued', trigger: 'auto', attempts: Math.max(0, (item.auto?.attempts ?? 1) - 1), at: now },
  }));
}

/**
 * O Automático foi desligado: o que só esperava na fila dele é liberado. Os
 * pedidos ficam na Caixa de entrada para a pessoa; as tarefas ficam com o
 * "Pré-validar" delas. O que já tinha começado vai até o fim.
 */
export function dropQueue(snapshot: Snapshot): Snapshot {
  const waits = (item: InboxItem): boolean => item.auto?.step === 'queued';
  if (!snapshot.inbox.some(waits) && !snapshot.tasks.some((task) => task.prevalidation?.status === 'queued')) return snapshot;
  return {
    ...snapshot,
    inbox: snapshot.inbox.map((item): InboxItem => {
      if (!waits(item)) return item;
      const { auto: _was, ...left } = item;
      return left;
    }),
    tasks: snapshot.tasks.map((task): Task => {
      if (task.prevalidation?.status !== 'queued') return task;
      const { prevalidation: _never, ...rest } = task;
      return rest;
    }),
  };
}

/** A IA começa a ler o pedido. */
export function markOrganizing(snapshot: Snapshot, inboxId: string, now: string): Snapshot {
  return changeRequest(snapshot, inboxId, (item) => ({
    ...item,
    auto: { step: 'organizing', trigger: item.auto?.trigger ?? 'auto', attempts: (item.auto?.attempts ?? 0) + 1, at: now },
  }));
}

/** O pedido fica na Caixa de entrada, com o que o app descobriu: não é um pedido, ou não deu para entendê-lo. */
export function markLeft(snapshot: Snapshot, inboxId: string, step: 'not-a-request' | 'failed', why: string, now: string): Snapshot {
  return changeRequest(snapshot, inboxId, (item) => ({
    ...item,
    auto: { step, trigger: item.auto?.trigger ?? 'auto', attempts: item.auto?.attempts ?? 0, at: now, why },
  }));
}

/**
 * Um pedido vira uma tarefa, escrita a partir de `draft`, guardando de onde ele
 * veio. O pedido sai da Caixa de entrada; os prints dele vão com a tarefa.
 */
export function createTaskFromRequest(
  snapshot: Snapshot,
  inboxId: string,
  draft: TaskDraft,
  how: { automatic: boolean; draftBy: TaskOrigin['draftBy']; requestedBy?: string },
  context: ChangeContext,
): Changed<Task> {
  const item = snapshot.inbox.find((candidate) => candidate.id === inboxId);
  if (!item) throw new Error(`Unknown request "${inboxId}".`);
  const requestedBy = how.requestedBy?.trim() || item.from;
  // Um pedido do Teams sempre ganha prazo: o que a mensagem disse, ou um que o Maestro dá pelo tamanho.
  draft = item.source === 'teams' || item.source === 'email' ? withDue(draft, new Date(context.now)) : draft;
  const task: Task = {
    id: context.newId('t'),
    title: draft.title,
    systemId: draft.systemId,
    requestedBy,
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
    history: [{ at: context.now, text: how.automatic ? t.auto.createdBy(requestedBy) : t.history.taskCreated(requestedBy) }],
    origin: originOf(item, { draftBy: how.draftBy, automatic: how.automatic }, context.now),
  };
  return {
    snapshot: { ...snapshot, tasks: [task, ...snapshot.tasks], inbox: snapshot.inbox.filter((candidate) => candidate.id !== inboxId) },
    result: task,
  };
}

/** Por que o código da tarefa não foi lido sozinho; `undefined` quando nada mais impede a leitura. */
export function noteWaiting(snapshot: Snapshot, taskId: string, waiting: PrevalidationWait | undefined): Snapshot {
  return changeTask(snapshot, taskId, (task) => {
    if (!task.origin || task.origin.waiting === waiting) return task;
    const { waiting: _was, ...origin } = task.origin;
    return { ...task, origin: waiting ? { ...origin, waiting } : origin };
  });
}

/**
 * O desfazer exato de fazer uma tarefa a partir de um pedido: a tarefa some e o
 * pedido volta para a Caixa de entrada como estava, com o que a tarefa dizia
 * guardado como rascunho, para nada do que a pessoa escreveu se perder.
 */
export function returnTaskToInbox(snapshot: Snapshot, taskId: string): Changed<InboxItem> {
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  if (!task?.origin) throw new Error(`Task "${taskId}" did not come from a request.`);
  const { request } = task.origin;
  const item: InboxItem = {
    id: request.id,
    text: request.text,
    from: request.from,
    source: request.source,
    receivedAt: request.receivedAt,
    systemId: request.systemId,
    images: request.images,
    messageIds: request.messageIds,
    ...(request.chat ? { chat: request.chat } : {}),
    suggestion: {
      title: task.title,
      summary: task.summary,
      acceptance: task.acceptance,
      systemId: task.systemId,
      priority: task.priority,
      dueOn: task.dueOn,
      ...(task.cardType ? { cardType: task.cardType } : {}),
      ...(task.effort ? { effort: task.effort } : {}),
    },
  };
  return {
    snapshot: {
      ...snapshot,
      tasks: snapshot.tasks.filter((candidate) => candidate.id !== taskId),
      inbox: [item, ...snapshot.inbox.filter((candidate) => candidate.id !== item.id)],
    },
    result: item,
  };
}

/**
 * Depois que o app abre de novo: um pedido que o Automático estava lendo volta
 * para a fila (duas vezes bastam: depois fica para a pessoa); um que a pessoa
 * tinha pedido com um clique fica para ela pedir de novo.
 */
export function resumeAfterRestart(snapshot: Snapshot, now: string): Snapshot {
  const underWay = (item: InboxItem): boolean => item.auto?.step === 'organizing' || (item.auto?.step === 'queued' && item.auto.trigger === 'click');
  if (!snapshot.inbox.some(underWay)) return snapshot;
  return {
    ...snapshot,
    inbox: snapshot.inbox.map((item): InboxItem => {
      if (!item.auto || !underWay(item)) return item;
      if (item.auto.trigger === 'click') {
        const { auto: _was, ...left } = item;
        return left;
      }
      return item.auto.attempts >= 2
        ? { ...item, auto: { ...item.auto, step: 'failed', why: t.auto.failed, at: now } }
        : { ...item, auto: { ...item.auto, step: 'queued', at: now } };
    }),
  };
}

/**
 * A pessoa corrige uma tarefa. Uma pré-validação já feita não combina mais com
 * uma tarefa cujo título, descrição, critérios de aceite ou sistema mudaram: ela
 * diz isso.
 */
export function editTask(snapshot: Snapshot, taskId: string, patch: TaskPatch, context: ChangeContext): Snapshot {
  return changeTask(snapshot, taskId, (task) => {
    const next: Task = { ...task, lastActivityAt: context.now };
    if (patch.title !== undefined && patch.title.trim()) next.title = patch.title.trim();
    if (patch.summary !== undefined) next.summary = patch.summary.trim();
    if (patch.acceptance !== undefined) next.acceptance = patch.acceptance.map((line) => line.trim()).filter(Boolean);
    if (patch.priority !== undefined) next.priority = patch.priority;
    if (patch.systemId !== undefined) {
      if (patch.systemId) next.systemId = patch.systemId;
      else delete next.systemId;
    }
    if (patch.dueOn !== undefined) {
      if (patch.dueOn) next.dueOn = patch.dueOn;
      else delete next.dueOn;
      // A pessoa decidiu o prazo: ele deixa de ser um palpite, e o aviso de prazo perto vale para a data nova.
      if ((patch.dueOn || undefined) !== task.dueOn) {
        delete next.dueGuessed;
        delete next.dueWarnedOn;
      }
    }
    if (patch.requestedBy !== undefined) {
      if (patch.requestedBy.trim()) next.requestedBy = patch.requestedBy.trim();
      else delete next.requestedBy;
    }
    // O que a IA leu depende do que foi pedido, e de qual sistema era o código que ela leu.
    const asked = (candidate: Task): string => JSON.stringify([candidate.title, candidate.summary, candidate.acceptance, candidate.systemId]);
    if (next.prevalidation?.status === 'done' && asked(next) !== asked(task)) next.prevalidation = { ...next.prevalidation, status: 'stale' };
    return next;
  });
}
