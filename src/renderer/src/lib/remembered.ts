import { useCallback, useEffect, useState } from 'react';

/**
 * Pequenas escolhas da tela que o app lembra entre uma abertura e outra: a aba
 * aberta da tarefa, da tela de Agentes e da coluna da Sala, os blocos
 * recolhidos. Ficam no armazenamento desta janela; se ele estiver bloqueado,
 * valem só até fechar.
 */

const PREFIX = 'maestro-lembrar:';
const CHANGED = 'maestro-lembrar-mudou';

const memory = new Map<string, string>();

export function readRemembered(key: string): string | null {
  try {
    const stored = localStorage.getItem(PREFIX + key);
    if (stored !== null) return stored;
  } catch {
    // Armazenamento bloqueado: vale o que ficou nesta sessão.
  }
  return memory.get(key) ?? null;
}

export function writeRemembered(key: string, value: string | null): void {
  if (value === null) memory.delete(key);
  else memory.set(key, value);
  try {
    if (value === null) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, value);
  } catch {
    // Sem armazenamento, fica só nesta sessão.
  }
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: key }));
}

/** Uma escolha entre opções conhecidas; a guardada que não existe mais volta para a primeira. */
export function useRemembered<T extends string>(key: string, options: readonly T[], fallback: T = options[0]!): [T, (value: T) => void] {
  const read = useCallback((): T => {
    const stored = readRemembered(key);
    return stored !== null && (options as readonly string[]).includes(stored) ? (stored as T) : fallback;
    // As opções mudam de identidade a cada desenho; o conteúdo é o que importa.
  }, [key, fallback, options.join('|')]);
  const [value, setValue] = useState<T>(read);

  useEffect(() => {
    setValue(read());
    const onChange = (event: Event): void => {
      if ((event as CustomEvent<string>).detail === key) setValue(read());
    };
    window.addEventListener(CHANGED, onChange);
    return () => window.removeEventListener(CHANGED, onChange);
  }, [key, read]);

  const change = useCallback((next: T) => writeRemembered(key, next), [key]);
  return [value, change];
}

/** Um liga/desliga lembrado, como um bloco recolhido. */
export function useRememberedFlag(key: string): [boolean, (value: boolean) => void] {
  const [value, change] = useRemembered(key, ['0', '1'] as const, '0');
  return [value === '1', useCallback((next: boolean) => change(next ? '1' : '0'), [change])];
}

/** Um texto livre lembrado, como o sistema escolhido num filtro. */
export function useRememberedText(key: string, fallback = ''): [string, (value: string) => void] {
  const [value, setValue] = useState<string>(() => readRemembered(key) ?? fallback);
  useEffect(() => {
    setValue(readRemembered(key) ?? fallback);
    const onChange = (event: Event): void => {
      if ((event as CustomEvent<string>).detail === key) setValue(readRemembered(key) ?? fallback);
    };
    window.addEventListener(CHANGED, onChange);
    return () => window.removeEventListener(CHANGED, onChange);
  }, [key, fallback]);
  const change = useCallback((next: string) => writeRemembered(key, next === fallback ? null : next), [key, fallback]);
  return [value, change];
}

const FOLD = ['aberto', 'fechado'] as const;

/**
 * Um pedaço da tela que abre e recolhe, lembrado: um painel, um projeto, um
 * repositório. Sem escolha guardada vale `defaultOpen`.
 */
export function useFold(key: string, defaultOpen: boolean): [boolean, (open: boolean) => void] {
  const [value, change] = useRemembered(key, FOLD, defaultOpen ? 'aberto' : 'fechado');
  return [value === 'aberto', useCallback((open: boolean) => change(open ? 'aberto' : 'fechado'), [change])];
}

/** Abre ou recolhe de uma vez vários pedaços lembrados com `useFold`. */
export function setFolds(keys: readonly string[], open: boolean): void {
  for (const key of keys) writeRemembered(key, open ? 'aberto' : 'fechado');
}

/** Esquece de uma vez todas as escolhas que começam com `prefix`, como os tamanhos dos blocos da Sala. */
export function forgetRemembered(prefix: string): void {
  const keys = new Set<string>([...memory.keys()].filter((key) => key.startsWith(prefix)));
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const stored = localStorage.key(index);
      if (stored?.startsWith(PREFIX + prefix)) keys.add(stored.slice(PREFIX.length));
    }
  } catch {
    // Sem armazenamento, só a memória desta sessão.
  }
  for (const key of keys) writeRemembered(key, null);
}
