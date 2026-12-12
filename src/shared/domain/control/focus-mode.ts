import type { Snapshot } from '../snapshot';
import type { FocusMode } from '../model';
import type { RoomTarget } from './room';
import { waitingReviews } from '../review/review-requests';

/**
 * "Foco por 1h": um bloco em que os avisos esperam e a Sala mostra só a tarefa
 * atual. No fim, o que chegou nesse tempo aparece de uma vez. Só regras: o
 * calendário e os avisos do sistema ficam com quem chama.
 */

/** As durações oferecidas, em minutos. A primeira é a do botão. */
export const FOCUS_CHOICES = [60, 30, 90, 120] as const;
export const FOCUS_MINUTES = FOCUS_CHOICES[0];
/** O bloco mais longo que dá para pedir. */
const MAX_MINUTES = 4 * 60;

/** O bloco está valendo agora. */
export function focusModeOn(snapshot: Pick<Snapshot, 'focusMode'>, now: Date): boolean {
  const mode = snapshot.focusMode;
  return Boolean(mode && !mode.endedAt && now.getTime() < Date.parse(mode.until));
}

/** O bloco passou da hora e ainda não foi encerrado: o app encerra na próxima olhada. */
export function focusModeOver(snapshot: Pick<Snapshot, 'focusMode'>, now: Date): boolean {
  const mode = snapshot.focusMode;
  return Boolean(mode && !mode.endedAt && now.getTime() >= Date.parse(mode.until));
}

/** Começa um bloco de foco. Um que já valia é trocado pelo novo, contado de agora. */
export function startFocusMode(snapshot: Snapshot, minutes: number, now: Date): Snapshot {
  const length = Math.min(Math.max(Math.round(minutes), 5), MAX_MINUTES);
  const focusMode: FocusMode = {
    startedAt: now.toISOString(),
    until: new Date(now.getTime() + length * 60_000).toISOString(),
    ...(snapshot.focus?.taskId ? { taskId: snapshot.focus.taskId } : {}),
  };
  return { ...snapshot, focusMode };
}

/** O bloco no calendário: marcado (com o id do evento), ou por que não deu. */
export function focusCalendar(snapshot: Snapshot, calendar: NonNullable<FocusMode['calendar']>): Snapshot {
  return snapshot.focusMode ? { ...snapshot, focusMode: { ...snapshot.focusMode, calendar } } : snapshot;
}

/** Termina o bloco: na hora marcada, ou agora, se a pessoa encerrou antes. */
export function endFocusMode(snapshot: Snapshot, now: Date): Snapshot {
  const mode = snapshot.focusMode;
  if (!mode || mode.endedAt) return snapshot;
  const endedAt = now.getTime() < Date.parse(mode.until) ? now.toISOString() : mode.until;
  return { ...snapshot, focusMode: { ...mode, endedAt } };
}

/** "Visto": o resumo do que chegou durante o foco some. */
export function dismissFocusSummary(snapshot: Snapshot): Snapshot {
  if (!snapshot.focusMode?.endedAt) return snapshot;
  // A chave fica, vazia: um retrato mesclado sobre o anterior (como faz o exemplo) não a perde.
  return { ...snapshot, focusMode: undefined };
}

/** Os minutos que faltam no bloco, arredondados para cima. */
export function focusMinutesLeft(snapshot: Pick<Snapshot, 'focusMode'>, now: Date): number {
  const mode = snapshot.focusMode;
  if (!mode || mode.endedAt) return 0;
  // Um relógio que ainda não passou do começo (a tela o atualiza a cada minuto) conta do começo.
  const from = Math.max(now.getTime(), Date.parse(mode.startedAt));
  return Math.max(0, Math.ceil((Date.parse(mode.until) - from) / 60_000));
}

/* ------------------------------------------------ o que chegou no foco */

export type FocusArrivalKind = 'request' | 'pending' | 'card' | 'card-change' | 'card-message' | 'waiting-card' | 'pipeline' | 'review';

export interface FocusArrival {
  kind: FocusArrivalKind;
  at: string;
  /** O título do que chegou: o pedido, a tarefa, a pipeline. */
  title: string;
  /** Quem mandou, quando se sabe. */
  from?: string;
  /** Uma linha a mais, quando ajuda: "Active → Resolved", o nome do repositório. */
  detail?: string;
  target?: RoomTarget;
}

/** As ordens em que os grupos aparecem: o que pede ação primeiro. */
export const ARRIVAL_ORDER: readonly FocusArrivalKind[] = ['request', 'pending', 'card', 'card-change', 'card-message', 'waiting-card', 'review', 'pipeline'];

