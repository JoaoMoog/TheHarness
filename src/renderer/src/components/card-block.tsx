import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { CardPreview } from '@shared/api';
import type { Task } from '@shared/domain';
import { Button, Disclosure, Panel, PanelHeader } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * The task's card in Azure, already put together from what the task says,
 * and "Criar card": one click, nothing else to fill in. Nothing is written to
 * the client's Azure without that click. Shown only where cards can be
 * created.
 */
export function CardBlock({ task }: { task: Task }): ReactNode {
  const { api, notify } = useApp();
  const [preview, setPreview] = useState<CardPreview | null>(null);
  const [creating, setCreating] = useState(false);
  // The card follows what the task says now: a correction shows in it.
  const said = JSON.stringify([task.title, task.summary, task.acceptance, task.systemId, task.priority, task.dueOn]);

  useEffect(() => {
    let current = true;
    api.previewCard(task.id).then(
      (next) => current && setPreview(next),
      () => current && setPreview(null),
    );
    return () => {
      current = false;
    };
  }, [api, task.id, said]);

  async function create(): Promise<void> {
    setCreating(true);
    try {
      await api.createCard(task.id);
      const cardId = api.getSnapshot().tasks.find((candidate) => candidate.id === task.id)?.cardId;
      if (cardId !== undefined) notify(t.cardBlock.created(cardId));
    } finally {
      setCreating(false);
    }
  }

  return (
    <Panel aria-labelledby="task-card-title">
      <PanelHeader
        title={t.cardBlock.title}
        id="task-card-title"
        action={
          <Button size="sm" variant="primary" busy={creating} disabled={!preview} onClick={() => void create()}>
            {creating ? t.cardBlock.creating : t.cardBlock.create}
          </Button>
        }
      />
      <div className="flex flex-col gap-3 px-5 pb-5">
        <p className="text-sm text-muted-foreground">{t.cardBlock.intro}</p>
        {preview ? (
          <>
            <p className="rounded-md bg-muted px-4 py-3 text-sm">{t.cardBlock.where(preview.board, preview.project, preview.type)}</p>
            <Disclosure summary={t.cardBlock.technical}>
              <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)]">
                {preview.fields.map((field) => (
                  <div key={field.label} className="contents">
                    <dt className="text-muted-foreground">{field.label}</dt>
                    <dd className="whitespace-pre-line">{field.value}</dd>
                  </div>
                ))}
              </dl>
              <pre className="mt-3 max-h-64 overflow-auto rounded-md bg-muted p-3 font-mono text-[0.75rem]">{preview.technical}</pre>
            </Disclosure>
          </>
        ) : (
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {t.cardBlock.loading}
          </p>
        )}
      </div>
    </Panel>
  );
}
