import { ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { CapturedImage, InboxItem, Task } from '@shared/domain/model';
import { tasksToOffer } from '@shared/domain/tasks/pending';
import { suggestTitle } from '@shared/domain/tasks/request';
import { Modal, useDismiss } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/* ----------------------------------- o pedido vira pendência de uma tarefa */

function TaskChoices({ item }: { item: InboxItem }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const dismiss = useDismiss();
  const inHand = tasksToOffer(snapshot, item.from, Number.MAX_SAFE_INTEGER);
  const other = snapshot.tasks.filter((task) => task.stage === 'todo');

  async function choose(task: Task): Promise<void> {
    await api.attachRequestToTask(item.id, task.id);
    notify(t.pending.attached(task.title));
    dismiss();
  }

  const list = (title: string, tasks: Task[], autofocus: boolean): ReactNode =>
    tasks.length === 0 ? null : (
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        <ul className="flex flex-col gap-1.5">
          {tasks.map((task, index) => (
            <li key={task.id}>
              <button
                type="button"
                data-autofocus={autofocus && index === 0 ? true : undefined}
                onClick={() => void choose(task)}
                className="flex w-full items-center gap-3 rounded-md border border-border px-3.5 py-2.5 text-left hover:border-primary hover:bg-accent"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{task.title}</span>
                  <span className="text-caption text-muted-foreground">
                    {[t.stage[task.stage], snapshot.systems.find((system) => system.id === task.systemId)?.name]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    );

  return (
    <div className="flex flex-col gap-5">
      <p className="rounded-md bg-muted px-4 py-3">{suggestTitle(item.text)}</p>
      {inHand.length + other.length === 0 ? <p className="text-muted-foreground">{t.pending.attachNone}</p> : null}
      {list(t.pending.attachInHand, inHand, true)}
      {list(t.pending.attachOther, other, inHand.length === 0)}
    </div>
  );
}

export function AttachDialog({ inboxId }: { inboxId: string }): ReactNode {
  const { snapshot, close } = useApp();
  // Depois que vira pendência, o pedido sai da Caixa de entrada; ele continua à mostra enquanto a janela fecha.
  const [item] = useState(() => snapshot.inbox.find((candidate) => candidate.id === inboxId));
  useEffect(() => {
    if (!item) close();
  }, [item, close]);
  if (!item) return null;

  return (
    <Modal title={t.pending.attachTitle} onClose={close}>
      <TaskChoices item={item} />
    </Modal>
  );
}

/* --------------------------------------------- o print, em tamanho real */

export function ImageDialog({ image, caption }: { image: CapturedImage; caption: string }): ReactNode {
  const { close } = useApp();
  return (
    <Modal title={t.pending.seePrint} onClose={close} width="lg">
      <img
        src={image.src}
        width={image.width}
        height={image.height}
        alt={t.pending.printOf(caption)}
        className="h-auto max-w-full rounded-md border border-border"
      />
    </Modal>
  );
}
