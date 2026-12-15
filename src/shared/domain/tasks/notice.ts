import type { Snapshot } from '../snapshot';
import type { FocusNoticeState, NoticeState } from '../../contracts/desktop';
import type { CapturedImage, Task } from '../model';
import { t } from '../../presentation/textos';
import { dayLine } from '../../presentation/format/calendar';
import { firstStepText, whyText } from '../../presentation/format/next';
import { canUndo } from './auto';
import { suggestNext } from './next';
import { tasksToOffer } from './pending';
import { cardRequired } from './card-required';

/**
 * O que o aviso diz sobre um pedido que acabou de ser pego, para onde quer que
 * ele tenha ido depois: ainda na Caixa de entrada, sendo lido pelo Automático,
 * registrado numa tarefa, ou transformado numa, e até onde chegou a leitura do
 * código dela. Uma regra só para a janelinha do canto e para o aviso dentro do
 * app.
 */

/** De quantas mensagens um pedido foi feito, quando é mais de uma. */
function countOf(images: CapturedImage[] | undefined, messageIds: string[] | undefined): number | undefined {
  const count = Math.max(images?.length ?? 0, messageIds?.length ?? 0);
  return count > 1 ? count : undefined;
}

/** Em que ponto está a leitura do código de uma tarefa, nas poucas palavras que cabem no aviso. */
function readingOf(task: Task): NoticeState['prevalidation'] {
  const run = task.prevalidation;
  if (!run) return undefined;
  const questions = run.findings.filter((finding) => finding.section === 'questions' && !finding.verdict).length;
  const status = run.status === 'queued' || run.status === 'running' ? run.status : run.status === 'done' || run.status === 'stale' ? 'done' : 'ended';
  return { status, questions, ...(task.requestedBy ? { askTo: task.requestedBy } : {}) };
}

/** `null` quando o pedido sumiu: descartado, ou com a tarefa dele removida. */
export function noticeStateOf(snapshot: Snapshot, requestId: string): NoticeState | null {
  const request = snapshot.inbox.find((item) => item.id === requestId);
  if (request) {
    const step = request.auto?.step;
    const shown = {
      id: request.id,
      text: request.text,
      from: request.from,
      image: request.images?.[0],
      count: countOf(request.images, request.messageIds),
      needsText: request.text === t.pick.noText,
      canUndo: false,
    };
    if (step === 'queued' || step === 'organizing') return { ...shown, stage: 'working', tasks: [] };
    if (step === 'not-a-request') return { ...shown, stage: 'not-a-request', tasks: [], why: request.auto?.why, ...(cardRequired(snapshot) ? { asCard: true } : {}) };
    return {
      ...shown,
      stage: 'saved',
      tasks: tasksToOffer(snapshot, request.from).map(({ id, title }) => ({ id, title })),
      ...(step === 'failed' ? { why: request.auto?.why } : {}),
      ...(cardRequired(snapshot) ? { asCard: true } : {}),
    };
  }

  const followUp = snapshot.pending.find((item) => item.id === requestId);
  if (followUp) {
    const task = snapshot.tasks.find((candidate) => candidate.id === followUp.taskId);
    return {
      id: followUp.id,
      stage: 'follow-up',
      text: followUp.text,
      from: followUp.from,
      image: followUp.images?.[0],
      count: countOf(followUp.images, followUp.messageIds),
      tasks: [],
      needsText: false,
      task: task ? { id: task.id, title: task.title } : undefined,
      // O registro dela se desfaz por inteiro, enquanto ela ainda está aberta.
      canUndo: !followUp.doneAt,
    };
  }

  // Um card que veio do Azure: o aviso é sobre a tarefa dele.
  const fromCard = snapshot.tasks.find((candidate) => candidate.id === requestId && candidate.card && !candidate.origin);
  if (fromCard) {
    const cardSystem = snapshot.systems.find((candidate) => candidate.id === fromCard.systemId);
    return {
      id: fromCard.id,
      stage: 'card',
      text: fromCard.summary,
      tasks: [],
      needsText: false,
      task: { id: fromCard.id, title: fromCard.title, ...(cardSystem ? { system: cardSystem.name } : {}) },
      systems: cardSystem ? undefined : snapshot.systems.map(({ id, name }) => ({ id, name })),
      prevalidation: readingOf(fromCard),
      ...(cardSystem || snapshot.systems.length === 0 ? {} : { waiting: 'system' as const }),
      canUndo: false,
    };
  }

  const task = snapshot.tasks.find((candidate) => candidate.origin?.request.id === requestId);
  if (!task?.origin) return null;
  const { request: origin } = task.origin;
  const system = snapshot.systems.find((candidate) => candidate.id === task.systemId);
  return {
    id: origin.id,
    stage: 'task',
    text: origin.text,
    from: origin.from,
    image: origin.images?.[0],
    count: countOf(origin.images, origin.messageIds),
    tasks: [],
    needsText: false,
    task: { id: task.id, title: task.title, ...(system ? { system: system.name } : {}) },
    systems: system ? undefined : snapshot.systems.map(({ id, name }) => ({ id, name })),
    prevalidation: readingOf(task),
    waiting: task.origin.waiting,
    canUndo: canUndo(snapshot, task),
  };
}

