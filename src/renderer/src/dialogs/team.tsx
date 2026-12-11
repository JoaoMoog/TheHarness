import { ExternalLink, Lock } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { noticeProjects, noticeState } from '@shared/domain/delivery/homolog-notice';
import { dayAndTime, toDateTimeInputValue } from '@shared/presentation/format/dates';
import { Button, CancelButton, Field, Modal, Select, TextInput } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const n = t.team.notice;

/** O começo sugerido: a próxima hora cheia. */
function nextHour(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1, 0);
}

/** "Avisar homologação": a janela em que ninguém sobe nada, para o time todo (um card no Azure DevOps). */
export function HomologNoticeDialog(): ReactNode {
  const { api, snapshot, now, close, notify } = useApp();
  const projects = noticeProjects(snapshot.systems);
  const [project, setProject] = useState(projects[0]?.project ?? '');
  const [start, setStart] = useState(() => toDateTimeInputValue(nextHour(now)));
  const [end, setEnd] = useState(() => toDateTimeInputValue(new Date(nextHour(now).getTime() + 4 * 3_600_000)));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const startAt = new Date(start);
  const endAt = new Date(end);
  const valid = Boolean(project) && !Number.isNaN(startAt.getTime()) && !Number.isNaN(endAt.getTime()) && endAt > startAt;
  const systems = projects.find((each) => each.project === project)?.systems ?? [];

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!valid) return;
    setBusy(true);
    try {
      await api.createHomologNotice({ project, start: startAt.toISOString(), end: endAt.toISOString(), reason });
      notify(n.created);
      close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={n.createTitle}
      onClose={close}
      footer={
        <>
          <CancelButton />
          <Button variant="primary" type="submit" form="homolog-notice-form" busy={busy} disabled={!valid} data-autofocus>
            {n.confirm}
          </Button>
        </>
      }
    >
      <form id="homolog-notice-form" onSubmit={submit} className="flex flex-col gap-5">
        <p className="text-sm text-muted-foreground">{n.createIntro}</p>
        {projects.length > 1 ? (
          <Field label={n.project} htmlFor="notice-project" hint={systems.length > 0 ? n.projectHint(systems.join(', ')) : undefined}>
            <Select id="notice-project" value={project} onChange={(event) => setProject(event.target.value)}>
              {projects.map((each) => (
                <option key={each.project} value={each.project}>
                  {each.project}
                </option>
              ))}
            </Select>
          </Field>
        ) : systems.length > 0 ? (
          <p className="text-sm">{n.projectHint(systems.join(', '))}</p>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={n.start} htmlFor="notice-start">
            <TextInput id="notice-start" type="datetime-local" required value={start} onChange={(event) => setStart(event.target.value)} />
          </Field>
          <Field label={n.end} htmlFor="notice-end">
            <TextInput id="notice-end" type="datetime-local" required value={end} onChange={(event) => setEnd(event.target.value)} />
          </Field>
        </div>
        {!Number.isNaN(startAt.getTime()) && !Number.isNaN(endAt.getTime()) && endAt <= startAt ? <p className="text-sm text-destructive">{n.badWindow}</p> : null}
        <Field label={n.reason} htmlFor="notice-reason">
          <TextInput id="notice-reason" value={reason} placeholder={n.reasonPlaceholder} onChange={(event) => setReason(event.target.value)} />
        </Field>
        <p className="rounded-md bg-muted px-3.5 py-2.5 text-sm">{n.whoSees}</p>
      </form>
    </Modal>
  );
}

/** Um aviso de homologação, numa janela da Sala. */
export function NoticePeek({ noticeId }: { noticeId: string }): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const notice = snapshot.homologNotices?.find((each) => each.id === noticeId);
  if (!notice) return null;
  const state = noticeState(notice, now);
  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-center gap-2 font-semibold">
        <Lock aria-hidden className="size-4 text-destructive" />
        {state === 'active' ? n.active(dayAndTime(notice.end, now).toLowerCase()) : n.window(dayAndTime(notice.start, now).toLowerCase(), dayAndTime(notice.end, now).toLowerCase())}
      </p>
      {notice.reason ? <blockquote className="rounded-md border-l-[3px] border-border-strong bg-muted px-3 py-2 text-sm">{notice.reason}</blockquote> : null}
      <p className="text-sm text-muted-foreground">
        {n.by(notice.by)} · {notice.project}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <a href={notice.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium underline underline-offset-2">
          <ExternalLink aria-hidden className="size-3.5" />
          {n.openCard}
        </a>
        {state !== 'past' ? (
          <Button
            size="sm"
            busy={busy}
            onClick={() => {
              setBusy(true);
              void api
                .endHomologNotice(notice.id)
                .then(() => notify(n.ended))
                .finally(() => setBusy(false));
            }}
          >
            {n.finish}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
