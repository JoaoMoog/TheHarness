import type { Snapshot } from '../snapshot';
import type { HoursSent, Settings, Task, WorkSpan } from '../model';
import { parseLocalDate, toLocalDateString } from '../../kernel/time';
import { dayLogSettingsOf } from '../checkin/day-log';

/**
 * O tempo em cada tarefa, sem cronômetro: a tarefa atual (`focus`) já diz em
 * que a pessoa está e desde quando. Cada vez que ela sai de uma tarefa (entra em
 * outra, conclui, passa o bastão), o pedaço de tempo vira um `WorkSpan`.
 *
 * Só conta o que cai dentro do horário de trabalho dos Ajustes: o app aberto de
 * noite, ou fechado com uma tarefa atual, não vira hora trabalhada. A pessoa
 * sempre confere (e corrige) antes de mandar as horas para o card.
 */

/** Os pedaços guardados: só os das últimas semanas. */
export const WORK_LOG_DAYS = 60;
/** Um pedaço menor que isto (entrou e saiu da tarefa logo em seguida) não é guardado. */
const SHORTEST_MS = 60_000;
/**
 * Um pedaço mais longo que isto atravessou a noite (o app ficou com a tarefa
 * atual de um dia para o outro): ele só conta nos dias de trabalho do lembrete.
 */
const OVERNIGHT_MS = 16 * 3_600_000;

const minutesOf = (clock: string): number => {
  const [hour = 0, minute = 0] = clock.split(':').map(Number);
  return hour * 60 + minute;
};

/**
 * Anota o pedaço de tempo da tarefa de que a pessoa saiu, quando a tarefa
 * atual mudou entre `before` e `next`. Os pedaços antigos saem.
 */
export function withWorkLog(before: Snapshot, next: Snapshot, now: string): Snapshot {
  const left = before.focus;
  if (!left || (next.focus?.taskId === left.taskId && next.focus.since === left.since)) return next;
  const from = Date.parse(left.since);
  const to = Date.parse(now);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to - from < SHORTEST_MS) return next;
  const oldest = to - WORK_LOG_DAYS * 86_400_000;
  const kept = (next.workLog ?? []).filter((span) => Date.parse(span.to) >= oldest);
  return { ...next, workLog: [...kept, { taskId: left.taskId, from: left.since, to: now }] };
}

/** Todos os pedaços, com o que está aberto agora (a tarefa atual até `now`). */
export function spansOf(snapshot: Pick<Snapshot, 'workLog' | 'focus'>, now: Date): WorkSpan[] {
  const open = snapshot.focus && Date.parse(snapshot.focus.since) < now.getTime() ? [{ taskId: snapshot.focus.taskId, from: snapshot.focus.since, to: now.toISOString() }] : [];
  return [...(snapshot.workLog ?? []), ...open];
}

/** O horário de trabalho de um dia local ("2026-11-25"), como dois instantes. */
export function workWindow(day: string, workday: Settings['workday']): [number, number] {
  const midnight = parseLocalDate(day);
  const at = (minutes: number) => new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate(), Math.floor(minutes / 60), minutes % 60).getTime();
  return [at(minutesOf(workday.start)), at(minutesOf(workday.end))];
}

/** Os dias locais de `from` até `to`, inclusive. */
export function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  const end = parseLocalDate(to).getTime();
  for (let date = parseLocalDate(from); date.getTime() <= end; date = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1)) {
    days.push(toLocalDateString(date));
  }
  return days;
}

