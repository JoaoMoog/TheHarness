import { useCallback, useSyncExternalStore } from 'react';
import { APP_FUNCTIONS, blockOnlyFunction, screenFunctionOfBlock } from '@shared/domain/settings/functions';
import type { AppFunctionId } from '@shared/domain/settings/functions';
import { markUsed, normalizeUsage } from '@shared/domain/settings/cleanup';
import type { FunctionUsage } from '@shared/domain/settings/cleanup';
import type { RoomBlockId } from '@shared/domain/control/layout';
import type { ScreenId } from '@shared/contracts/routes';
import { toLocalDateString } from '@shared/kernel/time';

/**
 * O uso de cada função, para a limpeza sugerida (0.47.0): o último dia em que
 * a pessoa abriu a tela, clicou no bloco da Sala ou abriu o modal. Só o dia,
 * nunca o quê; fica neste computador e não vai junto para outro.
 */

const STORAGE_KEY = 'maestro-uso-funcoes';
const CHANGED = 'maestro-uso-funcoes-mudou';

let current: FunctionUsage | undefined;

const today = (): string => toLocalDateString(new Date());

function read(): FunctionUsage {
  if (current) return current;
  let stored: unknown;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    stored = raw ? JSON.parse(raw) : undefined;
  } catch {
    stored = undefined;
  }
  current = normalizeUsage(stored, today());
  // A primeira leitura começa a contar hoje: nada é sugerido antes de 14 dias de uso de verdade.
  if (stored === undefined) save(current);
  return current;
}

function save(next: FunctionUsage): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Sem armazenamento, vale só nesta sessão.
  }
}

function write(next: FunctionUsage): void {
  if (next === current) return;
  current = next;
  save(next);
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
}

/** A função foi usada agora. */
export function markFunctionUsed(id: AppFunctionId | undefined): void {
  if (!id) return;
  write(markUsed(read(), id, today()));
}

/** Uma tela aberta conta como uso da função dela (Custos, Cérebro, Qualidade, Ambientes). */
export function markScreenUsed(screen: ScreenId): void {
  for (const fn of APP_FUNCTIONS) if (fn.screens.includes(screen)) markFunctionUsed(fn.id);
}

/** Um clique num bloco da Sala conta como uso da função dele. */
export function markBlockUsed(block: RoomBlockId): void {
  markFunctionUsed(blockOnlyFunction(block) ?? screenFunctionOfBlock(block));
}

/** O uso guardado, e como mudar (a resposta a uma sugestão). */
export function useFunctionUsage(): [FunctionUsage, (change: (usage: FunctionUsage) => FunctionUsage) => void] {
  const usage = useSyncExternalStore(subscribe, read, read);
  const change = useCallback((next: (usage: FunctionUsage) => FunctionUsage) => write(next(read())), []);
  return [usage, change];
}
