import { Brain, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { BrainNote } from '@shared/domain';
import { timeAgo } from '@shared/format/dates';
import { meaningfulWords } from '@shared/rules/brain';
import { taskRoute } from '@shared/routes';
import { Button, CancelButton, EmptyNote, Field, Panel, ScreenHeader, Select, Modal, Tag, TextArea, TextInput, closeDialogThen } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';
import { Checkbox } from '@/components/ui/checkbox';

/**
 * The second brain: what the person taught the AI, one note at a time. Every
 * correction made on a pre-validation lands here; anything else can be taught
 * by hand. Only the notes that match a request go with it to the AI.
 */

function NoteItem({ note }: { note: BrainNote }): ReactNode {
  const { api, snapshot, now, open, notify } = useApp();
  const system = snapshot.systems.find((candidate) => candidate.id === note.systemId);
  const repositories = snapshot.repositories.filter((repository) => note.repositoryIds.includes(repository.id));
  const task = note.source.taskId ? snapshot.tasks.find((candidate) => candidate.id === note.source.taskId) : undefined;
  const short = note.text.length > 60 ? `${note.text.slice(0, 57)}…` : note.text;

  async function remove(): Promise<void> {
    await api.removeNote(note.id);
    notify(t.brain.removed);
  }

  return (
    <li className="flex flex-col gap-2 px-5 py-4">
      <p className="whitespace-pre-line">{note.text}</p>
      {note.source.said ? <p className="text-sm text-muted-foreground">{t.brain.said(note.source.said)}</p> : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-caption text-muted-foreground">
        <Tag>{system?.name ?? t.brain.everySystem}</Tag>
        {repositories.map((repository) => (
          <Tag key={repository.id}>{repository.name}</Tag>
        ))}
        {note.paths.map((path) => (
          <code key={path} className="font-mono text-[0.75rem]">
            {path}
          </code>
        ))}
        {task ? (
          <a href={hrefFor(taskRoute(task))} className="underline-offset-2 hover:text-foreground hover:underline">
            {t.brain.fromTask(task.title)}
          </a>
        ) : null}
        <span>{t.brain.uses(note.uses)}</span>
        <span>{timeAgo(note.updatedAt, now)}</span>
        <span className="ml-auto flex gap-1">
          <Button
            size="sm"
            variant="ghost"
            aria-label={`${t.common.edit}: ${short}`}
            icon={<Pencil aria-hidden className="size-4" />}
            onClick={() => open({ kind: 'teach', noteId: note.id })}
          >
            {t.common.edit}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={t.brain.removeNamed(short)}
            icon={<Trash2 aria-hidden className="size-4" />}
            onClick={() => void remove()}
          >
            {t.brain.remove}
          </Button>
        </span>
      </div>
    </li>
  );
}

export function BrainScreen(): ReactNode {
  const { snapshot, open } = useApp();
  const searchId = useId();
  const systemFilterId = useId();
  const [query, setQuery] = useState('');
  const [systemId, setSystemId] = useState('');

  const notes = useMemo(() => {
    const words = [...meaningfulWords(query)];
    return snapshot.brain.filter((note) => {
      if (systemId && note.systemId !== systemId) return false;
      if (words.length === 0) return true;
      const said = meaningfulWords(`${note.text} ${note.paths.join(' ')}`);
      return words.every((word) => [...said].some((candidate) => candidate.startsWith(word)));
    });
  }, [snapshot.brain, query, systemId]);

  return (
    <>
      <ScreenHeader
        title={t.brain.title}
        intro={
          <>
            {t.brain.intro} {t.brain.keptHere}
          </>
        }
        actions={
          <Button variant="primary" icon={<Plus aria-hidden className="size-4" />} onClick={() => open({ kind: 'teach' })}>
            {t.brain.teach}
          </Button>
        }
      />

      <Panel aria-labelledby={`${searchId}-count`}>
        <div className="flex flex-wrap items-end gap-3 border-b border-border px-5 py-4">
          <div className="relative min-w-0 flex-1 basis-64">
            <label htmlFor={searchId} className="sr-only">
              {t.brain.search}
            </label>
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <TextInput
              id={searchId}
              type="search"
              className="pl-9"
              placeholder={t.brain.search}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          {snapshot.systems.length > 0 ? (
            <div className="w-56">
              <label htmlFor={systemFilterId} className="sr-only">
                {t.brain.system}
              </label>
              <Select id={systemFilterId} value={systemId} onChange={(event) => setSystemId(event.target.value)}>
                <option value="">{t.brain.allSystems}</option>
                {snapshot.systems.map((system) => (
                  <option key={system.id} value={system.id}>
                    {system.name}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
          <p id={`${searchId}-count`} className="w-full text-sm text-muted-foreground">
            <Brain aria-hidden className="mr-1.5 inline size-4 align-[-3px]" />
            {t.brain.count(notes.length)}
          </p>
        </div>
        {snapshot.brain.length === 0 ? (
          <EmptyNote>{t.brain.empty}</EmptyNote>
        ) : notes.length === 0 ? (
          <EmptyNote>{t.brain.emptySearch}</EmptyNote>
        ) : (
          <ul className="divide-y divide-border">
            {notes.map((note) => (
              <NoteItem key={note.id} note={note} />
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}

/** Writes a note by hand, or changes one. */
export function TeachDialog({ noteId, systemId }: { noteId?: string; systemId?: string }): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const formId = useId();
  const existing = noteId ? snapshot.brain.find((note) => note.id === noteId) : undefined;
  const [text, setText] = useState(existing?.text ?? '');
  const [system, setSystem] = useState(existing?.systemId ?? systemId ?? '');
  const [repositoryIds, setRepositoryIds] = useState<string[]>(existing?.repositoryIds ?? []);
  const [paths, setPaths] = useState((existing?.paths ?? []).join('\n'));
  const inSystem = snapshot.systems.find((candidate) => candidate.id === system);
  const repositories = snapshot.repositories.filter((repository) => !inSystem || inSystem.repositoryIds.includes(repository.id));

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = event.currentTarget;
    await api.saveNote({
      id: existing?.id,
      text,
      systemId: system || undefined,
      repositoryIds: repositoryIds.filter((id) => repositories.some((repository) => repository.id === id)),
      paths: paths
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    });
    notify(t.brain.saved);
    closeDialogThen(form, () => undefined);
  }

  return (
    <Modal
      title={existing ? t.brain.editTitle : t.brain.teach}
      onClose={close}
      footer={
        <>
          <CancelButton />
          <Button variant="primary" type="submit" form={formId} disabled={!text.trim()}>
            {t.brain.save}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={save} className="flex flex-col gap-4">
        <Field label={t.brain.note} hint={t.brain.noteHint} htmlFor={`${formId}-text`}>
          <TextArea id={`${formId}-text`} data-autofocus required grow value={text} onChange={(event) => setText(event.target.value)} />
        </Field>
        {snapshot.systems.length > 0 ? (
          <Field label={t.brain.system} htmlFor={`${formId}-system`}>
            <Select id={`${formId}-system`} value={system} onChange={(event) => setSystem(event.target.value)}>
              <option value="">{t.brain.everySystem}</option>
              {snapshot.systems.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        {repositories.length > 0 ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-sm font-medium">
              {t.connections.repository} <span className="font-normal text-muted-foreground">({t.common.optional})</span>
            </legend>
            <div className="flex flex-wrap gap-2">
              {repositories.map((repository) => (
                <label
                  key={repository.id}
                  className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring"
                >
                  <Checkbox
                    checked={repositoryIds.includes(repository.id)}
                    onCheckedChange={(checked) =>
                      setRepositoryIds((current) =>
                        checked === true ? [...current, repository.id] : current.filter((id) => id !== repository.id),
                      )
                    }
                    className="focus-visible:outline-none"
                  />
                  {repository.name}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        <Field label={t.brain.paths} hint={t.brain.pathsHint} htmlFor={`${formId}-paths`} optional>
          <TextArea
            id={`${formId}-paths`}
            grow
            className="font-mono text-caption"
            spellCheck={false}
            value={paths}
            onChange={(event) => setPaths(event.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}
