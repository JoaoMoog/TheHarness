import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { SpendProviderId } from '@shared/domain/model';
import type { CostBucket, CumulativePoint } from '@shared/domain/costs/dashboard';
import { usd, usdShort } from '@shared/presentation/textos-costs';
import { cx } from '@/components/kit';
import { t } from '@/textos';

/**
 * Os gráficos do painel de custos, desenhados à mão em SVG para seguir os dois
 * temas do app (as cores vêm de --cost-* em app.css).
 *
 * Regras: um eixo só; colunas finas (até 24 px) com a ponta arredondada e 2 px
 * de folga entre as partes; linhas de 2 px; a linha de referência (orçamento)
 * tracejada, com nome e valor; grade fina e quieta; a cor sempre com o nome na
 * legenda; e uma tabela com os mesmos números para quem não lê o gráfico.
 */

export const PROVIDER_ORDER: readonly SpendProviderId[] = ['copilot', 'bedrock'];
export const PROVIDER_COLOR: Record<SpendProviderId, string> = { copilot: 'var(--cost-copilot)', bedrock: 'var(--cost-bedrock)' };

const HEIGHT = 220;
const PAD = { top: 14, right: 12, bottom: 26, left: 58 };

/** A largura do desenho acompanha a do bloco: os textos ficam do tamanho certo em qualquer tela. */
function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = (): void => setWidth(Math.max(260, Math.round(element.getBoundingClientRect().width)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** Marcas redondas no eixo: 0, 5, 10, 15... até passar do maior valor. */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((each) => each * power).find((each) => each >= raw) ?? raw;
  const ticks: number[] = [];
  for (let value = 0; value < max + step * 0.999; value += step) ticks.push(Number(value.toFixed(6)));
  if (ticks[ticks.length - 1]! < max) ticks.push(ticks[ticks.length - 1]! + step);
  return ticks;
}

function Grid({ ticks, y, width }: { ticks: number[]; y: (value: number) => number; width: number }): ReactNode {
  return (
    <g aria-hidden>
      {ticks.map((tick) => (
        <g key={tick}>
          <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke="var(--cost-grid)" strokeWidth={1} />
          <text x={PAD.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">
            {usdShort(tick)}
          </text>
        </g>
      ))}
    </g>
  );
}

/** A dica que segue o mouse: posicionada dentro do bloco, sem sair dele. */
function Tip({ x, width, children }: { x: number; width: number; children: ReactNode }): ReactNode {
  const left = Math.min(Math.max(8, x - 90), width - 188);
  return (
    <div
      role="status"
      className="pointer-events-none absolute top-2 z-10 w-[180px] rounded-md border border-border bg-popover px-3 py-2 text-caption text-popover-foreground shadow-md"
      style={{ left }}
    >
      {children}
    </div>
  );
}

export function Legend({ items }: { items: ReadonlyArray<{ label: string; color: string; value?: string; dashed?: boolean }> }): ReactNode {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted-foreground">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          {item.dashed ? (
            <svg aria-hidden width="16" height="8">
              <line x1="0" x2="16" y1="4" y2="4" stroke={item.color} strokeWidth="2" strokeDasharray="4 3" />
            </svg>
          ) : (
            <span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: item.color }} />
          )}
          <span>{item.label}</span>
          {item.value ? <span className="font-medium text-foreground tabular-nums">{item.value}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** O caminho de uma coluna com só a ponta de cima arredondada (4 px), reta no chão. */
function columnPath(x: number, top: number, width: number, bottom: number, round: boolean): string {
  const r = round ? Math.min(4, width / 2, (bottom - top) / 2) : 0;
  return `M${x},${bottom} V${top + r} Q${x},${top} ${x + r},${top} H${x + width - r} Q${x + width},${top} ${x + width},${top + r} V${bottom} Z`;
}

const bucketLabel = (bucket: CostBucket): string => (bucket.from === bucket.to ? t.costs.daily.day(bucket.from) : t.costs.daily.week(bucket.from, bucket.to));

/** Gasto por dia (ou semana), em colunas divididas pela IA que gastou. */
export function SpendColumns({ buckets, title }: { buckets: readonly CostBucket[]; title: string }): ReactNode {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(0, ...buckets.map((bucket) => bucket.total));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1]!;
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const y = (value: number): number => PAD.top + plotH - (value / top) * plotH;
  const band = plotW / Math.max(1, buckets.length);
  const barW = Math.max(2, Math.min(24, band * 0.7));
  // Os rótulos do eixo de baixo: alguns, sem encostar um no outro.
  const every = Math.max(1, Math.ceil(buckets.length / Math.max(1, Math.floor(plotW / 56))));
  const shown = hover !== null ? buckets[hover] : undefined;

  return (
    <div ref={ref} className="relative">
      <svg
        role="img"
        aria-label={title}
        width={width}
        height={HEIGHT}
        className="block"
        onMouseLeave={() => setHover(null)}
      >
        <Grid ticks={ticks} y={y} width={width} />
        {buckets.map((bucket, index) => {
          const x = PAD.left + band * index + (band - barW) / 2;
          let base = y(0);
          const parts = PROVIDER_ORDER.filter((provider) => bucket.byProvider[provider] > 0);
          return (
            <g key={bucket.from}>
              {parts.map((provider, part) => {
                const height = (bucket.byProvider[provider] / top) * plotH;
                // 2 px de folga entre as partes de uma coluna: a separação é o espaço, não um contorno.
                const gap = part > 0 ? 2 : 0;
                const bottom = base - gap;
                const segmentTop = bottom - Math.max(1, height - gap);
                base = segmentTop;
                return (
                  <path
                    key={provider}
                    d={columnPath(x, segmentTop, barW, bottom, part === parts.length - 1)}
                    fill={PROVIDER_COLOR[provider]}
                    opacity={hover === null || hover === index ? 1 : 0.45}
                  />
                );
              })}
              {index % every === 0 ? (
                <text x={x + barW / 2} y={HEIGHT - 8} textAnchor="middle" className="fill-muted-foreground text-[11px] tabular-nums" aria-hidden>
                  {bucketLabel(bucket)}
                </text>
              ) : null}
              {/* A área de passar o mouse é a faixa inteira, maior que a coluna. */}
              <rect
                x={PAD.left + band * index}
                y={PAD.top}
                width={band}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHover(index)}
                onFocus={() => setHover(index)}
                onBlur={() => setHover(null)}
                tabIndex={-1}
              />
            </g>
          );
        })}
        <line x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} stroke="var(--border-strong)" strokeWidth={1} aria-hidden />
      </svg>
      {shown ? (
        <Tip x={PAD.left + band * hover! + band / 2} width={width}>
          <p className="font-medium">{bucketLabel(shown)}</p>
          {shown.future ? (
            <p className="text-muted-foreground">{t.costs.daily.future}</p>
          ) : (
            <ul className="mt-1 flex flex-col gap-0.5">
              {PROVIDER_ORDER.filter((provider) => provider === 'copilot' || shown.byProvider[provider] > 0).map((provider) => (
                <li key={provider} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden className="inline-block size-2 rounded-sm" style={{ background: PROVIDER_COLOR[provider] }} />
                    {t.costs.providers[provider]}
                  </span>
                  <span className="tabular-nums">{usd(shown.byProvider[provider])}</span>
                </li>
              ))}
              <li className="mt-0.5 flex justify-between gap-2 border-t border-border pt-0.5 font-medium">
                <span>{t.costs.table.total}</span>
                <span className="tabular-nums">{usd(shown.total)}</span>
              </li>
            </ul>
          )}
        </Tip>
      ) : null}
    </div>
  );
}

