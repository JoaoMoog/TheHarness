import { ChevronRight, CircleAlert, CircleCheck, Clock, Info, TriangleAlert } from 'lucide-react';
import { cloneElement, createContext, forwardRef, isValidElement, useCallback, useContext, useId, useRef, useState } from 'react';
import type { FormEvent, ReactElement, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { initials } from '@shared/domain/tasks/naming';
import { cn } from '@/lib/utils';
import { t } from '@/textos';
import { Badge } from './ui/badge';
import { Button as UiButton } from './ui/button';
import type { ButtonProps as UiButtonProps } from './ui/button';
import { Card } from './ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible';
import { Dialog, DialogContent, DialogTitle } from './ui/dialog';
import { KIND_EDGE, KindIcon } from './kind';
import type { Kind } from './kind';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { NativeSelect } from './ui/native-select';
import { Spinner } from './ui/spinner';
import { Switch as UiSwitch } from './ui/switch';
import { Textarea } from './ui/textarea';

/**
 * As peças do próprio app, feitas com partes do shadcn/ui (components/ui). As
 * telas usam estas: elas guardam os nomes que o app dá às coisas ("Pill",
 * "Panel", "Modal") e as regras dele (estado nunca dito só pela cor, um só
 * contorno de foco, diálogos que devolvem o foco antes de o próximo passo começar).
 */

/** Junta nomes de classes; uma classe posterior vence uma anterior do mesmo tipo. */
export const cx = cn;

/* ------------------------------------------------------------------ botão */

type ButtonVariant = 'primary' | 'secondary' | 'ghost';

interface ButtonProps extends Omit<UiButtonProps, 'variant' | 'size'> {
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  icon?: ReactNode;
  /** Mostra um spinner e bloqueia um segundo clique enquanto o trabalho está em andamento. */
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

/** A marca que acompanha um tom, para o estado nunca ser dito só pela cor. */
export function ToneIcon({ tone, className }: { tone: Tone; className?: string }): ReactNode {
  const Icon = { ok: CircleCheck, warn: Clock, danger: TriangleAlert, info: Info, neutral: CircleAlert }[tone];
  return <Icon aria-hidden className={cx('size-4 shrink-0', TONE_MARK[tone], className)} />;
}

export function Pill({ tone, children, icon, ...rest }: { tone: Tone; children: ReactNode; icon?: ReactNode } & { [data: `data-${string}`]: string | boolean | undefined }): ReactNode {
  return (
    <Badge variant={TONE_BADGE[tone]} className="h-6" {...rest}>
      {icon ?? (tone === 'neutral' ? null : <ToneIcon tone={tone} className="size-3.5" />)}
      <span className="truncate">{children}</span>
    </Badge>
  );
}

/** Um pequeno rótulo que dá nome a algo (um sistema, uma fonte), sem carregar estado. */
export function Tag({ children }: { children: ReactNode }): ReactNode {
  return (
    <Badge variant="outline" className="h-6 font-normal">
      {children}
    </Badge>
  );
}

/**
 * As iniciais de uma pessoa, como uma pequena marca redonda. É enfeite: diga o
 * nome em texto ao lado, ou num rótulo escondido visualmente.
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

/** Nomes de branch, números de card e outras coisas lidas letra por letra. */
export function Code({ children, className }: { children: ReactNode; className?: string }): ReactNode {
  return <span className={cx('font-mono text-caption [overflow-wrap:anywhere]', className)}>{children}</span>;
}

/* ----------------------------------------------------------------- painel */

/** Um cartão que é uma seção da tela, com o nome dado pelo seu cabeçalho. */
export function Panel({
  children,
  className,
  ...rest
}: {
  children: ReactNode;
  className?: string;
  'aria-labelledby'?: string;
  /** A parte da tela que o passeio da primeira vez aponta (`domain/tour`). */
  'data-tour'?: string;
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
  fold,
  summary,
}: {
  title: string;
  action?: ReactNode;
  id?: string;
  /**
   * Um painel que recolhe: o título vira o botão que abre e fecha. Quem usa
   * desenha o conteúdo só quando `open` (e guarda a escolha com `useFold`).
   */
  fold?: { open: boolean; onToggle: (open: boolean) => void; controls?: string };
  /** O que o painel ainda diz ao lado do título, mesmo recolhido (uma contagem, um aviso). */
  summary?: ReactNode;
}): ReactNode {
  return (
    <header className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 pt-1">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id={id} className="font-heading text-base font-semibold">
          {fold ? (
            <button
              type="button"
              aria-expanded={fold.open}
              aria-controls={fold.open ? fold.controls : undefined}
              onClick={() => fold.onToggle(!fold.open)}
              className="-ml-1 inline-flex cursor-pointer items-center gap-1.5 rounded-sm px-1 text-left hover:text-foreground/80"
            >
              <ChevronRight aria-hidden className={cx('size-4 shrink-0 text-muted-foreground transition-transform', fold.open && 'rotate-90')} />
              {title}
            </button>
          ) : (
            title
          )}
        </h2>
        {summary}
      </div>
      {action}
    </header>
  );
}

export function EmptyNote({ children }: { children: ReactNode }): ReactNode {
  return <p className="px-5 pb-5 text-muted-foreground">{children}</p>;
}

/** Mais detalhe, mostrado quando pedido: uma linha que abre o que está embaixo dela. */
export function Disclosure({ summary, children, className, defaultOpen = false }: { summary: ReactNode; children: ReactNode; className?: string; defaultOpen?: boolean }): ReactNode {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className={cx('text-sm', className)}>
      <CollapsibleTrigger className="group inline-flex cursor-pointer items-center gap-1 rounded-sm text-left text-muted-foreground hover:text-foreground">
        <ChevronRight aria-hidden className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-90" />
        {summary}
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2">{children}</CollapsibleContent>
    </Collapsible>
  );
}

/**
 * "Mais opções": as linhas que quase ninguém muda, no fim de um cartão de
 * ajustes (18/12, "compactar"). Fica fechado, a não ser que alguma delas já
 * tenha saído do padrão.
 */
export function MoreOptions({ count, children, defaultOpen = false }: { count: number; children: ReactNode; defaultOpen?: boolean }): ReactNode {
  const [open, setOpen] = useState(defaultOpen);
  if (count === 0) return null;
  return (
    <Collapsible open={open} onOpenChange={setOpen} data-more-options>
      <CollapsibleTrigger className="group flex w-full cursor-pointer items-center gap-1.5 px-5 py-3 text-left text-sm text-muted-foreground hover:text-foreground">
        <ChevronRight aria-hidden className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-90" />
        <span>{t.common.moreOptions}</span>
        <span className="rounded-full bg-muted px-1.5 text-caption tabular-nums">{count}</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="divide-y divide-border border-t border-border">{children}</CollapsibleContent>
    </Collapsible>
  );
}

/* --------------------------------------------------------- título da tela */

export function ScreenHeader({
  title,
  intro,
  actions,
  eyebrow,
  help,
}: {
  title: string;
  intro?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
  /** O "?" ao lado do título: o que a tela mostra e o que fazer nela. Veja `components/help`. */
  help?: ReactNode;
}): ReactNode {
  // Uma frase que explica a tela vai para o balão do "?" (0.128.0): quem usa todo dia já sabe, e a tela ganha uma linha.
  const folded = typeof intro === 'string' && isValidElement(help);
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        {eyebrow}
        {/* O foco vem para cá depois de uma troca de tela; veja lib/router.ts. */}
        <div className="flex items-center gap-1.5">
          <h1 data-screen-title tabIndex={-1} className="font-heading text-title outline-none">
            {title}
          </h1>
          {folded ? cloneElement(help as ReactElement<{ note?: string }>, { note: intro as string }) : help}
        </div>
        {intro && !folded ? <p className="mt-1 text-muted-foreground">{intro}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/* ------------------------------------------------------------ formulários */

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
  /** Diz isso ao lado do rótulo, para ninguém parar para preencher. */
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
  /** Cresce com o que é digitado, até um limite, em vez de rolar desde a primeira linha. */
  grow?: boolean;
}

/* `lh` é uma linha de texto; o que vem a mais é para o padding e a borda. */
const GROWING = 'field-sizing-content resize-none max-h-[calc(12lh+1rem+2px)]';

export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(
  { className, grow = false, ...rest },
  ref,
) {
  return <Textarea ref={ref} className={cx('min-h-24', grow ? GROWING : 'resize-y', className)} {...rest} />;
});

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  /** Largura e posição, para a caixa em volta da lista (a lista a preenche). */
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
 * Uma escolha entre poucas opções, todas à vista ao mesmo tempo. Por baixo,
 * botões de rádio de verdade: as setas mudam a escolha, e um clique nunca a
 * deixa vazia.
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
  /** `sm` fica numa barra de ferramentas, ao lado de botões pequenos. */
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

/* ---------------------------------------------------------------- diálogo */

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Botões embaixo; o principal vai por último. */
  footer?: ReactNode;
  /** `xl` é para listas grandes, como a árvore de Minhas tarefas: mais larga e quase da altura da janela. `full` é a tela compartilhada (o modo daily): quase a janela inteira. */
  width?: 'md' | 'lg' | 'xl' | 'full';
  /**
   * `command` é a busca rápida: no alto da tela, o título só para leitores de
   * tela, e o conteúdo de ponta a ponta.
   */
  variant?: 'default' | 'command';
  /** O tipo de coisa de que o modal trata: o ícone e a borda de cima ficam na cor dele (as cores que ensinam). */
  kind?: Kind;
}

