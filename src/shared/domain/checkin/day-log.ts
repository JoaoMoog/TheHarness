import type { Snapshot } from '../snapshot';
import type { DayLog, DayLogSettings, Settings } from '../model';
import { toLocalDateString } from '../../kernel/time';

/**
 * O lembrete de registrar o dia. No horário que a pessoa marcou nos Ajustes,
 * o app avisa (uma notificação do sistema) e o aviso abre o check-in já na
 * pergunta "O que você fez hoje?". O que ela conta vira o "onde parei" de cada
 * tarefa, que vai como comentário para o card, como qualquer check-in.
 *
 * Uma vez por dia. Não avisa quando o dia já foi registrado, nos dias da
 * semana desligados, nem muito depois da hora (o app aberto à noite não
 * lembra do dia de manhã). "Lembrar mais tarde" faz o aviso voltar.
 *
 * As horas são as deste computador, como o horário de trabalho.
 */

/** Depois da hora marcada, o lembrete ainda vale por este tempo: o app aberto um pouco depois ainda lembra. */
export const LATE_MINUTES = 4 * 60;
/** "Lembrar mais tarde", em minutos. */
export const SNOOZE_MINUTES = 30;
/** De segunda a sexta. */
const WORKWEEK = [1, 2, 3, 4, 5];
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

const minutesOf = (clock: string): number => {
  const [hour = 0, minute = 0] = clock.split(':').map(Number);
  return hour * 60 + minute;
};

const clockOf = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** O padrão: meia hora antes do fim do dia de trabalho (nunca antes do começo dele), de segunda a sexta. */
export function defaultDayLog(workday: Settings['workday']): DayLogSettings {
  const end = minutesOf(workday.end);
  const at = Math.max(minutesOf(workday.start), end - 30);
  return { on: true, at: clockOf(at), weekdays: [...WORKWEEK] };
}

/** O lembrete como vale agora: o que a pessoa escolheu, ou o padrão. */
export function dayLogSettingsOf(settings: Pick<Settings, 'dayLog' | 'workday'>): DayLogSettings {
  return settings.dayLog ?? defaultDayLog(settings.workday);
}

/** Um lembrete lido do arquivo ou vindo da tela: só a hora certa e dias de 0 a 6. Qualquer outra coisa fica de fora. */
export function readDayLogSettings(value: unknown): DayLogSettings | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const at = typeof record['at'] === 'string' ? record['at'] : '';
  if (!CLOCK.test(at)) return undefined;
  const days = Array.isArray(record['weekdays']) ? record['weekdays'].filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6) : WORKWEEK;
  return { on: record['on'] !== false, at, weekdays: [...new Set(days)].sort() };
}

/** Um registro do dia lido do arquivo: só datas e horas que fazem sentido. */
export function readDayLog(value: unknown): DayLog | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const day = (key: string): string | undefined => (typeof record[key] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(record[key] as string) ? (record[key] as string) : undefined);
  const snoozed = typeof record['snoozedUntil'] === 'string' && !Number.isNaN(Date.parse(record['snoozedUntil'])) ? record['snoozedUntil'] : undefined;
  const log: DayLog = {
    ...(day('remindedOn') ? { remindedOn: day('remindedOn') } : {}),
    ...(snoozed ? { snoozedUntil: snoozed } : {}),
    ...(day('doneOn') ? { doneOn: day('doneOn') } : {}),
  };
  return Object.keys(log).length > 0 ? log : undefined;
}

/**
 * Como está o registro do dia agora:
 * - `off`: o lembrete está desligado; `not-today`: hoje não é um dos dias marcados;
 * - `later`: ainda não deu a hora; `due`: deu a hora, e o aviso ainda não apareceu (ou voltou do "mais tarde");
 * - `reminded`: o aviso apareceu e o dia ainda não foi registrado; `snoozed`: ficou para mais tarde;
 * - `done`: o dia foi registrado; `missed`: passou muito da hora sem aviso (o app estava fechado).
 */
