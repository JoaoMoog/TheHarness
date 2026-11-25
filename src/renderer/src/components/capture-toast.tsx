import { CircleCheck, Clock, Info, LoaderCircle, Sparkles, SquareKanban, TriangleAlert, X } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { NoticeState } from '@shared/desktop';
import { t } from '@/textos';

/**
 * The small notice shown right after a message is picked. It follows the
 * request: kept in the inbox, being read by Automático, filed under a task,
 * or made into one, with how the reading of its code is going. Each stage
 * offers the one click that usually comes next.
 *
 * It takes everything through props, so the same notice serves the page
 * (prototype) and the little window the installed app opens in the corner.
 */
export interface CaptureToastProps {
  state: NoticeState;
  onText?: (text: string) => void;
  onAttach: (taskId: string) => void;
  onKeep: () => void;
  onDiscard: () => void;
  onUndo: () => void;
  onMakeTask?: () => void;
  onChooseSystem?: (systemId: string) => void;
  onOpenTask?: () => void;
}

/** How long the notice waits before leaving on its own. */
export const NOTICE_MS = 8000;
/** How long "undo" stays on offer after the person filed the message. */
export const UNDO_MS = 4000;

const QUIET_BUTTON = 'h-8 rounded-md px-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground';
const MAIN_BUTTON = 'h-8 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary-hover';
const CHOICE_BUTTON =
  'truncate rounded-md border border-border-strong bg-card px-3 py-1.5 text-left text-sm font-medium hover:border-primary hover:bg-accent';

/** One line for what was asked, when the print is all there is. */
function WriteIt({ onText }: { onText: (text: string) => void }): ReactNode {
  const [draft, setDraft] = useState('');
  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (draft.trim()) onText(draft.trim());
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      <label htmlFor="notice-text" className="text-caption font-medium text-muted-foreground">
        {t.pick.writeIt}
      </label>
      <input
        id="notice-text"
        autoComplete="off"
        placeholder={t.pick.writeItPlaceholder}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => draft.trim() && onText(draft.trim())}
        className="h-9 rounded-md border border-input bg-card px-3 text-sm placeholder:text-muted-foreground"
      />
    </form>
  );
}

/** A few choices, one click each: a task to file it under, or the system a task belongs to. */
function Choices({ label, choices, onChoose }: { label: string; choices: ReadonlyArray<{ id: string; name: string }>; onChoose: (id: string) => void }): ReactNode {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1.5">
      <p aria-hidden className="text-caption font-medium text-muted-foreground">
        {label}
      </p>
      {choices.map((choice) => (
        <button key={choice.id} type="button" onClick={() => onChoose(choice.id)} className={CHOICE_BUTTON}>
          {choice.name}
        </button>
      ))}
    </div>
  );
}

/** How the reading of the task's code is going, in one line. */
function Reading({ reading }: { reading: NonNullable<NoticeState['prevalidation']> }): ReactNode {
  const line = {
    queued: { icon: <Clock aria-hidden className="size-4 shrink-0 text-muted-foreground" />, text: t.notice.queued },
    running: { icon: <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin text-primary" />, text: t.notice.reading },
    done: { icon: <Sparkles aria-hidden className="size-4 shrink-0 text-primary" />, text: t.notice.ready(reading.questions, reading.askTo) },
    ended: { icon: <TriangleAlert aria-hidden className="size-4 shrink-0 text-warning" />, text: t.notice.ended },
  }[reading.status];
  return (
    <p className="flex items-center gap-2 text-sm">
      {line.icon}
      {line.text}
    </p>
  );
}

function CloseButton({ onClick }: { onClick: () => void }): ReactNode {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t.common.close}
      className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      <X aria-hidden className="size-4" />
    </button>
  );
}

