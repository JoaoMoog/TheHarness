import { Notification } from 'electron';
import { reminderDue } from '@shared/domain/checkin/day-log';
import { focusModeOn } from '@shared/domain/control/focus-mode';
import { t } from '@shared/presentation/textos';
import { data } from '../app/data';

/**
 * O lembrete de registrar o dia: no horário marcado nos Ajustes, um aviso do
 * sistema operacional que abre o check-in em "O que você fez hoje?". Durante
 * uma reunião ele espera, e aparece quando ela acaba. As regras de quando
 * avisar estão em `domain/checkin/day-log`.
 */

/** De quanto em quanto tempo o app confere se deu a hora. */
const CHECK_EVERY_MS = 30_000;

export function watchDayLog(open: () => void): () => void {
  const check = (): void => {
    const snapshot = data().getSnapshot();
    const now = new Date();
    const at = now.getTime();
    // Em reunião ou no modo foco, o lembrete espera: aparece quando acabar.
    const busy = focusModeOn(snapshot, now) || (snapshot.meetings?.items ?? []).some((meeting) => !meeting.cancelled && Date.parse(meeting.start) <= at && at < Date.parse(meeting.end));
    if (!reminderDue(snapshot, now, { busy })) return;
    // Marcado antes de avisar: um aviso por vez, mesmo que o sistema demore a mostrar.
    void data().dayLogReminded();
    // Também fica na caixa de avisos; com "Registrar o dia" silenciado, só lá.
    const day = now.toISOString().slice(0, 10);
    const show = data().recordAlert({ key: `day-log:${day}:${snapshot.dayLog?.snoozedUntil ?? ''}`, group: 'day', title: t.dayLog.notice.title, body: t.dayLog.notice.body, tone: 'info', target: { kind: 'day-log' } });
    if (!show || !Notification.isSupported()) return;
    const notice = new Notification({ title: t.dayLog.notice.title, body: t.dayLog.notice.body });
    notice.on('click', open);
    notice.show();
  };
  const timer = setInterval(check, CHECK_EVERY_MS);
  timer.unref?.();
  // Logo depois de abrir, também: o app aberto depois da hora ainda lembra.
  const first = setTimeout(check, 5_000);
  first.unref?.();
  return () => {
    clearInterval(timer);
    clearTimeout(first);
  };
}
