import { Sparkles } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { InboxItem } from '@shared/domain';
import { timeAgo } from '@shared/format/dates';
import { suggestTitle } from '@shared/rules/request';
import { toLocalDateString } from '@shared/rules/time';
import { CaptureFields, SOURCE_ICON } from '@/components/capture';
import {
  Avatar,
  Button,
  CancelButton,
  Field,
  Segmented,
  Select,
  Sheet,
  TextArea,
  TextInput,
  closeDialogThen,
  intentOf,
  submitWith,
} from '@/components/ui';
import { useApp, useStartTask } from '@/lib/app';
import { t } from '@/textos';

/* ------------------------------------------------------ jotting it down */

export function CaptureDialog({ pasted }: { pasted?: string }): ReactNode {
  const { close } = useApp();
  const formId = useId();
  return (
    <Sheet
      title={t.capture.title}
      onClose={close}
      footer={
        <>
          <CancelButton />
          <Button onClick={() => submitWith(formId, 'convert')}>{t.capture.saveAndConvert}</Button>
          <Button variant="primary" type="submit" form={formId}>
            {t.capture.save}
          </Button>
        </>
      }
    >
      <CaptureFields formId={formId} pasted={pasted} />
    </Sheet>
  );
}

/* -------------------------------------------------- turning into a card */

type Priority = 1 | 2 | 3;

const PRIORITY_OPTIONS = ([1, 2, 3] as const).map((value) => ({ value: String(value), label: t.tasks.priority[value] }));

/** What was asked, in the person's own words, kept in view while the card is written. */
function OriginalRequest({ item }: { item: InboxItem }): ReactNode {
  const { now } = useApp();
  const SourceIcon = SOURCE_ICON[item.source];
  return (
    <section aria-label={t.convert.original} className="flex flex-col gap-2 rounded-xl bg-surface-2 px-4 py-3">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-muted">
        {item.from ? <Avatar name={item.from} size="sm" /> : <SourceIcon aria-hidden className="size-4 text-subtle" />}
        <span className="font-semibold text-fg">{item.from ?? t.inbox.unnamed[item.source]}</span>
        <span>
          {item.from ? `${t.inbox.source[item.source]} · ` : null}
          {timeAgo(item.receivedAt, now)}
        </span>
      </p>
      <p className="max-h-32 overflow-y-auto whitespace-pre-line">{item.text}</p>
    </section>
  );
}