export type DayLogStatus = 'off' | 'not-today' | 'later' | 'due' | 'reminded' | 'snoozed' | 'done' | 'missed';

export function dayLogStatus(snapshot: Pick<Snapshot, 'settings' | 'dayLog'>, now: Date): DayLogStatus {
  const settings = dayLogSettingsOf(snapshot.settings);
  const today = toLocalDateString(now);
  const log = snapshot.dayLog ?? {};
  if (log.doneOn === today) return 'done';
  if (!settings.on) return 'off';
  if (!settings.weekdays.includes(now.getDay())) return 'not-today';
  if (log.snoozedUntil && toLocalDateString(new Date(log.snoozedUntil)) === today) {
    return now.getTime() >= Date.parse(log.snoozedUntil) ? 'due' : 'snoozed';
  }
  if (log.remindedOn === today) return 'reminded';
  const minute = now.getHours() * 60 + now.getMinutes();
  const at = minutesOf(settings.at);
  if (minute < at) return 'later';
  return minute < at + LATE_MINUTES ? 'due' : 'missed';
}

/** Se o aviso deve aparecer agora. Durante uma reunião, espera: aparece quando ela acaba. */
export function reminderDue(snapshot: Pick<Snapshot, 'settings' | 'dayLog'>, now: Date, { busy = false }: { busy?: boolean } = {}): boolean {
  return !busy && dayLogStatus(snapshot, now) === 'due';
}

/** Se vale oferecer "Registrar o dia" na tela: o aviso já apareceu (ou ficou para mais tarde) e o dia ainda não foi registrado. */
export function dayLogWaiting(snapshot: Pick<Snapshot, 'settings' | 'dayLog'>, now: Date): boolean {
  const status = dayLogStatus(snapshot, now);
  return status === 'reminded' || status === 'snoozed' || status === 'due';
}

/** O aviso apareceu: hoje ele não aparece de novo (a não ser pelo "mais tarde"). */
export function markReminded(snapshot: Snapshot, now: Date): Snapshot {
  const { snoozedUntil: _snoozed, ...rest } = snapshot.dayLog ?? {};
  return { ...snapshot, dayLog: { ...rest, remindedOn: toLocalDateString(now) } };
}

/** "Lembrar mais tarde": o aviso volta daqui a `minutes` minutos. */
export function snoozeDayLog(snapshot: Snapshot, now: Date, minutes = SNOOZE_MINUTES): Snapshot {
  const until = new Date(now.getTime() + Math.max(1, minutes) * 60_000);
  return { ...snapshot, dayLog: { ...snapshot.dayLog, remindedOn: toLocalDateString(now), snoozedUntil: until.toISOString() } };
}

/** O dia foi registrado: a pessoa respondeu "O que você fez hoje?". Nenhum aviso mais hoje. */
export function markDayLogDone(snapshot: Snapshot, now: Date): Snapshot {
  const { snoozedUntil: _snoozed, ...rest } = snapshot.dayLog ?? {};
  return { ...snapshot, dayLog: { ...rest, doneOn: toLocalDateString(now) } };
}

/** O próximo aviso, para os Ajustes dizerem "Próximo lembrete: hoje às 17:30". Nenhum quando está desligado ou sem dias. */
export function nextReminder(snapshot: Pick<Snapshot, 'settings' | 'dayLog'>, now: Date): Date | null {
  const settings = dayLogSettingsOf(snapshot.settings);
  if (!settings.on || settings.weekdays.length === 0) return null;
  const status = dayLogStatus(snapshot, now);
  if (status === 'snoozed' && snapshot.dayLog?.snoozedUntil) return new Date(snapshot.dayLog.snoozedUntil);
  const at = minutesOf(settings.at);
  const startToday = status === 'later' ? 0 : 1;
  for (let ahead = startToday; ahead <= 7; ahead += 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead, Math.floor(at / 60), at % 60);
    if (settings.weekdays.includes(day.getDay())) return day;
  }
  return null;
}
