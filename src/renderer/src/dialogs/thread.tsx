import { ArrowRight, Check, NotebookPen, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import { SWITCH_WHYS, TODAY_SIZE, laterNotes, rankToday, stepOf, suggestToday, todayPlan } from '@shared/domain/control/thread';
import type { SwitchWhy, TodaySuggestion } from '@shared/domain/control/thread';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, CancelButton, Field, Modal, TextArea, TextInput, closeDialogThen, cx } from '@/components/kit';
import { useApp, useStartTaskNow } from '@/lib/app';
import { t } from '@/textos';

/**
 * Os modais de "uma coisa por vez" (`domain/control/thread`): antes de trocar
 * de tarefa, as tarefas de hoje, o que ficou para depois e a volta depois de
 * um tempo longe. Todos curtos, por cima da Sala, sem tela nova.
 */

const f = t.foco;
const ref = (task: Pick<Task, 'cardId' | 'title'>): string => (task.cardId === undefined ? task.title : `#${task.cardId} ${task.title}`);

/* ------------------------------------------------------- antes de trocar */

export function SwitchThreadDialog({ from, to, start }: { from: string; to?: string; start?: boolean }): ReactNode {
  const { api, snapshot, close, notify, passSwitch } = useApp();
  const startNow = useStartTaskNow();
  const fromTask = snapshot.tasks.find((task) => task.id === from);
  const toTask = to ? snapshot.tasks.find((task) => task.id === to) : undefined;
  const [note, setNote] = useState(fromTask?.stoppedAt?.note ?? '');
  const [step, setStep] = useState(stepOf(snapshot, from)?.text ?? '');
  const [why, setWhy] = useState<SwitchWhy | null>(null);
  const [drafting, setDrafting] = useState(true);
  const [byAi, setByAi] = useState(false);
  const [busy, setBusy] = useState(false);
  const ids = { note: useId(), step: useId(), why: useId() };
  const body = useRef<HTMLDivElement | null>(null);

  // O rascunho: o que já estava guardado fica; o Copilot completa o que falta.
  useEffect(() => {
    let alive = true;
    void api
      .draftThread(from)
      .then((draft) => {
        if (!alive) return;
        setNote((current) => current || draft.note || '');
        setStep((current) => current || draft.step || '');
        setByAi(draft.by === 'ai');
      })
      .catch(() => undefined)
      .finally(() => alive && setDrafting(false));
    return () => {
      alive = false;
    };
  }, [api, from]);

  /** Depois de guardar (ou não), a troca segue como a pessoa pediu. */
  // O modal fecha e devolve o foco a quem o abriu; só então a troca segue (o próximo modal sabe para onde voltar).
  function proceed(): void {
    closeDialogThen(body.current, () => {
      if (!to) return;
      passSwitch(to);
      if (start) startNow({ id: to });
      else void api.focusTask(to);
    });
  }

  async function save(): Promise<void> {
    setBusy(true);
    try {
      await api.switchThread({ from, ...(to ? { to } : {}), ...(why ? { why } : {}), note, step });
      notify(toTask ? f.switch.savedSwitched(toTask.title) : f.switch.saved);
      proceed();
    } finally {
      setBusy(false);
    }
  }

  if (!fromTask) return null;
  return (
    <Modal
      title={to ? f.switch.title : f.switch.saveTitle}
      kind="card"
      onClose={close}
      footer={
        <>
          {to ? (
            <Button variant="ghost" onClick={proceed}>
              {f.switch.skip}
            </Button>
          ) : (
            <CancelButton />
          )}
          <Button variant="primary" busy={busy} disabled={busy} icon={to ? <ArrowRight aria-hidden className="size-4" /> : <Check aria-hidden className="size-4" />} onClick={() => void save()} data-testid="switch-thread-save">
            {to ? f.switch.confirm : f.switch.confirmSave}
          </Button>
        </>
      }
    >
      <div ref={body} className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{toTask ? f.switch.intro(fromTask, toTask) : f.switch.saveIntro(fromTask)}</p>
        {drafting ? (
          <p role="status" className="flex items-center gap-2 text-caption text-muted-foreground">
            <Sparkles aria-hidden className="size-3.5 animate-pulse motion-reduce:animate-none" />
            {f.switch.drafting}
          </p>
        ) : byAi ? (
          <p className="flex items-center gap-2 text-caption text-muted-foreground">
            <Sparkles aria-hidden className="size-3.5" />
            {f.switch.byAi}
          </p>
        ) : null}
        <Field label={f.switch.noteLabel} htmlFor={ids.note}>
          <TextArea id={ids.note} grow value={note} placeholder={f.switch.notePlaceholder} onChange={(event) => setNote(event.target.value)} className="min-h-16" />
        </Field>
        <Field label={f.switch.stepLabel} htmlFor={ids.step}>
          <TextInput id={ids.step} value={step} placeholder={f.switch.stepPlaceholder} onChange={(event) => setStep(event.target.value)} />
        </Field>
        {to ? (
          <fieldset className="flex flex-col gap-2">
            <legend id={ids.why} className="mb-1.5 text-sm font-medium">
              {f.switch.whyLabel}
            </legend>
            <div role="radiogroup" aria-labelledby={ids.why} className="flex flex-wrap gap-1.5">
              {SWITCH_WHYS.map((each) => (
                <button
                  key={each}
                  type="button"
                  role="radio"
                  aria-checked={why === each}
                  onClick={() => setWhy(why === each ? null : each)}
                  className={cx('min-h-9 cursor-pointer rounded-full border px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring', why === each ? 'border-primary bg-primary font-medium text-primary-foreground' : 'border-border hover:border-border-strong')}
                >
                  {f.switch.why[each]}
                </button>
              ))}
            </div>
            {why === 'priority' || why === 'urgent' || why === 'request' ? <p className="text-caption text-muted-foreground">{f.switch.keepsHint}</p> : null}
          </fieldset>
        ) : null}
        <p className="text-caption text-muted-foreground">{f.switch.codeStays}</p>
      </div>
    </Modal>
  );
}

