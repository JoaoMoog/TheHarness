import { useCallback, useSyncExternalStore } from 'react';
import { normalizeHidden } from '@shared/domain/settings/functions';
import type { AppFunctionId } from '@shared/domain/settings/functions';
import { MODAL_NEEDS } from '@shared/domain/connections/features';
import { useApp } from '@/lib/app';

/**
 * As funções que a pessoa escondeu (Ajustes › Funções), guardadas neste
 * computador como a "Sala do meu jeito". Vale também para outra janela aberta.
 */

const STORAGE_KEY = 'maestro-funcoes-escondidas';
const CHANGED = 'maestro-funcoes-escondidas-changed';
const NONE: readonly AppFunctionId[] = [];

let current: readonly AppFunctionId[] | undefined;

function read(): readonly AppFunctionId[] {
  if (current) return current;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    current = stored ? normalizeHidden(JSON.parse(stored)) : NONE;
  } catch {
    current = NONE;
  }
  return current;
}

function write(next: readonly AppFunctionId[]): void {
  current = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // O armazenamento pode estar bloqueado; a escolha ainda vale nesta sessão.
  }
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(onChange: () => void): () => void {
  const fromOtherWindow = (event: StorageEvent): void => {
    if (event.key !== STORAGE_KEY) return;
    current = undefined;
    onChange();
  };
  window.addEventListener(CHANGED, onChange);
  window.addEventListener('storage', fromOtherWindow);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener('storage', fromOtherWindow);
  };
}

/** As funções escondidas agora. */
export function useHiddenFunctions(): readonly AppFunctionId[] {
  return useSyncExternalStore(subscribe, read, () => NONE);
}

/** As funções escondidas, e como mudar: `change` recebe a lista de agora e devolve a nova. */
export function useHiddenFunctionsState(): [readonly AppFunctionId[], (change: (hidden: readonly AppFunctionId[]) => readonly AppFunctionId[]) => void] {
  const hidden = useHiddenFunctions();
  const change = useCallback((next: (hidden: readonly AppFunctionId[]) => readonly AppFunctionId[]) => write(next(read())), []);
  return [hidden, change];
}

/** A lista de agora, para levar a outro computador. */
export const currentHiddenFunctions = (): readonly AppFunctionId[] => read();

/** Põe a lista que veio de outro computador (o que não servir sai). */
export function replaceHiddenFunctions(value: unknown): void {
  write(normalizeHidden(value));
}

/**
 * Se um modal que precisa de um recurso (o Plano da semana, o Primeiro dia) pode abrir agora:
 * o recurso está ligado e a pessoa não o escondeu em "O que eu vejo".
 */
export function useModalShown(kind: keyof typeof MODAL_NEEDS): boolean {
  const { features } = useApp();
  const hidden = useHiddenFunctions();
  const fn: AppFunctionId = kind === 'week-plan' ? 'plan' : 'firstDay';
  return features[MODAL_NEEDS[kind]] && !hidden.includes(fn) && (kind !== 'first-day' || !hidden.includes('brain'));
}
