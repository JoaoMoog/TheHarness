import { Notification } from 'electron';
import type { Snapshot } from '@shared/contracts/api';
import { countByKind, focusArrivals, focusModeOn, focusModeOver } from '@shared/domain/control/focus-mode';
import { dayWord, daysLeft, dueToWarn, watchedCardDone } from '@shared/domain/tasks/follow-up';
import { freeMinutes } from '@shared/domain/calendar/calendar';
import { t } from '@shared/presentation/textos';
import { data } from '../app/data';
import { quietNotices, releaseBatch } from '../platform/notice';
import { lastNoticeTime, oneThingOn } from '@shared/domain/control/thread';
import { clock } from '@shared/presentation/format/dates';

/**
 * Parado e prazos e o modo foco, do lado do computador:
 *
 * - o modo foco segura os avisos enquanto vale e, quando acaba (na hora ou
 *   por "Terminar foco"), um aviso só diz o que chegou nesse tempo;
 * - um prazo perto (hoje, amanhã ou já passado) dá um aviso por dia, no
 *   horário de trabalho, fora de reunião e de foco;
 * - um card de outro time que a tarefa espera andou: um aviso, na hora (no
 *   foco, ele espera o resumo do fim);
 * - com "uma coisa por vez" ligado, o que não é urgente espera os horários
 *   dos avisos juntos (11:00 e 15:00, se a pessoa não mudou) e sai num aviso só.
 */

const CHECK_EVERY_MS = 30_000;

export interface FollowUpEvents {
  /** Abre o app na Sala. */
  open(): void;
  /** Abre o app numa tarefa. */
  openTask(taskId: string): void;
}

function say(title: string, body: string, onClick: () => void): void {
  if (!Notification.isSupported()) return;
  const notice = new Notification({ title, body });
  notice.on('click', onClick);
  notice.show();
}

/** Em reunião agora, pelo calendário lido. */
function inMeeting(snapshot: Snapshot, at: number): boolean {
  return (snapshot.meetings?.items ?? []).some((meeting) => !meeting.cancelled && !meeting.declined && Date.parse(meeting.start) <= at && at < Date.parse(meeting.end));
}

/** O que acabou de chegar ao fim do foco, numa linha: "2 pedidos, 1 pipeline quebrou". */
function arrivedLine(snapshot: Snapshot, now: Date): string {
  const kinds = t.focusMode.summary.kinds;
  return countByKind(focusArrivals(snapshot, now))
    .map(({ kind, count }) => kinds[kind](count))
    .join(', ');
}