/**
 * Os pedidos cuja tarefa acabou de ter o código lido pelo Automático, de um
 * snapshot do app para o seguinte: o aviso volta para eles quando a pessoa não
 * está olhando o app.
 */
export function readByAutomatic(before: Pick<Snapshot, 'tasks'>, after: Pick<Snapshot, 'tasks'>): string[] {
  if (before.tasks === after.tasks) return [];
  const was = new Map(before.tasks.map((task) => [task.id, task.prevalidation]));
  return after.tasks.flatMap((task) => {
    const run = task.prevalidation;
    if (!run?.automatic || run.status !== 'done') return [];
    // Sobre o que é o aviso: o pedido de onde uma tarefa veio, ou a tarefa de um card.
    const about = task.origin?.request.id ?? (task.card ? task.id : undefined);
    if (about === undefined) return [];
    const earlier = was.get(task.id);
    return earlier?.runId === run.runId && earlier.status === 'done' ? [] : [about];
  });
}

/** As tarefas de cards que acabaram de chegar do Azure: o aviso conta isso quando a pessoa não está olhando. */
export function cardsArrived(before: Pick<Snapshot, 'tasks'>, after: Pick<Snapshot, 'tasks'>): string[] {
  if (before.tasks === after.tasks) return [];
  const known = new Set(before.tasks.map((task) => task.id));
  return after.tasks.filter((task) => !known.has(task.id) && task.card?.arrivedAt).map((task) => task.id);
}

/* --------------------------------------------- a tarefa atual */

/** Sobre o que é um aviso a respeito da tarefa atual; o que ele diz é calculado a partir dos dados a cada vez. */
export type FocusSeed =
  /** A pessoa trocou para `taskId` (pela branch dela). */
  | { kind: 'switched'; taskId: string }
  /** Depois de uma reunião: a tarefa atual. `held` avisos ficaram esperando durante a reunião. */
  | { kind: 'back'; taskId: string; afterMeeting?: boolean; held?: number }
  /** Por onde começar: a melhor tarefa agora, fora as que foram puladas. */
  | { kind: 'suggest'; skip: string[]; freeMinutes?: number; checkedOut?: string[]; afterMeeting?: boolean; held?: number };

/** Depois de uma reunião: o tempo livre agora, e o que ficou esperando, em palavras. */
function afterMeeting(snapshot: Snapshot, seed: FocusSeed, now: Date): Partial<FocusNoticeState> {
  if ((seed.kind !== 'back' && seed.kind !== 'suggest') || !seed.afterMeeting) return {};
  const free = snapshot.meetings ? dayLine(snapshot.meetings.items, now, snapshot.settings.workday) : null;
  return { afterMeeting: true, ...(free ? { free } : {}), ...(seed.held ? { held: t.focusNotice.held(seed.held) } : {}) };
}

const plainNotice = (id: string, task: { id: string; title: string }): Omit<NoticeState, 'focus'> => ({
  id,
  stage: 'focus',
  text: '',
  tasks: [],
  needsText: false,
  canUndo: false,
  task: { id: task.id, title: task.title },
});

/** O aviso sobre a tarefa atual; `null` quando não sobra nada para dizer. */
export function focusNoticeOf(snapshot: Snapshot, seed: FocusSeed, now: Date): NoticeState | null {
  if (seed.kind === 'suggest') {
    const suggestion = suggestNext(snapshot, now, { skip: seed.skip, ...(seed.freeMinutes === undefined ? {} : { freeMinutes: seed.freeMinutes }), ...(seed.checkedOut ? { checkedOut: new Set(seed.checkedOut) } : {}) });
    const task = suggestion && snapshot.tasks.find((candidate) => candidate.id === suggestion.taskId);
    if (!suggestion || !task) return null;
    return {
      ...plainNotice(`focus:suggest:${task.id}`, task),
      focus: {
        kind: 'suggest',
        task: { id: task.id, title: task.title },
        why: whyText(suggestion.reasons, now),
        ...(suggestion.firstStep ? { firstStep: firstStepText(suggestion.firstStep) } : {}),
        ...afterMeeting(snapshot, seed, now),
      },
    };
  }
  const task = snapshot.tasks.find((candidate) => candidate.id === seed.taskId);
  if (!task) return null;
  const about = { id: task.id, title: task.title };
  if (seed.kind === 'switched') {
    const moved = task.board?.moved && task.cardId !== undefined && task.card?.state === task.board.moved.to ? { cardId: task.cardId, from: task.board.moved.from, to: task.board.moved.to } : undefined;
    return {
      ...plainNotice(`focus:switched:${task.id}`, task),
      focus: { kind: 'switched', task: about, ...(moved ? { moved } : {}) },
    };
  }
  const note = task.stoppedAt?.note;
  return {
    ...plainNotice(`focus:back:${task.id}`, task),
    focus: { kind: 'back', task: about, ...(note ? { note } : {}), ...afterMeeting(snapshot, seed, now) },
  };
}
