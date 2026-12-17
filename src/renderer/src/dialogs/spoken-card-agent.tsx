import {
  ArrowUpRight,
  Check,
  ClipboardList,
  Clock,
  Code2,
  Combine,
  Database,
  FileWarning,
  FolderTree,
  HelpCircle,
  History,
  Inbox,
  MessageSquarePlus,
  Plus,
  ScrollText,
  Server,
  SquareKanban,
  TestTube2,
  Trash2,
  Wrench,
} from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { RESEARCH_SOURCES, foundLines } from '@shared/domain/tasks/card-research';
import type { CardResearch, RepeatedRequest, ResearchSource, SimilarCard } from '@shared/domain/tasks/card-research';
import { MAX_QUESTIONS, MAX_SPOKEN_TASKS, SPOKEN_TASK_KINDS, snapHours, tasksHours } from '@shared/domain/tasks/spoken-cards';
import type { SpokenCard, SpokenTask, SpokenTaskKind } from '@shared/domain/tasks/spoken-cards';
import { Button, Select, TextInput, cx } from '@/components/kit';
import { Spinner } from '@/components/ui/spinner';
import { t } from '@/textos';

/**
 * Cards que chegam prontos (17/12), no modal de criar card: o que o agente
 * procurou (board, pedidos, código, banco, logs, histórico), as tarefas de
 * dentro, quem pediu, prazo e prioridade, e as perguntas do que faltou.
 * Mais ícone, menos texto: cada lugar é um chip com o estado.
 */

const a = t.cardsAhead;
const r = a.research;

const SOURCE_ICON: Record<ResearchSource, LucideIcon> = { board: SquareKanban, requests: Inbox, code: Code2, database: Database, logs: ScrollText, history: History };
const TASK_ICON: Record<SpokenTaskKind, LucideIcon> = { dev: Code2, test: TestTube2, 'db-h': Database, 'db-n': Database, sre: Server, other: Wrench };
const KIND_ICON = { code: Code2, table: Database, log: FileWarning, release: FolderTree, similar: SquareKanban } as const;

