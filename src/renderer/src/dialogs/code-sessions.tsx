import { Bot, Check, Clock, FolderGit2, Inbox, FileCode2, GitCommitHorizontal, Link2, MessageSquare, MessageSquarePlus, RefreshCw, SquareKanban, Terminal, Undo2, X } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { LinkedCodeSession } from '@shared/domain/vscode/sessions';
import { bigWithoutCard, fileName, sessionHeadline, systemOfSession } from '@shared/domain/vscode/sessions';
import { calendarDaysBetween, toLocalDateString } from '@shared/kernel/time';
import { halfHours, realDayFrom } from '@shared/domain/vscode/real-time';
import { pageOf } from '@shared/kernel/page';
import { taskRoute } from '@shared/contracts/routes';
import { sessionCard, sessionComment } from '@shared/presentation/textos-sessoes';
import { dayLabel } from '@shared/presentation/format/dates';
import { Button, Code, Disclosure, Modal, Pill, Segmented, Select, closeDialogThen, cx, useDismiss } from '@/components/kit';
import { Pager } from '@/components/pager';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * "Sessões do VS Code": as sessões do Copilot (chat, modo agente, janela de
 * agentes, Copilot CLI) dos últimos 14 dias, cada uma com o repositório, a
 * branch, os commits, a tarefa e o card, e o pedido do Teams. Uma sessão grande
 * sem card pede uma resposta: criar o card (o rascunho de sempre, só o
 * "Criar" manda para o Azure), ligar a uma tarefa, ou "não precisa de card".
 * "Registrar no card" é um comentário no Azure e pede aprovação.
 */

const s = t.sessions;
const r = t.realTime;
const PAGE = 8;

type Filter = 'all' | 'big' | 'loose' | 'linked';

const hasCard = (session: LinkedCodeSession): boolean => session.cardId !== undefined || session.taskId !== undefined;

