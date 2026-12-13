import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { ENVIRONMENT_ORDER } from '@shared/domain/model';
import type { Task } from '@shared/domain/model';
import type { Features } from '@shared/domain/connections/features';
import { dayAndTime } from '@shared/presentation/format/dates';
import { buildRoute, currentStop } from '@shared/domain/tasks/route';
import type { RouteDetail, RouteStep } from '@shared/domain/tasks/route';
import { t } from '@/textos';

/** A frase que acompanha uma parada: por que a tarefa ainda está ali. */
export function routeDetailText(detail: RouteDetail, now: Date): string {
  switch (detail.kind) {
    case 'nothing-yet':
      return t.route.nothingYet;
    case 'unsent-changes':
      return t.route.unsentChanges(detail.count);
    case 'review-outdated':
      return t.route.reviewOutdated;
    case 'review-changes-requested':
      return t.route.reviewChangesRequested;
    case 'scheduled':
      return t.route.scheduled(dayAndTime(detail.at, now).toLowerCase());
    case 'ai-reviewing':
      return t.route.aiReviewing;
    case 'ai-review-blocked':
      return t.route.aiReviewBlocked;
    case 'pr-open':
      return t.route.prOpen;
    case 'waiting-pipeline':
      return t.route.waitingPipeline;
    case 'pipeline-running':
      return t.route.pipelineRunning;
    case 'pipeline-failed':
      return t.route.pipelineFailed;
    case 'test-script-not-sent':
      return t.route.testScriptNotSent;
    case 'client-testing':
      return t.route.clientTesting;
    case 'client-approved':
      return t.route.clientApproved;
    case 'client-rejected':
      return t.route.clientRejected;
  }
}

/** Uma linha dizendo onde a tarefa está no caminho: "Homologação · cliente testando". */
export function whereItIs(task: Task, now: Date): string {
  const route = buildRoute(task);
  const stop = currentStop(route);
  if (!stop) return t.route.allDone;
  if (task.stage === 'todo') return t.route.notStarted;
  const place = t.route.step[stop.id];
  return stop.detail ? `${place} · ${routeDetailText(stop.detail, now)}` : place;
}

function StopMark({ step }: { step: RouteStep }): ReactNode {
  if (step.state === 'done') return <Check aria-hidden className="size-[60%]" strokeWidth={3} />;
  if (step.state === 'problem') return <span aria-hidden className="text-[0.8em] leading-none font-bold">!</span>;
  if (step.state === 'current') return <span aria-hidden className="size-[36%] rounded-full bg-current" />;
  return null;
}

/**
 * O caminho até a produção, desenhado como uma linha com cinco paradas. Verde é
 * feito, âmbar está esperando alguma coisa, vermelho precisa da pessoa.
 */
export function RouteLine({ task, now }: { task: Task; now: Date }): ReactNode {
  const route = buildRoute(task);
  return (
    <div className="route-frame">
      <ol className="route" aria-label={t.route.title}>
        {route.map((step, index) => (
          <li key={step.id} data-state={step.state} data-reached={index > 0 && route[index - 1]?.state === 'done'}>
            <span className="route-stop" data-state={step.state}>
              <StopMark step={step} />
            </span>
            <span className="route-text flex min-w-0 flex-col gap-0.5">
              <span className={step.state === 'pending' ? 'text-sm font-medium text-muted-foreground' : 'text-sm font-medium'}>
                {t.route.step[step.id]}
                <span className="sr-only">: {t.route.state[step.state]}</span>
              </span>
              {step.detail ? (
                <span className="text-caption leading-snug text-muted-foreground">{routeDetailText(step.detail, now)}</span>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** O mesmo caminho como cinco pontinhos, para cartões e tabelas. */
export function RouteDots({ task, now }: { task: Task; now: Date }): ReactNode {
  const route = buildRoute(task);
  return (
    <ol className="route" data-size="small" aria-label={`${t.route.title}: ${whereItIs(task, now)}`}>
      {route.map((step, index) => (
        <li key={step.id} data-reached={index > 0 && route[index - 1]?.state === 'done'} title={t.route.step[step.id]}>
          <span className="route-stop" data-state={step.state} />
        </li>
      ))}
    </ol>
  );
}

/**
 * O caminho de uma tarefa na Sala (0.30.0): os cinco pontinhos e, ao lado, onde
 * ela está em palavras ("Homologação · cliente testando"). O botão ao lado é só
 * o próximo passo.
 */
export function RouteTrail({ task, now, className }: { task: Task; now: Date; className?: string }): ReactNode {
  return (
    <span data-trail className={['flex flex-wrap items-center gap-x-2 gap-y-1', className].filter(Boolean).join(' ')}>
      <RouteDots task={task} now={now} />
      <span aria-hidden className="text-caption text-muted-foreground">
        {whereItIs(task, now)}
      </span>
    </span>
  );
}

/** Uma tarefa com código pronto numa branch, ou já subindo: o caminho até a produção vale para ela. */
export function onRoute(task: Task): boolean {
  return (
    task.repositories.some((entry) => entry.branch && entry.changedFiles > 0) ||
    ENVIRONMENT_ORDER.some((environment) => task.promotions[environment].status !== 'not-started')
  );
}

/** Se o caminho até a produção vale para a tarefa: com as pipelines, ou subindo pelo app. Sem isso, a tarefa só começa e termina. */
export function routeApplies(task: Task, features: Pick<Features, 'pipelines' | 'promote'>): boolean {
  return features.pipelines || (features.promote && onRoute(task));
}
