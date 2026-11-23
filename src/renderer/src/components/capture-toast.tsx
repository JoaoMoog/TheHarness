import { CircleCheck, X } from 'lucide-react';
import type { ReactNode } from 'react';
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
  onAttach: (taskId: string) => void;
  onKeep: () => void;
  onDiscard: () => void;
  onUndo: () => void;
}

const QUIET_BUTTON = 'h-8 rounded-lg px-2.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-fg';

export function CaptureToast({
  text,
  from,
  image,
  tasks,
  attachedTo,
  onAttach,
  onKeep,
  onDiscard,
  onUndo,
}: CaptureToastProps): ReactNode {
  return (
    <section
      aria-label={t.pick.region}
      className="flex w-[22rem] max-w-full flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-overlay"
    >
      <header className="flex items-center gap-2">
        <CircleCheck aria-hidden className="size-4 shrink-0 text-ok" />
        <h2 className="min-w-0 flex-1 font-sans text-sm font-semibold">
          {attachedTo ? t.pending.attached(attachedTo) : t.pick.saved}
        </h2>
        <button
          type="button"
          onClick={onKeep}
          aria-label={t.common.close}
          className="grid size-7 shrink-0 place-items-center rounded-lg text-subtle hover:bg-surface-2 hover:text-fg"
        >
          <X aria-hidden className="size-4" />
        </button>
      </header>

      {image ? (
        <img src={image.src} alt="" className="max-h-24 w-full rounded-lg border border-line object-cover object-left-top" />
      ) : null}
      <p className="line-clamp-2 text-sm">
        {from ? <span className="font-semibold">{from}: </span> : null}
        {text}
      </p>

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
              <p aria-hidden className="text-[0.8125rem] font-medium text-muted">
                {t.pick.offer}
              </p>
              {tasks.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onAttach(task.id)}
                  className="truncate rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-left text-sm font-medium hover:border-accent hover:bg-accent-soft"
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
