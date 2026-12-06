import { useId, useMemo, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { recentRequesters } from '@shared/domain/tasks/request';
import { toLocalDateString } from '@shared/kernel/time';
import { Button, Field, Segmented, Select, TextArea, TextInput } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * Corrigir uma tarefa onde ela está, em vez de numa janela antes de ela
 * existir: a IA (ou as regras) a escreveu, e a pessoa conserta o que está
 * errado. Uma mudança no que foi pedido deixa desatualizada a leitura que a IA
 * fez do código.
 */

type Priority = 1 | 2 | 3;

const PRIORITY_OPTIONS = ([1, 2, 3] as const).map((value) => ({ value: String(value), label: t.tasks.priority[value] }));

export function TaskFields({ task, onDone }: { task: Task; onDone: () => void }): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const f = t.taskFields;
  const id = useId();
  const [title, setTitle] = useState(task.title);
  const [summary, setSummary] = useState(task.summary);
  const [acceptance, setAcceptance] = useState(task.acceptance.join('\n'));
  const [system, setSystem] = useState(task.systemId ?? '');
  const [priority, setPriority] = useState<Priority>(task.priority);
  const [dueOn, setDueOn] = useState(task.dueOn ?? '');
  const [from, setFrom] = useState(task.requestedBy ?? '');
  const recent = useMemo(() => recentRequesters(snapshot), [snapshot]);

  const inDays = (days: number): string => toLocalDateString(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
  const dueShortcuts = [
    { label: f.dueToday, value: inDays(0) },
    { label: f.dueTomorrow, value: inDays(1) },
    { label: f.dueWeek, value: inDays(7) },
    { label: f.dueNone, value: '' },
  ];

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const wasRead = task.prevalidation?.status === 'done';
    await api.editTask(task.id, {
      title,
      summary,
      acceptance: acceptance.split('\n'),
      systemId: system || null,
      priority,
      dueOn: dueOn || null,
      requestedBy: from,
    });
    const after = api.getSnapshot().tasks.find((candidate) => candidate.id === task.id);
    notify(wasRead && after?.prevalidation?.status === 'stale' ? f.stale : f.saved);
    onDone();
  }

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>): void {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    onDone();
  }

  return (
    <form onSubmit={save} onKeyDown={onKeyDown} className="flex flex-col gap-4 px-5 pb-5">
      <Field label={f.title} htmlFor={`${id}-title`}>
        {/* Foi o "Corrigir" que abriu isto: o primeiro campo fica com o teclado. */}
        <TextInput id={`${id}-title`} autoFocus required value={title} onChange={(event) => setTitle(event.target.value)} />
      </Field>
      <Field label={f.summary} htmlFor={`${id}-summary`}>
        <TextArea id={`${id}-summary`} required grow value={summary} onChange={(event) => setSummary(event.target.value)} />
      </Field>
      <Field label={f.acceptance} hint={f.acceptanceHint} htmlFor={`${id}-acceptance`} optional>
        <TextArea
          id={`${id}-acceptance`}
          grow
          className="min-h-[calc(2lh+1rem+2px)]"
          value={acceptance}
          onChange={(event) => setAcceptance(event.target.value)}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        {snapshot.systems.length === 0 ? null : (
          <Field label={f.system} htmlFor={`${id}-system`}>
            <Select id={`${id}-system`} value={system} onChange={(event) => setSystem(event.target.value)}>
              <option value="">{f.systemUnknown}</option>
              {snapshot.systems.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <div className="flex min-w-0 flex-col items-start gap-1.5">
          {/* O grupo diz o próprio nome às tecnologias assistivas; este é o rótulo que as pessoas veem. */}
          <span aria-hidden className="text-sm font-medium">
            {f.priority}
          </span>
          <Segmented label={f.priority} value={String(priority)} onChange={(value) => setPriority(Number(value) as Priority)} options={PRIORITY_OPTIONS} />
        </div>
      </div>

      <Field label={f.due} htmlFor={`${id}-due`} optional>
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-44 shrink-0">
            <TextInput id={`${id}-due`} type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
          </span>
          <span role="group" aria-label={f.dueShortcuts} className="flex flex-wrap gap-1.5">
            {dueShortcuts.map((shortcut) => (
              <button
                key={shortcut.label}
                type="button"
                aria-pressed={dueOn === shortcut.value}
                onClick={() => setDueOn(shortcut.value)}
                className="h-8 rounded-full border border-border px-3 text-caption font-medium text-muted-foreground hover:border-border-strong hover:text-foreground aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-foreground"
              >
                {shortcut.label}
              </button>
            ))}
          </span>
        </div>
      </Field>

      <Field label={f.from} htmlFor={`${id}-from`} optional>
        <TextInput id={`${id}-from`} list={`${id}-names`} autoComplete="off" value={from} onChange={(event) => setFrom(event.target.value)} />
        <datalist id={`${id}-names`}>
          {recent.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </Field>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          {f.cancel}
        </Button>
        <Button variant="primary" type="submit">
          {f.save}
        </Button>
      </div>
    </form>
  );
}
