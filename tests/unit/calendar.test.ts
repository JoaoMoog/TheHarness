import { describe, expect, it } from 'vitest';
import type { Meeting } from '@shared/domain/model';
import { busyMeetings, freeMinutes, freeNow, meetingAt, meetingsToday, nextChange, nextMeeting, stretchAt } from '@shared/domain/calendar/calendar';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

/** Quarta-feira, 25 de novembro de 2026, no horário do próprio computador. */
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
  // Cinco minutos depois da anterior: o mesmo bloco.
  meeting('alinhamento', at(12, 5), 25, { showAs: 'tentative' }),
  meeting('almoço livre', at(13), 60, { showAs: 'free' }),
  meeting('cancelada', at(14), 30, { cancelled: true }),
  meeting('recusada', at(14, 30), 30, { declined: true }),
  meeting('feriado', at(0), 24 * 60, { allDay: true }),
  meeting('revisão', at(16), 60),
  meeting('amanhã', at(9, 30, 26), 15),
];

describe('as reuniões que tomam tempo', () => {
  it('deixa de fora as livres, as canceladas, as recusadas e as de dia inteiro; "talvez" conta', () => {
    expect(busyMeetings(DAY).map((each) => each.id)).toEqual(['daily', 'refinamento', 'alinhamento', 'revisão', 'amanhã']);
    expect(meetingsToday(DAY, at(10)).map((each) => each.id)).toEqual(['daily', 'refinamento', 'alinhamento', 'revisão']);
  });

  it('sabe qual reunião está acontecendo, e trata reuniões próximas como um bloco só', () => {
    expect(meetingAt(DAY, at(9, 40))?.id).toBe('daily');
    expect(meetingAt(DAY, at(10))).toBeUndefined();
    expect(meetingAt(DAY, at(11, 30))?.id).toBe('refinamento');
    // 12:02, entre duas reuniões próximas: ainda ocupado, pela que está para começar.
    expect(meetingAt(DAY, at(12, 2))?.id).toBe('alinhamento');
    expect(stretchAt(DAY, at(12, 2))?.end).toEqual(at(12, 30));
    // As livres, as canceladas e as recusadas não tomam o tempo.
    expect(meetingAt(DAY, at(13, 30))).toBeUndefined();
    expect(meetingAt(DAY, at(14, 40))).toBeUndefined();
    expect(nextMeeting(DAY, at(12, 40))?.id).toBe('revisão');
  });
});

describe('o tempo livre', () => {
  it('vai até a próxima reunião, ou até o fim do horário', () => {
    expect(freeNow(DAY, at(10, 10), WORKDAY)).toEqual({ until: at(11), minutes: 50, meeting: DAY[1] });
    expect(freeNow(DAY, at(17, 15), WORKDAY)).toEqual({ until: at(18), minutes: 45 });
  });

  it('não existe durante uma reunião, nem fora do horário', () => {
    expect(freeNow(DAY, at(11, 15), WORKDAY)).toBeNull();
    expect(freeNow(DAY, at(8), WORKDAY)).toBeNull();
    expect(freeNow(DAY, at(19), WORKDAY)).toBeNull();
  });

  it('alimenta o "Por onde começo?" com o calendário quando ele foi lido, e com o horário quando não foi', () => {
    const snapshot = buildSampleSnapshot(at(10, 10));
    const settings = { ...snapshot.settings, workday: WORKDAY };
    expect(freeMinutes({ settings, meetings: { readAt: at(10).toISOString(), items: DAY } }, at(10, 10))).toBe(50);
    expect(freeMinutes({ settings, meetings: { readAt: at(10).toISOString(), items: DAY } }, at(11, 15))).toBeUndefined();
    expect(freeMinutes({ settings }, at(10, 10))).toBe(470);
  });

  it('diz quando olhar de novo: o próximo começo ou fim de um bloco', () => {
    expect(nextChange(DAY, at(10))).toEqual(at(11));
    expect(nextChange(DAY, at(11, 30))).toEqual(at(12, 30));
    expect(nextChange(DAY, at(17, 30))).toEqual(at(9, 30, 26));
    expect(nextChange([], at(10))).toBeUndefined();
  });
});
