import { CalendarClock, Download, GitBranch, Search } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ENVIRONMENT_ORDER } from '@shared/domain/model';
import type { AuditApproval, AuditEntry, EnvironmentId, PromotionStatus } from '@shared/domain/model';
import { auditCsv, filterAudit, isFailure, isLanding } from '@shared/domain/delivery/audit';
import { environmentsBoard } from '@shared/domain/delivery/environments';
import type { EnvironmentColumn, SystemEnvironments } from '@shared/domain/delivery/environments';
import { dayAndTime, dayLabel, timeAgo } from '@shared/presentation/format/dates';
import { taskRoute } from '@shared/contracts/routes';
import { toLocalDateString } from '@shared/kernel/time';
import { Button, Code, EmptyNote, Panel, PanelHeader, Pill, ScreenHeader, Segmented, TextInput } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { EnvironmentDrift } from '@/components/environment-drift';
import { DependenciesPanel } from '@/components/dependencies';
import { PrEnvironmentsPanel } from '@/components/pr-environments';
import { useApp } from '@/lib/app';
import { hrefFor } from '@/lib/router';
import { HelpTip } from '@/components/help';
import { t } from '@/textos';

const MOVING_TONE: Partial<Record<PromotionStatus, Tone>> = {
  scheduled: 'neutral',
  reviewing: 'warn',
  'review-blocked': 'danger',
  'pr-open': 'warn',
  'waiting-pipeline': 'warn',
  'pipeline-running': 'info',
  'pipeline-failed': 'danger',
};

/** Quantas tarefas no ar cada coluna mostra antes do "e mais". */
const LIVE_SHOWN = 6;
/** Quantos registros o histórico mostra de cada vez. */
const AUDIT_PAGE = 40;

const taskHref = (id: string, cardId?: number): string => hrefFor(taskRoute({ id, cardId }));

