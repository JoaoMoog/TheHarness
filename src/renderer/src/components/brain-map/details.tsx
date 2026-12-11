import { Pencil, RefreshCw, RotateCcw, Sparkles, Trash2, X } from 'lucide-react';
import { useId } from 'react';
import type { ReactNode } from 'react';
import type { BrainNote, RepositoryDef, RepoStudy } from '@shared/domain/model';
import type { BrainActivity, BrainGraph, GraphNode } from '@shared/domain/brain/graph';
import { noteLabel } from '@shared/domain/brain/brain-search';
import { studyNotes } from '@shared/domain/brain/study';
import { timeAgo } from '@shared/presentation/format/dates';
import { taskRoute } from '@shared/contracts/routes';
import { Button, Panel, Pill, Tag, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';
import { WORKER_ICON, workerName } from './brain-map';

/**
 * O que aparece ao lado do mapa do Cérebro: o detalhe do ponto escolhido (uma
 * nota inteira, com Editar e Apagar; um repositório e o que já foi lido dele;
 * um sistema; um arquivo e quem o cita) e, sem ponto escolhido, quem está
 * mexendo no Cérebro agora.
 */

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

/* ------------------------------------------------- o ponto escolhido */

/** Uma lista curta de pontos ligados, cada um levando a ele no mapa. */
function NodeList({ title, nodes, onSelect }: { title: string; nodes: readonly GraphNode[]; onSelect: (id: string) => void }): ReactNode {
  if (nodes.length === 0) return null;
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-caption font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      <ul className="flex flex-col">
        {nodes.map((node) => (
          <li key={node.id}>
            <button
              type="button"
              onClick={() => onSelect(node.id)}
              className="flex w-full min-w-0 items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span
                aria-hidden
                className="mt-1.5 size-2 shrink-0 rounded-full"
                style={{ background: node.kind === 'note' ? `var(--brain-${node.note!.kind})` : node.kind === 'path' ? 'var(--brain-path)' : 'var(--brain-repository)' }}
              />
              <span className={cx('min-w-0 flex-1', node.kind === 'path' && 'font-mono text-caption')}>{node.kind === 'note' ? shortOf(node.label) : node.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function NodeDetail({ node, graph, onSelect }: { node: GraphNode; graph: BrainGraph; onSelect: (id: string | undefined) => void }): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const titleId = useId();
  const linked = graph.links
    .filter((link) => link.source === node.id || link.target === node.id)
    .map((link) => graph.nodes.find((candidate) => candidate.id === (link.source === node.id ? link.target : link.source)))
    .filter((candidate): candidate is GraphNode => candidate !== undefined);
  const notes = linked.filter((each) => each.kind === 'note');
  const others = linked.filter((each) => each.kind !== 'note');

  const heading: Record<GraphNode['kind'], string> = {
    hub: t.brain.map.hub,
    system: t.brain.map.system,
    repository: t.brain.map.repository,
    note: node.note ? t.brain.kinds[node.note.kind] : '',
    path: t.brain.map.path,
  };

  let body: ReactNode = null;
  if (node.kind === 'note') {
    const note = snapshot.brain.find((candidate) => candidate.id === node.ref);
    body = note ? (
      <>
        <div className="flex flex-col gap-2">
          <NoteBody note={note} onRemoved={() => onSelect(undefined)} />
        </div>
        <NodeList title={t.brain.map.linkedTo} nodes={others} onSelect={onSelect} />
        <NodeList title={t.brain.review.conflict} nodes={notes} onSelect={onSelect} />
      </>
    ) : null;
  } else if (node.kind === 'repository') {
    const repository = snapshot.repositories.find((candidate) => candidate.id === node.ref);
    const study = snapshot.brainStudy?.find((each) => each.repositoryId === node.ref);
    const reading = study?.state === 'reading';
    body = repository ? (
      <>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {studyLine(study, repository, studyNotes(snapshot.brain, repository.id), now)}
        </p>
        {study?.state === 'done' && study.aiAt ? (
          <span>
            <Tag>
              <Sparkles aria-hidden className="mr-1 inline size-3.5 align-[-2px]" />
              {t.brain.study.withAi}
            </Tag>
          </span>
        ) : null}
        {repository.localPath ? (
          <span>
            <Button
              size="sm"
              disabled={reading}
              aria-label={t.brain.study.readAgainNamed(repository.name)}
              icon={<RefreshCw aria-hidden className={reading ? 'size-4 animate-spin' : 'size-4'} />}
              onClick={() => {
                notify(t.brain.study.started);
                void api.studyBrain(repository.id);
              }}
            >
              {t.brain.study.readAgain}
            </Button>
          </span>
        ) : null}
        <NodeList title={t.brain.map.notesHere(notes.length)} nodes={notes} onSelect={onSelect} />
      </>
    ) : null;
  } else if (node.kind === 'path') {
    body = <NodeList title={t.brain.map.citedBy} nodes={notes} onSelect={onSelect} />;
  } else {
    body = (
      <>
        <NodeList title={t.brain.map.repositoriesHere} nodes={others.filter((each) => each.kind === 'repository')} onSelect={onSelect} />
        <NodeList title={t.brain.map.notesHere(notes.length)} nodes={notes} onSelect={onSelect} />
      </>
    );
  }

  return (
    <Panel aria-labelledby={titleId} data-detail={node.kind}>
      <header className="flex items-start gap-3 border-b border-border px-5 pt-4 pb-3">
        <div className="min-w-0 flex-1">
          <p className="text-caption font-medium tracking-wide text-muted-foreground uppercase">{heading[node.kind]}</p>
          <h2 id={titleId} className={cx('font-heading font-semibold', node.kind === 'note' ? 'sr-only' : 'truncate text-base', node.kind === 'path' && 'font-mono text-sm')}>
            {node.kind === 'note' ? shortOf(node.label) : node.label}
          </h2>
        </div>
        <Button size="sm" variant="ghost" aria-label={t.brain.map.close} icon={<X aria-hidden className="size-4" />} onClick={() => onSelect(undefined)} />
      </header>
      <div className="flex flex-col gap-4 px-5 py-4">{body}</div>
    </Panel>
  );
}

/* ---------------------------------------------- quem mexe no Cérebro agora */

export function BrainNowPanel({ activity, onSelect }: { activity: readonly BrainActivity[]; onSelect: (id: string) => void }): ReactNode {
  const { snapshot, now } = useApp();
  const titleId = useId();
  return (
    <Panel aria-labelledby={titleId}>
      <header className="border-b border-border px-5 pt-4 pb-3">
        <h2 id={titleId} className="flex items-center gap-2 font-heading text-base font-semibold">
          {activity.length > 0 ? (
            <span aria-hidden className="relative flex size-2.5">
              <span className="absolute inline-flex size-full rounded-full bg-kind-agent opacity-60 motion-safe:animate-ping" />
              <span className="relative inline-flex size-2.5 rounded-full bg-kind-agent" />
            </span>
          ) : null}
          {t.brain.map.now.title}
        </h2>
        <p className="text-sm text-muted-foreground">{t.brain.map.now.intro}</p>
      </header>
      {activity.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted-foreground">{t.brain.map.now.nobody}</p>
      ) : (
        <ul className="divide-y divide-border">
          {activity.map((each) => {
            const Icon = WORKER_ICON[each.worker];
            const writing = each.action === 'writing';
            const task = each.taskId ? snapshot.tasks.find((candidate) => candidate.id === each.taskId) : undefined;
            const repository = each.worker === 'reader' ? snapshot.repositories.find((candidate) => `repo:${candidate.id}` === each.targets[0]) : undefined;
            return (
              <li key={each.id} className="flex items-center gap-3 px-5 py-3" data-worker={each.worker}>
                <span
                  className={cx(
                    'grid size-9 shrink-0 place-items-center rounded-full ring-2',
                    writing ? 'bg-success-soft text-success ring-success/60' : 'bg-kind-agent/15 text-kind-agent ring-kind-agent/60',
                  )}
                >
                  <Icon aria-hidden className="size-4" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">{workerName(each.worker)}</span>
                  <span className="truncate text-caption text-muted-foreground">
                    {writing
                      ? `${t.brain.map.now.wrote(each.targets.length)}${each.at ? ` · ${timeAgo(each.at, now)}` : ''}`
                      : repository
                        ? t.brain.map.now.readingRepository(repository.name)
                        : t.brain.map.now.reading(each.targets.length)}
                    {task ? (
                      <>
                        {' '}
                        <a href={hrefFor(taskRoute(task))} className="text-primary hover:underline">
                          {t.brain.map.now.readingFor(task.cardId ? `#${task.cardId}` : task.title)}
                        </a>
                      </>
                    ) : null}
                  </span>
                </span>
                {writing && each.targets[0] ? (
                  <Button size="sm" variant="ghost" onClick={() => onSelect(each.targets[0]!)}>
                    {t.brain.map.see}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

