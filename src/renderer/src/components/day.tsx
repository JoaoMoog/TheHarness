import { CalendarClock } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Meeting } from '@shared/domain';
import { clock } from '@shared/format/dates';
import { duration } from '@shared/format/duration';
import { freeNow, meetingAt, meetingsToday, stretchAt } from '@shared/rules/calendar';
import { cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/** Today at a clock time ("18:00"). */
function today(time: string, now: Date): number {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute).getTime();
}

const subjectOf = (meeting: Meeting): string => meeting.subject || t.calendar.untitled;
const hours = (meeting: Meeting): string => `${clock(new Date(meeting.start))}–${clock(new Date(meeting.end))}`;

/**
 * The person's day, from the calendar: in a meeting until when, or free until
 * when and what comes then, and today's meetings on a strip from the start to
 * the end of the workday. Nothing when the calendar is not connected.
 */
export function Today({ className }: { className?: string }): ReactNode {
  const { snapshot, features, now } = useApp();
  if (!features.calendar || !snapshot.meetings) return null;
  const items = snapshot.meetings.items;
  const workday = snapshot.settings.workday;

  const stretch = stretchAt(items, now);
  const meeting = meetingAt(items, now);
  const free = freeNow(items, now, workday);
  const line =
    stretch && meeting
      ? t.calendar.inMeeting(clock(stretch.end), subjectOf(meeting))
      : free?.meeting
        ? `${t.calendar.freeUntil(clock(free.until), duration(free.minutes))} · ${t.calendar.then(subjectOf(free.meeting))}`
        : free
          ? t.calendar.dayEnd(duration(free.minutes))
          : null;

  const meetings = meetingsToday(items, now);
  const later = meetings.filter((each) => Date.parse(each.start) > now.getTime()).slice(0, 3);
  const start = today(workday.start, now);
  const end = today(workday.end, now);
  const share = (moment: number): number => Math.min(100, Math.max(0, ((moment - start) / (end - start)) * 100));
  const blocks = end > start ? meetings.map((each) => ({ meeting: each, left: share(Date.parse(each.start)), right: share(Date.parse(each.end)) })).filter((block) => block.right > block.left) : [];
  const nowAt = now.getTime() >= start && now.getTime() <= end ? share(now.getTime()) : null;
  if (!line && blocks.length === 0) return null;

  return (
    <div className={cx('flex flex-col gap-2', className)}>
      {line ? (
        <p className="flex items-start gap-2 text-sm">
          <CalendarClock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{line}</span>
        </p>
      ) : null}
      {blocks.length > 0 ? (
        // The strip is for the eye; the same meetings are in the words around it.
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
