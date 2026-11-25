import { CircleCheck, CirclePause, CirclePlay, LoaderCircle, Play, RefreshCw, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { FocusAnswer } from '@shared/desktop';
import type { Task } from '@shared/domain';
import { duration } from '@shared/format/duration';
import { firstStepText, whyText } from '@shared/format/next';
import { tasksCheckedOut } from '@shared/rules/branches';
import { freeMinutes } from '@shared/rules/calendar';
import { suggestNext } from '@shared/rules/next';
import { focusNoticeOf } from '@shared/rules/notice';
import { timeSpent } from '@shared/rules/time-spent';
import { taskRoute } from '@shared/routes';
import { Button, Modal, Panel, Pill, TextArea, cx } from '@/components/kit';
import { Tooltip } from '@/components/ui/tooltip';
import { Today } from '@/components/day';
import { FocusToast } from '@/components/focus-toast';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * The task the person is on, always in sight: in the top bar, at the top of
 * the overview and on the task itself. With none, the overview says where to
 * start: one task, why, and the first step.
 */

/** The task the person is on, the one they paused, and the time on the first. */
export function useNow(): { task?: Task; paused?: Task; today: number; total: number } {
  const { snapshot, now } = useApp();
  const task = snapshot.focus ? snapshot.tasks.find((candidate) => candidate.id === snapshot.focus?.taskId) : undefined;
  const paused = snapshot.paused ? snapshot.tasks.find((candidate) => candidate.id === snapshot.paused?.taskId) : undefined;
  const spent = task ? timeSpent(task, snapshot.focus, now) : { today: 0, total: 0 };
  return { ...(task ? { task } : {}), ...(paused ? { paused } : {}), ...spent };
}

/** "Pausar": the time stops, and one line says where the person stopped. Enter keeps it. */
export function PauseDialog({ task, onClose }: { task: Task; onClose: () => void }): ReactNode {
  const { api, notify } = useApp();
  const [note, setNote] = useState(task.stoppedAt?.note ?? '');
  const fieldId = useId();

  async function pause(event?: FormEvent<HTMLFormElement>, withNote = true): Promise<void> {
    event?.preventDefault();
    await api.pauseFocus({ why: 'click', ...(withNote && note.trim() ? { note: note.trim() } : {}) });
    notify(t.now.pausedToast);
    onClose();
  }

  return (
    <Modal
      title={t.now.pauseNamed(task.title)}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={() => void pause(undefined, false)}>
            {t.now.pauseWithoutNote}
          </Button>
          <Button variant="primary" type="submit" form="pause-form">
            {t.now.pause}
          </Button>
        </>
      }
    >
      <form id="pause-form" onSubmit={(event) => void pause(event)} className="flex flex-col gap-2">
        <label htmlFor={fieldId} className="font-medium">
          {t.now.stoppedLabel}
        </label>
        <TextArea
          id={fieldId}
          data-autofocus
          grow
          placeholder={t.now.stoppedPlaceholder}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }}
        />
        <p className="text-caption text-muted-foreground">{t.focusNotice.keys}</p>
      </form>
    </Modal>
  );
}

