import { CircleAlert, CircleCheck, Clock, Info, LoaderCircle, TriangleAlert, X } from 'lucide-react';
import { createContext, forwardRef, useCallback, useContext, useEffect, useId, useRef } from 'react';
import type {
  ButtonHTMLAttributes,
  FormEvent,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { initials } from '@shared/rules/naming';
import { t } from '@/textos';

/** Joins class names, skipping the empty ones. */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/* ----------------------------------------------------------------- button */

type ButtonVariant = 'primary' | 'secondary' | 'ghost';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  icon?: ReactNode;
  /** Shows a spinner and blocks a second click while work is in flight. */
  busy?: boolean;
}

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-foreground hover:bg-primary-hover',
  secondary: 'border border-border-strong bg-card text-foreground hover:bg-muted',
  ghost: 'text-muted-foreground hover:bg-muted hover:text-foreground',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, busy = false, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] font-medium',
        'disabled:cursor-not-allowed disabled:opacity-55',
        size === 'md' ? 'h-10 px-4 text-[0.9375rem]' : 'h-8 px-3 text-sm',
        BUTTON_VARIANT[variant],
        className,
      )}
      {...rest}
    >
      {busy ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
});

/* ------------------------------------------------------------------- pill */

export type Tone = 'ok' | 'warn' | 'danger' | 'info' | 'neutral';

const TONE_FILL: Record<Tone, string> = {
  ok: 'bg-success-soft',
  warn: 'bg-warning-soft',
  danger: 'bg-destructive-soft',
  info: 'bg-accent',
  neutral: 'bg-muted',
};

const TONE_MARK: Record<Tone, string> = {
  ok: 'text-success',
  warn: 'text-warning',
  danger: 'text-destructive',
  info: 'text-primary',
  neutral: 'text-muted-foreground',
};

/** The mark that goes with a tone, so state is never told by colour alone. */
export function ToneIcon({ tone, className }: { tone: Tone; className?: string }): ReactNode {
  const Icon = { ok: CircleCheck, warn: Clock, danger: TriangleAlert, info: Info, neutral: CircleAlert }[tone];
  return <Icon aria-hidden className={cx('size-4 shrink-0', TONE_MARK[tone], className)} />;
}

export function Pill({ tone, children, icon }: { tone: Tone; children: ReactNode; icon?: ReactNode }): ReactNode {
  return (
    <span
      className={cx(
        'inline-flex h-6 max-w-full items-center gap-1.5 rounded-full px-2.5 text-[0.8125rem] font-medium text-foreground',
        TONE_FILL[tone],
      )}
    >
      {icon ?? (tone === 'neutral' ? null : <ToneIcon tone={tone} className="size-3.5" />)}
      <span className="truncate">{children}</span>
    </span>
  );
}

/** A small label that names something (a system, a source), carrying no state. */
export function Tag({ children }: { children: ReactNode }): ReactNode {
  return (
    <span className="inline-flex h-6 items-center rounded-md border border-border px-2 text-[0.8125rem] text-muted-foreground">
      {children}
    </span>
  );
}

/**
 * The initials of a person, as a small round mark. It is decoration: say the
 * name in text next to it, or in a visually hidden label.
 */
export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' }): ReactNode {
  return (
    <span
      aria-hidden
      className={cx(
        'inline-grid shrink-0 place-items-center rounded-full bg-accent font-semibold text-accent-foreground',
        size === 'sm' ? 'size-6 text-[0.6875rem]' : 'size-8 text-xs',
      )}
    >
      {initials(name)}
    </span>
  );
}

/** Branch names, card numbers and other things read letter by letter. */
export function Code({ children, className }: { children: ReactNode; className?: string }): ReactNode {
  return <span className={cx('font-mono text-[0.8125rem] [overflow-wrap:anywhere]', className)}>{children}</span>;
}

/* ------------------------------------------------------------------ panel */

export function Panel({
  children,
  className,
  ...rest
}: {
  children: ReactNode;
  className?: string;
  'aria-labelledby'?: string;
}): ReactNode {
  return (
    <section className={cx('rounded-2xl border border-border bg-card shadow-xs', className)} {...rest}>
      {children}
    </section>
  );
}

export function PanelHeader({
  title,
  action,
  id,
}: {
  title: string;
  action?: ReactNode;
  id?: string;
}): ReactNode {
  return (
    <header className="flex min-h-14 items-center justify-between gap-3 px-5 pt-1">
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      {action}
    </header>
  );
}

export function EmptyNote({ children }: { children: ReactNode }): ReactNode {
  return <p className="px-5 pb-5 text-muted-foreground">{children}</p>;
}

/* ----------------------------------------------------------- screen title */

