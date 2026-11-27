import { AudioLines, MessagesSquare, NotebookPen, StickyNote, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, FormEvent, KeyboardEvent, ReactNode, RefObject } from 'react';
import type { InboxSource } from '@shared/domain';
import { parsePastedRequest } from '@shared/rules/request';
import { Button, Field, TextArea, closeDialogThen, cx, intentOf, submitWith } from '@/components/kit';
import { PickButton } from '@/components/pick';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * Jotting down a request: the one thing that has to be effortless, because it
 * happens in the middle of something else. Only the text: pasting a message
 * copied from a chat says who asked, and the AI (or the person, on the task)
 * fills in the rest. "Virar tarefa" makes the task right away.
 *
 * The same form appears in two shapes: one quiet box at the top of a screen
 * (`QuickCapture`) and the "Anotar pedido" window (`CaptureFields`).
 */

export const SOURCE_ICON: Record<InboxSource, LucideIcon> = {
  teams: MessagesSquare,
  meeting: Users,
  other: StickyNote,
  conversation: AudioLines,
};

/** What the "Virar tarefa" button means when it submits the form. */
const THEN_CONVERT = 'convert';

interface Capture {
  text: string;
  /** Whose message was recognised in what was pasted, if any. */
  recognized: string | undefined;
  field: RefObject<HTMLTextAreaElement>;
  setText: (text: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

function useCapture(pasted?: string): Capture {
  const { api, systemId, notify, setPicked } = useApp();
  const start = useMemo(() => (pasted ? parsePastedRequest(pasted) : undefined), [pasted]);

  const [text, setText] = useState(start?.text ?? '');
  // Who asked and where it came from are known only from a pasted message; nobody is asked to type them.
  const [from, setFrom] = useState(start?.from ?? '');
  const [source, setSource] = useState<InboxSource>(start?.source ?? 'other');
  const [recognized, setRecognized] = useState(start?.from);

  const field = useRef<HTMLTextAreaElement>(null);
  const saving = useRef(false);

  // Text that arrived with the window is there to be added to, not replaced.
  useEffect(() => {
    const element = field.current;
    if (element && start) element.setSelectionRange(element.value.length, element.value.length);
  }, [start]);

  /** Enter saves, as in a chat; Shift+Enter starts a new line. */
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault();
    // While an input method is still composing a word, Enter belongs to it.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.currentTarget.form?.requestSubmit();
  }

  /** A message copied from a chat is tidied up; anything else is pasted as usual. */
  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>): void {
    const target = event.currentTarget;
    const replacesEverything = target.selectionStart === 0 && target.selectionEnd === target.value.length;
    if (!replacesEverything) return;
    const parsed = parsePastedRequest(event.clipboardData.getData('text/plain'));
    if (!parsed.from) return;

    event.preventDefault();
    setText(parsed.text);
    setFrom(parsed.from);
    setSource(parsed.source ?? 'other');
    setRecognized(parsed.from);
  }

  function clear(): void {
    setText('');
    setFrom('');
    setSource('other');
    setRecognized(undefined);
  }

