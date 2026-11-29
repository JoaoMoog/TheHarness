import { Check, MousePointerClick } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { combinePieces } from '@shared/capture/combine';
import { noticeStateOf } from '@shared/rules/notice';
import { whereFiled } from '@shared/rules/request';
import { taskRoute } from '@shared/routes';
import { messagePicture } from '@shared/sample/picture';
import { CaptureToast, NOTICE_MS, UNDO_MS } from '@/components/capture-toast';
import { Button, CancelButton, Modal, closeDialogThen, cx } from '@/components/kit';
import { useApp } from '@/lib/app';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

/**
 * Pegar uma mensagem da tela. O app instalado faz isso de verdade, em qualquer
 * janela. Onde o app não consegue ver a tela (o navegador), os mesmos passos
 * aparecem com uma conversa inventada, para dar para avaliar o fluxo.
 */

export function PickButton({ compact = false, className }: { compact?: boolean; className?: string }): ReactNode {
  const { api, snapshot, open } = useApp();
  return (
    <Button
      size={compact ? 'sm' : 'md'}
      icon={<MousePointerClick aria-hidden className="size-4" />}
      title={snapshot.settings.pickShortcut}
      aria-keyshortcuts={snapshot.settings.pickShortcut.replace(/\s/g, '').replace('Ctrl', 'Control')}
      onClick={() => (api.pickFromScreen ? void api.pickFromScreen() : open({ kind: 'pick-demo' }))}
      className={className}
    >
      {t.pick.button}
    </Button>
  );
}

/* -------------------------------------------------------- o aviso do canto */

/** Mostra o aviso do pedido que acabou de ser pego (ou escrito, com o Automático ligado), e o tira na hora certa. */
export function PickedNotice(): ReactNode {
  const { picked } = useApp();
  // A key é o pedido: um segundo pedido, com o primeiro aviso ainda aberto, começa do zero.
  return picked ? <NoticeFor key={picked} requestId={picked} /> : null;
}

/** O mesmo aviso do canto da tela, acompanhando o pedido aonde quer que ele vá. */
function NoticeFor({ requestId }: { requestId: string }): ReactNode {
  const { api, snapshot, setPicked } = useApp();
  const [paused, setPaused] = useState(false);
  /** A pessoa fez virar pendência com um clique: o "Desfazer" fica disponível só por pouco tempo. */
  const [filed, setFiled] = useState(false);
  const state = noticeStateOf(snapshot, requestId);
  const dismiss = useCallback(() => setPicked(null), [setPicked]);

  // Cada etapa nova ganha o seu próprio tempo na tela; enquanto o app ainda está lendo o pedido, ele fica.
  const moment = state ? `${state.stage}:${state.prevalidation?.status ?? ''}` : '';
  const working = state?.stage === 'working';
  const quick = filed && state?.stage === 'follow-up';
  useEffect(() => {
    if (paused || working || !moment) return;
    const timer = setTimeout(dismiss, quick ? UNDO_MS : NOTICE_MS);
    return () => clearTimeout(timer);
  }, [paused, working, quick, moment, dismiss]);

  // Descartado, ou sumido de outro jeito: não sobra nada para mostrar.
  const gone = state === null;
  useEffect(() => {
    if (gone) dismiss();
  }, [gone, dismiss]);

  if (!state) return null;
  const task = state.task;

  return (
    <div
      className="pointer-events-auto"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <CaptureToast
        state={state}
        onText={(text) => void api.editInboxItem(requestId, { text })}
        onAttach={(taskId) => {
          setFiled(true);
          void api.attachRequestToTask(requestId, taskId);
        }}
        onUndo={() => {
          setFiled(false);
          if (state.stage === 'follow-up') void api.detachPending(requestId);
          else if (task) void api.undoTask(task.id);
        }}
        onKeep={dismiss}
        onDiscard={() => void api.discardInboxItem(requestId).then(dismiss)}
        onMakeTask={() => void api.makeTask(requestId)}
        onChooseSystem={(systemId) => task && void api.editTask(task.id, { systemId })}
        onOpenTask={() => {
          const found = snapshot.tasks.find((candidate) => candidate.id === task?.id);
          if (found) navigate(taskRoute(found));
          dismiss();
        }}
      />
    </div>
  );
}

/* ------------------------------------------------------------ a simulação */

