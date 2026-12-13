import { Check, Clock, Copy, RefreshCw, Sparkles, Undo2, X } from 'lucide-react';
import { useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Snapshot } from '@shared/contracts/api';
import type { CardDraft, Finding, FindingSection, Prevalidation, Task } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { taskRoute } from '@shared/contracts/routes';
import { variableValue } from '@shared/domain/connections/variables';
import { Button, Disclosure, Panel, PanelHeader, Pill, Tag, TextArea, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * "Pré-validar com IA" numa tarefa: a IA lê o pedido comparando com o código e
 * diz o que entendeu, onde mudar, o que perguntar. A pessoa diz o que está
 * certo e corrige o que não está; cada correção vira uma nota no Cérebro, que a
 * IA usa na próxima vez.
 */

const SECTIONS: readonly FindingSection[] = ['where', 'changes', 'questions', 'risks'];
const DEFAULT_CREDITS = 50;

/** O que a IA consegue ler para uma tarefa deste sistema, ou por que não consegue ler nada. */
export function readableCode(systemId: string | undefined, snapshot: Snapshot): { names: string[]; why: string | null } {
  const system = snapshot.systems.find((candidate) => candidate.id === systemId);
  if (!system) return { names: [], why: t.auto.waiting.system };
  if (!system.aiAllowed) return { names: [], why: t.prevalidation.problem['not-allowed'] };
  const names = snapshot.repositories
    .filter((repository) => system.repositoryIds.includes(repository.id) && repository.localPath)
    .map((repository) => repository.name);
  return { names, why: names.length === 0 ? t.prevalidation.problem['no-code'] : null };
}

/** Uma caixa para escrever, embaixo de um achado: a correção, ou a resposta a uma pergunta. */
function WriteBox({
  label,
  hint,
  onSave,
  onCancel,
}: {
  label: string;
  hint: string;
  onSave: (text: string) => Promise<void>;
  onCancel: () => void;
}): ReactNode {
  const [text, setText] = useState('');
  const id = useId();

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (text.trim()) await onSave(text.trim());
  }

  return (
    <form onSubmit={save} className="mt-2 flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <TextArea
        id={id}
        autoFocus
        grow
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onCancel();
        }}
      />
      <p className="text-caption text-muted-foreground">{hint}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" type="submit" disabled={!text.trim()}>
          {t.prevalidation.keepInBrain}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t.common.cancel}
        </Button>
      </div>
    </form>
  );
}

