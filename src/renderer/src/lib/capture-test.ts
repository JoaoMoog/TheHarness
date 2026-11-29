import { useSyncExternalStore } from 'react';
import type { CaptureStatus, CaptureTestResult } from '@shared/desktop';

/**
 * O Teste de captura: pedir ao app de computador que pegue algo da tela e
 * guardar o que voltou. A resposta pode chegar com qualquer tela aberta (o
 * atalho funciona a partir de outros programas), por isso ela fica guardada
 * aqui, e não na tela que a mostra.
 */

export interface CaptureTestState {
  /** `null` até o app de computador responder; continua `null` no navegador. */
  status: CaptureStatus | null;
  running: boolean;
  result: CaptureTestResult | null;
  /** Verdadeiro quando a pessoa desistiu da última vez que foi pegar algo. */
  cancelled: boolean;
}

let state: CaptureTestState = { status: null, running: false, result: null, cancelled: false };
const listeners = new Set<() => void>();

function set(patch: Partial<CaptureTestState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

let wired = false;

/** Começa a esperar capturas. `onResult` roda quando chega uma, para o app poder mostrá-la. */
export function wireCaptureTest(onResult: () => void): void {
  const capture = window.desktop?.capture;
  if (!capture || wired) return;
  wired = true;
  const refresh = (): void => void capture.status().then((status) => set({ status }));
  refresh();
  capture.onResult((result) => {
    set(result ? { running: false, result, cancelled: false } : { running: false, cancelled: true });
    if (result) {
      // O leitor pode ter falhado, ou voltado a funcionar, durante esta captura.
      refresh();
      onResult();
    }
  });
}

export function startCaptureTest(): void {
  const capture = window.desktop?.capture;
  if (!capture || state.running) return;
  set({ running: true, cancelled: false });
  void capture.start();
}

export function openCaptureFolder(): void {
  void window.desktop?.capture.openFolder();
}

export function useCaptureTest(): CaptureTestState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}
