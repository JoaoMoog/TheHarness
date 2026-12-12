import { BookOpen, CircleCheck, Copy, Download, ExternalLink, History as HistoryIcon, MessagesSquare, PartyPopper, Presentation, Sparkles, X } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { liveAtOf, requesterOf, tellRequesterText } from '@shared/domain/delivery/tell-requester';
import { DEMO_PERIODS, demoCandidates, demoMarkdown } from '@shared/domain/delivery/demo-script';
import type { DemoScript } from '@shared/domain/delivery/demo-script';
import { defaultWikiPath, diffCount, systemOf, wikiCandidates, wikiDiff } from '@shared/domain/brain/wiki';
import type { DiffLine } from '@shared/domain/brain/wiki';
import type { HistoryAnswer, HistoryFact } from '@shared/domain/control/history';
import { dayAndTime, timeAgo } from '@shared/presentation/format/dates';
import { taskRoute } from '@shared/contracts/routes';
import { Button, CancelButton, Field, Modal, Panel, Segmented, TextArea, TextInput, cx } from '@/components/kit';
import { Checkbox } from '@/components/ui/checkbox';
import { HelpTip } from '@/components/help';
import { useApp } from '@/lib/app';
import { downloadFile } from '@/lib/download';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * Pessoas e comunicação: avisar quem pediu quando o pedido chega em produção,
 * o roteiro da demo da sprint, a wiki viva e a resposta do histórico (no Ctrl K).
 */

const p = t.people;

async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard) throw new Error('no clipboard');
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------ avisar quem pediu */

