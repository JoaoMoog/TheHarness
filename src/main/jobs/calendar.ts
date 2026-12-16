import { net, powerMonitor } from 'electron';
import type { Meeting } from '@shared/domain/model';
import { meetingAt, nextChange, nextMeeting, stretchAt } from '@shared/domain/calendar/calendar';
import { MEETING_HEADS_UP_MINUTES } from '@shared/domain/control/thread';
import { data } from '../app/data';
import { paced } from '../platform/pace';

/**
 * Mantém as reuniões da pessoa em dia, depois que o calendário do Microsoft 365
 * é conectado: ele é lido a cada dez minutos e logo depois que o computador
 * acorda. Só leitura: nada aqui escreve no calendário. As reuniões ficam na
 * memória; o motor diz quando o calendário precisa da pessoa de novo.
 */

const isTest = process.env['HARNESS_TEST'] === '1';
const EVERY_MS = (isTest && Number(process.env['HARNESS_CALENDAR_READ_MS'])) || 10 * 60_000;
/** A primeira leitura, um pouco depois que o app abre: a janela vem antes. */
const FIRST_AFTER_MS = isTest ? 500 : 10_000;

export function keepMeetingsFresh(): () => void {
  let timer: NodeJS.Timeout | null = null;
  let asleep = false;

  const schedule = (ms: number): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void read(), ms);
  };

  async function read(): Promise<void> {
    timer = null;
    // Dormindo: a rede pode não estar lá. Ao acordar, lê de novo.
    if (asleep) return;
    // Sem rede, ou o calendário não está conectado: o motor não lê nada, e a próxima olhada é a de sempre.
    if (net.isOnline()) await data().refreshMeetings().catch(() => undefined);
    schedule(paced(EVERY_MS, 'microsoft365'));
  }

  const sleep = (): void => {
    asleep = true;
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const wake = (): void => {
    asleep = false;
    schedule(3_000);
  };

  powerMonitor.on('suspend', sleep);
  powerMonitor.on('resume', wake);
  powerMonitor.on('unlock-screen', wake);
  schedule(FIRST_AFTER_MS);

  return () => {
    if (timer) clearTimeout(timer);
    powerMonitor.off('suspend', sleep);
    powerMonitor.off('resume', wake);
    powerMonitor.off('unlock-screen', wake);
  };
}

/** Um timer nunca é marcado para mais longe que isto: o relógio do computador pode pular (sono, outro fuso). */
const LOOK_AT_LEAST_EVERY_MS = 30 * 60_000;
/** Quanto tempo o fim de uma reunião espera a pessoa voltar ao computador. */
const WAIT_FOR_PERSON_MS = 3 * 60 * 60_000;

export interface MeetingEvents {
  /** Começou uma sequência de reuniões; `meeting` é a que está acontecendo. */
  started(meeting: Meeting): void;
  /** A sequência acabou. */
  ended(): void;
  /** Uma reunião começa daqui a poucos minutos (uma vez por reunião), fora de outra reunião. */
  soon?(meeting: Meeting): void;
}

/**
 * Diz quando a pessoa entra numa sequência de reuniões e quando sai dela: a
 * cada começo e fim, depois de cada leitura do calendário e ao acordar. Abrir
 * o app no meio de uma reunião conta como entrar.
 */
export function followMeetings(events: MeetingEvents): () => void {
  let timer: NodeJS.Timeout | null = null;
  let inMeeting = false;
  let stopped = false;
  /** As reuniões já lembradas antes de começar, para cada uma lembrar uma vez só. */
  const warned = new Set<string>();
  const HEADS_UP_MS = MEETING_HEADS_UP_MINUTES * 60_000;

  const meetings = (): Meeting[] => {
    const snapshot = data().getSnapshot();
    return snapshot.features.calendar && snapshot.meetings ? snapshot.meetings.items : [];
  };

  function look(): void {
    if (timer) clearTimeout(timer);
    timer = null;
    if (stopped) return;
    const now = new Date();
    const items = meetings();
    const stretch = stretchAt(items, now);
    if (stretch && !inMeeting) {
      inMeeting = true;
      const meeting = meetingAt(items, now);
      if (meeting) events.started(meeting);
    } else if (!stretch && inMeeting) {
      inMeeting = false;
      events.ended();
    }
    const coming = nextMeeting(items, now);
    const until = coming ? Date.parse(coming.start) - now.getTime() : Infinity;
    if (coming && events.soon && !inMeeting && until > 0 && until <= HEADS_UP_MS && !warned.has(coming.id)) {
      warned.add(coming.id);
      events.soon(coming);
    }
    const next = nextChange(items, now);
    let wait = next ? next.getTime() - now.getTime() + 250 : LOOK_AT_LEAST_EVERY_MS;
    // Acorda também na hora de lembrar a próxima reunião.
    if (coming && events.soon && !warned.has(coming.id) && until > HEADS_UP_MS) wait = Math.min(wait, until - HEADS_UP_MS + 250);
    timer = setTimeout(look, Math.min(Math.max(wait, 1000), LOOK_AT_LEAST_EVERY_MS));
  }

  let seen = data().getSnapshot().meetings;
  const unsubscribe = data().subscribe(() => {
    const now = data().getSnapshot().meetings;
    if (now === seen) return;
    seen = now;
    look();
  });
  powerMonitor.on('resume', look);
  look();

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    unsubscribe();
    powerMonitor.off('resume', look);
  };
}

/**
 * Roda `then` quando a pessoa estiver no computador: agora, ou assim que ela
 * o desbloquear ou voltar a usá-lo (uma reunião acaba enquanto ela ainda está
 * na sala de reunião, por exemplo). Desiste depois de algumas horas.
 */
export function whenAtTheComputer(then: () => void): void {
  const here = (): boolean => {
    const state = powerMonitor.getSystemIdleState(60);
    return state === 'active' || state === 'unknown';
  };
  if (isTest || here()) {
    then();
    return;
  }
  const since = Date.now();
  const poll = setInterval(() => {
    if (Date.now() - since > WAIT_FOR_PERSON_MS) {
      clearInterval(poll);
      return;
    }
    if (!here()) return;
    clearInterval(poll);
    then();
  }, 10_000);
}