export function watchFollowUps(events: FollowUpEvents): () => void {
  let focusing = focusModeOn(data().getSnapshot(), new Date());
  if (focusing) quietNotices(true, 'focus');

  /** Os cards vigiados que andaram e já foram avisados, para cada mudança avisar uma vez só. */
  const told = new Set<string>();
  const movedKey = (taskId: string, at: string): string => `${taskId}@${at}`;
  for (const task of data().getSnapshot().tasks) {
    const moved = task.waitingOn?.card?.moved;
    if (moved) told.add(movedKey(task.id, moved.at));
  }

  /** Os avisos juntos: o que esperou o próximo horário (um título por aviso), e o último horário já dito. */
  const waiting: string[] = [];
  let saidBatch = lastNoticeTime(data().getSnapshot().settings, new Date())?.getTime() ?? 0;
  let batching = false;

  /** Liga ou desliga os avisos juntos, quando a pessoa muda "Uma coisa por vez". */
  function batchChanged(snapshot: Snapshot): void {
    const on = oneThingOn(snapshot.settings);
    if (on === batching) return;
    batching = on;
    quietNotices(on, 'batch');
  }

  /** Segura um aviso para o próximo horário, quando os avisos juntos valem. */
  function hold(title: string): boolean {
    if (!batching) return false;
    waited(title);
    return true;
  }
  const waited = (title: string): void => {
    waiting.push(title);
  };

  /** Chegou um horário dos avisos juntos: um aviso só, com quantos esperaram. */
  function batchTime(snapshot: Snapshot, now: Date): void {
    if (!batching) return;
    const due = lastNoticeTime(snapshot.settings, now);
    if (!due || due.getTime() <= saidBatch) return;
    saidBatch = due.getTime();
    // No foco ou em reunião, a conta fica para quando eles acabarem.
    if (focusModeOn(snapshot, now) || inMeeting(snapshot, now.getTime())) return;
    const corner = releaseBatch();
    const count = waiting.length + corner;
    if (count === 0) return;
    const first = waiting[0] ?? t.foco.batch.title(clock(due));
    waiting.length = 0;
    say(t.foco.batch.title(clock(due)), t.foco.batch.body(count, first), events.open);
  }

  function focusChanged(snapshot: Snapshot, now: Date): void {
    const on = focusModeOn(snapshot, now);
    if (on === focusing) return;
    focusing = on;
    if (on) {
      quietNotices(true, 'focus');
      return;
    }
    // Os avisos que o canto segurou estão no resumo: a conta dele não precisa ser dita de novo.
    quietNotices(false, 'focus');
    if (!snapshot.focusMode?.endedAt) return;
    const line = arrivedLine(snapshot, now);
    say(t.focusMode.notice.title, line ? t.focusMode.notice.body(line) : t.focusMode.notice.nothing, events.open);
  }

  function cardsMoved(snapshot: Snapshot, now: Date): void {
    for (const task of snapshot.tasks) {
      const card = task.waitingOn?.card;
      if (!card?.moved) continue;
      const key = movedKey(task.id, card.moved.at);
      if (told.has(key)) continue;
      // No foco, ele vai no resumo do fim.
      if (focusModeOn(snapshot, now)) {
        told.add(key);
        continue;
      }
      told.add(key);
      const n = t.followUp.notice;
      if (hold(n.moved(card.id, card.moved.from, card.moved.to, task.title))) continue;
      say(watchedCardDone(card) ? n.doneTitle : n.movedTitle, n.moved(card.id, card.moved.from, card.moved.to, task.title), () => events.openTask(task.id));
    }
  }

  function deadlines(snapshot: Snapshot, now: Date): void {
    if (focusModeOn(snapshot, now) || inMeeting(snapshot, now.getTime())) return;
    // Fora do horário de trabalho, o aviso espera o dia seguinte (ou a manhã).
    if (freeMinutes(snapshot, now) === undefined) return;
    const due = dueToWarn(snapshot, now);
    if (due.length === 0) return;
    // Marcado antes de avisar: um aviso por dia, mesmo que o sistema demore a mostrar.
    void data().dueWarned(due.map((task) => task.id));
    const n = t.followUp.notice;
    const first = due[0]!;
    if (hold(due.length === 1 ? n.dueOne(first.title, (daysLeft(first, now) ?? 0) < 0 ? n.late(first.dueOn ? dayWord(first.dueOn, now) : '') : n.due(first.dueOn ? dayWord(first.dueOn, now) : '')) : n.dueMany(due.slice(0, 3).map((task) => task.title).join('; ')))) return;
    if (due.length === 1) {
      const day = first.dueOn ? dayWord(first.dueOn, now) : '';
      const late = (daysLeft(first, now) ?? 0) < 0;
      say(n.dueTitle(1), n.dueOne(first.title, late ? n.late(day) : n.due(day)), () => events.openTask(first.id));
      return;
    }
    say(n.dueTitle(due.length), n.dueMany(due.slice(0, 3).map((task) => task.title).join('; ')), events.open);
  }

  function look(): void {
    const snapshot = data().getSnapshot();
    const now = new Date();
    // O bloco passou da hora: termina sozinho (o resumo aparece na Sala e no aviso).
    if (focusModeOver(snapshot, now)) {
      void data().endFocusMode();
      return;
    }
    batchChanged(snapshot);
    focusChanged(snapshot, now);
    cardsMoved(snapshot, now);
    deadlines(snapshot, now);
    batchTime(snapshot, now);
  }

  // Uma mudança no retrato (começou ou terminou o foco, um card andou) é vista na hora; o relógio, a cada meio minuto.
  batchChanged(data().getSnapshot());
  const unsubscribe = data().subscribe(() => {
    const snapshot = data().getSnapshot();
    const now = new Date();
    batchChanged(snapshot);
    focusChanged(snapshot, now);
    cardsMoved(snapshot, now);
  });
  const timer = setInterval(look, CHECK_EVERY_MS);
  timer.unref?.();
  const first = setTimeout(look, 8_000);
  first.unref?.();
  return () => {
    unsubscribe();
    clearInterval(timer);
    clearTimeout(first);
  };
}
