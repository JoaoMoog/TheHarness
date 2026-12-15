import { useCallback } from 'react';
import type { InboxItem, Task } from '@shared/domain/model';
import { cardRequired, cardTextOf, requestCardText } from '@shared/domain/tasks/card-required';
import { useApp } from '@/lib/app';
import type { ReadyCard } from '@/lib/app';

/**
 * "Tarefa sempre no Azure" na tela: com o Azure ligado, "Virar tarefa" abre o
 * rascunho do card (tipo, título, onde fica na árvore) em vez de criar uma
 * tarefa só neste computador. O pedido sai quando o card é criado, e a tarefa
 * chega pela leitura dos cards. Sem o Azure, `required` é falso e tudo segue
 * como antes.
 */
export interface CardFirst {
  required: boolean;
  /** Abre o rascunho do card de um pedido anotado. */
  fromRequest(item: Pick<InboxItem, 'id' | 'text' | 'from' | 'systemId' | 'suggestion'>): void;
  /** Abre o rascunho do card de uma tarefa que existe só no Maestro. */
  forTask(task: Task): void;
}

/** O que já está escrito vira o card do rascunho, como está. */
const readyOf = (from: { title: string; summary: string; acceptance: string[]; cardType?: string }): ReadyCard => ({
  title: from.title,
  summary: from.summary,
  acceptance: from.acceptance,
  ...(from.cardType ? { type: from.cardType } : {}),
});

export function useCardFirst(): CardFirst {
  const { snapshot, open } = useApp();
  const required = cardRequired(snapshot);
  const fromRequest = useCallback<CardFirst['fromRequest']>(
    (item) => {
      const systemId = item.systemId ?? undefined;
      // Um pedido que a IA já entendeu vai como ela escreveu; senão, o rascunho é montado agora.
      const ready = item.suggestion ? readyOf(item.suggestion) : undefined;
      open({ kind: 'spoken-card', text: requestCardText(item), inboxId: item.id, ...(systemId ? { systemId } : {}), ...(ready ? { ready } : {}) });
    },
    [open],
  );
  const forTask = useCallback<CardFirst['forTask']>(
    (task) => open({ kind: 'spoken-card', text: cardTextOf(task), taskId: task.id, ready: readyOf(task), ...(task.systemId ? { systemId: task.systemId } : {}) }),
    [open],
  );
  return { required, fromRequest, forTask };
}
