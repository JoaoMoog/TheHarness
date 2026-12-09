import type { FreezeReason } from '../../domain/delivery/freeze';
import { isoToZoned } from '../../domain/delivery/release';
import { t } from '../textos';

/** "segunda, 07/12 às 08:00": um instante no relógio de Brasília, para dizer quando o congelamento acaba. */
export function zonedWhen(iso: string): string {
  const local = isoToZoned(iso);
  const [year, month, day] = local.slice(0, 10).split('-').map(Number) as [number, number, number];
  const weekday = new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay();
  return t.release.freeze.when(t.release.weekdays[weekday] ?? '', `${local.slice(8, 10)}/${local.slice(5, 7)}`, local.slice(11, 16));
}

/** Por que produção está congelada, numa frase: o que a tela mostra e o que fica registrado na exceção. */
export function freezeRule(reason: FreezeReason): string {
  const f = t.release.freeze;
  if (reason.kind === 'weekday') return f.weekday(t.release.weekdays[reason.weekday] ?? '');
  if (reason.kind === 'date') return f.date(reason.date.split('-').reverse().join('/'));
  if (reason.kind === 'month-end') return f.monthEnd(reason.days);
  return f.until(reason.label || (reason.kind === 'window' ? f.unnamedWindow : f.unnamedPeriod), zonedWhen(reason.until));
}

/** O aviso inteiro: "Produção está congelada: ...". */
export function freezeText(reason: FreezeReason): string {
  return t.release.freeze.title(freezeRule(reason));
}