type Dismiss = (then?: () => void) => void;

const DismissContext = createContext<Dismiss>(() => undefined);

/** O jeito de fechar cada diálogo aberto, encontrado a partir de qualquer elemento dentro dele. */
const dismissers = new WeakMap<Element, Dismiss>();

/** Fecha o diálogo em que quem chama está, do mesmo jeito que o Esc fecharia. */
export function useDismiss(): () => void {
  const dismiss = useContext(DismissContext);
  return useCallback(() => dismiss(), [dismiss]);
}

/** Quanto tempo um diálogo fechando pode levar para devolver o foco antes de o app seguir mesmo assim. */
const CLOSE_FALLBACK_MS = 300;

/**
 * Um diálogo modal (shadcn/ui sobre o Radix): o foco fica dentro enquanto ele
 * está aberto, o Esc e um clique fora fecham o diálogo, e o foco volta para o
 * botão que o abriu. Só então o app esquece o diálogo e roda o próximo passo,
 * para que um segundo diálogo aberto logo depois também saiba para onde
 * devolver o foco. Marque com `data-autofocus` o controle que deve receber o
 * foco primeiro.
 */
export function Modal({ title, onClose, children, footer, width = 'md', variant = 'default', kind }: ModalProps): ReactNode {
  const [open, setOpen] = useState(true);
  // O que estava com o foco quando o diálogo foi pedido: em geral, o botão que o abriu.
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
        data-kind={kind}
        className={cn(
          variant === 'command' ? 'top-[max(1rem,14vh)] translate-y-0' : width === 'xl' ? 'max-h-[calc(100%-2rem)]' : width === 'full' ? 'h-[calc(100%-2rem)] max-h-[calc(100%-2rem)]' : undefined,
          kind && cn('border-t-[3px]', KIND_EDGE[kind]),
        )}
        style={{ width: `min(100% - 2rem, ${width === 'full' ? '96rem' : width === 'xl' ? '64rem' : width === 'lg' ? '44rem' : '34rem'})` }}
        onOpenAutoFocus={(event) => {
          const first = content.current?.querySelector<HTMLElement>('[data-autofocus]');
          if (!first) return;
          event.preventDefault();
          first.focus();
        }}
        // Fechado pela pessoa (ou pelo app): o foco volta para quem abriu, e só então o app segue em frente.
        // Um diálogo trocado por outro não mexe no foco: o novo está com ele.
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
                <h2 className="flex items-center gap-2 font-heading text-lg font-semibold">
                  {kind ? <KindIcon kind={kind} className="size-4.5" /> : null}
                  {title}
                </h2>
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
 * Fecha o diálogo em volta de `element` e depois roda `next`, quando ele estiver
 * fechado de verdade e o foco tiver voltado para onde estava. Fora de um
 * diálogo, roda `next` na hora.
 */
export function closeDialogThen(element: Element | null, next: () => void): void {
  const box = element?.closest('[data-slot="dialog-content"]');
  const dismiss = box ? dismissers.get(box) : undefined;
  if (dismiss) dismiss(next);
  else next();
}

/**
 * Envia um formulário em nome de um segundo botão, dizendo o que esse botão
 * queria ("guardar e depois…"). O botão de envio do próprio formulário continua
 * sendo o único, então o Enter num campo sempre faz a coisa simples.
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

/** O que o botão que enviou o formulário queria, se ele disse isso com `submitWith`. */
export function intentOf(event: FormEvent<HTMLFormElement>): string | undefined {
  return event.currentTarget.dataset.intent;
}

/** O botão de "deixa para lá" de um diálogo. */
export function CancelButton(): ReactNode {
  const dismiss = useDismiss();
  return (
    <Button variant="ghost" onClick={dismiss}>
      {t.common.cancel}
    </Button>
  );
}
