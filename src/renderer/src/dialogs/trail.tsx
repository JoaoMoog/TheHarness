import { Ban, Check, Copy, ExternalLink, FileText, GitBranch, GitCommitHorizontal, GitMerge, GitPullRequest, Link2, MessageSquare, Plus, SquareKanban, Timer, TriangleAlert, Workflow } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import type { CloseStep, LooseLink, TrailGap, TrailStep } from '@shared/domain/tasks/trail';
import { NOT_WORK, buildTrail, closeFacts, commitsWithoutCard, currentTrailStep, looseLinks, trailGaps } from '@shared/domain/tasks/trail';
import { requesterOf } from '@shared/domain/delivery/tell-requester';
import { knownChatWith } from '@shared/domain/chat/intent';
import { taskRoute } from '@shared/contracts/routes';
import { span } from '@shared/presentation/textos-caminho';
import { dayAndTime, timeAgo } from '@shared/presentation/format/dates';
import { Button, CancelButton, Modal, Pill, Select, closeDialogThen, cx } from '@/components/kit';
import { RunOwnerPicker, TRAIL_ICON, TRAIL_TONE, linkableTasks, taskOption } from '@/components/trail';
import { useApp } from '@/lib/app';
import { useCardFirst } from '@/lib/card-first';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * O "Caminho do card" (17/12): o card do começo ao fim numa linha de ícones,
 * a cor dizendo o estado de cada etapa. Um clique numa etapa mostra o que está
 * ligado nela e, quando falta algo, o botão que resolve. "Mostrar no Azure" e
 * "Fechar o card" só montam pedidos em "Para aprovar".
 */

const c = t.trail;

