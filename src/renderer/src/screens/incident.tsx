import { ClipboardCopy, FileText, GitBranch, History as HistoryIcon, ListChecks, MessageSquareText, RotateCcw, Siren, Wrench } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { ProductionIncident } from '@shared/domain/model';
import { NOTE_MAX, incidentTimeline, isWarOpen, reportText, revertibleSuspect, statusDue, statusEveryMinutes, statusMessage } from '@shared/domain/delivery/war-room';
import type { TimelineEntry, TimelineKind } from '@shared/domain/delivery/war-room';
import { taskRoute } from '@shared/contracts/routes';
import { pageOf } from '@shared/kernel/page';
import { Button, Code, Disclosure, Field, Modal, Panel, Pill, Tag, TextArea, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { Pager } from '@/components/pager';
import { PremortemView } from '@/components/premortem';
import { useApp, useCloseOnNavigation } from '@/lib/app';
import { hrefFor, navigate } from '@/lib/router';
import { t } from '@/textos';

const w = t.warRoom;
const TIMELINE_PAGE = 10;

/** "22:40", no horário deste computador. */
const hour = (iso: string): string => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
/** "11/12". */
const day = (iso: string): string => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(iso));

const KIND_TONE: Record<TimelineKind, Tone> = {
  fired: 'danger',
  'release-live': 'info',
  detected: 'neutral',
  opened: 'neutral',
  task: 'info',
  note: 'neutral',
  update: 'ok',
  rollback: 'warn',
  hotfix: 'warn',
  audit: 'info',
  cleared: 'ok',
  closed: 'ok',
};

