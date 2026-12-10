import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { ConsentKind } from '@shared/domain/model';
import { dayAndTime } from '@shared/presentation/format/dates';
import { isoToZoned, machineOutsideZone, releaseName, zonedToIso } from '@shared/domain/delivery/release';
import { freezeReason, nextUnfrozen } from '@shared/domain/delivery/freeze';
import { SCHEDULER_MAX_DAYS } from '@shared/domain/delivery/scheduler';
import type { FreezeReason } from '@shared/domain/delivery/freeze';
import { freezeText, zonedWhen } from '@shared/presentation/format/freeze';
import { Button, CancelButton, Code, Field, Modal, Segmented, TextArea, TextInput } from '@/components/kit';
import { ReleaseRisk } from '@/components/release-risk';
import { useApp } from '@/lib/app';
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
function FreezeField({ id, reason, value, onChange, nextOpen, onUseNextOpen }: { id: string; reason: FreezeReason | null; value: string; onChange: (value: string) => void; nextOpen?: string | null; onUseNextOpen?: (iso: string) => void }): ReactNode {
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
function openAgain(at: string | Date, now: Date, rules: Parameters<typeof nextUnfrozen>[1]): string | null {
  const next = nextUnfrozen(at, rules, SCHEDULER_MAX_DAYS);
  return next && chosenTime(isoToZoned(next), now) ? next : null;
}

/** Quem sobe na hora marcada: o agendador no Azure (o app pode fechar) ou o próprio app. */
function WhoGoesUp({ pins = false }: { pins?: boolean }): ReactNode {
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
function chosenTime(value: string, now: Date): string | null {
  const iso = zonedToIso(value);
  if (!iso) return null;
  const ms = new Date(iso).getTime() - now.getTime();
  return ms > 0 && ms <= SCHEDULER_MAX_DAYS * 86_400_000 ? iso : null;
}

/** O campo da data e hora, sempre no horário de Brasília, e o aviso quando o computador está em outro fuso. */
function WhenField({ id, value, onChange, now }: { id: string; value: string; onChange: (value: string) => void; now: Date }): ReactNode {
  const d = t.release.dialog;
  const valid = chosenTime(value, now) !== null;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <Field label={`${t.promote.dateTime} (${d.timeZone})`} htmlFor={id} hint={valid ? (machineOutsideZone(now) ? d.otherZone(zone) : undefined) : (zonedToIso(value) ?? '') > now.toISOString() ? d.tooFar(SCHEDULER_MAX_DAYS) : d.past}>
      <TextInput id={id} type="datetime-local" required className="max-w-64" value={value} min={isoToZoned(now)} onChange={(event) => onChange(event.target.value)} aria-invalid={!valid} />
    </Field>
  );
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
  const scheduledFor = when === 'later' ? chosenTime(dateTime, now) : null;
  const name = releaseName(scheduledFor ? new Date(scheduledFor) : now);
  const frozen = freezeReason(scheduledFor ?? now, snapshot.settings.releaseFreeze);
  const blocked = (when === 'later' && !scheduledFor) || (frozen !== null && !override.trim());
  const freezeOverride = frozen ? { freezeOverride: override.trim() } : {};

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
        <ReleaseRisk taskIds={taskIds} environment="prod" at={scheduledFor ?? now} />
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
