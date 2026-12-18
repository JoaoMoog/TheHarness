import { ArrowLeft, CalendarClock, Check, CircleCheck, ListTodo, NotebookPen, Siren, Sparkles, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Task } from '@shared/domain/model';
import {
  AWAY_MINUTES,
  MEETING_HEADS_UP_MINUTES,
  doneToday,
  laterNotes,
  minutesOnTask,
  oneThingOn,
  orderChange,
  parkedNow,
  shouldAskStill,
  shouldAskToday,
  stepOf,
  todayList,
} from '@shared/domain/control/thread';
import { freeNow, nextMeeting } from '@shared/domain/calendar/calendar';
import { incidentGroups } from '@shared/domain/delivery/incident';
import { clock } from '@shared/presentation/format/dates';
import { subjectOf } from '@shared/presentation/format/calendar';
import { minutesWord } from '@shared/presentation/textos-foco';
import { Button, TextInput, cx } from '@/components/kit';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useApp, useStartTask } from '@/lib/app';
import { readRemembered, useRemembered, writeRemembered } from '@/lib/remembered';
import { focusModeOn } from '@shared/domain/control/focus-mode';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * "Uma coisa por vez" na tela (`domain/control/thread`): o próximo passo, o
 * tempo que sobra, a pergunta do hiperfoco, o aviso antes da reunião e o
 * "Anotar para depois" no cartão da tarefa atual; e, na Sala, as tarefas de
 * hoje, a que ficou para voltar, a ordem que mudou e o "Feito hoje".
 */

const f = t.foco;
const ref = (task: Pick<Task, 'cardId' | 'title'>): string => (task.cardId === undefined ? task.title : `#${task.cardId} ${task.title}`);

/** "Uma coisa por vez" está ligado (o padrão). */
export function useOneThing(): boolean {
  return oneThingOn(useApp().snapshot.settings);
}

/* ------------------------------------------------------- próximo passo */

