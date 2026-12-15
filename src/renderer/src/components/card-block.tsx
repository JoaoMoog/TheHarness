import { useEffect, useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { CardPreview } from '@shared/contracts/api';
import type { Task } from '@shared/domain/model';
import { Button, Disclosure, Panel, PanelHeader, TextInput, ToneIcon } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * O card da tarefa no Azure, já montado a partir do que a tarefa diz, e
 * "Criar card": um clique, nada mais para preencher. Nada é escrito no Azure do
 * cliente sem esse clique. Para uma tarefa criada antes de o card dela existir,
 * "Ligar" passa a acompanhar esse card.
 */

/** O que deu errado, em palavras que a pessoa entende: o que o Azure disse quando recusou, ou o que conferir. */
function problemOf(error: unknown, fallback: string): string {
  const message = String((error as Error)?.message ?? error);
  const refused = /card refused: (.*)$/s.exec(message)?.[1];
  if (refused) return t.cardBlock.refused(refused.trim());
  const taken = /card already on "(.*)"/.exec(message)?.[1];
  if (taken) return t.cardBlock.taken(taken);
  return fallback;
}

function LinkCard({ task }: { task: Task }): ReactNode {
  const { api, notify } = useApp();
  const id = useId();
  const [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function link(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const cardId = Number(number.trim());
    if (!Number.isInteger(cardId) || cardId <= 0) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.linkCard(task.id, cardId);
      notify(t.cardBlock.linked(cardId));
    } catch (error) {
      setProblem(problemOf(error, t.cardBlock.notFound));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Disclosure summary={t.cardBlock.linkTitle}>
      <form onSubmit={(event) => void link(event)} className="flex flex-wrap items-end gap-2">
        <label htmlFor={id} className="sr-only">
          {t.cardBlock.linkLabel}
        </label>
        <TextInput
          id={id}
          inputMode="numeric"
          pattern="[0-9]*"
          placeholder={t.cardBlock.linkLabel}
          className="w-40 font-mono"
          value={number}
          onChange={(event) => setNumber(event.target.value)}
        />
        <Button type="submit" size="sm" busy={busy}>
          {t.cardBlock.link}
        </Button>
      </form>
      {problem ? (
        <p className="mt-2 text-caption text-destructive" role="alert">
          {problem}
        </p>
      ) : null}
    </Disclosure>
  );
}

export function CardBlock({ task }: { task: Task }): ReactNode {
  const { api, notify } = useApp();
  const [preview, setPreview] = useState<CardPreview | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // O card acompanha o que a tarefa diz agora: uma correção aparece nele.
  const said = JSON.stringify([task.title, task.summary, task.acceptance, task.systemId, task.priority]);
  // Uma criação interrompida: o app está conferindo para o card não ser criado duas vezes.
  const checking = task.cardCreation !== undefined;

  useEffect(() => {
    let current = true;
    setUnavailable(false);
    api.previewCard(task.id).then(
      (next) => {
        if (current) setPreview(next);
      },
      () => {
        if (!current) return;
        setPreview(null);
        setUnavailable(true);
      },
    );
    return () => {
      current = false;
    };
  }, [api, task.id, said]);

  async function create(): Promise<void> {
    setCreating(true);
    setProblem(null);
    try {
      await api.createCard(task.id);
      const cardId = api.getSnapshot().tasks.find((candidate) => candidate.id === task.id)?.cardId;
      if (cardId !== undefined) notify(t.cardBlock.created(cardId));
    } catch (error) {
      setProblem(problemOf(error, t.cardBlock.failed));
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
          // Clicar enquanto uma criação está sendo conferida é seguro: o card é procurado antes de qualquer coisa ser criada.
          <Button size="sm" variant="primary" busy={creating} disabled={!preview} onClick={() => void create()}>
            {creating ? t.cardBlock.creating : t.cardBlock.create}
          </Button>
        }
      />
      <div className="flex flex-col gap-3 px-5 pb-5">
        {checking ? (
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {t.cardBlock.checking}
          </p>
        ) : (
          <>
            {/* Toda tarefa fica registrada no Azure: esta ainda não está. */}
            <p className="flex items-start gap-2 rounded-md bg-warning-soft px-3.5 py-2.5 text-sm" data-testid="no-card-warning">
              <ToneIcon tone="warn" className="mt-0.5 shrink-0" />
              <span>{t.cardRequired.taskWarning}</span>
            </p>
            <p className="text-sm text-muted-foreground">{t.cardBlock.intro}</p>
          </>
        )}
        {problem ? (
          <p className="rounded-md bg-destructive-soft px-3.5 py-2.5 text-sm" role="alert">
            {problem}
          </p>
        ) : null}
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
            {unavailable ? t.cardBlock.unavailable : t.cardBlock.loading}
          </p>
        )}
        <LinkCard task={task} />
      </div>
    </Panel>
  );
}
