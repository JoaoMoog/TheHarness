import type { Snapshot } from '../snapshot';
import type { Task } from '../model';
import { dayLogSettingsOf } from './day-log';
import { durationText, minutesByTask } from '../tasks/work-log';
import { isSameDay, parseLocalDate, toLocalDateString } from '../../kernel/time';
import { t } from '../../presentation/textos';

/**
 * "Daily pronta": o "ontem, hoje, travado" montado com o que o Maestro já sabe,
 * sem IA e sem gastar nada. A pessoa lê, ajusta e cola no Teams.
 *
 * - Ontem (o último dia de trabalho): as tarefas em que ela mexeu, com o "onde
 *   parei" daquele dia (o registro do dia), ou o que aconteceu nelas (pull
 *   request, subida, card movido), e o tempo contado em cada uma.
 * - Hoje: a tarefa atual, as outras em andamento, o que vence hoje e as Subidas
 *   marcadas para hoje.
 * - Travado: o que espera outra pessoa (revisão pedindo mudança, validação do
 *   cliente parada, dúvidas no card sem resposta) e o que falhou (subida, Subida).
 */

type Daily = Pick<Snapshot, 'tasks' | 'focus' | 'workLog' | 'settings' | 'releases' | 'pending'>;

export interface DailyLine {
  taskId?: string;
  text: string;
}

export interface DailyReport {
  /** O dia de "ontem": o último dia de trabalho antes de hoje ("AAAA-MM-DD"). */
  yesterday: string;
  done: DailyLine[];
  today: DailyLine[];
  blocked: DailyLine[];
}

const d = t.myDay.daily;
/** Quantas linhas cabem em cada parte: uma daily é falada em um minuto. */
const MOST = 6;
/** O que o histórico anota sem dizer nada a quem ouve a daily. */
const QUIET = new Set<string>([t.history.stoppedNote, t.history.pendingAdded]);

