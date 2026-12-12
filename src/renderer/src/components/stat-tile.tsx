import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx } from '@/components/kit';

/**
 * Um número grande, para os painéis de gestão (Custos, Aprender): o nome, o
 * valor e, quando há, a comparação com um período anterior e uma linha que
 * explica de onde vem o número.
 *
 * A cor da comparação diz se a mudança é boa ou ruim, nunca só a direção: num
 * custo, subir é ruim; numa entrega, subir é bom (`upIsGood`). A seta e as
 * palavras dizem o mesmo que a cor, para ninguém depender dela.
 */

export interface StatDelta {
  /** A mudança relativa: 0,12 é 12% a mais; -0,3 é 30% a menos. */
  change: number;
  /** A frase completa da mudança ("12% a mais que no mês passado"). */
  text: string;
  /** Subir é bom (entregas) ou ruim (custo). */
  upIsGood?: boolean;
}

export function StatTile({
  label,
  value,
  delta,
  hint,
  tone,
  children,
  className,
}: {
  label: string;
  value: ReactNode;
  delta?: StatDelta;
  /** Uma linha pequena embaixo: de onde vem o número, ou o que fazer. */
  hint?: ReactNode;
  /** Pinta só uma borda à esquerda: o número pede atenção (`warn`) ou passou do limite (`danger`). */
  tone?: 'warn' | 'danger';
  /** Algo a mais embaixo do valor, como um medidor. */
  children?: ReactNode;
  className?: string;
}): ReactNode {
  return (
    <section
      className={cx(
        'flex min-w-0 flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3 shadow-xs',
        tone === 'danger' && 'border-l-4 border-l-destructive',
        tone === 'warn' && 'border-l-4 border-l-warning',
        className,
      )}
    >
      <h3 className="text-caption font-medium text-muted-foreground">{label}</h3>
      <p className="font-heading text-2xl font-semibold tabular-nums">{value}</p>
      {delta ? <Delta delta={delta} /> : null}
      {children}
      {hint ? <p className="text-caption text-muted-foreground">{hint}</p> : null}
    </section>
  );
}

function Delta({ delta }: { delta: StatDelta }): ReactNode {
  const flat = Math.abs(delta.change) < 0.005;
  const good = flat ? null : delta.change > 0 === (delta.upIsGood ?? false);
  const Icon = flat ? Minus : delta.change > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <p className={cx('flex items-center gap-1 text-caption font-medium', good === null ? 'text-muted-foreground' : good ? 'text-success' : 'text-destructive')}>
      <Icon aria-hidden className="size-3.5 shrink-0" />
      <span>{delta.text}</span>
    </p>
  );
}

/** Um medidor fino de 0 a 100% (pode passar: a barra fica cheia e muda de cor), com o texto ao lado para quem não vê a cor. */
export function Meter({ value, label, tone }: { value: number; label: string; tone?: 'warn' | 'danger' }): ReactNode {
  const width = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div className="flex items-center gap-2">
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value * 100)}
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cx('h-full rounded-full', tone === 'danger' ? 'bg-destructive' : tone === 'warn' ? 'bg-warning' : 'bg-foreground')}
          style={{ width: `${width}%` }}
        />
      </div>
      <span className="text-caption text-muted-foreground tabular-nums">{label}</span>
    </div>
  );
}
