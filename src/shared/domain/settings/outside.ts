import type { Settings } from '../model';

/**
 * Os ajustes do Maestro fora da tela (0.49.0): o atalho da lupa e o bom dia
 * falado. Os dois são opcionais nos ajustes guardados; ausentes, valem os de
 * fábrica.
 */

/** O atalho de fábrica da lupa sobre o texto copiado. */
export const MAGNIFIER_SHORTCUT = 'Ctrl + Alt + M';

/** O atalho da lupa como está agora. */
export function magnifierKeys(settings: Pick<Settings, 'magnifierShortcut'>): string {
  return settings.magnifierShortcut?.trim() || MAGNIFIER_SHORTCUT;
}

/** O bom dia falado: ligado, a não ser que a pessoa desligue. */
export function morningVoiceOn(settings: Pick<Settings, 'morningVoice'>): boolean {
  return settings.morningVoice !== false;
}
