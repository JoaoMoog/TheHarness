import { CircleCheck, Info, X } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { CapturedImage } from '@shared/domain';
import { t } from '@/textos';

/**
 * The small notice shown right after a message is picked from the screen.
 * The message is already safe in the inbox; this only offers the one-click
 * step that usually follows: filing it under a task in hand.
 *
 * It takes everything through props, so the same notice serves the page
 * (prototype) and the little window the installed app opens in the corner.
 */
export interface CaptureToastProps {
  text: string;
  from?: string;
  image?: CapturedImage;
  /** Tasks to offer, most likely first. */
  tasks: ReadonlyArray<{ id: string; title: string }>;
  /** Set once the message was filed under a task: its title. */
  attachedTo?: string;
  /** True when the text could not be read: the notice asks for one line instead of showing it. */
  needsText?: boolean;
  /** How many messages the request was made of, when more than one. */
  count?: number;
  /** Set when everything picked had been filed before: where it is. Nothing else is shown. */
  already?: string;
  onText?: (text: string) => void;
  onAttach: (taskId: string) => void;
  onKeep: () => void;
  onDiscard: () => void;
  onUndo: () => void;
}

/** How long the notice waits before leaving on its own. */
export const NOTICE_MS = 8000;
/** How long "undo" stays on offer after the message was filed. */
export const UNDO_MS = 4000;

const QUIET_BUTTON = 'h-8 rounded-md px-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground';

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

export function CaptureToast({
  text,
  from,
  image,
  tasks,
  attachedTo,
  needsText = false,
  count,
  already,
  onText,
  onAttach,
  onKeep,
  onDiscard,
  onUndo,
}: CaptureToastProps): ReactNode {
  if (already !== undefined) {
    return (
      <section aria-label={t.pick.region} className="flex w-[22rem] max-w-full items-start gap-2 rounded-lg border border-border bg-card p-4 shadow-overlay">
        <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
        <p className="min-w-0 flex-1 text-sm font-medium">{already}</p>
        <button
          type="button"
          onClick={onKeep}
          aria-label={t.common.close}
          className="-my-1 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X aria-hidden className="size-4" />
        </button>
      </section>
    );
  }
  return (
    <section
      aria-label={t.pick.region}
      className="flex w-[22rem] max-w-full flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-overlay"
    >
      <header className="flex items-center gap-2">
        <CircleCheck aria-hidden className="size-4 shrink-0 text-success" />
        <h2 className="min-w-0 flex-1 font-sans text-sm font-semibold">
          {attachedTo ? t.pending.attached(attachedTo) : needsText ? t.pick.savedPrintOnly : t.pick.saved}
        </h2>
        <button
          type="button"
          onClick={onKeep}
          aria-label={t.common.close}
          className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X aria-hidden className="size-4" />
        </button>
      </header>

      {image ? (
        <img src={image.src} alt="" className="max-h-24 w-full rounded-md border border-border object-cover object-left-top" />
      ) : null}
      {count !== undefined && count > 1 ? <p className="-mt-1 text-caption text-muted-foreground">{t.pick.messages(count)}</p> : null}
      {needsText && onText && !attachedTo ? (
        <WriteIt onText={onText} />
      ) : (
        <p className="line-clamp-2 text-sm">
          {from ? <span className="font-semibold">{from}: </span> : null}
          {text}
        </p>
      )}

      {attachedTo ? (
        <div className="flex justify-end">
          <button type="button" onClick={onUndo} className={QUIET_BUTTON}>
            {t.pick.undo}
          </button>
        </div>
      ) : (
        <>
          {tasks.length > 0 ? (
            <div role="group" aria-label={t.pick.offer} className="flex flex-col gap-1.5">
              <p aria-hidden className="text-caption font-medium text-muted-foreground">
                {t.pick.offer}
              </p>
              {tasks.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onAttach(task.id)}
                  className="truncate rounded-md border border-border-strong bg-card px-3 py-1.5 text-left text-sm font-medium hover:border-primary hover:bg-accent"
                >
                  {task.title}
                </button>
              ))}
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={onDiscard} className={QUIET_BUTTON}>
              {t.pick.discard}
            </button>
            <button type="button" onClick={onKeep} className={QUIET_BUTTON}>
              {t.pick.keep}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
