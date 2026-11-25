import '@fontsource-variable/inter';
import './styles/app.css';
import { StrictMode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { NoticeState } from '@shared/desktop';
import { CaptureToast, NOTICE_MS, UNDO_MS } from '@/components/capture-toast';

/**
 * The page inside the little window the installed app opens in a corner of
 * the screen right after a message is picked. The message is already safe in
 * the inbox; this offers the one click that usually follows, and then leaves.
 *
 * It knows nothing about the rest of the app: it shows what it is told and
 * says what the person chose.
 */

const bridge = window.notice;

function Notice(): ReactNode {
  const [state, setState] = useState<NoticeState | null>(null);
  const [paused, setPaused] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stop = bridge?.onShow((next) => {
      setState(next);
      if (!next) setPaused(false);
    });
    bridge?.ready();
    return stop;
  }, []);

  // It leaves on its own, unless the person is on it. After filing, "undo" stays for a shorter while.
  const id = state?.id;
  const filed = Boolean(state?.attachedTo);
  useEffect(() => {
    if (id === undefined || paused) return;
    const timer = setTimeout(() => bridge?.keep(), filed ? UNDO_MS : NOTICE_MS);
    return () => clearTimeout(timer);
  }, [id, filed, paused]);

  // The window is made to fit what is shown.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const report = (): void => bridge?.resize(Math.ceil(element.getBoundingClientRect().height));
    report();
    const observer = new ResizeObserver(report);
    observer.observe(element);
    return () => observer.disconnect();
  }, [id]);

  if (!state) return null;

  return (
    <div
      ref={box}
      className="notice-box"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <CaptureToast
        key={state.id}
        text={state.text}
        from={state.from}
        image={state.image}
        tasks={state.tasks}
        attachedTo={state.attachedTo}
        needsText={state.needsText}
        count={state.count}
        already={state.already}
        onText={(text) => bridge?.setText(text)}
        onAttach={(taskId) => bridge?.attach(taskId)}
        onUndo={() => bridge?.undo()}
        onKeep={() => bridge?.keep()}
        onDiscard={() => bridge?.discard()}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Notice />
  </StrictMode>,
);
