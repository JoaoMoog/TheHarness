import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { ConsentKind, RepositoryDef } from '@shared/domain/model';
import type { Snapshot } from '@shared/contracts/api';
import { dayAndTime } from '@shared/presentation/format/dates';
import { isoToZoned, machineOutsideZone, releaseCandidates, releaseName, zonedToIso } from '@shared/domain/delivery/release';
import { autoSteps, releaseSlots } from '@shared/domain/control/schedule';
import type { AutoStep } from '@shared/domain/control/schedule';
import { healthConfig } from '@shared/domain/delivery/health';
import { freezeReason, nextUnfrozen } from '@shared/domain/delivery/freeze';
import { SCHEDULER_MAX_DAYS } from '@shared/domain/delivery/scheduler';
import type { FreezeReason } from '@shared/domain/delivery/freeze';
import { freezeText, zonedWhen } from '@shared/presentation/format/freeze';
import { Button, CancelButton, Code, Field, Modal, Pill, Segmented, TextArea, TextInput, closeDialogThen, cx } from '@/components/kit';
import { ShieldCheck, Siren } from 'lucide-react';
import { isEmergency } from '@shared/domain/delivery/release-desk';
import type { PipelinePick } from '@shared/domain/delivery/release-desk';
import { hrefFor, navigate } from '@/lib/router';
import { ReleaseRisk } from '@/components/release-risk';
import { PremortemPanel } from '@/components/premortem';
import { RunbookPanel, RunbookSteps } from '@/components/runbook';
import type { ReleaseRunbook } from '@shared/domain/delivery/runbook';
import { runbookStaged, validRunbook } from '@shared/domain/delivery/runbook';
import type { Premortem } from '@shared/domain/delivery/premortem';
import { BranchChoice } from '@/components/branch-choice';
import type { BranchFrom } from '@shared/domain/tasks/naming';
import { useApp } from '@/lib/app';
import { ReleaseRehearsal, TestedTogetherNote } from '@/components/release-board';
import { t } from '@/textos';

/* ------------------------------------------------------- o de acordo */

