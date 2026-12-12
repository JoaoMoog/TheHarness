import { Hourglass, RefreshCw, Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { spanOf } from '@shared/domain/tasks/estimate';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Disclosure, Panel, PanelHeader } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/** "1 a 2 dias", no alto da tarefa, ao lado do tipo; some sem estimativa. */
export function EstimatePill({ task }: { task: Task }): ReactNode {
  const estimate = task.estimate;
  if (task.stage === 'done' || estimate?.status !== 'done' || estimate.low === undefined || estimate.high === undefined) return null;
  const span = spanOf(estimate.low, estimate.high);
  return (
    <span title={t.estimate.line(span.unit, span.low, span.high)} className="inline-flex items-center gap-1 text-sm text-muted-foreground">
      <Hourglass aria-hidden className="size-3.5" />
      <span className="sr-only">{t.estimate.title}: </span>
      {t.estimate.short(span.unit, span.low, span.high)}
    </span>
  );
}

/**
 * A estimativa pelo histórico na tarefa: quanto as parecidas levaram, quais
 * foram e de onde veio o tempo. "Pedir à IA" deixa a IA escolher as de fato
 * parecidas; o tempo continua sendo o que elas levaram.
 */
export function TaskEstimatePanel({ task }: { task: Task }): ReactNode {
  const { api, features, notify, now } = useApp();
  const e = t.estimate;
  const [busy, setBusy] = useState<'rules' | 'ai' | null>(null);
  const estimate = task.estimate;
  if (task.stage === 'done' && !estimate) return null;
  const running = estimate?.status === 'running' || busy !== null;
  const span = estimate?.low !== undefined && estimate.high !== undefined ? spanOf(estimate.low, estimate.high) : undefined;
  // Sem nada terminado para comparar (o app recém-instalado, sem o Azure), o painel só ocuparia a tela.
  if (!span && !running && (estimate?.compared ?? 0) === 0) return null;

  async function again(ai: boolean): Promise<void> {
    setBusy(ai ? 'ai' : 'rules');
    try {
      await api.estimateTask(task.id, ai);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Panel aria-labelledby="estimate-title">
      <PanelHeader id="estimate-title" title={e.title} />
      <div className="flex flex-col gap-3 px-5 pb-4">
        {running && !span ? (
          <p className="text-muted-foreground" aria-live="polite">
            {e.running}
          </p>
        ) : span ? (
          <div className="flex flex-col gap-1">
            <p className="flex items-center gap-2 font-heading text-base font-semibold">
              <Hourglass aria-hidden className="size-4 text-kind-card" />
              {e.line(span.unit, span.low, span.high)}
            </p>
            {estimate?.note ? <p className="text-sm">{estimate.note}</p> : null}
            <p className="text-caption text-muted-foreground">{estimate?.by === 'ai' ? e.how.ai(estimate.compared) : e.how.history(estimate?.compared ?? 0)}</p>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <p>{e.none}</p>
            <p className="text-caption text-muted-foreground">{e.noneHint(estimate?.compared ?? 0)}</p>
          </div>
        )}
        {estimate?.problem ? <p className="text-sm text-warning">{e.problem(estimate.problem)}</p> : null}
        {estimate && estimate.similar.length > 0 ? (
          <Disclosure summary={`${e.similarTitle} (${estimate.similar.length})`}>
            <ul className="flex flex-col divide-y divide-border">
              {estimate.similar.map((each) => (
                <li key={each.id} className="flex flex-col gap-0.5 py-2">
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                    {each.url ? (
                      <a href={each.url} target="_blank" rel="noreferrer" className="min-w-0 font-medium break-words hover:underline">
                        {each.title}
                      </a>
                    ) : (
                      <span className="min-w-0 font-medium break-words">{each.title}</span>
                    )}
                    <span className="shrink-0 text-sm font-medium tabular-nums">{e.took(each.hours)}</span>
                  </span>
                  <span className="text-caption text-muted-foreground">
                    {each.cardId !== undefined ? e.card(each.cardId) : e.here}
                    {each.type ? ` · ${each.type}` : ''} · {e.basis[each.basis]} · {timeAgo(each.finishedAt, now)}
                  </span>
                </li>
              ))}
            </ul>
          </Disclosure>
        ) : null}
        {task.stage !== 'done' ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" icon={<RefreshCw aria-hidden />} busy={busy === 'rules'} disabled={running} onClick={() => void again(false)}>
              {e.again}
            </Button>
            {features.ai ? (
              <Button size="sm" variant="secondary" icon={<Sparkles aria-hidden />} busy={busy === 'ai'} disabled={running} title={e.withAiHint} onClick={() => void again(true)}>
                {e.withAi}
              </Button>
            ) : null}
          </div>
        ) : null}
        {span ? <p className="text-caption text-muted-foreground">{e.disclaimer}</p> : null}
      </div>
    </Panel>
  );
}
