import { MousePointerClick } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { CapturedImage } from '@shared/domain';
import { tasksToOffer } from '@shared/rules/pending';
import { messagePicture } from '@shared/sample/picture';
import { CaptureToast } from '@/components/capture-toast';
import { Button, Sheet, closeDialogThen, cx } from '@/components/ui';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * Picking a message from the screen. The installed app does it for real, on
 * any window. Where the app cannot see the screen (the browser), the same
 * steps are shown with a made-up conversation, so the flow can be judged.
 */

/** How long the corner notice waits before leaving on its own. */
const NOTICE_MS = 8000;
/** How long "undo" stays on offer after the message was filed. */
const UNDO_MS = 4000;

export function PickButton({ compact = false, className }: { compact?: boolean; className?: string }): ReactNode {
  const { api, snapshot, open } = useApp();
  return (
    <Button
      size={compact ? 'sm' : 'md'}
      icon={<MousePointerClick aria-hidden className="size-4" />}
      title={snapshot.settings.pickShortcut}
      aria-keyshortcuts={snapshot.settings.pickShortcut.replace(/\s/g, '').replace('Ctrl', 'Control')}
      onClick={() => (api.pickFromScreen ? void api.pickFromScreen() : open({ kind: 'pick-demo' }))}
      className={className}
    >
      {t.pick.button}
    </Button>
  );
}

/* ------------------------------------------------------- the corner notice */

/** Shows the notice for the message just picked, and takes it away in time. */
export function PickedNotice(): ReactNode {
  const { picked } = useApp();
  // Keyed by the message: a second pick while the first notice is still up starts from scratch.
  return picked ? <NoticeFor key={picked} inboxId={picked} /> : null;
}

interface Shown {
  id: string;
  text: string;
  from?: string;
  image?: CapturedImage;
}

function NoticeFor({ inboxId }: { inboxId: string }): ReactNode {
  const { api, snapshot, setPicked } = useApp();
  const [attachedTo, setAttachedTo] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  // What was picked, kept while the notice is up even after it left the inbox.
  const shown = useRef<Shown | null>(null);

  const item = snapshot.inbox.find((candidate) => candidate.id === inboxId);
  if (item && !shown.current) {
    shown.current = { id: item.id, text: item.text, from: item.from, image: item.images?.[0] };
  }

  const dismiss = useCallback(() => setPicked(null), [setPicked]);

  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(dismiss, attachedTo === null ? NOTICE_MS : UNDO_MS);
    return () => clearTimeout(timer);
  }, [paused, attachedTo, dismiss]);

  const current = shown.current;
  if (!current) return null;

  return (
    <div
      className="pointer-events-auto"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <CaptureToast
        text={current.text}
        from={current.from}
        image={current.image}
        tasks={tasksToOffer(snapshot, current.from).map((task) => ({ id: task.id, title: task.title }))}
        attachedTo={attachedTo ?? undefined}
        onAttach={(taskId) => {
          const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
          void api.attachRequestToTask(current.id, taskId).then(() => setAttachedTo(task?.title ?? ''));
        }}
        onUndo={() => void api.detachPending(current.id).then(() => setAttachedTo(null))}
        onKeep={dismiss}
        onDiscard={() => void api.discardInboxItem(current.id).then(dismiss)}
      />
    </div>
  );
}

/* --------------------------------------------------------- the simulation */

const DEMO_MESSAGES = [
  { id: 1763992920001, from: 'Carlos Lima', time: '14:02', text: 'Na aprovação em lote, mostra também quantos pedidos falharam.' },
  { id: 1763993400002, from: 'Marina Duarte', time: '14:10', text: 'No extrato em PDF, o total precisa vir em negrito.' },
  { id: 1763993460003, from: 'Marina Duarte', time: '14:11', text: 'E consegue colocar a data de emissão no rodapé?' },
  { id: 1763993700004, from: 'Rafael Nunes', time: '14:15', text: 'Subi a correção da conciliação para develop.' },
] as const;

/** Breaks a sentence into lines that fit the little print. */
function wrap(text: string, width = 52): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= width) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/**
 * A made-up conversation to click on. The ids copy the ones Teams gives its
 * messages (`message-body-…`, `author-…`, `content-…`, `timestamp-…`), the
 * same ones the installed app looks for.
 */
export function PickDemoDialog(): ReactNode {
  const { api, close, setPicked } = useApp();

  async function pick(message: (typeof DEMO_MESSAGES)[number], from: Element): Promise<void> {
    const item = await api.addInboxItem({
      text: message.text,
      from: message.from,
      source: 'teams',
      images: [messagePicture(message.from, message.time, wrap(message.text))],
    });
    closeDialogThen(from, () => setPicked(item.id));
  }

  return (
    <Sheet title={t.pick.demoTitle} onClose={close}>
      <div className="flex flex-col gap-4">
        {window.desktop ? (
          // Inside the installed app the real thing is one screen away, still as a test.
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-surface-2 px-4 py-3">
            <p className="min-w-0 flex-1 basis-64 text-sm text-muted">{t.pick.demoIntroDesktop}</p>
            <Button size="sm" onClick={(event) => closeDialogThen(event.currentTarget, () => navigate({ screen: 'settings' }))}>
              {t.pick.demoOpenTest}
            </Button>
          </div>
        ) : (
          <p className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-muted">{t.pick.demoIntro}</p>
        )}
        <p className="text-sm font-medium">{t.pick.demoHint}</p>
        <ul aria-label={t.pick.demoChat} className="flex flex-col gap-1 rounded-xl border border-line bg-bg p-2">
          {DEMO_MESSAGES.map((message, index) => (
            <li key={message.id}>
              <button
                type="button"
                id={`message-body-${message.id}`}
                data-autofocus={index === 0 ? true : undefined}
                aria-label={`${t.pick.demoPick(message.from)}: ${message.text}`}
                onClick={(event) => void pick(message, event.currentTarget)}
                className={cx(
                  'flex w-full cursor-crosshair flex-col gap-0.5 rounded-lg px-3 py-2 text-left',
                  'hover:bg-accent-soft hover:outline-2 hover:outline-accent',
                )}
              >
                <span className="flex items-baseline gap-2">
                  <span id={`author-${message.id}`} className="text-sm font-semibold">
                    {message.from}
                  </span>
                  <time id={`timestamp-${message.id}`} className="text-[0.8125rem] text-muted">
                    {message.time}
                  </time>
                </span>
                <span id={`content-${message.id}`}>{message.text}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Sheet>
  );
}
