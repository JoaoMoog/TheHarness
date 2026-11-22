import { Check, Inbox, MessagesSquare, Sparkles, StickyNote, Users } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { InboxItem, InboxSource } from '@shared/domain';
import { timeAgo } from '@shared/format/dates';
import { Button, Panel, ScreenHeader, Tag } from '@/components/ui';
import { useApp, useSystemFilter } from '@/lib/app';
import { t } from '@/textos';

const SOURCE_ICON: Record<InboxSource, typeof Users> = {
  teams: MessagesSquare,
  meeting: Users,
  other: StickyNote,
};

function Request({ item }: { item: InboxItem }): ReactNode {
  const { api, snapshot, now, open, notify } = useApp();
  const [organizing, setOrganizing] = useState(false);
  const SourceIcon = SOURCE_ICON[item.source];
  const system = snapshot.systems.find((candidate) => candidate.id === item.systemId);

  async function organize(): Promise<void> {
    setOrganizing(true);
    try {
      await api.organizeInboxItem(item.id);
    } finally {
      setOrganizing(false);
    }
  }

  async function discard(): Promise<void> {
    await api.discardInboxItem(item.id);
    notify(t.inbox.discarded);
  }

  return (
    <Panel className="flex flex-col gap-4 p-5">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-2 font-semibold">
          <SourceIcon aria-hidden className="size-4 text-subtle" />
          {item.from}
        </span>
        <span className="text-[0.8125rem] text-muted">
          {t.inbox.source[item.source]} · {timeAgo(item.receivedAt, now)}
        </span>
        {system ? <Tag>{system.name}</Tag> : null}
      </header>

      <p className="text-[1.0625rem] leading-relaxed">{item.text}</p>

      {item.suggestion ? (
        <div className="flex flex-col gap-2 rounded-xl bg-accent-soft p-4">
          <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent-ink">
            <Sparkles aria-hidden className="size-4" />
            {t.inbox.suggestion}
          </p>
          <p className="font-semibold">{item.suggestion.title}</p>
          <p className="text-muted">{item.suggestion.summary}</p>
          <ul className="flex flex-col gap-1">
            {item.suggestion.acceptance.map((line) => (
              <li key={line} className="flex items-start gap-2">
                <Check aria-hidden className="mt-1 size-4 shrink-0 text-subtle" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <footer className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => open({ kind: 'convert', inboxId: item.id })}>
          {t.inbox.convert}
        </Button>
        {item.suggestion ? null : (
          <Button busy={organizing} icon={<Sparkles aria-hidden className="size-4" />} onClick={organize}>
            {organizing ? t.inbox.organizing : t.inbox.organize}
          </Button>
        )}
        <Button variant="ghost" onClick={discard}>
          {t.inbox.discard}
        </Button>
        {item.suggestion ? null : <span className="text-[0.8125rem] text-muted">{t.common.aiCost}</span>}
      </footer>
    </Panel>
  );
}

export function InboxScreen(): ReactNode {
  const { snapshot } = useApp();
  const inSystem = useSystemFilter();
  const items = snapshot.inbox.filter((item) => item.systemId === undefined || inSystem(item.systemId));

  return (
    <>
      <ScreenHeader title={t.inbox.title} intro={t.inbox.intro} />
      {items.length === 0 ? (
        <Panel className="flex flex-col items-center gap-2 px-6 py-14 text-center">
          <Inbox aria-hidden className="size-8 text-subtle" />
          <h2 className="text-lg font-semibold">{t.inbox.emptyTitle}</h2>
          <p className="max-w-sm text-muted">{t.inbox.emptyText}</p>
        </Panel>
      ) : (
        <ul className="flex max-w-3xl flex-col gap-4">
          {items.map((item) => (
            <li key={item.id}>
              <Request item={item} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