/* --------------------------------------------------------------- hoje */

export function TodayDialog(): ReactNode {
  const { api, snapshot, now, close, notify } = useApp();
  const ranked = useMemo(() => rankToday(snapshot, now), [snapshot, now]);
  const [chosen, setChosen] = useState<string[]>(() => todayPlan(snapshot, now)?.taskIds ?? suggestToday(snapshot, now).taskIds);
  const [minimal, setMinimal] = useState<string | undefined>(() => todayPlan(snapshot, now)?.minimal ?? suggestToday(snapshot, now).minimal);
  const [all, setAll] = useState(false);
  const minimalName = useId();
  // Sem plano de hoje, o Copilot escolhe pelo que a pessoa está fazendo; ela só confere. Com plano, ele fica.
  const kept = todayPlan(snapshot, now);
  const [suggestion, setSuggestion] = useState<TodaySuggestion | null>(() => (kept ? { taskIds: kept.taskIds, why: kept.why ?? {}, ...(kept.headline ? { headline: kept.headline } : {}), by: 'rules' } : null));
  const [thinking, setThinking] = useState(!kept);
  const touched = useRef(false);
  useEffect(() => {
    if (kept) return;
    let alive = true;
    void api
      .suggestTodayPlan()
      .then((found) => {
        if (!alive) return;
        setSuggestion(found);
        // O que a pessoa já marcou enquanto a IA pensava fica.
        if (touched.current || found.taskIds.length === 0) return;
        setChosen(found.taskIds);
        setMinimal(found.minimal);
      })
      .catch(() => undefined)
      .finally(() => alive && setThinking(false));
    return () => {
      alive = false;
    };
    // Uma vez, ao abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const why = suggestion?.why ?? {};
  // As escolhidas primeiro, depois as que o Maestro sugere; o resto atrás de "Ver as outras".
  const shownFirst = 6;
  const ordered = [...ranked.filter(({ task }) => chosen.includes(task.id)), ...ranked.filter(({ task }) => !chosen.includes(task.id))];
  const shown = all ? ordered : ordered.slice(0, Math.max(shownFirst, chosen.length));
  const full = chosen.length >= TODAY_SIZE;

  function toggle(taskId: string): void {
    touched.current = true;
    if (chosen.includes(taskId)) {
      const next = chosen.filter((id) => id !== taskId);
      setChosen(next);
      if (minimal === taskId) setMinimal(next[0]);
      return;
    }
    if (full) return;
    setChosen([...chosen, taskId]);
    if (!minimal) setMinimal(taskId);
  }

  return (
    <Modal
      title={f.today.title}
      kind="card"
      width="lg"
      onClose={close}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              void api.skipToday();
              close();
            }}
          >
            {f.today.skip}
          </Button>
          <Button
            variant="primary"
            disabled={chosen.length === 0}
            data-testid="today-save"
            onClick={() =>
              void api.chooseToday(chosen, minimal, { why, ...(suggestion?.headline ? { headline: suggestion.headline } : {}) }).then(() => {
                notify(f.today.saved);
                close();
              })
            }
          >
            {f.today.confirm}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {thinking ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Sparkles aria-hidden className="size-3.5 animate-pulse motion-reduce:animate-none" />
            {f.today.thinking}
          </p>
        ) : suggestion?.by === 'ai' ? (
          <>
            {suggestion.headline ? <p className="font-medium">{suggestion.headline}</p> : null}
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <Sparkles aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              {f.today.introAi}
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{f.today.intro}</p>
        )}
        <p role="status" className="text-caption font-medium text-muted-foreground">
          {f.today.count(chosen.length, TODAY_SIZE)}
          {full ? ` · ${f.today.full}` : ''}
        </p>
        <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
          {shown.map(({ task, reason }) => {
            const on = chosen.includes(task.id);
            return (
              <li key={task.id} className={cx('flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2', on && 'bg-accent/50')}>
                <label className={cx('flex min-h-9 min-w-0 flex-1 basis-64 cursor-pointer items-center gap-3', !on && full && 'cursor-not-allowed opacity-60')}>
                  <input type="checkbox" checked={on} disabled={!on && full} onChange={() => toggle(task.id)} className="size-4 shrink-0 accent-primary" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{ref(task)}</span>
                    <span className="text-caption text-muted-foreground">{why[task.id] ?? f.today.reason[reason]}</span>
                  </span>
                </label>
                {on ? (
                  <label className="flex items-center gap-1.5 text-caption text-muted-foreground" title={f.today.minimalHint}>
                    <input type="radio" name={minimalName} checked={minimal === task.id} onChange={() => setMinimal(task.id)} className="size-3.5 accent-primary" />
                    {f.today.minimalLabel}
                  </label>
                ) : null}
              </li>
            );
          })}
        </ul>
        {ordered.length > shown.length || all ? (
          <Button size="sm" variant="ghost" className="self-start" onClick={() => setAll(!all)}>
            {all ? f.today.showLess : f.today.showAll(ordered.length - shown.length)}
          </Button>
        ) : null}
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------- para depois */

export function LaterDialog(): ReactNode {
  const { api, snapshot, now, close, open } = useApp();
  const notes = laterNotes(snapshot);
  return (
    <Modal title={f.later.title} kind="request" onClose={close} footer={<CancelButton />}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">{notes.length === 0 ? f.later.empty : f.later.intro}</p>
        {notes.length > 0 ? (
          <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
            {notes.map((note) => {
              const task = note.taskId ? snapshot.tasks.find((each) => each.id === note.taskId) : undefined;
              return (
                <li key={note.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2">
                  <span className="min-w-0 flex-1 basis-56">
                    <span className="block text-sm">{note.text}</span>
                    <span className="text-caption text-muted-foreground">
                      {timeAgo(note.at, now)}
                      {task ? ` · ${f.later.fromTask(task.title)}` : ''}
                    </span>
                  </span>
                  <span className="flex items-center gap-1">
                    <Button size="sm" icon={<NotebookPen aria-hidden className="size-3.5" />} onClick={() => open({ kind: 'capture', pasted: note.text })}>
                      {f.later.toRequest}
                    </Button>
                    <Button size="sm" variant="ghost" icon={<Trash2 aria-hidden className="size-3.5" />} aria-label={f.later.dropFor(note.text)} onClick={() => void api.dropLater(note.id)}>
                      {f.later.drop}
                    </Button>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------ de volta */

export function ResumeThreadDialog({ away, since }: { away: number; since: string }): ReactNode {
  const { snapshot, close, open } = useApp();
  const task = snapshot.focus ? snapshot.tasks.find((each) => each.id === snapshot.focus?.taskId) : undefined;
  if (!task) return null;
  const step = stepOf(snapshot, task.id);
  const changed = task.history.filter((entry) => entry.at > since).slice(0, 3);
  return (
    <Modal
      title={f.resume.title}
      kind="card"
      onClose={close}
      footer={
        <>
          <Button variant="ghost" onClick={() => open({ kind: 'today' })}>
            {f.resume.other}
          </Button>
          <Button variant="primary" onClick={close} data-testid="resume-continue">
            {f.resume.keepGoing}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{f.resume.away(away)}</p>
        <p className="font-heading text-base font-semibold">{ref(task)}</p>
        <dl className="flex flex-col gap-3 text-sm">
          <div>
            <dt className="text-caption font-medium text-muted-foreground">{f.resume.stopped}</dt>
            <dd>{task.stoppedAt?.note ?? <span className="text-muted-foreground">{f.resume.noStopped}</span>}</dd>
          </div>
          <div>
            <dt className="text-caption font-medium text-muted-foreground">{f.resume.step}</dt>
            <dd className={cx(step && 'rounded-md bg-accent px-3 py-2 font-medium')}>{step?.text ?? <span className="text-muted-foreground">{f.resume.noStep}</span>}</dd>
          </div>
          <div>
            <dt className="text-caption font-medium text-muted-foreground">{f.resume.changed}</dt>
            <dd>
              {changed.length === 0 ? (
                <span className="text-muted-foreground">{f.resume.nothingChanged}</span>
              ) : (
                <ul className="list-disc pl-5">
                  {changed.map((entry) => (
                    <li key={`${entry.at}-${entry.text}`}>{entry.text}</li>
                  ))}
                </ul>
              )}
            </dd>
          </div>
        </dl>
      </div>
    </Modal>
  );
}
