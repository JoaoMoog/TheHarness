/* Adapted from shadcn/ui (MIT, https://ui.shadcn.com): React 18 refs, the app's colours, one focus outline. */
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

export function Kbd({ className, ...props }: ComponentPropsWithoutRef<'kbd'>) {
  return (
    <kbd
      data-slot="kbd"
      className={cn('inline-flex h-5 min-w-5 items-center justify-center gap-1 rounded-sm border border-border bg-muted px-1.5 font-sans text-xs font-medium text-muted-foreground select-none', className)}
      {...props}
    />
  );
}
