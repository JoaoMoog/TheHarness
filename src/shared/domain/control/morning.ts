import type { Snapshot } from '../snapshot';
import { daySentence } from './day-sentence';
import { needsMe } from './needs-me';
import { upcomingReleases } from './room';
import { buildNews, newsSince } from '../tasks/news';
import { meetingsToday, takesTime } from '../calendar/calendar';
import { isSameDay, toLocalDateString } from '../../kernel/time';

/**
 * O "bom dia" falado (0.49.0): na primeira vez que a pessoa abre o Maestro no
 * dia, ele oferece um minuto de áudio com o que mudou desde a última visita, o
 * que dá problema agora, o que sobe hoje, o que espera por ela e a primeira
 * reunião. Dá para ouvir enquanto pega o café.
 *
 * O texto é montado por regra (sem Copilot, sem custo). A voz é a do Amazon
 * Polly, a única coisa do Maestro que usa a AWS; sem ela, a voz deste
 * computador lê no lugar. Aqui só se decide o que entra; as palavras ficam em
 * `presentation/textos-fora-da-tela`.
 */

/** O que entra no resumo, na ordem em que é falado. */
export interface MorningBrief {
  /** 'morning' até o meio-dia, 'afternoon' até as 18h, depois 'evening'. */
  period: 'morning' | 'afternoon' | 'evening';
  /** O primeiro nome da pessoa, quando o Azure diz. */
  name?: string;
  /** O que mudou desde a última visita, por tipo. */
  changed: { cards: number; changedCards: number; builds: number; fixes: number; live: number; failedReleases: number };
  /** O que está mal agora. */
  production: number;
  failed: number;
  /** As Subidas marcadas para hoje (a primeira, e quantas são). */
  release?: { name: string; at: string; tasks: number; more: number };
  /** O que espera a pessoa: PRs para revisar, coisas para aprovar e o resto. */
  waiting: { reviews: number; approvals: number; other: number };
  /** A primeira reunião que ainda vai acontecer hoje. */
  meeting?: { subject: string; at: string };
  /** Onde a pessoa estava: a tarefa atual. */
  task?: { title: string };
}

/** Um minuto de fala: o suficiente para o dia, curto o bastante para ouvir inteiro. */
export const MORNING_SECONDS = 60;

export function periodOf(now: Date): MorningBrief['period'] {
  const hour = now.getHours();
  return hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
}

/** O primeiro nome, de uma conta como "João Moog" (um e-mail ou um apelido não viram nome). */
export function firstNameOf(account: string | undefined): string | undefined {
  if (!account || /[@\\/_]/.test(account) || /\d/.test(account)) return undefined;
  const first = account.trim().split(/\s+/)[0];
  return first && /^\p{Lu}/u.test(first) && first.length > 1 ? first : undefined;
}

export function morningBrief(snapshot: Snapshot, now: Date): MorningBrief {
  const news = buildNews(snapshot, newsSince(snapshot.briefing, now), null);
  const count = (kind: (typeof news)[number]['kind']): number => news.filter((item) => item.kind === kind).length;
  const sentence = daySentence(snapshot, now, null);
  const partCount = (kind: 'production' | 'failed'): number => {
    const part = sentence.parts.find((each) => each.kind === kind);
    return part && 'count' in part ? part.count : 0;
  };

  const today = upcomingReleases(snapshot, now).filter((release) => release.scheduledFor && isSameDay(new Date(release.scheduledFor), now));
  const first = today[0];

  const waiting = needsMe(snapshot, now, null);
  const reviews = waiting.filter((item) => item.kind === 'review').length;
  const approvals = waiting.filter((item) => item.kind === 'approve').length;

  const meeting = meetingsToday(snapshot.meetings?.items ?? [], now)
    .filter((each) => takesTime(each) && Date.parse(each.start) > now.getTime())
    .sort((a, b) => a.start.localeCompare(b.start))[0];

  const focus = snapshot.focus && snapshot.tasks.find((task) => task.id === snapshot.focus?.taskId && task.stage !== 'done');
  const name = firstNameOf(snapshot.connections.find((connection) => connection.id === 'azure')?.account);

  return {
    period: periodOf(now),
    ...(name ? { name } : {}),
    changed: {
      cards: count('card-arrived'),
      changedCards: count('card-changed'),
      builds: count('build-broke'),
      fixes: count('fix-ready'),
      live: count('release-live'),
      failedReleases: count('release-failed') + count('promotion-failed'),
    },
    production: partCount('production'),
    failed: partCount('failed'),
    ...(first?.scheduledFor ? { release: { name: first.name, at: first.scheduledFor, tasks: first.taskIds.length, more: today.length - 1 } } : {}),
    waiting: { reviews, approvals, other: waiting.length - reviews - approvals },
    ...(meeting ? { meeting: { subject: meeting.subject, at: meeting.start } } : {}),
    ...(focus ? { task: { title: focus.title } } : {}),
  };
}

/* ------------------------------------------------------ quando oferecer */

/** Onde a tela guarda o dia em que o bom dia já foi oferecido (ouvido, lido ou pulado). */
export const MORNING_SEEN_KEY = 'maestro-bom-dia-visto';

/**
 * Oferece uma vez por dia, na primeira abertura: ligado nos Ajustes, ainda não
 * visto hoje e fora de reunião. Depois das 14h o dia já começou: não oferece.
 */
export function offerMorning(input: { enabled: boolean; seenDay: string | null; now: Date; inMeeting: boolean }): boolean {
  if (!input.enabled || input.inMeeting) return false;
  if (input.seenDay === toLocalDateString(input.now)) return false;
  return input.now.getHours() < 14;
}
