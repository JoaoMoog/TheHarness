import { BrowserWindow, Notification, dialog, powerSaveBlocker } from 'electron';
import type { Release } from '@shared/domain/model';
import { dayAndTime } from '@shared/presentation/format/dates';
import { RELEASE_HEADS_UP_MS, releaseBeforeQuit, releaseKeepsAwake, waitingReleases } from '@shared/domain/delivery/release';
import { t } from '@shared/presentation/textos';
import { data } from '../app/data';

/**
 * A Subida agendada sobe pelo próprio app, então ele cuida de estar de pé na
 * hora: o computador não dorme perto da hora marcada, um aviso sai um pouco
 * antes, outro quando a hora passou sem o app, e fechar o app pergunta antes.
 */

const EVERY_MS = 60_000;

let blocker: number | null = null;
let timer: ReturnType<typeof setInterval> | undefined;
const warned = new Set<string>();
const missedSaid = new Set<string>();

function say(title: string, body: string, open: () => void): void {
  if (!Notification.isSupported()) return;
  const notification = new Notification({ title, body });
  notification.on('click', open);
  notification.show();
}

function look(open: () => void): void {
  const releases: Release[] = data().getSnapshot().releases ?? [];
  const now = new Date();

  // Perto da hora marcada, o computador não dorme (a tela pode apagar).
  const awake = releaseKeepsAwake(releases, now);
  if (awake && blocker === null) blocker = powerSaveBlocker.start('prevent-app-suspension');
  if (!awake && blocker !== null) {
    powerSaveBlocker.stop(blocker);
    blocker = null;
  }

  for (const release of waitingReleases(releases)) {
    const at = new Date(release.scheduledFor!).getTime();
    if (!warned.has(release.id) && at > now.getTime() && at - now.getTime() <= RELEASE_HEADS_UP_MS) {
      warned.add(release.id);
      say(t.releaseWork.headsUpTitle, t.releaseWork.headsUp(release.name, dayAndTime(release.scheduledFor!, now).toLowerCase()), open);
    }
  }
  for (const release of releases.filter((each) => each.status === 'missed')) {
    if (missedSaid.has(release.id)) continue;
    missedSaid.add(release.id);
    say(t.releaseWork.missedTitle, t.releaseWork.missed, open);
  }
}

/** Começa a cuidar das Subidas agendadas. `open` mostra o app na tela de Subidas. */
export function watchScheduledReleases(open: () => void): void {
  // Uma perdida que já estava assim quando o app abriu também é dita: é justamente quando a pessoa precisa saber.
  look(open);
  data().subscribe(() => look(open));
  timer = setInterval(() => look(open), EVERY_MS);
}

export function stopWatchingReleases(): void {
  if (timer) clearInterval(timer);
  timer = undefined;
  if (blocker !== null) powerSaveBlocker.stop(blocker);
  blocker = null;
}

/** Antes de sair de verdade: verdadeiro quando pode sair. Com uma Subida marcada para as próximas horas, pergunta. */
export function mayQuit(window: BrowserWindow | null): boolean {
  let releases: Release[];
  try {
    releases = data().getSnapshot().releases ?? [];
  } catch {
    return true;
  }
  const now = new Date();
  const pending = releaseBeforeQuit(releases, now);
  if (!pending) return true;
  const options = {
    type: 'warning' as const,
    title: t.releaseWork.quitTitle,
    message: t.releaseWork.quitTitle,
    detail: t.releaseWork.quitMessage(pending.name, dayAndTime(pending.scheduledFor!, now).toLowerCase()),
    buttons: [t.releaseWork.quitStay, t.releaseWork.quitAnyway],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  const choice = window && !window.isDestroyed() ? dialog.showMessageBoxSync(window, options) : dialog.showMessageBoxSync(options);
  return choice === 1;
}
