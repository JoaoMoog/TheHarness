import { Target } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { forecasts } from '@shared/domain/control/room';
import type { Forecast } from '@shared/domain/control/room';
import { dueInfo } from '@shared/presentation/format/dates';
import { Panel, cx } from '@/components/kit';
import { Pager } from '@/components/pager';
import { pageOf } from '@shared/kernel/page';
import { useApp } from '@/lib/app';
import { EmptyState } from '@/components/help';
import { t } from '@/textos';
import { RoomHeader, c, cardRef } from './shared';

/* ------------------------------------------------------ previsão de prazo */

const FORECAST_STYLE: Record<Forecast['status'], string> = {
  'on-track': 'bg-success-soft text-success',
  attention: 'bg-warning-soft text-warning',
  risk: 'bg-destructive-soft text-destructive',
};

const FORECAST_BAR: Record<Forecast['status'], string> = { 'on-track': 'bg-success', attention: 'bg-warning', risk: 'bg-destructive' };

function forecastLine(forecast: Forecast, now: Date): string {
  const f = c.forecast;
  const reason = forecast.reason;
  switch (reason.kind) {
    case 'overdue':
      return f.overdue(cardRef(reason.task), reason.days);
    case 'broken':
      return f.broken(reason.pipeline);
    case 'stalled':
      return f.stalled(cardRef(reason.task), reason.days, dueInfo(reason.dueOn, now).day);
    case 'due-soon-not-started':
      return f.notStarted(cardRef(reason.task), reason.days);
    case 'fine':
      return f.fine(reason.doing, reason.lastDue ? dueInfo(reason.lastDue, now).day : null);
  }
}

/** Quantos projetos cabem numa página da previsão. */
const FORECAST_PAGE = 5;

export function Forecasts(): ReactNode {
  const { snapshot, now, systemId } = useApp();
  const items = useMemo(() => forecasts(snapshot, now, systemId), [snapshot, now, systemId]);
  const [page, setPage] = useState(0);
  const shown = pageOf(items, page, FORECAST_PAGE);
  const id = useId();
  const f = c.forecast;
  return (
    <Panel aria-labelledby={id} data-tour="forecasts" className="gap-0 py-0">
      <RoomHeader id={id} icon={<Target aria-hidden className="size-3.5 text-kind-release" />} title={f.title} hint={f.hint} help="forecasts" />
      {items.length === 0 ? (
        <EmptyState needs={['azure']} connectText={t.help.empty.blocks.forecasts} quietText={t.help.empty.quiet.forecasts} />
      ) : (
        <div className="pb-1">
        <ul className="divide-y divide-border">
          {shown.items.map((item) => (
            <li key={item.system.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className={cx('w-24 shrink-0 rounded-sm px-1.5 py-0.5 text-center text-[0.6875rem] font-bold tracking-[0.04em] uppercase', FORECAST_STYLE[item.status])}>{f.status[item.status]}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{item.system.name}</span>
                <span className="block truncate text-caption text-muted-foreground">{forecastLine(item, now)}</span>
              </span>
              <span className="flex w-20 shrink-0 flex-col items-end gap-1" aria-label={f.done(item.percent)}>
                <span className="font-mono text-sm tabular-nums">{item.percent}%</span>
                <span aria-hidden className="h-1 w-full overflow-hidden rounded-full bg-muted">
                  <span className={cx('block h-full rounded-full', FORECAST_BAR[item.status])} style={{ width: `${item.percent}%` }} />
                </span>
              </span>
            </li>
          ))}
        </ul>
        <div className="px-3 pb-2">
          <Pager label={f.title} page={shown} onPage={setPage} className="pt-1" />
        </div>
        </div>
      )}
    </Panel>
  );
}
