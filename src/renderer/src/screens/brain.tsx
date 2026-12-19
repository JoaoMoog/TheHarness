import { AgentsMdButton } from '@/components/agents-md';
import { Brain, ChevronRight, Flame, FolderGit2, FolderOpen, Plus, RefreshCw, Search, Sparkles, Undo2 } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { BrainEvent, BrainNote, NoteKind, RepositoryDef, SystemDef } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { meaningfulWords } from '@shared/domain/brain/brain';
import { noteLabel } from '@shared/domain/brain/brain-search';
import { canUndo } from '@shared/domain/brain/brain-state';
import { studyNotes } from '@shared/domain/brain/study';
import { Button, CancelButton, Disclosure, EmptyNote, Field, Modal, Panel, Pill, ScreenHeader, Segmented, Select, Tag, TextArea, TextInput, closeDialogThen } from '@/components/kit';
import { useApp } from '@/lib/app';
import { FirstDayLink } from '@/components/sub-nav';
import { hrefFor } from '@/lib/router';
import { EmptyState, HelpTip } from '@/components/help';
import { t } from '@/textos';
import { NoteBody, shortOf, studyLine } from '@/components/brain-notes';
import { Checkbox } from '@/components/ui/checkbox';
import { ModalRow } from '@/components/modal-row';
import { ListSearch, Pager } from '@/components/pager';
import { matches, pageOf } from '@shared/kernel/page';

/**
 * O Cérebro (segundo cérebro): o que a IA sabe sobre o trabalho da pessoa. Ele
 * se preenche sozinho (as mudanças dos agentes estão em "Aprendi esta semana",
 * cada uma com Desfazer), pergunta à pessoa só o que não consegue decidir
 * ("Para conferir"), e toda nota pode ser lida, mudada, removida ou trazida de
 * volta. Só as notas que combinam com um pedido vão com ele para a IA.
 */

const KINDS: readonly NoteKind[] = ['where', 'how-it-works', 'how-to', 'careful', 'who', 'preference'];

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

/**
 * Uma nota numa linha (0.128.0): a frase e o sistema, com um sinal quando espera conferir ou não foi confirmada.
 * O clique abre o modal com as etiquetas, de onde veio, Editar e Apagar.
 */
function NoteItem({ note }: { note: BrainNote }): ReactNode {
  const { snapshot } = useApp();
  const [open, setOpen] = useState(false);
  const system = snapshot.systems.find((candidate) => candidate.id === note.systemId);
  return (
    <li data-note={note.id}>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="flex w-full min-w-0 cursor-pointer items-center gap-3 px-5 py-2.5 text-left text-sm hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="min-w-0 flex-1 truncate">{note.text}</span>
        {note.status === 'review' ? <Pill tone="warn">{t.brain.waiting}</Pill> : null}
        {note.trust === 'low' ? <Pill tone="warn">{t.brain.trust.low}</Pill> : null}
        <span className="hidden shrink-0 text-caption text-muted-foreground sm:inline">
          {noteLabel(note)} · {system?.name ?? t.brain.everySystem}
        </span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
      {open ? (
        <Modal title={t.brain.noteTitle} width="lg" onClose={() => setOpen(false)}>
          <div className="flex flex-col gap-3">
            <NoteBody note={note} onRemoved={() => setOpen(false)} />
          </div>
        </Modal>
      ) : null}
    </li>
  );
}

