import { CirclePause, CirclePlay, Compass, Play, RefreshCw, Undo2, X } from 'lucide-react';
import { useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { FocusAnswer, NoticeState } from '@shared/desktop';
import { t } from '@/textos';

/**
 * The corner notice about the task the person is on: the one they switched
 * to (and where they stopped on the one they left), the one paused, the one
 * to go back to, or where to start. One line to type at most; Enter keeps it.
 */
export interface FocusToastProps {
  state: NoticeState;
  onAnswer: (answer: FocusAnswer) => void;
  onOpenTask: () => void;
  onClose: () => void;
}

const QUIET_BUTTON = 'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground';
const MAIN_BUTTON = 'inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary-hover';

/** One line: where the person stopped. Enter keeps it; Esc closes the notice. */
function WhereStopped({ question, note, onSave, onClose }: { question: string; note?: string; onSave: (note: string) => void; onClose: () => void }): ReactNode {
  const [draft, setDraft] = useState(note ?? '');
  const id = useId();
  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (draft.trim()) onSave(draft.trim());
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {question}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          autoComplete="off"
          placeholder={t.now.stoppedPlaceholder}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') onClose();
          }}
          className="h-9 min-w-0 flex-1 rounded-md border border-input bg-card px-3 text-sm placeholder:text-muted-foreground"
        />
        <button type="submit" className={MAIN_BUTTON}>
          {t.focusNotice.save}
        </button>
      </div>
      <p className="text-caption text-muted-foreground">{t.focusNotice.keys}</p>
    </form>
  );
}

export function FocusToast({ state, onAnswer, onOpenTask, onClose }: FocusToastProps): ReactNode {
  const focus = state.focus;
  if (!focus) return null;
  const save = (note: string): void => onAnswer({ kind: 'stopped', note });
  const box = 'flex w-[22rem] max-w-full flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-overlay';

  const heading = {
    switched: { icon: <Play aria-hidden className="size-4 shrink-0 text-success" />, text: t.focusNotice.switched(focus.task.title) },
    stopped: {
      icon: <CirclePause aria-hidden className="size-4 shrink-0 text-muted-foreground" />,
      text: focus.stoppedFor === 'meeting' ? t.focusNotice.meetingTitle(focus.task.title) : t.focusNotice.stoppedTitle(focus.task.title),
    },
    back: {
      icon: <CirclePlay aria-hidden className="size-4 shrink-0 text-primary" />,
      text: focus.afterMeeting ? t.focusNotice.meetingOverBack(focus.task.title) : t.focusNotice.backTitle(focus.task.title),
    },
    suggest: { icon: <Compass aria-hidden className="size-4 shrink-0 text-primary" />, text: focus.afterMeeting ? t.focusNotice.meetingOverSuggest : t.now.suggestTitle },
  }[focus.kind];
  // After a meeting: the time free now, and what arrived meanwhile.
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
      {focus.kind === 'switched' && focus.left ? (
        <WhereStopped key={focus.left.id} question={t.focusNotice.leftQuestion(focus.left.title)} note={focus.left.note} onSave={save} onClose={onClose} />
      ) : null}

      {focus.kind === 'stopped' && focus.meeting ? <p className="text-sm text-muted-foreground">{t.focusNotice.meetingStarted(focus.meeting)}</p> : null}
      {focus.kind === 'stopped' ? <WhereStopped key={focus.task.id} question={t.focusNotice.stoppedQuestion} note={focus.note} onSave={save} onClose={onClose} /> : null}

      {focus.kind === 'back' ? (
        <>
          {focus.note ? <p className="text-sm text-muted-foreground">{t.now.whereStopped(focus.note)}</p> : null}
          {afterMeeting}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={QUIET_BUTTON} onClick={() => onAnswer({ kind: 'another' })}>
              {t.focusNotice.other}
            </button>
            <button type="button" className={MAIN_BUTTON} onClick={() => onAnswer({ kind: 'resume' })}>
              <CirclePlay aria-hidden className="size-4" />
              {t.focusNotice.back}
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

/** A soft two-note sound, made on the spot: nothing to download, nothing loud. */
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
    // No sound here: the notice still shows.
  }
}