/** In the top bar: the task the person is on and its time today, or the one paused. */
export function NowBar({ compact }: { compact: boolean }): ReactNode {
  const { api } = useApp();
  const { task, paused, today } = useNow();
  const [pausing, setPausing] = useState(false);

  if (task) {
    return (
      // As wide as what it says, up to a point. The title gives way first; the time shows only on a screen
      // wide enough for both (everything else in the top bar has a set width, so the screen's width says).
      <div className="flex min-w-[8rem] max-w-[26rem] shrink items-center gap-1 rounded-md border border-border bg-accent pr-1 pl-3 text-accent-foreground">
        <span aria-hidden className="size-2 shrink-0 animate-pulse rounded-full bg-success motion-reduce:animate-none" />
        <a href={hrefFor(taskRoute(task))} className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-sm hover:underline">
          <span className="sr-only">{t.now.on}:</span>
          <span className={cx('min-w-[3rem] truncate font-medium', compact ? 'max-w-[8rem]' : 'max-w-[18rem]')}>{task.title}</span>
          {today >= 1 ? <span className="hidden shrink-0 text-muted-foreground tabular-nums xl:inline">· {duration(today)}</span> : null}
        </a>
        <Tooltip label={t.now.pauseNamed(task.title)}>
          <Button size="sm" variant="ghost" className="w-8 px-0" icon={<CirclePause aria-hidden className="size-4" />} aria-label={t.now.pauseNamed(task.title)} onClick={() => setPausing(true)} />
        </Tooltip>
        {pausing ? <PauseDialog task={task} onClose={() => setPausing(false)} /> : null}
      </div>
    );
  }
  if (paused) {
    return (
      <div className="flex min-w-0 items-center gap-1 rounded-md border border-border bg-muted pr-1 pl-3 text-sm">
        <span className="font-semibold">{t.now.paused}:</span>
        <span className={cx('truncate', compact ? 'max-w-[8rem]' : 'max-w-[14rem]')}>{paused.title}</span>
        <Button size="sm" variant="ghost" icon={<CirclePlay aria-hidden className="size-4" />} aria-label={t.now.resumeNamed(paused.title)} onClick={() => void api.resumeFocus()}>
          {compact ? null : t.now.resume}
        </Button>
      </div>
    );
  }
  return null;
}

/** "Fazer agora": this task becomes the one the person is on. */
export function FocusButton({ task, className }: { task: Task; className?: string }): ReactNode {
  const { api } = useApp();
  return (
    <Button className={className} icon={<Play aria-hidden className="size-4" />} aria-label={t.now.focusNamed(task.title)} onClick={() => void api.focusTask(task.id)}>
      {t.now.focus}
    </Button>
  );
}

/**
 * "Concluir". A task whose card moves shows first where the card goes
 * ("Active" to "Resolved"), and concludes with the second click.
 */
