import { Clock, Inbox, ListChecks, LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import type { InboxItem } from '@shared/domain';
import { timeAgo } from '@shared/format/dates';
import { suggestTitle } from '@shared/rules/request';
import { QuickCapture, SOURCE_ICON } from '@/components/capture';
import { Avatar, Button, Panel, ScreenHeader, Tag } from '@/components/kit';
import { useApp, useSystemFilter } from '@/lib/app';
import { t } from '@/textos';

/**
 * Um pedido esperando na Caixa de entrada. "Virar tarefa" cria a tarefa com um
 * clique (a IA escreve, ou regras simples quando não há IA) e o aviso a
 * acompanha; nada é perguntado. Enquanto a IA lê o pedido, "Criar sem a IA"
 * para de esperar.
 */
function Request({ item }: { item: InboxItem }): ReactNode {
  const { api, snapshot, now, open, notify, setPicked } = useApp();
  const SourceIcon = SOURCE_ICON[item.source];
  const system = snapshot.systems.find((candidate) => candidate.id === item.systemId);
  const [image] = item.images ?? [];
  const step = item.auto?.step;
  const reading = step === 'queued' || step === 'organizing';

  function makeTask(withoutAi = false): void {
    // O aviso do canto acompanha o pedido: sendo lido, virando tarefa, com "Abrir tarefa".
    setPicked(item.id);
    void api.makeTask(item.id, withoutAi ? { withoutAi } : undefined);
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
          <span className="inline-flex items-center gap-1.5 text-caption text-muted-foreground">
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
          className="self-start overflow-hidden rounded-md border border-border hover:border-border-strong"
        >
          <img src={image.src} alt="" className="max-h-28 max-w-full object-cover object-left-top" />
        </button>
      ) : null}

      {/* O que o app está fazendo com ele, ou o que achou: sempre na página, para uma mudança ser anunciada. */}
      <div aria-live="polite">
        {reading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            {step === 'organizing' ? (
              <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin text-primary" />
            ) : (
              <Clock aria-hidden className="size-4 shrink-0" />
            )}
            {step === 'organizing' ? t.inbox.working : t.inbox.queued}
          </p>
        ) : step === 'not-a-request' ? (
          <p className="rounded-md bg-muted px-3.5 py-2.5 text-sm">{t.inbox.notARequest(item.auto?.why)}</p>
        ) : step === 'failed' && item.auto?.why ? (
          <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm">{item.auto.why}</p>
        ) : null}
      </div>

      <footer className="flex flex-wrap items-center gap-2">
        {/* Com key, para um botão nunca virar o outro na tela. */}
        {reading ? (
          <Button key="without-ai" onClick={() => makeTask(true)}>
            {t.inbox.withoutAi}
          </Button>
        ) : (
          <>
            <Button key="make" variant="primary" onClick={() => makeTask()}>
              {t.inbox.convert}
            </Button>
            <Button icon={<ListChecks aria-hidden className="size-4" />} onClick={() => open({ kind: 'attach', inboxId: item.id })}>
              {t.pending.attach}
            </Button>
            <Button variant="ghost" onClick={discard}>
              {t.inbox.discard}
            </Button>
          </>
        )}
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
