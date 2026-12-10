import { Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { autoModeOf } from '@shared/domain/ai/autopilot';
import { planRelease } from '@shared/domain/delivery/release-plan';
import { dayAndTime } from '@shared/presentation/format/dates';
import { taskRoute } from '@shared/contracts/routes';
import { Button, Panel, PanelHeader, Pill } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * "Subida sugerida" (agente automático `releasePlan`): a próxima Subida já
 * montada, com as tarefas aprovadas em homologação e a melhor hora. Um clique
 * abre a Subida com tudo preenchido; nada sobe sem a pessoa confirmar.
 */
export function ReleasePlanPanel(): ReactNode {
  const { snapshot, systemId, now, open } = useApp();
  if (autoModeOf(snapshot.settings, 'releasePlan') === 'desligado') return null;
  const plan = planRelease(snapshot, now, systemId);
  if (!plan || plan.taskIds.length === 0) return null;
  const r = t.autopilot.releasePlan;
  const titleOf = (id: string) => snapshot.tasks.find((task) => task.id === id);
  return (
    <Panel aria-labelledby="release-plan-title" className="border-primary/30">
      <PanelHeader
        id="release-plan-title"
        title={r.title}
        action={
          <Button variant="primary" onClick={() => open({ kind: 'release', taskIds: plan.taskIds, ...(plan.scheduledFor ? { scheduledFor: plan.scheduledFor } : {}) })}>
            {r.use}
          </Button>
        }
      />
      <div className="flex flex-col gap-3 px-5 pb-4">
        <p className="flex items-start gap-2 text-muted-foreground">
          <Sparkles aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
          {r.intro}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {plan.scheduledFor ? <Pill tone="info">{r.when(dayAndTime(plan.scheduledFor, now).toLowerCase())}</Pill> : null}
          <Pill tone="ok">{r.tasks(plan.taskIds.length)}</Pill>
          {plan.waitingConsent.length > 0 ? <Pill tone="warn">{r.waiting(plan.waitingConsent.length)}</Pill> : null}
        </div>
        <ul className="flex flex-col gap-1">
          {plan.taskIds.map((id) => {
            const task = titleOf(id);
            return task ? (
              <li key={id}>
                <a href={hrefFor(taskRoute(task))} className="font-medium hover:underline">
                  {task.cardId === undefined ? '' : `#${task.cardId} `}
                  {task.title}
                </a>
              </li>
            ) : null;
          })}
        </ul>
        {plan.scheduledFor ? <p className="text-caption text-muted-foreground">{`${r.why.morning} ${r.why.unfrozen}`}</p> : null}
      </div>
    </Panel>
  );
}