/**
 * Tudo o que chegou entre `from` e `to`: pedidos (soltos ou que viraram tarefa
 * sozinhos), pendências, cards novos ou mudados, comentários nos cards, cards
 * de outros times que andaram, pull requests para revisar e pipelines que
 * quebraram. Lido do retrato, então nada precisa ser guardado durante o foco.
 */
export function arrivedDuring(snapshot: Snapshot, from: string, to: string): FocusArrival[] {
  const start = Date.parse(from);
  const end = Date.parse(to);
  const inside = (iso: string | undefined): iso is string => {
    if (!iso) return false;
    const at = Date.parse(iso);
    return at >= start && at <= end;
  };
  const found: FocusArrival[] = [];
  const taskTarget = (taskId: string): RoomTarget => ({ kind: 'task', taskId });

  for (const item of snapshot.inbox) {
    if (inside(item.receivedAt)) found.push({ kind: 'request', at: item.receivedAt, title: item.suggestion?.title ?? item.text, ...(item.from ? { from: item.from } : {}), target: { kind: 'inbox', inboxId: item.id } });
  }
  for (const task of snapshot.tasks) {
    const request = task.origin?.request;
    // Um pedido que o Automático já transformou em tarefa durante o foco.
    if (request && inside(request.receivedAt)) found.push({ kind: 'request', at: request.receivedAt, title: task.title, ...(request.from ? { from: request.from } : {}), target: taskTarget(task.id) });
    else if (task.card?.arrivedAt && inside(task.card.arrivedAt)) found.push({ kind: 'card', at: task.card.arrivedAt, title: task.title, target: taskTarget(task.id) });
    if (task.cardChange && inside(task.cardChange.at)) found.push({ kind: 'card-change', at: task.cardChange.at, title: task.title, target: taskTarget(task.id) });
    for (const message of task.cardMessages?.items ?? []) {
      if (message.status === 'new' && inside(message.at)) found.push({ kind: 'card-message', at: message.at, title: task.title, from: message.by, detail: message.summary, target: taskTarget(task.id) });
    }
    const moved = task.waitingOn?.card?.moved;
    if (moved && inside(moved.at)) found.push({ kind: 'waiting-card', at: moved.at, title: task.title, detail: `#${task.waitingOn!.card!.id}: ${moved.from} → ${moved.to}`, target: taskTarget(task.id) });
  }
  for (const item of snapshot.pending) {
    if (!inside(item.createdAt)) continue;
    const task = snapshot.tasks.find((each) => each.id === item.taskId);
    found.push({ kind: 'pending', at: item.createdAt, title: item.text, ...(item.from ? { from: item.from } : {}), ...(task ? { detail: task.title, target: taskTarget(task.id) } : {}) });
  }
  for (const review of waitingReviews(snapshot, null)) {
    if (inside(review.createdAt)) found.push({ kind: 'review', at: review.createdAt, title: review.title, from: review.author, detail: review.repository, target: { kind: 'review', reviewId: review.id, url: review.url } });
  }
  for (const run of snapshot.runs) {
    const at = run.failure?.at ?? run.startedAt;
    if (run.status !== 'failed' || !inside(at)) continue;
    const pipeline = snapshot.pipelines.find((each) => each.id === run.pipelineId)?.name ?? run.pipelineId;
    found.push({ kind: 'pipeline', at, title: pipeline, detail: run.branch, target: { kind: 'run', pipelineId: run.pipelineId, runId: run.id } });
  }
  const order = (kind: FocusArrivalKind): number => ARRIVAL_ORDER.indexOf(kind);
  return found.sort((a, b) => order(a.kind) - order(b.kind) || b.at.localeCompare(a.at));
}

/** O que chegou durante o bloco de agora (até agora) ou o que acabou. Vazio sem bloco. */
export function focusArrivals(snapshot: Snapshot, now: Date): FocusArrival[] {
  const mode = snapshot.focusMode;
  if (!mode) return [];
  return arrivedDuring(snapshot, mode.startedAt, mode.endedAt ?? now.toISOString());
}

/** Quantos de cada tipo, para uma linha só ("2 pedidos, 1 pipeline quebrada"). */
export function countByKind(arrivals: readonly FocusArrival[]): Array<{ kind: FocusArrivalKind; count: number }> {
  return ARRIVAL_ORDER.map((kind) => ({ kind, count: arrivals.filter((each) => each.kind === kind).length })).filter((each) => each.count > 0);
}
