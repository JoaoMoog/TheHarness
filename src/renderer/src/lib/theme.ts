import { useCallback, useEffect, useState } from 'react';

/**
 * Claro, escuro ou o que o computador usar. A escolha é escrita como
 * `data-theme` na raiz da página, que é só o que a folha de estilos olha; sem
 * nenhum script, a página simplesmente segue o sistema.
 */

export type ThemeChoice = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'harness-theme';

/**
 * Uma página hospedeira pode definir `data-theme` ela mesma antes de o app
 * começar. "Do computador" quer dizer "voltar ao que estava lá", e não "tirar o
 * atributo".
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

/** Avisa os outros lugares desta mesma janela que usam a escolha (o botão do cabeçalho e Ajustes). */
const CHANGED = 'harness-theme-changed';

/** A escolha desta sessão, para quando o armazenamento está bloqueado. */
let sessionChoice: ThemeChoice | null = null;

function storeThemeChoice(choice: ThemeChoice): void {
  sessionChoice = choice;
  try {
    if (isExplicit(choice)) localStorage.setItem(STORAGE_KEY, choice);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // O armazenamento pode estar bloqueado; o tema ainda vale nesta sessão.
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** Se a página está escura agora: a escolha da pessoa, ou o que a página hospedeira ou o computador dizem. */
export function isDark(choice: ThemeChoice): boolean {
  if (isExplicit(choice)) return choice === 'dark';
  if (initialAttribute === 'dark' || initialAttribute === 'light') return initialAttribute === 'dark';
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function useThemeChoice(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const [choice, setChoice] = useState<ThemeChoice>(() => sessionChoice ?? readThemeChoice());

  useEffect(() => {
    applyThemeChoice(choice);
  }, [choice]);

  // Outra janela do app pode mudar a escolha.
  useEffect(() => {
    const onStorage = (event: StorageEvent): void => {
      if (event.key !== STORAGE_KEY) return;
      sessionChoice = null;
      setChoice(readThemeChoice());
    };
    const onChanged = (): void => setChoice(sessionChoice ?? readThemeChoice());
    window.addEventListener('storage', onStorage);
    window.addEventListener(CHANGED, onChanged);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(CHANGED, onChanged);
    };
  }, []);

  const choose = useCallback((next: ThemeChoice) => {
    setChoice(next);
    storeThemeChoice(next);
  }, []);

  return [choice, choose];
}
