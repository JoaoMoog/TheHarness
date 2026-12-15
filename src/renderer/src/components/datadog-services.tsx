import { Activity, ExternalLink, TrendingUp } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { DatadogServiceHealth } from '@shared/domain/model';
import { appBase, errorsRising, serviceLogsLink, serviceNeedsAttention } from '@shared/domain/delivery/datadog';
import { pageOf } from '@shared/kernel/page';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Panel, Pill, Segmented } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { HelpTip } from '@/components/help';
import { Pager } from '@/components/pager';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const PAGE = 6;

const STATE_TONE: Record<DatadogServiceHealth['state'], Tone> = { alert: 'danger', warn: 'warn', nodata: 'neutral', ok: 'ok' };

const needsAttention = (service: DatadogServiceHealth): boolean => serviceNeedsAttention(service);

type Filter = 'attention' | 'all';

function ServiceRow({ service, site, env }: { service: DatadogServiceHealth; site: string; env?: string }): ReactNode {
  const d = t.datadog;
  const rising = errorsRising(service);
  return (
    <li className="flex flex-col gap-1 px-4 py-2.5 sm:flex-row sm:items-start sm:gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 font-medium break-words">{service.name}</span>
          <Pill tone={STATE_TONE[service.state]}>{d.state[service.state]}</Pill>
        </div>
        <p className="text-caption text-muted-foreground">
          {service.monitors > 0 ? d.monitors(service.monitors) : d.noMonitors}
          {service.errors !== undefined ? (
            <>
              {' · '}
              <span className={rising ? 'font-medium text-destructive' : undefined}>{service.errors > 0 ? d.errors(service.errors) : d.noErrors}</span>
              {rising ? (
                <span className="ml-1 inline-flex items-center gap-0.5 text-destructive">
                  <TrendingUp aria-hidden className="size-3" />
                  {d.rising(service.errorsBefore ?? 0)}
                </span>
              ) : null}
            </>
          ) : null}
        </p>
        {service.firing.length > 0 ? (
          <p className="text-caption [overflow-wrap:anywhere]">
            <span className="text-muted-foreground">{d.firing}</span> {service.firing.slice(0, 3).join(' · ')}
            {service.firing.length > 3 ? ` +${service.firing.length - 3}` : ''}
          </p>
        ) : null}
      </div>
      {(service.errors ?? 0) > 0 || service.state !== 'ok' ? (
        <a
          href={serviceLogsLink(site, service.name, env)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={d.openLogsNamed(service.name)}
          className="inline-flex shrink-0 items-center gap-1 self-start text-caption font-medium underline underline-offset-2"
        >
          <ExternalLink aria-hidden className="size-3" />
          {d.openLogs}
        </a>
      ) : null}
    </li>
  );
}

/**
 * "Serviços no Datadog" na Sala: cada serviço com o pior estado dos monitores
 * e os erros da última hora. Os que pedem atenção vêm primeiro (e, quando há
 * algum, só eles, com "Todos" a um clique). Some sem o Datadog conectado.
 */
export function DatadogServices({ switcher }: { switcher?: ReactNode } = {}): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const d = t.datadog;
  const id = useId();
  const reading = snapshot.datadog;
  const services = useMemo(() => reading?.services ?? [], [reading]);
  const attention = useMemo(() => services.filter(needsAttention), [services]);
  const [chosen, setChosen] = useState<Filter | null>(null);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const connected = snapshot.connections.some((each) => each.id === 'datadog' && each.status === 'connected');
  if (!connected && !reading) return null;

  const filter: Filter = chosen ?? (attention.length > 0 ? 'attention' : 'all');
  const list = filter === 'attention' ? attention : services;
  const shown = pageOf(list, page, PAGE);
  const count = (state: DatadogServiceHealth['state']): number => services.filter((each) => each.state === state).length;

  async function readNow(): Promise<void> {
    setBusy(true);
    try {
      await api.refreshDatadog();
      notify(d.readDone);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel aria-labelledby={id} data-tour="services" className="gap-0 py-0">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 pt-3.5 pb-1">
        <span className="flex items-center gap-1">
          <h2 id={id} className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Activity aria-hidden className="size-3.5 text-primary" />
            {d.title}
          </h2>
          <HelpTip topic="services" />
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" busy={busy} onClick={() => void readNow()}>
            {d.readNow}
          </Button>
          {switcher}
        </span>
      </header>
      <p className="px-4 pb-2 text-caption text-muted-foreground">
        {services.length > 0 ? d.summary(count('alert'), count('warn'), count('ok'), count('nodata')) : null}
        {reading?.env ? `${services.length > 0 ? ' · ' : ''}${d.env(reading.env)}` : null}
        {reading?.readAt ? ` · ${d.read(timeAgo(reading.readAt, now))}` : null}
      </p>
      {reading?.problem ? <p className="px-4 pb-2 text-caption text-destructive">{d.problem(reading.problem)}</p> : null}
      {reading?.logs === 'no-access' ? <p className="px-4 pb-2 text-caption text-muted-foreground">{d.noLogs}</p> : null}
      {services.length === 0 ? (
        <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">{reading ? d.empty : d.readNow}</p>
      ) : (
        <>
          {attention.length > 0 && attention.length < services.length ? (
            <div className="px-4 pb-2">
              <Segmented
                size="sm"
                label={d.filterLabel}
                value={filter}
                options={[
                  { value: 'attention', label: `${d.filter.attention} (${attention.length})` },
                  { value: 'all', label: `${d.filter.all} (${services.length})` },
                ]}
                onChange={(value) => {
                  setChosen(value);
                  setPage(0);
                }}
              />
            </div>
          ) : null}
          {attention.length === 0 ? <p className="px-4 pb-2 text-caption text-success">{d.allCalm}</p> : null}
          <ul className="divide-y divide-border border-t border-border">
            {shown.items.map((service) => (
              <ServiceRow key={service.name} service={service} site={reading?.site ?? 'datadoghq.com'} {...(reading?.env ? { env: reading.env } : {})} />
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
            <Pager label={d.title} page={shown} onPage={setPage} />
            <a
              href={`${appBase(reading?.site ?? 'datadoghq.com')}/monitors/manage`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-caption font-medium underline underline-offset-2"
            >
              <ExternalLink aria-hidden className="size-3" />
              {d.openMonitors}
            </a>
          </div>
        </>
      )}
    </Panel>
  );
}