/** A mensagem para quem pediu, para revisar, copiar e colar no Teams. Nada é enviado pelo Maestro. */
export function TellRequesterDialog({ taskId }: { taskId: string }): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const task = snapshot.tasks.find((each) => each.id === taskId);
  const [text, setText] = useState(() => (task ? tellRequesterText(snapshot, task) : ''));
  const [problem, setProblem] = useState(false);
  const id = useId();
  if (!task) return null;
  const who = requesterOf(task) ?? '';
  const release = liveAtOf(snapshot, task)?.release;
  const chatUrl = task.origin?.request.chat?.url;
  const fromNotes = Boolean(release?.notes?.text && task.cardId !== undefined && release.notes.text.includes(`(#${task.cardId})`));

  async function copy(): Promise<void> {
    if (!(await copyText(text))) {
      setProblem(true);
      return;
    }
    await api.tellRequester(taskId, 'told');
    notify(p.tell.copied(who));
    close();
  }

  return (
    <Modal
      title={p.tell.dialogTitle(who)}
      onClose={close}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() =>
              void api.tellRequester(taskId, 'skipped').then(() => {
                notify(p.tell.skipped);
                close();
              })
            }
          >
            {p.tell.skip}
          </Button>
          <CancelButton />
          <Button variant="primary" icon={<Copy aria-hidden className="size-4" />} onClick={() => void copy()} data-autofocus>
            {p.tell.copy}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">{p.tell.dialogHint}</p>
        <p className="text-caption text-muted-foreground">{fromNotes && release ? p.tell.dialogFrom(release.name) : p.tell.dialogPlain}</p>
        <label htmlFor={id} className="sr-only">
          {p.tell.dialogTitle(who)}
        </label>
        <TextArea id={id} grow value={text} onChange={(event) => setText(event.target.value)} />
        {chatUrl ? (
          <a href={chatUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 self-start text-sm font-medium text-primary hover:underline">
            <MessagesSquare aria-hidden className="size-4" />
            {p.tell.openChat}
            <ExternalLink aria-hidden className="size-3.5" />
          </a>
        ) : null}
        {problem ? (
          <p role="alert" className="text-sm text-destructive">
            {p.tell.copyFailed}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

/** Na tela da tarefa: chegou em produção e quem pediu ainda não sabe. */
function TellStrip({ task }: { task: Task }): ReactNode {
  const { snapshot, now, open } = useApp();
  const who = requesterOf(task);
  const live = liveAtOf(snapshot, task);
  if (!who || !live || task.requesterTold) return null;
  return (
    <Panel className="flex-row flex-wrap items-center gap-x-4 gap-y-2 border-success/40 bg-success-soft/40 px-4 py-3" data-testid="tell-requester">
      <PartyPopper aria-hidden className="size-5 shrink-0 text-success" />
      <span className="min-w-0 flex-1 basis-60">
        <span className="block text-sm font-semibold">{p.tell.bannerTitle}</span>
        <span className="block text-sm text-muted-foreground">{p.tell.bannerText(who, timeAgo(live.at, now))}</span>
      </span>
      <Button size="sm" variant="primary" icon={<MessagesSquare aria-hidden className="size-3.5" />} onClick={() => open({ kind: 'tell-requester', taskId: task.id })}>
        {p.tell.open}
      </Button>
    </Panel>
  );
}

/* ------------------------------------------------------------ a wiki */

/** O bloco da wiki na tela da tarefa: propor, acompanhar e abrir a revisão. */
function WikiPanel({ task }: { task: Task }): ReactNode {
  const { api, snapshot, features, now, open } = useApp();
  const draft = task.wikiDraft;
  const [path, setPath] = useState(() => draft?.path ?? defaultWikiPath(snapshot, task));
  const [busy, setBusy] = useState(false);
  const id = useId();
  const pathId = useId();
  const w = p.wiki;
  const candidate = useMemo(() => wikiCandidates(snapshot, now).some((each) => each.id === task.id), [snapshot, now, task.id]);
  if (!features.azure || !systemOf(snapshot, task) || !liveAtOf(snapshot, task)) return null;
  if (draft?.status === 'dismissed' || (!draft && !candidate)) return null;

  const propose = (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void api.proposeWiki(task.id, path).finally(() => setBusy(false));
      }}
    >
      <div className="min-w-0 flex-1 basis-56">
        <Field label={w.pathLabel} hint={w.pathHint} htmlFor={pathId}>
          <TextInput id={pathId} value={path} onChange={(event) => setPath(event.target.value)} spellCheck={false} />
        </Field>
      </div>
      <Button type="submit" variant="primary" busy={busy} icon={<Sparkles aria-hidden className="size-4" />}>
        {draft ? w.proposeAgain : w.propose}
      </Button>
      <Button variant="ghost" onClick={() => void api.dismissWiki(task.id)}>
        {w.dismiss}
      </Button>
    </form>
  );

  return (
    <Panel aria-labelledby={id} className="gap-3 px-5 py-4" data-testid="wiki-panel">
      <header className="flex items-start gap-2">
        <BookOpen aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0">
          <span className="flex items-center gap-1">
            <h2 id={id} className="text-sm font-semibold">
              {w.panelTitle}
            </h2>
            <HelpTip topic="wiki" />
          </span>
          <p className="text-caption text-muted-foreground">{w.panelHint}</p>
        </span>
      </header>
      {!draft || draft.status === 'failed' ? (
        <>
          {draft?.problem ? (
            <p role="alert" className="rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive">
              <span className="font-semibold">{w.failedTitle}: </span>
              {draft.problem}
            </p>
          ) : null}
          {propose}
          {!features.ai ? <p className="text-caption text-muted-foreground">{w.plainNote}</p> : null}
        </>
      ) : draft.status === 'writing' ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Sparkles aria-hidden className="size-4 animate-pulse text-kind-agent" />
          {w.writing}
        </p>
      ) : draft.status === 'ready' ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">
            <Code2Path path={draft.path} /> {w.ready(draft.changes.length)}
          </p>
          {draft.changes.length > 0 ? (
            <ul className="list-disc pl-5 text-sm text-muted-foreground">
              {draft.changes.map((change) => (
                <li key={change}>{change}</li>
              ))}
            </ul>
          ) : null}
          {draft.problem ? (
            <p role="alert" className="text-sm text-destructive">
              {draft.problem}
            </p>
          ) : null}
          <span className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={() => open({ kind: 'wiki', taskId: task.id })}>
              {w.review}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void api.dismissWiki(task.id)}>
              {w.dismiss}
            </Button>
          </span>
        </div>
      ) : draft.status === 'published' ? (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <CircleCheck aria-hidden className="size-4 text-success" />
          {w.published(timeAgo(draft.finishedAt ?? draft.startedAt, now))}
          {draft.url ? (
            <a href={draft.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
              {w.openPage}
              <ExternalLink aria-hidden className="size-3.5" />
            </a>
          ) : null}
        </p>
      ) : null}
    </Panel>
  );
}

