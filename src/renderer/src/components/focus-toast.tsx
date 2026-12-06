import { CalendarCheck, Compass, Play, RefreshCw, Undo2, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { FocusAnswer, NoticeState } from '@shared/contracts/desktop';
import { t } from '@/textos';

/**
 * O aviso do canto sobre a tarefa atual: a tarefa para a qual a pessoa trocou,
 * a tarefa para voltar depois de uma reunião, ou por onde começar. Nada para
 * digitar: o "onde parei", a Conversa pergunta quando a pessoa a abre.
 */
export interface FocusToastProps {
  state: NoticeState;
  onAnswer: (answer: FocusAnswer) => void;
  onOpenTask: () => void;
  onClose: () => void;
}

const QUIET_BUTTON = 'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground';
const MAIN_BUTTON = 'inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary-hover';

export function FocusToast({ state, onAnswer, onOpenTask, onClose }: FocusToastProps): ReactNode {
  const focus = state.focus;
  if (!focus) return null;
  const box = 'flex w-[22rem] max-w-full flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-overlay';

  const heading = {
    switched: { icon: <Play aria-hidden className="size-4 shrink-0 text-success" />, text: t.focusNotice.switched(focus.task.title) },
    // Só depois de uma reunião: um lembrete da tarefa atual. Nada para clicar: nada parou.
    back: { icon: <CalendarCheck aria-hidden className="size-4 shrink-0 text-primary" />, text: t.focusNotice.meetingOverBack(focus.task.title) },
    suggest: { icon: <Compass aria-hidden className="size-4 shrink-0 text-primary" />, text: focus.afterMeeting ? t.focusNotice.meetingOverSuggest : t.now.suggestTitle },
  }[focus.kind];
  // Depois de uma reunião: o tempo livre agora, e o que chegou enquanto isso.
  const afterMeeting =
    focus.free || focus.held ? (
      <div className="flex flex-col gap-1 text-sm">
        {focus.free ? <p className="text-muted-foreground">{focus.free}</p> : null}
        {focus.held ? <p>{focus.held}</p> : null}
      </div>
    ) : null;

  return (
    <section aria-label={t.now.title} className={box}>
      <header className="flex items-start gap-2">
        <span className="mt-0.5">{heading.icon}</span>
        <h2 className="min-w-0 flex-1 font-sans text-sm font-semibold" aria-live="polite">
          {heading.text}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.common.close}
          className="-my-1 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X aria-hidden className="size-4" />
        </button>
      </header>

      {focus.kind === 'switched' && focus.moved ? (
        <p className="flex items-center gap-2 text-sm">
          <span className="min-w-0 flex-1">{t.focusNotice.moved(focus.moved.cardId, focus.moved.to)}</span>
          <button type="button" className={QUIET_BUTTON} onClick={() => onAnswer({ kind: 'undo-move' })}>
            <Undo2 aria-hidden className="size-4" />
            {t.focusNotice.undo}
          </button>
        </p>
      ) : null}

      {focus.kind === 'back' ? (
        <>
          {focus.note ? <p className="text-sm text-muted-foreground">{t.now.whereStopped(focus.note)}</p> : null}
          {afterMeeting}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={QUIET_BUTTON} onClick={() => onAnswer({ kind: 'another' })}>
              {t.focusNotice.other}
            </button>
          </div>
        </>
      ) : null}

      {focus.kind === 'suggest' ? (
        <>
          {afterMeeting}
          <div>
            <button type="button" onClick={onOpenTask} className="text-left font-semibold hover:underline">
              {focus.task.title}
            </button>
            {focus.why ? <p className="text-sm">{focus.why}</p> : null}
            {focus.firstStep ? <p className="mt-1 text-sm text-muted-foreground">{focus.firstStep}</p> : null}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={QUIET_BUTTON} onClick={() => onAnswer({ kind: 'another' })}>
              <RefreshCw aria-hidden className="size-4" />
              {t.now.another}
            </button>
            <button type="button" className={MAIN_BUTTON} onClick={() => onAnswer({ kind: 'start' })}>
              <Play aria-hidden className="size-4" />
              {t.now.start}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}

/** Um som suave de duas notas, feito na hora: nada para baixar, nada alto. */
export function chime(): void {
  try {
    const context = new AudioContext();
    const gain = context.createGain();
    const start = context.currentTime;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.06, start + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.7);
    gain.connect(context.destination);
    for (const [frequency, at] of [
      [784, 0],
      [1175, 0.14],
    ] as const) {
      const tone = context.createOscillator();
      tone.type = 'sine';
      tone.frequency.value = frequency;
      tone.connect(gain);
      tone.start(start + at);
      tone.stop(start + at + 0.55);
    }
    setTimeout(() => void context.close(), 1200);
  } catch {
    // Sem som aqui: o aviso aparece mesmo assim.
  }
}
