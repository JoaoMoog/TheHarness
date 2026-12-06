import { ClipboardCheck, CircleCheck, Compass, LoaderCircle, Play, RefreshCw, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { FocusAnswer } from '@shared/contracts/desktop';
import type { Task } from '@shared/domain/model';
import { duration } from '@shared/presentation/format/duration';
import { firstStepText, whyText } from '@shared/presentation/format/next';
import { tasksCheckedOut } from '@shared/domain/delivery/branches';
import { freeMinutes } from '@shared/domain/calendar/calendar';
import { suggestNext } from '@shared/domain/tasks/next';
import { focusNoticeOf } from '@shared/domain/tasks/notice';
import { taskRoute } from '@shared/contracts/routes';
import { Button, Panel, Pill, cx } from '@/components/kit';
import { Today } from '@/components/day';
import { FocusToast } from '@/components/focus-toast';
import { useApp, useTalk } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { t } from '@/textos';

/**
 * A tarefa atual, sempre à vista: na barra do topo, no alto da Visão geral e
 * na própria tarefa. Sem nenhuma, a Visão geral diz por onde começar: uma
 * tarefa, o motivo e o primeiro passo. Nada é cronometrado: não há nada para
 * pausar, nem nada para clicar para continuar. O "onde parei" vem da Conversa;
 * nada aqui pergunta isso.
 */

/** A tarefa atual. */
export function useNow(): { task?: Task } {
  const { snapshot } = useApp();
  const task = snapshot.focus ? snapshot.tasks.find((candidate) => candidate.id === snapshot.focus?.taskId) : undefined;
  return task ? { task } : {};
}

/** Na barra do topo: a tarefa atual. */
export function NowBar({ compact }: { compact: boolean }): ReactNode {
  const { task } = useNow();
  if (!task) return null;
  return (
    // Da largura do que diz, até um limite: o título é o primeiro a ceder.
    <div className="flex min-w-[8rem] max-w-[26rem] shrink items-center gap-1 rounded-md border border-border bg-accent px-3 text-accent-foreground">
      <span aria-hidden className="size-2 shrink-0 rounded-full bg-success" />
      <a href={hrefFor(taskRoute(task))} className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-sm hover:underline">
        <span className="sr-only">{t.now.on}:</span>
        <span className={cx('min-w-[3rem] truncate font-medium', compact ? 'max-w-[8rem]' : 'max-w-[18rem]')}>{task.title}</span>
      </a>
    </div>
  );
}

/** "Fazer agora": esta tarefa vira a tarefa atual. */
export function FocusButton({ task, className }: { task: Task; className?: string }): ReactNode {
  const { api } = useApp();
  return (
    <Button className={className} icon={<Play aria-hidden className="size-4" />} aria-label={t.now.focusNamed(task.title)} onClick={() => void api.focusTask(task.id)}>
      {t.now.focus}
    </Button>
  );
}

/**
 * "Concluir". Uma tarefa cujo card muda de estado mostra antes para onde o card
 * vai ("Active" para "Resolved"), e conclui com o segundo clique.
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

/** Na tarefa: se ela é a tarefa atual, e o que está a caminho do card dela (ou o que o Azure recusou). */
export function FocusStrip({ task }: { task: Task }): ReactNode {
  const { snapshot } = useApp();
  const on = snapshot.focus?.taskId === task.id;
  const board = task.board;
  if (task.stage === 'done' && !board?.problem) return null;

  return (
    <section aria-label={t.now.title} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border bg-card px-5 py-3">
      {on ? (
        <Pill tone="ok" icon={<span aria-hidden className="size-2 rounded-full bg-success" />}>
          {t.now.isOn}
        </Pill>
      ) : null}
      {board?.move ? (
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
      {task.stage === 'done' || on ? null : (
        <div className="ml-auto flex flex-wrap gap-2">
          <FocusButton task={task} />
        </div>
      )}
    </section>
  );
}

/**
 * Onde não há janela de canto (o protótipo), o aviso sobre a tarefa atual
 * aparece no canto da página e faz o que a janela faz.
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
    if (given.kind === 'undo-move' && seed.kind === 'switched') {
      await api.undoCardMove(seed.taskId);
    } else if (given.kind === 'start' && state?.task) {
      await api.focusTask(state.task.id);
      setFocusNotice(null);
    } else if (given.kind === 'another') {
      const skip = seed.kind === 'suggest' ? [...seed.skip, ...(state?.task ? [state.task.id] : [])] : [seed.taskId];
      // Depois de uma reunião, a próxima sugestão continua dizendo isso, e cabe no tempo livre agora.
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

/** No alto da Visão geral: a tarefa atual, ou por onde começar. */
export function NowCard(): ReactNode {
  const { api, snapshot, features, now } = useApp();
  const { task } = useNow();
  const talk = useTalk();
  const [skip, setSkip] = useState<string[]>([]);
  /** Numa tarefa, "Por onde começo?" mostra uma sugestão no cartão; a tarefa só muda com "Começar". */
  const [choosing, setChoosing] = useState(false);
  const checkedOut = useMemo(() => tasksCheckedOut(snapshot.tasks, snapshot.repositories.map((repository) => repository.localBranch)), [snapshot.tasks, snapshot.repositories]);
  // Até a próxima reunião, quando o calendário é lido; até o fim do dia, quando não é.
  const free = freeMinutes(snapshot, now);
  const calendar = features.calendar && snapshot.meetings !== undefined;
  const asking = !task || choosing;
  // A tarefa atual não é uma sugestão: ela já é da pessoa.
  const passed = task ? [...skip, task.id] : skip;
  const suggestion = asking ? suggestNext(snapshot, now, { skip: passed, checkedOut, ...(free === undefined ? {} : { freeMinutes: free }) }) : null;
  const suggested = suggestion ? snapshot.tasks.find((candidate) => candidate.id === suggestion.taskId) : undefined;
  const titleId = useId();
  const choosingId = useId();

  const where = (Heading: 'h2' | 'h3', id?: string): ReactNode => (
    <div className="flex flex-col gap-3">
      <Heading id={id} className="font-heading text-base font-semibold">
        {t.now.suggestTitle}
      </Heading>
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
            <Button
              variant="primary"
              icon={<Play aria-hidden className="size-4" />}
              aria-label={t.now.startNamed(suggested.title)}
              onClick={() => {
                setChoosing(false);
                void api.focusTask(suggested.id);
              }}
            >
              {t.now.start}
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-muted-foreground">{t.now.nothing}</p>
      )}
    </div>
  );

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
            <p className="mt-1 text-sm">{task.stoppedAt ? t.now.whereStopped(task.stoppedAt.note) : <span className="text-muted-foreground">{t.now.noNote}</span>}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" icon={<Compass aria-hidden className="size-4" />} aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
              {t.now.suggestTitle}
            </Button>
            <Button icon={<ClipboardCheck aria-hidden className="size-4" />} onClick={talk}>
              {t.now.talk}
            </Button>
          </div>
        </div>
        {choosing ? (
          <section aria-labelledby={choosingId} className="border-t border-border px-5 py-4">
            {where('h3', choosingId)}
          </section>
        ) : null}
        <Today className="border-t border-border px-5 py-3" />
      </Panel>
    );
  }

  return (
    <Panel aria-labelledby={titleId}>
      <div className="flex flex-col gap-3 px-5 py-4">
        {where('h2', titleId)}
        {calendar ? <Today /> : free !== undefined ? <p className="text-caption text-muted-foreground">{t.now.leftToday(duration(free))}</p> : null}
      </div>
    </Panel>
  );
}
