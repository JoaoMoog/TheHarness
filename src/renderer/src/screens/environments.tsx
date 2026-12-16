import { Download, Search } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ENVIRONMENT_ORDER } from '@shared/domain/model';
import type { AuditApproval, AuditEntry, EnvironmentId } from '@shared/domain/model';
import { auditCsv, filterAudit, isFailure, isLanding } from '@shared/domain/delivery/audit';
import { dayAndTime, timeAgo } from '@shared/presentation/format/dates';
import { taskRoute } from '@shared/contracts/routes';
import { toLocalDateString } from '@shared/kernel/time';
import { Button, Code, EmptyNote, Panel, PanelHeader, Pill, ScreenHeader, Segmented, TextInput } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { DependenciesPanel } from '@/components/dependencies';
import { PrEnvironmentsPanel } from '@/components/pr-environments';
import { useApp } from '@/lib/app';
import { useFold } from '@/lib/remembered';
import { hrefFor } from '@/lib/router';
import { HelpTip } from '@/components/help';
import { t } from '@/textos';

/** Quantos registros o histórico mostra de cada vez. */
const AUDIT_PAGE = 15;

const taskHref = (id: string, cardId?: number): string => hrefFor(taskRoute({ id, cardId }));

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
  const [open, setOpen] = useFold('ambientes:historico', false);
  const searchId = useId();
  const bodyId = useId();
  const all = snapshot.audit ?? [];
  const lastAt = all.reduce<string | undefined>((latest, entry) => (!latest || entry.at > latest ? entry.at : latest), undefined);
  const entries = useMemo(
    () => filterAudit(all, { environment, systemId, onlyOutcomes: show === 'outcomes', text }),
    [all, environment, systemId, show, text],
  );

  return (
    <Panel>
      <PanelHeader
        title={a.title}
        fold={{ open, onToggle: setOpen, controls: bodyId }}
        summary={lastAt ? <span className="text-caption text-muted-foreground">{a.last(timeAgo(lastAt, now))}</span> : null}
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
      {open ? (
        <div id={bodyId}>
          <p className="max-w-prose px-5 pb-3 text-sm text-muted-foreground">{a.intro}</p>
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
        </div>
      ) : null}
    </Panel>
  );
}

export function EnvironmentsScreen(): ReactNode {
  return (
    <>
      <ScreenHeader title={t.environments.title} help={<HelpTip topic="environments" />} intro={t.environments.intro} />
      <DependenciesPanel />
      <PrEnvironmentsPanel />
      <History />
    </>
  );
}