function SectionTitle({ id, icon, children, hint }: { id: string; icon: ReactNode; children: ReactNode; hint?: string }): ReactNode {
  return (
    <header className="flex flex-col gap-0.5 px-4 pt-3.5 pb-2">
      <h2 id={id} className="flex items-center gap-1.5 font-heading text-base font-semibold">
        {icon}
        {children}
      </h2>
      {hint ? <p className="text-caption text-muted-foreground">{hint}</p> : null}
    </header>
  );
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard?.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/* -------------------------------------------------------- o que fazer agora */

function Actions({ incident }: { incident: ProductionIncident }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const id = useId();
  const a = w.actions;
  const [busy, setBusy] = useState<'rollback' | 'hotfix' | 'card' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const open = isWarOpen(incident);
  const suspect = revertibleSuspect(snapshot, incident);
  const rollback = suspect?.rollback;
  const task = incident.taskId ? snapshot.tasks.find((each) => each.id === incident.taskId) : undefined;
  const hotfixTask = incident.war?.hotfixTaskId ? snapshot.tasks.find((each) => each.id === incident.war!.hotfixTaskId) : undefined;

  async function run(kind: 'rollback' | 'hotfix' | 'card'): Promise<void> {
    setBusy(kind);
    try {
      if (kind === 'rollback' && suspect) {
        await api.rollbackRelease(suspect.id);
        notify(a.rollbackStarted(suspect.name));
      } else if (kind === 'hotfix') {
        const { taskId } = await api.startHotfix({ incidentId: incident.id });
        const made = snapshot.tasks.find((each) => each.id === taskId);
        notify(t.hotfix.started(made ? (made.repositories[0]?.branch ?? '') : ''));
        navigate(taskRoute(made ?? { id: taskId }));
      } else if (kind === 'card') {
        await api.makeIncidentCard(incident.id);
        notify(t.incidents.made(incident.alarm));
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  }

  return (
    <Panel aria-labelledby={id} className="gap-0 py-0">
      <SectionTitle id={id} icon={<Wrench aria-hidden className="size-4 text-muted-foreground" />}>
        {a.title}
      </SectionTitle>
      <div className="flex flex-col gap-3 px-4 pb-4">
        {open ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 rounded-md border border-border p-3">
              {suspect && !rollback ? (
                <Button variant="secondary" icon={<RotateCcw aria-hidden className="size-4" />} busy={busy === 'rollback'} disabled={busy !== null} onClick={() => setConfirming(true)}>
                  {a.rollback(suspect.name)}
                </Button>
              ) : rollback ? (
                <Pill tone={rollback.status === 'failed' ? 'danger' : rollback.status === 'done' ? 'ok' : 'warn'}>{a.rollingBack(rollback.status)}</Pill>
              ) : (
                <p className="text-sm text-muted-foreground">{a.noRelease}</p>
              )}
              <p className="text-caption text-muted-foreground">{a.rollbackHint}</p>
            </div>
            <div className="flex flex-col gap-1.5 rounded-md border border-border p-3">
              {hotfixTask ? (
                <a href={hrefFor(taskRoute(hotfixTask))} className="inline-flex items-center gap-1.5 text-sm font-medium underline underline-offset-2">
                  <GitBranch aria-hidden className="size-4" />
                  {a.openHotfix}
                </a>
              ) : (
                <Button variant="secondary" icon={<GitBranch aria-hidden className="size-4" />} busy={busy === 'hotfix'} disabled={busy !== null} onClick={() => void run('hotfix')}>
                  {a.hotfix}
                </Button>
              )}
              <p className="text-caption text-muted-foreground">{a.hotfixHint}</p>
            </div>
          </div>
        ) : null}
        {confirming && suspect ? (
          <div role="alertdialog" aria-label={a.rollback(suspect.name)} className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3">
            <p className="text-sm">{a.rollbackConfirm(suspect.name)}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="primary" busy={busy === 'rollback'} onClick={() => void run('rollback')}>
                {a.rollback(suspect.name)}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy === 'rollback'} onClick={() => setConfirming(false)}>
                {t.common.cancel}
              </Button>
            </div>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {task ? (
            <a href={hrefFor(taskRoute(task))} className="text-sm font-medium underline underline-offset-2">
              {a.openTask}
            </a>
          ) : open ? (
            <Button size="sm" variant="ghost" busy={busy === 'card'} disabled={busy !== null} onClick={() => void run('card')}>
              {a.makeCard}
            </Button>
          ) : null}
          {incident.link ? (
            <a href={incident.link} target="_blank" rel="noopener noreferrer" className="text-sm font-medium underline underline-offset-2">
              {t.incidents.openSource[incident.source ?? 'cloudwatch']}
            </a>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}

/* ----------------------------------------------------------- linha do tempo */

function TimelineItem({ entry, showDay }: { entry: TimelineEntry; showDay: boolean }): ReactNode {
  const { snapshot } = useApp();
  const task = entry.taskId ? snapshot.tasks.find((each) => each.id === entry.taskId) : undefined;
  return (
    <li className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-3 px-4 py-2.5">
      <time dateTime={entry.at} className="pt-0.5 text-right font-mono text-caption tabular-nums text-muted-foreground">
        {showDay ? <span className="block">{day(entry.at)}</span> : null}
        {hour(entry.at)}
      </time>
      <div className="flex min-w-0 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Pill tone={KIND_TONE[entry.kind]}>{w.timeline.kind[entry.kind]}</Pill>
          {entry.by ? <span className="text-caption text-muted-foreground">{w.timeline.by(entry.by)}</span> : null}
          {task ? (
            <a href={hrefFor(taskRoute(task))} className="text-caption text-muted-foreground underline underline-offset-2">
              {task.title}
            </a>
          ) : null}
        </span>
        <p className={cx('text-sm break-words', entry.kind === 'note' ? 'whitespace-pre-wrap' : undefined)}>{entry.text}</p>
      </div>
    </li>
  );
}

function NoteForm({ incident }: { incident: ProductionIncident }): ReactNode {
  const { api, notify } = useApp();
  const id = useId();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const tooLong = text.length > NOTE_MAX;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!text.trim() || tooLong) return;
    setBusy(true);
    try {
      await api.addIncidentNote(incident.id, text);
      setText('');
      notify(w.note.added);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-2 border-t border-border px-4 py-3">
      <Field label={w.note.label} htmlFor={id} hint={tooLong ? w.note.tooLong(NOTE_MAX) : undefined}>
        <TextArea id={id} grow value={text} onChange={(event) => setText(event.target.value)} placeholder={w.note.placeholder} className="min-h-16" aria-invalid={tooLong || undefined} />
      </Field>
      <div>
        <Button type="submit" size="sm" variant="primary" busy={busy} disabled={!text.trim() || tooLong}>
          {w.note.add}
        </Button>
      </div>
    </form>
  );
}

function Timeline({ incident }: { incident: ProductionIncident }): ReactNode {
  const { snapshot } = useApp();
  const id = useId();
  const entries = useMemo(() => incidentTimeline(snapshot, incident), [snapshot, incident]);
  // Os mais novos primeiro, para o que acabou de acontecer estar à vista.
  const newest = useMemo(() => [...entries].reverse(), [entries]);
  const [page, setPage] = useState(0);
  const shown = pageOf(newest, page, TIMELINE_PAGE);
  const days = new Set(entries.map((entry) => day(entry.at)));
  return (
    <Panel aria-labelledby={id} className="gap-0 py-0">
      <SectionTitle id={id} icon={<HistoryIcon aria-hidden className="size-4 text-muted-foreground" />} hint={w.timeline.hint}>
        {w.timeline.title}
      </SectionTitle>
      {isWarOpen(incident) ? <NoteForm incident={incident} /> : null}
      {shown.items.length > 0 ? (
        <ol className="divide-y divide-border border-t border-border">
          {shown.items.map((entry, index) => (
            <TimelineItem key={`${entry.at}-${entry.kind}-${index}`} entry={entry} showDay={days.size > 1} />
          ))}
        </ol>
      ) : (
        <p className="px-4 pb-4 text-sm text-muted-foreground">{w.timeline.empty}</p>
      )}
      <Pager label={w.timeline.page} page={shown} onPage={setPage} className="border-t border-border px-4 py-2" />
    </Panel>
  );
}

/* ------------------------------------------------------ mensagem para o time */

function StatusPanel({ incident }: { incident: ProductionIncident }): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const id = useId();
  const s = w.status;
  const every = statusEveryMinutes(snapshot.variables);
  const message = statusMessage(snapshot, incident, every, now);
  const due = statusDue(incident, every, now);
  const last = incident.war?.updates[0];

  async function send(): Promise<void> {
    const copied = await copy(message);
    try {
      await api.incidentStatusSent(incident.id, message);
      notify(copied ? s.copied : message);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <Panel aria-labelledby={id} className={cx('gap-0 py-0', due?.due ? 'ring-2 ring-warning/60' : undefined)}>
      <SectionTitle id={id} icon={<MessageSquareText aria-hidden className="size-4 text-muted-foreground" />} hint={s.hint}>
        {s.title}
      </SectionTitle>
      <div className="flex flex-col gap-3 px-4 pb-4">
        {due?.due ? (
          <p role="status" className="text-sm font-medium text-warning">
            {s.due}
          </p>
        ) : null}
        <pre className="max-h-64 overflow-auto rounded-md border border-border bg-muted/50 p-3 font-sans text-sm whitespace-pre-wrap">{message}</pre>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button size="sm" variant={due?.due ? 'primary' : 'secondary'} icon={<ClipboardCopy aria-hidden className="size-4" />} onClick={() => void send()}>
            {s.copy}
          </Button>
          <span className="text-caption text-muted-foreground">
            {last ? s.sentAt(last.at) : s.never}
            {due && !due.due ? ` · ${s.nextAt(due.next)}` : null}
          </span>
        </div>
      </div>
    </Panel>
  );
}

/* --------------------------------------------------------- fechar o incidente */

function ClosePanel({ incident }: { incident: ProductionIncident }): ReactNode {
  const { api, notify } = useApp();
  const id = useId();
  const field = useId();
  const c = w.close;
  const [open, setOpen] = useState(false);
  const [impact, setImpact] = useState('');
  const [busy, setBusy] = useState(false);
  const firing = !incident.clearedAt;

  async function close(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    try {
      await api.closeIncident(incident.id, impact.trim() ? { impact } : {});
      notify(c.done);
      setOpen(false);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel aria-labelledby={id} className="gap-0 py-0">
      <SectionTitle id={id} icon={<ListChecks aria-hidden className="size-4 text-muted-foreground" />} hint={w.actions.closeHint}>
        {c.title}
      </SectionTitle>
      <div className="px-4 pb-4">
        {open ? (
          <form onSubmit={(event) => void close(event)} className="flex flex-col gap-3">
            {firing ? <p className="text-sm text-warning">{c.stillFiring}</p> : null}
            <Field label={c.impactLabel} htmlFor={field} hint={c.hint}>
              <TextArea id={field} grow value={impact} onChange={(event) => setImpact(event.target.value)} placeholder={c.impactPlaceholder} className="min-h-16" />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" variant="primary" busy={busy}>
                {c.confirm}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
                {c.cancel}
              </Button>
            </div>
          </form>
        ) : (
          <Button size="sm" variant={firing ? 'secondary' : 'primary'} onClick={() => setOpen(true)}>
            {w.actions.close}
          </Button>
        )}
      </div>
    </Panel>
  );
}

/* --------------------------------------------------- relatório pós-incidente */

function ReportPanel({ incident }: { incident: ProductionIncident }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const id = useId();
  const r = w.report;
  const report = incident.war?.report;
  const [busy, setBusy] = useState(false);
  const timeline = useMemo(() => incidentTimeline(snapshot, incident), [snapshot, incident]);
  if (!report) return null;
  const waiting = report.actions.filter((action) => !action.taskId);

  async function makeCards(): Promise<void> {
    setBusy(true);
    try {
      await api.makeIncidentActionCards(incident.id);
      notify(r.madeCards(waiting.length));
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel aria-labelledby={id} className="gap-0 py-0">
      <SectionTitle id={id} icon={<FileText aria-hidden className="size-4 text-muted-foreground" />} hint={r.hint}>
        {r.title}
      </SectionTitle>
      {report.status === 'writing' ? (
        <p className="px-4 pb-4 text-sm text-muted-foreground" aria-live="polite">
          {r.writing}
        </p>
      ) : (
        <div className="flex flex-col gap-4 px-4 pb-4">
          <p className="text-caption text-muted-foreground">{report.by === 'ai' ? r.byAi : r.byRules}</p>
          <dl className="grid gap-3 text-sm md:grid-cols-3">
            {[
              [r.summaryTitle, report.summary],
              [r.impactTitle, report.impact],
              [r.causeTitle, report.cause],
            ].map(([title, text]) => (
              <div key={title} className="flex flex-col gap-1 rounded-md border border-border p-3">
                <dt className="text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">{title}</dt>
                <dd className="break-words">{text}</dd>
              </div>
            ))}
          </dl>
          {report.lessons.length > 0 ? (
            <div className="flex flex-col gap-1">
              <h3 className="text-sm font-semibold">{r.lessonsTitle}</h3>
              <ul className="list-disc pl-5 text-sm">
                {report.lessons.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">{r.actionsTitle}</h3>
            {report.actions.length > 0 ? (
              <ul className="flex flex-col divide-y divide-border rounded-md border border-border text-sm">
                {report.actions.map((action) => {
                  const task = action.taskId ? snapshot.tasks.find((each) => each.id === action.taskId) : undefined;
                  return (
                    <li key={action.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                      <span className="min-w-0 flex-1 break-words">
                        {action.title}
                        {action.why ? <span className="text-muted-foreground"> · {action.why}</span> : null}
                      </span>
                      {task ? (
                        <a href={hrefFor(taskRoute(task))} className="inline-flex items-center gap-1.5 text-caption font-medium underline underline-offset-2">
                          <Pill tone="ok">{task.cardId !== undefined ? t.common.card(task.cardId) : r.cardMade}</Pill>
                          {r.openCard}
                        </a>
                      ) : null}
                      {action.problem ? <span className="w-full text-caption text-destructive">{action.problem}</span> : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{r.noActions}</p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {waiting.length > 0 ? (
              <Button size="sm" variant="primary" busy={busy} onClick={() => void makeCards()}>
                {busy ? r.makingCards : r.makeCards(waiting.length)}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="secondary"
              icon={<ClipboardCopy aria-hidden className="size-4" />}
              onClick={() => void copy(reportText(incident, timeline)).then((ok) => notify(ok ? r.copied : reportText(incident, timeline)))}
            >
              {r.copy}
            </Button>
          </div>
        </div>
      )}
    </Panel>
  );
}

/* ----------------------------------------------------------------- a tela */

function Facts({ incident }: { incident: ProductionIncident }): ReactNode {
  const id = useId();
  const i = t.incidents;
  const logs = incident.logs.filter((each) => each.count > 0);
  return (
    <Panel aria-labelledby={id} className="gap-0 py-0">
      <SectionTitle id={id} icon={<Siren aria-hidden className="size-4 text-destructive" />}>
        {w.alarmTitle}
      </SectionTitle>
      <div className="flex flex-col gap-2 px-4 pb-4 text-sm">
        {incident.reason ? <p className="break-words text-muted-foreground">{incident.reason}</p> : null}
        <p>
          {incident.cause ? (
            <>
              {i.cause(incident.cause.release)}
              {incident.cause.suspect ? <span className="text-muted-foreground">, {i.causeCommit(incident.cause.suspect.sha, incident.cause.suspect.subject)}</span> : null}
            </>
          ) : (
            <span className="text-muted-foreground">{i.noCause}</span>
          )}
        </p>
        {logs.length > 0 ? (
          <Disclosure summary={i.seeLogs}>
            <ul className="flex flex-col gap-2">
              {logs.map((each) => (
                <li key={each.group} className="flex min-w-0 flex-col gap-1">
                  <Code className="w-fit max-w-full truncate">{each.group}</Code>
                  {each.samples.map((line, index) => (
                    <pre key={index} className="max-h-24 overflow-auto rounded-md bg-muted/60 px-2 py-1 font-mono text-caption whitespace-pre-wrap break-all">
                      {line}
                    </pre>
                  ))}
                </li>
              ))}
            </ul>
          </Disclosure>
        ) : (
          <p className="text-muted-foreground">{i.noErrors}</p>
        )}
      </div>
    </Panel>
  );
}

/** O pré-mortem da Subida que provavelmente causou o erro: a sala de guerra já abre com ele. */
function CausePremortem({ incident }: { incident: ProductionIncident }): ReactNode {
  const { snapshot } = useApp();
  const release = incident.cause ? (snapshot.releases ?? []).find((each) => each.id === incident.cause?.releaseId) : undefined;
  if (!release?.premortem) return null;
  return (
    <Panel className="px-4 py-4">
      <PremortemView premortem={release.premortem} heading={t.premortem.inWar} />
    </Panel>
  );
}

/**
 * A sala de guerra de um erro em produção, num modal por cima da Sala: o que fazer agora (reverter,
 * hotfix), a linha do tempo, a mensagem para o time e, ao fechar, o relatório.
 * "Abrir a sala de guerra" abre a sala, quando ela ainda não está aberta. Ir para uma tarefa daqui fecha o modal.
 */
export function IncidentDialog({ incidentId }: { incidentId: string }): ReactNode {
  const { close, snapshot } = useApp();
  const incident = (snapshot.incidents ?? []).find((each) => each.id === incidentId);
  useCloseOnNavigation();
  return (
    <Modal title={incident ? w.screenTitle(incident.alarm) : w.title} kind="danger" onClose={close} width="xl">
      {incident ? <WarRoom incident={incident} /> : <p className="text-muted-foreground">{w.notFound}</p>}
    </Modal>
  );
}

function WarRoom({ incident }: { incident: ProductionIncident }): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const incidentId = incident.id;
  const [opening, setOpening] = useState(false);

  const system = incident.systemId ? snapshot.systems.find((each) => each.id === incident.systemId) : undefined;
  const closed = Boolean(incident.war?.closedAt);
  const end = incident.war?.closedAt ?? incident.clearedAt;
  const minutes = Math.max(0, Math.round(((end ? new Date(end).getTime() : now.getTime()) - new Date(incident.since).getTime()) / 60_000));

  // Ainda esperando a pessoa: criar o card (e chamar o agente) ou deixar de lado, também daqui.
  const waiting = incident.status === 'new' && !incident.clearedAt;
  const [deciding, setDeciding] = useState<'make' | 'ignore' | null>(null);
  async function decide(kind: 'make' | 'ignore'): Promise<void> {
    setDeciding(kind);
    try {
      if (kind === 'make') {
        await api.makeIncidentCard(incidentId);
        notify(t.incidents.made(incident.alarm));
      } else {
        await api.ignoreIncident(incidentId);
        notify(t.incidents.ignored(incident.alarm));
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setDeciding(null);
    }
  }

  async function openRoom(): Promise<void> {
    setOpening(true);
    try {
      await api.openWarRoom(incidentId);
      notify(w.opened(incident.alarm));
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setOpening(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex flex-wrap items-center gap-2">
          <Pill tone={closed ? 'ok' : 'danger'}>{closed ? w.state.closed : w.state.open}</Pill>
          <span className="rounded-sm border border-border px-1.5 text-caption text-muted-foreground">{t.incidents.source[incident.source ?? 'cloudwatch']}</span>
          {system ? <Tag>{system.name}</Tag> : null}
          <span className="text-sm text-muted-foreground">{end ? w.lasted(minutes) : w.inAlarm(minutes)}</span>
          {incident.clearedAt && !closed ? <Pill tone="ok">{t.incidents.cleared(incident.clearedAt)}</Pill> : null}
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {waiting ? (
            <>
              <Button variant="ghost" busy={deciding === 'ignore'} disabled={deciding !== null} onClick={() => void decide('ignore')}>
                {t.incidents.ignore}
              </Button>
              <Button variant="primary" busy={deciding === 'make'} disabled={deciding !== null} onClick={() => void decide('make')}>
                {t.incidents.make}
              </Button>
            </>
          ) : null}
          {!incident.war ? (
            <Button variant={waiting ? 'secondary' : 'primary'} busy={opening} onClick={() => void openRoom()}>
              {w.open}
            </Button>
          ) : null}
        </span>
      </div>
      {!incident.war ? <p className="text-sm text-muted-foreground">{w.hint}</p> : null}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          {closed ? <ReportPanel incident={incident} /> : <Actions incident={incident} />}
          <Timeline incident={incident} />
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          {incident.war && !closed ? <StatusPanel incident={incident} /> : null}
          <Facts incident={incident} />
          <CausePremortem incident={incident} />
          {incident.war && (!closed || !incident.war.report) ? <ClosePanel incident={incident} /> : null}
        </div>
      </div>
    </div>
  );
}
