/* Adaptado do shadcn/ui (MIT, https://ui.shadcn.com): refs do React 18, as cores do app, um só contorno de foco. */
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

/** A tabela em si; a região com rolagem em volta dela fica com quem a usa, com nome próprio. */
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

