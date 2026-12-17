import { Clock, ListChecks, LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import type { InboxItem } from '@shared/domain/model';
import { timeAgo } from '@shared/presentation/format/dates';
import { suggestTitle } from '@shared/domain/tasks/request';
import { SOURCE_ICON } from '@/components/capture';
import { Avatar, Button, Panel, Tag, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { useCardFirst } from '@/lib/card-first';
import { TriageAnswers } from '@/components/certainty';
import { AttachmentChips } from '@/components/attachments';
import { t } from '@/textos';

/**
 * Um pedido esperando, aberto da lista de "Minhas tarefas" na Sala. "Virar tarefa" cria a tarefa com um
 * clique (a IA escreve, ou regras simples quando não há IA) e o aviso a
 * acompanha; nada é perguntado. Enquanto a IA lê o pedido, "Criar sem a IA"
 * para de esperar. `compact` é a versão estreita: o texto longo é cortado e os
 * botões ficam menores.
 */
export function RequestCard({ item, compact = false }: { item: InboxItem; compact?: boolean }): ReactNode {
  const { api, snapshot, now, open, notify, setPicked } = useApp();
  const SourceIcon = SOURCE_ICON[item.source];
  const system = snapshot.systems.find((candidate) => candidate.id === item.systemId);
  const [image] = item.images ?? [];
  const step = item.auto?.step;
  const reading = step === 'queued' || step === 'organizing';
  const cardFirst = useCardFirst();

  function makeTask(withoutAi = false): void {
    // Com o Azure ligado, o pedido vira card (conferido antes de criar), e não tarefa só deste computador.
    if (cardFirst.required) {
      cardFirst.fromRequest(item);
      return;
    }
    // O aviso do canto acompanha o pedido: sendo lido, virando tarefa, com "Abrir tarefa".
    setPicked(item.id);
    void api.makeTask(item.id, withoutAi ? { withoutAi } : undefined);
  }

  async function discard(): Promise<void> {
    await api.discardInboxItem(item.id);
    notify(t.inbox.discarded);
  }

  return (
    <Panel className={cx('flex flex-col', compact ? 'gap-2.5 rounded-md p-3.5' : 'gap-4 p-5')}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {item.from ? (
          <Avatar name={item.from} size={compact ? 'sm' : 'md'} />
        ) : (
          <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
            <SourceIcon className="size-4" />
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cx('font-semibold', compact && 'truncate text-sm')}>{item.from ?? t.inbox.unnamed[item.source]}</span>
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
        {system && !compact ? <Tag>{system.name}</Tag> : null}
      </header>

      <p className={cx('whitespace-pre-line', compact ? 'line-clamp-3 text-sm leading-snug' : 'text-[1.0625rem] leading-relaxed')} title={compact ? item.text : undefined}>
        {item.text}
      </p>

      <TriageAnswers item={item} />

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

      {item.files?.length ? <AttachmentChips files={item.files} /> : null}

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

      <footer className={cx('flex flex-wrap items-center', compact ? 'gap-1' : 'gap-2')}>
        {/* Com key, para um botão nunca virar o outro na tela. */}
        {reading && !cardFirst.required ? (
          <Button key="without-ai" size={compact ? 'sm' : 'md'} onClick={() => makeTask(true)}>
            {t.inbox.withoutAi}
          </Button>
        ) : (
          <>
            <Button key="make" variant="primary" size={compact ? 'sm' : 'md'} className={compact ? 'w-full' : undefined} onClick={() => makeTask()}>
              {cardFirst.required ? t.cardRequired.makeCard : t.inbox.convert}
            </Button>
            <Button variant={compact ? 'ghost' : 'secondary'} size={compact ? 'sm' : 'md'} icon={compact ? undefined : <ListChecks aria-hidden className="size-4" />} onClick={() => open({ kind: 'attach', inboxId: item.id })}>
              {t.pending.attach}
            </Button>
            <Button variant="ghost" size={compact ? 'sm' : 'md'} onClick={discard}>
              {t.inbox.discard}
            </Button>
          </>
        )}
      </footer>
    </Panel>
  );
}
