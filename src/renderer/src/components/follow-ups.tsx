import { ArrowRight, BellRing, CircleCheck, Copy, ExternalLink, Hourglass, Lock, MessageSquareText, Unlock } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { followUps, headsUpFor, nudgeFor, watchedCardDone } from '@shared/domain/tasks/follow-up';
import type { FollowUp, FollowUpReason } from '@shared/domain/tasks/follow-up';
import { calendarDaysBetween } from '@shared/kernel/time';
import { pageOf } from '@shared/kernel/page';
import { timeAgo } from '@shared/presentation/format/dates';
import { taskRoute } from '@shared/contracts/routes';
import { Button, CancelButton, Field, Modal, Panel, Segmented, TextArea, TextInput, cx } from '@/components/kit';
import { HelpTip } from '@/components/help';
import { Pager } from '@/components/pager';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * Parado e prazos: os pedidos que vencem, as tarefas travadas esperando
 * alguém (uma pessoa ou um card de outro time), os cards vigiados que andaram
 * e o que ninguém mexe há dias, numa lista só na Sala. Cada linha diz por que
 * está ali e oferece a próxima coisa: copiar a cobrança, avisar quem pediu,
 * "Entendi" ou destravar.
 */

const f = t.followUp;

/** Quantas tarefas cabem numa página da lista. */
const PAGE = 5;

type Filter = 'all' | 'due' | 'waiting' | 'stalled';

const inFilter = (item: FollowUp, filter: Filter): boolean =>
  filter === 'all' ||
  item.reasons.some((reason) =>
    filter === 'due' ? reason.kind === 'overdue' || reason.kind === 'due-soon' : filter === 'waiting' ? reason.kind === 'waiting' || reason.kind === 'card-moved' : reason.kind === 'stalled',
  );

export function reasonText(reason: FollowUpReason): string {
  const r = f.reason;
  switch (reason.kind) {
    case 'card-moved':
      return r.cardMoved(reason.cardId, reason.from, reason.to, reason.done);
    case 'overdue':
      return r.overdue(reason.days);
    case 'due-soon':
      return r.dueSoon(reason.days, reason.guessed);
    case 'waiting':
      return [r.waiting(reason.who, reason.days), reason.nudgedDays !== undefined ? r.nudged(reason.nudgedDays) : null].filter(Boolean).join(', ');
    case 'stalled':
      return r.stalled(reason.days);
  }
}

/** A cor do pontinho: o motivo mais urgente da linha. */
function toneOf(item: FollowUp): string {
  const kinds = new Set(item.reasons.map((reason) => reason.kind));
  const moved = item.reasons.find((reason): reason is Extract<FollowUpReason, { kind: 'card-moved' }> => reason.kind === 'card-moved');
  if (moved?.done) return 'bg-success';
  if (kinds.has('overdue')) return 'bg-destructive';
  if (kinds.has('card-moved') || kinds.has('due-soon')) return 'bg-warning';
  if (kinds.has('waiting')) return 'bg-kind-request';
  return 'bg-border-strong';
}

const cardRef = (task: Pick<Task, 'cardId' | 'title'>): string => (task.cardId === undefined ? task.title : `#${task.cardId} ${task.title}`);

