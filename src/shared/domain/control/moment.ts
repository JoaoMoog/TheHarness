import type { Settings } from '../model';

/**
 * O momento do dia (manhã, durante o dia, fim do dia), pelo expediente da pessoa.
 * Desde a 0.64.0 a Sala não troca blocos de lugar por causa dele: só o "Agora"
 * e a conversa usam o momento (a daily de manhã, as horas no fim do dia).
 */

export type DayMoment = 'morning' | 'day' | 'evening';
export const DAY_MOMENTS: readonly DayMoment[] = ['morning', 'day', 'evening'];
export const isDayMoment = (value: unknown): value is DayMoment => typeof value === 'string' && (DAY_MOMENTS as readonly string[]).includes(value);

const minutesOf = (clock: string): number => {
  const [hour = 0, minute = 0] = clock.split(':').map(Number);
  return hour * 60 + minute;
};

/** Quanto dura a manhã depois do começo do dia de trabalho: o tempo da daily e de escolher por onde começar. */
export const MORNING_MINUTES = 2 * 60;
/** O fim do dia começa uma hora antes do fim do expediente. */
export const EVENING_LEAD_MINUTES = 60;

/** Em que minuto do dia começa cada momento, pelo expediente da pessoa. */
export function momentStarts(settings: Pick<Settings, 'workday'>): { day: number; evening: number } {
  const start = minutesOf(settings.workday.start);
  const end = Math.max(start, minutesOf(settings.workday.end));
  const day = Math.min(start + MORNING_MINUTES, end);
  const evening = Math.max(day, end - EVENING_LEAD_MINUTES);
  return { day, evening };
}

/** O momento do dia agora. Antes do expediente ainda é manhã; depois dele, fim do dia. */
export function dayMoment(settings: Pick<Settings, 'workday'>, now: Date): DayMoment {
  const minute = now.getHours() * 60 + now.getMinutes();
  const { day, evening } = momentStarts(settings);
  if (minute < day) return 'morning';
  if (minute < evening) return 'day';
  return 'evening';
}
