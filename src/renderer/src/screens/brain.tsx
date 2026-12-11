import { Brain, FolderGit2, FolderOpen, Pencil, Plus, RefreshCw, RotateCcw, Search, Sparkles, Trash2, Undo2 } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { BrainEvent, BrainNote, NoteKind, RepositoryDef, RepoStudy, SystemDef } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { meaningfulWords } from '@shared/domain/brain/brain';
import { noteLabel } from '@shared/domain/brain/brain-search';
import { taskRoute } from '@shared/contracts/routes';
import { canUndo } from '@shared/domain/brain/brain-state';
import { studyNotes } from '@shared/domain/brain/study';
import { Button, CancelButton, Disclosure, EmptyNote, Field, Modal, Panel, Pill, ScreenHeader, Select, Tag, TextArea, TextInput, closeDialogThen } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';
import { Checkbox } from '@/components/ui/checkbox';
import { ListSearch, Pager } from '@/components/pager';
import { matches, pageOf } from '@shared/kernel/page';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

/**
 * O Cérebro (segundo cérebro): o que a IA sabe sobre o trabalho da pessoa. Ele
 * se preenche sozinho (as mudanças dos agentes estão em "Aprendi esta semana",
 * cada uma com Desfazer), pergunta à pessoa só o que não consegue decidir
 * ("Para conferir"), e toda nota pode ser lida, mudada, removida ou trazida de
 * volta. Só as notas que combinam com um pedido vão com ele para a IA.
 */

const KINDS: readonly NoteKind[] = ['where', 'how-it-works', 'how-to', 'careful', 'who', 'preference'];
const shortOf = (text: string): string => (text.length > 60 ? `${text.slice(0, 57)}…` : text);

/** O título de um painel, com uma linha embaixo dizendo para que ele serve. */
function Heading({ id, title, intro }: { id: string; title: string; intro: string }): ReactNode {
  return (
    <header className="border-b border-border px-5 pt-4 pb-3">
      <h2 id={id} className="font-heading text-base font-semibold">
        {title}
      </h2>
      <p className="text-sm text-muted-foreground">{intro}</p>
    </header>
  );
}

/* -------------------------------------------------------------- uma nota */

function NoteItem({ note }: { note: BrainNote }): ReactNode {
  const { api, snapshot, now, open, notify } = useApp();
  const system = snapshot.systems.find((candidate) => candidate.id === note.systemId);
  const repositories = snapshot.repositories.filter((repository) => note.repositoryIds.includes(repository.id));
  const task = note.source.taskId ? snapshot.tasks.find((candidate) => candidate.id === note.source.taskId) : undefined;
  const short = shortOf(note.text);
  const resting = note.status === 'archived' || note.status === 'replaced';

  async function remove(): Promise<void> {
    await api.removeNote(note.id);
    notify(t.brain.removed);
  }

  async function restore(): Promise<void> {
    await api.restoreNote(note.id);
    notify(t.brain.restoredNote);
  }

  return (
    <li className="flex flex-col gap-2 px-5 py-4">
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
    </li>
  );
}

/* ------------------------------------------- o que ele leu dos projetos */

/** Em que pé está a leitura de um repositório, numa linha. */
function studyLine(study: RepoStudy | undefined, repository: RepositoryDef, notes: number, now: Date): string {
  if (!repository.localPath || study?.state === 'not-cloned') return t.brain.study.notCloned;
  if (!study) return t.brain.study.waiting;
  if (study.state === 'reading') return t.brain.study.reading;
  if (study.state === 'failed') return t.brain.study.failed;
  return t.brain.study.done(study.at ? timeAgo(study.at, now) : '', notes);
}

/** Uma linha do painel: um repositório, ou o sistema que ainda não tem nenhum. */
type StudyLine = { system: SystemDef; repository?: RepositoryDef };

/** Quantos repositórios cabem numa página do que o Cérebro já leu. */
const STUDY_PAGE = 10;

/**
 * Os projetos escolhidos e o que o Cérebro já leu de cada repositório: ele lê
 * sozinho, e lê de novo quando o código muda. "Ler de novo" existe só para
 * quem não quer esperar.
 */