export function ConsentDialog({ taskId }: { taskId: string }): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  const me = snapshot.connections.find((connection) => connection.id === 'azure')?.account ?? '';
  const [kind, setKind] = useState<ConsentKind>(task?.consent?.kind ?? 'client');
  const [by, setBy] = useState(task?.consent?.by ?? '');
  const [evidence, setEvidence] = useState(task?.consent?.evidence ?? '');
  const [busy, setBusy] = useState(false);
  const c = t.release.consentDialog;
  if (!task) return null;

  function choose(next: ConsentKind): void {
    setKind(next);
    // Quem autoriza é a própria pessoa: o nome dela já vem escrito.
    if (next === 'developer' && !by.trim()) setBy(me);
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!by.trim() || !evidence.trim()) return;
    setBusy(true);
    try {
      await api.recordConsent({ taskId, kind, by, evidence });
      notify(c.saved);
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={c.title}
      kind="release"
      onClose={close}
      width="lg"
      footer={
        <>
          <CancelButton />
          <Button variant="primary" type="submit" form="consent-form" busy={busy} disabled={!by.trim() || !evidence.trim()}>
            {c.save}
          </Button>
        </>
      }
    >
      <form id="consent-form" onSubmit={submit} className="flex flex-col gap-5">
        <p className="font-semibold">{task.title}</p>
        <Segmented<ConsentKind>
          label={c.kind}
          value={kind}
          onChange={choose}
          options={[
            { value: 'client', label: c.client },
            { value: 'developer', label: c.developer },
          ]}
        />
        <Field label={kind === 'client' ? c.clientBy : c.developerBy} htmlFor="consent-by">
          <TextInput id="consent-by" required value={by} onChange={(event) => setBy(event.target.value)} className="max-w-80" />
        </Field>
        <Field
          label={kind === 'client' ? c.clientEvidence : c.developerEvidence}
          hint={kind === 'client' ? c.clientEvidenceHint : c.developerEvidenceHint}
          htmlFor="consent-evidence"
        >
          <TextArea id="consent-evidence" required grow value={evidence} onChange={(event) => setEvidence(event.target.value)} data-autofocus />
        </Field>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------- a Subida */

/**
 * Num congelamento: o aviso, quando produção abre de novo (com o botão para
 * agendar para lá) e o motivo para subir mesmo assim. Fora dele, nada.
 */
export function FreezeField({ id, reason, value, onChange, nextOpen, onUseNextOpen }: { id: string; reason: FreezeReason | null; value: string; onChange: (value: string) => void; nextOpen?: string | null; onUseNextOpen?: (iso: string) => void }): ReactNode {
  if (!reason) return null;
  const f = t.release.freeze;
  return (
    <div className="flex flex-col gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-3">
      <p className="text-sm font-medium text-destructive">{freezeText(reason)}</p>
      {nextOpen ? (
        <div className="flex flex-wrap items-center gap-2">
          {/* Quando o aviso já diz a hora em que acaba, ela não se repete. */}
          {'until' in reason && reason.until === nextOpen ? null : <p className="text-sm">{f.nextOpen(zonedWhen(nextOpen))}</p>}
          {onUseNextOpen ? (
            <Button size="sm" variant="secondary" onClick={() => onUseNextOpen(nextOpen)}>
              {f.useNextOpen}
            </Button>
          ) : null}
        </div>
      ) : null}
      <Field label={f.override} hint={f.overrideHint} htmlFor={id}>
        <TextArea id={id} value={value} onChange={(event) => onChange(event.target.value)} />
      </Field>
    </div>
  );
}

/** O primeiro horário livre depois de um congelamento, se der para agendar até lá. */
export function openAgain(at: string | Date, now: Date, rules: Parameters<typeof nextUnfrozen>[1]): string | null {
  const next = nextUnfrozen(at, rules, SCHEDULER_MAX_DAYS);
  return next && chosenTime(isoToZoned(next), now) ? next : null;
}

/** Quem sobe na hora marcada: o agendador no Azure (o app pode fechar) ou o próprio app. */
export function WhoGoesUp({ pins = false }: { pins?: boolean }): ReactNode {
  const { snapshot } = useApp();
  return (
    <p className="text-sm text-muted-foreground">
      {pins ? `${t.release.pinsNow} ` : ''}
      {snapshot.settings.releaseScheduler?.enabled ? t.release.onAzure : t.release.keepOpen}
    </p>
  );
}

type When = 'now' | 'later';

/** Hoje às 20:00 em Brasília, ou amanhã, se já passou: o campo de data e hora começa aí. */
function tonight(now: Date): string {
  const today = `${isoToZoned(now).slice(0, 10)}T20:00`;
  const at = zonedToIso(today);
  if (at && new Date(at).getTime() > now.getTime()) return today;
  return `${isoToZoned(new Date(now.getTime() + 24 * 3600_000)).slice(0, 10)}T20:00`;
}

/** A hora escolhida, em ISO, quando ela ainda não passou e não está longe demais; `null` quando não vale. */
export function chosenTime(value: string, now: Date): string | null {
  const iso = zonedToIso(value);
  if (!iso) return null;
  const ms = new Date(iso).getTime() - now.getTime();
  return ms > 0 && ms <= SCHEDULER_MAX_DAYS * 86_400_000 ? iso : null;
}

/** O campo da data e hora, sempre no horário de Brasília, e o aviso quando o computador está em outro fuso. */
export function WhenField({ id, value, onChange, now }: { id: string; value: string; onChange: (value: string) => void; now: Date }): ReactNode {
  const d = t.release.dialog;
  const valid = chosenTime(value, now) !== null;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <Field label={`${t.promote.dateTime} (${d.timeZone})`} htmlFor={id} hint={valid ? (machineOutsideZone(now) ? d.otherZone(zone) : undefined) : (zonedToIso(value) ?? '') > now.toISOString() ? d.tooFar(SCHEDULER_MAX_DAYS) : d.past}>
      <TextInput id={id} type="datetime-local" required className="max-w-64" value={value} min={isoToZoned(now)} onChange={(event) => onChange(event.target.value)} aria-invalid={!valid} />
    </Field>
  );
}

/** Os repositórios que as tarefas mudam: é neles que a Subida vai. */
function releaseRepositories(snapshot: Snapshot, taskIds: readonly string[]): RepositoryDef[] {
  const ids = new Set(snapshot.tasks.filter((task) => taskIds.includes(task.id)).flatMap((task) => task.repositories.map((entry) => entry.repositoryId)));
  return snapshot.repositories.filter((repository) => ids.has(repository.id));
}

