import { CalendarClock, Copy, ExternalLink, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { CardForecast } from '@shared/domain/tasks/forecast';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Disclosure, Modal } from '@/components/kit';
import { Spinner } from '@/components/ui/spinner';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * "Quando fica pronto?" (ideia 8, 15/12): para uma feature, épico ou
 * iniciativa, o Maestro lê os cards de ponta que faltam e o ritmo real do time
 * nos últimos dois meses e roda milhares de simulações (Monte Carlo) aqui
 * mesmo. Mostra a data com 85% e com 50% de chance, a curva e "Como calculei".
 * Sem IA, sem custo; "Copiar para o gestor" só copia o texto.
 */

const f = t.forecast;

type Loaded = { kind: 'loading' } | { kind: 'failed'; problem: string } | { kind: 'ready'; data: CardForecast };

function weekday(day: string): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat('pt-BR', { weekday: 'short' }).format(new Date(year, month - 1, date)).replace('.', '');
}

function BigDate({ percent, day, strong }: { percent: number; day: string; strong?: boolean }): ReactNode {
  return (
    <div className={strong ? 'flex flex-col gap-0.5 rounded-md border border-primary/40 bg-primary/5 p-3' : 'flex flex-col gap-0.5 rounded-md border border-border p-3'} data-forecast-p={percent}>
      <span className="text-caption text-muted-foreground">{f.chance(percent)}</span>
      <span className="text-2xl font-semibold tabular-nums">
        {f.day(day)} <span className="text-sm font-normal text-muted-foreground">{weekday(day)}</span>
      </span>
    </div>
  );
}

/** A curva: quantas simulações terminaram em cada dia, com 50% e 85% marcados. */
function Curve({ data }: { data: CardForecast }): ReactNode {
  const { curve, p50, p85 } = data.forecast;
  if (curve.length === 0) return null;
  const top = Math.max(1, ...curve.map((point) => point.runs));
  return (
    <figure className="flex flex-col gap-1.5">
      <figcaption className="text-caption text-muted-foreground">{f.curve}</figcaption>
      <div className="flex h-24 items-end gap-px" role="img" aria-label={f.summary(data.card.title, p85 ?? '', p50 ?? '')}>
        {curve.map((point) => (
          <div
            key={point.day}
            title={`${f.day(point.day)}: ${point.runs}`}
            className={point.day === p85 ? 'flex-1 rounded-t-[2px] bg-primary' : point.day === p50 ? 'flex-1 rounded-t-[2px] bg-primary/70' : point.day < (p50 ?? '') ? 'flex-1 rounded-t-[2px] bg-primary/30' : 'flex-1 rounded-t-[2px] bg-muted-foreground/30'}
            style={{ height: `${Math.max(3, (point.runs / top) * 100)}%` }}
          />
        ))}
      </div>
      <div className="flex justify-between text-caption text-muted-foreground tabular-nums" aria-hidden>
        <span>{f.day(curve[0]!.day)}</span>
        <span>{f.day(curve.at(-1)!.day)}</span>
      </div>
    </figure>
  );
}

function Weeks({ weeks }: { weeks: number[] }): ReactNode {
  const top = Math.max(1, ...weeks);
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-caption text-muted-foreground">{f.weeks}</p>
      <ol className="flex h-14 items-end gap-1" aria-label={f.weeks}>
        {weeks.map((count, index) => (
          <li key={index} className="flex flex-1 flex-col items-center gap-0.5">
            <span className="text-[10px] tabular-nums text-muted-foreground">{count}</span>
            <span className="w-full rounded-t-[2px] bg-kind-card/60" style={{ height: `${Math.max(2, (count / top) * 36)}px` }} />
          </li>
        ))}
      </ol>
    </div>
  );
}

