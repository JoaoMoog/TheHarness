import { Pencil, RotateCcw, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { BrainNote, RepositoryDef, RepoStudy } from '@shared/domain/model';
import { noteLabel } from '@shared/domain/brain/brain-search';
import { timeAgo } from '@shared/presentation/format/dates';
import { taskRoute } from '@shared/contracts/routes';
import { Button, Pill, Tag } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/** Uma nota do Cérebro por extenso (com Editar, Apagar e Trazer de volta) e a linha da leitura de um repositório. */

export const shortOf = (text: string): string => (text.length > 60 ? `${text.slice(0, 57)}…` : text);

/** Em que pé está a leitura de um repositório, numa linha. */
export function studyLine(study: RepoStudy | undefined, repository: RepositoryDef, notes: number, now: Date): string {
  if (!repository.localPath || study?.state === 'not-cloned') return t.brain.study.notCloned;
  if (!study) return t.brain.study.waiting;
  if (study.state === 'reading') return t.brain.study.reading;
  if (study.state === 'failed') return t.brain.study.failed;
  return t.brain.study.done(study.at ? timeAgo(study.at, now) : '', notes);
}

/** Uma nota inteira: o que diz, de onde veio, e os botões para mudar, apagar ou trazer de volta. */
export function NoteBody({ note, onRemoved }: { note: BrainNote; onRemoved?: () => void }): ReactNode {
  const { api, snapshot, now, open, notify } = useApp();
  const system = snapshot.systems.find((candidate) => candidate.id === note.systemId);
  const repositories = snapshot.repositories.filter((repository) => note.repositoryIds.includes(repository.id));
  const task = note.source.taskId ? snapshot.tasks.find((candidate) => candidate.id === note.source.taskId) : undefined;
  const short = shortOf(note.text);
  const resting = note.status === 'archived' || note.status === 'replaced';

  async function remove(): Promise<void> {
    await api.removeNote(note.id);
    notify(t.brain.removed);
    onRemoved?.();
  }

  async function restore(): Promise<void> {
    await api.restoreNote(note.id);
    notify(t.brain.restoredNote);
  }

  return (
    <>
      <p className="whitespace-pre-line">{note.text}</p>
      {note.source.said ? <p className="text-sm text-muted-foreground">{t.brain.said(note.source.said)}</p> : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-caption text-muted-foreground">
        <Tag>{t.brain.kinds[note.kind]}</Tag>
        <Tag>{system?.name ?? t.brain.everySystem}</Tag>
        {repositories.map((repository) => (
          <Tag key={repository.id}>{repository.name}</Tag>
        ))}
        {note.paths.map((path) => (
          <code key={path} className="font-mono text-[0.75rem]">
            {path}
          </code>
        ))}
        {note.status === 'review' ? <Pill tone="warn">{t.brain.waiting}</Pill> : null}
        {note.status === 'archived' ? <Pill tone="neutral">{t.brain.archived}</Pill> : null}
        {note.status === 'replaced' ? <Pill tone="neutral">{t.brain.replaced}</Pill> : null}
        {note.trust === 'low' ? <Pill tone="warn">{t.brain.trust.low}</Pill> : <span>{t.brain.trust[note.trust]}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-caption text-muted-foreground">
        <span>{noteLabel(note)}</span>
        {task ? (
          <a href={hrefFor(taskRoute(task))} className="underline-offset-2 hover:text-foreground hover:underline">
            {t.brain.fromTask(task.title)}
          </a>
        ) : null}
        <span>{t.brain.uses(note.uses)}</span>
        <span>{note.checkedAt ? t.brain.checked(timeAgo(note.checkedAt, now)) : timeAgo(note.updatedAt, now)}</span>
        <span className="ml-auto flex gap-1">
          {resting ? (
            <Button size="sm" variant="ghost" aria-label={t.brain.restoreNamed(short)} icon={<RotateCcw aria-hidden className="size-4" />} onClick={() => void restore()}>
              {t.brain.restore}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              aria-label={`${t.common.edit}: ${short}`}
              icon={<Pencil aria-hidden className="size-4" />}
              onClick={() => open({ kind: 'teach', noteId: note.id })}
            >
              {t.common.edit}
            </Button>
          )}
          <Button size="sm" variant="ghost" aria-label={t.brain.removeNamed(short)} icon={<Trash2 aria-hidden className="size-4" />} onClick={() => void remove()}>
            {t.brain.remove}
          </Button>
        </span>
      </div>
    </>
  );
}
