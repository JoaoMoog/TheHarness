import type { Settings } from '../model';
import type { RoomBlockId } from './layout';

/**
 * "A Sala acompanha o dia" (0.30.0): o mesmo lugar, com o que importa em cada
 * hora no alto. De manhã, a daily e por onde começar; durante o dia, a tarefa
 * e os agentes; no fim do dia, as horas e passar o bastão.
 *
 * A Sala nunca muda sem dizer: uma linha no alto diz em que momento ela está,
 * o que subiu por causa disso, e deixa ver os outros momentos ou desligar.
 * Nada some; o que é de outra hora fica a um clique, na linha "Para depois".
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

/**
 * O que sobe para o alto da área principal em cada momento, nesta ordem. Durante o dia
 * nada entra a mais (0.61.0): o Fluxo ao vivo repetia o que o "Agora" já mostra.
 */
export const MOMENT_BLOCKS: Readonly<Record<DayMoment, readonly RoomBlockId[]>> = {
  morning: ['myDay'],
  day: [],
  evening: ['myDay'],
};

/**
 * Os blocos que são de uma hora do dia: fora dela, e sem nada a dizer, eles
 * esperam na linha "Para depois" (o Meu dia, da manhã e do fim do dia).
 */
export const BLOCK_MOMENTS: Readonly<Partial<Record<RoomBlockId, readonly DayMoment[]>>> = {
  myDay: ['morning', 'evening'],
};

/** O próximo momento em que um bloco "de hora" volta: para dizer "volta no fim do dia". */
export function nextMomentOf(block: RoomBlockId, moment: DayMoment): DayMoment | undefined {
  const moments = BLOCK_MOMENTS[block];
  if (!moments) return undefined;
  const at = DAY_MOMENTS.indexOf(moment);
  return [...DAY_MOMENTS.slice(at + 1), ...DAY_MOMENTS.slice(0, at + 1)].find((each) => moments.includes(each));
}