/* ------------------------------------------- o que ele leu dos projetos */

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

  const read = (snapshot.brainStudy ?? []).filter((each) => each.state === 'done');
  const last = read.map((each) => each.at).filter((at): at is string => typeof at === 'string').sort().at(-1);
  // 0.128.0: na tela, uma linha ("5 repositórios lidos, o último há 2 h"); a lista com "Ler de novo" abre no modal.
  return (
    <Panel aria-labelledby={titleId} className="gap-0 py-0">
      <h2 id={titleId} className="sr-only">
        {t.brain.study.title}
      </h2>
      <ModalRow
        id="brain-study"
        title={t.brain.study.title}
        icon={<FolderGit2 aria-hidden className="size-4" />}
        summary={systems.length === 0 ? t.brain.study.noProjects : t.brain.study.summary(lines.filter((line) => line.repository).length, last ? timeAgo(last, now) : undefined)}
        width="xl"
      >
        <p className="text-sm text-muted-foreground">{t.brain.study.intro}</p>
        <div className="-mx-5">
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
        </div>
      </ModalRow>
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
          const fromTask = note.source.taskId ? snapshot.tasks.find((task) => task.id === note.source.taskId) : undefined;
          return (
            <li key={note.id} className="flex flex-col gap-2 px-5 py-4">
              <p className="text-sm font-medium">
                {review.why === 'conflict' ? t.brain.review.conflict : review.why === 'missing-path' ? t.brain.review.missing(review.path) : t.brain.review.suggested(review.agent)}
              </p>
              <p>
                {note.text} <span className="text-caption text-muted-foreground">({noteLabel(note)})</span>
              </p>
              {other ? (
                <p className="text-sm text-muted-foreground">
                  {t.brain.review.other} “{other.text}” <span className="text-caption">({noteLabel(other)})</span>
                </p>
              ) : null}
              {review.why === 'conflict' && review.ai ? <p className="text-sm text-muted-foreground">{t.brain.review.ai(review.ai)}</p> : null}
              {review.why === 'suggested' && fromTask ? <p className="text-sm text-muted-foreground">{t.brain.review.fromTask(fromTask.title)}</p> : null}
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
                ) : review.why === 'suggested' ? (
                  <>
                    <Button size="sm" variant="primary" onClick={() => void settle(note, 'keep')}>
                      {t.brain.review.approve}
                    </Button>
                    <Button size="sm" onClick={() => void settle(note, 'drop')}>
                      {t.brain.review.discard}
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
function LearnedPanel({ first = 20 }: { first?: number }): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const titleId = useId();
  const [all, setAll] = useState(false);
  const log = snapshot.brainLog;
  const byAgents = log.filter((event) => event.by !== 'person' && event.action !== 'discarded' && event.action !== 'undone');
  const left = log.filter((event) => event.action === 'discarded');
  if (byAgents.length === 0 && left.length === 0) return null;
  const shown = all ? byAgents : byAgents.slice(0, first);

  async function undo(event: BrainEvent): Promise<void> {
    await api.undoBrainEvent(event.id);
    notify(t.brain.learned.undone);
  }

  // 0.128.0: na tela, uma linha ("Aprendi esta semana · 5 coisas"); a lista com Desfazer abre no modal.
  return (
    <Panel aria-labelledby={titleId} className="gap-0 py-0">
      <h2 id={titleId} className="sr-only">
        {t.brain.learned.title}
      </h2>
      <ModalRow id="brain-learned" title={t.brain.learned.title} icon={<Sparkles aria-hidden className="size-4" />} summary={t.brain.learned.count(byAgents.length)} width="xl">
        <p className="text-sm text-muted-foreground">{t.brain.learned.intro}</p>
        <div className="-mx-5 flex flex-col">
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
        </div>
      </ModalRow>
    </Panel>
  );
}

/* -------------------------------------------------------------- as notas */

type Shelf = 'in-use' | 'resting';

function NotesPanel(): ReactNode {
  const { snapshot, open } = useApp();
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
        <div className="w-full sm:w-auto">
          <Segmented label={t.brain.title} value={shelf} options={[{ value: 'in-use', label: t.brain.inUse }, { value: 'resting', label: t.brain.resting }]} onChange={(value) => setShelf(value as Shelf)} />
        </div>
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
        snapshot.brain.length === 0 ? (
          <EmptyState quietText={t.help.empty.quiet.brain} action={{ label: t.help.empty.teach, icon: <Plus aria-hidden className="size-4" />, run: () => open({ kind: 'teach' }) }} />
        ) : (
          <EmptyNote>{shelf === 'resting' && !query ? t.brain.emptyResting : t.brain.emptySearch}</EmptyNote>
        )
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
  // A memória do Maestro em lista: o que espera pela pessoa, o que ele aprendeu na semana, tudo o que ele sabe e o que leu dos projetos.
  return (
    <>
      <ScreenHeader
        title={t.brain.title}
        help={<HelpTip topic="brain" />}
        intro={t.brain.introShort}
        actions={
          <>
            {api.openBrainFolder ? (
              <Button icon={<FolderOpen aria-hidden className="size-4" />} onClick={() => void api.openBrainFolder?.()}>
                {t.brain.openFolder}
              </Button>
            ) : null}
            <FirstDayLink />
            <AgentsMdButton />
            <Button variant="ghost" icon={<Flame aria-hidden className="size-4" />} onClick={() => open({ kind: 'hotspots' })}>
              {t.hotspots.short}
            </Button>
            <Button variant="ghost" icon={<Plus aria-hidden className="size-4" />} onClick={() => open({ kind: 'teach' })}>
              {t.brain.teach}
            </Button>
          </>
        }
      />
      <ReviewPanel />
      <LearnedPanel />
      <NotesPanel />
      <StudyPanel />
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