function FindingItem({ task, finding }: { task: Task; finding: Finding }): ReactNode {
  const { api, notify } = useApp();
  const [writing, setWriting] = useState(false);
  const isQuestion = finding.section === 'questions';
  const verdict = finding.verdict;

  const judge = (next: Parameters<typeof api.judgeFinding>[2]): Promise<void> => api.judgeFinding(task.id, finding.id, next);

  async function keep(text: string): Promise<void> {
    await judge(isQuestion ? { kind: 'answered', answer: text } : { kind: 'wrong', correction: text });
    setWriting(false);
    notify(t.prevalidation.keptNote);
  }

  async function copy(): Promise<void> {
    await navigator.clipboard?.writeText(finding.text).catch(() => undefined);
    notify(t.prevalidation.copied);
  }

  const undo = (
    <Button size="sm" variant="ghost" icon={<Undo2 aria-hidden className="size-4" />} onClick={() => void judge(null)}>
      {t.prevalidation.undo}
    </Button>
  );

  let after: ReactNode = null;
  if (verdict?.kind === 'right') {
    after = (
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Check aria-hidden className="size-4 text-success" />
        {t.prevalidation.confirmed}
        {undo}
      </p>
    );
  } else if (verdict?.kind === 'asked') {
    after = (
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Check aria-hidden className="size-4 text-success" />
        {t.prevalidation.askedMark}
        {undo}
      </p>
    );
  } else if (verdict?.kind === 'wrong' || verdict?.kind === 'answered') {
    const words = verdict.kind === 'wrong' ? verdict.correction : verdict.answer;
    after = (
      <div className="mt-1 flex flex-col gap-1 rounded-md bg-accent px-3.5 py-2.5 text-sm">
        <p className="font-medium">{verdict.kind === 'wrong' ? t.prevalidation.corrected : t.prevalidation.answeredMark}</p>
        <p className="whitespace-pre-line">{words}</p>
        <p className="flex flex-wrap items-center gap-2 text-muted-foreground">
          {finding.noteId ? (
            <a href={hrefFor({ screen: 'brain' })} className="underline-offset-2 hover:text-foreground hover:underline">
              {t.prevalidation.keptNote}
            </a>
          ) : null}
          {undo}
        </p>
      </div>
    );
  } else if (writing) {
    after = (
      <WriteBox
        label={isQuestion ? t.prevalidation.answerPrompt : t.prevalidation.whatIsIt}
        hint={t.prevalidation.correctionHint}
        onSave={keep}
        onCancel={() => setWriting(false)}
      />
    );
  } else {
    after = (
      <div className="flex flex-wrap gap-1.5">
        {isQuestion ? (
          <>
            <Button size="sm" icon={<Copy aria-hidden className="size-4" />} onClick={() => void copy()}>
              {t.prevalidation.copy}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void judge({ kind: 'asked' })}>
              {t.prevalidation.asked}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setWriting(true)}>
              {t.prevalidation.answer}
            </Button>
          </>
        ) : (
          <>
            <Button size="sm" icon={<Check aria-hidden className="size-4" />} onClick={() => void judge({ kind: 'right' })}>
              {t.prevalidation.right}
            </Button>
            <Button size="sm" variant="ghost" icon={<X aria-hidden className="size-4" />} onClick={() => setWriting(true)}>
              {t.prevalidation.wrong}
            </Button>
          </>
        )}
      </div>
    );
  }

  return (
    <li className="flex flex-col gap-2 px-5 py-3.5">
      <p className={cx(verdict?.kind === 'wrong' && 'text-muted-foreground line-through decoration-1')}>{finding.text}</p>
      {finding.repository || finding.path ? (
        <p className="flex flex-wrap items-center gap-2 text-caption">
          {finding.repository ? <Tag>{finding.repository}</Tag> : null}
          {finding.path ? <code className="font-mono text-[0.75rem] text-muted-foreground [overflow-wrap:anywhere]">{finding.path}</code> : null}
        </p>
      ) : null}
      {after}
    </li>
  );
}

/** As perguntas que ainda faltam fazer, numa mensagem só para colar no Teams. */
function questionsMessage(task: Task, run: Prevalidation): string {
  const open = run.findings.filter((finding) => finding.section === 'questions' && !finding.verdict);
  const hello = task.requestedBy ? `Oi, ${task.requestedBy.split(' ')[0]}! ` : '';
  return `${hello}Sobre “${task.title}”:\n${open.map((finding, index) => `${index + 1}. ${finding.text}`).join('\n')}`;
}

