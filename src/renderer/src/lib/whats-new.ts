import { useEffect, useSyncExternalStore } from 'react';
import type { Route } from '@shared/contracts/routes';
import { unseenNews, shouldShowNews } from '@shared/domain/help/whats-new';
import { RELEASE_NOTES } from '@shared/presentation/textos-whats-new';
import type { NewsItem } from '@shared/presentation/textos-whats-new';
import { useApp } from '@/lib/app';

/**
 * Qual versão do Maestro a pessoa já viu nas "Novidades desta versão". Fica
 * guardado neste computador: depois de ver (ou fechar), a janela não volta
 * sozinha até a próxima atualização.
 */

const STORAGE_KEY = 'maestro-novidades-vistas';
/** Quanto esperar antes de abrir, para a tela chegar primeiro e não abrir por cima de outra janela. */
const SETTLE_MS = 1200;

/** A versão vista nesta sessão, para quando o armazenamento está bloqueado. */
let sessionSeen: string | null = null;

export function lastSeenVersion(): string | null {
  if (sessionSeen) return sessionSeen;
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Lembra que a pessoa viu as novidades desta versão. */
export function markNewsSeen(version: string = __APP_VERSION__): void {
  sessionSeen = version;
  try {
    localStorage.setItem(STORAGE_KEY, version);
  } catch {
    // Armazenamento bloqueado: vale só nesta sessão.
  }
}

/** As notas que a pessoa ainda não viu. */
export function unseen(): ReturnType<typeof unseenNews<(typeof RELEASE_NOTES)[number]['items'][number]>> {
  return unseenNews(RELEASE_NOTES, __APP_VERSION__, lastSeenVersion());
}

/**
 * Depois de uma atualização, abre as novidades uma vez, quando não há outra
 * janela aberta (o passeio da primeira vez, um diálogo): espera e tenta de novo.
 */
export function useWhatsNewOnUpdate(): void {
  const { open, overlay } = useApp();
  const busy = overlay !== null;
  useEffect(() => {
    if (busy) return;
    // Quem abre pela primeira vez não tem o que comparar: as notas desta versão ficam vistas, sem modal (0.46.0).
    // As próximas atualizações mostram as novidades normalmente.
    if (lastSeenVersion() === null && navigator.webdriver !== true) {
      markNewsSeen();
      return;
    }
    if (!shouldShowNews({ unseen: unseen().length, automated: navigator.webdriver === true })) return;
    const timer = window.setInterval(() => {
      // Outra janela por cima (o passeio, por exemplo): espera ela fechar.
      if (document.querySelector('[role="dialog"]')) return;
      window.clearInterval(timer);
      open({ kind: 'whats-new' });
    }, SETTLE_MS);
    return () => window.clearInterval(timer);
  }, [busy, open]);
}

/**
 * O passeio curto pelos lugares das novidades: um cartão no canto que leva a
 * cada lugar novo, um por vez. Não escurece a tela: dá para olhar e clicar.
 */
export interface NewsWalkPlace {
  route: Route;
  items: NewsItem[];
}

const WALK_CHANGED = 'maestro-passeio-novidades';
let walk: readonly NewsWalkPlace[] | null = null;

function walkChanged(): void {
  window.dispatchEvent(new Event(WALK_CHANGED));
}

export function startNewsWalk(places: readonly NewsWalkPlace[]): void {
  walk = places.length > 0 ? places : null;
  walkChanged();
}

export function endNewsWalk(): void {
  walk = null;
  walkChanged();
}

function subscribeWalk(onChange: () => void): () => void {
  window.addEventListener(WALK_CHANGED, onChange);
  return () => window.removeEventListener(WALK_CHANGED, onChange);
}

export function useNewsWalk(): readonly NewsWalkPlace[] | null {
  return useSyncExternalStore(subscribeWalk, () => walk, () => null);
}
