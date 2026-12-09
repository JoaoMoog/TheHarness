import { ChevronRight, Inbox, X } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { PendingItem } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { suggestTitle } from '@shared/domain/tasks/request';
import { taskRoute } from '@shared/contracts/routes';
import { Button, TextInput, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';
import { Checkbox } from '@/components/ui/checkbox';

/**
 * Pendências: os ajustes que alguém pediu no meio do caminho. Cada uma é uma
 * caixa de marcar, então se livrar dela leva um clique.
 */

function PendingRow({
  item,
  showTask,
  removable,
  onTick,
}: {
  item: PendingItem;
  showTask: boolean;
  removable: boolean;
  onTick?: (id: string) => void;
}): ReactNode {
  const { api, snapshot, now, open, notify } = useApp();
  const done = item.doneAt !== undefined;
  const task = snapshot.tasks.find((candidate) => candidate.id === item.taskId);
  const short = suggestTitle(item.text);
  const [image] = item.images ?? [];

  return (
    <li className="flex items-start gap-3 px-5 py-3">
      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
        <Checkbox
          checked={done}
          onCheckedChange={(checked) => {
            onTick?.(item.id);
            void api.setPendingDone(item.id, checked === true);
          }}
          className="mt-0.5"
        />
        <span className={cx('min-w-0 whitespace-pre-line', done && 'text-muted-foreground line-through')}>{item.text}</span>
      </label>
      <div className="flex shrink-0 items-center gap-2">
        {image ? (
          <button
            type="button"
            aria-label={t.pending.printOf(short)}
            title={t.pending.seePrint}
            onClick={() => open({ kind: 'image', image, caption: short })}
            className="overflow-hidden rounded-md border border-border hover:border-border-strong"
          >
            <img src={image.src} alt="" className="h-9 w-14 object-cover object-left-top" />
          </button>
        ) : null}
        {removable && !done ? (
          // No fim, não era desta tarefa: volta para a Caixa de entrada, como o pedido que era.
          <button
            type="button"
            aria-label={t.pending.backToInbox(short)}
            title={t.pending.backToInboxShort}
            onClick={() => void api.detachPending(item.id).then(() => notify(t.pending.back))}
            className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Inbox aria-hidden className="size-4" />
          </button>
        ) : null}
        {removable ? (
          <button
            type="button"
            aria-label={t.pending.remove(short)}
            onClick={() => void api.removePending(item.id)}
            className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X aria-hidden className="size-4" />
          </button>
        ) : null}
      </div>
      <p className="order-last basis-full pl-7 text-caption text-muted-foreground">
        {[item.from, timeAgo(item.createdAt, now)].filter(Boolean).join(' · ')}
        {showTask && task ? (
          <>
            {' · '}
            <a href={hrefFor(taskRoute(task))} className="font-medium text-primary hover:underline">
              {task.title}
            </a>
          </>
        ) : null}
      </p>
    </li>
  );
}

const LIST = 'divide-y divide-border [&>li]:flex-wrap';

/**
 * As pendências abertas de uma tarefa, no cartão do quadro: fechadas numa
 * linha, abertas como caixas de marcar. Uma marcada agora fica riscada no lugar
 * até a pessoa sair da tela, para um clique errado se desfazer.
 */
export function CardPending({ taskId }: { taskId: string }): ReactNode {
  const { api, snapshot } = useApp();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState(false);
  const mine = snapshot.pending.filter((item) => item.taskId === taskId && (item.doneAt === undefined || ticked.has(item.id)));
  const openCount = mine.filter((item) => item.doneAt === undefined).length;
  if (mine.length === 0) return null;
  const listId = `card-pending-${taskId}`;

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
        className="group inline-flex w-fit cursor-pointer items-center gap-1 rounded-sm text-caption font-medium text-muted-foreground hover:text-foreground"
      >
        <ChevronRight aria-hidden className={cx('size-3.5 shrink-0 transition-transform', open && 'rotate-90')} />
        {t.pending.count(openCount)}
      </button>
      {open ? (
        <ul id={listId} className="flex flex-col gap-1.5 pl-1">
          {[...mine].sort(newestFirst).map((item) => {
            const done = item.doneAt !== undefined;
            return (
              <li key={item.id}>
                <label className="flex cursor-pointer items-start gap-2 text-caption leading-snug">
                  <Checkbox
                    checked={done}
                    onCheckedChange={(checked) => {
                      setTicked((current) => new Set(current).add(item.id));
                      void api.setPendingDone(item.id, checked === true);
                    }}
                    className="mt-px size-3.5"
                  />
                  <span className={cx('line-clamp-3 min-w-0 whitespace-pre-line [overflow-wrap:anywhere]', done && 'text-muted-foreground line-through')}>{item.text}</span>
                </label>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

const newestFirst = (a: PendingItem, b: PendingItem): number => b.createdAt.localeCompare(a.createdAt);

/** As pendências de uma tarefa, com um campo para escrever uma nova. */
export function TaskPendingList({ taskId, items }: { taskId: string; items: PendingItem[] }): ReactNode {
  const { api } = useApp();
  const [text, setText] = useState('');

  async function add(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const pending = text.trim();
    if (!pending) return;
    await api.addPending(taskId, { text: pending, source: 'other' });
    setText('');
  }

  return (
    <>
      {items.length === 0 ? (
        <p className="px-5 pb-3 text-muted-foreground">{t.pending.emptyTask}</p>
      ) : (
        <ul className={LIST}>
          {items.map((item) => (
            <PendingRow key={item.id} item={item} showTask={false} removable />
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex flex-wrap items-center gap-2 border-t border-border px-5 py-3">
        <label htmlFor={`pending-new-${taskId}`} className="sr-only">
          {t.pending.addLabel}
        </label>
        <TextInput
          id={`pending-new-${taskId}`}
          className="min-w-0 flex-1 basis-56"
          placeholder={t.pending.addPlaceholder}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit">{t.pending.add}</Button>
      </form>
    </>
  );
}