/** "Card bem escrito": num card vago, os critérios e os passos de teste que a IA sugere, com um clique para usar. */
function CardDraftSection({ task, draft }: { task: Task; draft: CardDraft }): ReactNode {
  const { api, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const w = t.cardWriting;
  const onCard = task.card !== undefined && task.cardId !== undefined;
  async function apply(): Promise<void> {
    setBusy(true);
    try {
      await api.completeCard(task.id);
      notify(onCard ? w.applied : w.appliedLocal);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label={w.title} className="border-t border-border px-5 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{w.title}</h3>
        {draft.appliedAt ? (
          <Pill tone="ok">{onCard ? w.applied : w.appliedLocal}</Pill>
        ) : (
          <Button size="sm" variant="primary" busy={busy} onClick={() => void apply()}>
            {onCard ? w.apply : w.applyLocal}
          </Button>
        )}
      </div>
      {!draft.appliedAt ? <p className="pt-1 text-sm text-muted-foreground">{w.vague}</p> : null}
      {draft.acceptance.length > 0 ? (
        <div className="pt-2">
          <h4 className="text-sm font-medium">{w.acceptance}</h4>
          <ul className="list-disc pl-5 text-sm">
            {draft.acceptance.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {draft.testSteps.length > 0 ? (
        <div className="pt-2">
          <h4 className="text-sm font-medium">{w.howToTest}</h4>
          <ol className="list-decimal pl-5 text-sm">
            {draft.testSteps.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ol>
        </div>
      ) : null}
    </section>
  );
}

function Result({ task, run }: { task: Task; run: Prevalidation }): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const [asking, setAsking] = useState(false);
  const canAsk = run.cardDraft !== undefined && !run.cardDraft.askedAt && task.card !== undefined && task.cardId !== undefined;
  async function askAuthor(): Promise<void> {
    setAsking(true);
    try {
      await api.askCardAuthor(task.id);
      notify(t.cardWriting.askedToast);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setAsking(false);
    }
  }
  const used = snapshot.brain.filter((note) => run.usedNoteIds.includes(note.id));
  const similar = snapshot.tasks.filter((other) => run.similarTaskIds?.includes(other.id));
  const openQuestions = run.findings.filter((finding) => finding.section === 'questions' && !finding.verdict);

  async function copyQuestions(): Promise<void> {
    await navigator.clipboard?.writeText(questionsMessage(task, run)).catch(() => undefined);
    notify(t.prevalidation.copied);
  }

  const meta = [
    run.finishedAt ? t.prevalidation.ready(timeAgo(run.finishedAt, now)) : null,
    run.keptAt ? t.prevalidation.kept(timeAgo(run.keptAt, now)) : null,
    run.credits !== undefined ? t.prevalidation.credits(run.credits) : null,
  ].filter(Boolean);

  return (
    <>
      <div className="flex flex-col gap-2 px-5 pb-4">
        <p className="text-sm text-muted-foreground">
          {meta.join(' · ')}
          {run.codeRead.length > 0
            ? ` · ${t.prevalidation.read} ${run.codeRead
                .map((code) => t.prevalidation.codeRead(code.repository, code.branch, code.fetchedAt ? timeAgo(code.fetchedAt, now) : undefined))
                .join(', ')}`
            : ''}
        </p>
        {run.status === 'stale' ? <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm">{t.prevalidation.stale}</p> : null}
        {run.understanding ? (
          <div className="flex flex-col gap-1.5 rounded-md bg-muted px-4 py-3">
            <h3 className="text-sm font-semibold">{t.prevalidation.understanding}</h3>
            <p>{run.understanding}</p>
            {run.size ? (
              <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <Pill tone="neutral">
                  {t.prevalidation.size}: {t.prevalidation.sizes[run.size]}
                </Pill>
                {run.confidence ? <span>{t.prevalidation.confidence[run.confidence]}</span> : null}
                {run.sizeWhy ? <span>· {run.sizeWhy}</span> : null}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      {run.cardDraft ? <CardDraftSection task={task} draft={run.cardDraft} /> : null}
      {SECTIONS.map((section) => {
        const findings = run.findings.filter((finding) => finding.section === section);
        if (findings.length === 0) return null;
        const title = section === 'questions' && task.requestedBy ? `${t.prevalidation.section.questions} (${task.requestedBy})` : t.prevalidation.section[section];
        return (
          <section key={section} aria-label={t.prevalidation.section[section]} className="border-t border-border">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-3.5">
              <h3 className="text-sm font-semibold">{title}</h3>
              {section === 'questions' && openQuestions.length > 0 ? (
                <span className="flex flex-wrap gap-1">
                  {canAsk ? (
                    <Button size="sm" variant="secondary" busy={asking} onClick={() => void askAuthor()}>
                      {t.cardWriting.ask}
                    </Button>
                  ) : null}
                  {run.cardDraft?.askedAt ? <Pill tone="ok">{t.cardWriting.asked(task.requestedBy)}</Pill> : null}
                  <Button size="sm" variant="ghost" icon={<Copy aria-hidden className="size-4" />} onClick={() => void copyQuestions()}>
                    {t.prevalidation.copyQuestions}
                  </Button>
                </span>
              ) : null}
            </div>
            <ul className="divide-y divide-border">
              {findings.map((finding) => (
                <FindingItem key={finding.id} task={task} finding={finding} />
              ))}
            </ul>
          </section>
        );
      })}
      {used.length > 0 || similar.length > 0 ? (
        <Disclosure summary={t.prevalidation.usedMemory(used.length, similar.length)} className="border-t border-border px-5 py-3.5">
          <ul className="flex list-disc flex-col gap-1.5 pl-5">
            {used.map((note) => (
              <li key={note.id}>{note.text}</li>
            ))}
            {similar.map((other) => (
              <li key={other.id}>
                <a href={hrefFor(taskRoute(other))} className="underline-offset-2 hover:underline">
                  {t.prevalidation.similarTask(other.title)}
                </a>
              </li>
            ))}
          </ul>
        </Disclosure>
      ) : null}
    </>
  );
}

/** `bare`: sem a moldura, para abrir dentro da linha do agente na lista da tarefa (o botão vem junto do conteúdo). */
export function PrevalidationPanel({ task, bare = false }: { task: Task; bare?: boolean }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const run = task.prevalidation;
  const { names, why } = readableCode(task.systemId, snapshot);
  const credits = Number(variableValue(snapshot.variables, 'COPILOT_LIMITE_CREDITOS')) || DEFAULT_CREDITS;

  async function start(): Promise<void> {
    await api.prevalidateTask(task.id);
    notify(t.prevalidation.started);
  }

  const running = run?.status === 'running';
  const queued = run?.status === 'queued';
  const action = running || queued ? (
    <Button size="sm" variant="ghost" onClick={() => void api.cancelPrevalidation(task.id)}>
      {t.prevalidation.cancel}
    </Button>
  ) : run && !why ? (
    <Button size="sm" icon={<RefreshCw aria-hidden className="size-4" />} onClick={() => void start()}>
      {t.prevalidation.runAgain}
    </Button>
  ) : null;

  let body: ReactNode;
  if (queued) {
    body = (
      <p className="flex items-center gap-2 px-5 pb-5 text-sm text-muted-foreground" aria-live="polite">
        <Clock aria-hidden className="size-4 shrink-0" />
        {t.prevalidation.queued}
      </p>
    );
  } else if (running) {
    body = (
      <p className="flex items-center gap-2 px-5 pb-5 text-sm text-muted-foreground" aria-live="polite">
        <RefreshCw aria-hidden className="size-4 shrink-0 animate-spin" />
        {run.progress ?? t.prevalidation.starting}
      </p>
    );
  } else if (run && (run.status === 'done' || run.status === 'stale')) {
    body = <Result task={task} run={run} />;
  } else {
    const ended =
      run?.status === 'cancelled'
        ? t.prevalidation.cancelled
        : run?.status === 'interrupted'
          ? t.prevalidation.interrupted
          : run?.status === 'failed' && run.problem
            ? t.prevalidation.problem[run.problem]
            : null;
    body = (
      <div className="flex flex-col gap-3 px-5 pb-5">
        {ended ? <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm">{ended}</p> : null}
        {!run && !why && task.origin?.waiting ? <p className="rounded-md bg-muted px-3.5 py-2.5 text-sm">{t.auto.waiting[task.origin.waiting]}</p> : null}
        {why ? <p className="text-sm text-muted-foreground">{why}</p> : <p className="text-muted-foreground">{t.prevalidation.intro(names.join(', '))}</p>}
        {run ? null : (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Button variant="primary" disabled={Boolean(why)} icon={<Sparkles aria-hidden className="size-4" />} onClick={() => void start()}>
              {t.prevalidation.run}
            </Button>
            <span className="text-caption text-muted-foreground">{t.prevalidation.cost(credits)}</span>
          </p>
        )}
      </div>
    );
  }

  if (bare) {
    return (
      <div className="flex flex-col gap-1">
        {action ? <div className="flex justify-end px-5">{action}</div> : null}
        {body}
      </div>
    );
  }
  return (
    <Panel aria-labelledby="task-prevalidation-title">
      <PanelHeader title={t.prevalidation.title} id="task-prevalidation-title" action={action} />
      {body}
    </Panel>
  );
}
