/* Adapted from shadcn/ui (MIT, https://ui.shadcn.com): React 18 refs, the app's colours, one focus outline. */
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

/** The table itself; the scrolling region around it is the caller's, with its own name. */
export function Table({ className, ...props }: ComponentPropsWithoutRef<'table'>) {
  return <table data-slot="table" className={cn('w-full caption-bottom border-collapse text-sm', className)} {...props} />;
}

export function TableHeader({ className, ...props }: ComponentPropsWithoutRef<'thead'>) {
  return <thead data-slot="table-header" className={cn('bg-muted/60 [&_tr]:border-b', className)} {...props} />;
}

export function TableBody({ className, ...props }: ComponentPropsWithoutRef<'tbody'>) {
  return <tbody data-slot="table-body" className={cn('[&_tr:last-child]:border-0', className)} {...props} />;
}

export function TableRow({ className, ...props }: ComponentPropsWithoutRef<'tr'>) {
  return <tr data-slot="table-row" className={cn('border-b border-border hover:bg-muted/40', className)} {...props} />;
}

export function TableHead({ className, ...props }: ComponentPropsWithoutRef<'th'>) {
  return <th data-slot="table-head" className={cn('h-10 px-3 text-left align-middle text-caption font-medium whitespace-nowrap text-muted-foreground', className)} {...props} />;
}

export function TableCell({ className, ...props }: ComponentPropsWithoutRef<'td'>) {
  return <td data-slot="table-cell" className={cn('px-3 py-2.5 align-middle', className)} {...props} />;
}
