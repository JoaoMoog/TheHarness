import { CalendarClock } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Meeting } from '@shared/domain/model';
import { dayLine, subjectOf } from '@shared/presentation/format/calendar';
import { clock } from '@shared/presentation/format/dates';
import { meetingsToday } from '@shared/domain/calendar/calendar';
import { cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/** Hoje, num horário ("18:00"). */
function today(time: string, now: Date): number {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute).getTime();
}

const hours = (meeting: Meeting): string => `${clock(new Date(meeting.start))}–${clock(new Date(meeting.end))}`;

/**
 * O dia da pessoa, pelo calendário: em reunião até quando, ou livre até quando
 * e o que vem depois, e as reuniões de hoje numa faixa do começo ao fim do
 * horário de trabalho. Nada quando o calendário não está conectado.
 */
export function Today({ className, compact = false }: { className?: string; compact?: boolean }): ReactNode {
  const { snapshot, features, now } = useApp();
  if (!features.calendar || !snapshot.meetings) return null;
  const items = snapshot.meetings.items;
  const workday = snapshot.settings.workday;

  const line = dayLine(items, now, workday);

  const meetings = meetingsToday(items, now);
  const later = meetings.filter((each) => Date.parse(each.start) > now.getTime()).slice(0, 3);
  const start = today(workday.start, now);
  const end = today(workday.end, now);
  const share = (moment: number): number => Math.min(100, Math.max(0, ((moment - start) / (end - start)) * 100));
  const blocks = end > start ? meetings.map((each) => ({ meeting: each, left: share(Date.parse(each.start)), right: share(Date.parse(each.end)) })).filter((block) => block.right > block.left) : [];
  const nowAt = now.getTime() >= start && now.getTime() <= end ? share(now.getTime()) : null;
  if (!line && blocks.length === 0) return null;
  const laterText = later.length > 0 ? t.calendar.later(later.map((each) => `${clock(new Date(each.start))} ${subjectOf(each)}`).join(' · ')) : undefined;
  // Na Sala, uma linha só: as reuniões de depois ficam na dica (0.61.0).
  if (compact) {
    return line ? (
      <p className={cx('flex items-center gap-2 text-caption text-muted-foreground', className)} title={laterText}>
        <CalendarClock aria-hidden className="size-3.5 shrink-0" />
        <span className="min-w-0 truncate">{line}</span>
        {laterText ? <span className="sr-only"> · {laterText}</span> : null}
      </p>
    ) : null;
  }

  return (
    <div className={cx('flex flex-col gap-2', className)}>
      {line ? (
        <p className="flex items-start gap-2 text-sm">
          <CalendarClock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{line}</span>
        </p>
      ) : null}
      {blocks.length > 0 ? (
        // A faixa é para os olhos; as mesmas reuniões estão nas palavras em volta dela.
        <div aria-hidden className="flex flex-col gap-1">
          <div className="relative h-2 rounded-full bg-muted">
            {blocks.map(({ meeting: each, left, right }) => (
              <span
                key={each.id}
                title={`${hours(each)} ${subjectOf(each)}`}
                className={cx('absolute inset-y-0 rounded-full', each.showAs === 'tentative' ? 'bg-primary/40' : 'bg-primary')}
                style={{ left: `${left}%`, width: `${Math.max(right - left, 0.8)}%` }}
              />
            ))}
            {nowAt !== null ? <span className="absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground" style={{ left: `${nowAt}%` }} /> : null}
          </div>
          <div className="flex justify-between text-caption text-muted-foreground tabular-nums">
            <span>{workday.start}</span>
            <span>{workday.end}</span>
          </div>
        </div>
      ) : null}
      {later.length > 0 ? (
        <p className="text-caption text-muted-foreground">{t.calendar.later(later.map((each) => `${clock(new Date(each.start))} ${subjectOf(each)}`).join(' · '))}</p>
      ) : null}
    </div>
  );
}
