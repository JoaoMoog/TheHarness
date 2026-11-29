/* Adaptado do shadcn/ui (MIT, https://ui.shadcn.com): refs do React 18, as cores do app, um só contorno de foco. */
import { cva } from 'class-variance-authority';
import type { VariantProps } from 'class-variance-authority';
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

/** Uma caixa que chama a atenção. Não tem um role próprio: quem a usa diz se ela é um alerta. */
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
