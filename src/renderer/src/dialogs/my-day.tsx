import { ChevronLeft, ChevronRight, CircleCheck, Copy, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { HandoffResult, HoursResult } from '@shared/contracts/api';
import type { Task } from '@shared/domain/model';
import { dailyOf, dailyText, previousWorkday } from '@shared/domain/checkin/daily';
import { durationText, hoursOfDay, hoursText } from '@shared/domain/tasks/work-log';
import { weekNumbers } from '@shared/domain/tasks/week';
import { handoffCandidates, handoffDraft } from '@shared/domain/tasks/handoff';
import { teamPeople } from '@shared/domain/delivery/team';
import { dollarsOf } from '@shared/domain/tasks/cost';
import { parseLocalDate, toLocalDateString } from '@shared/kernel/time';
import { dayLabel, shortDate } from '@shared/presentation/format/dates';
import { Button, CancelButton, EmptyNote, Field, Modal, TextArea, TextInput, cx, useDismiss } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

const m = t.myDay;
const cardRef = (task: Pick<Task, 'cardId' | 'title'>): string => (task.cardId === undefined ? task.title : `#${task.cardId} ${task.title}`);

/** Uma mensagem de resultado numa linha: deu certo, ou o que o Azure disse. */
function Outcome({ ok, children }: { ok: boolean; children: ReactNode }): ReactNode {
  return (
    <p className={cx('flex items-start gap-1.5 text-caption', ok ? 'text-success' : 'text-destructive')}>
      {ok ? <CircleCheck aria-hidden className="mt-px size-3.5 shrink-0" /> : <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" />}
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

/** Para uma janela que só mostra: "Fechar", não "Cancelar". */
function CloseButton(): ReactNode {
  const dismiss = useDismiss();
  return (
    <Button variant="ghost" onClick={dismiss}>
      {t.common.close}
    </Button>
  );
}

/* --------------------------------------------------------------- a daily */

/** "Daily pronta": ontem, hoje e travado, num texto que a pessoa ajusta e copia. */
export function DailyDialog(): ReactNode {
  const { snapshot, now, close, notify } = useApp();
  const report = useMemo(() => dailyOf(snapshot, now), [snapshot, now]);
  const built = dailyText(report, now);
  const [text, setText] = useState(built);
  const edited = text !== built;

  async function copy(): Promise<void> {
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    notify(m.daily.copied);
  }

  return (
    <Modal
      title={m.daily.title}
      onClose={close}
      width="lg"
      footer={
        <>
          <CloseButton />
          <Button variant="primary" icon={<Copy aria-hidden className="size-4" />} onClick={() => void copy()} data-autofocus>
            {m.daily.copy}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{m.daily.intro}</p>
        <p className="text-caption text-muted-foreground" data-testid="daily-sources">
          {m.daily.sources(report.done.length, report.today.length, report.blocked.length)} · {capital(dayLabel(parseLocalDate(report.yesterday), now))} {shortDate(parseLocalDate(report.yesterday))}
        </p>
        <Field label={m.daily.label} htmlFor="daily-text" hint={edited ? m.daily.edited : undefined}>
          <TextArea id="daily-text" value={text} rows={18} className="text-sm leading-relaxed" onChange={(event) => setText(event.target.value)} />
        </Field>
        {edited ? (
          <Button size="sm" variant="ghost" className="self-start" icon={<RotateCcw aria-hidden className="size-3.5" />} onClick={() => setText(built)}>
            {m.daily.rebuild}
          </Button>
        ) : null}
      </div>
    </Modal>
  );
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/* ------------------------------------------------------- horas no card */

/** "Horas no card": o tempo de um dia em cada tarefa, conferido e mandado para o Completed Work. */
export function HoursDialog(): ReactNode {
  const { api, snapshot, now, close, notify, features } = useApp();
  const today = toLocalDateString(now);
  const yesterday = previousWorkday(snapshot.settings, now);
  const [day, setDay] = useState(today);
  const rows = useMemo(() => hoursOfDay(snapshot, day, now), [snapshot, day, now]);
  const [typed, setTyped] = useState<Record<string, string>>({});
  // Por dia e tarefa: trocar de dia não mistura os resultados.
  const [results, setResults] = useState<Record<string, HoursResult & { hours: number }>>({});
  const [busy, setBusy] = useState(false);

  const valueOf = (taskId: string, suggested: number, sent: boolean): string => typed[`${day}:${taskId}`] ?? (sent ? '' : suggested > 0 ? String(suggested) : '');
  const hoursOf = (raw: string): number => Number(raw.trim().replace(',', '.'));
  /** Vazio (nada a mandar) ou um número de 0 a 24, com vírgula ou ponto. */
  const validHours = (raw: string): boolean => raw.trim() === '' || (Number.isFinite(hoursOf(raw)) && hoursOf(raw) >= 0 && hoursOf(raw) <= 24);
  const sendable = rows.filter((row) => {
    const raw = valueOf(row.task.id, row.suggested, Boolean(row.sent));
    return row.hasCard && !results[`${day}:${row.task.id}`]?.ok && validHours(raw) && hoursOf(raw) > 0;
  });
  const total = sendable.reduce((sum, row) => sum + hoursOf(valueOf(row.task.id, row.suggested, Boolean(row.sent))), 0);

  async function send(): Promise<void> {
    setBusy(true);
    try {
      const entries = sendable.map((row) => ({ taskId: row.task.id, day, hours: hoursOf(valueOf(row.task.id, row.suggested, Boolean(row.sent))) }));
      const answer = await api.sendHours(entries);
      setResults((before) => ({
        ...before,
        ...Object.fromEntries(answer.map((result) => [`${day}:${result.taskId}`, { ...result, hours: entries.find((entry) => entry.taskId === result.taskId)?.hours ?? 0 }])),
      }));
      const ok = answer.filter((result) => result.ok).length;
      notify(ok === answer.length ? m.hours.sentAll(ok) : m.hours.someFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={m.hours.title}
      onClose={close}
      width="lg"
      footer={
        <>
          {total > 0 ? <span className="mr-auto text-sm text-muted-foreground">{m.hours.total(hoursText(total))}</span> : null}
          <CloseButton />
          <Button variant="primary" busy={busy} disabled={sendable.length === 0 || !features.cards} onClick={() => void send()} data-autofocus>
            {sendable.length === 0 ? m.hours.nothingToSend : m.hours.send(sendable.length)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{m.hours.intro}</p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label={m.hours.day} htmlFor="hours-day">
            <TextInput id="hours-day" type="date" max={today} value={day} onChange={(event) => event.target.value && setDay(event.target.value)} className="w-44" />
          </Field>
          <div className="flex gap-1.5 pb-0.5">
            <Button size="sm" variant={day === today ? 'secondary' : 'ghost'} aria-pressed={day === today} onClick={() => setDay(today)}>
              {capital(dayLabel(parseLocalDate(today), now))}
            </Button>
            <Button size="sm" variant={day === yesterday ? 'secondary' : 'ghost'} aria-pressed={day === yesterday} onClick={() => setDay(yesterday)}>
              {capital(dayLabel(parseLocalDate(yesterday), now))}
            </Button>
          </div>
        </div>
        {!features.cards ? <p className="rounded-md bg-muted px-3 py-2 text-sm">{m.hours.noAzure}</p> : null}
        {rows.length === 0 ? (
          <EmptyNote>{m.hours.empty}</EmptyNote>
        ) : (
          <ul className="flex flex-col divide-y divide-border rounded-md border border-border" aria-label={m.hours.title}>
            {rows.map((row) => {
              const key = `${day}:${row.task.id}`;
              const result = results[key];
              const problem = result && !result.ok ? result.said : !result && row.task.hours?.problem && !row.sent ? row.task.hours.problem.said : undefined;
              return (
                <li key={row.task.id} className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-start sm:gap-4" data-testid="hours-row">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium break-words">{cardRef(row.task)}</p>
                    <p className="mt-0.5 text-caption text-muted-foreground">
                      {m.hours.counted}: {row.minutes >= 1 ? durationText(row.minutes) : '—'}
                      {row.sent ? ` · ${m.hours.sent(hoursText(row.sent.hours))}` : ''}
                    </p>
                    {row.note ? (
                      <p className="mt-1 line-clamp-2 text-caption text-muted-foreground" title={row.note}>
                        <span className="font-medium text-foreground/80">{m.hours.said}:</span> {row.note}
                      </p>
                    ) : null}
                    {result?.ok ? <Outcome ok>{m.hours.history(result.hours, result.total ?? 0)}</Outcome> : null}
                    {problem ? <Outcome ok={false}>{m.hours.refused(problem)}</Outcome> : null}
                  </div>
                  {row.hasCard ? (
                    <label className="flex shrink-0 items-center gap-2 text-sm">
                      <span className="sr-only">{m.hours.hoursLabel(row.task.title)}</span>
                      <TextInput
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        aria-invalid={!validHours(valueOf(row.task.id, row.suggested, Boolean(row.sent))) || undefined}
                        value={valueOf(row.task.id, row.suggested, Boolean(row.sent)).replace('.', ',')}
                        disabled={busy || result?.ok}
                        placeholder="0"
                        onChange={(event) => setTyped((before) => ({ ...before, [key]: event.target.value }))}
                        className="w-24 text-right tabular-nums"
                      />
                      <span aria-hidden className="text-muted-foreground">h</span>
                    </label>
                  ) : (
                    <span className="shrink-0 self-start rounded bg-muted px-2 py-0.5 text-caption text-muted-foreground">{m.hours.noCard}</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {rows.some((row) => row.hasCard) ? <p className="text-caption text-muted-foreground">{m.hours.typeHint}</p> : null}
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------- a semana */

function Number_({ label, value, sub, testId }: { label: string; value: string; sub: string; testId: string }): ReactNode {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-md border border-border px-3 py-2.5" data-testid={testId}>
      <span className="text-caption font-medium text-muted-foreground">{label}</span>
      <span className="font-heading text-xl font-semibold tabular-nums">{value}</span>
      <span className="text-caption text-muted-foreground">{sub}</span>
    </div>
  );
}

/** Quantas concluídas aparecem por nome: o resto vira "e mais N". */
const CONCLUDED_SHOWN = 5;

/** "Minha semana em números": só para a pessoa. */
export function WeekDialog(): ReactNode {
  const { snapshot, now, close } = useApp();
  const [offset, setOffset] = useState(0);
  const week = useMemo(() => weekNumbers(snapshot, now, offset), [snapshot, now, offset]);
  const w = m.week;
  const money = (credits: number): string => t.cost.money(dollarsOf(credits));
  const biggest = Math.max(...week.byKind.map((kind) => kind.minutes), 1);

  return (
    <Modal title={w.title} onClose={close} width="lg" footer={<CloseButton />}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">{w.intro}</p>
          <div className="flex items-center gap-1">
            <Button size="sm" variant="ghost" aria-label={w.previous} title={w.previous} icon={<ChevronLeft aria-hidden className="size-4" />} onClick={() => setOffset(offset - 1)} />
            <span className="min-w-28 text-center text-sm font-medium tabular-nums" aria-live="polite" data-testid="week-range">
              {offset === 0 ? w.thisWeek : w.range(shortDate(parseLocalDate(week.from)), shortDate(parseLocalDate(week.to)))}
            </span>
            <Button size="sm" variant="ghost" aria-label={w.next} title={w.next} disabled={offset >= 0} icon={<ChevronRight aria-hidden className="size-4" />} onClick={() => setOffset(offset + 1)} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <Number_ testId="week-time" label={w.time} value={week.minutes >= 1 ? durationText(week.minutes) : '0 h'} sub={w.timeSub(week.byKind.reduce((sum, kind) => sum + kind.tasks, 0))} />
          <Number_ testId="week-concluded" label={w.concluded} value={String(week.concluded.length)} sub={w.concludedSub} />
          <Number_ testId="week-ai" label={w.ai} value={money(week.ai.credits)} sub={w.aiSub(week.ai.jobs)} />
          <Number_ testId="week-releases" label={w.releases} value={String(week.releases.total)} sub={w.releasesSub(week.releases.clean, week.releases.total)} />
        </div>

        <section aria-labelledby="week-kinds" className="flex flex-col gap-2">
          <h3 id="week-kinds" className="text-sm font-semibold">
            {w.byKind} <span className="font-normal text-muted-foreground">{w.byKindHint}</span>
          </h3>
          {week.byKind.length === 0 ? (
            <p className="text-sm text-muted-foreground">{w.noTime}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {week.byKind.map((kind) => (
                <li key={kind.type || 'none'} className="grid grid-cols-[minmax(6rem,9rem)_1fr_auto] items-center gap-3 text-sm">
                  <span className="truncate font-medium" title={kind.type || w.noKind}>
                    {kind.type || w.noKind}
                  </span>
                  <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(4, (kind.minutes / biggest) * 100)}%` }} />
                  </span>
                  <span className="text-right text-caption text-muted-foreground tabular-nums">
                    {durationText(kind.minutes)} · {Math.round((kind.minutes / Math.max(week.minutes, 1)) * 100)}% · {w.kindTasks(kind.tasks)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="week-stuck" className="flex flex-col gap-2">
          <h3 id="week-stuck" className="text-sm font-semibold">
            {w.stuck} <span className="font-normal text-muted-foreground">{w.stuckHint}</span>
          </h3>
          {week.stuck.length === 0 ? (
            <p className="text-sm text-muted-foreground">{w.noStuck}</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {week.stuck.map((item) => (
                <li key={item.task.id} className="flex items-start gap-2 text-sm">
                  <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
                  <span className="min-w-0">
                    <span className="font-medium">{cardRef(item.task)}</span>
                    <span className="text-muted-foreground">: {item.why ?? w.stuckTime(durationText(item.minutes))}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="week-saved" className="flex flex-col gap-1">
          <h3 id="week-saved" className="text-sm font-semibold">
            {w.saved}
          </h3>
          <p className="text-sm text-muted-foreground">{w.savedLine(week.ai.jobs, week.ai.tasks, money(week.ai.credits))}</p>
          {week.releases.total > 0 ? <p className="text-sm text-muted-foreground">{w.releasesLine(week.releases.clean, week.releases.withProblem, week.releases.failed)}</p> : null}
        </section>

        {week.concluded.length > 0 ? (
          <section aria-labelledby="week-done" className="flex flex-col gap-1">
            <h3 id="week-done" className="text-sm font-semibold">
              {w.concludedList}
            </h3>
            <ul className="flex flex-col gap-1 text-sm">
              {week.concluded.slice(0, CONCLUDED_SHOWN).map((task) => (
                <li key={task.id} className="flex items-start gap-2">
                  <CircleCheck aria-hidden className="mt-0.5 size-3.5 shrink-0 text-success" />
                  {cardRef(task)}
                </li>
              ))}
              {week.concluded.length > CONCLUDED_SHOWN ? <li className="pl-5.5 text-muted-foreground">{w.more(week.concluded.length - CONCLUDED_SHOWN)}</li> : null}
            </ul>
          </section>
        ) : null}
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------- passagem de bastão */

/** Quantas tarefas aparecem de cada vez: cada uma tem um resumo para ler. */
const HANDOFF_PAGE = 4;

/** "Passar o bastão": o resumo de cada tarefa e os cards para um colega. */
export function HandoffDialog(): ReactNode {
  const { api, snapshot, now, close, notify, features } = useApp();
  const h = m.handoff;
  const candidates = useMemo(() => handoffCandidates(snapshot), [snapshot]);
  const [frozen] = useState(() => candidates);
  const people = useMemo(() => {
    const seen = new Map<string, string>();
    for (const person of teamPeople(snapshot.team)) {
      const email = person.branches.find((branch) => branch.authorEmail)?.authorEmail;
      seen.set(email ?? person.name, person.name);
    }
    return [...seen.entries()];
  }, [snapshot.team]);
  const [to, setTo] = useState('');
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(frozen.filter((task) => task.cardId !== undefined).map((task) => task.id)));
  const [summaries, setSummaries] = useState<Record<string, { text: string; by: 'ai' | 'rules' }>>(() =>
    Object.fromEntries(frozen.map((task) => [task.id, { text: handoffDraft(snapshot, task, now), by: 'rules' as const }])),
  );
  const [page, setPage] = useState(0);
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Record<string, HandoffResult>>({});

  const pages = Math.max(1, Math.ceil(frozen.length / HANDOFF_PAGE));
  const shown = frozen.slice(page * HANDOFF_PAGE, page * HANDOFF_PAGE + HANDOFF_PAGE);
  const sending = frozen.filter((task) => chosen.has(task.id) && task.cardId !== undefined && !results[task.id]?.ok);
  const who = to.trim();

  function toggle(taskId: string, on: boolean): void {
    setChosen((before) => {
      const next = new Set(before);
      if (on) next.add(taskId);
      else next.delete(taskId);
      return next;
    });
  }

  async function writeWithAi(): Promise<void> {
    setWriting(true);
    try {
      const drafts = await api.draftHandoff([...chosen], who || h.toPlaceholder, { ai: true });
      setSummaries((before) => ({ ...before, ...Object.fromEntries(drafts.map((draft) => [draft.taskId, { text: draft.summary, by: draft.by }])) }));
    } finally {
      setWriting(false);
    }
  }

  async function handOff(): Promise<void> {
    setBusy(true);
    try {
      const answer = await api.handOff({ to: who, items: sending.map((task) => ({ taskId: task.id, summary: summaries[task.id]?.text ?? '' })) });
      setResults((before) => ({ ...before, ...Object.fromEntries(answer.map((result) => [result.taskId, result])) }));
      const ok = answer.filter((result) => result.ok).length;
      notify(ok === answer.length ? h.done(ok, who) : h.someFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={h.title}
      onClose={close}
      width="xl"
      footer={
        <>
          {Object.values(results).some((result) => result.ok) ? <CloseButton /> : <CancelButton />}
          <Button variant="primary" busy={busy} disabled={!who || sending.length === 0 || writing || !features.cards} onClick={() => void handOff()}>
            {who ? h.confirm(sending.length, who) : h.pick}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{h.intro}</p>
        <Field label={h.to} htmlFor="handoff-to" hint={h.toHint}>
          <TextInput id="handoff-to" type="email" list="handoff-people" autoComplete="off" value={to} placeholder={h.toPlaceholder} onChange={(event) => setTo(event.target.value)} className="max-w-sm" data-autofocus />
          <datalist id="handoff-people">
            {people.map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </datalist>
        </Field>
        {frozen.length === 0 ? (
          <EmptyNote>{h.empty}</EmptyNote>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {h.tasks} <span className="font-normal text-muted-foreground">({chosen.size}/{frozen.length})</span>
              </h3>
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="ghost" onClick={() => setChosen(new Set(frozen.filter((task) => task.cardId !== undefined).map((task) => task.id)))}>
                  {h.selectAll}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setChosen(new Set())}>
                  {h.selectNone}
                </Button>
                {features.ai ? (
                  <Button size="sm" busy={writing} disabled={chosen.size === 0} icon={<Sparkles aria-hidden className="size-3.5" />} title={h.withAiHint} onClick={() => void writeWithAi()}>
                    {writing ? h.writing : h.withAi}
                  </Button>
                ) : null}
              </div>
            </div>
            <p className="rounded-md bg-muted px-3 py-2 text-caption">{h.review}</p>
            <ul className="flex flex-col gap-3">
              {shown.map((task) => {
                const result = results[task.id];
                const summary = summaries[task.id];
                const id = `handoff-${task.id}`;
                const disabled = task.cardId === undefined || result?.ok;
                return (
                  <li key={task.id} className={cx('flex flex-col gap-2 rounded-md border border-border p-3', disabled && 'opacity-75')} data-testid="handoff-row">
                    <label className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        className="mt-1 size-4 shrink-0 accent-primary"
                        checked={chosen.has(task.id) && task.cardId !== undefined}
                        disabled={disabled}
                        onChange={(event) => toggle(task.id, event.target.checked)}
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium break-words">{cardRef(task)}</span>
                        <span className="text-caption text-muted-foreground">
                          {task.cardId === undefined ? h.noCard : summary?.by === 'ai' ? h.byAi : h.byRules}
                        </span>
                      </span>
                    </label>
                    {task.cardId !== undefined ? (
                      <>
                        <label htmlFor={id} className="sr-only">
                          {h.summaryLabel(task.title)}
                        </label>
                        <TextArea
                          id={id}
                          grow
                          value={summary?.text ?? ''}
                          disabled={busy || result?.ok || !chosen.has(task.id)}
                          onChange={(event) => setSummaries((before) => ({ ...before, [task.id]: { text: event.target.value, by: before[task.id]?.by ?? 'rules' } }))}
                          className="min-h-20 text-[0.8125rem]"
                        />
                      </>
                    ) : null}
                    {result ? <Outcome ok={result.ok}>{result.ok ? h.passed(who) : h.refused(result.said ?? '')}</Outcome> : null}
                  </li>
                );
              })}
            </ul>
            {pages > 1 ? (
              <nav aria-label={h.tasks} className="flex items-center justify-between gap-2">
                <Button size="sm" variant="ghost" disabled={page === 0} icon={<ChevronLeft aria-hidden className="size-4" />} onClick={() => setPage(page - 1)}>
                  {h.previous}
                </Button>
                <span className="text-caption text-muted-foreground tabular-nums" aria-live="polite">
                  {h.page(page * HANDOFF_PAGE + 1, Math.min(frozen.length, (page + 1) * HANDOFF_PAGE), frozen.length)}
                </span>
                <Button size="sm" variant="ghost" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
                  {h.next}
                  <ChevronRight aria-hidden className="size-4" />
                </Button>
              </nav>
            ) : null}
          </>
        )}
      </div>
    </Modal>
  );
}