export function CaptureToast({ state, onText, onAttach, onKeep, onDiscard, onUndo, onMakeTask, onChooseSystem, onOpenTask }: CaptureToastProps): ReactNode {
  const box = 'flex w-[22rem] max-w-full flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-overlay';
  if (state.stage === 'already') {
    return (
      <section aria-label={t.pick.region} className="flex w-[22rem] max-w-full items-start gap-2 rounded-lg border border-border bg-card p-4 shadow-overlay">
        <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
        <p className="min-w-0 flex-1 text-sm font-medium">{state.already}</p>
        <div className="-my-1">
          <CloseButton onClick={onKeep} />
        </div>
      </section>
    );
  }

  const { stage, task } = state;
  // A notice about the task the person is on has its own card (`FocusToast`).
  if (stage === 'focus') return null;
  const heading = {
    saved: { icon: <CircleCheck aria-hidden className="size-4 shrink-0 text-success" />, text: state.needsText ? t.pick.savedPrintOnly : t.pick.saved },
    working: { icon: <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin text-primary" />, text: t.notice.working },
    'not-a-request': { icon: <Info aria-hidden className="size-4 shrink-0 text-muted-foreground" />, text: t.notice.notARequest },
    'follow-up': { icon: <CircleCheck aria-hidden className="size-4 shrink-0 text-success" />, text: t.pending.attached(task?.title ?? '') },
    task: { icon: <CircleCheck aria-hidden className="size-4 shrink-0 text-success" />, text: t.notice.taskMade(task?.title ?? '') },
    card: { icon: <SquareKanban aria-hidden className="size-4 shrink-0 text-primary" />, text: t.notice.cardArrived(task?.title ?? '') },
  }[stage];
  const asksForText = stage === 'saved' && state.needsText && onText;
  const canOpen = (stage === 'task' || stage === 'follow-up' || stage === 'card') && task && onOpenTask;
  // A task (or a card) shows its system, how its code reading goes, and asks for the system when nobody knows it.
  const aboutTask = stage === 'task' || stage === 'card';

  return (
    <section aria-label={t.pick.region} className={box}>
      <header className="flex items-start gap-2">
        <span className="mt-0.5">{heading.icon}</span>
        <div className="min-w-0 flex-1" aria-live="polite">
          <h2 className="font-sans text-sm font-semibold">{heading.text}</h2>
          {aboutTask && task?.system ? <p className="text-caption text-muted-foreground">{task.system}</p> : null}
        </div>
        <div className="-my-1">
          <CloseButton onClick={onKeep} />
        </div>
      </header>

      {state.image ? (
        <img src={state.image.src} alt="" className="max-h-24 w-full rounded-md border border-border object-cover object-left-top" />
      ) : null}
      {state.count !== undefined && state.count > 1 ? <p className="-mt-1 text-caption text-muted-foreground">{t.pick.messages(state.count)}</p> : null}
      {asksForText ? (
        <WriteIt onText={onText} />
      ) : stage === 'task' ? null : stage === 'card' ? (
        state.text ? <p className="line-clamp-2 text-sm">{state.text}</p> : null
      ) : (
        <p className="line-clamp-2 text-sm">
          {state.from ? <span className="font-semibold">{state.from}: </span> : null}
          {state.text}
        </p>
      )}
      {state.why ? <p className="text-caption text-muted-foreground">{state.why}</p> : null}

      {aboutTask ? (
        <>
          {state.prevalidation ? <Reading reading={state.prevalidation} /> : null}
          {state.waiting === 'system' && state.systems && state.systems.length > 0 && onChooseSystem ? (
            <Choices label={t.notice.whichSystem} choices={state.systems} onChoose={onChooseSystem} />
          ) : state.waiting && !state.prevalidation ? (
            <p className="text-caption text-muted-foreground">{t.auto.waiting[state.waiting]}</p>
          ) : null}
        </>
      ) : null}

      {stage === 'saved' && state.tasks.length > 0 ? (
        <Choices label={t.pick.offer} choices={state.tasks.map(({ id, title }) => ({ id, name: title }))} onChoose={onAttach} />
      ) : null}

      {stage === 'working' ? null : (
        <div className="flex items-center justify-between gap-2">
          {stage === 'saved' || stage === 'not-a-request' ? (
            <button type="button" onClick={onDiscard} className={QUIET_BUTTON}>
              {t.pick.discard}
            </button>
          ) : state.canUndo ? (
            <button type="button" onClick={onUndo} className={QUIET_BUTTON}>
              {t.pick.undo}
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-1">
            {stage === 'saved' ? (
              <button type="button" onClick={onKeep} className={QUIET_BUTTON}>
                {t.pick.keep}
              </button>
            ) : null}
            {(stage === 'saved' || stage === 'not-a-request') && onMakeTask && !state.needsText ? (
              <button type="button" onClick={onMakeTask} className={MAIN_BUTTON}>
                {t.notice.makeTask}
              </button>
            ) : null}
            {canOpen ? (
              <button type="button" onClick={onOpenTask} className={MAIN_BUTTON}>
                {t.notice.openTask}
              </button>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
