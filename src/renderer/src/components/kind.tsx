import { Bot, CircleCheck, GitPullRequest, Inbox, Rocket, Siren, SquareKanban, Workflow } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { t } from '@/textos';

/**
 * "Cores que ensinam" (0.47.0): cada tipo de coisa tem uma cor e um ícone, os
 * mesmos em todo lugar (os números da Sala, o Fluxo ao vivo, o alto dos
 * modais, o mapa do caminho e o glossário). Depois de um dia, a pessoa
 * reconhece o tipo pela cor, sem ler. A cor nunca vem sozinha: sempre com o
 * ícone ou com o nome, para quem não distingue as cores.
 */

export type Kind = 'pipeline' | 'release' | 'pr' | 'card' | 'request' | 'agent' | 'danger' | 'ok';

/** Os tipos de verdade, na ordem da legenda (os dois últimos são estados, não tipos). */
export const LEGEND_KINDS: readonly Kind[] = ['request', 'card', 'pr', 'pipeline', 'release', 'agent', 'danger'];

export const KIND_DOT: Record<Kind, string> = {
  pipeline: 'bg-kind-pipeline',
  release: 'bg-kind-release',
  pr: 'bg-kind-pr',
  card: 'bg-kind-card',
  request: 'bg-kind-request',
  agent: 'bg-kind-agent',
  danger: 'bg-destructive',
  ok: 'bg-success',
};

export const KIND_TEXT: Record<Kind, string> = {
  pipeline: 'text-kind-pipeline',
  release: 'text-kind-release',
  pr: 'text-kind-pr',
  card: 'text-kind-card',
  request: 'text-kind-request',
  agent: 'text-kind-agent',
  danger: 'text-destructive',
  ok: 'text-success',
};

/** A borda de cima de um modal, na cor do tipo. */
export const KIND_EDGE: Record<Kind, string> = {
  pipeline: 'border-t-kind-pipeline',
  release: 'border-t-kind-release',
  pr: 'border-t-kind-pr',
  card: 'border-t-kind-card',
  request: 'border-t-kind-request',
  agent: 'border-t-kind-agent',
  danger: 'border-t-destructive',
  ok: 'border-t-success',
};

export const KIND_ICON: Record<Kind, LucideIcon> = {
  pipeline: Workflow,
  release: Rocket,
  pr: GitPullRequest,
  card: SquareKanban,
  request: Inbox,
  agent: Bot,
  danger: Siren,
  ok: CircleCheck,
};

/** O ícone do tipo, na cor dele. Decorativo: quem lê a tela ouve o nome ao lado. */
export function KindIcon({ kind, className }: { kind: Kind; className?: string }): ReactNode {
  const Icon = KIND_ICON[kind];
  return <Icon aria-hidden data-kind={kind} className={cn('size-3.5 shrink-0', KIND_TEXT[kind], className)} />;
}

/** A legenda das cores: um selo por tipo, com o ícone e o nome. */
export function KindLegend({ className }: { className?: string }): ReactNode {
  return (
    <ul aria-label={t.clareza.colors.legend} data-kind-legend className={cn('flex flex-wrap gap-1.5', className)}>
      {LEGEND_KINDS.map((kind) => (
        <li key={kind} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 text-caption text-foreground">
          <KindIcon kind={kind} />
          {t.clareza.colors.kind[kind]}
        </li>
      ))}
    </ul>
  );
}
