/* Adaptado do shadcn/ui (MIT, https://ui.shadcn.com): refs do React 18, as cores do app, um só contorno de foco. */
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

/** Nada aqui ainda: um ícone, uma frase e, quando houver, a ação que preenche o espaço. */
export function Empty({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div data-slot="empty" className={cn('flex flex-col items-center justify-center gap-3 px-6 py-10 text-center text-balance', className)} {...props} />;
}

export function EmptyMedia({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div data-slot="empty-media" aria-hidden className={cn('grid size-10 place-items-center rounded-lg bg-accent text-primary [&_svg]:size-5', className)} {...props} />;
}

export function EmptyDescription({ className, ...props }: ComponentPropsWithoutRef<'p'>) {
  return <p data-slot="empty-description" className={cn('max-w-sm text-sm text-muted-foreground', className)} {...props} />;
}
