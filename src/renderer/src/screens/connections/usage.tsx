import { BatteryMedium, PlugZap } from 'lucide-react';
import { useId, useMemo } from 'react';
import type { ReactNode } from 'react';
import { usageReport } from '@shared/domain/connections/usage';
import type { UsageLevel, UsageRow } from '@shared/domain/connections/usage';
import { startOfDay } from '@shared/kernel/time';
import { Panel, Pill, Switch, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { HelpTip } from '@/components/help';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const u = t.usage;

const TONE: Record<UsageLevel, Tone> = { ok: 'ok', near: 'warn', blocked: 'danger' };
const BAR: Record<UsageLevel, string> = { ok: 'bg-primary/70', near: 'bg-warning', blocked: 'bg-destructive' };

/** As 24 horas de um serviço em barrinhas; o leitor de tela ouve o resumo, não 24 números. */
function HourBars({ row }: { row: UsageRow }): ReactNode {
  const peak = Math.max(1, ...row.perHour);
  const busiest = row.perHour.indexOf(Math.max(...row.perHour));
  const summary = `${u.columns.day}: ${u.calls(row.perHour.reduce((sum, each) => sum + each, 0))}. ${u.hourBar(23 - busiest, row.perHour[busiest] ?? 0)}.`;
  return (
    <div role="img" aria-label={summary} className="flex h-8 w-full min-w-[9rem] max-w-[14rem] items-end gap-px">
      {row.perHour.map((count, index) => (
        <span
          key={index}
          title={u.hourBar(23 - index, count)}
          className={cx('flex-1 rounded-[1px]', count === 0 ? 'bg-muted' : index === 23 ? BAR[row.level] : 'bg-muted-foreground/45')}
          style={{ height: `${count === 0 ? 8 : Math.max(12, Math.round((count / peak) * 100))}%` }}
        />
      ))}
    </div>
  );
}

function Status({ row }: { row: UsageRow }): ReactNode {
  return (
    <div className="flex flex-col items-start gap-1">
      <Pill tone={TONE[row.level]}>
        {u.level[row.level]}
        {row.waitUntil ? ` ${u.waitUntil(new Date(row.waitUntil))}` : ''}
      </Pill>
      {row.share !== undefined ? <span className="text-caption text-muted-foreground">{u.share(row.share)}</span> : null}
      {row.throttled24h > 0 ? <span className="text-caption text-muted-foreground">{u.throttled(row.throttled24h)}</span> : null}
    </div>
  );
}

/**
 * "Quanto o Maestro consulta", em Conexões: quantos pedidos o app fez a cada
 * serviço na última hora e hoje, as 24 horas em barrinhas e quão perto do
 * limite cada serviço disse que está. Embaixo, a chave de conferir menos na
 * bateria. Em tela estreita, cada serviço vira um cartão.
 */
/** A linha que fica na tela (0.128.0): o nome, o selo de quão perto do limite e os totais; o painel abre no modal. */
export function UsageSummary(): ReactNode {
  const { fullSnapshot: snapshot, now } = useApp();
  const report = useMemo(() => usageReport(snapshot.requestUsage, now, startOfDay(now)), [snapshot.requestUsage, now]);
  return (
    <>
      {report.level !== 'ok' ? <Pill tone={TONE[report.level]}>{u.level[report.level]}</Pill> : null}
      {report.rows.length > 0 ? <span className="tabular-nums">{u.totals(report.totalLastHour, report.totalToday)}</span> : null}
    </>
  );
}

export function UsagePanel(): ReactNode {
  const { api, fullSnapshot: snapshot, now, notify } = useApp();
  const titleId = useId();
  const batteryId = useId();
  const report = useMemo(() => usageReport(snapshot.requestUsage, now, startOfDay(now)), [snapshot.requestUsage, now]);
  const paceOnBattery = snapshot.settings.paceOnBattery !== false;
  const anyPaced = report.rows.some((row) => row.level !== 'ok');

  return (
    <Panel aria-labelledby={titleId} data-tour="usage">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 px-5 pt-4">
        <div className="min-w-0 flex-1 basis-72">
          <h2 id={titleId} className="flex flex-wrap items-center gap-2 font-sans text-[0.9375rem] font-semibold">
            {u.title}
            <HelpTip topic="usage" />
            {report.level !== 'ok' ? <Pill tone={TONE[report.level]}>{u.level[report.level]}</Pill> : null}
          </h2>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">{u.intro}</p>
        </div>
        {report.rows.length > 0 ? <p className="text-sm font-medium tabular-nums">{u.totals(report.totalLastHour, report.totalToday)}</p> : null}
      </header>

      {report.rows.length === 0 ? (
        <p className="px-5 pt-3 text-sm text-muted-foreground">{u.nothing}</p>
      ) : (
        <>
          {/* Tela larga: uma tabela. */}
          <table className="mt-3 hidden w-full border-t border-border text-sm md:table">
            <caption className="sr-only">{u.title}</caption>
            <thead>
              <tr className="text-left text-caption text-muted-foreground">
                <th scope="col" className="px-5 py-2 font-medium">{u.columns.service}</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">{u.columns.lastHour}</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">{u.columns.today}</th>
                <th scope="col" className="px-3 py-2 font-medium">{u.columns.day}</th>
                <th scope="col" className="px-5 py-2 font-medium">{u.columns.status}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border border-t border-border">
              {report.rows.map((row) => (
                <tr key={row.service} data-usage={row.service}>
                  <th scope="row" className="px-5 py-3 text-left font-medium">{u.service[row.service]}</th>
                  <td className="px-3 py-3 text-right tabular-nums">{row.lastHour.toLocaleString('pt-BR')}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{row.today.toLocaleString('pt-BR')}</td>
                  <td className="px-3 py-3"><HourBars row={row} /></td>
                  <td className="px-5 py-3"><Status row={row} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {/* Tela estreita: um cartão por serviço. */}
          <ul className="mt-3 divide-y divide-border border-t border-border md:hidden">
            {report.rows.map((row) => (
              <li key={row.service} className="flex flex-col gap-2 px-5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{u.service[row.service]}</span>
                  <Status row={row} />
                </div>
                <p className="text-sm tabular-nums text-muted-foreground">{u.totals(row.lastHour, row.today)}</p>
                <HourBars row={row} />
              </li>
            ))}
          </ul>
        </>
      )}

      <footer className="mt-1 flex flex-col gap-3 border-t border-border px-5 py-4">
        {anyPaced ? <p className="text-sm text-muted-foreground">{u.pace.near}</p> : null}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <p className="flex min-w-0 flex-1 basis-72 items-start gap-2 text-sm">
            {report.onBattery ? <BatteryMedium aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" /> : <PlugZap aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
            <span>{report.onBattery && paceOnBattery ? u.battery.on : u.battery.off}</span>
          </p>
          <label className="flex items-center gap-3 text-sm">
            <span id={batteryId}>{u.battery.label}</span>
            <Switch labelledBy={batteryId} checked={paceOnBattery} onChange={(on) => void api.saveSettings({ paceOnBattery: on }).catch((error: unknown) => notify(error instanceof Error ? error.message : String(error)))} />
          </label>
        </div>
        <p className="text-caption text-muted-foreground">{snapshot.isSampleData ? u.desktopOnly : u.since(report.since)}</p>
      </footer>
    </Panel>
  );
}