function filtered(sessions: readonly LinkedCodeSession[], filter: Filter): LinkedCodeSession[] {
  // As mais novas primeiro, para os grupos (Hoje, Ontem...) não se repetirem.
  return pick(sessions, filter).sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

function pick(sessions: readonly LinkedCodeSession[], filter: Filter): LinkedCodeSession[] {
  switch (filter) {
    case 'big':
      return bigWithoutCard({ at: '', places: [], sessions: [...sessions] });
    case 'loose':
      return sessions.filter((session) => !hasCard(session));
    case 'linked':
      return sessions.filter(hasCard);
    default:
      return [...sessions];
  }
}

type Group = keyof typeof s.groups;

function groupOf(iso: string, now: Date): Group {
  const days = calendarDaysBetween(new Date(iso), now);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return 'week';
  return 'older';
}

export function CodeSessionsDialog({ only }: { only?: 'big' }): ReactNode {
  const { api, snapshot, close, notify } = useApp();
  const reading = snapshot.codeSessions;
  const off = snapshot.settings.codeSessions === false;
  const sessions = reading?.sessions ?? [];
  const bigCount = bigWithoutCard(reading).length;
  const [filter, setFilter] = useState<Filter>(only === 'big' || bigCount > 0 ? 'big' : 'all');
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const now = new Date();

  async function refresh(): Promise<void> {
    setBusy(true);
    await api.refreshCodeSessions().catch(() => undefined);
    setBusy(false);
  }

  // Ao abrir sem nada lido ainda, lê já.
  useEffect(() => {
    if (!reading && !off) void refresh();
  }, []);

  // Respondida a última sessão grande, a lista mostra todas.
  useEffect(() => {
    if (filter === 'big' && bigCount === 0 && sessions.length > 0) setFilter('all');
  }, [filter, bigCount, sessions.length]);

  const shown = useMemo(() => filtered(sessions, filter), [sessions, filter]);
  const current = pageOf(shown, page, PAGE);
  const groups = current.items.reduce<Array<{ group: Group; items: LinkedCodeSession[] }>>((all, session) => {
    const group = groupOf(session.lastAt, now);
    const last = all.at(-1);
    if (last?.group === group) last.items.push(session);
    else all.push({ group, items: [session] });
    return all;
  }, []);

  return (
    <Modal title={s.title} kind="agent" width="xl" onClose={close} footer={<CloseButton />}>
      <div className="flex flex-col gap-4" data-testid="code-sessions">
        <p className="text-sm text-muted-foreground">{s.lead}</p>
        {off ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border-strong px-4 py-3 text-sm">
            <span>{s.off}</span>
            <Button size="sm" onClick={() => void api.saveSettings({ codeSessions: true })}>
              {s.turnOn}
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Segmented
                label={s.filterLabel}
                size="sm"
                value={filter}
                onChange={(value) => {
                  setFilter(value);
                  setPage(0);
                }}
                options={[
                  { value: 'big', label: `${s.filters.big}${bigCount > 0 ? ` (${bigCount})` : ''}` },
                  { value: 'all', label: s.filters.all },
                  { value: 'loose', label: s.filters.loose },
                  { value: 'linked', label: s.filters.linked },
                ]}
              />
              <span className="flex items-center gap-2 text-caption text-muted-foreground">
                {reading ? <span>{s.readAt(reading.at, now)}</span> : null}
                <Button size="sm" variant="ghost" busy={busy} icon={<RefreshCw aria-hidden className="size-3.5" />} onClick={() => void refresh()}>
                  {busy ? s.reading : s.refresh}
                </Button>
              </span>
            </div>
            {reading ? <RealTimeSummary /> : null}
            {!reading ? (
              <p className="rounded-lg border border-dashed border-border-strong px-4 py-5 text-center text-sm text-muted-foreground">{s.reading}</p>
            ) : sessions.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border-strong px-4 py-5 text-center text-sm text-muted-foreground">
                <p>{s.empty}</p>
                <p className="mt-1 text-caption">{s.where(reading.places)}</p>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {groups.map(({ group, items }) => (
                  <section key={group} aria-label={s.groups[group]} className="flex flex-col gap-2">
                    <h3 className="text-caption font-medium tracking-wide text-muted-foreground">{s.groups[group]}</h3>
                    <ul className="flex flex-col gap-2">
                      {items.map((session) => (
                        <SessionRow key={session.id} session={session} notify={notify} />
                      ))}
                    </ul>
                  </section>
                ))}
                <Pager label={s.title} page={current} onPage={setPage} />
              </div>
            )}
            <p className="text-caption text-muted-foreground">
              {s.privacy} {reading ? s.where(reading.places) : null}
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}

type Step = { kind: 'idle' } | { kind: 'link' } | { kind: 'comment' };

function SessionRow({ session, notify }: { session: LinkedCodeSession; notify: (text: string) => void }): ReactNode {
  const { api, snapshot, open } = useApp();
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState(false);
  const selectId = useId();
  const task = session.taskId ? snapshot.tasks.find((each) => each.id === session.taskId) : undefined;
  const linked = hasCard(session);
  const openTasks = snapshot.tasks.filter((each) => each.stage !== 'done');
  const now = new Date();
  const Icon = session.source === 'cli' ? Terminal : session.mode === 'agent' ? Bot : MessageSquare;

  async function decide(link: Parameters<typeof api.decideCodeSession>[0]['link'], done?: string): Promise<void> {
    setBusy(true);
    await api.decideCodeSession({ sessionId: session.id, link }).catch(() => undefined);
    setBusy(false);
    setStep({ kind: 'idle' });
    if (done) notify(done);
  }

  function createCard(): void {
    const card = sessionCard(session);
    const request = session.maybeRequest;
    // O sistema sai do repositório onde a sessão mexeu (domain/vscode/sessions › systemOfSession): o card vai para o board dele.
    const found = systemOfSession(session, snapshot.systems, snapshot.repositories, snapshot.tasks);
    open({
      kind: 'spoken-card',
      ...(found ? { systemId: found.systemId } : {}),
      systemWhy: { why: found?.why ?? 'none', ...(session.repositoryName ? { repository: session.repositoryName } : {}) },
      // O material vai para a IA escrever o card completo no padrão do board; sem a IA, vai como está.
      text: [card.title, card.summary].join('\n'),
      ready: card,
      codeSessionId: session.id,
      ...(request ? { inboxId: request.inboxId } : {}),
    });
  }

  async function comment(apply: boolean): Promise<void> {
    setBusy(true);
    const result = await api.commentCodeSession({ sessionId: session.id, apply }).catch(() => ({ status: 'failed' as const, problem: undefined }));
    setBusy(false);
    setStep({ kind: 'idle' });
    notify(result.status === 'done' ? s.commentSent : result.status === 'waiting' ? s.commentWaiting : s.commentFailed('problem' in result ? result.problem : undefined));
  }

  return (
    <li
      className={cx('flex flex-col gap-2 rounded-lg border px-4 py-3', session.big && !linked && !session.noCard ? 'border-warning/50 bg-warning-soft/40' : 'border-border')}
      data-session={session.id}
    >
      <div className="flex flex-wrap items-start gap-2">
        <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-kind-agent" />
        <p className="min-w-0 flex-1 text-sm font-medium break-words" title={session.title}>
          {sessionHeadline(session)}
        </p>
        {session.big && !linked && !session.noCard ? (
          <span title={`${s.bigNoCard} ${session.bigWhy.map(s.bigWhy).join(', ')}`}>
            <Pill tone="warn">{s.big}</Pill>
          </span>
        ) : null}
        {session.cardId !== undefined ? (
          <span title={session.linkedBy ? s.linkedBy[session.linkedBy] : undefined}>
            <Pill tone="info" icon={<SquareKanban aria-hidden className="size-3" />}>
              {`${s.card(session.cardId)}${task ? ` ${task.title}` : ''}`}
            </Pill>
          </span>
        ) : task ? (
          <span title={session.linkedBy ? s.linkedBy[session.linkedBy] : undefined}>
            <Pill tone="info">{task.title}</Pill>
          </span>
        ) : session.noCard ? (
          <Pill tone="neutral">{s.noCardNoted}</Pill>
        ) : null}
      </div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-6 text-caption text-muted-foreground">
        <span className="inline-flex items-center gap-1" title={`${session.app} · ${s.mode(session.mode)}`}>
          <Clock aria-hidden className="size-3" />
          {dayLabel(new Date(session.startedAt), now)} {s.span(session)}
        </span>
        <span className="inline-flex items-center gap-1" title={s.turns(session.turns)}>
          <MessageSquare aria-hidden className="size-3" />
          {session.turns}
        </span>
        {session.repositoryName ? (
          <span className="inline-flex items-center gap-1" title={session.branchSeen ? `${session.repositoryName} · ${session.branchSeen}` : session.repositoryName}>
            <FolderGit2 aria-hidden className="size-3" />
            {session.repositoryName}
          </span>
        ) : null}
        {session.commits.length > 0 ? (
          <span className="inline-flex items-center gap-1">
            <GitCommitHorizontal aria-hidden className="size-3" />
            {s.commits(session.commits.length)}
          </span>
        ) : null}
        {session.request ? (
          <span className="inline-flex items-center gap-1 text-foreground">
            <Inbox aria-hidden className="size-3" />
            {s.request(session.request.from, session.request.chat, session.request.source)}
          </span>
        ) : session.maybeRequest ? (
          <span className="inline-flex items-center gap-1 text-foreground" title={session.maybeRequest.text}>
            <Inbox aria-hidden className="size-3" />
            {s.maybeRequest(session.maybeRequest.from)}
          </span>
        ) : null}
      </p>

      {step.kind === 'link' ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (chosen) void decide({ taskId: chosen }, s.linked);
          }}
        >
          <label htmlFor={selectId} className="text-caption text-muted-foreground">
            {s.actions.linkTo}
          </label>
          <Select id={selectId} value={chosen} onChange={(event) => setChosen(event.target.value)} wrapperClassName="min-w-0 flex-1 basis-60" data-autofocus>
            <option value="">{s.actions.linkPick}</option>
            {openTasks.map((each) => (
              <option key={each.id} value={each.id}>
                {each.cardId !== undefined ? `#${each.cardId} ` : ''}
                {each.title}
              </option>
            ))}
          </Select>
          <Button size="sm" type="submit" variant="primary" disabled={!chosen} busy={busy}>
            {s.actions.linkSave}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setStep({ kind: 'idle' })}>
            {s.actions.cancel}
          </Button>
        </form>
      ) : step.kind === 'comment' ? (
        <div className="flex flex-col gap-2 rounded-md border border-border bg-muted/40 p-3">
          <p className="text-caption text-muted-foreground">{s.actions.commentHint}</p>
          <pre className="max-h-48 overflow-auto text-caption whitespace-pre-wrap">{sessionComment(session, snapshot.repositories)}</pre>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" busy={busy} icon={<Check aria-hidden className="size-3.5" />} onClick={() => void comment(true)}>
              {s.actions.commentNow}
            </Button>
            <Button size="sm" busy={busy} onClick={() => void comment(false)}>
              {s.actions.commentLater}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setStep({ kind: 'idle' })}>
              {s.actions.cancel}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {!linked && !session.noCard ? (
            <>
              <Button size="sm" variant={session.big ? 'primary' : 'secondary'} icon={<SquareKanban aria-hidden className="size-3.5" />} title={s.actions.createCardHint} onClick={createCard}>
                {s.actions.createCard}
              </Button>
              <Button size="sm" icon={<Link2 aria-hidden className="size-3.5" />} onClick={() => setStep({ kind: 'link' })} disabled={openTasks.length === 0}>
                {s.actions.link}
              </Button>
              <Button size="sm" variant="ghost" icon={<X aria-hidden className="size-3.5" />} title={s.actions.noCardHint} busy={busy} onClick={() => void decide({ noCard: true }, s.noCardSaved)}>
                {s.actions.noCard}
              </Button>
            </>
          ) : null}
          {task ? (
            <Button size="sm" onClick={(event) => closeDialogThen(event.currentTarget, () => navigate(taskRoute(task)))}>
              {s.actions.openTask}
            </Button>
          ) : null}
          {task?.cardId !== undefined ? (
            <Button size="sm" variant="ghost" icon={<MessageSquarePlus aria-hidden className="size-3.5" />} title={s.actions.commentHint} onClick={() => setStep({ kind: 'comment' })}>
              {s.actions.comment}
            </Button>
          ) : null}
          {session.linkedBy === 'manual' || session.noCard ? (
            <Button size="sm" variant="ghost" icon={<Undo2 aria-hidden className="size-3.5" />} busy={busy} onClick={() => void decide(null)}>
              {s.actions.unlink}
            </Button>
          ) : null}
        </div>
      )}

      {session.prompts.length > 0 || session.commits.length > 0 || session.files.length > 0 ? (
        <Disclosure summary={<span className="text-caption font-medium text-primary">{s.actions.details}</span>}>
          <div className="mt-2 grid gap-3 text-caption md:grid-cols-2">
            {session.prompts.length > 0 ? (
              <div className="md:col-span-2">
                <p className="flex items-center gap-1.5 font-medium">
                  <MessageSquare aria-hidden className="size-3.5 text-kind-agent" />
                  {s.prompts}
                </p>
                <ol className="mt-1.5 flex flex-col gap-1.5" aria-label={s.prompts}>
                  {session.prompts.map((prompt, index) => (
                    <li key={index} className="rounded-md border-l-2 border-kind-agent/60 bg-muted/50 px-3 py-2 text-sm leading-relaxed whitespace-pre-line break-words text-foreground" data-prompt>
                      {prompt}
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
            <div>
              <p className="flex items-center gap-1.5 font-medium">
                <GitCommitHorizontal aria-hidden className="size-3.5 text-muted-foreground" />
                {s.commitsTitle}
              </p>
              {session.commits.length === 0 ? (
                <p className="mt-1 text-muted-foreground">{s.noCommits}</p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {session.commits.map((commit) => (
                    <li key={commit.sha} className="flex gap-2">
                      <Code>{commit.sha.slice(0, 7)}</Code>
                      <span className="min-w-0 break-words text-muted-foreground">{commit.subject}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {session.files.length > 0 ? (
              <div>
                <p className="flex items-center gap-1.5 font-medium">
                  <FileCode2 aria-hidden className="size-3.5 text-muted-foreground" />
                  {s.filesTitle}
                </p>
                <ul className="mt-1 space-y-1 text-muted-foreground">
                  {session.files.slice(0, 12).map((file) => (
                    <li key={file} className="flex items-center gap-1.5" title={file}>
                      <FileCode2 aria-hidden className="size-3 shrink-0" />
                      <span className="truncate">{fileName(file)}</span>
                    </li>
                  ))}
                  {session.files.length > 12 ? <li>{`+ ${session.files.length - 12}`}</li> : null}
                </ul>
              </div>
            ) : null}
          </div>
        </Disclosure>
      ) : null}
    </li>
  );
}

function CloseButton(): ReactNode {
  const dismiss = useDismiss();
  return (
    <Button variant="ghost" onClick={() => dismiss()}>
      {t.common.close}
    </Button>
  );
}

/** O tempo real de hoje, em uma linha: quanto em quantas tarefas, quanto em sessões sem tarefa, e o botão do lote. */
function RealTimeSummary(): ReactNode {
  const { api, snapshot, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const now = new Date();
  const real = realDayFrom(snapshot, toLocalDateString(now), now);
  const minutes = real.tasks.reduce((sum, entry) => sum + entry.minutes, 0);
  if (minutes === 0 && real.loose.minutes === 0) return null;

  async function propose(): Promise<void> {
    setBusy(true);
    try {
      const { count } = await api.proposeRealTime();
      notify(count > 0 ? r.proposed(count) : r.nothing);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/60 px-4 py-3 text-sm" data-testid="real-time-summary">
      <p className="flex flex-wrap items-center gap-x-2">
        <Clock aria-hidden className="size-4 text-kind-agent" />
        <span className="font-medium">{r.summary(halfHours(minutes), real.tasks.length)}</span>
        {real.loose.minutes >= 15 ? <span className="text-caption text-muted-foreground">· {r.loose(halfHours(real.loose.minutes))}</span> : null}
      </p>
      {real.tasks.length > 0 ? (
        <Button size="sm" variant="ghost" busy={busy} onClick={() => void propose()}>
          {busy ? r.proposing : r.propose}
        </Button>
      ) : null}
    </div>
  );
}
