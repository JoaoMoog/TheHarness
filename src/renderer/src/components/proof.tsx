import { FileSearch, FlaskConical, ListChecks, ShieldCheck, Trash2 } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { CheckItem, CheckStatus, ProofConnection, RehearsalTarget } from '@shared/domain/proof/model';
import { REHEARSAL_TARGETS } from '@shared/domain/proof/model';
import { checkCounts, rehearsingTargets, useCounts, useRows } from '@shared/domain/proof/proof-state';
import type { UseRow, UseStatus } from '@shared/domain/proof/proof-state';
import { pageOf } from '@shared/kernel/page';
import { dayAndTime, timeAgo } from '@shared/presentation/format/dates';
import { Button, Code, Disclosure, Panel, Pill, Segmented, Switch, Tag, cx } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { HelpTip } from '@/components/help';
import { Pager } from '@/components/pager';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/**
 * "Pôr à prova", em Ajustes › Conexões (`domain/proof`): o botão "Conferir de
 * verdade", as chaves do modo ensaio com o que ele segurou, e a lista do que
 * já rodou de verdade neste computador.
 */

type Part = 'check' | 'rehearsal' | 'use';

const upperFirst = (text: string): string => text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1);

const CHECK_TONE: Record<CheckStatus, Tone> = { ok: 'ok', warn: 'warn', fail: 'danger', skipped: 'neutral', running: 'info', waiting: 'neutral' };
const USE_TONE: Record<UseStatus, Tone> = { ok: 'ok', failed: 'danger', never: 'neutral', rehearsed: 'info' };

/** Quantas linhas por página nas listas que crescem. */
const HELD_PAGE = 5;
const USE_PAGE = 10;

/** A linha que fica na tela (0.128.0): quantas conferências falharam e se há ensaio ligado. */
export function ProofSummary(): ReactNode {
  const { snapshot } = useApp();
  const p = t.proof;
  const rehearsing = rehearsingTargets(snapshot.proof);
  const failed = snapshot.proof?.check?.items.filter((item) => item.status === 'fail').length ?? 0;
  return (
    <>
      {rehearsing.length > 0 ? <Pill tone="info">{p.rehearsal.banner(rehearsing.length)}</Pill> : null}
      {failed > 0 ? <Pill tone="danger">{p.failedShort(failed)}</Pill> : null}
    </>
  );
}

export function ProofPanel(): ReactNode {
  const { snapshot } = useApp();
  const p = t.proof;
  const [part, setPart] = useState<Part>('check');
  const rehearsing = rehearsingTargets(snapshot.proof);
  const failed = snapshot.proof?.check?.items.filter((item) => item.status === 'fail').length ?? 0;
  return (
    <Panel aria-labelledby="proof-title" className="gap-0 py-0">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-5 pt-4">
        <div className="min-w-0 flex-1 basis-72">
          <h2 id="proof-title" className="flex flex-wrap items-center gap-2 font-sans text-[0.9375rem] font-semibold">
            <ShieldCheck aria-hidden className="size-4 text-primary" />
            {p.title}
            <HelpTip topic="proof" />
            {rehearsing.length > 0 ? <Pill tone="info">{p.rehearsal.banner(rehearsing.length)}</Pill> : null}
          </h2>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">{p.intro}</p>
        </div>
      </header>
      <div className="px-5 pt-3">
        <Segmented
          label={p.title}
          value={part}
          onChange={setPart}
          options={[
            { value: 'check', label: failed > 0 ? `${p.tabs.check} (${failed})` : p.tabs.check, icon: <ShieldCheck aria-hidden /> },
            { value: 'rehearsal', label: rehearsing.length > 0 ? `${p.tabs.rehearsal} (${rehearsing.length})` : p.tabs.rehearsal, icon: <FlaskConical aria-hidden /> },
            { value: 'use', label: p.tabs.use, icon: <ListChecks aria-hidden /> },
          ]}
        />
      </div>
      <div className="pb-4">{part === 'check' ? <CheckPart /> : part === 'rehearsal' ? <RehearsalPart /> : <UsePart />}</div>
    </Panel>
  );
}

/* -------------------------------------------------------- a conferência */

const itemLabel = (item: CheckItem): string => (item.id.startsWith('database:') ? (item.label ? t.proof.check.database(item.label) : t.proof.connection.databases) : t.proof.check.label[item.id as keyof typeof t.proof.check.label]);