export function NextStepBox({ task }: { task: Task }): ReactNode {
  const { api, snapshot, features, notify } = useApp();
  const step = stepOf(snapshot, task.id);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(step?.text ?? '');
  const [busy, setBusy] = useState<'suggest' | 'done' | null>(null);
  const id = useId();

  async function suggest(): Promise<void> {
    setBusy('suggest');
    try {
      const said = await api.suggestNextStep(task.id);
      if (!said) {
        notify(f.step.noAi);
        setText('');
        setEditing(true);
      }
    } finally {
      setBusy(null);
    }
  }

  async function finish(): Promise<void> {
    setBusy('done');
    try {
      const next = await api.finishNextStep(task.id);
      notify(next ? f.step.doneNext(next) : f.step.doneOk);
    } finally {
      setBusy(null);
    }
  }

  function save(event: FormEvent): void {
    event.preventDefault();
    void api.setNextStep(task.id, text).then(() => setEditing(false));
  }

  if (editing) {
    return (
      <form onSubmit={save} className="flex flex-wrap items-end gap-2" data-next-small-step>
        <label htmlFor={id} className="w-full text-caption font-medium">
          {f.step.label}
        </label>
        <TextInput id={id} autoFocus value={text} placeholder={f.step.placeholder} onChange={(event) => setText(event.target.value)} className="min-w-0 flex-1 basis-56" />
        <span className="flex gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
            {t.common.cancel}
          </Button>
          <Button size="sm" variant="primary" type="submit">
            {f.step.save}
          </Button>
        </span>
      </form>
    );
  }

  return (
    <div data-next-small-step className={cx('flex flex-col gap-2 rounded-md px-3 py-2.5', step ? 'bg-primary/10 ring-1 ring-primary/30' : 'border border-dashed border-border')}>
      <p className="flex flex-wrap items-baseline gap-x-2 text-caption text-muted-foreground">
        <span className="font-semibold text-foreground">{f.step.label}</span>
        {step?.by === 'ai' ? (
          <span className="inline-flex items-center gap-1">
            <Sparkles aria-hidden className="size-3" />
            {f.step.byAi}
          </span>
        ) : null}
      </p>
      {step ? <p className="text-[0.9375rem] font-medium">{step.text}</p> : <p className="text-sm text-muted-foreground">{f.step.none}</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        {step ? (
          <Button size="sm" variant="primary" busy={busy === 'done'} disabled={busy !== null} icon={<Check aria-hidden className="size-3.5" />} onClick={() => void finish()}>
            {f.step.done}
          </Button>
        ) : features.ai ? (
          <Button size="sm" variant="primary" busy={busy === 'suggest'} disabled={busy !== null} title={f.step.suggestHint} icon={<Sparkles aria-hidden className="size-3.5" />} onClick={() => void suggest()}>
            {busy === 'suggest' ? f.step.suggesting : f.step.suggest}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setText(step?.text ?? '');
            setEditing(true);
          }}
        >
          {step ? f.step.edit : f.step.write}
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ tempo */

/** Quanto sobra até a próxima reunião, o fim do bloco de foco ou o fim do dia: uma barra que esvazia, sem relógio piscando. */
export function TimeBar(): ReactNode {
  const { snapshot, now } = useApp();
  const free = freeNow(snapshot.meetings?.items ?? [], now, snapshot.settings.workday);
  if (!free) return null;
  const focusUntil = focusModeOn(snapshot, now) && snapshot.focusMode ? new Date(snapshot.focusMode.until) : undefined;
  const byFocus = focusUntil !== undefined && focusUntil.getTime() < free.until.getTime();
  const minutes = byFocus ? Math.max(0, Math.round((focusUntil.getTime() - now.getTime()) / 60_000)) : free.minutes;
  const left = minutesWord(minutes);
  const label = byFocus ? f.time.untilFocus(left) : free.meeting ? f.time.untilMeeting(left, clock(free.until), subjectOf(free.meeting)) : f.time.untilEnd(left);
  // Duas horas enchem a barra: mais que isso, ela fica cheia (o que importa é ver quando começa a acabar).
  const share = Math.min(100, Math.round((minutes / 120) * 100));
  return (
    <div data-time-bar className="flex flex-col gap-1">
      <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={cx('h-full rounded-full transition-[width] duration-700 motion-reduce:transition-none', minutes <= 15 ? 'bg-warning' : 'bg-primary/70')} style={{ width: `${share}%` }} />
      </div>
      <p className="flex items-center gap-1.5 text-caption text-muted-foreground">
        <CalendarClock aria-hidden className="size-3.5 shrink-0" />
        <span className="min-w-0 truncate">{label}</span>
      </p>
    </div>
  );
}

/** "Ainda é a mais importante?", depois de 90 minutos seguidos na mesma tarefa. */
export function StillAsk({ task }: { task: Task }): ReactNode {
  const { api, snapshot, now, open, notify } = useApp();
  if (!shouldAskStill(snapshot, now)) return null;
  return (
    <div role="status" data-still-ask className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md bg-accent/60 px-3 py-2 text-sm">
      <span className="min-w-0 flex-1 basis-56">{f.time.still(task.title, minutesWord(minutesOnTask(snapshot, now)))}</span>
      <span className="flex gap-1.5">
        <Button size="sm" onClick={() => void api.stillOnTask(task.id).then(() => notify(f.time.stillOk))}>
          {f.time.stillYes}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => open({ kind: 'today' })}>
          {f.time.stillChange}
        </Button>
      </span>
    </div>
  );
}

/** Dez minutos antes de uma reunião: guardar onde parou. */
export function MeetingSoon({ task }: { task: Task }): ReactNode {
  const { snapshot, now, open } = useApp();
  const meeting = snapshot.meetings ? nextMeeting(snapshot.meetings.items, now) : undefined;
  if (!meeting) return null;
  const minutes = (Date.parse(meeting.start) - now.getTime()) / 60_000;
  if (minutes > MEETING_HEADS_UP_MINUTES || minutes < 0) return null;
  return (
    <div role="status" data-meeting-soon className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md bg-warning-soft px-3 py-2 text-sm">
      <span className="min-w-0 flex-1 basis-56">{f.meeting.soon(clock(new Date(meeting.start)), subjectOf(meeting))}</span>
      <Button size="sm" onClick={() => open({ kind: 'switch-thread', from: task.id })}>
        {f.meeting.save}
      </Button>
    </div>
  );
}

/** "Anotar para depois": uma linha, sem sair da tarefa. */
export function LaterButton({ task }: { task?: Task }): ReactNode {
  const { api, notify } = useApp();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const id = useId();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" icon={<NotebookPen aria-hidden className="size-3.5" />}>
          {f.later.button}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(22rem,calc(100vw-1.5rem))] p-3" aria-label={f.later.button}>
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!text.trim()) return;
            void api.addLater(text, task?.id).then(() => {
              notify(f.later.saved);
              setText('');
              setOpen(false);
            });
          }}
        >
          <label htmlFor={id} className="text-caption font-medium">
            {f.later.label}
          </label>
          <TextInput id={id} autoFocus value={text} placeholder={f.later.placeholder} onChange={(event) => setText(event.target.value)} />
          <Button size="sm" variant="primary" type="submit" disabled={!text.trim()} className="self-end">
            {f.later.save}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