/** Os minutos de cada tarefa nestes dias, só dentro do horário de trabalho. */
export function minutesByTask(snapshot: Pick<Snapshot, 'workLog' | 'focus' | 'settings'>, days: readonly string[], now: Date): Map<string, number> {
  const totals = new Map<string, number>();
  const spans = spansOf(snapshot, now);
  const weekdays = new Set(dayLogSettingsOf(snapshot.settings).weekdays);
  for (const day of days) {
    const [start, end] = workWindow(day, snapshot.settings.workday);
    const workDay = weekdays.has(parseLocalDate(day).getDay());
    for (const span of spans) {
      if (!workDay && Date.parse(span.to) - Date.parse(span.from) > OVERNIGHT_MS) continue;
      const from = Math.max(Date.parse(span.from), start);
      const to = Math.min(Date.parse(span.to), end, now.getTime());
      if (to > from) totals.set(span.taskId, (totals.get(span.taskId) ?? 0) + (to - from) / 60_000);
    }
  }
  return totals;
}

/** Horas arredondadas para o quarto de hora mais perto, como se lança no Azure. */
export const quarterHours = (minutes: number): number => Math.round(minutes / 15) / 4;

/** "2h", "1h30", "45 min": o tempo como a pessoa fala. */
export function durationText(minutes: number): string {
  const rounded = Math.round(minutes / 5) * 5;
  if (rounded < 60) return `${Math.max(rounded, minutes > 0 ? 5 : 0)} min`;
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return rest === 0 ? `${hours}h` : `${hours}h${String(rest).padStart(2, '0')}`;
}

/** As horas, com vírgula: "1,5 h". */
export const hoursText = (hours: number): string => `${hours.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} h`;

/** Uma linha de "Horas do dia": a tarefa, o tempo contado, o que foi dito no registro do dia e se já foi para o card. */
export interface HoursRow {
  task: Task;
  minutes: number;
  /** As horas sugeridas: o tempo contado, em quartos de hora. */
  suggested: number;
  /** O "onde parei" dito hoje (no registro do dia, por exemplo). */
  note?: string;
  /** O que já foi para o card neste dia. */
  sent?: HoursSent;
  /** Sem card, as horas não têm para onde ir. */
  hasCard: boolean;
}

/**
 * As tarefas de um dia, para lançar as horas: as que tiveram tempo contado e
 * as que ganharam um "onde parei" nesse dia. As que tiveram mais tempo primeiro.
 */
export function hoursOfDay(snapshot: Pick<Snapshot, 'workLog' | 'focus' | 'settings' | 'tasks'>, day: string, now: Date): HoursRow[] {
  const minutes = minutesByTask(snapshot, [day], now);
  const rows: HoursRow[] = [];
  for (const task of snapshot.tasks) {
    const counted = minutes.get(task.id) ?? 0;
    const said = task.stoppedAt && toLocalDateString(new Date(task.stoppedAt.at)) === day ? task.stoppedAt.note : undefined;
    const sent = task.hours?.sent.find((entry) => entry.day === day);
    if (counted < 1 && !said && !sent) continue;
    rows.push({
      task,
      minutes: counted,
      suggested: quarterHours(counted),
      ...(said ? { note: said } : {}),
      ...(sent ? { sent } : {}),
      hasCard: task.cardId !== undefined,
    });
  }
  return rows.sort((a, b) => b.minutes - a.minutes || a.task.title.localeCompare(b.task.title));
}

/** As horas de hoje que ainda não foram para o card: o lembrete de lançar, depois do registro do dia. */
export function hoursWaiting(snapshot: Pick<Snapshot, 'workLog' | 'focus' | 'settings' | 'tasks'>, now: Date): number {
  return hoursOfDay(snapshot, toLocalDateString(now), now).filter((row) => row.hasCard && !row.sent && row.suggested > 0).length;
}

/** A tarefa com as horas de um dia anotadas como enviadas (uma segunda vez no mesmo dia soma). */
export function withHoursSent(task: Task, day: string, hours: number, at: string): Task {
  const sent = task.hours?.sent ?? [];
  const same = sent.find((entry) => entry.day === day);
  const next = same ? sent.map((entry) => (entry === same ? { ...entry, hours: entry.hours + hours, at } : entry)) : [...sent, { day, hours, at }];
  // Só as últimas semanas ficam guardadas.
  return { ...task, hours: { sent: next.slice(-WORK_LOG_DAYS) } };
}
