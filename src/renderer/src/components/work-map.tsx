import { ChevronRight, GitBranch } from 'lucide-react';
import { useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import { workMap } from '@shared/domain/control/work-map';
import type { MapStep, MapStepId } from '@shared/domain/control/work-map';
import { isScreenHidden } from '@shared/domain/settings/functions';
import { dayAndTime } from '@shared/presentation/format/dates';
import { Modal, closeDialogThen, cx } from '@/components/kit';
import { KIND_EDGE, KIND_TEXT, KindIcon, KindLegend } from '@/components/kind';
import type { Kind } from '@/components/kind';
import { useNow } from '@/components/now';
import { useApp } from '@/lib/app';
import { useHiddenFunctions } from '@/lib/functions';
import { navigate } from '@/lib/router';
import { taskRoute } from '@shared/contracts/routes';
import { t } from '@/textos';

/** A cor de cada passo: a do tipo de coisa que mora nele. A branch não tem tipo próprio e fica neutra. */
function stepKind(step: MapStep): Kind | undefined {
  switch (step.id) {
    case 'request':
      return 'request';
    case 'card':
      return 'card';
    case 'code':
      return undefined;
    case 'review':
      return 'pr';
    case 'environments':
      return 'pipeline';
    case 'release':
      return 'release';
    case 'production':
      return step.attention ? 'danger' : 'ok';
  }
}

/**
 * "O caminho do trabalho" (0.47.0): o app inteiro numa figura. Sete passos, do
 * pedido à produção, cada um com quanto está nele agora, o que acontece ali e
 * onde fica no Maestro. Clicar num passo fecha o modal e leva até lá. Abre pelo
 * "?" do alto e pela busca (Ctrl K).
 */
export function WorkMapDialog(): ReactNode {
  const { snapshot, now, systemId, close, open, features } = useApp();
  const hidden = useHiddenFunctions();
  const { task: current } = useNow();
  const steps = useMemo(() => workMap(snapshot, now, systemId), [snapshot, now, systemId]);
  const box = useRef<HTMLOListElement>(null);
  const m = t.clareza.map;

  function go(step: MapStep): void {
    const then = (): void => {
      switch (step.id) {
        case 'request':
          if (step.count > 0) navigate({ screen: 'tasks' });
          else open({ kind: 'capture' });
          return;
        case 'card':
          navigate({ screen: 'tasks' });
          return;
        case 'code':
          if (current) navigate(taskRoute(current));
          else navigate({ screen: 'tasks' });
          return;
        case 'review':
          open({ kind: 'peek-list', list: 'reviews' });
          return;
        case 'environments':
          navigate({ screen: isScreenHidden('environments', hidden) || !features.pipelines ? 'promotions' : 'environments' });
          return;
        case 'release':
          navigate({ screen: 'promotions' });
          return;
        case 'production':
          open({ kind: 'incidents' });
          return;
      }
    };
    closeDialogThen(box.current, then);
  }

  return (
    <Modal title={m.title} onClose={close} width="xl">
      <div className="flex flex-col gap-5">
        <p className="max-w-prose text-muted-foreground">{m.intro}</p>
        <ol ref={box} aria-label={m.stepsLabel} data-work-map className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4 xl:grid-cols-7 xl:gap-4 [&>li:last-child]:col-span-2 lg:[&>li:last-child]:col-span-1">
          {steps.map((step, index) => (
            <MapCard key={step.id} step={step} index={index} last={index === steps.length - 1} now={now} onGo={() => go(step)} />
          ))}
        </ol>
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <p className="text-caption text-muted-foreground">{m.colors}</p>
          <KindLegend />
        </div>
      </div>
    </Modal>
  );
}

function MapCard({ step, index, last, now, onGo }: { step: MapStep; index: number; last: boolean; now: Date; onGo: () => void }): ReactNode {
  const m = t.clareza.map;
  const kind = stepKind(step);
  const name = m.step[step.id as MapStepId];
  // Sem pedido esperando, o passo leva a anotar um.
  const where = step.id === 'request' && step.count === 0 ? m.whereNoRequest : m.where[step.id];
  const extra = step.extra ? (step.extra.kind === 'reviews' ? m.reviews(step.extra.count) : m.nextRelease(dayAndTime(step.extra.at, now).toLowerCase())) : undefined;
  return (
    <li data-map-step={step.id} className="relative min-w-0">
      <button
        type="button"
        onClick={onGo}
        aria-label={m.go(name, where)}
        className={cx(
          'group flex h-full w-full cursor-pointer flex-col gap-1.5 rounded-lg border border-t-[3px] border-border bg-card p-3 text-left shadow-xs hover:border-border-strong hover:bg-accent/40',
          kind ? KIND_EDGE[kind] : 'border-t-border-strong',
        )}
      >
        <span className="flex items-center justify-between gap-2 text-caption text-muted-foreground">
          <span className="font-mono tabular-nums">{index + 1}</span>
          {kind ? <KindIcon kind={kind} className="size-4" /> : <GitBranch aria-hidden className="size-4 shrink-0 text-foreground" />}
        </span>
        <span className="font-heading text-sm font-semibold">{name}</span>
        <span className={cx('font-heading text-2xl leading-8 font-semibold tabular-nums', step.count === 0 ? 'text-muted-foreground' : step.attention && kind ? KIND_TEXT[kind] : 'text-foreground')}>
          {step.count}
          <span className="sr-only"> · {step.count === 0 ? m.none : m.count(step.count)}</span>
        </span>
        {extra || step.attention ? (
          <span className={cx('text-caption', step.attention ? 'font-medium text-destructive' : 'text-muted-foreground')}>{step.attention && !extra ? m.attention : extra}</span>
        ) : null}
        <span className="text-caption text-muted-foreground">{m.what[step.id]}</span>
        <span className="mt-auto pt-1 text-caption font-medium text-foreground group-hover:underline">{where}</span>
      </button>
      {last ? null : (
        <ChevronRight aria-hidden className="absolute top-1/2 -right-3.5 z-10 hidden size-4 -translate-y-1/2 rounded-full bg-popover text-muted-foreground xl:block" />
      )}
    </li>
  );
}
