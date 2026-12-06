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

