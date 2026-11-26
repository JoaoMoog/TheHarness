import { ChevronRight, CircleAlert, CircleCheck, Clock, Info, TriangleAlert } from 'lucide-react';
import { createContext, forwardRef, useCallback, useContext, useId, useRef, useState } from 'react';
import type { FormEvent, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { initials } from '@shared/rules/naming';
import { cn } from '@/lib/utils';
import { t } from '@/textos';
import { Badge } from './ui/badge';
import { Button as UiButton } from './ui/button';
import type { ButtonProps as UiButtonProps } from './ui/button';
import { Card } from './ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible';
import { Dialog, DialogContent, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { NativeSelect } from './ui/native-select';
import { Spinner } from './ui/spinner';
import { Switch as UiSwitch } from './ui/switch';
import { Textarea } from './ui/textarea';

/**
 * The app's own building blocks, made of shadcn/ui parts (components/ui).
 * Screens use these: they keep the app's words for things ("Pill", "Panel",
 * "Modal") and its rules (state never told by colour alone, one focus
 * outline, dialogs that hand focus back before the next step starts).
 */

/** Joins class names; a later class wins over an earlier one of the same kind. */
export const cx = cn;

/* ----------------------------------------------------------------- button */

type ButtonVariant = 'primary' | 'secondary' | 'ghost';

interface ButtonProps extends Omit<UiButtonProps, 'variant' | 'size'> {
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  icon?: ReactNode;
  /** Shows a spinner and blocks a second click while work is in flight. */
  busy?: boolean;
}

const BUTTON_VARIANT = { primary: 'default', secondary: 'outline', ghost: 'ghost' } as const;

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, busy = false, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <UiButton
      ref={ref}
      type={type}
      variant={BUTTON_VARIANT[variant]}
      size={size === 'md' ? 'default' : 'sm'}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy ? <Spinner /> : icon}
      {children}
    </UiButton>
  );
});

/* ------------------------------------------------------------------- pill */

export type Tone = 'ok' | 'warn' | 'danger' | 'info' | 'neutral';

const TONE_BADGE = { ok: 'success', warn: 'warning', danger: 'danger', info: 'info', neutral: 'neutral' } as const;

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
    <Badge variant={TONE_BADGE[tone]} className="h-6">
      {icon ?? (tone === 'neutral' ? null : <ToneIcon tone={tone} className="size-3.5" />)}
      <span className="truncate">{children}</span>
    </Badge>
  );
}

/** A small label that names something (a system, a source), carrying no state. */
export function Tag({ children }: { children: ReactNode }): ReactNode {
  return (
    <Badge variant="outline" className="h-6 font-normal">
      {children}
    </Badge>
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
  return <span className={cx('font-mono text-caption [overflow-wrap:anywhere]', className)}>{children}</span>;
}

/* ------------------------------------------------------------------ panel */

/** A card that is a section of the screen, named by its heading. */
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
    <Card asChild className={className}>
      <section {...rest}>{children}</section>
    </Card>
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
      <h2 id={id} className="font-heading text-base font-semibold">
        {title}
      </h2>
      {action}
    </header>
  );
}

export function EmptyNote({ children }: { children: ReactNode }): ReactNode {
  return <p className="px-5 pb-5 text-muted-foreground">{children}</p>;
}

/** More detail, shown on request: a line that opens what is below it. */
export function Disclosure({ summary, children, className }: { summary: ReactNode; children: ReactNode; className?: string }): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className={cx('text-sm', className)}>
      <CollapsibleTrigger className="group inline-flex cursor-pointer items-center gap-1 rounded-sm text-muted-foreground hover:text-foreground">
        <ChevronRight aria-hidden className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-90" />
        {summary}
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2">{children}</CollapsibleContent>
    </Collapsible>
  );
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
        <h1 data-screen-title tabIndex={-1} className="font-heading text-title outline-none">
          {title}
        </h1>
        {intro ? <p className="mt-1 text-muted-foreground">{intro}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/* ------------------------------------------------------------------ forms */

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
    <div data-slot="field" className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={htmlFor}>
        {label}
        {optional ? <span className="font-normal text-muted-foreground"> ({t.common.optional})</span> : null}
      </Label>
      {children}
      {hint ? <p className="text-caption text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function TextInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>): ReactNode {
  return <Input className={className} {...rest} />;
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
  return <Textarea ref={ref} className={cx('min-h-24', grow ? GROWING : 'resize-y', className)} {...rest} />;
});

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  /** Width and placement, for the box around the list (the list fills it). */
  wrapperClassName?: string;
}

export function Select({ className, wrapperClassName, children, ...rest }: SelectProps): ReactNode {
  return (
    <NativeSelect className={className} wrapperClassName={wrapperClassName} {...rest}>
      {children}
    </NativeSelect>
  );
}

export function Switch({
  checked,
  onChange,
  labelledBy,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  labelledBy: string;
  disabled?: boolean;
}): ReactNode {
  return <UiSwitch checked={checked} onCheckedChange={onChange} aria-labelledby={labelledBy} disabled={disabled} />;
}

