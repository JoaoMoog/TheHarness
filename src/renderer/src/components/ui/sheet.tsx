/* Adapted from shadcn/ui (MIT, https://ui.shadcn.com): React 18 refs, the app's colours, one focus outline. */
import { X } from 'lucide-react';
import { Dialog as SheetPrimitive } from 'radix-ui';
import { forwardRef } from 'react';
import type { ComponentPropsWithoutRef, ElementRef } from 'react';
import { cn } from '@/lib/utils';
import { t } from '@/textos';

export const Sheet = SheetPrimitive.Root;
export const SheetTrigger = SheetPrimitive.Trigger;
export const SheetClose = SheetPrimitive.Close;
export const SheetTitle = SheetPrimitive.Title;

/** A panel that slides in from the side of the screen: the menu on a phone. */
export const SheetContent = forwardRef<
  ElementRef<typeof SheetPrimitive.Content>,
  ComponentPropsWithoutRef<typeof SheetPrimitive.Content> & { side?: 'left' | 'right' }
>(function SheetContent({ className, children, side = 'left', ...props }, ref) {
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay className="fixed inset-0 z-50 bg-[var(--backdrop)] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
      <SheetPrimitive.Content
        ref={ref}
        data-slot="sheet-content"
        className={cn(
          'fixed inset-y-0 z-50 flex w-[min(100%-3rem,18rem)] flex-col gap-2 bg-sidebar text-sidebar-foreground shadow-overlay outline-none data-[state=open]:animate-in data-[state=open]:duration-200',
          side === 'left' ? 'left-0 border-r border-sidebar-border data-[state=open]:slide-in-from-left' : 'right-0 border-l border-sidebar-border data-[state=open]:slide-in-from-right',
          className,
        )}
        {...props}
      >
        {children}
        <SheetPrimitive.Close
          aria-label={t.common.close}
          className="absolute top-3.5 right-3 grid size-8 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X aria-hidden className="size-4" />
        </SheetPrimitive.Close>
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  );
});
