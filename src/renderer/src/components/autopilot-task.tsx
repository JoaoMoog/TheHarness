import { GitMerge, MessageSquareText, MessagesSquare, Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { CardMessage, CardMessageKind, Task } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { Button, Panel, PanelHeader, Pill, TextArea } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/** O que os agentes automáticos fizeram (ou prepararam) nesta tarefa: os recados do card, a resposta à revisão e o conflito resolvido. */
export function AutopilotTaskPanels({ task }: { task: Task }): ReactNode {
  return (
    <>
      <BranchResolutions task={task} />
      <ReviewReplies task={task} />
      <CardMessages task={task} />
    </>
  );
}

const KIND_TONE: Record<CardMessageKind, Tone> = { answer: 'ok', request: 'warn', question: 'info', info: 'neutral' };

function CardMessageItem({ task, message }: { task: Task; message: CardMessage }): ReactNode {
  const { api, now, notify } = useApp();
  const [reply, setReply] = useState(message.reply ?? '');
  const [busy, setBusy] = useState<'apply' | 'reply' | 'dismiss' | null>(null);
  const c = t.autopilot.cardMessages;
  const open = message.status === 'new';
  async function act(action: 'apply' | 'reply' | 'dismiss'): Promise<void> {
    setBusy(action);
    try {
      await api.cardMessageAction(task.id, message.id, action, action === 'reply' ? reply : undefined);
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  }
  return (
    <li className="flex flex-col gap-2 px-5 py-3" data-message={message.id}>
      <span className="flex flex-wrap items-center gap-2">
        <Pill tone={KIND_TONE[message.kind]}>{c.kind[message.kind]}</Pill>
        <span className="font-medium">{message.summary}</span>
        <span className="text-caption text-muted-foreground">
          {c.by(message.by)} · {timeAgo(message.at, now)}
        </span>
        {message.status === 'applied' ? <Pill tone="ok">{c.applied}</Pill> : message.status === 'replied' ? <Pill tone="ok">{c.replied}</Pill> : null}
      </span>
      <p className="text-sm whitespace-pre-line text-muted-foreground">“{message.text}”</p>
      {message.acceptance?.length ? (
        <div className="text-sm">
          <span className="font-medium">{c.newCriteria}: </span>
          {message.acceptance.join(' · ')}
        </div>
      ) : null}
      {message.pending ? (
        <div className="text-sm">
          <span className="font-medium">{c.newPending}: </span>
          {message.pending}
        </div>
      ) : null}
      {open && message.kind === 'question' ? (
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">{c.draft}</span>
          <TextArea value={reply} onChange={(event) => setReply(event.target.value)} />
        </label>
      ) : null}
      {open ? (
        <span className="flex flex-wrap gap-2">
          {message.kind === 'question' ? (
            <Button size="sm" variant="primary" busy={busy === 'reply'} disabled={!reply.trim()} onClick={() => void act('reply')}>
              {c.reply}
            </Button>
          ) : null}
          {(message.kind === 'request' && message.pending) || (message.kind === 'answer' && message.acceptance?.length) ? (
            <Button size="sm" variant="primary" busy={busy === 'apply'} onClick={() => void act('apply')}>
              {c.apply}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" busy={busy === 'dismiss'} onClick={() => void act('dismiss')}>
            {c.dismiss}
          </Button>
        </span>
      ) : null}
    </li>
  );
}

/** Os recados de outras pessoas no card, lidos pela IA: só os que ainda pedem algo, e os últimos aplicados. */
function CardMessages({ task }: { task: Task }): ReactNode {
  const items = (task.cardMessages?.items ?? []).filter((item) => item.status !== 'dismissed').slice(0, 6);
  if (items.length === 0) return null;
  const c = t.autopilot.cardMessages;
  const fresh = items.filter((item) => item.status === 'new').length;
  return (
    <Panel aria-labelledby="card-messages-title">
      <PanelHeader id="card-messages-title" title={c.title} action={fresh > 0 ? <Pill tone="info">{c.count(fresh)}</Pill> : null} />
      <p className="flex items-center gap-2 px-5 pb-2 text-sm text-muted-foreground">
        <MessagesSquare aria-hidden className="size-4" />
        {t.autopilot.panel.does.cardMessages.fazer}
      </p>
      <ul className="divide-y divide-border border-t border-border">
        {items.map((message) => (
          <CardMessageItem key={message.id} task={task} message={message} />
        ))}
      </ul>
    </Panel>
  );
}

/** A resposta à revisão: o que os revisores pediram e o que o agente respondeu (ou vai responder). */
function ReviewReplies({ task }: { task: Task }): ReactNode {
  const { api, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const run = task.prReplies;
  if (!run || run.replies.length === 0) {
    if (run?.status === 'running') {
      return (
        <Panel aria-labelledby="pr-replies-title">
          <PanelHeader id="pr-replies-title" title={t.autopilot.prReplies.title} />
          <p className="px-5 pb-4 text-sm text-muted-foreground">{run.progress ?? t.autopilot.prReplies.reading}</p>
        </Panel>
      );
    }
    return null;
  }
  const r = t.autopilot.prReplies;
  async function send(): Promise<void> {
    setBusy(true);
    try {
      await api.sendReviewReplies(task.id);
      notify(r.sentToast);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel aria-labelledby="pr-replies-title">
      <PanelHeader
        id="pr-replies-title"
        title={r.title}
        action={
          run.status === 'ready' ? (
            <Button variant="primary" busy={busy} onClick={() => void send()}>
              {r.send}
            </Button>
          ) : run.status === 'done' ? (
            <Pill tone="ok">{r.done(run.replies.length)}</Pill>
          ) : run.status === 'failed' ? (
            <Pill tone="danger">{r.failed}</Pill>
          ) : null
        }
      />
      <div className="flex flex-col gap-2 px-5 pb-2">
        {run.status === 'running' && run.progress ? <p className="text-sm text-muted-foreground">{run.progress}</p> : null}
        {run.status === 'ready' ? <p className="text-sm">{r.ready(run.replies.length)}</p> : null}
        {run.summary ? (
          <p className="flex items-start gap-2 text-sm">
            <Sparkles aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
            {run.summary}
          </p>
        ) : null}
      </div>
      <ul className="divide-y divide-border border-t border-border">
        {run.replies.map((reply) => (
          <li key={`${reply.repository}-${reply.pullRequestId}-${reply.threadId}`} className="flex flex-col gap-1 px-5 py-3 text-sm">
            <span className="flex flex-wrap items-center gap-2">
              <MessageSquareText aria-hidden className="size-4 text-muted-foreground" />
              <span className="font-medium">{reply.author}</span>
              {reply.path ? (
                <code className="text-caption text-muted-foreground">
                  {reply.path}
                  {reply.line ? `:${reply.line}` : ''}
                </code>
              ) : null}
              <Pill tone={reply.changed ? 'ok' : 'neutral'}>{reply.changed ? r.changed : r.onlyReply}</Pill>
            </span>
            <p className="text-muted-foreground">“{reply.comment}”</p>
            <p>→ {reply.reply}</p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** O conflito com a dev que a IA resolveu numa pasta à parte, pronto para entrar na branch. */
function BranchResolutions({ task }: { task: Task }): ReactNode {
  const { api, snapshot, notify } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const b = t.autopilot.branchSync;
  const entries = task.repositories.filter((entry) => entry.resolution && entry.resolution.status !== 'applied');
  if (entries.length === 0) return null;
  return (
    <Panel aria-labelledby="branch-resolution-title">
      <PanelHeader id="branch-resolution-title" title={t.autopilot.panel.names.branchSync} />
      <ul className="divide-y divide-border border-t border-border">
        {entries.map((entry) => {
          const resolution = entry.resolution!;
          const name = snapshot.repositories.find((repository) => repository.id === entry.repositoryId)?.name ?? entry.repositoryId;
          return (
            <li key={entry.repositoryId} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-5 py-3 text-sm">
              <GitMerge aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span className="flex min-w-0 flex-1 basis-72 flex-col gap-1">
                <span className="font-medium">{name}</span>
                {resolution.status === 'running' ? <span className="text-muted-foreground">{b.resolving}</span> : null}
                {resolution.status === 'ready' ? <span>{b.ready(resolution.files.length)}</span> : null}
                {resolution.summary ? <span className="text-muted-foreground">{resolution.summary}</span> : null}
                {resolution.problem ? <span className="text-destructive">{resolution.problem}</span> : null}
                {resolution.files.length > 0 ? <code className="text-caption text-muted-foreground">{resolution.files.join(', ')}</code> : null}
              </span>
              {resolution.status === 'ready' ? (
                <Button
                  size="sm"
                  variant="primary"
                  busy={busy === entry.repositoryId}
                  onClick={async () => {
                    setBusy(entry.repositoryId);
                    try {
                      await api.useBranchResolution(task.id, entry.repositoryId);
                      notify(b.applied);
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  {b.apply}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