function Code2Path({ path }: { path: string }): ReactNode {
  return <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-caption">{path}</code>;
}

/** Na tela da tarefa, depois que ela chega em produção: avisar quem pediu e a wiki do sistema. */
export function DeliveredPanels({ task }: { task: Task }): ReactNode {
  return (
    <>
      <TellStrip task={task} />
      <WikiPanel task={task} />
    </>
  );
}

/** Quantas linhas iguais ficam à vista em volta de cada mudança. */
const CONTEXT = 2;

/** O antes e depois, com as partes iguais recolhidas. */
function DiffView({ lines }: { lines: readonly DiffLine[] }): ReactNode {
  const w = p.wiki;
  const near = new Set<number>();
  lines.forEach((line, index) => {
    if (line.kind === 'same') return;
    for (let at = index - CONTEXT; at <= index + CONTEXT; at++) near.add(at);
  });
  const out: ReactNode[] = [];
  let hidden = 0;
  const flush = (key: number): void => {
    if (hidden === 0) return;
    out.push(
      <li key={`gap-${key}`} className="px-3 py-1 text-caption text-muted-foreground italic">
        {w.unchangedLines(hidden)}
      </li>,
    );
    hidden = 0;
  };
  lines.forEach((line, index) => {
    if (line.kind === 'same' && !near.has(index)) {
      hidden++;
      return;
    }
    flush(index);
    out.push(
      <li
        key={index}
        className={cx(
          'px-3 font-mono text-caption whitespace-pre-wrap',
          line.kind === 'added' && 'bg-success-soft text-success',
          line.kind === 'removed' && 'bg-destructive-soft text-destructive line-through decoration-destructive/40',
        )}
      >
        <span aria-hidden className="mr-2 inline-block w-3 select-none">
          {line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}
        </span>
        <span className="sr-only">{line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '− ' : ''}</span>
        {line.text || ' '}
      </li>,
    );
  });
  flush(lines.length);
  return <ul className="max-h-[50vh] overflow-auto rounded-md border border-border py-1">{out}</ul>;
}

