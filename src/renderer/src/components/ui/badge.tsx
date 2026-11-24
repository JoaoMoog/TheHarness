/* Adapted from shadcn/ui (MIT, https://ui.shadcn.com): React 18 refs, the app's colours, one focus outline. */
import { cva } from 'class-variance-authority';
import type { VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import { forwardRef } from 'react';
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

/** Soft backgrounds with dark text: state is said with an icon and words, never by colour alone. */
export const badgeVariants = cva(
  'inline-flex w-fit max-w-full shrink-0 items-center gap-1.5 overflow-hidden rounded-md border border-transparent px-2 py-0.5 text-caption font-medium whitespace-nowrap [&>svg]:pointer-events-none [&>svg]:size-3.5 [&>svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground',
        secondary: 'bg-secondary text-secondary-foreground',
        destructive: 'bg-destructive text-destructive-foreground',
        outline: 'border-border text-muted-foreground',
        success: 'bg-success-soft text-foreground',
        warning: 'bg-warning-soft text-foreground',
        danger: 'bg-destructive-soft text-foreground',
        info: 'bg-accent text-accent-foreground',
        neutral: 'bg-muted text-foreground',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

export interface BadgeProps extends ComponentPropsWithoutRef<'span'>, VariantProps<typeof badgeVariants> {
  asChild?: boolean;
}

export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(function Badge({ className, variant, asChild = false, ...props }, ref) {
  const Comp = asChild ? Slot.Root : 'span';
  return <Comp ref={ref} data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
});
