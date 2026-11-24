/* Adapted from shadcn/ui (MIT, https://ui.shadcn.com): React 18 refs, the app's colours, one focus outline. */
import { LoaderCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Decoration only: whatever is busy says so in words (`aria-busy`, a label). */
export function Spinner({ className }: { className?: string }) {
  return <LoaderCircle aria-hidden data-slot="spinner" className={cn('size-4 animate-spin', className)} />;
}
