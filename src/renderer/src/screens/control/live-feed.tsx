import { Activity } from 'lucide-react';
import { useId, useMemo } from 'react';
import type { ReactNode } from 'react';
import { liveFeed } from '@shared/domain/control/room';
import type { FeedEvent } from '@shared/domain/control/room';
import { isSameDay } from '@shared/kernel/time';
import { clock, dayLabel, timeAgo } from '@shared/presentation/format/dates';
import { Button, Panel, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { EmptyState } from '@/components/help';
import { askData } from '@/components/chat/ask-about';
import { t } from '@/textos';
import { KindIcon } from '@/components/kind';
import { useArrivals } from '@/components/motion';
import { RoomHeader, c, cardRef, usePeek } from './shared';
import type { Kind } from './shared';

/* --------------------------------------------------------------- fluxo ao vivo */

/** A hora de um acontecimento; o dia embaixo, quando não é hoje. */
export function When({ iso, now }: { iso: string; now: Date }): ReactNode {
  const at = new Date(iso);
  return (
    <time dateTime={iso} className="flex w-12 shrink-0 flex-col pt-0.5 font-mono text-caption leading-tight text-muted-foreground tabular-nums">
      {clock(at)}
      {isSameDay(at, now) ? null : <span className="text-[0.6875rem]">{dayLabel(at, now)}</span>}
    </time>
  );
}

function feedKind(event: FeedEvent): Kind {
  switch (event.kind) {
    case 'run-failed':
      return 'danger';
    case 'run-ok':
    case 'run-started':
      return 'pipeline';
    case 'request':
      return 'request';
    case 'review':
      return 'pr';
    case 'agent':
      return 'agent';
    case 'release':
      return 'release';
    case 'drift':
      return 'danger';
    case 'card':
      return 'card';
  }
}

function feedLines(event: FeedEvent, now: Date): { title: string; detail?: string; action?: string } {
  const f = c.feed;
  switch (event.kind) {
    case 'run-failed':
      return { title: f.runFailed(event.pipeline, event.run.branch), ...(event.run.failure?.summary ? { detail: event.run.failure.summary } : {}), action: f.viewLog };
    case 'run-ok':
      return { title: f.runOk(event.pipeline, event.run.branch), detail: event.run.startedBy };
    case 'run-started':
      return { title: f.runStarted(event.pipeline, event.run.branch), detail: event.run.startedBy, action: f.viewLog };
    case 'request':
      return { title: f.request(event.from, event.text), detail: timeAgo(event.at, now), action: f.makeCard };
    case 'review':
      return { title: f.review(event.pullRequestId), detail: `${f.reviewDetail(event.author, event.repository)} · ${event.title}`, action: f.review_ };
    case 'agent':
      return { title: event.summary, detail: f.agent };
    case 'release':
      return { title: f.release(event.release.name), detail: t.release.status[event.release.status], action: f.open };
    case 'drift':
      return { title: f.drift(t.environment[event.foundIn]), detail: f.driftDetail(event.author, event.subject, event.repository), action: event.canBringBack ? f.bringBack : f.open };
    case 'card':
      return { title: f.card(cardRef(event.task)), detail: event.task.title, action: f.open };
  }
}

export function LiveFeed({ switcher }: { switcher?: ReactNode } = {}): ReactNode {
  const { api, snapshot, now, systemId, setPicked } = useApp();
  const events = useMemo(() => liveFeed(snapshot, now, systemId), [snapshot, now, systemId]);
  const peek = usePeek();
  const id = useId();
  // O que acabou de chegar brilha por um segundo: a pessoa vê o que mudou sem procurar.
  const keyOf = (event: FeedEvent): string => `${event.kind}|${event.at}|${feedLines(event, now).title}`;
  const arrived = useArrivals(events.map(keyOf));

  function act(event: FeedEvent): void {
    if (event.kind === 'request' && event.target.kind === 'inbox') {
      setPicked(event.target.inboxId);
      void api.makeTask(event.target.inboxId);
      return;
    }
    if (event.kind === 'review' && event.target.kind === 'review') {
      window.open(event.target.url, '_blank', 'noreferrer');
      return;
    }
    if (event.target) peek(event.target);
  }

  return (
    <Panel aria-labelledby={id} data-tour="feed" className="gap-0 py-0">
      <RoomHeader id={id} icon={<Activity aria-hidden className="size-3.5 text-kind-agent" />} title={c.feed.title} hint={switcher ? undefined : c.feed.hint} action={switcher} help="feed" />
      {events.length === 0 ? (
        <EmptyState needs={['azure']} connectText={t.help.empty.blocks.feed} quietText={t.help.empty.quiet.feed} />
      ) : (
        <ul className="divide-y divide-border pb-1" aria-live="polite">
          {events.map((event, index) => {
            const lines = feedLines(event, now);
            const kind = feedKind(event);
            return (
              <li
                key={`${keyOf(event)}-${index}`}
                data-arrived={arrived(keyOf(event)) || undefined}
                data-ask={askData({ kind: 'feed', label: lines.title, ...(lines.detail ? { detail: lines.detail } : {}) })}
                className={cx('flex items-center gap-3 px-4 py-1.5', arrived(keyOf(event)) && 'arrived')}>
                <When iso={event.at} now={now} />
                <KindIcon kind={kind} />
                <button type="button" onClick={() => event.target && peek(event.target)} title={lines.detail ? `${lines.title}\n${lines.detail}` : lines.title} className="min-w-0 flex-1 cursor-pointer text-left">
                  {/* Uma linha para o que aconteceu e uma para o detalhe: o texto inteiro aparece ao passar o mouse. */}
                  <span className="block truncate text-sm font-medium hover:underline">{lines.title}</span>
                  {lines.detail ? <span className="block truncate text-caption text-muted-foreground">{lines.detail}</span> : null}
                </button>
                {lines.action ? (
                  <Button size="sm" onClick={() => act(event)} aria-label={`${lines.action}: ${lines.title}`}>
                    {lines.action}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
