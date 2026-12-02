import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { ConsentKind } from '@shared/domain';
import { dayAndTime } from '@shared/format/dates';
import { isoToZoned, machineOutsideZone, releaseName, zonedToIso } from '@shared/rules/release';
import { Button, CancelButton, Code, Field, Modal, Segmented, TextArea, TextInput } from '@/components/kit';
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

type When = 'now' | 'later';

/** Hoje às 20:00 em Brasília, ou amanhã, se já passou: o campo de data e hora começa aí. */
function tonight(now: Date): string {
  const today = `${isoToZoned(now).slice(0, 10)}T20:00`;
  const at = zonedToIso(today);
  if (at && new Date(at).getTime() > now.getTime()) return today;
  return `${isoToZoned(new Date(now.getTime() + 24 * 3600_000)).slice(0, 10)}T20:00`;
}

/** A hora escolhida, em ISO, quando ela ainda não passou; `null` quando não vale. */
function chosenTime(value: string, now: Date): string | null {
  const iso = zonedToIso(value);
  return iso && new Date(iso).getTime() > now.getTime() ? iso : null;
}

/** O campo da data e hora, sempre no horário de Brasília, e o aviso quando o computador está em outro fuso. */
function WhenField({ id, value, onChange, now }: { id: string; value: string; onChange: (value: string) => void; now: Date }): ReactNode {
  const d = t.release.dialog;
  const valid = chosenTime(value, now) !== null;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <Field label={`${t.promote.dateTime} (${d.timeZone})`} htmlFor={id} hint={valid ? (machineOutsideZone(now) ? d.otherZone(zone) : undefined) : d.past}>
      <TextInput id={id} type="datetime-local" required className="max-w-64" value={value} min={isoToZoned(now)} onChange={(event) => onChange(event.target.value)} aria-invalid={!valid} />
    </Field>
  );
}

export function ReleaseDialog({ taskIds }: { taskIds: string[] }): ReactNode {
  const { api, snapshot, now, close, notify } = useApp();
  const [when, setWhen] = useState<When>('now');
  const [dateTime, setDateTime] = useState(() => tonight(now));
  const [busy, setBusy] = useState(false);
  const d = t.release.dialog;
  const tasks = taskIds.flatMap((id) => snapshot.tasks.filter((task) => task.id === id));
  const scheduledFor = when === 'later' ? chosenTime(dateTime, now) : null;
  const name = releaseName(scheduledFor ? new Date(scheduledFor) : now);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (when === 'later' && !scheduledFor) return;
    setBusy(true);
    try {
      if (when === 'later' && scheduledFor) {
        await api.createRelease({ taskIds, scheduledFor });
        notify(d.scheduled(dayAndTime(scheduledFor, now).toLowerCase()));
      } else {
        await api.createRelease({ taskIds });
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
          <Button variant="primary" type="submit" form="release-form" busy={busy} disabled={tasks.length === 0 || (when === 'later' && !scheduledFor)} data-autofocus>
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
              <p className="text-sm text-muted-foreground">{t.release.keepOpen}</p>
            </>
          ) : null}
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
  const r = t.release.rescheduleDialog;
  const scheduledFor = chosenTime(dateTime, now);
  if (!release) return null;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!scheduledFor) return;
    setBusy(true);
    try {
      await api.rescheduleRelease({ releaseId, scheduledFor });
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
          <Button variant="primary" type="submit" form="reschedule-form" busy={busy} disabled={!scheduledFor} data-autofocus>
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
        <p className="text-sm text-muted-foreground">{t.release.keepOpen}</p>
      </form>
    </Modal>
  );
}
