import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { FocusSeed } from '@shared/rules/notice';
import type { ReactNode } from 'react';
import type { HarnessApi, Snapshot } from '@shared/api';
import type { CapturedImage, EnvironmentId, Task } from '@shared/domain';
import type { Features } from '@shared/rules/features';
import { t } from '@shared/textos';
import { navigate } from '@/lib/router';

/** The one overlay that can be open at a time, and what it is about. */
export type Overlay =
  /** `pasted` is text that came from the clipboard, to start the request from. */
  | { kind: 'capture'; pasted?: string }
  | { kind: 'search' }
  | { kind: 'attach'; inboxId: string }
  | { kind: 'image'; image: CapturedImage; caption: string }
  /** The stand-in for picking from the screen, where the app cannot see it. */
  | { kind: 'pick-demo' }
  | { kind: 'start'; taskId: string }
  | { kind: 'promote'; taskId: string; environment: EnvironmentId }
  | { kind: 'run'; pipelineId: string; taskId?: string; environment?: EnvironmentId }
  | { kind: 'paste-variables' }
  | { kind: 'teach'; noteId?: string; systemId?: string };

export interface Toast {
  id: number;
  text: string;
}

interface AppState {
  api: HarnessApi;
  snapshot: Snapshot;
  /** What the app can do right now; see `rules/features`. */
  features: Features;
  /** Refreshed every minute, so "há 5 min" does not go stale. */
  now: Date;
  /** `null` shows every system. */
  systemId: string | null;
  setSystemId: (systemId: string | null) => void;
  overlay: Overlay | null;
  open: (overlay: Overlay) => void;
  close: () => void;
  toasts: Toast[];
  notify: (text: string) => void;
  /** The request just picked from the screen, while its corner notice is up. */
  picked: string | null;
  setPicked: (inboxId: string | null) => void;
  /** Where there is no corner window (the prototype), the notice about the task on shows in the page. */
  focusNotice: FocusSeed | null;
  setFocusNotice: (seed: FocusSeed | null) => void;
}

const AppContext = createContext<AppState | null>(null);

const TOAST_MS = 4500;
let toastSequence = 0;

export function AppProvider({ api, children }: { api: HarnessApi; children: ReactNode }): ReactNode {
  const snapshot = useSyncExternalStore(api.subscribe, api.getSnapshot);
  const [now, setNow] = useState(() => new Date());
  const [systemId, setSystemId] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [focusNotice, setFocusNotice] = useState<FocusSeed | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const notify = useCallback((text: string) => {
    const id = ++toastSequence;
    setToasts((current) => [...current, { id, text }]);
    setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), TOAST_MS);
  }, []);

  const close = useCallback(() => setOverlay(null), []);
  const features = snapshot.features;

  const value = useMemo<AppState>(
    () => ({
      api,
      snapshot,
      features,
      now,
      systemId,
      setSystemId,
      overlay,
      open: setOverlay,
      close,
      toasts,
      notify,
      picked,
      setPicked,
      focusNotice,
      setFocusNotice,
    }),
    [api, snapshot, features, now, systemId, overlay, close, toasts, notify, picked, focusNotice],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppState {
  const state = useContext(AppContext);
  if (!state) throw new Error('useApp must be used inside <AppProvider>.');
  return state;
}

/**
 * Starts a task, and it becomes the one the person is on. With the folders
 * connected there is something to choose (repositories, the branch), so a
 * window asks; without them, starting is just saying "I am on it now".
 */
export function useStartTask(): (task: Pick<Task, 'id'>) => void {
  const { api, snapshot, features, open, notify } = useApp();
  return useCallback(
    (task) => {
      if (features.branches) {
        open({ kind: 'start', taskId: task.id });
        return;
      }
      const doing = snapshot.tasks.filter((candidate) => candidate.stage === 'doing').length + 1;
      const limit = snapshot.settings.maxTasksInProgress;
      void api
        .startTask({ taskId: task.id, repositoryIds: [], branch: '' })
        .then(() => api.focusTask(task.id))
        .then(() => notify(doing > limit ? t.start.startedOverLimit(doing, limit) : t.start.startedPlain));
    },
    [api, snapshot.tasks, snapshot.settings.maxTasksInProgress, features.branches, open, notify],
  );
}

/**
 * "Conversar": the app goes to the Conversa, and one opens there. One already
 * open goes on where it was. It is only ever opened by the person.
 */
export function useTalk(): () => void {
  const { api } = useApp();
  return useCallback(() => {
    navigate({ screen: 'conversation' });
    void api.startConversation();
  }, [api]);
}

/** True when a task, pipeline or request belongs to the system being shown. */
export function useSystemFilter(): (systemId: string | undefined) => boolean {
  const { systemId } = useApp();
  return useCallback((candidate) => systemId === null || candidate === systemId, [systemId]);
}

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}
