import { ExternalLink, Siren } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { incidentConfig, incidentGroups } from '@shared/domain/delivery/incident';
import type { IncidentGroup } from '@shared/domain/delivery/incident';
import type { ProductionIncident } from '@shared/domain/model';
import { taskRoute } from '@shared/contracts/routes';
import { timeAgo } from '@shared/presentation/format/dates';
import { pageOf } from '@shared/kernel/page';
import { Button, Modal, Panel, Pill, Segmented, cx } from '@/components/kit';
import { HelpTip } from '@/components/help';
import type { Tone } from '@/components/kit';
import { Pager } from '@/components/pager';
import { useApp, useCloseOnNavigation } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { askData } from '@/components/chat/ask-about';
import { t } from '@/textos';

/** Quantas linhas cabem no "Agora": o resto fica em "Ver todos", num modal. */
const IN_NOW = 3;
/** Por página no modal de todos. */
const PAGE = 10;

const STATUS_TONE: Record<ProductionIncident['status'], Tone> = { new: 'danger', working: 'info', started: 'info', ignored: 'neutral', failed: 'warn' };

/**
 * Uma linha por alarme: o nome (cortado, inteiro ao passar o mouse e no modal), de onde veio,
 * há quanto tempo, quantos erros, e o que dá para fazer. O resto (motivo, provável causa, os
 * erros dos logs, reverter, hotfix) fica no modal do incidente, que abre pelo nome.
 */
