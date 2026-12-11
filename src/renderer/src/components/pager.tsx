import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Page } from '@shared/kernel/page';
import { cx } from '@/components/kit';
import { t } from '@/textos';

const ARROW = 'grid size-7 cursor-pointer place-items-center rounded-md hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent';

/** "1–8 de 40", com as setas para a página anterior e a próxima; some quando tudo cabe numa página. */
export function Pager({ label, page, onPage, className }: { label: string; page: Page<unknown>; onPage: (page: number) => void; className?: string }): ReactNode {
  if (page.pages <= 1) return null;
  return (
    <nav aria-label={t.pager.label(label)} className={cx('flex items-center justify-end gap-1 text-caption text-muted-foreground', className)}>
      <span className="mr-1 tabular-nums" aria-live="polite">
        {t.pager.range(page.first, page.last, page.total)}
      </span>
      <button type="button" disabled={page.page === 0} onClick={() => onPage(page.page - 1)} aria-label={t.pager.previous} title={t.pager.previous} className={ARROW}>
        <ChevronLeft aria-hidden className="size-4" />
      </button>
      <button type="button" disabled={page.page >= page.pages - 1} onClick={() => onPage(page.page + 1)} aria-label={t.pager.next} title={t.pager.next} className={ARROW}>
        <ChevronRight aria-hidden className="size-4" />
      </button>
    </nav>
  );
}

/** Uma busca pequena, para filtrar uma lista longa por nome. */
export function ListSearch({ label, value, onChange, className }: { label: string; value: string; onChange: (value: string) => void; className?: string }): ReactNode {
  return (
    <label className={cx('relative min-w-40 flex-1', className)}>
      <span className="sr-only">{label}</span>
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={label}
        className="h-7 w-full rounded-md border border-input bg-transparent pr-2 pl-7 text-caption outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
      />
    </label>
  );
}