/**
 * A choice among a few options, all visible at once. Real radio buttons
 * underneath: arrow keys move the choice, and a click never empties it.
 */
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
        'inline-flex max-w-full flex-wrap rounded-md border border-border bg-muted',
        size === 'md' ? 'gap-1 p-1' : 'gap-0.5 p-0.5',
      )}
    >
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className={cx(
            'inline-flex cursor-pointer items-center rounded-sm font-medium [&_svg]:size-4',
            size === 'md' ? 'h-8 gap-2 px-3 text-sm' : 'h-[1.625rem] gap-1.5 px-2.5 text-caption',
            'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
            option.value === value ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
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

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Buttons at the bottom; the primary one goes last. */
  footer?: ReactNode;
  width?: 'md' | 'lg';
  /**
   * `command` is the quick search: high on the screen, the title only for
   * screen readers, and the content edge to edge.
   */
  variant?: 'default' | 'command';
}

type Dismiss = (then?: () => void) => void;

const DismissContext = createContext<Dismiss>(() => undefined);

/** Each open dialog's way to close, found from any element inside it. */
const dismissers = new WeakMap<Element, Dismiss>();

/** Closes the dialog the caller is inside, the same way Esc would. */
export function useDismiss(): () => void {
  const dismiss = useContext(DismissContext);
  return useCallback(() => dismiss(), [dismiss]);
}

/** How long a closing dialog may take to hand focus back before the app moves on anyway. */
const CLOSE_FALLBACK_MS = 300;

/**
 * A modal dialog (shadcn/ui on Radix): focus stays inside while it is open,
 * Esc and a click outside close it, and focus goes back to the button that
 * opened it. Only then does the app forget it and run the next step, so a
 * second dialog opened right after also knows where to send focus back.
 * Mark the control that should receive focus first with `data-autofocus`.
 */
export function Modal({ title, onClose, children, footer, width = 'md', variant = 'default' }: ModalProps): ReactNode {
  const [open, setOpen] = useState(true);
  // Whatever had focus when the dialog was asked for: the button that opened it, usually.
  const [opener] = useState(() => (typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null)));
  const content = useRef<HTMLDivElement | null>(null);
  const closing = useRef(false);
  const finished = useRef(false);
  const next = useRef<(() => void) | undefined>(undefined);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    queueMicrotask(() => {
      onCloseRef.current();
      next.current?.();
    });
  }, []);

  const dismiss = useCallback<Dismiss>(
    (then) => {
      if (closing.current) return;
      closing.current = true;
      next.current = then;
      setOpen(false);
      window.setTimeout(finish, CLOSE_FALLBACK_MS);
    },
    [finish],
  );

  const keep = useCallback(
    (element: HTMLDivElement | null) => {
      if (content.current) dismissers.delete(content.current);
      content.current = element;
      if (element) dismissers.set(element, dismiss);
    },
    [dismiss],
  );

  return (
    <Dialog open={open} onOpenChange={(value) => (value ? undefined : dismiss())}>
      <DialogContent
        ref={keep}
        aria-describedby={undefined}
        showCloseButton={variant === 'default'}
        className={variant === 'command' ? 'top-[max(1rem,14vh)] translate-y-0' : undefined}
        style={{ width: `min(100% - 2rem, ${width === 'lg' ? '44rem' : '34rem'})` }}
        onOpenAutoFocus={(event) => {
          const first = content.current?.querySelector<HTMLElement>('[data-autofocus]');
          if (!first) return;
          event.preventDefault();
          first.focus();
        }}
        // Closed by the person (or the app): focus goes back to the opener, and only then does the app move on.
        // A dialog replaced by another one leaves focus alone: the new one has it.
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!closing.current) return;
          if (opener?.isConnected) opener.focus({ preventScroll: true });
          finish();
        }}
      >
        <DismissContext.Provider value={dismiss}>
          {variant === 'command' ? (
            <DialogTitle className="sr-only">{title}</DialogTitle>
          ) : (
            <header className="flex items-center gap-4 border-b border-border py-4 pr-14 pl-6">
              <DialogTitle asChild>
                <h2 className="font-heading text-lg font-semibold">{title}</h2>
              </DialogTitle>
            </header>
          )}
          <div className={cx('min-h-0 flex-1 overflow-y-auto', variant === 'default' && 'px-6 py-5')}>{children}</div>
          {footer ? (
            <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-muted/50 px-6 py-3.5">
              {footer}
            </footer>
          ) : null}
        </DismissContext.Provider>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Closes the dialog around `element`, then runs `next` once it is really
 * closed and focus is back where it was. Outside a dialog, runs `next` now.
 */
export function closeDialogThen(element: Element | null, next: () => void): void {
  const box = element?.closest('[data-slot="dialog-content"]');
  const dismiss = box ? dismissers.get(box) : undefined;
  if (dismiss) dismiss(next);
  else next();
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

/** The "never mind" button of a dialog. */
export function CancelButton(): ReactNode {
  const dismiss = useDismiss();
  return (
    <Button variant="ghost" onClick={dismiss}>
      {t.common.cancel}
    </Button>
  );
}
