import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { noticeStateOf } from '@shared/domain/tasks/notice';
import { taskRoute } from '@shared/contracts/routes';
import { CaptureToast, NOTICE_MS, UNDO_MS } from '@/components/capture-toast';
import { useApp } from '@/lib/app';
import { useCardFirst } from '@/lib/card-first';
import { navigate } from '@/lib/router';

/**
 * O aviso de um pedido que acabou de ser anotado (com o Automático ligado, ou
 * quando a pessoa pede): ele acompanha o pedido até virar tarefa, pendência ou
 * nada. Copiar uma mensagem e colar no app, ou falar no microfone, é como um
 * pedido chega: o app não lê mais a tela.
 */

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
  const cardFirst = useCardFirst();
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
        onMakeTask={() => {
          // Com o Azure ligado, o pedido vira card: o rascunho abre para conferir, e o aviso sai.
          const item = snapshot.inbox.find((each) => each.id === requestId);
          if (state.asCard && item) {
            dismiss();
            cardFirst.fromRequest(item);
            return;
          }
          void api.makeTask(requestId);
        }}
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
