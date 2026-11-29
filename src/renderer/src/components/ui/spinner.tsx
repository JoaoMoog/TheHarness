/* Adaptado do shadcn/ui (MIT, https://ui.shadcn.com): refs do React 18, as cores do app, um só contorno de foco. */
import { LoaderCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Só enfeite: o que estiver ocupado diz isso em palavras (`aria-busy`, um rótulo). */
export function Spinner({ className }: { className?: string }) {
  return <LoaderCircle aria-hidden data-slot="spinner" className={cn('size-4 animate-spin', className)} />;
}
