import { Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { DeleteTaskHow } from '@shared/domain/tasks/card-required';
import { Button, CancelButton, Modal, ToneIcon, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { navigate, useRoute } from '@/lib/router';
import { t } from '@/textos';

/**
 * "Excluir tarefa": um modal que diz o que acontece. Sem card, a tarefa só sai
 * do Maestro. Com card, a pessoa escolhe: só tirar do Maestro (o card fica no
 * Azure e não volta para a lista) ou excluir também no Azure, onde o card vai
 * para a Lixeira do projeto. Nada é excluído antes do clique em "Excluir".
 */

const d = t.deleteTask;

export function DeleteTaskDialog({ taskId }: { taskId: string }): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const route = useRoute();
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  const [how, setHow] = useState<DeleteTaskHow>('maestro');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const name = useId();

  if (!task) {
    return (
      <Modal title={d.title} kind="danger" onClose={close} footer={<CancelButton />}>
        <p className="text-muted-foreground">{t.tasks.detail.notFound}</p>
      </Modal>
    );
  }

  const cardId = task.cardId;
  const inAzure = cardId !== undefined && how === 'azure';

  async function remove(): Promise<void> {
    setBusy(true);
    setProblem(null);
    try {
      await api.deleteTask(taskId, cardId === undefined ? 'maestro' : how);
      // Quem estava na tela da tarefa volta para a Sala: a tarefa não existe mais.
      if (route.screen === 'task') navigate({ screen: 'control' });
      close();
      notify(inAzure ? d.doneAzure(cardId) : d.done);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const refused = /card refused: (.*)$/s.exec(message)?.[1];
      setProblem(refused?.trim() || (message === d.creating ? d.creating : d.failed));
      setBusy(false);
    }
  }

  const choices: Array<{ value: DeleteTaskHow; label: string; hint: string }> = [
    { value: 'maestro', label: d.onlyMaestro, hint: d.onlyMaestroHint },
    { value: 'azure', label: d.alsoAzure, hint: d.alsoAzureHint },
  ];

  return (
    <Modal
      title={d.title}
      kind="danger"
      onClose={close}
      footer={
        <>
          <CancelButton />
          <Button
            variant="primary"
            busy={busy}
            disabled={busy}
            icon={<Trash2 aria-hidden className="size-4" />}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={() => void remove()}
            data-testid="delete-task-confirm"
          >
            {busy ? d.deleting : inAzure ? d.confirmAzure(cardId) : d.confirm}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4" data-testid="delete-task">
        <p className="rounded-md bg-muted px-4 py-3 font-medium">
          {cardId !== undefined ? <span className="mr-1.5 text-muted-foreground">#{cardId}</span> : null}
          {task.title}
        </p>
        {cardId === undefined ? (
          <p className="text-muted-foreground">{d.localOnly}</p>
        ) : (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm">{d.withCard(cardId)}</legend>
            {choices.map((choice) => (
              <label
                key={choice.value}
                className={cx(
                  'flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3',
                  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
                  how === choice.value ? (choice.value === 'azure' ? 'border-destructive bg-destructive-soft' : 'border-primary bg-card') : 'border-border bg-card hover:border-border-strong',
                )}
              >
                <input
                  type="radio"
                  name={name}
                  value={choice.value}
                  checked={how === choice.value}
                  onChange={() => setHow(choice.value)}
                  className="mt-1 size-4 shrink-0 accent-primary"
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="font-medium">{choice.label}</span>
                  <span className="text-sm text-muted-foreground">{choice.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {problem ? (
          <p role="alert" className="flex items-start gap-2 text-sm">
            <ToneIcon tone="danger" className="mt-0.5 shrink-0" />
            <span>{problem}</span>
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