function IncidentRow({ group, compact = false }: { group: IncidentGroup; compact?: boolean }): ReactNode {
  const { api, snapshot, notify, open, now } = useApp();
  const i = t.incidents;
  const incident = group.latest;
  const [busy, setBusy] = useState<'make' | 'ignore' | null>(null);
  const task = incident.taskId ? snapshot.tasks.find((each) => each.id === incident.taskId) : undefined;
  const errors = incident.logs.reduce((sum, each) => sum + each.count, 0);
  const more = incident.logs.some((each) => each.more);
  const canAct = group.active && (incident.status === 'new' || (incident.status === 'failed' && !incident.taskId));
  const source = incident.source ?? 'cloudwatch';
  const facts = [i.source[source], timeAgo(incident.since, now), ...(errors > 0 ? [i.errorsShort(errors, more)] : [])].join(' · ');

  async function run(kind: 'make' | 'ignore'): Promise<void> {
    setBusy(kind);
    try {
      if (kind === 'make') {
        await api.makeIncidentCard(incident.id);
        notify(i.made(incident.alarm));
      } else {
        // "Não é nada" vale para todos os disparos do mesmo alarme que ainda esperam.
        for (const each of group.items) if (each.status === 'new') await api.ignoreIncident(each.id);
        notify(i.ignored(incident.alarm));
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <li
      data-ask={askData({ kind: 'incident', id: incident.id, label: incident.alarm, detail: [incident.reason, facts].filter(Boolean).join(' · ') })}
      className={cx('flex flex-col gap-x-3 gap-y-1.5 px-4 sm:flex-row sm:items-center', compact ? 'py-1.5' : 'py-2', !group.active && 'text-muted-foreground')}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <span aria-hidden className={cx('mt-1.5 size-2 shrink-0 rounded-full', incident.status === 'new' && group.active ? 'bg-destructive' : 'bg-muted-foreground/40')} />
        {/* No "Agora", o nome e os fatos curtos: o nome cabe em até duas linhas (a fila, a função do Datadog vêm no fim) e inteiro ao passar o mouse. */}
        <div className={cx('flex min-w-0 flex-1', compact ? 'flex-col 2xl:flex-row 2xl:items-baseline 2xl:gap-2' : 'flex-col')}>
          <span className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => open({ kind: 'incident', incidentId: incident.id })}
              aria-label={t.warRoom.openNamed(incident.alarm)}
              title={incident.alarm}
              className="line-clamp-2 min-w-0 cursor-pointer text-left text-sm font-medium break-words hover:underline hover:underline-offset-2"
            >
              {incident.alarm}
            </button>
            {group.items.length > 1 ? (
              <span title={i.timesLong(group.items.length)} className="shrink-0 rounded-sm border border-border px-1 text-caption text-muted-foreground tabular-nums">
                <span aria-hidden>{i.times(group.items.length)}</span>
                <span className="sr-only">{i.timesLong(group.items.length)}</span>
              </span>
            ) : null}
            {incident.status !== 'new' ? <Pill tone={STATUS_TONE[incident.status]}>{i.status[incident.status]}</Pill> : null}
          </span>
          <span className="shrink-0 truncate text-caption text-muted-foreground">{facts}</span>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 pl-4 sm:pl-0">
        {canAct ? (
          <>
            <Button size="sm" variant="secondary" busy={busy === 'make'} disabled={busy !== null} aria-label={i.makeNamed(incident.alarm)} onClick={() => void run('make')}>
              {i.makeShort}
            </Button>
            {incident.status === 'new' ? (
              <Button size="sm" variant="ghost" busy={busy === 'ignore'} disabled={busy !== null} aria-label={i.ignoreNamed(incident.alarm)} onClick={() => void run('ignore')}>
                {i.ignore}
              </Button>
            ) : null}
          </>
        ) : null}
        {task ? (
          <a href={hrefFor(taskRoute(task))} className="text-sm font-medium underline underline-offset-2">
            {i.openTask}
          </a>
        ) : null}
        {incident.link ? (
          <a
            href={incident.link}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={i.openSourceNamed(source, incident.alarm)}
            title={i.openSource[source]}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ExternalLink aria-hidden className="size-3.5" />
          </a>
        ) : (
          // O lugar do link fica, para os botões de todas as linhas ficarem alinhados.
          <span aria-hidden className="hidden size-7 sm:inline-block" />
        )}
      </div>
    </li>
  );
}

/**
 * "Erros em produção" na Sala (dentro do "Agora", desde a 0.32.0). Com um Datadog de verdade vêm
 * muitos monitores de uma vez: a Sala mostra só os poucos que pedem atenção, uma linha cada, e o
 * mesmo alarme que disparou de novo fica numa linha só. "Ver todos" abre a lista inteira num modal;
 * o nome abre o incidente (motivo, causa, logs, reverter, hotfix). Some quando nunca disparou nada.
 */
export function ProductionIncidents({ inNow = false }: { inNow?: boolean }): ReactNode {
  const { snapshot, open } = useApp();
  const id = useId();
  const i = t.incidents;
  const groups = useMemo(() => incidentGroups(snapshot.incidents ?? []), [snapshot.incidents]);
  if (groups.length === 0) return null;
  const active = groups.filter((each) => each.active);
  const waiting = active.reduce((sum, each) => sum + each.waiting, 0);
  const shown = active.slice(0, IN_NOW);
  const rest = groups.length - shown.length;

  const seeAll =
    rest > 0 ? (
      <Button size="sm" variant="ghost" onClick={() => open({ kind: 'incidents' })}>
        {shown.length > 0 ? i.seeAll(groups.length) : i.seeBefore(rest)}
      </Button>
    ) : null;

  const body = (
    <>
      <header className={cx('flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4', inNow ? 'py-1' : 'pt-3 pb-2')}>
        <span className="flex items-center gap-1">
          <h2 id={id} className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Siren aria-hidden className="size-3.5 text-destructive" />
            {i.title}
          </h2>
          {/* No "Agora", o número basta: a frase do dia já diz quantos esperam você. */}
          {inNow && waiting > 0 ? (
            <span title={i.needsYou(waiting)} className="rounded-full bg-destructive px-1.5 text-caption font-semibold text-destructive-foreground tabular-nums">
              <span aria-hidden>{waiting}</span>
              <span className="sr-only">{i.needsYou(waiting)}</span>
            </span>
          ) : null}
          <HelpTip topic="incidents" />
        </span>
        {inNow ? seeAll : waiting > 0 ? <span className="text-xs font-medium text-destructive">{i.needsYou(waiting)}</span> : null}
      </header>
      {shown.length > 0 ? (
        <ul className="divide-y divide-border border-t border-border">
          {shown.map((group) => (
            <IncidentRow key={group.key} group={group} compact={inNow} />
          ))}
        </ul>
      ) : (
        <p className="px-4 pb-1 text-sm text-muted-foreground">{i.quiet}</p>
      )}
      {inNow ? null : seeAll ? <div className="flex justify-end px-4 py-1.5">{seeAll}</div> : <div className="pb-1" />}
    </>
  );

  // Dentro do "Agora": uma parte do cartão, no alto, e não um cartão a mais na Sala.
  if (inNow) {
    return (
      <section aria-labelledby={id} data-tour="incidents" className={cx('min-w-0 border-b border-border', waiting > 0 && 'bg-destructive-soft/40')}>
        {body}
      </section>
    );
  }
  return (
    <Panel aria-labelledby={id} data-tour="incidents" className="gap-0 py-0">
      {body}
    </Panel>
  );
}

/** Todos os erros em produção, num modal: os que pedem atenção ou todos, dez por página. */
export function IncidentsDialog(): ReactNode {
  const { close, snapshot } = useApp();
  useCloseOnNavigation();
  const i = t.incidents;
  const groups = useMemo(() => incidentGroups(snapshot.incidents ?? []), [snapshot.incidents]);
  const active = groups.filter((each) => each.active);
  const [filter, setFilter] = useState<'active' | 'all'>(active.length > 0 ? 'active' : 'all');
  const [page, setPage] = useState(0);
  const list = filter === 'active' ? active : groups;
  const shown = pageOf(list, page, PAGE);
  const mode = incidentConfig(snapshot.variables).mode;

  return (
    <Modal title={i.title} kind="danger" onClose={close} width="xl">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented
            size="sm"
            label={i.title}
            value={filter}
            options={[
              { value: 'active', label: `${i.filter.active} (${active.length})` },
              { value: 'all', label: `${i.filter.all} (${groups.length})` },
            ]}
            onChange={(value) => {
              setFilter(value);
              setPage(0);
            }}
          />
          <p className="text-caption text-muted-foreground">{mode === 'desligado' ? i.off : i.modeHint[mode]}</p>
        </div>
        {shown.items.length > 0 ? (
          <ul aria-label={i.title} className="divide-y divide-border rounded-md border border-border">
            {shown.items.map((group) => (
              <IncidentRow key={group.key} group={group} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{i.noneActive}</p>
        )}
        <Pager label={i.title} page={shown} onPage={setPage} />
      </div>
    </Modal>
  );
}
