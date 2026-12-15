import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Movimento calmo (0.47.0): o app mostra o que mudou sem a pessoa procurar.
 * Um número que muda desliza para o lugar em vez de piscar, o que acabou de
 * chegar numa lista brilha por um segundo, e o que ainda está carregando vira
 * um esqueleto cinza no formato do que vem. Tudo isso fica parado para quem
 * pediu menos movimento no sistema (o CSS de `.number-in`, `.arrived` e
 * `.skeleton` só anima com `prefers-reduced-motion: no-preference`).
 */

/** Um número (ou texto curto) que desliza quando muda. Na primeira vez aparece parado. */
export function SlideNumber({ value, className }: { value: ReactNode; className?: string }): ReactNode {
  const shown = useRef<ReactNode>(value);
  const mounted = useRef(false);
  const changed = mounted.current && shown.current !== value;
  useEffect(() => {
    mounted.current = true;
    shown.current = value;
  });
  return (
    <span key={String(value)} data-changed={changed || undefined} className={cn('inline-block', changed && 'number-in', className)}>
      {value}
    </span>
  );
}

/** Quanto tempo o que acabou de chegar fica marcado. */
const ARRIVED_MS = 1_500;

/**
 * As chaves que acabaram de chegar a uma lista: as que não estavam na última
 * vez em que a lista foi desenhada. Na primeira vez nada é novo (a lista toda
 * brilhando não diria nada).
 */
export function useArrivals(keys: readonly string[]): (key: string) => boolean {
  const seen = useRef<Set<string> | null>(null);
  const arrivedAt = useRef(new Map<string, number>());
  const now = Date.now();
  if (seen.current) {
    for (const key of keys) if (!seen.current.has(key) && !arrivedAt.current.has(key)) arrivedAt.current.set(key, now);
  }
  useEffect(() => {
    seen.current = new Set([...(seen.current ?? []), ...keys]);
    for (const [key, at] of arrivedAt.current) if (Date.now() - at > ARRIVED_MS) arrivedAt.current.delete(key);
  });
  return (key) => {
    const at = arrivedAt.current.get(key);
    return at !== undefined && now - at <= ARRIVED_MS;
  };
}

/** O esqueleto do que está carregando: linhas cinza no formato do texto que vem. `label` é o que o leitor de tela ouve. */
export function Skeleton({ lines = 3, label, className }: { lines?: number; label: string; className?: string }): ReactNode {
  const widths = ['w-[72%]', 'w-[54%]', 'w-[64%]', 'w-[40%]'];
  return (
    <div role="status" aria-live="polite" data-skeleton className={cn('flex flex-col gap-2 py-1', className)}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} aria-hidden className={cn('skeleton h-3 rounded', widths[index % widths.length])} />
      ))}
    </div>
  );
}
