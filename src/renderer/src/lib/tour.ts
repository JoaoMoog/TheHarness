import { useSyncExternalStore } from 'react';
import { HOME, parseHash } from '@shared/contracts/routes';
import { TOUR_VERSION, shouldStartTour } from '@shared/domain/tour/tour';
import { navigate } from '@/lib/router';

/**
 * Se o passeio da primeira vez está aberto, e qual versão dele a pessoa já viu.
 * Guardado no computador: quem pulou ou terminou não vê de novo sozinho.
 */

const STORAGE_KEY = 'maestro-passeio-visto';
const CHANGED = 'maestro-passeio-changed';

let open = false;
/** A versão vista nesta sessão, para quando o armazenamento está bloqueado. */
let sessionSeen: number | null = null;

function seenVersion(): number | null {
  if (sessionSeen !== null) return sessionSeen;
  try {
    const stored = Number(localStorage.getItem(STORAGE_KEY));
    return Number.isInteger(stored) && stored > 0 ? stored : null;
  } catch {
    return null;
  }
}

function changed(): void {
  window.dispatchEvent(new Event(CHANGED));
}

/** Abre o passeio, do começo. */
export function startTour(): void {
  open = true;
  changed();
}

/** Fecha o passeio (pulado ou terminado) e lembra que esta versão já foi vista. */
export function endTour(): void {
  open = false;
  sessionSeen = TOUR_VERSION;
  try {
    localStorage.setItem(STORAGE_KEY, String(TOUR_VERSION));
  } catch {
    // Armazenamento bloqueado: vale só nesta sessão.
  }
  changed();
}

/** Na primeira vez que a pessoa abre o app, o passeio começa sozinho. */
export function startTourIfFirstTime(): void {
  if (open) return;
  if (shouldStartTour({ seenVersion: seenVersion(), automated: navigator.webdriver === true })) startTour();
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
}

export function useTourOpen(): boolean {
  return useSyncExternalStore(subscribe, () => open, () => false);
}

/** "Passeio pelo app": volta à Sala de controle, se preciso, e abre o passeio do começo. */
export function replayTour(): void {
  if (parseHash(window.location.hash).screen === HOME.screen) {
    startTour();
    return;
  }
  navigate(HOME);
  // A Sala precisa estar na tela para o passeio achar as partes dela.
  window.setTimeout(startTour, 150);
}
