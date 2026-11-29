/* Adaptado do shadcn/ui (MIT, https://ui.shadcn.com): refs do React 18, as cores do app, um só contorno de foco. */
import { ChevronDown } from 'lucide-react';
import { forwardRef } from 'react';
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';
import { inputClasses } from './input';

/**
 * A lista do próprio sistema, desenhada como os outros campos: teclado, leitores
 * de tela e a lista do Windows funcionam como as pessoas esperam.
 */
export const NativeSelect = forwardRef<HTMLSelectElement, ComponentPropsWithoutRef<'select'> & { wrapperClassName?: string }>(
  function NativeSelect({ className, wrapperClassName, ...props }, ref) {
    return (
      <div data-slot="native-select-wrapper" className={cn('relative w-full has-[select:disabled]:opacity-50', wrapperClassName)}>
        <select ref={ref} data-slot="native-select" className={cn(inputClasses, 'h-9 cursor-pointer appearance-none py-1 pr-9', className)} {...props} />
        <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
      </div>
    );
  },
);