export function ScreenHeader({
  title,
  intro,
  actions,
  eyebrow,
}: {
  title: string;
  intro?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}): ReactNode {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        {eyebrow}
        {/* Focus lands here after a screen change; see lib/router.ts. */}
        <h1 data-screen-title tabIndex={-1} className="text-[1.75rem] leading-tight font-semibold tracking-[-0.01em] outline-none">
          {title}
        </h1>
        {intro ? <p className="mt-1 text-muted-foreground">{intro}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/* ------------------------------------------------------------------ forms */

const CONTROL =
  'w-full rounded-[10px] border border-input bg-card px-3 text-foreground placeholder:text-muted-foreground disabled:opacity-60';

export function Field({
  label,
  hint,
  children,
  htmlFor,
  optional = false,
}: {
  label: string;
  hint?: string;
  htmlFor: string;
  children: ReactNode;
  /** Says so next to the label, so nobody stops to fill it in. */
  optional?: boolean;
}): ReactNode {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
        {optional ? <span className="font-normal text-muted-foreground"> ({t.common.optional})</span> : null}
      </label>
      {children}
      {hint ? <p className="text-[0.8125rem] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function TextInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>): ReactNode {
  return <input className={cx(CONTROL, 'h-10', className)} {...rest} />;
}

interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Grows with what is typed, up to a limit, instead of scrolling from the first line. */
  grow?: boolean;
}

/* `lh` is one line of text; the extra accounts for the padding and the border. */
const GROWING = 'field-sizing-content resize-none max-h-[calc(12lh+1rem+2px)]';

export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(
  { className, grow = false, ...rest },
  ref,
) {
  return (
    <textarea
      ref={ref}
      className={cx(CONTROL, 'min-h-24 py-2 leading-normal', grow ? GROWING : 'resize-y', className)}
      {...rest}
    />
  );
});

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>): ReactNode {
  return (
    <select className={cx(CONTROL, 'h-10 pr-8', className)} {...rest}>
      {children}
    </select>
  );
}

export function Switch({
  checked,
  onChange,
  labelledBy,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  labelledBy: string;
}): ReactNode {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative h-6 w-11 shrink-0 rounded-full border',
        checked ? 'border-primary bg-primary' : 'border-input bg-muted',
      )}
    >
      <span
        aria-hidden
        className={cx(
          'absolute top-1/2 size-4 -translate-y-1/2 rounded-full transition-[left] duration-150',
          checked ? 'left-[1.375rem] bg-primary-foreground' : 'left-1 bg-muted-foreground',
        )}
      />
    </button>
  );
}

/** A choice among a few options, all visible at once. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  size = 'md',
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string; icon?: ReactNode }>;
  onChange: (value: T) => void;
  /** `sm` sits in a toolbar, next to small buttons. */
  size?: 'md' | 'sm';
}): ReactNode {
  const name = useId();
  return (
    <fieldset
      className={cx(
        'inline-flex max-w-full flex-wrap border border-border bg-muted',
        size === 'md' ? 'gap-1 rounded-xl p-1' : 'gap-0.5 rounded-[10px] p-0.5',
      )}
    >
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className={cx(
            'inline-flex cursor-pointer items-center font-medium',
            size === 'md' ? 'h-8 gap-2 rounded-lg px-3 text-sm' : 'h-[1.625rem] gap-1.5 rounded-lg px-2.5 text-[0.8125rem]',
            'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary',
            option.value === value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
            className="sr-only"
          />
          {option.icon}
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

/* ----------------------------------------------------------------- dialog */

interface SheetProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Buttons at the bottom; the primary one goes last. */
  footer?: ReactNode;
  width?: 'md' | 'lg';
}

const SheetContext = createContext<() => void>(() => undefined);

/** Closes the sheet the caller is inside, the same way Esc would. */
export function useDismiss(): () => void {
  return useContext(SheetContext);
}

/**
 * A modal built on the native dialog: the browser keeps focus inside, closes
 * on Esc, and returns focus to the button that opened it. Mark the control
 * that should receive focus first with `data-autofocus`.
 */
export function Sheet({ title, onClose, children, footer, width = 'md' }: SheetProps): ReactNode {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const dismiss = useCallback(() => ref.current?.close(), []);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, []);

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={titleId}
      onClose={onClose}
      style={{ ['--sheet-width' as string]: width === 'lg' ? '44rem' : '34rem' }}
      // Clicking outside closes it where the browser supports it; Esc always does.
      {...{ closedby: 'any' }}
    >
      <SheetContext.Provider value={dismiss}>
        <header className="flex items-center justify-between gap-4 border-b border-border px-6 py-4">
          <h2 id={titleId} className="text-lg font-semibold">
            {title}
          </h2>
          <button
            type="button"
            onClick={dismiss}
            aria-label={t.common.close}
            className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X aria-hidden className="size-4" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer ? (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-6 py-4">{footer}</footer>
        ) : null}
      </SheetContext.Provider>
    </dialog>
  );
}

/**
 * Closes the dialog around `element`, then runs `next` once it is really
 * closed. Opening the following dialog only then lets the browser hand focus
 * back to the button that started it all, instead of losing it.
 */
export function closeDialogThen(element: Element | null, next: () => void): void {
  const dialog = element?.closest('dialog');
  if (!dialog?.open) {
    next();
    return;
  }
  dialog.addEventListener('close', next, { once: true });
  dialog.close();
}

/**
 * Submits a form on behalf of a second button, saying what that button meant
 * ("save and then…"). The form's own submit button stays the only one, so
 * Enter in a field always does the plain thing.
 */
export function submitWith(formId: string, intent: string): void {
  const form = document.getElementById(formId);
  if (!(form instanceof HTMLFormElement)) return;
  form.dataset.intent = intent;
  try {
    form.requestSubmit();
  } finally {
    delete form.dataset.intent;
  }
}

/** What the button that submitted the form meant, if it said so with `submitWith`. */
export function intentOf(event: FormEvent<HTMLFormElement>): string | undefined {
  return event.currentTarget.dataset.intent;
}

/** The "never mind" button of a sheet. */
export function CancelButton(): ReactNode {
  const dismiss = useDismiss();
  return (
    <Button variant="ghost" onClick={dismiss}>
      {t.common.cancel}
    </Button>
  );
}
