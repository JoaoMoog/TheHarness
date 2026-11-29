/* Adaptado do shadcn/ui (MIT, https://ui.shadcn.com): refs do React 18, as cores do app, um só contorno de foco. */
import { Slot } from 'radix-ui';
import { forwardRef } from 'react';
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

type DivProps = ComponentPropsWithoutRef<'div'> & { asChild?: boolean };

/** Um card. Com `asChild`, ele empresta a aparência ao elemento de dentro (uma `<section>`, um `<article>`). */
export const Card = forwardRef<HTMLDivElement, DivProps>(function Card({ className, asChild = false, ...props }, ref) {
  const Comp = asChild ? Slot.Root : 'div';
  return <Comp ref={ref} data-slot="card" className={cn('rounded-lg border border-border bg-card text-card-foreground shadow-xs', className)} {...props} />;
});

export function CardHeader({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div data-slot="card-header" className={cn('flex min-h-14 items-center justify-between gap-3 px-5 pt-1', className)} {...props} />;
}

/** O título do card é um cabeçalho próprio: os leitores de tela o listam junto com os outros. */
export const CardTitle = forwardRef<HTMLHeadingElement, ComponentPropsWithoutRef<'h2'>>(function CardTitle({ className, ...props }, ref) {
  return <h2 ref={ref} data-slot="card-title" className={cn('font-heading text-base font-semibold', className)} {...props} />;
});

export function CardDescription({ className, ...props }: ComponentPropsWithoutRef<'p'>) {
  return <p data-slot="card-description" className={cn('text-sm text-muted-foreground', className)} {...props} />;
}

export function CardContent({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div data-slot="card-content" className={cn('px-5 pb-5', className)} {...props} />;
}

export function CardFooter({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div data-slot="card-footer" className={cn('flex items-center gap-2 border-t border-border px-5 py-3', className)} {...props} />;
}