function FollowUpRow({ item }: { item: FollowUp }): ReactNode {
  const { api, open, notify } = useApp();
  const { task } = item;
  const moved = item.reasons.find((reason): reason is Extract<FollowUpReason, { kind: 'card-moved' }> => reason.kind === 'card-moved');
  const who = task.waitingOn?.who ?? '';
  const actions: ReactNode[] = [];
  if (moved) {
    actions.push(
      <Button key="seen" size="sm" icon={<CircleCheck aria-hidden className="size-3.5" />} aria-label={f.seenFor(task.title)} onClick={() => void api.seenWaitingMove(task.id)}>
        {f.seen}
      </Button>,
    );
    if (moved.done)
      actions.push(
        <Button
          key="unblock"
          size="sm"
          variant="primary"
          icon={<Unlock aria-hidden className="size-3.5" />}
          aria-label={f.unblockFor(task.title)}
          onClick={() => void api.clearWaitingOn(task.id).then(() => notify(f.unblocked))}
        >
          {f.unblock}
        </Button>,
      );
  } else if (item.canNudge) {
    actions.push(
      <Button key="nudge" size="sm" icon={<MessageSquareText aria-hidden className="size-3.5" />} aria-label={f.nudgeFor(who, task.title)} onClick={() => open({ kind: 'follow-up-message', taskId: task.id, message: 'nudge' })}>
        {f.nudge}
      </Button>,
    );
  }
  if (!moved && item.canHeadsUp && task.requestedBy) {
    actions.push(
      <Button
        key="heads-up"
        size="sm"
        variant="ghost"
        icon={<BellRing aria-hidden className="size-3.5" />}
        aria-label={f.headsUpFor(task.requestedBy, task.title)}
        onClick={() => open({ kind: 'follow-up-message', taskId: task.id, message: 'heads-up' })}
      >
        {f.headsUp}
      </Button>,
    );
  }
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5" data-testid="follow-up">
      <span aria-hidden className={cx('size-2 shrink-0 rounded-full', toneOf(item))} />
      <span className="min-w-0 flex-1 basis-56">
        <a href={hrefFor(taskRoute(task))} className="line-clamp-2 text-sm font-medium hover:underline">
          {cardRef(task)}
        </a>
        <span className="mt-0.5 block text-caption text-muted-foreground">
          {[...item.reasons.map(reasonText), task.requestedBy ? t.control.tasks.detail.from(task.requestedBy) : null].filter(Boolean).join(' · ')}
        </span>
      </span>
      {actions.length > 0 ? <span className="ml-5 flex shrink-0 flex-wrap items-center gap-1.5 sm:ml-0">{actions}</span> : null}
    </li>
  );
}

/** A lista da Sala: o que vence, o que espera alguém e o que está parado, com filtro e páginas. */
export function FollowUpsPanel(): ReactNode {
  const { snapshot, now, systemId } = useApp();
  const items = useMemo(() => followUps(snapshot, now, systemId), [snapshot, now, systemId]);
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(0);
  const id = useId();
  const shownAll = items.filter((item) => inFilter(item, filter));
  const shown = pageOf(shownAll, page, PAGE);
  const count = (which: Filter): number => items.filter((item) => inFilter(item, which)).length;
  return (
    <Panel aria-labelledby={id} data-tour="followUps" className="gap-0 py-0">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 pt-3.5 pb-2">
        <span className="min-w-0">
          <span className="flex items-center gap-1">
            <h2 id={id} className="flex items-center gap-1.5 text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
              <Hourglass aria-hidden className="size-3.5" />
              {f.title}
            </h2>
            <HelpTip topic="followUps" />
          </span>
          <span className="block text-xs text-muted-foreground">{f.hint}</span>
        </span>
        {items.length > 0 ? (
          <Segmented
            size="sm"
            label={f.filterLabel}
            value={filter}
            onChange={(value) => {
              setFilter(value);
              setPage(0);
            }}
            options={(['all', 'due', 'waiting', 'stalled'] as const).map((value) => ({ value, label: `${f.filter[value]} ${count(value)}` }))}
          />
        ) : null}
      </header>
      {shownAll.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-muted-foreground">{f.empty}</p>
      ) : (
        <div className="pb-1">
          <ul className="divide-y divide-border">
            {shown.items.map((item) => (
              <FollowUpRow key={item.task.id} item={item} />
            ))}
          </ul>
          <div className="px-3 pb-2">
            <Pager label={f.title} page={shown} onPage={setPage} className="pt-1" />
          </div>
        </div>
      )}
    </Panel>
  );
}

/* ------------------------------------------------- a mensagem para colar */