/** O acumulado do mês: o gasto até hoje, a previsão até o fim e o orçamento como linha de referência. */
export function CumulativeLine({ points, budget, title }: { points: readonly CumulativePoint[]; budget?: number; title: string }): ReactNode {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const clipId = useId();
  const max = Math.max(0, budget ?? 0, ...points.map((point) => Math.max(point.actual ?? 0, point.forecast ?? 0)));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1]!;
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const y = (value: number): number => PAD.top + plotH - (value / top) * plotH;
  const x = (index: number): number => PAD.left + (points.length <= 1 ? plotW / 2 : (index / (points.length - 1)) * plotW);
  const line = (key: 'actual' | 'forecast'): string =>
    points
      .map((point, index) => (point[key] === undefined ? null : `${x(index)},${y(point[key]!)}`))
      .filter(Boolean)
      .map((each, index) => `${index === 0 ? 'M' : 'L'}${each}`)
      .join(' ');
  const lastActual = points.reduce((last, point, index) => (point.actual !== undefined ? index : last), -1);
  const lastForecast = points.length - 1;
  const every = Math.max(1, Math.ceil(points.length / Math.max(1, Math.floor(plotW / 56))));
  const shown = hover !== null ? points[hover] : undefined;
  const budgetLabel = budget !== undefined ? `${t.costs.cumulative.budget} ${usdShort(budget)}` : '';

  return (
    <div ref={ref} className="relative">
      <svg
        role="img"
        aria-label={title}
        width={width}
        height={HEIGHT}
        className="block"
        onMouseMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const at = ((event.clientX - box.left - PAD.left) / plotW) * (points.length - 1);
          setHover(Math.max(0, Math.min(points.length - 1, Math.round(at))));
        }}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={PAD.left} y={0} width={plotW} height={HEIGHT} />
          </clipPath>
        </defs>
        <Grid ticks={ticks} y={y} width={width} />
        {points.map((point, index) =>
          index % every === 0 ? (
            <text key={point.day} x={x(index)} y={HEIGHT - 8} textAnchor="middle" className="fill-muted-foreground text-[11px] tabular-nums" aria-hidden>
              {t.costs.daily.day(point.day)}
            </text>
          ) : null,
        )}
        {/* A linha de referência passa por baixo das linhas de dado, de ponta a ponta, com nome e valor. */}
        {budget !== undefined ? (
          <g aria-hidden>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(budget)} y2={y(budget)} stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="6 3 1.5 3" />
            {/* O nome fica no começo da linha: no fim, a previsão costuma passar por ali. */}
            <text x={PAD.left + 6} y={y(budget) - 6} textAnchor="start" className="fill-muted-foreground text-[11px] font-medium">
              {budgetLabel}
            </text>
          </g>
        ) : null}
        <g clipPath={`url(#${clipId})`}>
          <path d={line('forecast')} fill="none" stroke="var(--cost-copilot)" strokeWidth={2} strokeDasharray="6 4" strokeLinecap="round" strokeLinejoin="round" opacity={0.8} />
          <path d={line('actual')} fill="none" stroke="var(--cost-copilot)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </g>
        {lastActual >= 0 ? (
          <circle cx={x(lastActual)} cy={y(points[lastActual]!.actual!)} r={4} fill="var(--cost-copilot)" stroke="var(--card)" strokeWidth={2} aria-hidden />
        ) : null}
        {points[lastForecast]?.forecast !== undefined && lastForecast !== lastActual ? (
          <circle cx={x(lastForecast)} cy={y(points[lastForecast]!.forecast!)} r={4} fill="var(--card)" stroke="var(--cost-copilot)" strokeWidth={2} aria-hidden />
        ) : null}
        {hover !== null ? <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={y(0)} stroke="var(--border-strong)" strokeWidth={1} aria-hidden /> : null}
        <line x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} stroke="var(--border-strong)" strokeWidth={1} aria-hidden />
      </svg>
      {shown ? (
        <Tip x={x(hover!)} width={width}>
          <p className="font-medium">{t.costs.daily.day(shown.day)}</p>
          {shown.actual !== undefined ? (
            <p className="flex justify-between gap-2">
              <span>{t.costs.cumulative.actual}</span>
              <span className="tabular-nums">{usd(shown.actual)}</span>
            </p>
          ) : null}
          {shown.forecast !== undefined && shown.actual === undefined ? (
            <p className="flex justify-between gap-2">
              <span>{t.costs.cumulative.forecast}</span>
              <span className="tabular-nums">{usd(shown.forecast)}</span>
            </p>
          ) : null}
          {budget !== undefined ? (
            <p className="flex justify-between gap-2 text-muted-foreground">
              <span>{t.costs.cumulative.budget}</span>
              <span className="tabular-nums">{usd(budget)}</span>
            </p>
          ) : null}
        </Tip>
      ) : null}
    </div>
  );
}

