/* Adaptado do shadcn/ui (MIT, https://ui.shadcn.com): refs do React 18, as cores do app, um só contorno de foco. */
import { Progress as ProgressPrimitive } from 'radix-ui';
import { forwardRef } from 'react';
import type { ComponentPropsWithoutRef, ElementRef } from 'react';
import { cn } from '@/lib/utils';

/** Até onde algo chegou, de um total de `max` (100, se nada for dito). */
export const Progress = forwardRef<ElementRef<typeof ProgressPrimitive.Root>, ComponentPropsWithoutRef<typeof ProgressPrimitive.Root>>(
  function Progress({ className, value, max = 100, ...props }, ref) {
    const share = Math.max(0, Math.min(1, (value ?? 0) / (max || 1)));
    return (
      <ProgressPrimitive.Root ref={ref} data-slot="progress" value={value} max={max} className={cn('relative h-2 w-full overflow-hidden rounded-full bg-accent', className)} {...props}>
        <ProgressPrimitive.Indicator data-slot="progress-indicator" className="h-full w-full rounded-full bg-primary transition-transform" style={{ transform: `translateX(-${100 - share * 100}%)` }} />
      </ProgressPrimitive.Root>
    );
  },
);