/* --------------------------------------------------------- linhas da Sala */

/** Uma linha calma da Sala: um ícone, o que é e um ou dois botões. */
function QuietLine({ icon, children, actions, tone = 'plain', ...rest }: { icon: ReactNode; children: ReactNode; actions?: ReactNode; tone?: 'plain' | 'accent' | 'danger' } & Record<`data-${string}`, unknown>): ReactNode {
  return (
    <div
      {...rest}
      className={cx(
        'flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border px-4 py-2 text-sm',
        tone === 'accent' ? 'border-primary/40 bg-accent/40' : tone === 'danger' ? 'border-destructive/40 bg-destructive-soft/40' : 'border-border bg-card',
      )}
    >
      <span className="shrink-0 text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1 basis-56">{children}</span>
      {actions ? <span className="flex flex-wrap gap-1.5">{actions}</span> : null}
    </div>
  );
}

/** "Você deixou X para atender Y · Voltar". Uma linha, a mais nova. */
export function ParkedLine(): ReactNode {
  const { api, snapshot, notify } = useApp();
  const start = useGoTo();
  const parked = parkedNow(snapshot)[0];
  if (!parked) return null;
  const { task, forTask, forDone } = parked;
  return (
    <QuietLine
      data-parked-line
      icon={<Undo2 aria-hidden className="size-4" />}
      tone={forDone ? 'accent' : 'plain'}
      actions={
        <>
          <Button size="sm" variant={forDone ? 'primary' : undefined} aria-label={f.parked.backFor(task.title)} onClick={() => void api.unparkTask(task.id).then(() => start(task))}>
            {f.parked.back}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void api.unparkTask(task.id).then(() => notify(f.parked.dropped))}>
            {f.parked.drop}
          </Button>
        </>
      }
    >
      {forDone ? f.parked.done(task, forTask) : f.parked.line(task, forTask)}
    </QuietLine>
  );
}

/** "A ordem mudou": a lista de hoje só muda se a pessoa aceitar. */
export function OrderChangeLine(): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const change = orderChange(snapshot, now);
  if (!change) return null;
  return (
    <QuietLine
      data-order-change
      icon={<ListTodo aria-hidden className="size-4" />}
      tone="accent"
      actions={
        <>
          <Button size="sm" onClick={() => void api.acceptOrderChange(change.task.id).then(() => notify(f.today.orderAccepted))}>
            {f.today.orderAccept}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void api.keepOrder(change.task.id).then(() => notify(f.today.orderKept))}>
            {f.today.orderKeep}
          </Button>
        </>
      }
    >
      {f.today.order(change.task, f.today.reason[change.reason])}
    </QuietLine>
  );
}

