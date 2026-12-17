import { ArrowDown, ArrowUp, Bell, Check, CircleCheckBig, Copy, Database, ExternalLink, Hash, ListChecks, Plus, Rocket, ShieldCheck, Sparkles, Trash2, User, Wrench, X } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Release } from '@shared/domain/model';
import { moveStep, reflow, runbookEnd, runbookStaged, runbookStates, runbookText, stepAt, validRunbook } from '@shared/domain/delivery/runbook';
import type { ReleaseRunbook, RunbookStep, RunbookStepKind, StepState } from '@shared/domain/delivery/runbook';
import { clock, dayAndTime, timeAgo } from '@shared/presentation/format/dates';
import { Button, Pill, TextInput, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { Skeleton } from '@/components/motion';
import { DbPackageButtons } from '@/components/db-package';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * O passo a passo da Subida: a ordem e a hora de cada coisa que sobe. No modal
 * de agendar, o Maestro monta (regras + Copilot) e a pessoa confere: sobe e
 * desce passos, muda os minutos, junta dois repositórios, tira e escreve
 * passos. No detalhe da Subida, o mesmo passo a passo mostra o que já foi
 * feito, o que está acontecendo e o passo que espera a pessoa ("Marcar feito").
 */

const r = t.runbook;

const KIND_ICON: Record<RunbookStepKind, typeof Rocket> = { notice: Bell, db: Database, deploy: Rocket, manual: Wrench, check: ShieldCheck };
const STATE_TONE: Record<StepState, Tone> = { done: 'ok', now: 'info', waiting: 'warn', later: 'neutral', failed: 'danger' };

/** A hora: "10:30", ou o dia e a hora quando não é hoje. */
function shortWhen(at: string, now: Date): string {
  return new Date(at).toDateString() === now.toDateString() ? clock(new Date(at)) : dayAndTime(at, now).toLowerCase();
}

const stepWhen = (base: string, step: RunbookStep, now: Date): string => shortWhen(stepAt(base, step), now);

function WhoPill({ who }: { who: RunbookStep['who'] }): ReactNode {
  return (
    <span title={r.whoHint[who]} className={cx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-caption', who === 'person' ? 'border-warning/50 text-warning' : 'border-border text-muted-foreground')}>
      {who === 'person' ? <User aria-hidden className="size-3" /> : <Sparkles aria-hidden className="size-3" />}
      {r.who[who]}
    </span>
  );
}

/* ------------------------------------------------------------ o editor */

/** A lista de passos editável: usada ao agendar e no "Mudar passo a passo". */
export function RunbookSteps({ steps, base, onSteps, taskIds, releaseId }: { steps: RunbookStep[]; base: string; onSteps: (steps: RunbookStep[]) => void; taskIds: readonly string[]; releaseId?: string }): ReactNode {
  const { now } = useApp();
  const [adding, setAdding] = useState('');
  const addId = useId();
  const set = (index: number, patch: Partial<RunbookStep>): void => onSteps(reflow(steps.map((step, i) => (i === index ? { ...step, ...patch } : step))));
  const remove = (index: number): void => onSteps(reflow(steps.filter((_, i) => i !== index)));
  const movable = (index: number, by: -1 | 1): boolean => {
    const target = index + by;
    const step = steps[index]!;
    const other = steps[target];
    if (!other || step.kind === 'notice' || step.kind === 'check' || other.kind === 'notice' || other.kind === 'check') return false;
    return !validRunbook(moveStep(steps, index, by));
  };
  function add(): void {
    const title = adding.trim();
    if (!title) return;
    const id = `manual-${Date.now().toString(36)}`;
    const step: RunbookStep = { id, kind: 'manual', title, offset: 0, minutes: 10, who: 'person' };
    // Entra antes da conferida de produção, que fica sempre no fim.
    const check = steps.findIndex((each) => each.kind === 'check');
    const next = check >= 0 ? [...steps.slice(0, check), step, ...steps.slice(check)] : [...steps, step];
    onSteps(reflow(next));
    setAdding('');
  }
  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col gap-1.5" data-runbook-steps>
        {steps.map((step, index) => {
          const Icon = KIND_ICON[step.kind];
          const canTogether = index > 0 && step.kind === 'deploy' && steps[index - 1]!.kind === 'deploy';
          const removable = step.kind === 'manual' || step.kind === 'notice' || step.kind === 'db';
          return (
            <li key={step.id} data-runbook-step={step.kind} className={cx('grid grid-cols-[3.25rem_minmax(0,1fr)] gap-2 rounded-md border border-border p-2', step.withPrevious && 'ml-4 border-dashed')}>
              <span className="pt-0.5 font-mono text-sm font-semibold text-kind-release tabular-nums">{stepWhen(base, step, now)}</span>
              <div className="flex min-w-0 flex-col gap-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
                  <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 break-words">{step.title}</span>
                  <WhoPill who={step.who} />
                </p>
                {step.detail ? <p className="text-caption text-muted-foreground">{step.detail}</p> : null}
                {step.why ? <p className="text-caption text-muted-foreground italic">{step.why}</p> : null}
                {step.kind === 'db' ? <DbPackageButtons environment="prod" taskIds={taskIds} {...(releaseId ? { releaseId } : {})} /> : null}
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1 text-caption text-muted-foreground">
                    <TextInput
                      type="number"
                      min={1}
                      max={1440}
                      aria-label={r.minutesLabel(step.title)}
                      className="h-7 w-16 px-2 text-caption"
                      value={step.minutes}
                      onChange={(event) => {
                        const minutes = Math.round(Number(event.target.value));
                        if (minutes >= 1 && minutes <= 1440) set(index, { minutes });
                      }}
                    />
                    min
                  </label>
                  {canTogether ? (
                    <label className="flex items-center gap-1 text-caption text-muted-foreground">
                      <input type="checkbox" className="size-3.5 accent-kind-release" aria-label={r.togetherLabel(step.title)} checked={Boolean(step.withPrevious)} onChange={(event) => set(index, { withPrevious: event.target.checked })} />
                      {r.together}
                    </label>
                  ) : null}
                  <span className="flex-1" />
                  <Button size="sm" variant="ghost" aria-label={r.up(step.title)} title={r.up(step.title)} disabled={!movable(index, -1)} onClick={() => onSteps(moveStep(steps, index, -1))}>
                    <ArrowUp aria-hidden className="size-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" aria-label={r.down(step.title)} title={r.down(step.title)} disabled={!movable(index, 1)} onClick={() => onSteps(moveStep(steps, index, 1))}>
                    <ArrowDown aria-hidden className="size-3.5" />
                  </Button>
                  {removable ? (
                    <Button size="sm" variant="ghost" aria-label={r.remove(step.title)} title={r.remove(step.title)} onClick={() => remove(index)}>
                      <Trash2 aria-hidden className="size-3.5" />
                    </Button>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={addId} className="sr-only">
          {r.add}
        </label>
        <TextInput
          id={addId}
          className="min-w-0 flex-1"
          placeholder={r.addPlaceholder}
          value={adding}
          onChange={(event) => setAdding(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
        />
        <Button size="sm" onClick={add} disabled={!adding.trim()} icon={<Plus aria-hidden className="size-3.5" />}>
          {r.addButton}
        </Button>
      </div>
      <p className="text-caption text-muted-foreground">{r.ends(shortWhen(runbookEnd(base, steps), now))}</p>
    </div>
  );
}

/**
 * No modal de agendar: pede o passo a passo das tarefas escolhidas (de novo
 * quando a escolha muda) e devolve o que vai com a Subida.
 */
export function RunbookPanel({ taskIds, scheduledFor, name, onChange }: { taskIds: readonly string[]; scheduledFor: string | null; name: string; onChange: (runbook: ReleaseRunbook | undefined) => void }): ReactNode {
  const { api, now, notify } = useApp();
  const [runbook, setRunbook] = useState<ReleaseRunbook | null>(null);
  const [state, setState] = useState<'making' | 'ready' | 'failed'>('making');
  const [round, setRound] = useState(0);
  const key = [...taskIds].sort().join(',');
  useEffect(() => {
    if (!key) {
      setRunbook(null);
      onChange(undefined);
      return;
    }
    let alive = true;
    setState('making');
    api
      .runbookFor({ taskIds: key.split(',') })
      .then((made) => {
        if (!alive) return;
        setRunbook(made);
        onChange(made);
        setState('ready');
      })
      .catch(() => {
        if (!alive) return;
        setState('failed');
        onChange(undefined);
      });
    return () => {
      alive = false;
    };
  }, [api, key, round]);
  const base = scheduledFor ?? now.toISOString();
  const problem = runbook ? validRunbook(runbook.steps) : null;
  if (!key) return null;
  return (
    <section className="flex flex-col gap-2" aria-label={r.title} data-runbook-panel>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <ListChecks aria-hidden className="size-4 text-kind-release" />
          {r.title}
        </h3>
        <span className="flex-1" />
        {runbook ? (
          <div className="flex flex-wrap gap-1">
            <Button
              size="sm"
              variant="ghost"
              icon={<Copy aria-hidden className="size-3.5" />}
              onClick={async () => {
                await navigator.clipboard?.writeText(runbookText(name, base, runbook.steps, (iso) => dayAndTime(iso, now), r.who)).catch(() => undefined);
                notify(r.copied);
              }}
            >
              {r.copy}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setRound((n) => n + 1)}>
              {r.reset}
            </Button>
          </div>
        ) : null}
      </div>
      <p className="text-caption text-muted-foreground">{r.intro}</p>
      {state === 'making' ? (
        <div className="flex flex-col gap-1.5">
          <p className="text-caption text-muted-foreground">{r.making}</p>
          <Skeleton lines={4} label={r.making} />
        </div>
      ) : state === 'failed' || !runbook ? (
        <p className="text-sm text-muted-foreground">{r.failed}</p>
      ) : (
        <>
          <RunbookSteps
            taskIds={taskIds}
            steps={runbook.steps}
            base={base}
            onSteps={(steps) => {
              const next = { ...runbook, steps };
              setRunbook(next);
              onChange(validRunbook(steps) ? undefined : next);
            }}
          />
          {problem ? <p className="text-caption text-destructive">{r.invalid[problem] ?? problem}</p> : null}
          <p className="text-caption text-muted-foreground">
            {runbook.by === 'ai' ? r.byAi(runbook.model) : r.byRules} {runbookStaged(runbook) ? r.staged : r.allAtOnce}
          </p>
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------- durante a Subida */

/** O passo a passo de uma Subida já agendada: o que foi feito, o que acontece agora e o que espera a pessoa. */
export function RunbookView({ release }: { release: Release }): ReactNode {
  const { api, snapshot, now, notify, open } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const runbook = release.runbook;
  const states = useMemo(() => (runbook ? runbookStates(release, now, snapshot.runs) : []), [release, runbook, now, snapshot.runs]);
  if (!runbook) return <p className="text-sm text-muted-foreground">{r.none}</p>;
  const base = release.scheduledFor ?? release.createdAt;
  const editable = ['scheduled', 'preparing', 'armed', 'missed', 'conflict'].includes(release.status);
  const done = states.filter((state) => state === 'done').length;
  async function mark(step: RunbookStep, value: boolean): Promise<void> {
    setBusy(step.id);
    try {
      await api.markRunbookStep({ releaseId: release.id, stepId: step.id, done: value });
      if (value) notify(r.marked(step.title));
    } finally {
      setBusy(null);
    }
  }
  return (
    <section className="flex flex-col gap-2" aria-label={r.title} data-runbook-view>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <ListChecks aria-hidden className="size-4 text-kind-release" />
          {r.title}
        </h3>
        <span className="text-caption text-muted-foreground">{r.progress(done, runbook.steps.length)}</span>
        <span className="flex-1" />
        <Button
          size="sm"
          variant="ghost"
          icon={<Copy aria-hidden className="size-3.5" />}
          onClick={async () => {
            await navigator.clipboard?.writeText(runbookText(release.name, base, runbook.steps, (iso) => dayAndTime(iso, now), r.who)).catch(() => undefined);
            notify(r.copied);
          }}
        >
          {r.copy}
        </Button>
        {editable ? (
          <Button size="sm" onClick={() => open({ kind: 'runbook', releaseId: release.id })}>
            {r.edit}
          </Button>
        ) : null}
      </div>
      <ol className="flex flex-col gap-1.5">
        {runbook.steps.map((step, index) => {
          const state = states[index] ?? 'later';
          const Icon = KIND_ICON[step.kind];
          const personal = step.who === 'person' && step.kind !== 'check';
          return (
            <li
              key={step.id}
              data-runbook-state={state}
              className={cx(
                'grid grid-cols-[3.25rem_minmax(0,1fr)] gap-2 rounded-md border p-2',
                state === 'waiting' ? 'border-warning/60 bg-warning/5' : state === 'now' ? 'border-kind-release/60 bg-kind-release/5' : state === 'failed' ? 'border-destructive/60 bg-destructive/5' : 'border-border',
                step.withPrevious && 'ml-4 border-dashed',
              )}
            >
              <span className={cx('pt-0.5 font-mono text-sm font-semibold tabular-nums', state === 'done' ? 'text-muted-foreground line-through' : 'text-kind-release')}>{stepWhen(base, step, now)}</span>
              <div className="flex min-w-0 flex-col gap-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
                  <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 break-words">{step.title}</span>
                  <WhoPill who={step.who} />
                  <Pill tone={STATE_TONE[state]}>{r.state[state]}</Pill>
                </p>
                {step.detail ? <p className="text-caption text-muted-foreground">{step.detail}</p> : null}
                {step.done ? <p className="text-caption text-muted-foreground">{r.doneBy(step.done.by, timeAgo(step.done.at, now))}</p> : null}
                {step.kind === 'db' || step.kind === 'manual' ? <StepRefLine release={release} step={step} /> : null}
                {step.kind === 'db' && !step.done ? <DbPackageButtons environment="prod" taskIds={release.taskIds} releaseId={release.id} /> : null}
                {/* Marcar feito só quando é a vez do passo (ou para desfazer): antes da hora, nada a marcar. */}
                {personal && release.status !== 'live' && release.status !== 'canceled' && (step.done || state === 'waiting' || state === 'now') ? (
                  <div className="flex flex-wrap gap-2">
                    {step.done ? (
                      <Button size="sm" variant="ghost" busy={busy === step.id} onClick={() => void mark(step, false)}>
                        {r.undo}
                      </Button>
                    ) : (
                      <Button size="sm" variant={state === 'waiting' ? 'primary' : 'secondary'} busy={busy === step.id} icon={<Check aria-hidden className="size-3.5" />} onClick={() => void mark(step, true)}>
                        {r.markDone}
                      </Button>
                    )}
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="text-caption text-muted-foreground">
        {r.ends(shortWhen(runbookEnd(base, runbook.steps), now))}. {runbookStaged(runbook) ? r.staged : r.allAtOnce}
      </p>
    </section>
  );
}

/**
 * O número do pacote H/N (passo de banco) ou do chamado do SRE (passo manual):
 * guardado no passo, ele vira comentário no card (com aprovação) e, quando é um
 * card do Azure, o Maestro acompanha até ficar pronto.
 */
function StepRefLine({ release, step }: { release: Release; step: RunbookStep }): ReactNode {
  const { api, notify } = useApp();
  const id = useId();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const c = t.trail.ref;
  const kind = step.kind === 'db' ? 'db' : 'manual';
  const open = release.status !== 'canceled';
  async function save(value: string | null): Promise<void> {
    setBusy(true);
    try {
      const { count } = await api.setRunbookRef({ releaseId: release.id, stepId: step.id, text: value });
      notify(value ? c.saved(count) : t.trail.loose.undone);
      setText('');
    } finally {
      setBusy(false);
    }
  }
  const ref = step.ref;
  if (ref) {
    return (
      <p className="flex flex-wrap items-center gap-1.5 text-caption" data-step-ref>
        <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-medium" title={c.label[kind]}>
          <Hash aria-hidden className="size-3 text-kind-release" />
          {ref.url ? (
            <a href={ref.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">
              {ref.cardId !== undefined ? `#${ref.cardId}` : ref.text}
              <ExternalLink aria-hidden className="size-3" />
            </a>
          ) : (
            <span>{ref.text.replace(/^#/, '')}</span>
          )}
        </span>
        {ref.closed ? (
          <span className="inline-flex items-center gap-1 text-success">
            <CircleCheckBig aria-hidden className="size-3.5" />
            {c.closed}
          </span>
        ) : ref.state ? (
          <span className="text-muted-foreground">{ref.state}</span>
        ) : null}
        {open ? (
          <button type="button" disabled={busy} onClick={() => void save(null)} className="grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={c.remove} title={c.remove}>
            <X aria-hidden className="size-3.5" />
          </button>
        ) : null}
      </p>
    );
  }
  if (!open || release.status === 'live') return null;
  return (
    <form
      className="flex max-w-xs items-center gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim()) void save(text);
      }}
    >
      <label htmlFor={id} className="sr-only">
        {c.label[kind]}
      </label>
      <Hash aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <TextInput id={id} value={text} onChange={(event) => setText(event.target.value)} placeholder={`${c.label[kind]}: ${c.placeholder}`} className="h-7 text-caption" data-testid="step-ref" />
      <Button size="sm" variant="ghost" type="submit" busy={busy} disabled={!text.trim()} icon={<Check aria-hidden className="size-3.5" />} aria-label={c.save} title={c.save} />
    </form>
  );
}