function Column({ column, now }: { column: EnvironmentColumn; now: Date }): ReactNode {
  const e = t.environments;
  const where = t.environment[column.environment];
  const previous = ENVIRONMENT_ORDER[ENVIRONMENT_ORDER.indexOf(column.environment) - 1];
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3 rounded-md border border-border bg-background/40 p-4">
      <header className="flex flex-col gap-0.5">
        <h3 id={headingId} className="font-heading text-sm font-semibold">
          {where}
        </h3>
        <span className="text-caption text-muted-foreground">
          {column.lastLanding ? e.lastLanding(timeAgo(column.lastLanding.at, now)) : e.neverLanded}
        </span>
      </header>

      {column.branches.length > 0 ? (
        <ul className="flex flex-col gap-1" aria-label={e.branch}>
          {column.branches.map((branch) => (
            <li key={branch.repository} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <GitBranch aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="font-medium">{branch.repository}</span>
              {branch.branch ? <Code className="text-muted-foreground">{branch.branch}</Code> : <span className="text-caption text-muted-foreground">{e.noBranch}</span>}
              {branch.run ? (
                branch.run.url ? (
                  <a href={branch.run.url} target="_blank" rel="noreferrer" className="text-caption underline">
                    {e.run[branch.run.status]}
                  </a>
                ) : (
                  <span className="text-caption text-muted-foreground">{e.run[branch.run.status]}</span>
                )
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {column.moving.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-caption font-medium text-muted-foreground">{e.moving}</span>
          <ul className="flex flex-col gap-1.5">
            {column.moving.map(({ task, status, scheduledFor }) => (
              <li key={task.id} className="flex flex-col items-start gap-1">
                <a href={taskHref(task.id, task.cardId)} className="text-sm font-medium hover:underline">
                  {task.title}
                </a>
                {status === 'scheduled' && scheduledFor ? (
                  <Pill tone="neutral" icon={<CalendarClock aria-hidden className="size-3.5 text-muted-foreground" />}>
                    {dayAndTime(scheduledFor, now)}
                  </Pill>
                ) : (
                  <Pill tone={MOVING_TONE[status] ?? 'neutral'}>{t.promotionStatus[status]}</Pill>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <span className="text-caption font-medium text-muted-foreground">{column.live.length > 0 ? e.live(column.live.length) : e.nothingLive}</span>
        {column.live.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {column.live.slice(0, LIVE_SHOWN).map(({ task, at }) => (
              <li key={task.id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <a href={taskHref(task.id, task.cardId)} className="min-w-0 hover:underline">
                  {task.title}
                </a>
                {task.cardId === undefined ? null : <Code className="text-muted-foreground">{task.cardId}</Code>}
                {at ? <span className="text-caption text-muted-foreground">{e.since(dayLabel(new Date(at), now))}</span> : null}
              </li>
            ))}
            {column.live.length > LIVE_SHOWN ? <li className="text-caption text-muted-foreground">{e.more(column.live.length - LIVE_SHOWN)}</li> : null}
          </ul>
        ) : null}
      </div>

      {previous && column.waiting.length > 0 ? (
        <p className="text-caption text-muted-foreground">
          <Pill tone="warn">{e.waiting(column.waiting.length, t.environment[previous])}</Pill>
        </p>
      ) : null}
    </section>
  );
}

function SystemRow({ board, now }: { board: SystemEnvironments; now: Date }): ReactNode {
  return (
    <div className="flex flex-col gap-3 px-5 pb-5">
      <h3 className="font-heading text-sm font-semibold text-muted-foreground">{board.system?.name ?? t.environments.noSystem}</h3>
      <div className="grid gap-3 md:grid-cols-3">
        {board.columns.map((column) => (
          <Column key={column.environment} column={column} now={now} />
        ))}
      </div>
    </div>
  );
}

function SideBySide(): ReactNode {
  const { snapshot, now, systemId } = useApp();
  const boards = environmentsBoard(snapshot, systemId);
  return (
    <Panel>
      <PanelHeader title={t.environments.side} />
      {boards.length === 0 ? (
        <EmptyNote>{t.environments.empty}</EmptyNote>
      ) : (
        boards.map((board) => <SystemRow key={board.system?.id ?? 'none'} board={board} now={now} />)
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------- histórico */

/** O que um registro diz, numa frase. */
export function auditWhat(entry: AuditEntry): string {
  const a = t.audit.what;
  const where = t.environment[entry.environment];
  if (entry.kind === 'consent') return a.consent;
  if (entry.kind === 'client-validation') return entry.status === 'approved' ? a.clientApproved : a.clientRejected;
  if (entry.kind === 'release') return a.release[entry.status] ?? a.other(entry.status, where);
  return a.promotion[entry.status]?.(where) ?? a.other(entry.status, where);
}

export function auditWho(entry: AuditEntry): string {
  const h = t.audit.how;
  const by = entry.by ?? t.audit.you;
  if (entry.how === 'azure') return h.azure;
  if (entry.how === 'recovered') return h.recovered;
  if (entry.how === 'schedule') return h.schedule(by);
  return h.person(by);
}

export function approvalText(approval: AuditApproval): string {
  const p = t.audit.approval;
  if (approval.kind === 'pull-request') return p['pull-request'];
  return p[approval.kind](approval.by);
}

function entryTone(entry: AuditEntry): Tone {
  if (isFailure(entry) || entry.status === 'rejected') return 'danger';
  if (isLanding(entry) || entry.status === 'approved' || entry.kind === 'consent') return 'ok';
  if (entry.status === 'canceled' || entry.status === 'not-started') return 'neutral';
  return 'info';
}

function AuditItem({ entry, now }: { entry: AuditEntry; now: Date }): ReactNode {
  const approvals = (entry.approvals ?? []).filter((approval, index, all) => all.findIndex((other) => approvalText(other) === approvalText(approval)) === index);
  return (
    <li className="flex flex-col gap-1.5 px-5 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <time dateTime={entry.at} className="w-[6.5rem] shrink-0 text-sm font-semibold">
          {dayAndTime(entry.at, now)}
        </time>
        <Pill tone={entryTone(entry)}>{auditWhat(entry)}</Pill>
        {entry.release ? <Code className="text-muted-foreground">{entry.release}</Code> : null}
      </div>
      <div className="flex flex-col gap-1 text-sm sm:pl-[7.25rem]">
        <span className="flex flex-wrap gap-x-3 gap-y-0.5">
          {entry.tasks.map((task) => (
            <a key={task.id} href={taskHref(task.id, task.cardId)} className="hover:underline">
              {task.cardId === undefined ? null : <Code className="mr-1.5 text-muted-foreground">{task.cardId}</Code>}
              {task.title}
            </a>
          ))}
        </span>
        <span className="text-muted-foreground">
          {t.audit.by}: {auditWho(entry)}
          {entry.repositories && entry.repositories.length > 0 ? ` · ${entry.repositories.join(', ')}` : ''}
        </span>
        {approvals.length > 0 ? (
          <ul className="flex flex-col gap-0.5">
            {approvals.map((approval) => (
              <li key={`${approval.kind}-${approval.taskId ?? ''}-${approval.by}`} className="text-muted-foreground">
                <span className="text-foreground">{approvalText(approval)}</span>
                {approval.at ? ` · ${dayAndTime(approval.at, now).toLowerCase()}` : ''}
                {approval.evidence ? <span className="block text-caption italic">“{approval.evidence}”</span> : null}
              </li>
            ))}
          </ul>
        ) : entry.environment === 'prod' && isLanding(entry) ? (
          <span className="text-destructive">{t.audit.noApproval}</span>
        ) : null}
        {entry.problem ? <span className="text-destructive">{entry.problem}</span> : null}
        {entry.links && entry.links.length > 0 ? (
          <span className="flex flex-wrap gap-x-4 gap-y-0.5">
            {entry.links.map((link) => (
              <a key={link.url} href={link.url} target="_blank" rel="noreferrer" className="underline">
                {link.label}
              </a>
            ))}
          </span>
        ) : null}
      </div>
    </li>
  );
}

function download(name: string, text: string): void {
  // O BOM faz o Excel ler os acentos certos.
  const url = URL.createObjectURL(new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function History(): ReactNode {
  const { snapshot, now, systemId, notify } = useApp();
  const a = t.audit;
  const [environment, setEnvironment] = useState<EnvironmentId | 'all'>('all');
  const [show, setShow] = useState<'outcomes' | 'everything'>('everything');
  const [text, setText] = useState('');
  const [shown, setShown] = useState(AUDIT_PAGE);
  const searchId = useId();
  const all = snapshot.audit ?? [];
  const entries = useMemo(
    () => filterAudit(all, { environment, systemId, onlyOutcomes: show === 'outcomes', text }),
    [all, environment, systemId, show, text],
  );

  return (
    <Panel>
      <PanelHeader
        title={a.title}
        action={
          <Button
            size="sm"
            variant="secondary"
            disabled={entries.length === 0}
            icon={<Download aria-hidden />}
            onClick={() => {
              download(
                a.fileName(toLocalDateString(now)),
                auditCsv(entries, {
                  header: a.csvHeader,
                  environment: (each) => t.environment[each],
                  what: auditWhat,
                  how: auditWho,
                  approval: (approval) => [approvalText(approval), approval.evidence ? `“${approval.evidence}”` : ''].filter(Boolean).join(' '),
                }),
              );
              notify(a.exported);
            }}
          >
            {a.export}
          </Button>
        }
      />
      <p className="px-5 pb-3 text-muted-foreground">{a.intro}</p>
      {all.length === 0 ? (
        <EmptyNote>{a.empty}</EmptyNote>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 px-5 pb-3">
            <Segmented
              size="sm"
              label={a.environment}
              value={environment}
              onChange={(value) => {
                setEnvironment(value);
                setShown(AUDIT_PAGE);
              }}
              options={[{ value: 'all', label: a.all }, ...ENVIRONMENT_ORDER.map((each) => ({ value: each, label: t.environment[each] }))]}
            />
            <Segmented
              size="sm"
              label={a.show}
              value={show}
              onChange={(value) => {
                setShow(value);
                setShown(AUDIT_PAGE);
              }}
              options={[
                { value: 'everything', label: a.everything },
                { value: 'outcomes', label: a.outcomes },
              ]}
            />
            <label htmlFor={searchId} className="sr-only">
              {a.search}
            </label>
            <div className="relative min-w-0 flex-1 basis-56">
              <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <TextInput
                id={searchId}
                type="search"
                className="pl-9"
                placeholder={a.searchPlaceholder}
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  setShown(AUDIT_PAGE);
                }}
              />
            </div>
          </div>
          {entries.length === 0 ? (
            <EmptyNote>{a.emptyFiltered}</EmptyNote>
          ) : (
            <>
              <ul className="divide-y divide-border border-t border-border">
                {entries.slice(0, shown).map((entry) => (
                  <AuditItem key={entry.id} entry={entry} now={now} />
                ))}
              </ul>
              {entries.length > shown ? (
                <div className="flex justify-center px-5 py-3">
                  <Button size="sm" variant="ghost" onClick={() => setShown((current) => current + AUDIT_PAGE)}>
                    {a.more(Math.min(AUDIT_PAGE, entries.length - shown))}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </>
      )}
    </Panel>
  );
}

export function EnvironmentsScreen(): ReactNode {
  return (
    <>
      <ScreenHeader title={t.environments.title} help={<HelpTip topic="environments" />} intro={t.environments.intro} />
      <SideBySide />
      <PrEnvironmentsPanel />
      <EnvironmentDrift />
      <DependenciesPanel />
      <History />
    </>
  );
}
