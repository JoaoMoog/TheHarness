import { dayOf } from './usage';

/**
 * Datas e urgência ditas em português comum, do jeito que os pedidos são
 * escritos: "até sexta", "amanhã", "dia 3", "30/11", "semana que vem",
 * "urgente". Regras simples, usadas quando a IA não está lá e para conferir o
 * que ela diz.
 */

/** Minúsculas, sem acentos, para "Terça" e "terca" serem lidas igual. */
const plain = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

const WEEKDAYS: ReadonlyArray<[RegExp, number]> = [
  [/\bdomingo\b/, 0],
  [/\bsegunda(-feira)?\b/, 1],
  [/\bterca(-feira)?\b/, 2],
  [/\bquarta(-feira)?\b/, 3],
  [/\bquinta(-feira)?\b/, 4],
  [/\bsexta(-feira)?\b/, 5],
  [/\bsabado\b/, 6],
];

const addDays = (date: Date, days: number): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

/** Os nomes dos dias da semana do jeito que as pessoas escrevem, para dizer à IA que dia é hoje. */
export const WEEKDAY_NAMES = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'] as const;

/** Um dia que existe no calendário, ou nada ("31/02" não existe). */
function calendarDay(year: number, month: number, day: number): Date | null {
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

/**
 * O primeiro prazo que o texto cita, como data ISO (sem hora). Dias que já
 * passaram neste mês ou neste ano querem dizer o próximo. `undefined` quando o
 * texto não cita nenhum.
 */
export function dueFromText(text: string, now: Date): string | undefined {
  const said = plain(text);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const found: Array<{ at: number; date: Date }> = [];
  const note = (index: number, date: Date | null): void => {
    if (index >= 0 && date) found.push({ at: index, date });
  };

  note(said.search(/\bhoje\b/), today);
  note(said.search(/\bdepois de amanha\b/), addDays(today, 2));
  const tomorrow = /\bamanha\b/g;
  for (let match = tomorrow.exec(said); match; match = tomorrow.exec(said)) {
    // "depois de amanhã" já foi contado acima.
    if (!said.slice(Math.max(0, match.index - 10), match.index).includes('depois de')) note(match.index, addDays(today, 1));
  }

  for (const [name, weekday] of WEEKDAYS) {
    const index = said.search(name);
    if (index < 0) continue;
    // O próximo: o dia da semana de hoje quer dizer daqui a uma semana, como "até sexta" dito numa sexta.
    const ahead = (weekday - today.getDay() + 7) % 7 || 7;
    note(index, addDays(today, ahead));
  }

  // "semana que vem" ou "próxima semana": a sexta da semana que vem.
  note(said.search(/\b(semana que vem|proxima semana)\b/), addDays(today, ((5 - today.getDay() + 7) % 7) + 7));
  // "fim do mês": o último dia dele.
  note(said.search(/\b(fim|final) do mes\b/), new Date(today.getFullYear(), today.getMonth() + 1, 0));

  const slash = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g;
  for (let match = slash.exec(said); match; match = slash.exec(said)) {
    const day = Number(match[1]);
    const month = Number(match[2]);
    const written = match[3] ? Number(match[3]) : undefined;
    const year = written === undefined ? today.getFullYear() : written < 100 ? 2000 + written : written;
    let date = calendarDay(year, month, day);
    // Sem ano, um dia que já passou é do ano que vem.
    if (date && written === undefined && date < today) date = calendarDay(year + 1, month, day);
    note(match.index, date);
  }

  const dayOfMonth = /\bdia (\d{1,2})\b(?!\/)/g;
  for (let match = dayOfMonth.exec(said); match; match = dayOfMonth.exec(said)) {
    const day = Number(match[1]);
    const thisMonth = calendarDay(today.getFullYear(), today.getMonth() + 1, day);
    if (thisMonth && thisMonth >= today) {
      note(match.index, thisMonth);
      continue;
    }
    // Um dia que já passou neste mês é do mês que vem.
    const next = new Date(today.getFullYear(), today.getMonth() + 1, 1);
    note(match.index, calendarDay(next.getFullYear(), next.getMonth() + 1, day));
  }

  const first = found.sort((a, b) => a.at - b.at)[0];
  return first ? dayOf(first.date) : undefined;
}

/** O quanto o texto diz que é urgente: 1 urgente, 2 normal, 3 pode esperar. */
export function priorityFromText(text: string): 1 | 2 | 3 {
  const said = plain(text);
  if (/\b(sem pressa|sem urgencia|quando (der|puder)|pode esperar|nao e urgente)\b/.test(said)) return 3;
  if (/\b(urgente|urgencia|pra ontem|para ontem|o quanto antes|o mais rapido possivel|asap|fora do ar|parad[oa] em producao)\b/.test(said)) return 1;
  return 2;
}
