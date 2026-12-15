import type { Settings } from '../model';

/**
 * Os ajustes do Maestro fora da tela (0.49.0): o atalho da lupa, opcional
 * nos ajustes guardados; ausente, vale o de fábrica.
 */

/** O atalho de fábrica da lupa sobre o texto copiado. */
export const MAGNIFIER_SHORTCUT = 'Ctrl + Alt + M';

/** O atalho da lupa como está agora. */
export function magnifierKeys(settings: Pick<Settings, 'magnifierShortcut'>): string {
  return settings.magnifierShortcut?.trim() || MAGNIFIER_SHORTCUT;
}