function StudyPanel(): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const titleId = useId();
  const systems = snapshot.systems;
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  // Uma linha por repositório (ou uma para o sistema que ainda não tem nenhum), de uma página por vez.
  const lines = useMemo(
    () =>
      systems.flatMap((system): StudyLine[] => {
        const repositories = snapshot.repositories.filter((repository) => system.repositoryIds.includes(repository.id));
        return repositories.length === 0 ? [{ system }] : repositories.map((repository) => ({ system, repository }));
      }),
    [systems, snapshot.repositories],
  );
  const found = lines.filter((line) => matches(query, line.repository?.name, line.system.name));
  const shown = pageOf(found, page, STUDY_PAGE);
  const groups = shown.items.reduce<Array<{ system: SystemDef; lines: StudyLine[] }>>((all, line) => {
    const last = all.at(-1);
    if (last?.system.id === line.system.id) last.lines.push(line);
    else all.push({ system: line.system, lines: [line] });
    return all;
  }, []);

  async function readAgain(repository?: RepositoryDef): Promise<void> {
    notify(t.brain.study.started);
    await api.studyBrain(repository?.id);
  }

  const repositoryRow = (system: SystemDef, repository: RepositoryDef): ReactNode => {
    const study = snapshot.brainStudy?.find((each) => each.repositoryId === repository.id);
    const notes = studyNotes(snapshot.brain, repository.id);
    const reading = study?.state === 'reading';
    return (
      <li key={repository.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-3" data-study={study?.state ?? 'waiting'}>
        <FolderGit2 aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 basis-60">
          <p className="truncate text-sm font-medium">{repository.name}</p>
          <p className="text-caption text-muted-foreground" aria-live="polite">
            {studyLine(study, repository, notes, now)}
          </p>
        </div>
        {study?.state === 'done' ? (
          system.aiAllowed && study.aiAt ? (
            <Tag>
              <Sparkles aria-hidden className="mr-1 inline size-3.5 align-[-2px]" />
              {t.brain.study.withAi}
            </Tag>
          ) : !system.aiAllowed ? (
            <span className="text-caption text-muted-foreground">{t.brain.study.withoutAi}</span>
          ) : null
        ) : null}
        {repository.localPath ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={reading}
            aria-label={t.brain.study.readAgainNamed(repository.name)}
            icon={<RefreshCw aria-hidden className={reading ? 'size-4 animate-spin' : 'size-4'} />}
            onClick={() => void readAgain(repository)}
          >
            {t.brain.study.readAgain}
          </Button>
        ) : null}
      </li>
    );
  };

  return (
    <Panel aria-labelledby={titleId}>
      <Heading id={titleId} title={t.brain.study.title} intro={t.brain.study.intro} />
      {systems.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3 px-5 py-4">
          <p className="min-w-0 flex-1 basis-72 text-sm text-muted-foreground">{t.brain.study.noProjects}</p>
          <a href={hrefFor({ screen: 'connections' })} className="text-sm font-medium underline-offset-2 hover:underline">
            {t.brain.study.goConnections}
          </a>
        </div>
      ) : (
        <div>
          {lines.length > STUDY_PAGE ? (
            <div className="px-5 pb-2">
              <ListSearch
                className="block max-w-sm"
                label={t.brain.study.search}
                value={query}
                onChange={(value) => {
                  setQuery(value);
                  setPage(0);
                }}
              />
            </div>
          ) : null}
          {found.length === 0 ? <p className="px-5 pb-3 text-sm text-muted-foreground">{t.brain.study.noMatch}</p> : null}
          <div className="divide-y divide-border">
            {groups.map(({ system, lines: inSystem }) => (
              <section key={system.id} aria-label={system.name}>
                <h3 className="px-5 pt-3 text-caption font-medium tracking-wide text-muted-foreground uppercase">{system.name}</h3>
                {inSystem[0]!.repository === undefined ? (
                  <p className="px-5 pt-1 pb-3 text-sm text-muted-foreground">{t.brain.study.noRepositories}</p>
                ) : (
                  <ul className="divide-y divide-border">{inSystem.map((line) => repositoryRow(system, line.repository!))}</ul>
                )}
              </section>
            ))}
          </div>
          <Pager label={t.brain.study.title} page={shown} onPage={setPage} className="border-t border-border px-5 pt-2" />
        </div>
      )}
    </Panel>
  );
}

/* --------------------------------------------------------- para conferir */