/** A branch escolhida, como vai para `createRelease`: nada quando é a de produção de cada repositório. */
const targetOf = (value: BranchFrom): { target?: string } => ('branch' in value && value.branch.trim() ? { target: value.branch.trim() } : {});
const targetMissing = (value: BranchFrom): boolean => 'branch' in value && !value.branch.trim();

/** "Sobe para": produção (a de cada repositório) ou outra branch, escolhida na hora. */
function ReleaseTarget({ taskIds, value, onChange }: { taskIds: readonly string[]; value: BranchFrom; onChange: (value: BranchFrom) => void }): ReactNode {
  const { snapshot } = useApp();
  const repositories = releaseRepositories(snapshot, taskIds);
  if (repositories.length === 0) return null;
  return <BranchChoice label={t.branchChoice.releaseLabel} environments={['prod']} repositories={repositories} value={value} onChange={onChange} prefix={t.branchChoice.releaseTo} />;
}

export function ReleaseDialog({ taskIds, scheduledFor: suggested }: { taskIds: string[]; scheduledFor?: string }): ReactNode {
  const { api, snapshot, now, close, notify } = useApp();
  // A Subida sugerida já vem com a hora escolhida pelo app; a pessoa pode mudar.
  const [when, setWhen] = useState<When>(suggested ? 'later' : 'now');
  const [dateTime, setDateTime] = useState(() => (suggested ? isoToZoned(suggested) : tonight(now)));
  const [busy, setBusy] = useState(false);
  const d = t.release.dialog;
  const tasks = taskIds.flatMap((id) => snapshot.tasks.filter((task) => task.id === id));
  const [override, setOverride] = useState('');
  const [target, setTarget] = useState<BranchFrom>({ environment: 'prod' });
  const scheduledFor = when === 'later' ? chosenTime(dateTime, now) : null;
  const name = releaseName(scheduledFor ? new Date(scheduledFor) : now);
  const frozen = freezeReason(scheduledFor ?? now, snapshot.settings.releaseFreeze);
  const blocked = (when === 'later' && !scheduledFor) || (frozen !== null && !override.trim()) || targetMissing(target);
  const [premortem, setPremortem] = useState<Premortem | undefined>(undefined);
  const [runbook, setRunbook] = useState<ReleaseRunbook | undefined>(undefined);
  const freezeOverride = { ...(frozen ? { freezeOverride: override.trim() } : {}), ...targetOf(target), ...(premortem ? { premortem } : {}), ...(runbook ? { runbook } : {}) };

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (blocked) return;
    setBusy(true);
    try {
      if (when === 'later' && scheduledFor) {
        await api.createRelease({ taskIds, scheduledFor, ...freezeOverride });
        notify(d.scheduled(dayAndTime(scheduledFor, now).toLowerCase()));
      } else {
        await api.createRelease({ taskIds, ...freezeOverride });
        notify(d.started);
      }
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={d.title}
      kind="release"
      onClose={close}
      width="lg"
      footer={
        <>
          <CancelButton />
          <Button variant="primary" type="submit" form="release-form" busy={busy} disabled={tasks.length === 0 || blocked} data-autofocus>
            {when === 'later' ? d.confirmLater : d.confirmNow}
          </Button>
        </>
      }
    >
      <form id="release-form" onSubmit={submit} className="flex flex-col gap-6">
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{d.tasks}</h3>
          <ul className="flex flex-col gap-1.5">
            {tasks.map((task) => (
              <li key={task.id} className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-medium">{task.title}</span>
                {task.consent ? <span className="text-sm text-muted-foreground">{t.release.consentBy(task.consent.kind, task.consent.by)}</span> : null}
              </li>
            ))}
          </ul>
        </section>
        <ReleaseTarget taskIds={taskIds} value={target} onChange={setTarget} />
        <RunbookPanel taskIds={taskIds} scheduledFor={scheduledFor} name={name} onChange={setRunbook} />
        <TestedTogetherNote taskIds={taskIds} />
        <ReleaseRisk taskIds={taskIds} environment="prod" at={scheduledFor ?? now} />
        <ReleaseRehearsal taskIds={taskIds} />
        <PremortemPanel taskIds={taskIds} onChange={setPremortem} />
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{d.whatHappens}</h3>
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-muted-foreground">
            {(when === 'later' ? d.laterSteps : d.steps).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">{d.branch}</span>
            <Code>{name}</Code>
          </p>
        </section>
        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold">{t.promote.when}</h3>
          <Segmented<When>
            label={t.promote.when}
            value={when}
            onChange={setWhen}
            options={[
              { value: 'now', label: t.promote.now },
              { value: 'later', label: t.promote.later },
            ]}
          />
          {when === 'later' ? (
            <>
              <WhenField id="release-when" value={dateTime} onChange={setDateTime} now={now} />
              <WhoGoesUp pins />
            </>
          ) : null}
          <FreezeField
            id="release-freeze"
            reason={frozen}
            value={override}
            onChange={setOverride}
            nextOpen={frozen ? openAgain(scheduledFor ?? now, now, snapshot.settings.releaseFreeze) : null}
            onUseNextOpen={(iso) => {
              setWhen('later');
              setDateTime(isoToZoned(iso));
            }}
          />
        </section>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------- mudar o horário */

export function RescheduleReleaseDialog({ releaseId }: { releaseId: string }): ReactNode {
  const { api, snapshot, now, close, notify } = useApp();
  const release = (snapshot.releases ?? []).find((each) => each.id === releaseId);
  const [dateTime, setDateTime] = useState(() => (release?.scheduledFor && new Date(release.scheduledFor).getTime() > now.getTime() ? isoToZoned(release.scheduledFor) : tonight(now)));
  const [busy, setBusy] = useState(false);
  const [override, setOverride] = useState('');
  const r = t.release.rescheduleDialog;
  const scheduledFor = chosenTime(dateTime, now);
  const frozen = scheduledFor ? freezeReason(scheduledFor, snapshot.settings.releaseFreeze) : null;
  const blocked = !scheduledFor || (frozen !== null && !override.trim());
  if (!release) return null;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (blocked || !scheduledFor) return;
    setBusy(true);
    try {
      await api.rescheduleRelease({ releaseId, scheduledFor, ...(frozen ? { freezeOverride: override.trim() } : {}) });
      notify(r.saved(dayAndTime(scheduledFor, now).toLowerCase()));
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={r.title}
      kind="release"
      onClose={close}
      footer={
        <>
          <CancelButton />
          <Button variant="primary" type="submit" form="reschedule-form" busy={busy} disabled={blocked} data-autofocus>
            {r.save}
          </Button>
        </>
      }
    >
      <form id="reschedule-form" onSubmit={submit} className="flex flex-col gap-4">
        <p className="flex flex-wrap items-center gap-2">
          <Code>{release.name}</Code>
        </p>
        <WhenField id="reschedule-when" value={dateTime} onChange={setDateTime} now={now} />
        <WhoGoesUp />
        <FreezeField
          id="reschedule-freeze"
          reason={frozen}
          value={override}
          onChange={setOverride}
          nextOpen={frozen && scheduledFor ? openAgain(scheduledFor, now, snapshot.settings.releaseFreeze) : null}
          onUseNextOpen={(iso) => setDateTime(isoToZoned(iso))}
        />
      </form>
    </Modal>
  );
}

/* ------------------------------------------- "Agendar Subida" da Sala de controle */

type Slot = 'pick' | 'other';

/**
 * A Subida em uma janela só: as horas para escolher num clique (a da Subida
 * já marcada, a da noite e a sugerida), as tarefas aprovadas em homologação
 * para marcar, e o que o Maestro faz sozinho até a hora e depois dela.
 */
export function ScheduleReleaseDialog({
  taskIds: preset,
  scheduledFor: presetAt,
  pipelines,
  emergency: presetEmergency,
}: {
  taskIds?: string[];
  scheduledFor?: string;
  pipelines?: PipelinePick[];
  emergency?: string;
}): ReactNode {
  const { api, snapshot, now, close, notify, open, systemId } = useApp();
  const s = t.control.schedule;
  const candidates = releaseCandidates(snapshot, systemId);
  // Produção sobe das 18 h em diante: as horas oferecidas antes disso (manhã sugerida) ficam de fora; quem quiser escolhe em "Outra hora" e vira emergencial.
  const slots = releaseSlots(snapshot, now).filter((each) => !isEmergency(each.at));
  const [chosen, setChosen] = useState<string[]>(() => preset ?? candidates.filter((candidate) => !candidate.blocked).map((candidate) => candidate.task.id));
  const firstSlot = presetAt ?? slots.find((slot) => slot.id === 'tonight')?.at ?? slots[0]?.at;
  const [slot, setSlot] = useState<Slot>(firstSlot ? 'pick' : 'other');
  const [pickedAt, setPickedAt] = useState<string | undefined>(firstSlot);
  const [dateTime, setDateTime] = useState(() => (firstSlot ? isoToZoned(firstSlot) : tonight(now)));
  const [override, setOverride] = useState('');
  const [emergency, setEmergency] = useState(presetEmergency ?? '');
  const [target, setTarget] = useState<BranchFrom>({ environment: 'prod' });
  const [premortem, setPremortem] = useState<Premortem | undefined>(undefined);
  const [runbook, setRunbook] = useState<ReleaseRunbook | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const scheduledFor = slot === 'pick' ? (pickedAt && chosenTime(isoToZoned(pickedAt), now) ? pickedAt : null) : chosenTime(dateTime, now);
  const frozen = scheduledFor ? freezeReason(scheduledFor, snapshot.settings.releaseFreeze) : null;
  // Produção antes das 18 h é subida emergencial: só com o motivo (Gestão de release, 18/12).
  const urgent = scheduledFor ? isEmergency(scheduledFor) : false;
  const blocked = chosen.length === 0 || !scheduledFor || (frozen !== null && !override.trim()) || (urgent && !emergency.trim()) || targetMissing(target);
  const name = releaseName(scheduledFor ? new Date(scheduledFor) : now);
  const watch = healthConfig(snapshot.variables);
  // A conferida da saúde só existe com alarmes ou logs da AWS configurados.
  const health = watch.alarmPrefixes.length > 0 || watch.logGroups.length > 0 ? watch.minutes : null;
  const steps = scheduledFor ? autoSteps(scheduledFor, health) : [];
  const shownSlots = presetAt && !slots.some((each) => each.at === presetAt) ? [{ id: 'suggested' as const, at: presetAt }, ...slots] : slots;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (blocked || !scheduledFor) return;
    setBusy(true);
    try {
      await api.createRelease({
        taskIds: chosen,
        scheduledFor,
        ...(frozen ? { freezeOverride: override.trim() } : {}),
        ...targetOf(target),
        ...(premortem ? { premortem } : {}),
        ...(runbook ? { runbook } : {}),
        ...(pipelines?.length ? { pipelines } : {}),
        ...(urgent ? { emergency: emergency.trim() } : {}),
      });
      notify(s.scheduled(dayAndTime(scheduledFor, now).toLowerCase()));
      close();
    } finally {
      setBusy(false);
    }
  }

  const slotLabel = (id: 'tonight' | 'suggested' | 'same-as'): string => (id === 'tonight' ? s.tonight : id === 'same-as' ? s.sameAs : s.suggested);
  const stepTime = (step: AutoStep): string => (step.kind === 'build-now' ? s.nowWord : step.kind === 'if-worse' ? s.ifWord : dayAndTime(step.at, now).toLowerCase());
  const stepText = (step: AutoStep): string => {
    switch (step.kind) {
      case 'build-now':
        return s.steps.buildNow(name);
      case 'heads-up':
        return s.steps.headsUp;
      case 'release':
        return s.steps.release;
      case 'health':
        return s.steps.health(step.minutes);
      case 'if-worse':
        return s.steps.ifWorse;
    }
  };

  return (
    <Modal
      title={s.title}
      kind="release"
      onClose={close}
      width="xl"
      footer={
        <>
          <CancelButton />
          <Button
            variant="primary"
            type="submit"
            form="schedule-release-form"
            busy={busy}
            disabled={blocked}
            data-autofocus
            className="border-kind-release bg-kind-release text-background hover:bg-kind-release/85"
          >
            {scheduledFor ? s.confirm(dayAndTime(scheduledFor, now).toLowerCase()) : t.release.dialog.confirmLater}
          </Button>
        </>
      }
    >
      <form id="schedule-release-form" onSubmit={submit} className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <p className="font-semibold">{s.heading}</p>
          {urgent ? (
            <div className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive-soft px-3 py-2.5" data-emergency>
              <p className="flex items-center gap-1.5 text-sm font-semibold text-destructive">
                <Siren aria-hidden className="size-4" />
                {t.agendar.emergency.badge}
              </p>
              <p className="text-caption text-foreground">{t.agendar.emergency.hint}</p>
              <label className="flex flex-col gap-1 text-caption font-medium">
                {t.agendar.emergency.reason}
                <TextInput value={emergency} onChange={(event) => setEmergency(event.target.value)} />
              </label>
            </div>
          ) : null}
          {/* Homologação também se agenda (pedido do João, 18/12): o caminho fica à mão, sem procurar. */}
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground" data-schedule-hml-link>
            <ShieldCheck aria-hidden className="size-4" />
            {t.agendar.hmlHint}
            <a
              href={hrefFor({ screen: 'schedule' })}
              onClick={(event) => {
                event.preventDefault();
                closeDialogThen(event.currentTarget, () => navigate({ screen: 'schedule' }));
              }}
              className="font-medium text-primary hover:underline"
            >
              {t.agendar.hmlLink}
            </a>
          </p>
          <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold text-foreground">{s.when}</legend>
            <div className="flex flex-wrap gap-2">
              {shownSlots.map((each) => {
                const active = slot === 'pick' && pickedAt === each.at;
                return (
                  <button
                    key={`${each.id}-${each.at}`}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setSlot('pick');
                      setPickedAt(each.at);
                      setDateTime(isoToZoned(each.at));
                    }}
                    className={cx(
                      'flex cursor-pointer flex-col items-start rounded-md border px-3 py-2 text-left',
                      active ? 'border-kind-release bg-kind-release/10 ring-1 ring-kind-release' : 'border-border hover:border-border-strong',
                    )}
                  >
                    <span className="text-sm font-semibold">{dayAndTime(each.at, now)}</span>
                    <span className="text-caption text-muted-foreground">{slotLabel(each.id)}</span>
                  </button>
                );
              })}
              <button
                type="button"
                aria-pressed={slot === 'other'}
                onClick={() => setSlot('other')}
                className={cx(
                  'cursor-pointer rounded-md border px-3 py-2 text-sm font-semibold',
                  slot === 'other' ? 'border-kind-release bg-kind-release/10 ring-1 ring-kind-release' : 'border-border hover:border-border-strong',
                )}
              >
                {s.other}
              </button>
            </div>
            {slot === 'other' ? <WhenField id="schedule-release-when" value={dateTime} onChange={setDateTime} now={now} /> : null}
            {frozen ? null : <p className="text-caption text-muted-foreground">{s.freezeOk}</p>}
            <FreezeField
              id="schedule-release-freeze"
              reason={frozen}
              value={override}
              onChange={setOverride}
              nextOpen={frozen && scheduledFor ? openAgain(scheduledFor, now, snapshot.settings.releaseFreeze) : null}
              onUseNextOpen={(iso) => {
                setSlot('other');
                setDateTime(isoToZoned(iso));
              }}
            />
          </fieldset>
          <fieldset className="flex min-w-0 flex-col">
            <legend className="mb-2 text-sm font-semibold text-foreground">{s.what}</legend>
            {candidates.length === 0 ? (
              <p className="text-sm text-muted-foreground">{s.none}</p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {candidates.map((candidate) => {
                  const task = candidate.task;
                  const system = snapshot.systems.find((each) => each.id === task.systemId);
                  const id = `schedule-task-${task.id}`;
                  const checked = chosen.includes(task.id);
                  return (
                    <li key={task.id} className="flex items-center gap-3 px-3 py-2">
                      <input
                        id={id}
                        type="checkbox"
                        className="size-4 accent-kind-release"
                        checked={checked}
                        disabled={Boolean(candidate.blocked)}
                        onChange={() => setChosen(checked ? chosen.filter((each) => each !== task.id) : [...chosen, task.id])}
                      />
                      <label htmlFor={id} className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">
                          {task.cardId === undefined ? '' : `#${task.cardId} `}
                          {task.title}
                        </span>
                        <span className="block truncate text-caption text-muted-foreground">
                          {[system?.name, task.consent ? s.consentOk(task.consent.by) : null].filter(Boolean).join(' · ')}
                        </span>
                      </label>
                      {candidate.blocked === 'needs-consent' ? (
                        <Button size="sm" onClick={() => open({ kind: 'consent', taskId: task.id })}>
                          {s.ask}
                        </Button>
                      ) : candidate.blocked ? (
                        <span className="text-caption text-muted-foreground">{candidate.blocked === 'in-release' ? s.inRelease : s.noBranch}</span>
                      ) : (
                        <Pill tone="ok">OK</Pill>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {chosen.length === 0 && candidates.length > 0 ? <p className="mt-2 text-caption text-warning">{s.pick}</p> : null}
          </fieldset>
          <ReleaseTarget taskIds={chosen} value={target} onChange={setTarget} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-foreground">{s.auto}</h3>
            <ol className="flex flex-col gap-1.5 border-l-2 border-kind-release/50 pl-3">
              {steps
                .filter((step) => step.kind === 'build-now' || (!runbook && step.kind !== 'if-worse'))
                .map((step) => (
                  <li key={step.kind} className="flex gap-2 text-sm">
                    <span className="w-28 shrink-0 font-mono text-caption whitespace-nowrap text-kind-release">{stepTime(step)}</span>
                    <span>{stepText(step)}</span>
                  </li>
                ))}
            </ol>
          </section>
          <RunbookPanel taskIds={chosen} scheduledFor={scheduledFor} name={name} onChange={setRunbook} />
          {steps
            .filter((step) => step.kind === 'if-worse')
            .map((step) => (
              <p key={step.kind} className="flex gap-2 text-sm">
                <span className="shrink-0 font-mono text-caption text-destructive">{stepTime(step)}</span>
                <span>{stepText(step)}</span>
              </p>
            ))}
          <p className="text-caption text-muted-foreground">{runbook && runbookStaged(runbook) ? t.runbook.staged : snapshot.settings.releaseScheduler?.enabled ? s.onAzure : s.keepOpen}</p>
          <TestedTogetherNote taskIds={chosen} />
          {chosen.length > 0 && scheduledFor ? <ReleaseRisk taskIds={chosen} environment="prod" at={scheduledFor} /> : null}
          <ReleaseRehearsal taskIds={chosen} />
          <PremortemPanel taskIds={chosen} onChange={setPremortem} />
        </div>
      </form>
    </Modal>
  );
}

/* ----------------------------------------- "Mudar passo a passo" */

/** Muda o passo a passo de uma Subida que ainda não começou: a ordem, os minutos, os passos da pessoa. */
export function RunbookDialog({ releaseId }: { releaseId: string }): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const release = (snapshot.releases ?? []).find((each) => each.id === releaseId);
  const [steps, setSteps] = useState(() => release?.runbook?.steps ?? []);
  const [busy, setBusy] = useState(false);
  const r = t.runbook;
  if (!release?.runbook) return null;
  const runbook = release.runbook;
  const problem = validRunbook(steps);
  const base = release.scheduledFor ?? release.createdAt;

  async function save(): Promise<void> {
    if (problem) return;
    setBusy(true);
    try {
      await api.saveRunbook({ releaseId, runbook: { ...runbook, steps } });
      notify(r.saved);
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={r.editTitle}
      kind="release"
      onClose={close}
      width="lg"
      footer={
        <>
          <CancelButton />
          <Button variant="primary" busy={busy} disabled={Boolean(problem)} onClick={() => void save()} data-autofocus>
            {r.save}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="flex flex-wrap items-center gap-2">
          <Code>{release.name}</Code>
        </p>
        <RunbookSteps steps={steps} base={base} onSteps={setSteps} taskIds={release.taskIds} releaseId={release.id} />
        {problem ? <p className="text-caption text-destructive">{r.invalid[problem] ?? problem}</p> : null}
        <p className="text-caption text-muted-foreground">{runbookStaged({ ...runbook, steps }) ? r.staged : r.allAtOnce}</p>
      </div>
    </Modal>
  );
}