function ConvertForm({ item, formId }: { item: InboxItem; formId: string }): ReactNode {
  const { api, snapshot, features, now, notify } = useApp();
  const start = useStartTask();
  const suggestion = item.suggestion;

  const [title, setTitle] = useState(suggestion?.title ?? suggestTitle(item.text));
  const [summary, setSummary] = useState(suggestion?.summary ?? item.text);
  const [acceptance, setAcceptance] = useState(suggestion?.acceptance.join('\n') ?? '');
  // A card has to go to some board, so with cards the system is asked for; without them it can stay open.
  const [system, setSystem] = useState(
    suggestion?.systemId ?? item.systemId ?? (features.cardsCreate ? (snapshot.systems[0]?.id ?? '') : ''),
  );
  const [priority, setPriority] = useState<Priority>(suggestion?.priority ?? 2);
  const [dueOn, setDueOn] = useState(suggestion?.dueOn ?? '');
  const [organizing, setOrganizing] = useState(false);
  const [organized, setOrganized] = useState(Boolean(suggestion));

  const target = snapshot.systems.find((candidate) => candidate.id === system);
  const inDays = (days: number): string =>
    toLocalDateString(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
  const dueShortcuts = [
    { label: t.convert.dueToday, value: inDays(0) },
    { label: t.convert.dueTomorrow, value: inDays(1) },
    { label: t.convert.dueWeek, value: inDays(7) },
    { label: t.convert.dueNone, value: '' },
  ];

  async function organize(): Promise<void> {
    setOrganizing(true);
    try {
      await api.organizeInboxItem(item.id);
      const draft = api.getSnapshot().inbox.find((candidate) => candidate.id === item.id)?.suggestion;
      if (!draft) return;
      setTitle(draft.title);
      setSummary(draft.summary);
      setAcceptance(draft.acceptance.join('\n'));
      setOrganized(true);
    } finally {
      setOrganizing(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = event.currentTarget;
    const thenStart = intentOf(event) === 'start';
    const task = await api.convertInboxItem(item.id, {
      title: title.trim(),
      summary: summary.trim(),
      acceptance: acceptance
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
      systemId: system || undefined,
      priority,
      dueOn: dueOn || undefined,
    });
    notify(task.cardId === undefined ? t.convert.createdLocal : t.convert.created(task.cardId));
    closeDialogThen(form, () => {
      if (thenStart) start(task);
    });
  }

  return (
    <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
      <OriginalRequest item={item} />

      {organized || !features.organize ? null : (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Button size="sm" busy={organizing} icon={<Sparkles aria-hidden className="size-4" />} onClick={organize}>
            {organizing ? t.convert.organizing : t.convert.organize}
          </Button>
          <span className="text-[0.8125rem] text-muted">{t.common.aiCost}</span>
        </p>
      )}
      {/* Said here, inside the window, where it is seen and read out; always on the page so it is announced. */}
      <p aria-live="polite" className={organized ? 'flex items-center gap-1.5 text-sm text-muted' : 'sr-only'}>
        {organized ? (
          <>
            <Sparkles aria-hidden className="size-4 shrink-0 text-accent" />
            {t.convert.organized}
          </>
        ) : null}
      </p>

      <Field label={features.cardsCreate ? t.convert.cardTitle : t.convert.taskTitle} htmlFor="convert-title">
        <TextInput id="convert-title" data-autofocus required value={title} onChange={(event) => setTitle(event.target.value)} />
      </Field>
      <Field label={t.convert.summary} htmlFor="convert-summary">
        <TextArea id="convert-summary" required grow value={summary} onChange={(event) => setSummary(event.target.value)} />
      </Field>
      <Field label={t.convert.acceptance} hint={t.convert.acceptanceHint} htmlFor="convert-acceptance" optional>
        <TextArea
          id="convert-acceptance"
          grow
          className="min-h-[calc(2lh+1rem+2px)]"
          value={acceptance}
          onChange={(event) => setAcceptance(event.target.value)}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        {snapshot.systems.length === 0 ? null : (
          <Field label={t.convert.system} htmlFor="convert-system">
            <Select
              id="convert-system"
              required={features.cardsCreate}
              value={system}
              onChange={(event) => setSystem(event.target.value)}
            >
              {features.cardsCreate ? null : <option value="">{t.convert.systemUnknown}</option>}
              {snapshot.systems.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <div className="flex min-w-0 flex-col items-start gap-1.5">
          {/* The group names itself to assistive technology; this is the label people see. */}
          <span aria-hidden className="text-sm font-medium">
            {t.convert.priority}
          </span>
          <Segmented
            label={t.convert.priority}
            value={String(priority)}
            onChange={(value) => setPriority(Number(value) as Priority)}
            options={PRIORITY_OPTIONS}
          />
        </div>
      </div>

      <Field label={t.convert.due} htmlFor="convert-due" optional>
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-44 shrink-0">
            <TextInput id="convert-due" type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
          </span>
          <span role="group" aria-label={t.convert.dueShortcuts} className="flex flex-wrap gap-1.5">
            {dueShortcuts.map((shortcut) => (
              <button
                key={shortcut.label}
                type="button"
                aria-pressed={dueOn === shortcut.value}
                onClick={() => setDueOn(shortcut.value)}
                className="h-8 rounded-full border border-line px-3 text-[0.8125rem] font-medium text-muted hover:border-line-strong hover:text-fg aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-fg"
              >
                {shortcut.label}
              </button>
            ))}
          </span>
        </div>
      </Field>

      {target && features.cardsCreate ? (
        <p className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-muted">
          {t.convert.where(target.cards.board, target.cards.azureProject)}
        </p>
      ) : null}
    </form>
  );
}

export function ConvertDialog({ inboxId }: { inboxId: string }): ReactNode {
  const { snapshot, features, close } = useApp();
  const formId = useId();
  // Once the card exists the request leaves the inbox; keep showing it while the window closes.
  const [item] = useState(() => snapshot.inbox.find((candidate) => candidate.id === inboxId));
  // A window for a request that is not there would linger unseen; let it go.
  useEffect(() => {
    if (!item) close();
  }, [item, close]);
  if (!item) return null;

  return (
    <Sheet
      title={t.convert.title}
      onClose={close}
      width="lg"
      footer={
        <>
          <CancelButton />
          <Button onClick={() => submitWith(formId, 'start')}>{t.convert.createAndStart}</Button>
          <Button variant="primary" type="submit" form={formId}>
            {features.cardsCreate ? t.convert.create : t.convert.createLocal}
          </Button>
        </>
      }
    >
      <ConvertForm item={item} formId={formId} />
    </Sheet>
  );
}