/** A cobrança (ou o aviso para quem pediu), para revisar e copiar. Nada é enviado pelo Maestro. */
export function FollowUpMessageDialog({ taskId, message }: { taskId: string; message: 'nudge' | 'heads-up' }): ReactNode {
  const { api, snapshot, now, close, notify } = useApp();
  const task = snapshot.tasks.find((each) => each.id === taskId);
  const [text, setText] = useState(() => (task ? (message === 'nudge' ? nudgeFor(task, now) : headsUpFor(task, now)) : ''));
  const [problem, setProblem] = useState(false);
  const id = useId();
  if (!task) return null;
  const who = message === 'nudge' ? (task.waitingOn?.who ?? '') : (task.requestedBy ?? '');

  async function copy(): Promise<void> {
    try {
      if (!navigator.clipboard) throw new Error('no clipboard');
      await navigator.clipboard.writeText(text);
    } catch {
      setProblem(true);
      return;
    }
    if (message === 'nudge') await api.nudgeCopied(taskId);
    notify(message === 'nudge' ? f.nudgeCopied(who) : f.headsUpCopied(who));
    close();
  }

  return (
    <Modal
      title={f.previewTitle(who)}
      onClose={close}
      footer={
        <>
          <CancelButton />
          <Button variant="primary" icon={<Copy aria-hidden className="size-4" />} onClick={() => void copy()} data-autofocus>
            {f.copy}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">{f.previewHint}</p>
        <label htmlFor={id} className="sr-only">
          {f.previewTitle(who)}
        </label>
        <TextArea id={id} grow value={text} onChange={(event) => setText(event.target.value)} />
        {problem ? (
          <p role="alert" className="text-sm text-destructive">
            {f.copyFailed}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

/* ------------------------------------------ marcar que a tarefa espera alguém */

/** O que veio do app depois de "waiting refused: " já é para a pessoa ler. */
function refusalOf(error: unknown): string {
  const message = String((error as Error)?.message ?? error);
  return /waiting refused: (.*)$/s.exec(message)?.[1]?.trim() ?? f.dialog.cardFailed('o Maestro não conseguiu agora. Tente de novo.');
}

export function WaitingDialog({ taskId }: { taskId: string }): ReactNode {
  const { api, snapshot, features, close, notify } = useApp();
  const task = snapshot.tasks.find((each) => each.id === taskId);
  const [who, setWho] = useState(task?.waitingOn?.who ?? '');
  const [what, setWhat] = useState(task?.waitingOn?.what ?? '');
  const [card, setCard] = useState(task?.waitingOn?.card ? String(task.waitingOn.card.id) : '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const d = f.dialog;
  if (!task) return null;
  const canWatch = features.cards;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!who.trim() && !card.trim()) {
      setProblem(d.needWho);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await api.setWaitingOn(taskId, { who, what, ...(card.trim() ? { card } : {}) });
      notify(d.saved(api.getSnapshot().tasks.find((each) => each.id === taskId)?.waitingOn?.who ?? who.trim()));
      close();
    } catch (error) {
      setProblem(refusalOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={d.title}
      onClose={close}
      footer={
        <>
          <CancelButton />
          <Button variant="primary" type="submit" form="waiting-form" busy={busy} icon={<Lock aria-hidden className="size-4" />}>
            {busy && card.trim() ? d.checking : d.save}
          </Button>
        </>
      }
    >
      <form id="waiting-form" onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
        <p className="text-sm text-muted-foreground">{d.intro}</p>
        <p className="rounded-md bg-muted px-3 py-2 text-sm font-medium">{cardRef(task)}</p>
        <Field label={d.who} htmlFor="waiting-who" hint={d.whoHint}>
          <TextInput id="waiting-who" data-autofocus value={who} placeholder={d.whoPlaceholder} autoComplete="off" onChange={(event) => setWho(event.target.value)} />
        </Field>
        <Field label={d.what} htmlFor="waiting-what">
          <TextInput id="waiting-what" value={what} placeholder={d.whatPlaceholder} onChange={(event) => setWhat(event.target.value)} />
        </Field>
        <Field label={d.card} htmlFor="waiting-card" hint={canWatch ? d.cardHint : d.cardNotConnected}>
          <TextInput id="waiting-card" value={card} disabled={!canWatch} placeholder={d.cardPlaceholder} className="font-mono" autoComplete="off" onChange={(event) => setCard(event.target.value)} />
        </Field>
        {problem ? (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}

/* ----------------------------------------------- na tarefa: travada por… */

/** "travada por Paula": um selo curto para as linhas de tarefa. */
export function WaitingChip({ task }: { task: Task }): ReactNode {
  if (!task.waitingOn) return null;
  return (
    <span title={task.waitingOn.what ?? undefined} className="inline-flex shrink-0 items-center gap-1 rounded bg-kind-request/15 px-1.5 text-[0.6875rem] font-medium text-kind-request">
      <Lock aria-hidden className="size-3" />
      {f.banner.chip(task.waitingOn.who)}
    </span>
  );
}

/** "prazo sugerido": o prazo foi o Maestro que deu. */
export function GuessedDue({ task }: { task: Pick<Task, 'dueGuessed' | 'dueOn'> }): ReactNode {
  if (!task.dueGuessed || !task.dueOn) return null;
  return (
    <span title={f.guessedHint} className="inline-flex shrink-0 items-center rounded border border-dashed border-border-strong px-1.5 text-[0.6875rem] text-muted-foreground">
      {f.guessed}
    </span>
  );
}

/**
 * Na tarefa: quem ela espera (e o card de outro time, com o estado dele), com
 * "Copiar cobrança" e "Destravar"; sem espera, o botão para marcar uma.
 * `compact` é a Sala: só o que cabe no cartão da tarefa atual.
 */
export function WaitingPanel({ task, compact = false }: { task: Task; compact?: boolean }): ReactNode {
  const { api, open, now, notify } = useApp();
  if (task.stage === 'done') return null;
  const waiting = task.waitingOn;
  const b = f.banner;
  if (!waiting) {
    if (compact) return null;
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" icon={<Lock aria-hidden className="size-3.5" />} aria-label={f.dialog.openFor(task.title)} onClick={() => open({ kind: 'waiting-on', taskId: task.id })}>
          {f.dialog.open}
        </Button>
      </div>
    );
  }
  const card = waiting.card;
  const done = watchedCardDone(card);
  const days = calendarDaysBetween(new Date(waiting.since), now);
  return (
    <section
      aria-label={b.waiting(waiting.who, days)}
      data-testid="waiting-panel"
      className={cx('flex flex-col gap-2 rounded-lg border px-3.5 py-3', done ? 'border-success/50 bg-success/[0.07]' : 'border-kind-request/50 bg-kind-request/[0.07]')}
    >
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold">
        <Lock aria-hidden className={cx('size-4', done ? 'text-success' : 'text-kind-request')} />
        {b.waiting(waiting.who, days)}
        {waiting.nudgedAt ? <span className="text-caption font-normal text-muted-foreground">{f.reason.nudged(calendarDaysBetween(new Date(waiting.nudgedAt), now))}</span> : null}
      </p>
      {waiting.what ? <p className="text-sm">{waiting.what}</p> : null}
      {card ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <a href={card.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium hover:underline">
            {b.card(card.id, card.state, card.assignedTo)}
            <ExternalLink aria-hidden className="size-3.5" />
          </a>
          {compact ? null : <span className="text-caption text-muted-foreground">{card.title}</span>}
          <span className="text-caption text-muted-foreground">{b.checked(timeAgo(card.checkedAt, now))}</span>
        </p>
      ) : null}
      {card?.moved ? (
        <p className="flex flex-wrap items-center gap-2 rounded-md bg-background/70 px-2.5 py-1.5 text-sm" role="status">
          <ArrowRight aria-hidden className="size-4 text-warning" />
          {f.reason.cardMoved(card.id, card.moved.from, card.moved.to, done)}
          <Button size="sm" variant="ghost" onClick={() => void api.seenWaitingMove(task.id)} aria-label={f.seenFor(task.title)}>
            {f.seen}
          </Button>
        </p>
      ) : null}
      {card?.problem ? <p className="text-caption text-destructive">{b.problem(card.problem)}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" icon={<MessageSquareText aria-hidden className="size-3.5" />} aria-label={f.nudgeFor(waiting.who, task.title)} onClick={() => open({ kind: 'follow-up-message', taskId: task.id, message: 'nudge' })}>
          {f.nudge}
        </Button>
        <Button
          size="sm"
          variant={done ? 'primary' : 'ghost'}
          icon={<Unlock aria-hidden className="size-3.5" />}
          aria-label={f.unblockFor(task.title)}
          onClick={() => void api.clearWaitingOn(task.id).then(() => notify(f.unblocked))}
        >
          {f.unblock}
        </Button>
        {compact ? null : (
          <Button size="sm" variant="ghost" onClick={() => open({ kind: 'waiting-on', taskId: task.id })}>
            {t.common.edit}
          </Button>
        )}
      </div>
    </section>
  );
}