/** O que o Cérebro não consegue decidir sozinho, poucos de cada vez, cada um resolvido com um clique. */
function ReviewPanel(): ReactNode {
  const { api, snapshot, notify } = useApp();
  const titleId = useId();
  const waiting = snapshot.brain.filter((note) => note.status === 'review' && note.review);
  if (waiting.length === 0) return null;
  const shown = waiting.slice(0, 3);

  async function settle(note: BrainNote, choice: 'keep' | 'drop' | 'both'): Promise<void> {
    await api.resolveReview(note.id, choice);
    notify(t.brain.review.done);
  }

  return (
    <Panel aria-labelledby={titleId}>
      <Heading id={titleId} title={t.brain.review.title} intro={t.brain.review.intro} />
      <ul className="divide-y divide-border">
        {shown.map((note) => {
          const review = note.review!;
          const other = review.why === 'conflict' ? snapshot.brain.find((candidate) => candidate.id === review.with) : undefined;
          return (
            <li key={note.id} className="flex flex-col gap-2 px-5 py-4">
              <p className="text-sm font-medium">{review.why === 'conflict' ? t.brain.review.conflict : t.brain.review.missing(review.path)}</p>
              <p>
                {note.text} <span className="text-caption text-muted-foreground">({noteLabel(note)})</span>
              </p>
              {other ? (
                <p className="text-sm text-muted-foreground">
                  {t.brain.review.other} “{other.text}” <span className="text-caption">({noteLabel(other)})</span>
                </p>
              ) : null}
              {review.why === 'conflict' && review.ai ? <p className="text-sm text-muted-foreground">{t.brain.review.ai(review.ai)}</p> : null}
              <div className="flex flex-wrap gap-2">
                {review.why === 'conflict' ? (
                  <>
                    <Button size="sm" variant="primary" onClick={() => void settle(note, 'keep')}>
                      {t.brain.review.keep}
                    </Button>
                    <Button size="sm" onClick={() => void settle(note, 'drop')}>
                      {t.brain.review.drop}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void settle(note, 'both')}>
                      {t.brain.review.both}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" variant="primary" onClick={() => void settle(note, 'keep')}>
                      {t.brain.review.keepWithout}
                    </Button>
                    <Button size="sm" onClick={() => void settle(note, 'drop')}>
                      {t.brain.review.remove}
                    </Button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {waiting.length > shown.length ? <p className="border-t border-border px-5 py-3 text-sm text-muted-foreground">{t.brain.review.more(waiting.length - shown.length)}</p> : null}
    </Panel>
  );
}

/* --------------------------------------------------- o que ele aprendeu */

/** As palavras da nota de que trata uma mudança. */
const wordsOf = (event: BrainEvent): string | undefined => event.after?.text ?? event.before?.text ?? event.text;

/** O que os agentes fizeram sozinhos nesta semana, cada coisa com Desfazer; o que deixaram de fora, recolhido. */
function LearnedPanel(): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const titleId = useId();
  const [all, setAll] = useState(false);
  const log = snapshot.brainLog;
  const byAgents = log.filter((event) => event.by !== 'person' && event.action !== 'discarded' && event.action !== 'undone');
  const left = log.filter((event) => event.action === 'discarded');
  if (byAgents.length === 0 && left.length === 0) return null;
  const shown = all ? byAgents : byAgents.slice(0, 5);

  async function undo(event: BrainEvent): Promise<void> {
    await api.undoBrainEvent(event.id);
    notify(t.brain.learned.undone);
  }

  return (
    <Panel aria-labelledby={titleId}>
      <Heading id={titleId} title={t.brain.learned.title} intro={t.brain.learned.intro} />
      {shown.length > 0 ? (
        <ul className="divide-y divide-border">
          {shown.map((event) => {
            const words = wordsOf(event);
            return (
              <li key={event.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-5 py-3.5">
                <div className="min-w-0 flex-1 basis-72">
                  <p className="text-sm font-medium">{event.why}</p>
                  {words ? <p className="text-sm text-muted-foreground">{words}</p> : null}
                  {event.reason ? <p className="text-sm text-muted-foreground">{t.brain.learned.reason(event.reason)}</p> : null}
                  <p className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
                    {event.ai ? <Tag>{t.brain.learned.byAi}</Tag> : null}
                    <span>{timeAgo(event.at, now)}</span>
                  </p>
                </div>
                {canUndo(log, event) ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t.brain.learned.undoNamed(shortOf(words ?? event.why))}
                    icon={<Undo2 aria-hidden className="size-4" />}
                    onClick={() => void undo(event)}
                  >
                    {t.brain.learned.undo}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {!all && byAgents.length > shown.length ? (
        <div className="border-t border-border px-5 py-2.5">
          <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
            {t.brain.learned.more(byAgents.length - shown.length)}
          </Button>
        </div>
      ) : null}
      {left.length > 0 ? (
        <Disclosure summary={t.brain.learned.discarded(left.length)} className="border-t border-border px-5 py-3.5">
          <ul className="flex flex-col gap-2">
            {left.map((event) => (
              <li key={event.id} className="text-sm">
                <span className="font-medium">{event.why}</span>
                {event.text ? <span className="text-muted-foreground"> “{event.text}”</span> : null}
              </li>
            ))}
          </ul>
        </Disclosure>
      ) : null}
    </Panel>
  );
}

/* -------------------------------------------------------------- as notas */

type Shelf = 'in-use' | 'resting';

function NotesPanel(): ReactNode {
  const { snapshot } = useApp();
  const searchId = useId();
  const systemFilterId = useId();
  const kindFilterId = useId();
  const [query, setQuery] = useState('');
  const [systemId, setSystemId] = useState('');
  const [kind, setKind] = useState('');
  const [shelf, setShelf] = useState<Shelf>('in-use');

  const notes = useMemo(() => {
    const words = [...meaningfulWords(query)];
    return snapshot.brain.filter((note) => {
      const resting = note.status === 'archived' || note.status === 'replaced';
      if ((shelf === 'resting') !== resting) return false;
      if (systemId && note.systemId !== systemId) return false;
      if (kind && note.kind !== kind) return false;
      if (words.length === 0) return true;
      const said = meaningfulWords(`${note.text} ${note.paths.join(' ')}`);
      return words.every((word) => [...said].some((candidate) => candidate.startsWith(word)));
    });
  }, [snapshot.brain, query, systemId, kind, shelf]);

  return (
    <Panel aria-labelledby={`${searchId}-count`}>
      <div className="flex flex-wrap items-end gap-3 border-b border-border px-5 py-4">
        <Tabs value={shelf} onValueChange={(value) => setShelf(value as Shelf)} className="w-full sm:w-auto">
          <TabsList aria-label={t.brain.title}>
            <TabsTrigger value="in-use">{t.brain.inUse}</TabsTrigger>
            <TabsTrigger value="resting">{t.brain.resting}</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative min-w-0 flex-1 basis-56">
          <label htmlFor={searchId} className="sr-only">
            {t.brain.search}
          </label>
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <TextInput id={searchId} type="search" className="pl-9" placeholder={t.brain.search} value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
        {snapshot.systems.length > 0 ? (
          <div className="w-full sm:w-52">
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
        <div className="w-full sm:w-44">
          <label htmlFor={kindFilterId} className="sr-only">
            {t.brain.kind}
          </label>
          <Select id={kindFilterId} value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="">{t.brain.allKinds}</option>
            {KINDS.map((each) => (
              <option key={each} value={each}>
                {t.brain.kinds[each]}
              </option>
            ))}
          </Select>
        </div>
        <p id={`${searchId}-count`} className="w-full text-sm text-muted-foreground">
          <Brain aria-hidden className="mr-1.5 inline size-4 align-[-3px]" />
          {t.brain.count(notes.length)}
        </p>
      </div>
      {notes.length === 0 ? (
        <EmptyNote>{snapshot.brain.length === 0 ? t.brain.empty : shelf === 'resting' && !query ? t.brain.emptyResting : t.brain.emptySearch}</EmptyNote>
      ) : (
        <ul className="divide-y divide-border">
          {notes.map((note) => (
            <NoteItem key={note.id} note={note} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function BrainScreen(): ReactNode {
  const { api, open } = useApp();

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
          <>
            {api.openBrainFolder ? (
              <Button icon={<FolderOpen aria-hidden className="size-4" />} onClick={() => void api.openBrainFolder?.()}>
                {t.brain.openFolder}
              </Button>
            ) : null}
            <Button variant="ghost" icon={<Plus aria-hidden className="size-4" />} onClick={() => open({ kind: 'teach' })}>
              {t.brain.teach}
            </Button>
          </>
        }
      />
      <StudyPanel />
      <ReviewPanel />
      <LearnedPanel />
      <NotesPanel />
    </>
  );
}

/** Escreve uma nota à mão, ou muda uma. */
export function TeachDialog({ noteId, systemId }: { noteId?: string; systemId?: string }): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const formId = useId();
  const existing = noteId ? snapshot.brain.find((note) => note.id === noteId) : undefined;
  const [text, setText] = useState(existing?.text ?? '');
  const [kind, setKind] = useState<NoteKind>(existing?.kind ?? 'how-it-works');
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
      kind,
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
        <Field label={t.brain.kind} htmlFor={`${formId}-kind`}>
          <Select id={`${formId}-kind`} value={kind} onChange={(event) => setKind(event.target.value as NoteKind)}>
            {KINDS.map((each) => (
              <option key={each} value={each}>
                {t.brain.kinds[each]}
              </option>
            ))}
          </Select>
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
                      setRepositoryIds((current) => (checked === true ? [...current, repository.id] : current.filter((id) => id !== repository.id)))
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
          <TextArea id={`${formId}-paths`} grow className="font-mono text-caption" spellCheck={false} value={paths} onChange={(event) => setPaths(event.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}
