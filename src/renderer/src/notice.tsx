import "@fontsource-variable/inter";
import "./styles/app.css";
import {
  StrictMode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { NoticeState } from "@shared/desktop";
import { CaptureToast, NOTICE_MS, UNDO_MS } from "@/components/capture-toast";
import { FocusToast, chime } from "@/components/focus-toast";

/** A notice that asks for a line (where the person stopped) waits longer before leaving. */
const ASKING_MS = 25_000;

/**
 * The page inside the little window the installed app opens in a corner of
 * the screen right after a message is picked. The message is already safe in
 * the inbox; this follows what happens to it and offers the one click that
 * usually comes next, and then leaves.
 *
 * It knows nothing about the rest of the app: it shows what it is told and
 * says what the person chose.
 */

const bridge = window.notice;

function Notice(): ReactNode {
  const [state, setState] = useState<NoticeState | null>(null);
  const [paused, setPaused] = useState(false);
  /** The person filed it with a click: "undo" stays on offer only a short while. */
  const [filed, setFiled] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stop = bridge?.onShow((next) => {
      setState(next);
      if (!next) {
        setPaused(false);
        setFiled(false);
      }
    });
    bridge?.ready();
    return stop;
  }, []);

  // It leaves on its own, unless the person is on it, or the app is still reading the request.
  // Each new stage (and the end of the reading of the code) gets its own time on show.
  const id = state?.id;
  const moment = state
    ? `${state.stage}:${state.prevalidation?.status ?? ""}`
    : "";
  const working = state?.stage === "working";
  const quick = filed && state?.stage === "follow-up";
  const asking =
    state?.focus?.kind === "stopped" ||
    (state?.focus?.kind === "switched" && state.focus.left !== undefined);
  useEffect(() => {
    if (id === undefined || paused || working) return;
    const timer = setTimeout(
      () => bridge?.keep(),
      quick ? UNDO_MS : asking ? ASKING_MS : NOTICE_MS,
    );
    return () => clearTimeout(timer);
  }, [id, moment, paused, working, quick, asking]);

  // A soft sound when a new notice shows up, if the person wants one.
  const sound = state?.sound === true;
  useEffect(() => {
    if (id !== undefined && sound) chime();
  }, [id, sound]);

  // The window is made to fit what is shown.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const report = (): void =>
      bridge?.resize(Math.ceil(element.getBoundingClientRect().height));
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
      {/* One notice at a time: about the task the person is on, or about a message just picked. */}
      {state.stage === "focus" ? (
        <FocusToast
          key={state.id}
          state={state}
          onAnswer={(answer) => bridge?.focus(answer)}
          onOpenTask={() => bridge?.openTask()}
          onClose={() => bridge?.keep()}
        />
      ) : (
        <CaptureToast
          key={state.id}
          state={state}
          onText={(text) => bridge?.setText(text)}
          onAttach={(taskId) => {
            setFiled(true);
            bridge?.attach(taskId);
          }}
          onUndo={() => {
            setFiled(false);
            bridge?.undo();
          }}
          onKeep={() => bridge?.keep()}
          onDiscard={() => bridge?.discard()}
          onMakeTask={() => bridge?.makeTask()}
          onChooseSystem={(systemId) => bridge?.chooseSystem(systemId)}
          onOpenTask={() => bridge?.openTask()}
        />
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Notice />
  </StrictMode>,
);
