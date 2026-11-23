import type { HarnessApi, Snapshot } from '@shared/api';
import { DATA_METHODS } from '@shared/desktop';
import type { DataBridge, DataMethod, Pictured } from '@shared/desktop';

/**
 * The screens' side of the bridge to the desktop app: the same contract as
 * always, answered by the engine that lives next to the data file.
 *
 * Every answer brings the picture of the app as it was right after the
 * request, and the picture is put in place before the answer is handed over.
 * So when a screen hears "done", what it shows already includes it.
 */
export async function createDesktopApi(bridge: DataBridge): Promise<HarnessApi> {
  let { snapshot, revision } = await bridge.load();
  const listeners = new Set<() => void>();

  function take(picture: Pictured): void {
    // Pictures can arrive out of order (an answer and a notice of the same change); only a later one counts.
    if (picture.revision <= revision) return;
    revision = picture.revision;
    snapshot = picture.snapshot;
    for (const listener of listeners) listener();
  }

  bridge.onChanged(take);

  const ask =
    (method: DataMethod) =>
    async (...args: unknown[]): Promise<unknown> => {
      const reply = await bridge.call(method, args);
      take(reply);
      return reply.result;
    };

  const methods = Object.fromEntries(
    // Picking from the screen is only offered once the app can file what it picks.
    DATA_METHODS.filter((method) => method !== 'pickFromScreen').map((method) => [method, ask(method)]),
  ) as unknown as Omit<HarnessApi, 'getSnapshot' | 'subscribe' | 'pickFromScreen'>;

  return {
    ...methods,
    getSnapshot: (): Snapshot => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
