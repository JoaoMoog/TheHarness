import { Mail, MessagesSquare } from 'lucide-react';
import type { InboxSource } from '@shared/domain/model';
import type { ReactNode } from 'react';
import type { TaskEffort } from '@shared/domain/model';
import { cx } from '@/components/kit';
import { t } from '@/textos';

/**
 * Duas etiquetas pequenas que a IA dá a um pedido: o tipo do card no board
 * (Bug, User Story, Feature...) e se ele é rápido ou demorado. Aparecem nas
 * listas de tarefas, na tarefa e nos pedidos que chegam pelo Teams.
 */

const EFFORT_STYLE: Record<TaskEffort, string> = {
  quick: 'border-success/40 bg-success-soft text-success',
  long: 'border-warning/40 bg-warning-soft text-warning',
};

export function TaskKind({ cardType, effort, className }: { cardType?: string; effort?: TaskEffort; className?: string }): ReactNode {
  if (!cardType && !effort) return null;
  return (
    <span className={cx('inline-flex shrink-0 items-center gap-1', className)}>
      {cardType ? (
        <span className="rounded border border-kind-card/50 px-1.5 py-px text-[0.6875rem] font-medium leading-4 text-kind-card">{cardType}</span>
      ) : null}
      {effort ? (
        <span className={cx('rounded border px-1.5 py-px text-[0.6875rem] font-medium leading-4', EFFORT_STYLE[effort])}>{t.teamsKind.effort[effort]}</span>
      ) : null}
    </span>
  );
}

/**
 * "Teams · Carlos Lima", com o link para abrir a conversa no Teams quando há um.
 * Do e-mail (18/12): "E-mail · Erro na 2ª via", com o link para abrir no Outlook.
 */
export function FromTeams({ chat, source }: { chat?: { name: string; url?: string }; source?: InboxSource }): ReactNode {
  if (!chat) return null;
  const email = source === 'email';
  const Icon = email ? Mail : MessagesSquare;
  const label = (
    <>
      <Icon aria-hidden className="size-3" />
      <span className="truncate">{email ? t.teamsKind.fromMail(chat.name) : t.teamsKind.fromChat(chat.name)}</span>
    </>
  );
  return chat.url ? (
    <a href={chat.url} target="_blank" rel="noreferrer" className="inline-flex min-h-6 min-w-0 items-center gap-1 hover:underline" title={email ? t.teamsKind.openInOutlook : t.teamsKind.openInTeams}>
      {label}
    </a>
  ) : (
    <span className="inline-flex min-w-0 items-center gap-1">{label}</span>
  );
}
