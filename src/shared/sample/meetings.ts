import type { Meeting } from '../domain';

/**
 * A pretend calendar for the sample and the prototype, around the moment it
 * is opened: two meetings already over, the next one in a little under an
 * hour, one later, one the person said no to, and tomorrow's first.
 * Whenever someone looks, there is free time to show and a meeting coming.
 */

/** The meeting "Simular reunião" pretends begins. */
export const PRETEND_MEETING = 'Daily do time';

const MINUTE = 60_000;
const QUARTER = 15 * MINUTE;

const floorQuarter = (at: number): number => Math.floor(at / QUARTER) * QUARTER;
const ceilQuarter = (at: number): number => Math.ceil(at / QUARTER) * QUARTER;

function meeting(id: string, subject: string, start: number, minutes: number, extra: Partial<Meeting> = {}): Meeting {
  return {
    id,
    subject,
    start: new Date(start).toISOString(),
    end: new Date(start + minutes * MINUTE).toISOString(),
    showAs: 'busy',
    allDay: false,
    cancelled: false,
    declined: false,
    ...extra,
  };
}

export function sampleMeetings(now: Date = new Date()): Meeting[] {
  const at = now.getTime();
  const next = ceilQuarter(at + 45 * MINUTE);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 30, 0, 0);
  return [
    meeting('m-daily', PRETEND_MEETING, floorQuarter(at - 150 * MINUTE), 15),
    meeting('m-marina', 'Alinhamento com a Marina', floorQuarter(at - 75 * MINUTE), 30, { showAs: 'tentative' }),
    meeting('m-refinamento', 'Refinamento do backlog', next, 60),
    meeting('m-area', 'Apresentação da área', next + 75 * MINUTE, 30, { declined: true }),
    meeting('m-revisao', 'Revisão da sprint', next + 120 * MINUTE, 60),
    meeting('m-daily-amanha', PRETEND_MEETING, tomorrow.getTime(), 15),
  ];
}
