import { Check, Inbox, ListChecks, Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { InboxItem } from '@shared/domain';
import { timeAgo } from '@shared/format/dates';
import { suggestTitle } from '@shared/rules/request';
import { QuickCapture, SOURCE_ICON } from '@/components/capture';
import { Avatar, Button, Panel, ScreenHeader, Tag } from '@/components/kit';
import { useApp, useSystemFilter } from '@/lib/app';
import { t } from '@/textos';

function Request({ item }: { item: InboxItem }): ReactNode {
  const { api, snapshot, features, now, open, notify } = useApp();
  const [organizing, setOrganizing] = useState(false);
  const SourceIcon = SOURCE_ICON[item.source];
  const system = snapshot.systems.find((candidate) => candidate.id === item.systemId);
  const [image] = item.images ?? [];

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
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {item.from ? (
          <Avatar name={item.from} />
        ) : (
          <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
            <SourceIcon className="size-4" />
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-semibold">{item.from ?? t.inbox.unnamed[item.source]}</span>
          <span className="inline-flex items-center gap-1.5 text-[0.8125rem] text-muted-foreground">
            {item.from ? (
              <>
                <SourceIcon aria-hidden className="size-3.5 text-muted-foreground" />
                {t.inbox.source[item.source]} ·{' '}
              </>
            ) : null}
            {timeAgo(item.receivedAt, now)}
          </span>
        </span>
        {system ? <Tag>{system.name}</Tag> : null}
      </header>

      <p className="text-[1.0625rem] leading-relaxed whitespace-pre-line">{item.text}</p>

      {image ? (
        <button
          type="button"
          aria-label={t.pending.printOf(suggestTitle(item.text))}
          title={t.pending.seePrint}
          onClick={() => open({ kind: 'image', image, caption: suggestTitle(item.text) })}
          className="self-start overflow-hidden rounded-lg border border-border hover:border-border-strong"
        >
          <img src={image.src} alt="" className="max-h-28 max-w-full object-cover object-left-top" />
        </button>
      ) : null}

      {item.suggestion ? (
        <div className="flex flex-col gap-2 rounded-xl bg-accent p-4">
          <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent-foreground">
            <Sparkles aria-hidden className="size-4" />
            {t.inbox.suggestion}
          </p>
          <p className="font-semibold">{item.suggestion.title}</p>
          <p className="text-muted-foreground">{item.suggestion.summary}</p>
          <ul className="flex flex-col gap-1">
            {item.suggestion.acceptance.map((line) => (
              <li key={line} className="flex items-start gap-2">
                <Check aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" />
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
        <Button icon={<ListChecks aria-hidden className="size-4" />} onClick={() => open({ kind: 'attach', inboxId: item.id })}>
          {t.pending.attach}
        </Button>
        {item.suggestion || !features.organize ? null : (
          <Button busy={organizing} icon={<Sparkles aria-hidden className="size-4" />} onClick={organize}>
            {organizing ? t.inbox.organizing : t.inbox.organize}
          </Button>
        )}
        <Button variant="ghost" onClick={discard}>
          {t.inbox.discard}
        </Button>
        {item.suggestion || !features.organize ? null : <span className="text-[0.8125rem] text-muted-foreground">{t.common.aiCost}</span>}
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
      <div className="flex max-w-3xl flex-col gap-4">
        <QuickCapture />
        {items.length === 0 ? (
          <Panel className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <span aria-hidden className="grid size-12 place-items-center rounded-full bg-muted text-muted-foreground">
              <Inbox className="size-6" />
            </span>
            <h2 className="text-lg font-semibold">{t.inbox.emptyTitle}</h2>
            <p className="max-w-sm text-muted-foreground">{t.inbox.emptyText}</p>
          </Panel>
        ) : (
          <ul className="flex flex-col gap-4">
            {items.map((item) => (
              <li key={item.id}>
                <Request item={item} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
