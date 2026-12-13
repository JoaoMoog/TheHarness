import { Archive } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { Button } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * Numa tarefa concluída há muito tempo: o aviso de que o que os agentes
 * fizeram foi para o arquivo, com "Trazer de volta".
 */
export function ArchivedNotice({ task }: { task: Task }): ReactNode {
  const { api, notify } = useApp();
  const [busy, setBusy] = useState(false);
  if (!task.archivedAt) return null;
  const a = t.archive;

  async function bringBack(): Promise<void> {
    setBusy(true);
    try {
      await api.bringBackArchived(task.id);
      notify(a.broughtBack);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={`archived-${task.id}`} data-archived-notice className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-border bg-muted/40 px-5 py-4">
      <Archive aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 basis-64">
        <h2 id={`archived-${task.id}`} className="text-sm font-semibold">
          {a.title}
        </h2>
        <p className="text-sm text-muted-foreground">{a.body}</p>
      </div>
      <Button size="sm" busy={busy} onClick={() => void bringBack()}>
        {a.bringBack}
      </Button>
    </section>
  );
}
