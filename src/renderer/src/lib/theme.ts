import { useCallback, useEffect, useState } from 'react';

/**
 * Light, dark, or whatever the computer uses. The choice is written as
 * `data-theme` on the page root, which is all the stylesheet looks at; without
 * any script the page simply follows the system.
 */

export type ThemeChoice = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'harness-theme';

/**
 * A host page may set `data-theme` itself before the app starts. "System"
 * means "go back to what was there", not "remove the attribute".
 */
const initialAttribute =
  document.documentElement.getAttribute('data-theme-source') === 'stored'
    ? null
    : document.documentElement.getAttribute('data-theme');

function isExplicit(value: unknown): value is 'light' | 'dark' {
  return value === 'light' || value === 'dark';
}

export function readThemeChoice(): ThemeChoice {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return isExplicit(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

export function applyThemeChoice(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (isExplicit(choice)) root.setAttribute('data-theme', choice);
  else if (initialAttribute) root.setAttribute('data-theme', initialAttribute);
  else root.removeAttribute('data-theme');
}

function storeThemeChoice(choice: ThemeChoice): void {
  try {
    if (isExplicit(choice)) localStorage.setItem(STORAGE_KEY, choice);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage can be blocked; the theme still applies for this session.
  }
}

export function useThemeChoice(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const [choice, setChoice] = useState<ThemeChoice>(readThemeChoice);

  useEffect(() => {
    applyThemeChoice(choice);
  }, [choice]);

  // Another window of the app may change the choice.
  useEffect(() => {
    const onStorage = (event: StorageEvent): void => {
      if (event.key === STORAGE_KEY) setChoice(readThemeChoice());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const choose = useCallback((next: ThemeChoice) => {
    storeThemeChoice(next);
    setChoice(next);
  }, []);

  return [choice, choose];
}
