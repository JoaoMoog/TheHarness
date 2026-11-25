import { describe, expect, it } from 'vitest';
import type { Meeting } from '@shared/domain';
import { busyMeetings, freeMinutes, freeNow, meetingAt, meetingsToday, nextChange, nextMeeting, stretchAt } from '@shared/rules/calendar';
import { buildSampleSnapshot } from '@shared/sample/snapshot';

/** Wednesday, 25 November 2026, in the computer's own time. */
const at = (hour: number, minute = 0, day = 25): Date => new Date(2026, 10, day, hour, minute);
const WORKDAY = { start: '09:00', end: '18:00' };

function meeting(id: string, start: Date, minutes: number, extra: Partial<Meeting> = {}): Meeting {
  return {
    id,
    subject: id,
    start: start.toISOString(),
    end: new Date(start.getTime() + minutes * 60_000).toISOString(),
    showAs: 'busy',
    allDay: false,
    cancelled: false,
    declined: false,
    ...extra,
  };
}

const DAY: Meeting[] = [
  meeting('daily', at(9, 30), 15),
  meeting('refinamento', at(11), 60),
  // Five minutes after the one before: the same stretch.
  meeting('alinhamento', at(12, 5), 25, { showAs: 'tentative' }),
  meeting('almoço livre', at(13), 60, { showAs: 'free' }),
  meeting('cancelada', at(14), 30, { cancelled: true }),
  meeting('recusada', at(14, 30), 30, { declined: true }),
  meeting('feriado', at(0), 24 * 60, { allDay: true }),
  meeting('revisão', at(16), 60),
  meeting('amanhã', at(9, 30, 26), 15),
];

describe('the meetings that take time', () => {
  it('leaves out free, cancelled, declined and all-day ones; "maybe" counts', () => {
    expect(busyMeetings(DAY).map((each) => each.id)).toEqual(['daily', 'refinamento', 'alinhamento', 'revisão', 'amanhã']);
    expect(meetingsToday(DAY, at(10)).map((each) => each.id)).toEqual(['daily', 'refinamento', 'alinhamento', 'revisão']);
  });

  it('knows the meeting under way, and treats meetings close together as one stretch', () => {
    expect(meetingAt(DAY, at(9, 40))?.id).toBe('daily');
    expect(meetingAt(DAY, at(10))).toBeUndefined();
    expect(meetingAt(DAY, at(11, 30))?.id).toBe('refinamento');
    // 12:02, between two close meetings: still taken, by the one about to start.
    expect(meetingAt(DAY, at(12, 2))?.id).toBe('alinhamento');
    expect(stretchAt(DAY, at(12, 2))?.end).toEqual(at(12, 30));
    // The free, cancelled and declined ones do not take the time.
    expect(meetingAt(DAY, at(13, 30))).toBeUndefined();
    expect(meetingAt(DAY, at(14, 40))).toBeUndefined();
    expect(nextMeeting(DAY, at(12, 40))?.id).toBe('revisão');
  });
});

describe('the time free', () => {
  it('runs until the next meeting, or the end of the workday', () => {
    expect(freeNow(DAY, at(10, 10), WORKDAY)).toEqual({ until: at(11), minutes: 50, meeting: DAY[1] });
    expect(freeNow(DAY, at(17, 15), WORKDAY)).toEqual({ until: at(18), minutes: 45 });
  });

  it('is nothing during a meeting, or outside the workday', () => {
    expect(freeNow(DAY, at(11, 15), WORKDAY)).toBeNull();
    expect(freeNow(DAY, at(8), WORKDAY)).toBeNull();
    expect(freeNow(DAY, at(19), WORKDAY)).toBeNull();
  });

  it('feeds "Por onde começo?" with the calendar when it is read, and the workday when it is not', () => {
    const snapshot = buildSampleSnapshot(at(10, 10));
    const settings = { ...snapshot.settings, workday: WORKDAY };
    expect(freeMinutes({ settings, meetings: { readAt: at(10).toISOString(), items: DAY } }, at(10, 10))).toBe(50);
    expect(freeMinutes({ settings, meetings: { readAt: at(10).toISOString(), items: DAY } }, at(11, 15))).toBeUndefined();
    expect(freeMinutes({ settings }, at(10, 10))).toBe(470);
  });

  it('says when to look again: the next start or end of a stretch', () => {
    expect(nextChange(DAY, at(10))).toEqual(at(11));
    expect(nextChange(DAY, at(11, 30))).toEqual(at(12, 30));
    expect(nextChange(DAY, at(17, 30))).toEqual(at(9, 30, 26));
    expect(nextChange([], at(10))).toBeUndefined();
  });
});
