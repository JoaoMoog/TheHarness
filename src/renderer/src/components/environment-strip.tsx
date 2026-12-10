import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { ENVIRONMENT_ORDER } from '@shared/domain/model';
import type { EnvironmentId } from '@shared/domain/model';
import { dayAndTime, timeAgo } from '@shared/presentation/format/dates';
import { environmentsBoard } from '@shared/domain/delivery/environments';
import { driftOf, needsBringBack } from '@shared/domain/delivery/drift';
import type { SystemEnvironments } from '@shared/domain/delivery/environments';
import { cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

type Dot = 'ok' | 'moving' | 'danger' | 'idle';

interface Cell {
  environment: EnvironmentId;
  dot: Dot;
  headline: string;
  detail: string;
  /** Um segundo aviso, quando o primeiro é outro: o commit que não voltou para a dev não some atrás de uma pipeline que falhou. */
  also?: string;
}

/** Junta os sistemas visíveis num resumo por ambiente: o pior estado vence, e a linha diz o que importa primeiro. */
function summarize(boards: SystemEnvironments[], now: Date, drifted: number): Cell[] {
  const s = t.overview.strip;
  return ENVIRONMENT_ORDER.map((environment): Cell => {
    const cell = summarizeOne(boards, now, drifted, environment);
    return environment === 'dev' && drifted > 0 && cell.headline !== s.drift(drifted) ? { ...cell, also: s.drift(drifted) } : cell;
  });
}

/** O resumo de um ambiente: o pior estado vence. */
function summarizeOne(boards: SystemEnvironments[], now: Date, drifted: number, environment: EnvironmentId): Cell {
  const s = t.overview.strip;
  const columns = boards.flatMap((board) => board.columns.filter((column) => column.environment === environment));
  const moving = columns.flatMap((column) => column.moving);
  const live = columns.flatMap((column) => column.live);
  const failedRun = columns.some((column) => column.branches.some((branch) => branch.run?.status === 'failed'));
  const failed = moving.find((each) => each.status === 'pipeline-failed');
  const blocked = moving.find((each) => each.status === 'review-blocked');
  const scheduled = moving.find((each) => each.status === 'scheduled' && each.scheduledFor);
  const landed = columns
    .map((column) => column.lastLanding?.at)
    .filter((at): at is string => Boolean(at))
    .sort()
    .at(-1);
  const since = landed ? t.environments.lastLanding(timeAgo(landed, now)) : t.environments.neverLanded;

  if (failed) return { environment, dot: 'danger', headline: s.failed, detail: failed.task.title };
  if (blocked) return { environment, dot: 'danger', headline: s.blocked, detail: blocked.task.title };
  if (failedRun) return { environment, dot: 'danger', headline: t.environments.run.failed, detail: since };
  // Um commit adiante que não voltou para a dev: a próxima subida pode desfazê-lo.
  if (environment === 'dev' && drifted > 0) return { environment, dot: 'moving', headline: s.drift(drifted), detail: t.drift.title };
  if (scheduled?.scheduledFor) return { environment, dot: 'moving', headline: s.scheduled(dayAndTime(scheduled.scheduledFor, now)), detail: scheduled.task.title };
  if (moving.length > 0) return { environment, dot: 'moving', headline: s.moving(moving.length), detail: moving[0]!.task.title };
  if (live.length > 0) return { environment, dot: 'ok', headline: s.live(live.length), detail: since };
  return { environment, dot: 'idle', headline: s.nothing, detail: since };
}

const DOT: Record<Dot, string> = {
  ok: 'bg-success',
  moving: 'bg-warning',
  danger: 'bg-destructive',
  idle: 'border border-border-strong',
};

/**
 * A faixa do alto da tela Hoje: Desenvolvimento, Homologação e Produção lado a
 * lado, cada um com um ponto de estado e uma linha. Leva ao painel de ambientes.
 */
export function EnvironmentStrip(): ReactNode {
  const { snapshot, now, systemId } = useApp();
  const cells = useMemo(() => {
    const drifted = driftOf(snapshot, systemId).reduce((sum, drift) => sum + drift.commits.filter(needsBringBack).length, 0);
    return summarize(environmentsBoard(snapshot, systemId), now, drifted);
  }, [snapshot, now, systemId]);
  if (snapshot.systems.length === 0 && cells.every((cell) => cell.dot === 'idle')) return null;

  return (
    <section aria-label={t.overview.strip.label} className="grid overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-3">
      {cells.map((cell, index) => (
        <a
          key={cell.environment}
          href={hrefFor({ screen: 'environments' })}
          className={cx('flex min-w-0 flex-col gap-1 px-5 py-4 hover:bg-muted', index > 0 && 'border-t border-border sm:border-t-0 sm:border-l')}
        >
          <span className="text-caption text-muted-foreground">{t.environment[cell.environment]}</span>
          <span className="flex min-w-0 items-center gap-2">
            <span aria-hidden className={cx('size-2.5 shrink-0 rounded-full', DOT[cell.dot])} />
            <span className="truncate font-medium">{cell.headline}</span>
          </span>
          <span className="truncate text-caption text-muted-foreground">{cell.detail}</span>
          {cell.also ? (
            <span className="flex min-w-0 items-center gap-1.5 text-caption text-foreground">
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warning" />
              <span className="truncate">{cell.also}</span>
            </span>
          ) : null}
        </a>
      ))}
    </section>
  );
}
