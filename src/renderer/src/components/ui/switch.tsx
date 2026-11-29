/* Adaptado do shadcn/ui (MIT, https://ui.shadcn.com): refs do React 18, as cores do app, um só contorno de foco. */
import { Switch as SwitchPrimitive } from 'radix-ui';
import { forwardRef } from 'react';
import type { ComponentPropsWithoutRef, ElementRef } from 'react';
import { cn } from '@/lib/utils';

export const Switch = forwardRef<ElementRef<typeof SwitchPrimitive.Root>, ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>>(
  function Switch({ className, ...props }, ref) {
    return (
      <SwitchPrimitive.Root
        ref={ref}
        data-slot="switch"
        className={cn(
          'peer inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-transparent shadow-xs disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=unchecked]:border-input data-[state=unchecked]:bg-muted',
          className,
        )}
        {...props}
      >
        <SwitchPrimitive.Thumb
          data-slot="switch-thumb"
          className="pointer-events-none block size-4.5 rounded-full shadow-xs transition-transform data-[state=checked]:translate-x-[1.375rem] data-[state=checked]:bg-primary-foreground data-[state=unchecked]:translate-x-[3px] data-[state=unchecked]:bg-muted-foreground"
        />
      </SwitchPrimitive.Root>
    );
  },
);
