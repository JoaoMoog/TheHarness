import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { InboxSource } from '@shared/domain';
import { Button, CancelButton, Field, Select, Sheet, TextArea, TextInput, useDismiss } from '@/components/ui';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const SOURCES: readonly InboxSource[] = ['teams', 'meeting', 'other'];

function CaptureForm(): ReactNode {
  const { api, snapshot, systemId, notify } = useApp();
  const dismiss = useDismiss();
  const [text, setText] = useState('');
  const [from, setFrom] = useState('');
  const [source, setSource] = useState<InboxSource>('teams');
  const [system, setSystem] = useState(systemId ?? '');

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    await api.addInboxItem({ text: text.trim(), from: from.trim(), source, systemId: system || undefined });
    notify(t.capture.saved);
    dismiss();
  }

  return (
    <form id="capture-form" onSubmit={submit} className="flex flex-col gap-4">
      <Field label={t.capture.text} htmlFor="capture-text">
        <TextArea
          id="capture-text"
          data-autofocus
          required
          rows={5}
          placeholder={t.capture.textPlaceholder}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </Field>
      <Field label={t.capture.from} htmlFor="capture-from">
        <TextInput
          id="capture-from"
          required
          placeholder={t.capture.fromPlaceholder}
          value={from}
          onChange={(event) => setFrom(event.target.value)}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.capture.source} htmlFor="capture-source">
          <Select id="capture-source" value={source} onChange={(event) => setSource(event.target.value as InboxSource)}>
            {SOURCES.map((option) => (
              <option key={option} value={option}>
                {t.inbox.source[option]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t.capture.system} htmlFor="capture-system">
          <Select id="capture-system" value={system} onChange={(event) => setSystem(event.target.value)}>
            <option value="">{t.capture.systemUnknown}</option>
            {snapshot.systems.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <p className="text-[0.8125rem] text-muted">{t.capture.hint(snapshot.settings.captureShortcut)}</p>
    </form>
  );
}

export function CaptureDialog(): ReactNode {
  const { close } = useApp();
  return (
    <Sheet
      title={t.capture.title}
      onClose={close}
      footer={
        <>
          <CancelButton />
          <Button variant="primary" type="submit" form="capture-form">
            {t.capture.save}
          </Button>
        </>
      }
    >
      <CaptureForm />
    </Sheet>
  );
}

function ConvertForm({ inboxId }: { inboxId: string }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const dismiss = useDismiss();
  const item = snapshot.inbox.find((candidate) => candidate.id === inboxId);
  const suggestion = item?.suggestion;

  const [title, setTitle] = useState(suggestion?.title ?? '');
  const [summary, setSummary] = useState(suggestion?.summary ?? item?.text ?? '');
  const [acceptance, setAcceptance] = useState(suggestion?.acceptance.join('\n') ?? '');
  const [system, setSystem] = useState(suggestion?.systemId ?? item?.systemId ?? snapshot.systems[0]?.id ?? '');
  const [dueOn, setDueOn] = useState(suggestion?.dueOn ?? '');

  const target = snapshot.systems.find((candidate) => candidate.id === system);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const task = await api.convertInboxItem(inboxId, {
      title: title.trim(),
      summary: summary.trim(),
      acceptance: acceptance
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
      systemId: system,
      dueOn: dueOn || undefined,
    });
    notify(t.convert.created(task.cardId));
    dismiss();
  }

  return (
    <form id="convert-form" onSubmit={submit} className="flex flex-col gap-4">
      <Field label={t.convert.cardTitle} htmlFor="convert-title">
        <TextInput id="convert-title" data-autofocus required value={title} onChange={(event) => setTitle(event.target.value)} />
      </Field>
      <Field label={t.convert.summary} htmlFor="convert-summary">
        <TextArea id="convert-summary" required rows={4} value={summary} onChange={(event) => setSummary(event.target.value)} />
      </Field>
      <Field label={t.convert.acceptance} hint={t.convert.acceptanceHint} htmlFor="convert-acceptance">
        <TextArea id="convert-acceptance" rows={3} value={acceptance} onChange={(event) => setAcceptance(event.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.convert.system} htmlFor="convert-system">
          <Select id="convert-system" required value={system} onChange={(event) => setSystem(event.target.value)}>
            {snapshot.systems.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t.convert.due} htmlFor="convert-due">
          <TextInput id="convert-due" type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
        </Field>
      </div>
      {target ? (
        <p className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-muted">
          {t.convert.where(target.cards.board, target.cards.azureProject)}
        </p>
      ) : null}
    </form>
  );
}

export function ConvertDialog({ inboxId }: { inboxId: string }): ReactNode {
  const { close } = useApp();
  return (
    <Sheet
      title={t.convert.title}
      onClose={close}
      footer={
        <>
          <CancelButton />
          <Button variant="primary" type="submit" form="convert-form">
            {t.convert.create}
          </Button>
        </>
      }
    >
      <ConvertForm inboxId={inboxId} />
    </Sheet>
  );
}