export function ConcludeButton({ task, className, size, onDone }: { task: Task; className?: string; size?: 'sm'; onDone?: () => void }): ReactNode {
  const { api, features, notify } = useApp();
  const [asking, setAsking] = useState<{ from: string; to: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function conclude(): Promise<void> {
    setBusy(true);
    try {
      await api.concludeTask(task.id);
      setAsking(null);
      onDone?.();
    } catch {
      notify(t.conclude.failed);
    } finally {
      setBusy(false);
    }
  }

  async function start(): Promise<void> {
    if (!task.card || !features.cardsMove) return conclude();
    setBusy(true);
    try {
      const preview = await api.previewConclude(task.id);
      if (preview) setAsking(preview);
      else await api.concludeTask(task.id).then(() => onDone?.());
    } catch {
      notify(t.conclude.failed);
    } finally {
      setBusy(false);
    }
  }

  if (asking && task.cardId !== undefined) {
    return (
      <div role="group" aria-label={t.conclude.named(task.title)} className={cx('flex flex-col gap-2 rounded-md border border-border bg-muted px-3 py-2.5', className)}>
        <p className="text-sm">{t.conclude.preview(task.cardId, asking.from, asking.to)}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>
            {t.conclude.cancel}
          </Button>
          <Button size="sm" variant="primary" busy={busy} onClick={() => void conclude()}>
            {t.conclude.confirm}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <Button size={size} className={className} busy={busy} icon={<CircleCheck aria-hidden className="size-4" />} aria-label={t.conclude.named(task.title)} onClick={() => void start()}>
      {t.conclude.button}
    </Button>
  );
}

/** On the task: whether the person is on it, its time, and what reached its card (or what Azure refused). */
export function FocusStrip({ task }: { task: Task }): ReactNode {
  const { snapshot, now } = useApp();
  const [pausing, setPausing] = useState(false);
  const on = snapshot.focus?.taskId === task.id;
  const spent = timeSpent(task, snapshot.focus, now);
  const board = task.board;
  if (task.stage === 'done' && !board?.problem) return null;

  return (
    <section aria-label={t.now.title} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border bg-card px-5 py-3">
      {on ? (
        <Pill tone="ok" icon={<span aria-hidden className="size-2 rounded-full bg-success" />}>
          {t.now.isOn}
        </Pill>
      ) : null}
      {spent.total >= 1 ? (
        <span className="text-sm text-muted-foreground tabular-nums">{spent.today >= 1 ? t.now.time(duration(spent.today), duration(spent.total)) : t.now.total(duration(spent.total))}</span>
      ) : null}
      {board?.hours?.logged ? <span className="text-sm text-muted-foreground tabular-nums">{t.now.logged(duration(board.hours.logged))}</span> : null}
      {board?.hoursField === 'no' && snapshot.settings.cardHours ? <span className="text-sm text-muted-foreground">{t.now.noHoursField}</span> : null}
      {board?.move || board?.hours?.sending ? (
        <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground" aria-live="polite">
          <LoaderCircle aria-hidden className="size-4 animate-spin" />
          {t.now.writing}
        </span>
      ) : null}
      {board?.problem ? (
        <p role="alert" className="flex basis-full items-start gap-2 rounded-md bg-warning-soft px-3 py-2 text-sm">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
          {t.now.refused[board.problem.what](board.problem.said)}
        </p>
      ) : null}
      {task.stage === 'done' ? null : (
        <div className="ml-auto flex flex-wrap gap-2">
          {on ? (
            <Button icon={<CirclePause aria-hidden className="size-4" />} onClick={() => setPausing(true)}>
              {t.now.pause}
            </Button>
          ) : (
            <FocusButton task={task} />
          )}
        </div>
      )}
      {pausing ? <PauseDialog task={task} onClose={() => setPausing(false)} /> : null}
    </section>
  );
}

/**
 * Where there is no corner window (the prototype), the notice about the task
 * the person is on shows in the corner of the page, and does what the window does.
 */
export function FocusNoticeInPage(): ReactNode {
  const { api, snapshot, now, focusNotice, setFocusNotice } = useApp();
  const state = focusNotice ? focusNoticeOf(snapshot, focusNotice, now) : null;
  const id = state?.id;
  useEffect(() => {
    if (id === undefined) return;
    const timer = setTimeout(() => setFocusNotice(null), 25_000);
    return () => clearTimeout(timer);
  }, [id, setFocusNotice]);
  if (!focusNotice || !state) return null;

  async function answer(given: FocusAnswer): Promise<void> {
    const seed = focusNotice;
    if (!seed) return;
    if (given.kind === 'stopped') {
      const taskId = seed.kind === 'switched' ? seed.leftId : seed.kind === 'suggest' ? undefined : seed.taskId;
      if (taskId && given.note.trim()) await api.saveStoppedNote(taskId, given.note.trim());
      setFocusNotice(null);
    } else if (given.kind === 'undo-move' && seed.kind === 'switched') {
      await api.undoCardMove(seed.taskId);
    } else if (given.kind === 'resume') {
      await api.resumeFocus();
      setFocusNotice(null);
    } else if (given.kind === 'start' && state?.task) {
      await api.focusTask(state.task.id);
      setFocusNotice(null);
    } else if (given.kind === 'another') {
      const skip = seed.kind === 'suggest' ? [...seed.skip, ...(state?.task ? [state.task.id] : [])] : [seed.taskId];
      // After a meeting, the next suggestion still says so, and fits the time free now.
      const after = (seed.kind === 'back' || seed.kind === 'suggest') && seed.afterMeeting ? { afterMeeting: true, ...(seed.held ? { held: seed.held } : {}) } : {};
      const free = freeMinutes(snapshot, now);
      setFocusNotice({ kind: 'suggest', skip, ...(free === undefined ? {} : { freeMinutes: free }), ...after });
    }
  }

  return (
    <div className="pointer-events-auto">
      <FocusToast
        key={state.id}
        state={state}
        onAnswer={(given) => void answer(given)}
        onOpenTask={() => {
          const task = state.task && snapshot.tasks.find((candidate) => candidate.id === state.task?.id);
          if (task) window.location.hash = hrefFor(taskRoute(task));
          setFocusNotice(null);
        }}
        onClose={() => setFocusNotice(null)}
      />
    </div>
  );
}

/** At the top of the overview: the task the person is on, or where to start. */
export function NowCard(): ReactNode {
  const { api, snapshot, features, now } = useApp();
  const { task, paused, today, total } = useNow();
  const [skip, setSkip] = useState<string[]>([]);
  const [pausing, setPausing] = useState(false);
  const checkedOut = useMemo(() => tasksCheckedOut(snapshot.tasks, snapshot.repositories.map((repository) => repository.localBranch)), [snapshot.tasks, snapshot.repositories]);
  // Until the next meeting, when the calendar is read; until the end of the day, when it is not.
  const free = freeMinutes(snapshot, now);
  const calendar = features.calendar && snapshot.meetings !== undefined;
  // The task paused has its own "Voltar": the suggestion is something else.
  const passed = paused ? [...skip, paused.id] : skip;
  const suggestion = task ? null : suggestNext(snapshot, now, { skip: passed, checkedOut, ...(free === undefined ? {} : { freeMinutes: free }) });
  const suggested = suggestion ? snapshot.tasks.find((candidate) => candidate.id === suggestion.taskId) : undefined;
  const titleId = useId();

  if (task) {
    return (
      <Panel aria-labelledby={titleId} className="border-primary/40">
        <div className="flex flex-wrap items-start gap-x-6 gap-y-3 px-5 py-4">
          <div className="min-w-0 flex-1 basis-72">
            <h2 id={titleId} className="flex items-center gap-2 text-sm font-semibold text-primary">
              <span aria-hidden className="size-2 rounded-full bg-success" />
              {t.now.title}
            </h2>
            <a href={hrefFor(taskRoute(task))} className="mt-1 block font-heading text-lg font-semibold hover:underline">
              {task.title}
            </a>
            <p className="text-sm text-muted-foreground tabular-nums">{t.now.time(duration(today), duration(total))}</p>
            <p className="mt-2 text-sm">{task.stoppedAt ? t.now.whereStopped(task.stoppedAt.note) : <span className="text-muted-foreground">{t.now.noNote}</span>}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button icon={<CirclePause aria-hidden className="size-4" />} onClick={() => setPausing(true)}>
              {t.now.pause}
            </Button>
          </div>
        </div>
        <Today className="border-t border-border px-5 py-3" />
        {pausing ? <PauseDialog task={task} onClose={() => setPausing(false)} /> : null}
      </Panel>
    );
  }

  return (
    <Panel aria-labelledby={titleId}>
      <div className="flex flex-col gap-3 px-5 py-4">
        {paused ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md bg-muted px-3.5 py-2.5">
            <p className="min-w-0 flex-1 text-sm">
              {t.now.pausedLine(paused.title)} {paused.stoppedAt ? <span className="text-muted-foreground">{t.now.whereStopped(paused.stoppedAt.note)}</span> : null}
            </p>
            <Button size="sm" icon={<CirclePlay aria-hidden className="size-4" />} onClick={() => void api.resumeFocus()}>
              {t.now.resumeNamed(paused.title)}
            </Button>
          </div>
        ) : null}
        <h2 id={titleId} className="font-heading text-base font-semibold">
          {t.now.suggestTitle}
        </h2>
        {suggestion && suggested ? (
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
            <div className="min-w-0 flex-1 basis-72" aria-live="polite">
              <a href={hrefFor(taskRoute(suggested))} className="font-heading text-lg font-semibold hover:underline">
                {suggested.title}
              </a>
              <p className="text-sm">{whyText(suggestion.reasons, now)}</p>
              {suggestion.firstStep ? <p className="mt-1 text-sm text-muted-foreground">{firstStepText(suggestion.firstStep)}</p> : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" icon={<RefreshCw aria-hidden className="size-4" />} onClick={() => setSkip([...skip, suggestion.taskId])}>
                {t.now.another}
              </Button>
              <Button variant="primary" icon={<Play aria-hidden className="size-4" />} aria-label={t.now.startNamed(suggested.title)} onClick={() => void api.focusTask(suggested.id)}>
                {t.now.start}
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-muted-foreground">{t.now.nothing}</p>
        )}
        {calendar ? <Today /> : free !== undefined ? <p className="text-caption text-muted-foreground">{t.now.leftToday(duration(free))}</p> : null}
      </div>
    </Panel>
  );
}