function StepDot({ step, selected, onPick }: { step: TrailStep; selected: boolean; onPick: () => void }): ReactNode {
  const Icon = TRAIL_ICON[step.id];
  const label = c.stepLabel(c.step[step.id], c.state[step.state]);
  return (
    <li className="relative flex min-w-[4.25rem] flex-1 flex-col items-center gap-1.5">
      <button
        type="button"
        aria-pressed={selected}
        aria-label={label}
        title={label}
        onClick={onPick}
        data-step={step.id}
        data-state={step.state}
        className={cx(
          'relative z-10 flex size-11 cursor-pointer items-center justify-center rounded-full border-2 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none',
          TRAIL_TONE[step.state],
          selected && 'ring-2 ring-ring ring-offset-2 ring-offset-background',
        )}
      >
        <Icon aria-hidden className="size-5" />
        {step.state === 'done' ? (
          <span aria-hidden className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-success text-[0.6rem] text-background">
            <Check className="size-3" strokeWidth={3} />
          </span>
        ) : step.state === 'gap' || step.state === 'problem' ? (
          <span aria-hidden className={cx('absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full text-[0.65rem] font-bold text-background', step.state === 'gap' ? 'bg-warning' : 'bg-destructive')}>
            !
          </span>
        ) : null}
      </button>
      <span className={cx('text-center text-caption leading-tight', selected ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{c.step[step.id]}</span>
    </li>
  );
}

/** Os números de uma etapa como ícone + número: sem frase. */
function Counts({ step }: { step: TrailStep }): ReactNode {
  const items: Array<{ key: string; icon: ReactNode; text: string; tone?: string }> = [];
  const n = step.counts;
  if (n.branches) items.push({ key: 'b', icon: <GitBranch aria-hidden className="size-3.5" />, text: c.counts.branches(n.branches) });
  if (n.sessions) items.push({ key: 's', icon: <MessageSquare aria-hidden className="size-3.5" />, text: c.counts.sessions(n.sessions) });
  if (n.prs) items.push({ key: 'p', icon: <GitPullRequest aria-hidden className="size-3.5" />, text: c.counts.prs(n.prs) });
  if (n.merged) items.push({ key: 'm', icon: <GitMerge aria-hidden className="size-3.5" />, text: c.counts.merged(n.merged), tone: 'text-success' });
  if (n.runs) items.push({ key: 'r', icon: <Workflow aria-hidden className="size-3.5" />, text: c.counts.runs(n.runs) });
  if (n.failed) items.push({ key: 'f', icon: <TriangleAlert aria-hidden className="size-3.5" />, text: c.counts.failed(n.failed), tone: 'text-destructive' });
  if (n.hours) items.push({ key: 'h', icon: <Timer aria-hidden className="size-3.5" />, text: `${c.counts.hours(n.hours)}${n.estimate ? ` ${c.counts.estimate(n.estimate)}` : ''}` });
  if (n.incidents) items.push({ key: 'i', icon: <TriangleAlert aria-hidden className="size-3.5" />, text: c.counts.incidents(n.incidents), tone: 'text-destructive' });
  if (items.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {items.map((item) => (
        <li key={item.key} className={cx('inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-caption font-medium', item.tone)}>
          {item.icon}
          {item.text}
        </li>
      ))}
    </ul>
  );
}

const LINK_DOT = { ok: 'bg-success', bad: 'bg-destructive', wait: 'bg-warning' } as const;

function StepDetail({ task, step, onGap }: { task: Task; step: TrailStep; onGap: (gap: TrailGap) => void }): ReactNode {
  const { snapshot, now } = useApp();
  const Icon = TRAIL_ICON[step.id];
  const trail = buildTrail(task, snapshot, now);
  const tone = step.state === 'done' ? 'ok' : step.state === 'problem' ? 'danger' : step.state === 'gap' ? 'warn' : step.state === 'now' ? 'info' : 'neutral';
  return (
    <section aria-live="polite" className="flex flex-col gap-3 rounded-lg border border-border bg-card px-4 py-3" data-testid="trail-detail">
      <header className="flex flex-wrap items-center gap-2">
        <Icon aria-hidden className="size-4 text-muted-foreground" />
        <h3 className="font-semibold">{c.step[step.id]}</h3>
        <Pill tone={tone}>{c.state[step.state]}</Pill>
        {step.at ? <span className="text-caption text-muted-foreground">{dayAndTime(step.at, now)}</span> : null}
      </header>
      <Counts step={step} />
      {step.links.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {step.links.map((link, index) => (
            <li key={`${link.label}-${index}`} className="flex min-w-0 items-center gap-2 text-sm">
              {link.tone ? <span aria-hidden className={cx('size-2 shrink-0 rounded-full', LINK_DOT[link.tone])} /> : null}
              {link.url ? (
                <a href={link.url} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 hover:underline">
                  <span className="truncate">{link.label}</span>
                  <ExternalLink aria-hidden className="size-3 shrink-0 text-muted-foreground" />
                </a>
              ) : (
                <span className="truncate font-mono text-caption">{link.label}</span>
              )}
            </li>
          ))}
        </ul>
      ) : step.state === 'todo' ? (
        <p className="text-sm text-muted-foreground">{c.nothing}</p>
      ) : null}
      {step.id === 'pipeline' && trail.askRuns.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {trail.askRuns.slice(0, 4).map((run) => {
            const pipeline = snapshot.pipelines.find((each) => each.id === run.pipelineId);
            return (
              <li key={run.id} className="flex flex-wrap items-center gap-2 text-sm">
                <Workflow aria-hidden className="size-3.5 text-kind-pipeline" />
                <span className="font-medium">{pipeline?.name ?? run.pipelineId}</span>
                <span className="font-mono text-caption text-muted-foreground">{run.branch}</span>
                <span className="text-caption text-muted-foreground">{timeAgo(run.startedAt, now)}</span>
                {pipeline ? <RunOwnerPicker run={run} pipeline={pipeline} /> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {step.gap ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-warning-soft px-3 py-2 text-sm">
          <TriangleAlert aria-hidden className="size-4 shrink-0 text-warning" />
          <span className="flex-1 font-medium">{c.gap[step.gap]}</span>
          {step.gap !== 'run-owner' ? (
            <Button size="sm" onClick={() => onGap(step.gap!)} data-testid="trail-fix">
              {c.fix[step.gap]}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** Quantos commits da tarefa não citam o card: eles não aparecem no Azure. */
function useCommitsWithoutCard(task: Task | undefined): number {
  const { api } = useApp();
  const [count, setCount] = useState(0);
  useEffect(() => {
    let alive = true;
    if (!task || task.cardId === undefined || task.repositories.length === 0) return;
    const cardId = task.cardId;
    api.taskCommits(task.id).then(
      (found) => {
        if (alive) setCount(commitsWithoutCard(found.repositories.flatMap((repo) => repo.commits), cardId));
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [api, task?.id, task?.cardId, task?.repositories.length]);
  return count;
}

export function TrailDialog({ taskId }: { taskId: string }): ReactNode {
  const { api, snapshot, close, open, notify, now } = useApp();
  const cardFirst = useCardFirst();
  const task = snapshot.tasks.find((each) => each.id === taskId);
  const trail = useMemo(() => (task ? buildTrail(task, snapshot, now) : null), [task, snapshot, now]);
  const [picked, setPicked] = useState<TrailStep['id'] | null>(null);
  const [linking, setLinking] = useState(false);
  const loose = useCommitsWithoutCard(task);

  if (!task || !trail) {
    return (
      <Modal title={c.title} kind="card" onClose={close} footer={<CancelButton />}>
        <p className="text-muted-foreground">{t.tasks.detail.notFound}</p>
      </Modal>
    );
  }
  const step = trail.steps.find((each) => each.id === picked) ?? currentTrailStep(trail);
  const gaps = trailGaps(trail);

  function onGap(gap: TrailGap, from: Element | null): void {
    const go = (next: () => void): void => closeDialogThen(from, next);
    if (gap === 'no-card') go(() => cardFirst.forTask(task!));
    else if (gap === 'no-branch') go(() => open({ kind: 'loose-links' }));
    else if (gap === 'no-hours') go(() => navigate(taskRoute(task!)));
    else if (gap === 'not-checked') go(() => navigate({ screen: 'promotions' }));
    else if (gap === 'not-closed') go(() => open({ kind: 'close-card', taskId: task!.id }));
  }

  async function showInAzure(): Promise<void> {
    setLinking(true);
    try {
      const result = await api.proposeCardLinks(task!.id);
      notify(result.waiting ? c.linksWaiting : c.linksQueued(result.count));
    } catch {
      notify(c.linksUnavailable);
    } finally {
      setLinking(false);
    }
  }

  async function copyRef(): Promise<void> {
    await navigator.clipboard?.writeText(`#${task!.cardId} `).catch(() => undefined);
    notify(c.copied);
  }

  return (
    <Modal
      title={`${task.cardId !== undefined ? `#${task.cardId} · ` : ''}${task.title}`}
      kind="card"
      width="lg"
      onClose={close}
      footer={
        <>
          <CancelButton />
          {task.cardId !== undefined ? (
            <Button busy={linking} icon={<Link2 aria-hidden className="size-4" />} title={c.showInAzureHint} onClick={() => void showInAzure()} data-testid="trail-azure">
              {c.showInAzure}
            </Button>
          ) : null}
          {task.cardId !== undefined ? (
            <Button variant="primary" icon={<SquareKanban aria-hidden className="size-4" />} onClick={(event) => onGap('not-closed', event.currentTarget)} data-testid="trail-close">
              {c.close}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-4" data-testid="trail">
        <div className="flex flex-wrap items-center gap-2 text-caption">
          <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium', gaps > 0 ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success')}>
            {gaps > 0 ? <TriangleAlert aria-hidden className="size-3.5" /> : <Check aria-hidden className="size-3.5" />}
            {gaps > 0 ? c.gaps(gaps) : c.allLinked}
          </span>
          {trail.leadHours !== undefined ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-medium" title={c.leadHint}>
              <Timer aria-hidden className="size-3.5" />
              {c.lead(trail.leadHours)}
            </span>
          ) : null}
          {task.cardId !== undefined ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-medium">
              <Link2 aria-hidden className="size-3.5" />
              {c.inAzure(trail.inAzure)}
            </span>
          ) : null}
        </div>

        <ol aria-label={c.title} className="relative -mx-1 flex gap-1 overflow-x-auto px-1 pt-1 pb-2" data-testid="trail-steps">
          <span aria-hidden className="absolute top-[1.65rem] right-8 left-8 h-0.5 bg-border" />
          {trail.steps.map((each) => (
            <StepDot key={each.id} step={each} selected={each.id === step.id} onPick={() => setPicked(each.id)} />
          ))}
        </ol>

        <StepDetail task={task} step={step} onGap={(gap) => onGap(gap, document.activeElement)} />

        {task.cardId !== undefined ? (
          <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
            <Button size="sm" variant="ghost" icon={<Copy aria-hidden className="size-3.5" />} title={c.copyRefHint} onClick={() => void copyRef()}>
              {c.copyRef(task.cardId)}
            </Button>
            {loose > 0 ? (
              <span className="inline-flex items-center gap-1 text-warning" title={c.commitsWithoutCardHint}>
                <GitCommitHorizontal aria-hidden className="size-3.5" />
                {c.commitsWithoutCard(loose)}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------ fechar o card */

const CLOSE_ICON: Record<CloseStep, ReactNode> = {
  summary: <FileText aria-hidden className="size-5" />,
  done: <SquareKanban aria-hidden className="size-5" />,
  links: <Link2 aria-hidden className="size-5" />,
  tell: <MessageSquare aria-hidden className="size-5" />,
};

export function CloseCardDialog({ taskId }: { taskId: string }): ReactNode {
  const { api, snapshot, close, notify, now } = useApp();
  const task = snapshot.tasks.find((each) => each.id === taskId);
  const d = c.closeDialog;
  const closed = task?.card?.category === 'completed' || task?.card?.category === 'resolved';
  const who = task ? requesterOf(task) : undefined;
  const told = Boolean(task?.requesterTold);
  const canTell = Boolean(who && !told && knownChatWith(snapshot, who));
  const [chosen, setChosen] = useState<Set<CloseStep>>(() => new Set<CloseStep>(['summary', 'links', ...(closed ? [] : (['done'] as const)), ...(canTell ? (['tell'] as const) : [])]));
  const [busy, setBusy] = useState(false);
  if (!task || task.cardId === undefined) {
    return (
      <Modal title={c.close} kind="card" onClose={close} footer={<CancelButton />}>
        <p className="text-muted-foreground">{t.tasks.detail.notFound}</p>
      </Modal>
    );
  }
  const facts = closeFacts(task, snapshot, now);
  const off: Partial<Record<CloseStep, string>> = { ...(closed ? { done: d.already } : {}), ...(!who ? { tell: d.noRequester } : told ? { tell: d.already } : {}) };
  const steps: CloseStep[] = ['summary', 'done', 'links', 'tell'];

  async function send(): Promise<void> {
    setBusy(true);
    try {
      const result = await api.proposeCloseCard(task!.id, [...chosen].filter((step) => !off[step]));
      notify(result.count === 0 ? d.nothing : d.sent(result.count));
      if (result.noChatWith) notify(d.noChat(result.noChatWith));
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={d.title(task.cardId)}
      kind="card"
      onClose={close}
      footer={
        <>
          <CancelButton />
          <Button variant="primary" busy={busy} disabled={[...chosen].every((step) => off[step])} icon={<Check aria-hidden className="size-4" />} onClick={() => void send()} data-testid="close-card-send">
            {d.send}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4" data-testid="close-card">
        <ul className="flex flex-wrap gap-1.5 text-caption">
          {facts.hours > 0 ? (
            <li className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-medium">
              <Timer aria-hidden className="size-3.5" />
              {c.counts.hours(facts.hours)}
              {facts.estimate ? ` ${c.counts.estimate(facts.estimate)}` : ''}
            </li>
          ) : null}
          {facts.leadHours !== undefined ? <li className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-medium">⏱ {span(facts.leadHours)}</li> : null}
          {facts.prs > 0 ? (
            <li className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-medium">
              <GitPullRequest aria-hidden className="size-3.5" />
              {c.counts.prs(facts.prs)}
            </li>
          ) : null}
          {facts.runs > 0 ? (
            <li className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-medium">
              <Workflow aria-hidden className="size-3.5" />
              {c.counts.runs(facts.runs)}
            </li>
          ) : null}
        </ul>
        <p className="text-sm text-muted-foreground">{d.lead}</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {steps.map((step) => {
            const disabled = Boolean(off[step]);
            const on = chosen.has(step) && !disabled;
            return (
              <label
                key={step}
                className={cx(
                  'flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
                  on ? 'border-primary bg-accent' : 'border-border bg-card hover:border-border-strong',
                  disabled && 'cursor-not-allowed opacity-60',
                )}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={on}
                  disabled={disabled}
                  onChange={() =>
                    setChosen((current) => {
                      const next = new Set(current);
                      if (next.has(step)) next.delete(step);
                      else next.add(step);
                      return next;
                    })
                  }
                />
                <span className={cx('mt-0.5 shrink-0', on ? 'text-primary' : 'text-muted-foreground')}>{CLOSE_ICON[step]}</span>
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium">{d.steps[step]}</span>
                  <span className="text-caption text-muted-foreground">{off[step] ?? d.hints[step]}</span>
                </span>
                <span aria-hidden className={cx('ml-auto flex size-5 shrink-0 items-center justify-center rounded-full border', on ? 'border-primary bg-primary text-primary-foreground' : 'border-border-strong')}>
                  {on ? <Check className="size-3" strokeWidth={3} /> : null}
                </span>
              </label>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------ elos soltos */

function LooseRow({ item }: { item: LooseLink }): ReactNode {
  const { api, snapshot, notify, open, now } = useApp();
  const [busy, setBusy] = useState(false);
  const tasks = linkableTasks(snapshot.tasks);
  const first = tasks.filter((task) => item.candidates.includes(task.id));
  const rest = tasks.filter((task) => !item.candidates.includes(task.id));

  async function decide(value: string): Promise<void> {
    if (!value) return;
    setBusy(true);
    try {
      await api.decideTrailLink(item.key, value);
      const task = snapshot.tasks.find((each) => each.id === value);
      notify(value === NOT_WORK ? c.loose.ignored : c.loose.linked(task ? taskOption(task) : value));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0" data-testid="loose-link">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <GitBranch aria-hidden className="size-4 shrink-0 text-kind-card" />
        <span className="min-w-0 font-medium break-words">{item.title}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 pl-6 text-caption">
        <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-mono">{item.repository}</span>
        <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-mono">{item.branch}</span>
        {item.pullRequest ? (
          <a href={item.pullRequest.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-medium text-kind-pr hover:underline">
            <GitPullRequest aria-hidden className="size-3" />
            {c.loose.pr(item.pullRequest.id)}
          </a>
        ) : null}
        {item.runs > 0 ? (
          <span className={cx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium', item.failed ? 'bg-destructive-soft text-destructive' : 'bg-muted')}>
            <Workflow aria-hidden className="size-3" />
            {c.loose.runs(item.runs)}
            {item.failed ? ` · ${c.loose.failed}` : ''}
          </span>
        ) : null}
        {item.lastAt ? <span className="text-muted-foreground">{timeAgo(item.lastAt, now)}</span> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 pl-6">
        <Select aria-label={c.loose.linkLabel(item.branch)} value="" disabled={busy} onChange={(event) => void decide(event.target.value)} wrapperClassName="w-auto min-w-[12rem]" className="h-8 text-sm" data-testid="loose-link-task">
          <option value="">{c.loose.link}</option>
          {first.length > 0 ? (
            <optgroup label={c.run.suggested}>
              {first.map((task) => (
                <option key={task.id} value={task.id}>
                  {taskOption(task)}
                </option>
              ))}
            </optgroup>
          ) : null}
          {rest.map((task) => (
            <option key={task.id} value={task.id}>
              {taskOption(task)}
            </option>
          ))}
        </Select>
        <Button
          size="sm"
          icon={<Plus aria-hidden className="size-3.5" />}
          disabled={busy}
          onClick={(event) =>
            closeDialogThen(event.currentTarget, () =>
              open({
                kind: 'spoken-card',
                text: item.title,
                trailKey: item.key,
                ready: { title: item.title.slice(0, 160), summary: c.loose.summary(item.branch, item.pullRequest?.title), acceptance: [], facts: c.loose.facts(item.repository, item.branch) },
              }),
            )
          }
        >
          {c.loose.create}
        </Button>
        <Button size="sm" variant="ghost" icon={<Ban aria-hidden className="size-3.5" />} disabled={busy} onClick={() => void decide(NOT_WORK)} data-testid="loose-link-ignore">
          {c.loose.notWork}
        </Button>
      </div>
    </li>
  );
}

export function LooseLinksDialog(): ReactNode {
  const { snapshot, close } = useApp();
  const items = looseLinks(snapshot);
  return (
    <Modal title={c.loose.title} kind="card" width="lg" onClose={close} footer={<CancelButton />}>
      <div data-testid="loose-links">
        {items.length === 0 ? (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Check aria-hidden className="size-4 text-success" />
            {c.loose.empty}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {items.map((item) => (
              <LooseRow key={item.key} item={item} />
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
