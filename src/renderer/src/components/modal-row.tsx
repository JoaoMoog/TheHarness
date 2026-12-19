import { ChevronRight, Ellipsis } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Modal, cx } from '@/components/kit';
import { Card } from '@/components/ui/card';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { t } from '@/textos';

/**
 * Resumo na tela, detalhe no modal (0.128.0, o mesmo jeito do "Agora" do
 * Dashboard levado ao resto do app): uma linha curta com o nome e o que
 * importa; o clique abre o modal com tudo o que ficava aberto na tela, botões
 * inclusive. Nada some: só muda de lugar.
 */
export function ModalRow({
  id,
  title,
  summary,
  icon,
  children,
  width = 'lg',
  modalTitle,
  className,
  defaultOpen = false,
}: {
  /** O nome da linha para os testes e o passeio (`data-modal-row`). */
  id: string;
  title: ReactNode;
  /** O que a linha ainda diz fechada: uma contagem, um aviso, a resposta atual. */
  summary?: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
  width?: 'md' | 'lg' | 'xl' | 'full';
  /** O título do modal, quando o da linha não é só texto. */
  modalTitle?: string;
  className?: string;
  defaultOpen?: boolean;
}): ReactNode {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <>
      <button
        type="button"
        data-modal-row={id}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={cx(
          'group flex w-full min-w-0 cursor-pointer items-center gap-3 px-5 py-3 text-left text-sm hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
          className,
        )}
      >
        {icon ? <span className="shrink-0 text-muted-foreground">{icon}</span> : null}
        <span className="shrink-0 font-medium text-foreground">{title}</span>
        {summary ? <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">{summary}</span> : <span className="flex-1" />}
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
      </button>
      {open ? (
        <Modal title={modalTitle ?? (typeof title === 'string' ? title : '')} width={width} onClose={() => setOpen(false)}>
          <div data-modal-row-body={id} className="flex flex-col gap-4">
            {children}
          </div>
        </Modal>
      ) : null}
    </>
  );
}

/** Um modal aberto por um botão qualquer (o selo, o número, o "Editar"): o mesmo jeito, outro gatilho. */
export function ModalButton({
  id,
  title,
  trigger,
  children,
  width = 'lg',
}: {
  id: string;
  title: string;
  /** Recebe a função que abre; desenha o botão que a pessoa clica. */
  trigger: (open: () => void) => ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  width?: 'md' | 'lg' | 'xl' | 'full';
}): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <>
      {trigger(() => setOpen(true))}
      {open ? (
        <Modal title={title} width={width} onClose={() => setOpen(false)}>
          <div data-modal-row-body={id} className="flex flex-col gap-4">
            {typeof children === 'function' ? children(() => setOpen(false)) : children}
          </div>
        </Modal>
      ) : null}
    </>
  );
}

/** "Mais": as ações que quase não se usa, num balão, no lugar de botões soltos na tela. */
export function MoreMenu({ id, children, label = t.common.more, align = 'end' }: { id: string; children: ReactNode; label?: string; align?: 'start' | 'end' }): ReactNode {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" icon={<Ellipsis aria-hidden className="size-4" />} data-more-menu={id}>
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align={align} aria-label={label} data-more-menu-body={id} className="flex w-[min(18rem,calc(100vw-1.5rem))] flex-col gap-0.5 p-1.5">
        {children}
      </PopoverContent>
    </Popover>
  );
}

/** Uma linha do "Mais". */
export const moreItemClass =
  'flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted aria-pressed:font-medium';

/** Uma linha do "Mais" que fecha o balão ao ser clicada. */
export function MoreItem({ icon, children, onClick, pressed, ...rest }: { icon?: ReactNode; children: ReactNode; onClick: () => void; pressed?: boolean } & { [data: `data-${string}`]: string | boolean | undefined }): ReactNode {
  return (
    <PopoverClose asChild>
      <button type="button" aria-pressed={pressed} onClick={onClick} className={moreItemClass} {...rest}>
        {icon ? <span className="shrink-0 text-muted-foreground">{icon}</span> : null}
        {children}
      </button>
    </PopoverClose>
  );
}

/**
 * Um cartão de Ajustes que mostra a resposta atual numa linha e abre o
 * formulário inteiro num modal (0.128.0). O título fica na página, com o mesmo
 * id, para o índice "Nesta página" continuar achando o cartão.
 */
export function SettingsCard({
  titleId,
  title,
  icon,
  summary,
  children,
  width = 'xl',
}: {
  titleId: string;
  title: string;
  icon?: ReactNode;
  summary: ReactNode;
  children: ReactNode;
  width?: 'md' | 'lg' | 'xl' | 'full';
}): ReactNode {
  return (
    <Card asChild className="max-w-3xl">
      <section aria-labelledby={titleId} data-settings-card={titleId}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
        <div className="min-w-0 flex-1 basis-56">
          <h2 id={titleId} className="flex items-center gap-2 font-heading text-base font-semibold">
            {icon ? <span className="shrink-0 text-muted-foreground">{icon}</span> : null}
            {title}
          </h2>
          <p data-settings-summary className="text-sm text-muted-foreground">
            {summary}
          </p>
        </div>
        <ModalButton
          id={`settings-${titleId}`}
          title={title}
          width={width}
          trigger={(open) => (
            <Button size="sm" variant="secondary" onClick={open} aria-haspopup="dialog" data-settings-edit={titleId}>
              {t.settings.edit}
            </Button>
          )}
        >
          {/* O cartão de sempre, sem a moldura nem o título (o modal já tem). */}
          <div className="[&_h2]:sr-only *:max-w-none *:border-0 *:bg-transparent *:shadow-none">{children}</div>
        </ModalButton>
      </div>
      </section>
    </Card>
  );
}
