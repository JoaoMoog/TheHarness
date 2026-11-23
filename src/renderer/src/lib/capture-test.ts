import { useSyncExternalStore } from 'react';
import type { CaptureStatus, CaptureTestResult } from '@shared/desktop';

/**
 * The capture test: asking the desktop app to pick something from the screen
 * and keeping what came back. The answer can arrive while any screen is
 * showing (the shortcut works from other programs), so it is kept here, not
 * in the screen that displays it.
 */

export interface CaptureTestState {
  /** `null` until the desktop app answered; stays `null` in a browser. */
  status: CaptureStatus | null;
  running: boolean;
  result: CaptureTestResult | null;
  /** True when the last pick was given up on. */
  cancelled: boolean;
}

let state: CaptureTestState = { status: null, running: false, result: null, cancelled: false };
const listeners = new Set<() => void>();

function set(patch: Partial<CaptureTestState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

let wired = false;

/** Starts listening for captures. `onResult` runs when one arrives, so the app can show it. */
export function wireCaptureTest(onResult: () => void): void {
  const capture = window.desktop?.capture;
  if (!capture || wired) return;
  wired = true;
  const refresh = (): void => void capture.status().then((status) => set({ status }));
  refresh();
  capture.onResult((result) => {
    set(result ? { running: false, result, cancelled: false } : { running: false, cancelled: true });
    if (result) {
      // The reader may have failed, or recovered, during this capture.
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
