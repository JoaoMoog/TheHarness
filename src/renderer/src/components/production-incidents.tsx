import { Siren } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { ProductionIncident } from '@shared/domain/model';
import { incidentConfig } from '@shared/domain/delivery/incident';
import { taskRoute } from '@shared/contracts/routes';
import { pageOf } from '@shared/kernel/page';
import { Button, Code, Disclosure, Panel, Pill, cx } from '@/components/kit';
import { HelpTip } from '@/components/help';
import type { Tone } from '@/components/kit';
import { Pager } from '@/components/pager';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

const PAGE = 4;

const STATUS_TONE: Record<ProductionIncident['status'], Tone> = { new: 'danger', working: 'info', started: 'info', ignored: 'neutral', failed: 'warn' };

/** Os que pedem atenção primeiro; dentro de cada grupo, o mais recente antes. */
const ORDER: Record<ProductionIncident['status'], number> = { new: 0, failed: 1, working: 2, started: 3, ignored: 4 };

function IncidentItem({ incident, compact = false }: { incident: ProductionIncident; compact?: boolean }): ReactNode {
  const { api, snapshot, notify, open } = useApp();
  const i = t.incidents;
  const [busy, setBusy] = useState<'make' | 'ignore' | null>(null);
  const task = incident.taskId ? snapshot.tasks.find((each) => each.id === incident.taskId) : undefined;
  const system = incident.systemId ? snapshot.systems.find((each) => each.id === incident.systemId) : undefined;
  const errors = incident.logs.reduce((sum, each) => sum + each.count, 0);
  const more = incident.logs.some((each) => each.more);
  const canAct = incident.status === 'new' || (incident.status === 'failed' && !incident.taskId);
  const quiet = incident.status === 'ignored';

  async function run(kind: 'make' | 'ignore'): Promise<void> {
    setBusy(kind);
    try {
      if (kind === 'make') {
        await api.makeIncidentCard(incident.id);
        notify(i.made(incident.alarm));
      } else {
        await api.ignoreIncident(incident.id);
        notify(i.ignored(incident.alarm));
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  }

  if (compact) {
    // Proposta: dentro do "Agora", uma linha por alarme; os detalhes ficam na sala de guerra (modal).
    return (
      <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
        <span className="min-w-0 font-medium break-words">{incident.alarm}</span>
        <span className="text-caption text-muted-foreground">
          {system ? `${system.name} · ` : ''}
          {errors > 0 ? i.errors(errors, more) : i.noErrors}
        </span>
        <span className="ml-auto flex items-center gap-2">
          {canAct ? (
            <Button size="sm" variant="primary" busy={busy === 'make'} disabled={busy !== null} aria-label={i.makeNamed(incident.alarm)} onClick={() => void run('make')}>
              {i.make}
            </Button>
          ) : null}
          <Button size="sm" onClick={() => open({ kind: 'incident', incidentId: incident.id })} aria-label={t.warRoom.openNamed(incident.alarm)}>
            Ver detalhes
          </Button>
        </span>
      </li>
    );
  }

  return (
    <li className={quiet ? 'flex flex-col gap-1.5 bg-muted/40 px-4 py-3' : 'flex flex-col gap-1.5 px-4 py-3'}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 font-medium break-words">{incident.alarm}</span>
        <Pill tone={STATUS_TONE[incident.status]}>{i.status[incident.status]}</Pill>
        <span className="rounded-sm border border-border px-1.5 text-caption text-muted-foreground">{i.source[incident.source ?? 'cloudwatch']}</span>
        {system ? <span className="text-caption text-muted-foreground">{system.name}</span> : null}
        {incident.war ? <Pill tone={incident.war.closedAt ? 'ok' : 'warn'}>{incident.war.closedAt ? t.warRoom.state.closed : t.warRoom.goTo}</Pill> : null}
      </div>
      <p className="text-caption text-muted-foreground">
        {i.since(incident.since)}
        {incident.clearedAt ? ` · ${i.cleared(incident.clearedAt)}` : null}
        {' · '}
        {errors > 0 ? i.errors(errors, more) : i.noErrors}
      </p>
      <p className="text-sm">
        {incident.cause ? (
          <>
            {i.cause(incident.cause.release)}
            {incident.cause.suspect ? <span className="text-muted-foreground">, {i.causeCommit(incident.cause.suspect.sha, incident.cause.suspect.subject)}</span> : null}
          </>
        ) : (
          <span className="text-muted-foreground">{i.noCause}</span>
        )}
      </p>
      {incident.problem ? <p className="text-sm text-destructive">{incident.problem}</p> : null}
      {errors > 0 ? (
        <Disclosure summary={i.seeLogs}>
          <ul className="flex flex-col gap-2">
            {incident.logs
              .filter((each) => each.count > 0)
              .map((each) => (
                <li key={each.group} className="flex min-w-0 flex-col gap-1">
                  <Code className="w-fit max-w-full truncate">{each.group}</Code>
                  {each.samples.map((line, index) => (
                    <pre key={index} className="max-h-24 overflow-auto rounded-md bg-muted/60 px-2 py-1 font-mono text-caption whitespace-pre-wrap break-all">
                      {line}
                    </pre>
                  ))}
                </li>
              ))}
          </ul>
        </Disclosure>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        {canAct ? (
          <>
            <Button size="sm" variant="primary" busy={busy === 'make'} disabled={busy !== null} aria-label={i.makeNamed(incident.alarm)} onClick={() => void run('make')}>
              {i.make}
            </Button>
            {incident.status === 'new' ? (
              <Button size="sm" variant="ghost" busy={busy === 'ignore'} disabled={busy !== null} aria-label={i.ignoreNamed(incident.alarm)} onClick={() => void run('ignore')}>
                {i.ignore}
              </Button>
            ) : null}
          </>
        ) : null}
        {!quiet ? (
          <button
            type="button"
            onClick={() => open({ kind: 'incident', incidentId: incident.id })}
            aria-label={t.warRoom.openNamed(incident.alarm)}
            className="cursor-pointer text-sm font-medium underline underline-offset-2"
          >
            {incident.war ? t.warRoom.goTo : t.warRoom.open}
          </button>
        ) : null}
        {task ? (
          <a href={hrefFor(taskRoute(task))} className="text-sm font-medium underline underline-offset-2">
            {i.openTask}
          </a>
        ) : null}
        {incident.link ? (
          <a href={incident.link} target="_blank" rel="noopener noreferrer" className="text-sm font-medium underline underline-offset-2">
            {i.openSource[incident.source ?? 'cloudwatch']}
          </a>
        ) : null}
      </div>
    </li>
  );
}

/**
 * "Erros em produção" na Sala (dentro do "Agora", desde a 0.32.0): cada alarme de produção que disparou, com os
 * erros dos logs, a provável causa e o botão que cria o card de bug e chama o
 * agente. Some quando nunca disparou nada, para não ocupar a Sala à toa.
 */
export function ProductionIncidents({ inNow = false }: { inNow?: boolean }): ReactNode {
  const { snapshot } = useApp();
  const [page, setPage] = useState(0);
  const id = useId();
  const i = t.incidents;
  const all = useMemo(
    () => [...(snapshot.incidents ?? [])].sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.since.localeCompare(a.since)),
    [snapshot.incidents],
  );
  if (all.length === 0) return null;
  const mode = incidentConfig(snapshot.variables).mode;
  const waiting = all.filter((each) => each.status === 'new').length;
  const list = inNow ? all.filter((each) => each.status !== 'ignored') : all;
  if (list.length === 0) return null;
  const shown = pageOf(list, page, PAGE);

  const body = (
    <>
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 pt-3.5 pb-2">
        <span className="flex items-center gap-1">
          <h2 id={id} className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Siren aria-hidden className="size-3.5 text-destructive" />
            {i.title}
          </h2>
          <HelpTip topic="incidents" />
        </span>
        {waiting > 0 ? <span className="text-xs font-medium text-destructive">{i.needsYou(waiting)}</span> : null}
      </header>
      {inNow ? null : <p className="px-4 pb-2 text-caption text-muted-foreground">{mode === 'desligado' ? i.off : i.modeHint[mode]}</p>}
      <ul className="divide-y divide-border border-t border-border">
        {shown.items.map((incident) => (
          <IncidentItem key={incident.id} incident={incident} compact={inNow} />
        ))}
      </ul>
      <Pager label={i.title} page={shown} onPage={setPage} className="px-4 py-2" />
    </>
  );

  // Dentro do "Agora": uma parte do cartão, no alto, e não um cartão a mais na Sala.
  if (inNow) {
    return (
      <section aria-labelledby={id} data-tour="incidents" className={cx('border-t border-border', waiting > 0 && 'bg-destructive-soft/40')}>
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
