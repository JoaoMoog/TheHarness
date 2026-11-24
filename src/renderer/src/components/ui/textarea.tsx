/* Adapted from shadcn/ui (MIT, https://ui.shadcn.com): React 18 refs, the app's colours, one focus outline. */
import { forwardRef } from 'react';
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';
import { inputClasses } from './input';

export const Textarea = forwardRef<HTMLTextAreaElement, ComponentPropsWithoutRef<'textarea'>>(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} data-slot="textarea" className={cn(inputClasses, 'min-h-20 py-2 leading-normal', className)} {...props} />;
});
