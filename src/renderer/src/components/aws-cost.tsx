import { CircleDollarSign, TrendingUp } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { costBySystem, costConfig, costJumps } from '@shared/domain/delivery/aws-cost';
import type { SystemCost } from '@shared/domain/delivery/aws-cost';
import { pageOf } from '@shared/kernel/page';
import { Button, Panel } from '@/components/kit';
import { HelpTip } from '@/components/help';
import { Pager } from '@/components/pager';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { writeRemembered } from '@/lib/remembered';
import { t } from '@/textos';

const PAGE = 6;

/** Um gráfico pequeno de barras: o custo por dia dos últimos 14 dias, a última semana mais forte. */
function DailyBars({ daily, label }: { daily: readonly number[]; label: string }): ReactNode {
  const top = Math.max(...daily, 0);
  if (top <= 0) return null;
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${daily.length * 6} 24`} className="h-6 w-21 shrink-0" preserveAspectRatio="none">
      {daily.map((value, index) => {
        const height = Math.max(1, (value / top) * 24);
        return (
          <rect
            key={index}
            x={index * 6}
            y={24 - height}
            width={4}
            height={height}
            rx={1}
            className={index >= daily.length - 7 ? 'fill-primary' : 'fill-muted-foreground/40'}
          />
        );
      })}
    </svg>
  );
}

function CostRow({ cost, unit }: { cost: SystemCost; unit: string }): ReactNode {
  const c = t.awsCost;
  const name = cost.tag === '' ? c.noTag : (cost.system?.name ?? cost.tag);
  const rising = (cost.change ?? 0) >= 20;
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 font-medium break-words">{name}</span>
          {cost.tag !== '' && !cost.system ? <span className="text-caption text-muted-foreground">{c.unknownSystem}</span> : null}
        </div>
        <p className="text-caption text-muted-foreground">
          <span className="font-medium text-foreground tabular-nums">{c.money(cost.week, unit)}</span>
          {cost.change !== undefined ? (
            <span className={rising ? 'ml-2 inline-flex items-center gap-0.5 font-medium text-destructive' : 'ml-2'}>
              {rising ? <TrendingUp aria-hidden className="size-3" /> : null}
              {c.change(cost.change)}
            </span>
          ) : null}
        </p>
      </div>
      <DailyBars daily={cost.daily} label={c.chart(name)} />
    </li>
  );
}

/**
 * "Custo da AWS" por sistema, em Inteligência › Custos: quanto cada sistema
 * custou na última semana pelo Cost Explorer (a tag de custo diz de qual
 * sistema é cada recurso), e os aumentos que vieram logo depois de uma Subida.
 * Some sem a tag configurada. Na Sala fica só o resumo (`AwsCostPanel`).
 */
export function AwsWeekPanel(): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const c = t.awsCost;
  const id = useId();
  const reading = snapshot.awsCost;
  const config = costConfig(snapshot.variables);
  const costs = useMemo(() => (reading ? costBySystem(reading, snapshot) : []), [reading, snapshot]);
  const jumps = useMemo(() => (reading ? costJumps(reading, snapshot, config.alertPercent, now) : []), [reading, snapshot, config.alertPercent, now]);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  if (!config.tagKey && !reading) return null;

  async function readNow(): Promise<void> {
    setBusy(true);
    try {
      await api.refreshAwsCost();
      notify(c.refreshed);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  const unit = reading?.unit ?? 'USD';
  const shown = pageOf(costs, page, PAGE);
  const estimated = reading?.days.some((day) => day.estimated) ?? false;
  const jumpName = (jump: (typeof jumps)[number]): string => jump.system?.name ?? jump.tag;

  return (
    <Panel aria-labelledby={id} className="gap-0 py-0">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 pt-3.5 pb-1">
        <span className="flex items-center gap-1">
          <h2 id={id} className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <CircleDollarSign aria-hidden className="size-3.5 text-primary" />
            {c.weekTitle}
          </h2>
          <HelpTip topic="awsCost" />
        </span>
        <Button size="sm" variant="ghost" busy={busy} disabled={!config.tagKey} onClick={() => void readNow()}>
          {c.refresh}
        </Button>
      </header>
      <p className="px-4 pb-2 text-caption text-muted-foreground">
        {reading ? `${c.week} · ${c.readAt(reading.at)}` : config.tagKey ? c.reading : c.needsTag}
      </p>
      {reading?.problem ? <p className="px-4 pb-3 text-sm text-destructive">{c.problem(reading.problem)}</p> : null}

      {jumps.length > 0 ? (
        <section aria-label={c.jumpsTitle} className="mx-4 mb-3 flex flex-col gap-1.5 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5">
          <h3 className="text-xs font-semibold text-warning">{c.jumpsTitle}</h3>
          <ul className="flex flex-col gap-1.5">
            {jumps.map((jump) => (
              <li key={`${jump.release.id}-${jump.tag}`} className="flex flex-col text-sm">
                <span className="font-medium">{c.jump(jumpName(jump), jump.percent, jump.since)}</span>
                <span className="text-caption text-muted-foreground">
                  {c.jumpDetail(jump.release.name, c.perDay(jump.before, unit), c.perDay(jump.after, unit))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {reading && !reading.problem && costs.length === 0 ? <p className="px-4 pb-3 text-sm text-muted-foreground">{c.empty}</p> : null}

      {shown.items.length > 0 ? (
        <ul className="flex flex-col divide-y divide-border border-t border-border">
          {shown.items.map((cost) => (
            <CostRow key={cost.tag} cost={cost} unit={unit} />
          ))}
        </ul>
      ) : null}
      {costs.length > PAGE ? (
        <div className="border-t border-border px-4 py-2">
          <Pager label={c.page} page={shown} onPage={setPage} />
        </div>
      ) : null}
      {reading ? (
        <p className="border-t border-border px-4 py-2 text-caption text-muted-foreground">
          {estimated ? `${c.estimated} ` : ''}
          {c.costNote}
        </p>
      ) : null}
    </Panel>
  );
}

/**
 * O bloco "Custo da AWS" da Sala, desde a 0.29.0: só o total da semana e os
 * aumentos depois de uma Subida (o que pede atenção), com o caminho para o
 * detalhe por sistema em Custos, onde fica todo o custo do app.
 */
export function AwsCostPanel(): ReactNode {
  const { snapshot, now } = useApp();
  const c = t.awsCost;
  const id = useId();
  const reading = snapshot.awsCost;
  const config = costConfig(snapshot.variables);
  const costs = useMemo(() => (reading ? costBySystem(reading, snapshot) : []), [reading, snapshot]);
  const jumps = useMemo(() => (reading ? costJumps(reading, snapshot, config.alertPercent, now) : []), [reading, snapshot, config.alertPercent, now]);
  if (!config.tagKey && !reading) return null;
  const unit = reading?.unit ?? 'USD';
  const week = costs.reduce((sum, cost) => sum + cost.week, 0);
  return (
    <Panel aria-labelledby={id} data-tour="awsCost" className="gap-0 py-0">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 pt-3.5 pb-1">
        <span className="flex items-center gap-1">
          <h2 id={id} className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <CircleDollarSign aria-hidden className="size-3.5 text-primary" />
            {c.title}
          </h2>
          <HelpTip topic="awsCost" />
        </span>
      </header>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pb-3">
        <p className="text-sm text-muted-foreground">
          {reading && !reading.problem ? (
            <>
              {c.week}: <span className="text-base font-semibold text-foreground tabular-nums">{c.money(week, unit)}</span>
            </>
          ) : reading?.problem ? (
            c.problem(reading.problem)
          ) : config.tagKey ? (
            c.reading
          ) : (
            c.needsTag
          )}
        </p>
        {/* Em Custos a AWS fica recolhida (18/12): quem vem por aqui quer ver ela aberta. */}
        <a href={hrefFor({ screen: 'costs' })} onClick={() => writeRemembered('custos-aws', 'open')} className="text-sm font-medium text-primary hover:underline">
          {c.seeInCosts}
        </a>
      </div>
      {jumps.length > 0 ? (
        <section aria-label={c.jumpsTitle} className="mx-4 mb-3 flex flex-col gap-1.5 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5">
          <h3 className="text-xs font-semibold text-warning">{c.jumpsTitle}</h3>
          <ul className="flex flex-col gap-1">
            {jumps.map((jump) => (
              <li key={`${jump.release.id}-${jump.tag}`} className="text-sm font-medium">
                {c.jump(jump.system?.name ?? jump.tag, jump.percent, jump.since)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </Panel>
  );
}