/** O painel "O agente procurou": um chip por lugar, e o que achou logo abaixo. */
export function AgentResearch({
  research,
  loading,
  card,
  onCard,
  joined,
  onJoin,
  onComment,
  onInside,
  commenting,
}: {
  research: CardResearch | null;
  loading: boolean;
  card: SpokenCard | undefined;
  onCard: (next: SpokenCard) => void;
  joined: readonly string[];
  onJoin: (request: RepeatedRequest) => void;
  onComment: (similar: SimilarCard) => void;
  onInside: (similar: SimilarCard) => void;
  commenting: number | null;
}): ReactNode {
  const headingId = useId();
  if (!loading && !research) return null;
  const lines = research ? foundLines(research).filter((line) => line.kind !== 'similar') : [];
  const chosen = new Set(card?.found ?? []);
  const toggle = (text: string, on: boolean): void => {
    if (!card) return;
    const found = on ? [...(card.found ?? []).filter((each) => each !== text), text] : (card.found ?? []).filter((each) => each !== text);
    const { found: _old, ...rest } = card;
    onCard(found.length > 0 ? { ...rest, found } : rest);
  };
  const hours = research?.hours;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-3" data-testid="agent-research">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={headingId} className="text-sm font-semibold">
          {r.title}
        </h3>
        {loading ? (
          <span role="status" className="inline-flex items-center gap-1.5 text-caption text-muted-foreground">
            <Spinner className="size-3.5" />
            {r.running}
          </span>
        ) : null}
      </div>
      <ul className="flex flex-wrap gap-1.5" aria-label={r.title}>
        {RESEARCH_SOURCES.map((source) => {
          const Icon = SOURCE_ICON[source];
          const state = research?.states[source];
          return (
            <li
              key={source}
              data-source={source}
              data-state={state ?? 'running'}
              className={cx(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-caption',
                state === 'found' ? 'border-primary/40 bg-primary/10 text-foreground' : 'border-border text-muted-foreground',
              )}
            >
              <Icon aria-hidden className="size-3.5 shrink-0" />
              <span>{r.sources[source]}</span>
              <span className="sr-only">: </span>
              {state ? <span className={cx(state === 'found' ? 'font-medium' : '')}>{r.states[state]}</span> : <Spinner className="size-3" />}
            </li>
          );
        })}
      </ul>

      {research && research.similar.length > 0 ? (
        <div className="flex flex-col gap-1.5" data-testid="agent-similar">
          <p className="text-caption font-medium text-muted-foreground">{r.similarTitle}</p>
          <ul className="flex flex-col gap-1.5">
            {research.similar.slice(0, 4).map((similar) => (
              <li key={similar.id} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-md border border-border bg-card px-3 py-2 text-sm">
                <SquareKanban aria-hidden className="size-4 shrink-0 text-kind-card" />
                {similar.url ? (
                  <a href={similar.url} target="_blank" rel="noreferrer" className="inline-flex min-w-0 flex-1 items-center gap-1 hover:underline">
                    <span className="shrink-0 text-muted-foreground">#{similar.id}</span>
                    <span className="truncate">{similar.title}</span>
                    <ArrowUpRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                  </a>
                ) : (
                  <span className="min-w-0 flex-1 truncate">
                    #{similar.id} {similar.title}
                  </span>
                )}
                <span className="text-caption text-muted-foreground">{similar.closed ? r.similarClosed : similar.state}</span>
                <span className="flex gap-1">
                  {similar.from === 'azure' ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      busy={commenting === similar.id}
                      icon={<MessageSquarePlus aria-hidden className="size-3.5" />}
                      aria-label={`${r.commentOn}: #${similar.id}`}
                      onClick={() => onComment(similar)}
                    >
                      {r.commentOn}
                    </Button>
                  ) : null}
                  {!similar.closed && similar.from === 'azure' ? (
                    <Button size="sm" variant="ghost" icon={<FolderTree aria-hidden className="size-3.5" />} aria-label={`${r.putInside}: #${similar.id}`} onClick={() => onInside(similar)}>
                      {r.putInside}
                    </Button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {research && research.repeated.length > 0 ? (
        <div className="flex flex-col gap-1.5" data-testid="agent-repeated">
          <p className="text-caption font-medium text-muted-foreground">{r.repeatedTitle}</p>
          <ul className="flex flex-col gap-1.5">
            {research.repeated.slice(0, 4).map((request) => {
              const isJoined = joined.includes(request.inboxId);
              return (
                <li key={request.inboxId} className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm">
                  <Inbox aria-hidden className="size-4 shrink-0 text-kind-request" />
                  <span className="min-w-0 flex-1 truncate">
                    {request.from ? <span className="font-medium">{request.from}: </span> : null}
                    {request.text}
                  </span>
                  <Button size="sm" variant={isJoined ? 'ghost' : 'secondary'} disabled={isJoined} icon={isJoined ? <Check aria-hidden className="size-3.5" /> : <Combine aria-hidden className="size-3.5" />} onClick={() => onJoin(request)}>
                    {isJoined ? r.joined : r.join}
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {lines.length > 0 ? (
        <fieldset className="flex flex-col gap-1.5" data-testid="agent-found">
          <legend className="text-caption font-medium text-muted-foreground">{r.foundTitle}</legend>
          <ul className="flex flex-col gap-1">
            {lines.map((line) => {
              const Icon = KIND_ICON[line.kind];
              return (
                <li key={line.key}>
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-1 size-4 shrink-0 accent-primary" checked={chosen.has(line.text)} onChange={(event) => toggle(line.text, event.target.checked)} />
                    <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 break-words">{line.text}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          <p className="text-caption text-muted-foreground">{r.foundHint}</p>
        </fieldset>
      ) : null}

      {hours && card ? (
        <p className="flex flex-wrap items-center gap-2 text-sm" data-testid="agent-hours">
          <Clock aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span title={hours.titles.join(' · ')}>{r.hoursHint(hours.count, hours.low, hours.high)}</span>
          {card.hours !== hours.suggest ? (
            <Button size="sm" variant="ghost" onClick={() => onCard({ ...card, hours: hours.suggest })}>
              {r.useHours(hours.suggest)}
            </Button>
          ) : (
            <Check aria-hidden className="size-4 text-primary" />
          )}
        </p>
      ) : null}
    </section>
  );
}

/** Quem pediu, prazo e prioridade (ideia 9). */
export function PeopleEditor({ card, onChange }: { card: SpokenCard; onChange: (next: SpokenCard) => void }): ReactNode {
  const id = useId();
  const without = (key: 'requester' | 'due'): SpokenCard => {
    const { [key]: _gone, ...rest } = card;
    return rest;
  };
  return (
    <div className="grid gap-3 sm:grid-cols-3" data-testid="spoken-people">
      <div className="flex min-w-0 flex-col gap-1.5">
        <label htmlFor={`${id}-priority`} className="text-sm font-medium">
          {a.priority}
        </label>
        <Select id={`${id}-priority`} value={String(card.priority ?? 2)} onChange={(event) => onChange({ ...card, priority: Number(event.target.value) as 1 | 2 | 3 })} wrapperClassName="w-full">
          {([1, 2, 3] as const).map((value) => (
            <option key={value} value={value}>
              {a.priorities[value]}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <label htmlFor={`${id}-requester`} className="text-sm font-medium">
          {a.requester}
        </label>
        <TextInput id={`${id}-requester`} value={card.requester ?? ''} onChange={(event) => onChange(event.target.value.trim() ? { ...card, requester: event.target.value } : without('requester'))} />
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <label htmlFor={`${id}-due`} className="text-sm font-medium">
          {a.due}
        </label>
        <TextInput id={`${id}-due`} type="date" value={card.due ?? ''} onChange={(event) => onChange(event.target.value ? { ...card, due: event.target.value } : without('due'))} />
      </div>
    </div>
  );
}

/** As tarefas de dentro (ideia 8): título, horas em número par e o tipo como ícone. */
export function TasksEditor({ card, onChange }: { card: SpokenCard; onChange: (next: SpokenCard) => void }): ReactNode {
  const id = useId();
  const tasks = card.tasks ?? [];
  const set = (next: SpokenTask[]): void => {
    const { tasks: _old, ...rest } = card;
    onChange(next.length > 0 ? { ...rest, tasks: next } : rest);
  };
  const change = (index: number, patch: Partial<SpokenTask>): void => set(tasks.map((task, position) => (position === index ? { ...task, ...patch } : task)));
  return (
    <details className="group" open={tasks.length > 0} data-testid="spoken-tasks">
      <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ClipboardList aria-hidden className="size-4" />
        {a.tasks} ({tasks.length})
        {tasks.length > 0 ? <span className="font-normal tabular-nums">· {a.tasksSum(tasksHours(tasks))}</span> : null}
      </summary>
      <ul className="mt-2 flex flex-col gap-1.5">
        {tasks.map((task, index) => {
          const Icon = TASK_ICON[task.kind];
          return (
            <li key={index} className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-card px-2 py-1.5" data-task-kind={task.kind}>
              <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <Select aria-label={`${a.taskKinds[task.kind]}: ${task.title}`} value={task.kind} onChange={(event) => change(index, { kind: event.target.value as SpokenTaskKind })} wrapperClassName="w-28" className="h-8 text-caption">
                {SPOKEN_TASK_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {a.taskKinds[kind]}
                  </option>
                ))}
              </Select>
              <TextInput aria-label={`${a.tasks} ${index + 1}`} value={task.title} onChange={(event) => change(index, { title: event.target.value })} className="h-8 min-w-40 flex-1 text-sm" title={task.note} />
              <TextInput
                aria-label={`${a.taskHours}: ${task.title}`}
                type="number"
                min={2}
                step={2}
                inputMode="numeric"
                value={task.hours}
                onChange={(event) => change(index, { hours: Number(event.target.value) || 2 })}
                onBlur={() => change(index, { hours: snapHours(task.hours) })}
                className="h-8 w-20 text-sm tabular-nums"
              />
              <span aria-hidden className="text-caption text-muted-foreground">h</span>
              <Button size="sm" variant="ghost" aria-label={`${a.taskRemove}: ${task.title}`} onClick={() => set(tasks.filter((_, position) => position !== index))} icon={<Trash2 aria-hidden className="size-4" />} />
            </li>
          );
        })}
      </ul>
      {tasks.length < MAX_SPOKEN_TASKS ? (
        <Button size="sm" variant="ghost" className="mt-1.5" icon={<Plus aria-hidden className="size-4" />} onClick={() => set([...tasks, { title: a.taskNew, hours: 4, kind: 'dev' }])} id={`${id}-add`}>
          {a.taskAdd}
        </Button>
      ) : null}
    </details>
  );
}

/** "Falta saber" (ideia 11): até 3 perguntas, a resposta é um clique. */
export function QuestionsEditor({ card, onChange }: { card: SpokenCard; onChange: (next: SpokenCard) => void }): ReactNode {
  const [other, setOther] = useState<number | null>(null);
  const questions = (card.questions ?? []).slice(0, MAX_QUESTIONS);
  if (questions.length === 0) return null;
  const answer = (index: number, value: string | undefined): void =>
    onChange({
      ...card,
      questions: questions.map((question, position) => {
        if (position !== index) return question;
        const { answer: _old, ...rest } = question;
        return value?.trim() ? { ...rest, answer: value } : rest;
      }),
    });
  return (
    <fieldset className="flex flex-col gap-2 rounded-md border border-dashed border-border p-3" data-testid="spoken-questions">
      <legend className="inline-flex items-center gap-1.5 px-1 text-sm font-medium">
        <HelpCircle aria-hidden className="size-4 text-muted-foreground" />
        {a.questions}
      </legend>
      {questions.map((question, index) => (
        <div key={question.text} className="flex flex-col gap-1.5" role="group" aria-label={question.text}>
          <p className="text-sm">{question.text}</p>
          <div className="flex flex-wrap gap-1.5">
            {question.options.map((option) => (
              <Button
                key={option}
                size="sm"
                variant={question.answer === option ? 'primary' : 'secondary'}
                aria-pressed={question.answer === option}
                onClick={() => {
                  setOther(null);
                  answer(index, question.answer === option ? undefined : option);
                }}
              >
                {option}
              </Button>
            ))}
            <Button size="sm" variant="ghost" aria-pressed={other === index} onClick={() => setOther(other === index ? null : index)}>
              {a.questionOther}
            </Button>
          </div>
          {other === index ? (
            <TextInput aria-label={`${a.questionOther}: ${question.text}`} autoFocus value={question.options.includes(question.answer ?? '') ? '' : (question.answer ?? '')} onChange={(event) => answer(index, event.target.value)} className="h-8 text-sm" />
          ) : null}
        </div>
      ))}
      <p className="text-caption text-muted-foreground">{a.questionsHint}</p>
    </fieldset>
  );
}
