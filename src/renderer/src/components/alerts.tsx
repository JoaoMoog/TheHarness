import {
  Bell,
  BellOff,
  Check,
  CheckCheck,
  CircleDot,
  Database,
  ExternalLink,
  GitPullRequest,
  Inbox,
  ListTodo,
  Monitor,
  ShieldCheck,
  SquareKanban,
  Undo2,
  Workflow,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { alertSections, unreadAlerts } from '@shared/domain/control/alerts';
import type { Alert, AlertFilter, AlertSection, AlertTarget } from '@shared/domain/control/alerts';
import { AREA_OF, DONE_AREAS, canUndo, doneByDay, filterDone } from '@shared/domain/control/done';
import type { DoneArea, DoneEntry } from '@shared/domain/control/done';
import { clock, dayLabel, timeAgo } from '@shared/presentation/format/dates';
import { pageOf } from '@shared/kernel/page';
import { taskRoute } from '@shared/contracts/routes';
import { Button, Modal, Pill, Segmented, ToneIcon, closeDialogThen, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { ListSearch, Pager } from '@/components/pager';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip } from '@/components/ui/tooltip';
import { useApp, useDayLog } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';
import { NeedsMeTab, useNeedsMe } from '@/components/needs-me';
import { ApprovalInbox, useApprovals } from '@/components/approval-inbox';

/**
 * A caixa do sino: "Precisa de mim" (tudo o que espera a pessoa, num lugar só,
 * desde a 0.29.0), o histórico dos avisos e "O que o Maestro fez por você",
 * numa janela só, em três abas. As regras ficam em `domain/control/alerts` e
 * `domain/control/done`; aqui, só como mostrar.
 */

const a = t.alerts;
const d = t.done;

/** Quantos avisos cada grupo mostra antes de "Mostrar mais", e quantos a mais a cada clique. */
const GROUP_FIRST = 4;
const GROUP_STEP = 10;
/** Quantos registros cabem numa página da linha do tempo. */
const DONE_PAGE = 8;

export type AlertsTab = 'approve' | 'needs' | 'alerts' | 'done';

/* ------------------------------------------------------------- o sino */

/**
 * O sino do cabeçalho: abre a caixa "Precisa de mim", e mostra quantas coisas
 * esperam a pessoa (o que aprovar, revisar, os prazos, as novidades e os avisos não lidos).
 */
export function AlertsButton(): ReactNode {
  const { open } = useApp();
  const count = useNeedsMe().length;
  const label = t.needsMe.buttonCount(count);
  return (
    <Tooltip label={label}>
      <Button aria-label={label} onClick={() => open({ kind: 'alerts' })} className="relative w-9 px-0" data-alerts-button data-tour="alerts">
        <Bell aria-hidden className="size-4" />
        {count > 0 ? (
          <span
            aria-hidden
            className="absolute -top-1.5 -right-1.5 grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full bg-destructive px-1 text-[0.6875rem] leading-none font-semibold text-destructive-foreground tabular-nums ring-2 ring-card"
          >
            {count > 99 ? '99+' : count}
          </span>
        ) : null}
      </Button>
    </Tooltip>
  );
}

/* ------------------------------------------------------------ a janela */

export function AlertsDialog({ tab: first }: { tab?: AlertsTab }): ReactNode {
  const { snapshot, close } = useApp();
  const approvals = useApprovals().length;
  // O sino abre no que espera aprovação, quando há; senão, em "Precisa de mim".
  const [tab, setTab] = useState<AlertsTab>(first ?? (approvals > 0 ? 'approve' : 'needs'));
  const unread = unreadAlerts(snapshot).length;
  const needs = useNeedsMe().length;
  return (
    <Modal title={t.needsMe.boxTitle} onClose={close} width="lg">
      <Tabs value={tab} onValueChange={(value) => setTab(value as AlertsTab)} className="flex flex-col gap-4">
        <TabsList className="-mt-1 min-w-0 overflow-x-auto [scrollbar-width:none] [&>button]:relative [&>button]:shrink-0 [&>button]:whitespace-nowrap">
          <TabsTrigger value="approve">
            <ShieldCheck aria-hidden />
            {t.consent.tab}
            {approvals > 0 ? (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-xs text-primary-foreground tabular-nums">
                <span aria-hidden>{approvals}</span>
                <span className="sr-only">{t.consent.tabCount(approvals)}</span>
              </span>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="needs">
            <Inbox aria-hidden />
            {t.needsMe.title}
            {needs > 0 ? (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-foreground px-1.5 text-xs text-background tabular-nums">
                <span aria-hidden>{needs}</span>
                <span className="sr-only">{t.needsMe.buttonCount(needs)}</span>
              </span>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="alerts">
            <Bell aria-hidden />
            {a.tabs.alerts}
            {unread > 0 ? (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-foreground px-1.5 text-xs text-background tabular-nums">
                <span aria-hidden>{unread}</span>
                <span className="sr-only">{a.buttonCount(unread)}</span>
              </span>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="done">
            <Undo2 aria-hidden />
            {a.tabs.done}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="approve">
          <ApprovalInbox />
        </TabsContent>
        <TabsContent value="needs">
          <NeedsMeTab alerts={<AlertsTabBody />} />
        </TabsContent>
        <TabsContent value="alerts">
          <AlertsTabBody />
        </TabsContent>
        <TabsContent value="done">
          <DoneTimeline />
        </TabsContent>
      </Tabs>
    </Modal>
  );
}

/* ------------------------------------------------------------ os avisos */

const TONE: Record<Alert['tone'], Tone> = { danger: 'danger', warn: 'warn', info: 'info' };

function AlertsTabBody(): ReactNode {
  const { snapshot, api, notify } = useApp();
  const anyUnread = (snapshot.alerts ?? []).some((alert) => !alert.readAt);
  // Abre em "Não lidos" quando há o que ler; senão, no histórico inteiro.
  const [filter, setFilter] = useState<AlertFilter>(() => (unreadAlerts(snapshot).length > 0 ? 'unread' : 'all'));
  const sections = useMemo(() => alertSections(snapshot, filter), [snapshot, filter]);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{a.hint}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented
          size="sm"
          label={a.filter.label}
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'unread', label: a.filter.unread },
            { value: 'all', label: a.filter.all },
          ]}
        />
        <Button size="sm" variant="ghost" icon={<CheckCheck aria-hidden className="size-4" />} disabled={!anyUnread} onClick={() => void api.markAlertsRead('all')}>
          {a.readAll}
        </Button>
      </div>
      {sections.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">{filter === 'unread' ? a.emptyUnread : a.emptyAll}</p>
      ) : (
        <div className="flex flex-col gap-5">
          {sections.map((section) => (
            <AlertGroupView key={section.group} section={section} onMute={(muted) => notify(muted ? a.muted(a.group[section.group]) : a.unmuted(a.group[section.group]))} />
          ))}
        </div>
      )}
      <p className="text-caption text-muted-foreground">{a.kept}</p>
    </div>
  );
}

function AlertGroupView({ section, onMute }: { section: AlertSection; onMute: (muted: boolean) => void }): ReactNode {
  const { api } = useApp();
  const [shown, setShown] = useState(GROUP_FIRST);
  const name = a.group[section.group];
  const headingId = `alerts-${section.group}`;
  const rest = section.alerts.length - shown;
  const unreadIds = section.alerts.filter((alert) => !alert.readAt).map((alert) => alert.id);
  return (
    <section aria-labelledby={headingId} className={cx('flex flex-col gap-2', section.muted && 'text-muted-foreground')}>
      <header className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
        <div className="min-w-0 sm:flex-1">
          <h3 id={headingId} className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            {name}
            {section.unread > 0 ? <span className="rounded-full bg-primary/15 px-2 text-xs font-medium text-primary tabular-nums">{section.unread}</span> : null}
            {section.muted ? <Pill tone="neutral" icon={<BellOff aria-hidden className="size-3.5" />}>{a.mutedTag}</Pill> : null}
          </h3>
          <p className="text-caption text-muted-foreground">{section.muted ? a.muteHint(name) : a.groupHint[section.group]}</p>
        </div>
        <div className="-ml-2 flex flex-wrap items-center gap-1 sm:ml-0 sm:shrink-0">
          {unreadIds.length > 0 ? (
            <Button size="sm" variant="ghost" onClick={() => void api.markAlertsRead(unreadIds)}>
              {a.readGroup}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            icon={section.muted ? <Bell aria-hidden className="size-4" /> : <BellOff aria-hidden className="size-4" />}
            aria-label={`${section.muted ? a.unmute : a.mute}: ${name}`}
            onClick={() => {
              void api.muteAlertGroup(section.group, !section.muted);
              onMute(!section.muted);
            }}
          >
            {section.muted ? a.unmute : a.mute}
          </Button>
        </div>
      </header>
      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
        {section.alerts.slice(0, shown).map((alert) => (
          <AlertRow key={alert.id} alert={alert} />
        ))}
      </ul>
      {rest > 0 || shown > GROUP_FIRST ? (
        <div className="flex gap-2">
          {rest > 0 ? (
            <Button size="sm" variant="ghost" onClick={() => setShown((count) => count + GROUP_STEP)}>
              {a.more(Math.min(rest, GROUP_STEP))}
            </Button>
          ) : null}
          {shown > GROUP_FIRST ? (
            <Button size="sm" variant="ghost" onClick={() => setShown(GROUP_FIRST)}>
              {a.less}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function AlertRow({ alert }: { alert: Alert }): ReactNode {
  const { api, now } = useApp();
  const go = useGo();
  const unread = !alert.readAt;
  return (
    <li className={cx('flex items-start gap-3 px-3 py-2.5', unread ? 'bg-primary/[0.04]' : 'bg-card')}>
      <span className="mt-0.5 flex shrink-0 items-center gap-1.5">
        <span aria-hidden className={cx('size-1.5 rounded-full', unread ? 'bg-primary' : 'bg-transparent')} />
        <ToneIcon tone={TONE[alert.tone]} />
      </span>
      <button
        type="button"
        className="min-w-0 flex-1 cursor-pointer rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        onClick={(event) => {
          if (unread) void api.markAlertsRead([alert.id]);
          if (alert.target) go(alert.target, event.currentTarget);
        }}
      >
        {unread ? <span className="sr-only">{a.unread}: </span> : null}
        <span className={cx('block text-sm break-words', unread ? 'font-semibold text-foreground' : 'font-medium text-foreground/90')}>{alert.title}</span>
        <span className="block text-sm break-words text-muted-foreground">{alert.body}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
          <time dateTime={alert.at}>{timeAgo(alert.at, now)}</time>
          {alert.system ? (
            <span className="inline-flex items-center gap-1">
              <Monitor aria-hidden className="size-3" />
              {a.fromWindows}
            </span>
          ) : null}
        </span>
      </button>
      <Tooltip label={unread ? a.markRead : a.markUnread}>
        <button
          type="button"
          aria-label={`${unread ? a.markRead : a.markUnread}: ${alert.title}`}
          onClick={() => void (unread ? api.markAlertsRead([alert.id]) : api.markAlertUnread(alert.id))}
          className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          {unread ? <Check aria-hidden className="size-4" /> : <CircleDot aria-hidden className="size-4" />}
        </button>
      </Tooltip>
    </li>
  );
}

/** Para onde um aviso leva: o detalhe por cima (como na Sala), uma tela, ou o check-in do dia. */
export function useGo(): (target: AlertTarget, from: Element) => void {
  const { open } = useApp();
  const dayLog = useDayLog();
  return (target, from) => {
    if (target.kind === 'screen') closeDialogThen(from, () => navigate({ screen: target.screen }));
    else if (target.kind === 'pipeline') closeDialogThen(from, () => navigate({ screen: 'pipelines', pipelineId: target.pipelineId }));
    else if (target.kind === 'day-log') closeDialogThen(from, dayLog);
    else if (target.kind === 'incident') open({ kind: 'incident', incidentId: target.incidentId });
    else open({ kind: 'peek', target });
  };
}

/* --------------------------------------------- o que o Maestro fez */

const AREA_ICON: Record<DoneArea, LucideIcon> = { code: GitPullRequest, cards: SquareKanban, pipelines: Workflow, tasks: ListTodo, data: Database };

/** "Hoje", "Ontem", "Quinta · 10/12". */
function dayHeading(day: string, now: Date): string {
  const [year, month, date] = day.split('-').map(Number);
  const at = new Date(year!, month! - 1, date!);
  const label = dayLabel(at, now);
  if (label === 'hoje') return d.today;
  if (label === 'ontem') return d.yesterday;
  return `${label.charAt(0).toUpperCase()}${label.slice(1)} · ${String(date).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
}

export function DoneTimeline(): ReactNode {
  const { snapshot, now } = useApp();
  const [area, setArea] = useState<DoneArea | 'all'>('all');
  const [text, setText] = useState('');
  const [undoable, setUndoable] = useState(false);
  const [page, setPage] = useState(0);
  const all = snapshot.doneForYou ?? [];
  const found = useMemo(() => filterDone(all, { area, text, undoable }, snapshot), [all, area, text, undoable, snapshot]);
  const shown = pageOf(found, page, DONE_PAGE);
  const days = doneByDay(shown.items);
  const reset = (): void => setPage(0);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{d.hint}</p>
      {all.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">{d.empty}</p>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <ListSearch
              label={d.search}
              value={text}
              onChange={(value) => {
                setText(value);
                reset();
              }}
              className="w-full"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Segmented
                size="sm"
                label={d.areaLabel}
                value={area}
                onChange={(value) => {
                  setArea(value);
                  reset();
                }}
                options={(['all', ...DONE_AREAS] as const).map((value) => ({ value, label: d.area[value] }))}
              />
              <label className="inline-flex cursor-pointer items-center gap-2 text-caption text-muted-foreground">
                <input
                  type="checkbox"
                  checked={undoable}
                  onChange={(event) => {
                    setUndoable(event.target.checked);
                    reset();
                  }}
                  className="size-4 accent-primary"
                />
                {d.onlyUndoable}
              </label>
            </div>
          </div>
          {found.length === 0 ? (
            <p className="rounded-md border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">{d.noMatch}</p>
          ) : (
            <div className="flex flex-col gap-4">
              {days.map(({ day, entries }) => (
                <section key={day} aria-label={dayHeading(day, now)} className="flex flex-col gap-2">
                  <h3 className="text-caption font-semibold tracking-wide text-muted-foreground uppercase">{dayHeading(day, now)}</h3>
                  <ol className="relative flex flex-col gap-0 border-l border-border pl-0">
                    {entries.map((entry) => (
                      <DoneRow key={entry.id} entry={entry} />
                    ))}
                  </ol>
                </section>
              ))}
            </div>
          )}
          <Pager label={d.title} page={shown} onPage={setPage} />
        </>
      )}
    </div>
  );
}

function DoneRow({ entry }: { entry: DoneEntry }): ReactNode {
  const { snapshot, api, notify } = useApp();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const Icon = AREA_ICON[AREA_OF[entry.kind]];
  const task = entry.taskId ? snapshot.tasks.find((candidate) => candidate.id === entry.taskId) : undefined;
  const undoable = canUndo(entry, snapshot);

  async function undo(): Promise<void> {
    setBusy(true);
    try {
      await api.undoDone(entry.id);
      const after = (api.getSnapshot().doneForYou ?? []).find((each) => each.id === entry.id);
      if (after?.undoneAt) notify(d.undone);
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  return (
    <li className="relative flex gap-3 py-2 pl-5">
      <span aria-hidden className="absolute top-2.5 -left-3 grid size-6 place-items-center rounded-full border border-border bg-card text-muted-foreground">
        <Icon className="size-3.5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
          <span className="font-medium text-foreground/80">{d.who[entry.kind]}</span>
          <time dateTime={entry.at}>{clock(new Date(entry.at))}</time>
        </p>
        <p className={cx('text-sm break-words', entry.undoneAt && 'text-muted-foreground line-through decoration-muted-foreground/60')}>{entry.text}</p>
        {entry.taskTitle ? (
          task ? (
            <a
              href="#"
              onClick={(event) => {
                event.preventDefault();
                closeDialogThen(event.currentTarget, () => navigate(taskRoute(task)));
              }}
              className="w-fit max-w-full truncate text-caption text-primary hover:underline"
            >
              {entry.taskTitle}
            </a>
          ) : (
            <span className="text-caption text-muted-foreground">{entry.taskTitle}</span>
          )
        ) : null}
        {entry.undoProblem && !entry.undoneAt ? <p className="text-caption text-warning">{d.undoFailed(entry.undoProblem)}</p> : null}
        {asking && entry.undo ? (
          <div role="group" aria-label={d.confirmTitle} className="mt-1 flex flex-col gap-2 rounded-md border border-border bg-muted/60 p-3">
            <p className="text-sm font-medium">{d.confirmTitle}</p>
            <p className="text-caption text-muted-foreground">{d.confirm[entry.undo.kind]}</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setAsking(false)} disabled={busy}>
                {t.common.cancel}
              </Button>
              <Button size="sm" variant="primary" busy={busy} onClick={() => void undo()} data-autofocus>
                {busy ? d.undoing : d.confirmButton}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-start">
        {entry.url ? (
          <a
            href={entry.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-caption font-medium text-primary hover:bg-muted"
            aria-label={`${d.see}: ${entry.text}`}
          >
            {d.see}
            <ExternalLink aria-hidden className="size-3.5" />
          </a>
        ) : null}
        {entry.undoneAt ? (
          <Pill tone="ok">{d.undone}</Pill>
        ) : undoable ? (
          asking ? null : (
            <Button size="sm" icon={<Undo2 aria-hidden className="size-4" />} onClick={() => setAsking(true)} aria-label={`${d.undo}: ${entry.text}`}>
              {d.undo}
            </Button>
          )
        ) : (
          <span className="px-1 py-1.5 text-caption whitespace-nowrap text-muted-foreground">{entry.undo ? d.tooLate : d.noUndo}</span>
        )}
      </div>
    </li>
  );
}