function CheckPart(): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const c = t.proof.check;
  const run = snapshot.proof?.check;
  const running = Boolean(run && !run.finishedAt);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const counts = run ? checkCounts(run.items) : null;
  const items = (run?.items ?? []).filter((item) => !onlyProblems || item.status === 'fail' || item.status === 'warn');
  // Agrupadas por conexão, na ordem em que a conferência as fez.
  const groups = useMemo(() => {
    const order: ProofConnection[] = [];
    const by = new Map<ProofConnection, CheckItem[]>();
    for (const item of items) {
      if (!by.has(item.connection)) {
        by.set(item.connection, []);
        order.push(item.connection);
      }
      by.get(item.connection)!.push(item);
    }
    return order.map((connection) => ({ connection, items: by.get(connection)! }));
  }, [items]);

  async function check(): Promise<void> {
    try {
      await api.checkForReal();
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <div className="flex flex-col gap-3 pt-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5">
        <Button variant="primary" icon={<ShieldCheck aria-hidden className="size-4" />} busy={running} onClick={() => void check()}>
          {running ? c.running : run ? c.again : c.button}
        </Button>
        <span className="text-caption text-muted-foreground" aria-live="polite">
          {run?.finishedAt ? c.at(timeAgo(run.finishedAt, now)) : run ? c.running : c.never}
        </span>
        {counts && !running ? <span className="text-sm">{c.summary(counts.ok, counts.warn, counts.fail, counts.skipped)}</span> : null}
      </div>
      <p className="max-w-prose px-5 text-caption text-muted-foreground">{c.explain}</p>

      {run ? (
        <>
          {(counts?.fail ?? 0) + (counts?.warn ?? 0) > 0 ? (
            <div className="px-5">
              <Button size="sm" variant="ghost" aria-pressed={onlyProblems} onClick={() => setOnlyProblems((value) => !value)}>
                {onlyProblems ? c.showAll : c.showOnlyProblems}
              </Button>
            </div>
          ) : null}
          <div className="flex flex-col border-t border-border">
            {groups.map((group) => (
              <section key={group.connection} aria-label={t.proof.connection[group.connection]} className="border-b border-border last:border-b-0">
                <h3 className="bg-muted/40 px-5 py-1.5 text-caption font-semibold text-muted-foreground">{t.proof.connection[group.connection]}</h3>
                <ul className="divide-y divide-border">
                  {group.items.map((item) => (
                    <CheckRow key={item.id} item={item} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      ) : null}

      <DiagnosticsRow />
    </div>
  );
}

function CheckRow({ item }: { item: CheckItem }): ReactNode {
  const c = t.proof.check;
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-1.5 px-5 py-2.5" data-check={item.id} data-status={item.status}>
      <div className="min-w-0 flex-1 basis-64">
        <p className="font-medium">{itemLabel(item)}</p>
        {item.status === 'fail' && item.reason ? (
          <p className="mt-0.5 text-sm">{item.reason}</p>
        ) : item.said ? (
          <p className="mt-0.5 text-sm text-muted-foreground">{item.said}</p>
        ) : null}
        {item.status === 'fail' && item.detail && item.detail !== item.reason ? (
          <Disclosure className="mt-1" summary={c.detailsShow}>
            <Code className="block rounded-md bg-muted px-2 py-1.5">{item.detail}</Code>
          </Disclosure>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {item.ms !== undefined && item.status !== 'skipped' ? <span className="text-caption text-muted-foreground tabular-nums">{c.took(item.ms)}</span> : null}
        <Pill tone={CHECK_TONE[item.status]}>{c.status[item.status]}</Pill>
      </div>
    </li>
  );
}

function DiagnosticsRow(): ReactNode {
  const { api, notify } = useApp();
  const d = t.proof.diagnostics;
  const [busy, setBusy] = useState(false);
  async function save(): Promise<void> {
    if (!api.saveDiagnostics) {
      notify(t.connections.diagnosticsDemo);
      return;
    }
    setBusy(true);
    try {
      await api.saveDiagnostics();
      notify(d.done);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mx-5 mt-1 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-border px-4 py-3">
      <p className="min-w-0 flex-1 basis-72 text-caption text-muted-foreground">{d.explain}</p>
      <Button size="sm" className="h-auto min-h-8 max-w-full py-1.5 whitespace-normal" icon={<FileSearch aria-hidden className="size-4" />} busy={busy} onClick={() => void save()}>
        {d.button}
      </Button>
    </div>
  );
}

/* ------------------------------------------------------------- o ensaio */

function RehearsalPart(): ReactNode {
  const { api, snapshot, now, notify } = useApp();
  const r = t.proof.rehearsal;
  const held = snapshot.proof?.rehearsed ?? [];
  const [page, setPage] = useState(0);
  const shown = pageOf(held, page, HELD_PAGE);
  const set = (target: RehearsalTarget, on: boolean): void => void api.setRehearsal(target, on).catch((error: unknown) => notify(String((error as Error)?.message ?? error)));
  return (
    <div className="flex flex-col gap-3 pt-3">
      <p className="max-w-prose px-5 text-sm text-muted-foreground">{r.explain}</p>
      <ul className="mx-5 divide-y divide-border rounded-md border border-border">
        {REHEARSAL_TARGETS.map((target) => (
          <RehearsalSwitch key={target} target={target} on={snapshot.proof?.rehearsal?.[target] === true} onChange={(on) => set(target, on)} />
        ))}
      </ul>

      <section aria-labelledby="proof-held-title" className="flex flex-col gap-2 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5">
          <h3 id="proof-held-title" className="font-semibold">
            {r.heldTitle}
          </h3>
          {held.length > 0 ? (
            <Button size="sm" variant="ghost" icon={<Trash2 aria-hidden className="size-4" />} onClick={() => void api.clearRehearsed()}>
              {r.clear}
            </Button>
          ) : null}
        </div>
        {held.length === 0 ? (
          <p className="px-5 text-sm text-muted-foreground">{r.heldEmpty}</p>
        ) : (
          <>
            <ul className="divide-y divide-border border-y border-border">
              {shown.items.map((entry) => (
                <li key={entry.id} className="flex flex-col gap-1 px-5 py-2.5" data-rehearsed={entry.feature}>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium">{upperFirst(entry.title)}</span>
                    {entry.times > 1 ? <Tag>{r.times(entry.times)}</Tag> : null}
                  </p>
                  {entry.details.length > 0 ? (
                    <ul className="flex flex-col gap-0.5 text-sm text-muted-foreground">
                      {entry.details.map((line, index) => (
                        <li key={index} className="[overflow-wrap:anywhere]">
                          {line}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <p className="text-caption text-muted-foreground">
                    {t.proof.connection[entry.target]} · {dayAndTime(entry.lastAt ?? entry.at, now)}
                  </p>
                </li>
              ))}
            </ul>
            <Pager className="px-5" label={r.heldTitle} page={shown} onPage={setPage} />
          </>
        )}
      </section>
    </div>
  );
}

function RehearsalSwitch({ target, on, onChange }: { target: RehearsalTarget; on: boolean; onChange: (on: boolean) => void }): ReactNode {
  const id = useId();
  const r = t.proof.rehearsal;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3" data-rehearsal={target}>
      <span id={id} className="min-w-0 flex-1 basis-64 text-sm">
        <span className="sr-only">{r.switchLabel(t.proof.connection[target])}: </span>
        {r.target[target]}
      </span>
      <span className="flex items-center gap-3">
        <Pill tone={on ? 'info' : 'neutral'}>{on ? r.on : r.off}</Pill>
        <Switch checked={on} onChange={onChange} labelledBy={id} />
      </span>
    </li>
  );
}

/* --------------------------------------------- o que já rodou de verdade */

type UseFilter = 'all' | 'never' | 'failed' | 'ok';

function UsePart(): ReactNode {
  const { snapshot, now } = useApp();
  const u = t.proof.use;
  const rows = useMemo(() => useRows(snapshot.proof), [snapshot.proof]);
  const counts = useCounts(rows);
  const [filter, setFilter] = useState<UseFilter>('all');
  const [page, setPage] = useState(0);
  const chosen = rows.filter((row) => filter === 'all' || (filter === 'never' ? row.status === 'never' || row.status === 'rehearsed' : row.status === filter));
  const shown = pageOf(chosen, page, USE_PAGE);
  return (
    <div className="flex flex-col gap-3 pt-3">
      <p className="max-w-prose px-5 text-sm text-muted-foreground">{u.explain}</p>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5">
        <Segmented
          size="sm"
          label={u.title}
          value={filter}
          onChange={(next) => {
            setFilter(next);
            setPage(0);
          }}
          options={(['all', 'never', 'failed', 'ok'] as const).map((value) => ({ value, label: u.filter[value] }))}
        />
        <span className="text-caption text-muted-foreground">{u.counts(counts.ok, counts.failed, counts.never + counts.rehearsed)}</span>
      </div>
      {chosen.length === 0 ? (
        <p className="px-5 text-sm text-muted-foreground">{u.empty}</p>
      ) : (
        <>
          <ul className="divide-y divide-border border-y border-border">
            {shown.items.map((row) => (
              <UseLine key={row.feature} row={row} now={now} />
            ))}
          </ul>
          <Pager className="px-5" label={u.title} page={shown} onPage={setPage} />
        </>
      )}
    </div>
  );
}

function UseLine({ row, now }: { row: UseRow; now: Date }): ReactNode {
  const u = t.proof.use;
  return (
    <li className={cx('flex flex-wrap items-start gap-x-4 gap-y-1.5 px-5 py-2.5')} data-feature={row.feature} data-status={row.status}>
      <div className="min-w-0 flex-1 basis-64">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium">{u.feature[row.feature]}</span>
          {row.writes ? <Tag>{u.writes}</Tag> : null}
        </p>
        <p className="mt-0.5 text-caption text-muted-foreground">
          {t.proof.connection[row.connection]}
          {row.lastAt ? ` · ${u.last(timeAgo(row.lastAt, now))}` : ''}
        </p>
        {row.status === 'failed' && row.use.lastProblem ? <p className="mt-1 text-sm [overflow-wrap:anywhere]">{row.use.lastProblem}</p> : null}
      </div>
      <Pill tone={USE_TONE[row.status]}>{u.status[row.status]}</Pill>
    </li>
  );
}