const DEMO_MESSAGES = [
  { id: 1763992920001, from: 'Carlos Lima', time: '14:02', text: 'Na aprovação em lote, mostra também quantos pedidos falharam.' },
  { id: 1763993400002, from: 'Marina Duarte', time: '14:10', text: 'No extrato em PDF, o total precisa vir em negrito.' },
  { id: 1763993460003, from: 'Marina Duarte', time: '14:11', text: 'E consegue colocar a data de emissão no rodapé?' },
  { id: 1763993700004, from: 'Rafael Nunes', time: '14:15', text: 'Subi a correção da conciliação para develop.' },
] as const;

/** Quebra uma frase em linhas que cabem no print pequeno. */
function wrap(text: string, width = 52): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= width) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/**
 * Uma conversa inventada para clicar. Os ids copiam os que o Teams dá às
 * mensagens dele (`message-body-…`, `author-…`, `content-…`, `timestamp-…`), os
 * mesmos que o app instalado procura.
 */
export function PickDemoDialog(): ReactNode {
  const { api, snapshot, close, setPicked, notify } = useApp();
  const [marked, setMarked] = useState<ReadonlySet<number>>(new Set());

  function toggle(id: number): void {
    setMarked((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  /** As mensagens marcadas viram um pedido só, como no app instalado; uma mensagem já guardada antes não é guardada de novo. */
  async function finish(from: Element): Promise<void> {
    const chosen = DEMO_MESSAGES.filter((message) => marked.has(message.id));
    const fresh = chosen.filter((message) => !whereFiled(snapshot, String(message.id)));
    if (fresh.length === 0) {
      closeDialogThen(from, () => notify(t.pick.alreadyRequest(chosen.length)));
      return;
    }
    const combined = combinePieces(
      fresh.map((message, index) => ({ text: message.text, from: message.from, messageId: String(message.id), at: { display: 0, top: index, left: 0 } })),
    );
    const item = await api.addInboxItem({
      text: combined.text,
      from: combined.from,
      source: 'teams',
      images: fresh.map((message) => messagePicture(message.from, message.time, wrap(message.text))),
      messageIds: combined.messageIds,
    });
    closeDialogThen(from, () => setPicked(item.id));
  }

  return (
    <Modal
      title={t.pick.demoTitle}
      onClose={close}
      footer={
        <>
          <p className="mr-auto text-sm text-muted-foreground" aria-live="polite">
            {t.pick.overlayMarked(marked.size)}
          </p>
          <CancelButton />
          <Button variant="primary" disabled={marked.size === 0} onClick={(event) => void finish(event.currentTarget)}>
            {t.pick.overlayDone}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {window.desktop ? (
          // Dentro do app instalado, a coisa de verdade está a uma tela de distância, ainda como teste.
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md bg-muted px-4 py-3">
            <p className="min-w-0 flex-1 basis-64 text-sm text-muted-foreground">{t.pick.demoIntroDesktop}</p>
            <Button size="sm" onClick={(event) => closeDialogThen(event.currentTarget, () => navigate({ screen: 'settings' }))}>
              {t.pick.demoOpenTest}
            </Button>
          </div>
        ) : (
          <p className="rounded-md bg-muted px-4 py-3 text-sm text-muted-foreground">{t.pick.demoIntro}</p>
        )}
        <p className="text-sm font-medium">{t.pick.demoHint}</p>
        <ul aria-label={t.pick.demoChat} className="flex flex-col gap-1 rounded-md border border-border bg-background p-2">
          {DEMO_MESSAGES.map((message, index) => (
            <li key={message.id}>
              <button
                type="button"
                id={`message-body-${message.id}`}
                data-autofocus={index === 0 ? true : undefined}
                aria-pressed={marked.has(message.id)}
                aria-label={`${t.pick.demoPick(message.from)}: ${message.text}`}
                onClick={() => toggle(message.id)}
                className={cx(
                  'relative flex w-full cursor-crosshair flex-col gap-0.5 rounded-md border-2 border-transparent px-3 py-2 text-left',
                  'hover:bg-accent',
                  'aria-pressed:border-primary aria-pressed:bg-accent',
                )}
              >
                {marked.has(message.id) ? (
                  <span aria-hidden className="absolute -top-2 -right-2 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
                    <Check className="size-3.5" strokeWidth={3} />
                  </span>
                ) : null}
                <span className="flex items-baseline gap-2">
                  <span id={`author-${message.id}`} className="text-sm font-semibold">
                    {message.from}
                  </span>
                  <time id={`timestamp-${message.id}`} className="text-caption text-muted-foreground">
                    {message.time}
                  </time>
                </span>
                <span id={`content-${message.id}`}>{message.text}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
