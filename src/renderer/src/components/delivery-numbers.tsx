import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { doraReport, worstSystem } from '@shared/domain/delivery/dora';
import type { DoraPeriod, DoraRelease } from '@shared/domain/delivery/dora';
import { doraDuration } from '@shared/presentation/textos-dezembro';
import { shortDate } from '@shared/presentation/format/dates';
import { pageOf } from '@shared/kernel/page';
import { Modal, Panel, PanelHeader, Pill } from '@/components/kit';
import { Pager } from '@/components/pager';
import { StatTile } from '@/components/stat-tile';
import type { StatDelta } from '@/components/stat-tile';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * Os 4 números de entrega (ideia 11, dez/2026), no alto do Aprender: Subidas
 * por semana, do código até produção, quantas deram problema e quanto tempo
 * para voltar ao normal. Clicar num número abre, num modal, as Subidas que
 * contam nele. Segue o sistema escolhido no alto do app.
 */

type Metric = 'perWeek' | 'lead' | 'failure' | 'restore';
const RELEASES_PAGE = 8;

function relative(now: number, before: number, upIsGood: boolean): StatDelta | undefined {
  const d = t.dora.delta;
  if (before === 0) return undefined;
  const change = (now - before) / before;
  const pct = `${Math.abs(Math.round(change * 100))}%`;
  return { change, upIsGood, text: Math.abs(change) < 0.005 ? d.same : change > 0 ? d.more(pct) : d.less(pct) };
}

function points(now: number | null, before: number | null): StatDelta | undefined {
  if (now === null || before === null) return undefined;
  const change = now - before;
  return { change, upIsGood: false, text: Math.abs(change) < 0.005 ? t.dora.delta.same : t.dora.delta.points(change) };
}

export function DeliveryNumbersPanel(): ReactNode {
  const { snapshot, now, systemId } = useApp();
  const d = t.dora;
  const headingId = useId();
  const [open, setOpen] = useState<Metric | null>(null);
  const report = useMemo(() => doraReport(snapshot, now, systemId), [snapshot, now, systemId]);
  const { current, previous } = report;
  const worst = worstSystem(report);
  const worstName = worst ? (snapshot.systems.find((system) => system.id === worst.systemId)?.name ?? worst.systemId) : null;

  const tiles: Array<{ metric: Metric; label: string; value: string; delta?: StatDelta; hint: string; tone?: 'warn' | 'danger' }> = [
    {
      metric: 'perWeek',
      label: d.perWeek,
      value: current.perWeek.toLocaleString('pt-BR', { maximumFractionDigits: 1 }),
      ...(relative(current.perWeek, previous.perWeek, true) ? { delta: relative(current.perWeek, previous.perWeek, true)! } : {}),
      hint: d.hint.perWeek(current.releases.length),
    },
    {
      metric: 'lead',
      label: d.lead,
      value: current.leadHours === null ? d.none : doraDuration(current.leadHours),
      ...(current.leadHours !== null && previous.leadHours ? { delta: relative(current.leadHours, previous.leadHours, false)! } : {}),
      hint: d.hint.lead(current.leadTasks),
    },
    {
      metric: 'failure',
      label: d.failure,
      value: current.failureRate === null ? d.none : `${Math.round(current.failureRate * 100)}%`,
      ...(points(current.failureRate, previous.failureRate) ? { delta: points(current.failureRate, previous.failureRate)! } : {}),
      hint: d.hint.failure(current.troubled, current.releases.length),
      ...(current.failureRate !== null && current.failureRate >= 0.15 ? { tone: 'warn' as const } : {}),
    },
    {
      metric: 'restore',
      label: d.restore,
      value: current.restoreMinutes === null ? d.none : doraDuration(current.restoreMinutes / 60),
      ...(current.restoreMinutes !== null && previous.restoreMinutes ? { delta: relative(current.restoreMinutes, previous.restoreMinutes, false)! } : {}),
      hint: d.hint.restore(current.restored),
    },
  ];

  // Sem subida ainda (0.128.0): uma linha fina no lugar da caixa com parágrafo; a explicação fica no "?".
  if (report.empty)
    return (
      <p data-tour="delivery-numbers" data-delivery-empty className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{d.title}</span>
        <span>· {d.empty}</span>
      </p>
    );
  return (
    <Panel aria-labelledby={headingId} data-tour="delivery-numbers">
      <PanelHeader id={headingId} title={d.title} />
      <div className="flex flex-col gap-4 px-5 pb-5">
        <p className="max-w-[70ch] text-sm text-muted-foreground">{d.intro}</p>
        {report.empty ? (
          <p className="rounded-md border border-dashed border-border-strong px-4 py-3 text-sm text-muted-foreground">{d.empty}</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              {tiles.map((tile) => (
                <StatTile key={tile.metric} label={tile.label} value={tile.value} {...(tile.delta ? { delta: tile.delta } : {})} {...(tile.tone ? { tone: tile.tone } : {})}>
                  {tile.hint ? <p className="text-caption text-muted-foreground">{tile.hint}</p> : null}
                  <button
                    type="button"
                    onClick={() => setOpen(tile.metric)}
                    aria-label={d.seeReleases(tile.label)}
                    className="mt-auto inline-flex items-center gap-0.5 self-start pt-1 text-caption font-medium underline decoration-border-strong underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {d.seeShort}
                    <ChevronRight aria-hidden className="size-3.5" />
                  </button>
                </StatTile>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">{worst && worstName ? d.worst(worst.troubled, worstName) : d.allGood}</p>
          </>
        )}
      </div>
      {open ? <ReleasesModal label={tiles.find((tile) => tile.metric === open)!.label} period={current} metric={open} onClose={() => setOpen(null)} /> : null}
    </Panel>
  );
}

/** As Subidas que contam num número: no "Deram problema", as com problema primeiro. */
function ReleasesModal({ label, period, metric, onClose }: { label: string; period: DoraPeriod; metric: Metric; onClose: () => void }): ReactNode {
  const d = t.dora;
  const [page, setPage] = useState(0);
  const list: DoraRelease[] = metric === 'failure' ? [...period.releases].sort((a, b) => Number(Boolean(b.trouble)) - Number(Boolean(a.trouble))) : period.releases;
  const shown = pageOf(list, page, RELEASES_PAGE);
  return (
    <Modal title={d.modalTitle(label)} onClose={onClose} width="lg" kind="release">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">{d.modalIntro(shortDate(new Date(period.from)), shortDate(new Date(period.to)))}</p>
        {list.length === 0 ? (
          <p className="text-sm text-muted-foreground">{d.modalEmpty}</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {shown.items.map((each) => (
              <li key={each.release.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5">
                <span className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
                  <span className="min-w-0 truncate font-medium">{each.release.name}</span>
                  <span className="text-caption text-muted-foreground">
                    {shortDate(new Date(each.liveAt))} · {d.tasks(each.release.taskIds.length)}
                  </span>
                </span>
                <span className="flex shrink-0 flex-wrap items-center gap-2">
                  {each.release.hotfix ? <Pill tone="warn">{d.hotfixTag}</Pill> : null}
                  {each.trouble ? <Pill tone="danger">{d.trouble[each.trouble]}</Pill> : <Pill tone="ok">{d.ok}</Pill>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {list.length > RELEASES_PAGE ? <Pager label={label} page={shown} onPage={setPage} /> : null}
      </div>
    </Modal>
  );
}
