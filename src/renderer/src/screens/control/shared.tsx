import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import type { LaneId, RoomTarget } from '@shared/domain/control/room';
import { useApp } from '@/lib/app';
import { HelpTip } from '@/components/help';
import type { HelpTopicId } from '@shared/domain/help/help';
import { t } from '@/textos';

/**
 * Peças comuns aos blocos da Sala de controle (screens/control/*): as cores por
 * tipo, o título de cada bloco e o jeito de abrir o detalhe de algo.
 *
 * A Sala de controle: todas as funções do app numa tela só. No alto, as ações
 * diretas e os números de agora; à esquerda, as tarefas da pessoa (anotar,
 * comentar no card, onde parei) e o check-in; à direita, a linha do tempo do
 * dia, o fluxo ao vivo, a saúde de cada repositório por ambiente, o que a IA
 * deixou pronto para aprovar e a previsão de prazo de cada sistema. O detalhe
 * de qualquer coisa abre numa janela por cima, sem sair daqui.
 */

export const c = t.control;

/* ------------------------------------------------------------ cores por tipo */

export type Kind = 'pipeline' | 'release' | 'pr' | 'card' | 'request' | 'agent' | 'danger' | 'ok';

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

export const KIND_EDGE: Record<Kind, string> = {
  pipeline: 'border-b-kind-pipeline',
  release: 'border-b-kind-release',
  pr: 'border-b-kind-pr',
  card: 'border-b-kind-card',
  request: 'border-b-kind-request',
  agent: 'border-b-kind-agent',
  danger: 'border-b-destructive',
  ok: 'border-b-success',
};

export const LANE_KIND: Record<LaneId, Kind> = { notices: 'danger', pipelines: 'pipeline', releases: 'release', pullRequests: 'pr', cards: 'card', requests: 'request', agents: 'agent' };

export const LANE_BLOCK: Record<LaneId, string> = {
  notices: 'bg-warning/20 text-foreground border-warning/60',
  pipelines: 'bg-kind-pipeline/25 text-foreground border-kind-pipeline/60',
  releases: 'bg-kind-release/25 text-foreground border-kind-release/60',
  pullRequests: 'bg-kind-pr/25 text-foreground border-kind-pr/60',
  cards: 'bg-kind-card/25 text-foreground border-kind-card/60',
  requests: 'bg-kind-request/25 text-foreground border-kind-request/60',
  agents: 'bg-kind-agent/25 text-foreground border-kind-agent/60',
};

/** Um título de seção da Sala: em letras pequenas, com uma nota à direita. */
export function RoomHeader({ id, title, hint, action, help }: { id: string; title: string; hint?: ReactNode; action?: ReactNode; help?: HelpTopicId }): ReactNode {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 pt-3.5 pb-2">
      <span className="flex min-w-0 items-center gap-1">
        <h2 id={id} className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
          {title}
        </h2>
        {help ? <HelpTip topic={help} /> : null}
      </span>
      {hint || action ? (
        <span className="flex items-center gap-2">
          {hint ? <span className="text-xs font-medium text-muted-foreground">{hint}</span> : null}
          {action}
        </span>
      ) : null}
    </header>
  );
}

export const cardRef = (task: Pick<Task, 'cardId' | 'title'>): string => (task.cardId === undefined ? task.title : `#${task.cardId}`);

/* --------------------------------------------------------------- ações do alto */

/** Abre o detalhe de algo da Sala: uma janela por cima, ou o endereço de fora (um PR de colega). */
export function usePeek(): (target: RoomTarget) => void {
  const { open } = useApp();
  return (target) => open({ kind: 'peek', target });
}