/** O último dia de trabalho antes de `now`: sexta, numa segunda. Os dias de trabalho são os do lembrete do dia. */
export function previousWorkday(settings: Daily['settings'], now: Date): string {
  const weekdays = new Set(dayLogSettingsOf(settings).weekdays);
  for (let back = 1; back <= 7; back++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    if (weekdays.size === 0 || weekdays.has(day.getDay())) return toLocalDateString(day);
  }
  return toLocalDateString(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
}

const cardOf = (task: Task): string => (task.cardId === undefined ? task.title : `#${task.cardId} ${task.title}`);
const onDay = (iso: string, day: string): boolean => isSameDay(new Date(iso), parseLocalDate(day));
/** Uma frase sem o ponto final, para caber depois de dois-pontos. */
const clause = (text: string): string => text.trim().replace(/\s+/g, ' ').replace(/[.;]+$/, '');

/** O que foi feito numa tarefa num dia: o "onde parei" daquele dia, ou o que o histórico anotou. */
function doneIn(task: Task, day: string): string | undefined {
  if (task.stoppedAt && onDay(task.stoppedAt.at, day)) return clause(task.stoppedAt.note);
  const events = task.history.filter((entry) => onDay(entry.at, day) && !QUIET.has(entry.text)).map((entry) => clause(entry.text));
  return events.length > 0 ? events.slice(0, 2).reverse().join('; ') : undefined;
}

/** O que trava uma tarefa agora, numa frase; nada quando ela anda sozinha. */
export function blockerOf(task: Task, snapshot: Pick<Snapshot, 'releases'>, now: Date): string | undefined {
  if (task.stage === 'done') return undefined;
  if (task.review.status === 'changes-requested') return d.blocked.changes;
  if (task.clientValidation === 'waiting' && task.clientValidationSince) {
    const days = Math.floor((now.getTime() - Date.parse(task.clientValidationSince)) / 86_400_000);
    if (days >= 1) return d.blocked.client(days);
  }
  const failed = (['prod', 'hml', 'dev'] as const).find((environment) => task.promotions[environment].status === 'pipeline-failed');
  if (failed) return d.blocked.promotion(t.environment[failed]);
  const held = (['prod', 'hml', 'dev'] as const).find((environment) => task.promotions[environment].status === 'review-blocked');
  if (held) return d.blocked.reviewHeld(t.environment[held]);
  const release = snapshot.releases.find((each) => each.taskIds.includes(task.id) && (each.status === 'conflict' || each.status === 'failed' || each.status === 'pipeline-failed'));
  if (release) return release.status === 'conflict' ? d.blocked.conflict : d.blocked.release;
  const draft = task.prevalidation?.cardDraft;
  if (draft?.askedAt && !task.cardMessages?.items.some((item) => item.at > (draft.askedAt ?? ''))) return d.blocked.asked(task.requestedBy);
  return undefined;
}

export function dailyOf(snapshot: Daily, now: Date): DailyReport {
  const yesterday = previousWorkday(snapshot.settings, now);
  const today = toLocalDateString(now);
  const minutes = minutesByTask(snapshot, [yesterday], now);

  const done = snapshot.tasks
    .flatMap((task) => {
      const what = doneIn(task, yesterday);
      const time = minutes.get(task.id) ?? 0;
      if (!what && time < 15) return [];
      const line = what ? d.doneLine(cardOf(task), what) : d.workedLine(cardOf(task));
      return [{ taskId: task.id, text: time >= 15 ? `${line} (${durationText(time)})` : line, time }];
    })
    .sort((a, b) => b.time - a.time)
    .slice(0, MOST)
    .map(({ taskId, text }) => ({ taskId, text }));

  const open = snapshot.tasks.filter((task) => task.stage !== 'done');
  const current = open.find((task) => task.id === snapshot.focus?.taskId);
  const todayLines: DailyLine[] = [];
  const add = (task: Task, text: string): void => {
    if (todayLines.length < MOST && !todayLines.some((line) => line.taskId === task.id)) todayLines.push({ taskId: task.id, text });
  };
  if (current) add(current, d.todayCurrent(cardOf(current)));
  for (const task of open.filter((each) => each.dueOn === today)) add(task, d.todayDue(cardOf(task)));
  for (const release of snapshot.releases.filter((each) => each.status === 'scheduled' || each.status === 'armed')) {
    if (!release.scheduledFor || !onDay(release.scheduledFor, today)) continue;
    const at = new Date(release.scheduledFor);
    const clock = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
    const cards = release.taskIds.flatMap((id) => {
      const task = snapshot.tasks.find((each) => each.id === id);
      return task ? [task.cardId === undefined ? task.title : `#${task.cardId}`] : [];
    });
    if (todayLines.length < MOST) todayLines.push({ text: d.todayRelease(clock, cards.join(', ')) });
  }
  // As outras em andamento: só as duas mexidas por último, para a daily não virar a lista inteira.
  const doing = open.filter((each) => each.stage === 'doing' && !todayLines.some((line) => line.taskId === each.id));
  doing.sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
  for (const task of doing.slice(0, 2)) add(task, d.todayContinue(cardOf(task)));

  const blocked = open.flatMap((task) => {
    const why = blockerOf(task, snapshot, now);
    return why ? [{ taskId: task.id, text: d.blockedLine(cardOf(task), why) }] : [];
  });

  return { yesterday, done, today: todayLines, blocked: blocked.slice(0, MOST) };
}

/** O texto para colar no Teams: as três partes, uma linha por item. */
export function dailyText(report: DailyReport, now: Date): string {
  // Títulos com dois-pontos, sem marcação: colado no Teams, "**" apareceria como está.
  const part = (title: string, lines: readonly DailyLine[], empty: string): string[] => [`${title}:`, ...(lines.length > 0 ? lines.map((line) => `- ${line.text}`) : [`- ${empty}`])];
  const yesterday = parseLocalDate(report.yesterday);
  const name = calendarDaysAgo(yesterday, now) === 1 ? d.yesterday : d.lastDay(t.dayLog.settings.weekdayNames[yesterday.getDay()] ?? '');
  return [...part(name, report.done, d.nothingDone), '', ...part(d.today, report.today, d.nothingToday), '', ...part(d.blockedTitle, report.blocked, d.nothingBlocked)].join('\n');
}

function calendarDaysAgo(day: Date, now: Date): number {
  return Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - day.getTime()) / 86_400_000);
}
