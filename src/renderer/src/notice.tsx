import "@fontsource-variable/geist";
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
import type { NoticeState } from "@shared/contracts/desktop";
import { CaptureToast, NOTICE_MS, UNDO_MS } from "@/components/capture-toast";
import { FocusToast, chime } from "@/components/focus-toast";

/**
 * A página dentro da janelinha que o app instalado abre num canto da tela logo
 * depois que uma mensagem é pega. A mensagem já está a salvo na Caixa de
 * entrada; esta página acompanha o que acontece com ela, oferece o clique que
 * costuma vir em seguida e depois vai embora.
 *
 * Ela não sabe nada do resto do app: mostra o que mandam mostrar e diz o que a
 * pessoa escolheu.
 */

const bridge = window.notice;

function Notice(): ReactNode {
  const [state, setState] = useState<NoticeState | null>(null);
  const [paused, setPaused] = useState(false);
  /** A pessoa fez virar pendência com um clique: o "Desfazer" fica disponível só por pouco tempo. */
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

  // Ele some sozinho, a não ser que a pessoa esteja em cima dele ou que o app ainda esteja lendo o pedido.
  // Cada etapa nova (e o fim da leitura do código) ganha o seu próprio tempo na tela.
  const id = state?.id;
  const moment = state
    ? `${state.stage}:${state.prevalidation?.status ?? ""}`
    : "";
  const working = state?.stage === "working";
  const quick = filed && state?.stage === "follow-up";
  useEffect(() => {
    if (id === undefined || paused || working) return;
    const timer = setTimeout(
      () => bridge?.keep(),
      quick ? UNDO_MS : NOTICE_MS,
    );
    return () => clearTimeout(timer);
  }, [id, moment, paused, working, quick]);

  // Um som suave quando um aviso novo aparece, se a pessoa quiser.
  const sound = state?.sound === true;
  useEffect(() => {
    if (id !== undefined && sound) chime();
  }, [id, sound]);

  // A janela fica do tamanho do que é mostrado.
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
      {/* Um aviso por vez: sobre a tarefa atual ou sobre uma mensagem que acabou de ser pega. */}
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
