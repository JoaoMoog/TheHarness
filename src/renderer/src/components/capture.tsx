import { MessagesSquare, NotebookPen, StickyNote, UserRound, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, FormEvent, KeyboardEvent, ReactNode, RefObject } from 'react';
import type { InboxSource } from '@shared/domain';
import { parsePastedRequest, recentRequesters } from '@shared/rules/request';
import {
  Avatar,
  Button,
  Field,
  Segmented,
  Select,
  TextArea,
  TextInput,
  closeDialogThen,
  cx,
  intentOf,
  submitWith,
} from '@/components/kit';
import { PickButton } from '@/components/pick';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * Jotting down a request: the one thing that has to be effortless, because it
 * happens in the middle of something else. Only the text is needed. Pasting a
 * message copied from a chat fills in who asked.
 *
 * The same form appears in two shapes: one quiet box at the top of a screen
 * (`QuickCapture`) and the fields of the "Anotar pedido" window (`CaptureFields`).
 */

export const SOURCE_ICON: Record<InboxSource, LucideIcon> = {
  teams: MessagesSquare,
  meeting: Users,
  other: StickyNote,
};

const SOURCE_OPTIONS = (['teams', 'meeting', 'other'] as const).map((value) => {
  const Icon = SOURCE_ICON[value];
  return { value, label: t.inbox.source[value], icon: <Icon aria-hidden className="size-3.5" /> };
});

/** What the "Virar tarefa" button means when it submits the form. */
const THEN_CONVERT = 'convert';

interface Capture {
  text: string;
  from: string;
  source: InboxSource;
  system: string;
  /** Whose message was recognised in what was pasted, if any. */
  recognized: string | undefined;
  /** People who asked for something lately. */
  recent: string[];
  field: RefObject<HTMLTextAreaElement>;
  setText: (text: string) => void;
  setFrom: (from: string) => void;
  setSource: (source: InboxSource) => void;
  setSystem: (system: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

function useCapture(pasted?: string): Capture {
  const { api, snapshot, systemId, open, notify, setPicked } = useApp();
  const start = useMemo(() => (pasted ? parsePastedRequest(pasted) : undefined), [pasted]);

  const [text, setText] = useState(start?.text ?? '');
  const [from, setFrom] = useState(start?.from ?? '');
  const [source, setSource] = useState<InboxSource>(start?.source ?? 'teams');
  // Until the person picks one, the request goes to the system chosen at the top of the app.
  const [chosenSystem, setChosenSystem] = useState<string | null>(null);
  const [recognized, setRecognized] = useState(start?.from);

  const field = useRef<HTMLTextAreaElement>(null);
  const saving = useRef(false);
  const recent = useMemo(() => recentRequesters(snapshot), [snapshot]);
  const system = chosenSystem ?? systemId ?? '';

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
    if (parsed.source) setSource(parsed.source);
    setRecognized(parsed.from);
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
      const item = await api.addInboxItem({
        text: request,
        from: from.trim() || undefined,
        source,
        systemId: system || undefined,
      });
      setText('');
      setFrom('');
      setChosenSystem(null);
      setRecognized(undefined);

      if (thenConvert) {
        closeDialogThen(form, () => open({ kind: 'convert', inboxId: item.id }));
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
    from,
    source,
    system,
    recognized,
    recent,
    field,
    // Once the text is gone, so is the reason for saying whose it was.
    setText: (value) => {
      setText(value);
      if (!value) setRecognized(undefined);
    },
    setFrom,
    setSource,
    setSystem: setChosenSystem,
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

const TOOL =
  'inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card text-sm ' +
  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary';

/** The quiet box at the top of a screen: type or paste, press Enter, carry on. */
export function QuickCapture(): ReactNode {
  const { snapshot } = useApp();
  const capture = useCapture();
  const formId = useId();
  const textId = useId();
  const namesId = useId();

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
      <RecognizedNote capture={capture} className={cx('px-4', capture.recognized && 'pb-2.5')} />

      <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2.5">
        <label className={cx(TOOL, 'pr-1 pl-2.5')}>
          <UserRound aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="sr-only">{t.capture.from}</span>
          <input
            list={namesId}
            autoComplete="off"
            placeholder={t.capture.from}
            value={capture.from}
            onChange={(event) => capture.setFrom(event.target.value)}
            className="field-sizing-content max-w-[24ch] min-w-[11ch] bg-transparent py-1 placeholder:text-muted-foreground focus-visible:outline-none"
          />
        </label>
        <datalist id={namesId}>
          {capture.recent.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>

        <Segmented
          size="sm"
          label={t.capture.source}
          value={capture.source}
          onChange={capture.setSource}
          options={SOURCE_OPTIONS}
        />

        {snapshot.systems.length === 0 ? null : (
          <label className={cx(TOOL, 'pl-2.5')}>
            <span className="text-muted-foreground">{t.capture.system}</span>
            <select
              value={capture.system}
              onChange={(event) => capture.setSystem(event.target.value)}
              className="field-sizing-content max-w-[24ch] bg-transparent py-1 pr-1 font-medium focus-visible:outline-none"
            >
              <option value="">{t.capture.systemUnknown}</option>
              {snapshot.systems.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
        )}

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
  const fromId = useId();
  const namesId = useId();
  const systemId = useId();
  const suggestions = capture.recent.filter((name) => name !== capture.from.trim()).slice(0, 3);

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

      <Field label={t.capture.from} htmlFor={fromId} optional>
        <TextInput
          id={fromId}
          list={namesId}
          autoComplete="off"
          placeholder={t.capture.fromPlaceholder}
          value={capture.from}
          onChange={(event) => capture.setFrom(event.target.value)}
        />
        <datalist id={namesId}>
          {capture.recent.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        {suggestions.length > 0 ? (
          <div role="group" aria-label={t.capture.recent} className="flex flex-wrap gap-1.5">
            {suggestions.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => capture.setFrom(name)}
                className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border pr-2.5 pl-0.5 text-caption text-muted-foreground hover:border-border-strong hover:text-foreground"
              >
                <Avatar name={name} size="sm" />
                {name}
              </button>
            ))}
          </div>
        ) : null}
      </Field>

      <div className="grid gap-4 sm:grid-cols-[auto_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col items-start gap-1.5">
          {/* The group names itself to assistive technology; this is the label people see. */}
          <span aria-hidden className="text-sm font-medium">
            {t.capture.source}
          </span>
          <Segmented label={t.capture.source} value={capture.source} onChange={capture.setSource} options={SOURCE_OPTIONS} />
        </div>
        {snapshot.systems.length === 0 ? null : (
          <Field label={t.capture.system} htmlFor={systemId}>
            <Select id={systemId} value={capture.system} onChange={(event) => capture.setSystem(event.target.value)}>
              <option value="">{t.capture.systemUnknown}</option>
              {snapshot.systems.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>

      <p className="text-caption text-muted-foreground">
        {t.capture.keys}. {t.capture.hint(snapshot.settings.captureShortcut)}
      </p>
    </form>
  );
}
