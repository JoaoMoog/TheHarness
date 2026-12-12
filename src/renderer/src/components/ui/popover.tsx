/* Adaptado do shadcn/ui (MIT, https://ui.shadcn.com): as cores do app, um só contorno de foco. */
import { Popover as PopoverPrimitive } from 'radix-ui';
import { forwardRef } from 'react';
import type { ComponentPropsWithoutRef, ElementRef } from 'react';
import { cn } from '@/lib/utils';

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverClose = PopoverPrimitive.Close;

/**
 * Um balão que abre num clique e fica aberto até a pessoa fechar (Esc, clique
 * fora ou o botão). Diferente da dica, pode ter links e botões dentro.
 */
export const PopoverContent = forwardRef<ElementRef<typeof PopoverPrimitive.Content>, ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>>(
  function PopoverContent({ className, sideOffset = 6, align = 'start', collisionPadding = 12, ...props }, ref) {
    return (
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          ref={ref}
          data-slot="popover-content"
          sideOffset={sideOffset}
          align={align}
          collisionPadding={collisionPadding}
          className={cn(
            'z-50 w-[min(22rem,calc(100vw-1.5rem))] rounded-lg border border-border bg-popover p-4 text-sm text-popover-foreground shadow-lg outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0',
            className,
          )}
          {...props}
        />
      </PopoverPrimitive.Portal>
    );
  },
);