export function ForecastDialog({ cardId, title }: { cardId: number; title?: string }): ReactNode {
  const { api, now, close, notify } = useApp();
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (fresh: boolean): Promise<void> => {
      setBusy(true);
      try {
        const data = await api.forecastCard(cardId, fresh ? { fresh: true } : undefined);
        setLoaded({ kind: 'ready', data });
      } catch (error) {
        setLoaded({ kind: 'failed', problem: error instanceof Error ? error.message : String(error) });
      } finally {
        setBusy(false);
      }
    },
    [api, cardId],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  const data = loaded.kind === 'ready' ? loaded.data : null;
  const forecast = data?.forecast;
  const name = data?.card.title ?? title ?? `#${cardId}`;

  async function copy(): Promise<void> {
    if (!data || !forecast?.p50 || !forecast.p85 || !forecast.p95) return;
    const text = f.managerText(data.card.title, forecast.p50, forecast.p85, forecast.p95, forecast.remaining, forecast.total);
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    notify(f.copied);
  }

  const footer = (
    <>
      {data ? <span className="mr-auto text-caption text-muted-foreground">{f.readAt(timeAgo(data.readAt, now))}</span> : null}
      <Button variant="secondary" busy={busy && loaded.kind !== 'loading'} disabled={loaded.kind === 'loading'} icon={<RotateCcw aria-hidden className="size-4" />} onClick={() => void load(true)}>
        {f.readAgain}
      </Button>
      {forecast?.p85 ? (
        <Button variant="primary" icon={<Copy aria-hidden className="size-4" />} onClick={() => void copy()} data-autofocus>
          {f.copy}
        </Button>
      ) : (
        <Button variant="primary" onClick={close} data-autofocus>
          {t.common.close}
        </Button>
      )}
    </>
  );

  return (
    <Modal title={f.title} kind="card" width="lg" onClose={close} footer={footer}>
      <div className="flex flex-col gap-4" data-forecast={loaded.kind}>
        <div className="flex min-w-0 items-start justify-between gap-2">
          <p className="min-w-0 font-medium">
            <span className="text-muted-foreground">#{cardId} </span>
            {name}
          </p>
          {data?.card.url ? (
            <a href={data.card.url} target="_blank" rel="noreferrer" className="flex shrink-0 items-center gap-1 text-caption text-muted-foreground hover:text-foreground">
              <ExternalLink aria-hidden className="size-3.5" />
              Azure
            </a>
          ) : null}
        </div>
        {loaded.kind === 'loading' ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
            <Spinner className="size-4" />
            {f.loading}
          </p>
        ) : loaded.kind === 'failed' ? (
          <p className="text-sm text-warning">
            {f.failed} {loaded.problem}
          </p>
        ) : forecast && data ? (
          <>
            {forecast.total === 0 ? (
              <p className="text-sm text-muted-foreground">{f.noCards}</p>
            ) : forecast.finished ? (
              <p className="text-sm text-success">{f.finished}</p>
            ) : forecast.noPace || !forecast.p50 || !forecast.p85 ? (
              <p className="text-sm text-muted-foreground">{f.noPace}</p>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <BigDate percent={85} day={forecast.p85} strong />
                  <BigDate percent={50} day={forecast.p50} />
                </div>
                <p className="flex items-center gap-2 text-sm">
                  <CalendarClock aria-hidden className="size-4 text-muted-foreground" />
                  {f.left(forecast.remaining, forecast.total)}
                </p>
                <Curve data={data} />
              </>
            )}
            {data.people.length > 0 && !forecast.finished ? (
              <section className="flex flex-col gap-1" aria-label={f.people}>
                <h3 className="text-sm font-semibold">{f.people}</h3>
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  {data.people.slice(0, 8).map((person) => (
                    <li key={person.name || '-'}>
                      {person.name || f.nobody} <span className="tabular-nums text-muted-foreground">{person.count}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <Disclosure summary={f.how}>
              <div className="flex flex-col gap-3 pt-2">
                <p className="text-sm text-muted-foreground">{f.howText(forecast.runs, data.days, data.closedInPace, forecast.perDay.toLocaleString('pt-BR', { maximumFractionDigits: 1 }))}</p>
                <Weeks weeks={forecast.weeks} />
              </div>
            </Disclosure>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
