import type { Settings } from '../model';

/**
 * Os dias de trabalho da pessoa (0 é domingo), marcados nos Ajustes. Contam o
 * tempo em cada tarefa, dizem qual foi o "ontem" da daily e o tempo parado de
 * um card. Ausentes: de segunda a sexta.
 */

/** De segunda a sexta. */
export const WORKWEEK: readonly number[] = [1, 2, 3, 4, 5];

/** Os dias de trabalho como valem agora: os que a pessoa marcou, ou de segunda a sexta. */
export function workdaysOf(settings: Pick<Settings, 'workdays'>): number[] {
  return settings.workdays ? [...settings.workdays] : [...WORKWEEK];
}

/**
 * Os dias lidos do arquivo ou vindos da tela: só números de 0 a 6, sem repetir.
 * Um arquivo antigo guardava os dias dentro do lembrete de registrar o dia (`dayLog.weekdays`): eles valem aqui.
 */
export function readWorkdays(value: unknown, old?: unknown): number[] | undefined {
  const days = Array.isArray(value) ? value : typeof old === 'object' && old !== null && Array.isArray((old as Record<string, unknown>)['weekdays']) ? ((old as Record<string, unknown>)['weekdays'] as unknown[]) : undefined;
  if (!days) return undefined;
  return [...new Set(days.filter((day): day is number => Number.isInteger(day) && (day as number) >= 0 && (day as number) <= 6))].sort();
}