/** "Feito hoje": o que a pessoa fez, sem pedir nada. Fechado, uma linha. */
export function DoneTodayLine(): ReactNode {
  const { snapshot, now } = useApp();
  const [open, setOpen] = useState(false);
  const done = doneToday(snapshot, now);
  const count = done.steps.length + done.tasks.length;
  if (count === 0) return null;
  return (
    <div data-done-today className="flex flex-col gap-1.5 rounded-lg border border-border bg-card px-4 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <CircleCheck aria-hidden className="size-4 shrink-0 text-success" />
        <span className="min-w-0 flex-1">{f.done.line(count)}</span>
        <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? f.done.hide : f.done.open}
        </Button>
      </div>
      {open ? (
        <ul className="list-disc pl-10 text-muted-foreground">
          {done.tasks.map((task) => (
            <li key={task.id}>{f.done.finished(ref(task))}</li>
          ))}
          {done.steps.map((step) => (
            <li key={`${step.taskId}-${step.at}`}>{step.text}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** "N anotações para depois · Ver". */
export function LaterLine(): ReactNode {
  const { snapshot, open } = useApp();
  const notes = laterNotes(snapshot);
  if (notes.length === 0) return null;
  return (
    <QuietLine
      data-later-line
      icon={<NotebookPen aria-hidden className="size-4" />}
      actions={
        <Button size="sm" variant="ghost" onClick={() => open({ kind: 'later' })}>
          {f.later.open}
        </Button>
      }
    >
      {f.later.line(notes.length)}
    </QuietLine>
  );
}

/** Os erros em produção numa linha: eles continuam aparecendo, sem o resto do "Agora". */
export function ProductionLine(): ReactNode {
  const { snapshot, open } = useApp();
  const active = incidentGroups(snapshot.incidents ?? []).filter((group) => group.active).length;
  if (active === 0) return null;
  return (
    <QuietLine
      data-production-line
      tone="danger"
      icon={<Siren aria-hidden className="size-4 text-destructive" />}
      actions={
        <Button size="sm" onClick={() => open({ kind: 'incidents' })}>
          {f.room.productionSee}
        </Button>
      }
    >
      <span className="font-medium">{f.room.production(active)}</span>
    </QuietLine>
  );
}

/** As de hoje, depois da atual: "Trocar para esta" passa pelo modal do fio. */
export function TodayList(): ReactNode {
  const { snapshot, now, open } = useApp();
  const start = useGoTo();
  const list = todayList(snapshot, now);
  if (!list) {
    return (
      <QuietLine
        data-today-list
        icon={<ListTodo aria-hidden className="size-4" />}
        actions={
          <Button size="sm" onClick={() => open({ kind: 'today' })}>
            {f.room.pickToday}
          </Button>
        }
      >
        {f.room.today}
      </QuietLine>
    );
  }
  const others = list.tasks.filter((task) => task.id !== snapshot.focus?.taskId);
  return (
    <section aria-label={f.room.today} data-today-list className="flex flex-col rounded-lg border border-border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 pb-2">
        <h2 className="text-sm font-semibold">{snapshot.focus ? f.room.afterThis : f.room.today}</h2>
        <Button size="sm" variant="ghost" onClick={() => open({ kind: 'today' })}>
          {f.room.changeToday}
        </Button>
        {list.headline ? <p className="w-full text-sm text-muted-foreground">{list.headline}</p> : null}
      </header>
      {others.length > 0 ? (
        <ul className="divide-y divide-border border-t border-border">
          {others.map((task) => (
            <li key={task.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
              <span className="min-w-0 flex-1 basis-56">
                <span className="block truncate text-sm font-medium">{ref(task)}</span>
                {list.why[task.id] ? <span className="block text-caption text-muted-foreground">{list.why[task.id]}</span> : null}
                {list.minimal === task.id ? <span className="text-caption text-muted-foreground">{f.room.minimal}</span> : null}
              </span>
              <Button size="sm" onClick={() => start(task)}>
                {task.stage === 'todo' ? f.room.startThis : f.room.switchTo}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {list.rest > 0 ? (
        <p className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2 text-caption text-muted-foreground">
          {f.room.rest(list.rest)}
          <Button size="sm" variant="ghost" onClick={() => navigate({ screen: 'tasks' })}>
            {f.room.seeAll}
          </Button>
        </p>
      ) : null}
    </section>
  );
}

/** "Ver a Sala inteira" e a volta: lembrado neste computador. */
/** Ir para uma tarefa: a que ainda não começou é começada; a começada só vira a atual. Os dois perguntam pelo fio antes. */
function useGoTo(): (task: Task) => void {
  const { api } = useApp();
  const start = useStartTask();
  return useCallback((task: Task) => (task.stage === 'todo' ? start(task) : void api.focusTask(task.id)), [api, start]);
}

export function useWholeRoom(): [boolean, (whole: boolean) => void] {
  // Desde a 0.115.0 a Sala abre no painel inteiro (pedido do João: "transforma essa sala de controle em um dashboard");
  // "uma coisa por vez" fica a um clique, e a escolha continua lembrada.
  const [value, change] = useRemembered('sala-inteira', ['0', '1'] as const, '1');
  return [value === '1', useCallback((next: boolean) => change(next ? '1' : '0'), [change])];
}

export function WholeRoomToggle(): ReactNode {
  const [whole, setWhole] = useWholeRoom();
  return (
    <Button size="sm" variant="ghost" icon={whole ? <ArrowLeft aria-hidden className="size-3.5" /> : undefined} title={whole ? undefined : f.room.wholeHint} onClick={() => setWhole(!whole)}>
      {whole ? f.room.back : f.room.whole}
    </Button>
  );
}

/* --------------------------------------------------------------- vigias */

/**
 * As de hoje: na primeira abertura do dia, com "uma coisa por vez" ligado, o
 * modal pergunta uma vez. Fechar sem escolher conta como "Hoje não" só para a
 * Sala não perguntar de novo; amanhã pergunta.
 */
export function useAskToday(): void {
  const { snapshot, now, open, overlay } = useApp();
  const asked = useRef(false);
  const ask = shouldAskToday(snapshot, now) && !snapshot.isSampleData && navigator.webdriver !== true;
  useEffect(() => {
    if (!ask || asked.current || overlay) return;
    const day = now.toDateString();
    if (readRemembered('hoje-perguntado') === day) return;
    asked.current = true;
    writeRemembered('hoje-perguntado', day);
    open({ kind: 'today' });
  }, [ask, overlay, now, open]);
}

/**
 * De volta depois de um tempo longe (20 minutos sem mexer no app, ou com ele
 * escondido): "Onde você estava", com a tarefa, o onde parei e o próximo passo.
 */
export function useResumeAfterAway(): void {
  const { snapshot, open } = useApp();
  const last = useRef(Date.now());
  const on = oneThingOn(snapshot.settings) && Boolean(snapshot.focus);
  const latest = useRef({ on, open });
  latest.current = { on, open };
  useEffect(() => {
    function back(): void {
      const away = Math.round((Date.now() - last.current) / 60_000);
      const since = new Date(last.current).toISOString();
      last.current = Date.now();
      if (away >= AWAY_MINUTES && latest.current.on && document.visibilityState === 'visible') latest.current.open({ kind: 'resume-thread', away, since });
    }
    const events = ['pointerdown', 'keydown'] as const;
    for (const event of events) window.addEventListener(event, back, { capture: true, passive: true });
    const visible = (): void => {
      if (document.visibilityState === 'visible') back();
      else last.current = Date.now();
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      for (const event of events) window.removeEventListener(event, back, { capture: true });
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
}