  async function save(form: HTMLFormElement, thenConvert: boolean): Promise<void> {
    const request = text.trim();
    if (!request) {
      field.current?.focus();
      return;
    }
    if (saving.current) return;
    saving.current = true;
    try {
      // The system chosen at the top of the app, if one is: the AI or the person can change it on the task.
      const item = await api.addInboxItem({ text: request, from: from.trim() || undefined, source, systemId: systemId ?? undefined });
      clear();
      if (thenConvert) {
        // The task is made right away; the notice follows it and offers to open it.
        closeDialogThen(form, () => {
          setPicked(item.id);
          void api.makeTask(item.id);
        });
        return;
      }
      // With Automático on, the notice follows the request as it becomes a task; otherwise it says it is kept.
      if (api.getSnapshot().settings.automatic) setPicked(item.id);
      else notify(t.capture.saved);
      // In its own window the form goes away; on a screen it stays, ready for the next one.
      closeDialogThen(form, () => field.current?.focus());
    } finally {
      saving.current = false;
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void save(event.currentTarget, intentOf(event) === THEN_CONVERT);
  }

  return {
    text,
    recognized,
    field,
    // Once the text is gone, so is the reason for saying whose it was.
    setText: (value) => {
      setText(value);
      if (!value) {
        setRecognized(undefined);
        setFrom('');
        setSource('other');
      }
    },
    onKeyDown,
    onPaste,
    onSubmit,
  };
}

function RecognizedNote({ capture, className }: { capture: Capture; className?: string }): ReactNode {
  // Always on the page, so the announcement is heard when the words arrive.
  return (
    <p aria-live="polite" className={cx('text-caption text-muted-foreground', className)}>
      {capture.recognized ? t.capture.recognized(capture.recognized) : null}
    </p>
  );
}

/** The quiet box at the top of a screen: type or paste, press Enter, carry on. */
export function QuickCapture(): ReactNode {
  const capture = useCapture();
  const formId = useId();
  const textId = useId();

  return (
    <form
      id={formId}
      onSubmit={capture.onSubmit}
      className={cx(
        'rounded-lg border border-border bg-card shadow-xs',
        'has-[textarea:focus-visible]:border-primary has-[textarea:focus-visible]:outline-2',
        'has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-primary',
      )}
    >
      <div className="flex items-center justify-between gap-3 px-4 pt-3.5">
        <label htmlFor={textId} className="inline-flex items-center gap-2 text-sm font-semibold">
          <NotebookPen aria-hidden className="size-4 text-primary" />
          {t.capture.title}
        </label>
        <span className="flex items-center gap-3">
          <span className="text-caption text-muted-foreground max-lg:hidden">{t.capture.keys}</span>
          <PickButton compact className="lg:hidden" />
        </span>
      </div>

      <textarea
        id={textId}
        ref={capture.field}
        required
        rows={2}
        placeholder={t.capture.textPlaceholder}
        value={capture.text}
        onChange={(event) => capture.setText(event.target.value)}
        onKeyDown={capture.onKeyDown}
        onPaste={capture.onPaste}
        // Grows with the text where the browser can; elsewhere it stays two lines and scrolls.
        className={cx(
          'block w-full resize-none bg-transparent px-4 pt-2 pb-2.5 text-[1.0625rem] leading-normal',
          'field-sizing-content max-h-[calc(10lh+1.125rem)] min-h-[calc(2lh+1.125rem)]',
          'placeholder:text-muted-foreground focus-visible:outline-none',
        )}
      />

      <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2.5">
        <RecognizedNote capture={capture} className="min-w-0 flex-1 px-1" />
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => submitWith(formId, THEN_CONVERT)}>
            {t.capture.saveAndConvert}
          </Button>
          <Button size="sm" variant="primary" type="submit">
            {t.capture.save}
          </Button>
        </span>
      </div>
    </form>
  );
}

/** The same form with room to breathe, for the "Anotar pedido" window. */
export function CaptureFields({ formId, pasted }: { formId: string; pasted?: string }): ReactNode {
  const { snapshot } = useApp();
  const capture = useCapture(pasted);
  const textId = useId();

  return (
    <form id={formId} onSubmit={capture.onSubmit} className="flex flex-col gap-4">
      <Field label={t.capture.text} htmlFor={textId}>
        <TextArea
          id={textId}
          ref={capture.field}
          data-autofocus
          required
          grow
          placeholder={t.capture.textPlaceholder}
          value={capture.text}
          onChange={(event) => capture.setText(event.target.value)}
          onKeyDown={capture.onKeyDown}
          onPaste={capture.onPaste}
          className="min-h-[calc(4lh+1rem+2px)] text-[1.0625rem]"
        />
        <RecognizedNote capture={capture} />
      </Field>

      <p className="text-caption text-muted-foreground">
        {t.capture.keys}. {t.capture.hint(snapshot.settings.captureShortcut)}
      </p>
    </form>
  );
}