/** Uma lista em barras horizontais: o nome, a barra (uma cor só) e o valor na ponta. */
export function BarList({
  rows,
  label,
}: {
  rows: ReadonlyArray<{ key: string; label: ReactNode; value: number; share: number; href?: string }>;
  label: string;
}): ReactNode {
  const max = Math.max(0, ...rows.map((row) => row.value));
  return (
    <ul aria-label={label} className="flex flex-col gap-2.5">
      {rows.map((row) => (
        <li key={row.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
          <span className="min-w-0 truncate text-sm">{row.label}</span>
          <span className="text-sm font-medium tabular-nums">
            {usd(row.value)} <span className="font-normal text-muted-foreground">· {t.costs.breakdown.share(row.share)}</span>
          </span>
          <span aria-hidden className="col-span-2 h-2 overflow-hidden rounded-full bg-muted">
            <span className="block h-full rounded-full" style={{ width: `${max > 0 ? Math.max(1.5, (row.value / max) * 100) : 0}%`, background: 'var(--cost-copilot)' }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Ver o gráfico ou a tabela com os mesmos números. */
export function ChartOrTable({ chart, table }: { chart: ReactNode; table: ReactNode }): ReactNode {
  const [asTable, setAsTable] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      {asTable ? <div className="max-h-80 overflow-auto rounded-md border border-border">{table}</div> : chart}
      <button
        type="button"
        onClick={() => setAsTable((value) => !value)}
        aria-pressed={asTable}
        className={cx('self-start rounded-sm text-caption text-muted-foreground underline-offset-2 hover:text-foreground hover:underline')}
      >
        {asTable ? t.costs.table.hide : t.costs.table.show}
      </button>
    </div>
  );
}
