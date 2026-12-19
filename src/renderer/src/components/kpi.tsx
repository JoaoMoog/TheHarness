import type { ReactNode } from 'react';
import type { KpiTone } from '@shared/domain/control/kpis';
import { cx } from '@/components/kit';

/**
 * Indicadores (0.109.0): um número grande por coisa, o nome curto em cima e o
 * detalhe numa linha embaixo. Bate o olho e entende; o clique leva ao
 * detalhe. Usado no alto da Sala e nos lugares da tela Tarefas.
 *
 * Com `selected`, o indicador vira uma aba (aria-pressed): a tela Tarefas
 * mostra um lugar de cada vez.
 */

const TONE_VALUE: Record<KpiTone, string> = {
  bad: 'text-destructive',
  warn: 'text-warning',
  ok: 'text-success',
  neutral: 'text-foreground',
};

const TONE_BORDER: Record<KpiTone, string> = {
  bad: 'border-destructive/50 bg-destructive-soft/60',
  warn: 'border-warning/40',
  ok: 'border-border',
  neutral: 'border-border',
};

export interface KpiTileProps {
  id: string;
  icon: ReactNode;
  label: string;
  value: string | number;
  detail?: string;
  tone?: KpiTone;
  /** O que o clique faz, dito ao leitor de tela e na dica. */
  hint: string;
  onClick: () => void;
  /** Vira aba: marcado quando é o lugar aberto. */
  selected?: boolean;
}

export function KpiTile({ id, icon, label, value, detail, tone = 'neutral', hint, onClick, selected }: KpiTileProps): ReactNode {
  return (
    <button
      type="button"
      data-kpi={id}
      data-tone={tone}
      title={hint}
      aria-pressed={selected}
      onClick={onClick}
      className={cx(
        'group flex min-w-0 cursor-pointer flex-col gap-1 rounded-xl border bg-card px-3.5 py-3 text-left shadow-xs transition-colors outline-none hover:border-border-strong hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring',
        TONE_BORDER[tone],
        selected && 'border-primary bg-accent/40 ring-1 ring-primary hover:border-primary',
      )}
    >
      {/* O nome inteiro, mesmo no notebook com sete indicadores: quebra em duas linhas em vez de cortar, e o número
          desce para a base, alinhado com os vizinhos. */}
      <span className="flex min-w-0 items-start gap-1.5 text-caption leading-tight font-medium text-muted-foreground">
        <span aria-hidden className="mt-px shrink-0 [&_svg]:size-3.5">
          {icon}
        </span>
        <span className="min-w-0 break-words">{label}</span>
      </span>
      <span className={cx('mt-auto font-heading text-[1.75rem] leading-none font-semibold tabular-nums', TONE_VALUE[tone])}>{value}</span>
      <span className="truncate text-caption text-muted-foreground">{detail ?? '\u00a0'}</span>
      {/* O nome que o leitor de tela lê é o próprio texto do indicador, com o que o clique faz no fim. */}
      <span className="sr-only">. {hint}</span>
    </button>
  );
}

/**
 * A faixa de indicadores: duas colunas no estreito, três ou quatro no meio, todas numa linha quando cabem. Segue a
 * largura que a faixa tem (container), não a da janela: com a conversa aberta ao lado, ela quebra em duas linhas
 * em vez de espremer os nomes.
 */
export function KpiRow({ label, children, className, columns = 6 }: { label: string; children: ReactNode; className?: string; columns?: 4 | 5 | 6 | 7 | 8 }): ReactNode {
  return (
    <section aria-label={label} data-kpi-row className="@container/kpis min-w-0">
      <div
        className={cx(
          'grid grid-cols-2 gap-2 @min-[36rem]/kpis:grid-cols-3 @min-[36rem]/kpis:gap-3',
          columns === 8
            ? '@min-[40rem]/kpis:grid-cols-4 @min-[72rem]/kpis:grid-cols-8'
            : columns === 7
            ? '@min-[40rem]/kpis:grid-cols-4 @min-[66rem]/kpis:grid-cols-7'
            : columns === 6
              ? '@min-[60rem]/kpis:grid-cols-6'
              : columns === 5
                ? '@min-[50rem]/kpis:grid-cols-5'
                : '@min-[44rem]/kpis:grid-cols-4',
          className,
        )}
      >
        {children}
      </div>
    </section>
  );
}
