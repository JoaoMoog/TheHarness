/* Adapted from shadcn/ui (MIT, https://ui.shadcn.com): React 18 refs, the app's colours, one focus outline. */
import { cva } from 'class-variance-authority';
import type { VariantProps } from 'class-variance-authority';
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

/** A box that calls attention. It has no role of its own: the caller says whether it is an alert. */
export const alertVariants = cva('relative flex w-full items-start gap-3 rounded-lg border px-4 py-3 text-sm [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0', {
  variants: {
    variant: {
      default: 'border-border bg-card text-card-foreground',
      info: 'border-transparent bg-accent text-accent-foreground',
      warning: 'border-transparent bg-warning-soft text-foreground [&>svg]:text-warning',
      destructive: 'border-transparent bg-destructive-soft text-foreground [&>svg]:text-destructive',
      success: 'border-transparent bg-success-soft text-foreground [&>svg]:text-success',
    },
  },
  defaultVariants: { variant: 'default' },
});

export function Alert({ className, variant, ...props }: ComponentPropsWithoutRef<'div'> & VariantProps<typeof alertVariants>) {
  return <div data-slot="alert" className={cn(alertVariants({ variant }), className)} {...props} />;
}

export function AlertTitle({ className, ...props }: ComponentPropsWithoutRef<'p'>) {
  return <p data-slot="alert-title" className={cn('font-medium', className)} {...props} />;
}

export function AlertDescription({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div data-slot="alert-description" className={cn('text-muted-foreground [&_p]:leading-relaxed', className)} {...props} />;
}