/** A revisão da proposta da wiki: o que muda, o texto (editável) e publicar. */
export function WikiDialog({ taskId }: { taskId: string }): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const task = snapshot.tasks.find((each) => each.id === taskId);
  const draft = task?.wikiDraft;
  const [text, setText] = useState(draft?.after ?? '');
  const [tab, setTab] = useState<'changes' | 'text'>('changes');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  const lines = useMemo(() => wikiDiff(draft?.before ?? '', text), [draft?.before, text]);
  if (!task || !draft) return null;
  const w = p.wiki;
  const count = diffCount(lines);

  async function publish(): Promise<void> {
    setBusy(true);
    setProblem(null);
    const result = await api.publishWiki(taskId, text).catch(() => ({ ok: false as const, said: w.offline }));
    setBusy(false);
    if (!result.ok) {
      setProblem(result.said);
      return;
    }
    notify(w.publishedNotice);
    close();
  }

  return (
    <Modal
      title={w.dialogTitle(draft.path)}
      onClose={close}
      width="lg"
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() =>
              void api.dismissWiki(taskId).then(() => {
                close();
              })
            }
          >
            {w.dismiss}
          </Button>
          <CancelButton />
          <Button variant="primary" busy={busy} disabled={count.added + count.removed === 0} icon={<BookOpen aria-hidden className="size-4" />} onClick={() => void publish()} data-autofocus>
            {w.publish}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">{w.dialogHint}</p>
        {!draft.before ? <p className="text-sm font-medium">{w.newPage}</p> : null}
        {draft.changes.length > 0 ? (
          <ul className="list-disc pl-5 text-sm">
            {draft.changes.map((change) => (
              <li key={change}>{change}</li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented
            size="sm"
            label={w.dialogTitle(draft.path)}
            value={tab}
            onChange={setTab}
            options={[
              { value: 'changes', label: w.tabChanges },
              { value: 'text', label: w.tabText },
            ]}
          />
          <span className="text-caption text-muted-foreground">
            <span className="text-success">{w.added(count.added)}</span> · <span className="text-destructive">{w.removed(count.removed)}</span>
          </span>
        </div>
        {tab === 'changes' ? (
          count.added + count.removed === 0 ? (
            <p className="text-sm text-muted-foreground">{w.noChange}</p>
          ) : (
            <DiffView lines={lines} />
          )
        ) : (
          <>
            <label htmlFor={id} className="sr-only">
              {w.tabText}
            </label>
            <TextArea id={id} value={text} onChange={(event) => setText(event.target.value)} className="min-h-[40vh] font-mono text-caption" spellCheck={false} />
          </>
        )}
        {problem ? (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------ o roteiro da demo */

const dayMonth = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

/** O roteiro de um passo: o número, o item, quem pediu e o que mostrar. */
function DemoStepRow({ step, index }: { step: DemoScript['steps'][number]; index: number }): ReactNode {
  const { snapshot } = useApp();
  const d = p.demo;
  const task = snapshot.tasks.find((each) => each.id === step.taskId);
  return (
    <li className="flex gap-3 px-4 py-3" data-testid="demo-step">
      <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-kind-release/15 font-mono text-sm font-semibold text-kind-release">
        {index + 1}
      </span>
      <span className="min-w-0 flex-1">
        <span className="sr-only">{d.step(index + 1)}: </span>
        <span className="block text-sm font-semibold">
          {task ? (
            <a
              href="#"
              onClick={(event) => {
                event.preventDefault();
                navigate(taskRoute(task));
              }}
              className="hover:underline"
            >
              {step.cardId !== undefined ? `#${step.cardId} ` : ''}
              {step.title}
            </a>
          ) : (
            `${step.cardId !== undefined ? `#${step.cardId} ` : ''}${step.title}`
          )}
        </span>
        <span className="mt-0.5 flex flex-wrap gap-x-2 text-caption text-muted-foreground">
          {step.system ? <span>{step.system}</span> : null}
          {step.who ? <span>{d.askedBy(step.who)}</span> : null}
          {step.type ? <span>{step.type}</span> : null}
          {step.where === 'hml' ? <span className="font-medium text-warning">{d.inHomologation}</span> : null}
        </span>
        <span className="mt-1.5 block text-sm">
          <span className="font-medium">{d.show}: </span>
          {step.show}
        </span>
        {step.why ? (
          <span className="mt-0.5 block text-sm text-muted-foreground">
            <span className="font-medium">{d.why}: </span>
            {step.why}
          </span>
        ) : null}
      </span>
    </li>
  );
}

/** O roteiro da demo da sprint: escolher o período, montar, conferir e copiar. */
export function DemoScriptDialog(): ReactNode {
  const { api, snapshot, now, close, notify } = useApp();
  const d = p.demo;
  const saved = snapshot.demoScript;
  const [days, setDays] = useState<string>(() => String(saved ? Math.max(7, Math.min(21, Math.round((Date.parse(saved.to) - Date.parse(saved.from)) / 86_400_000) + 1)) : 14));
  const [withHomologation, setWithHomologation] = useState(saved?.withHomologation ?? false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const checkId = useId();
  const listId = useId();
  const count = useMemo(() => demoCandidates(snapshot, now, { days: Number(days), withHomologation }).length, [snapshot, now, days, withHomologation]);
  const script = saved;

  async function make(): Promise<void> {
    setBusy(true);
    setProblem(null);
    try {
      await api.makeDemoScript({ days: Number(days), withHomologation });
    } catch {
      setProblem(d.failed);
    } finally {
      setBusy(false);
    }
  }

  async function copy(): Promise<void> {
    if (!script) return;
    if (await copyText(demoMarkdown(script))) notify(d.copied);
    else setProblem(d.copyFailed);
  }

  return (
    <Modal
      title={d.title}
      onClose={close}
      width="lg"
      footer={
        <>
          <CancelButton />
          {script && script.steps.length > 0 ? (
            <>
              <Button icon={<Download aria-hidden className="size-4" />} onClick={() => downloadFile(d.fileName(script.from, script.to), [demoMarkdown(script)], 'text/markdown;charset=utf-8')}>
                {d.download}
              </Button>
              <Button variant="primary" icon={<Copy aria-hidden className="size-4" />} onClick={() => void copy()}>
                {d.copy}
              </Button>
            </>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{d.hint}</p>
        <div className="flex flex-wrap items-end gap-x-5 gap-y-3 rounded-lg border border-border bg-muted/40 p-3">
          <Segmented size="sm" label={d.periodLabel} value={days} onChange={setDays} options={DEMO_PERIODS.map((value) => ({ value: String(value), label: d.period(value) }))} />
          <span className="flex items-start gap-2">
            <Checkbox id={checkId} checked={withHomologation} onCheckedChange={(value) => setWithHomologation(value === true)} className="mt-0.5" />
            <label htmlFor={checkId} className="text-sm">
              {d.withHomologation}
              <span className="block text-caption text-muted-foreground">{d.withHomologationHint}</span>
            </label>
          </span>
          <span className="ml-auto flex flex-wrap items-center gap-3">
            <span className="text-caption text-muted-foreground" aria-live="polite">
              {d.count(count)}
            </span>
            <Button variant={script ? 'secondary' : 'primary'} busy={busy} disabled={count === 0} icon={<Presentation aria-hidden className="size-4" />} onClick={() => void make()} data-autofocus>
              {busy ? d.making : script ? d.remake : d.make}
            </Button>
          </span>
        </div>
        {problem ? (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        ) : null}
        {!script ? (
          count === 0 ? <p className="text-sm text-muted-foreground">{d.empty}</p> : null
        ) : script.steps.length === 0 ? (
          <p className="text-sm text-muted-foreground">{d.empty}</p>
        ) : (
          <section aria-labelledby={listId} className="flex flex-col gap-2">
            <header className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 id={listId} className="text-sm font-semibold">
                {d.mdTitle(dayMonth(script.from), dayMonth(script.to))}
              </h3>
              <span className="text-caption text-muted-foreground">{d.madeAt(dayAndTime(script.at, now).toLowerCase())}</span>
            </header>
            <p className="text-caption text-muted-foreground">{script.by === 'ai' ? d.byAi : d.byRules}</p>
            <p className="text-sm">{script.opening}</p>
            <ol className="divide-y divide-border rounded-lg border border-border">
              {script.steps.map((step, index) => (
                <DemoStepRow key={step.taskId} step={step} index={index} />
              ))}
            </ol>
            <p className="text-sm text-muted-foreground">{script.closing}</p>
          </section>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------ pergunte ao histórico */

/** Para onde a fonte leva: a tarefa, a Subida ou o endereço no Azure. */
function useOpenFact(go: (then: () => void) => void): (fact: HistoryFact) => void {
  const { snapshot, open } = useApp();
  return (fact) => {
    const task = fact.taskId ? snapshot.tasks.find((each) => each.id === fact.taskId) : undefined;
    if (task) return go(() => navigate(taskRoute(task)));
    if (fact.releaseId) return go(() => open({ kind: 'peek', target: { kind: 'release', releaseId: fact.releaseId! } }));
    if (fact.url) window.open(fact.url, '_blank', 'noreferrer');
  };
}

const canOpen = (fact: HistoryFact, tasks: readonly Task[]): boolean => Boolean((fact.taskId && tasks.some((task) => task.id === fact.taskId)) || fact.releaseId || fact.url);

/**
 * A resposta do histórico, dentro do Ctrl K: pergunta, resposta e as fontes.
 * `go` fecha a busca antes de abrir o que a fonte aponta.
 */
export function HistoryAnswerView({ question, onBack, go }: { question: string; onBack: () => void; go: (then: () => void) => void }): ReactNode {
  const { api, snapshot, now } = useApp();
  const h = p.history;
  const [answer, setAnswer] = useState<HistoryAnswer | null>(null);
  const [failed, setFailed] = useState(false);
  const openFact = useOpenFact(go);
  useEffect(() => {
    let live = true;
    setAnswer(null);
    setFailed(false);
    api
      .askHistory(question)
      .then((result) => live && setAnswer(result))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [api, question]);

  return (
    <div className="flex max-h-[70vh] flex-col" data-testid="history-answer">
      <header className="flex items-start gap-2 border-b border-border px-4 py-3">
        <HistoryIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-kind-agent" />
        <span className="min-w-0 flex-1">
          <span className="block text-caption font-semibold tracking-[0.06em] text-muted-foreground uppercase">{h.title}</span>
          <span className="block text-sm font-medium">{question}</span>
        </span>
        <Button size="sm" variant="ghost" icon={<X aria-hidden className="size-3.5" />} onClick={onBack}>
          {h.back}
        </Button>
      </header>
      <div className="flex flex-col gap-3 overflow-auto px-4 py-3" aria-live="polite">
        {failed ? (
          <p role="alert" className="text-sm text-destructive">
            {h.failed}
          </p>
        ) : !answer ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Sparkles aria-hidden className="size-4 animate-pulse text-kind-agent" />
            {h.thinking}
          </p>
        ) : (
          <>
            {answer.period ? <p className="text-caption text-muted-foreground">{h.period(dayMonth(answer.period.from), dayMonth(answer.period.to))}</p> : null}
            {answer.answer ? <p className="text-sm leading-relaxed">{answer.answer}</p> : null}
            {answer.sources.length === 0 ? (
              !answer.answer ? <p className="text-sm text-muted-foreground">{h.noAnswer}</p> : null
            ) : (
              <>
                <p className="text-caption text-muted-foreground">{answer.by === 'ai' ? h.byAi : h.bySearch}</p>
                <ul className="flex flex-col divide-y divide-border rounded-lg border border-border" aria-label={h.sources(answer.sources.length)}>
                  {answer.sources.map((fact) => (
                    <li key={fact.id} className="flex items-start gap-3 px-3 py-2">
                      <span className="w-24 shrink-0 text-caption text-muted-foreground">
                        <span className="block font-medium text-foreground">{h.kind[fact.kind]}</span>
                        {dayAndTime(fact.at, now)}
                      </span>
                      <span className="min-w-0 flex-1 text-sm break-words">{fact.text}</span>
                      {canOpen(fact, snapshot.tasks) ? (
                        <Button size="sm" variant="ghost" icon={fact.url && !fact.taskId && !fact.releaseId ? <ExternalLink aria-hidden className="size-3.5" /> : undefined} onClick={() => openFact(fact)}>
                          {h.open}
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
