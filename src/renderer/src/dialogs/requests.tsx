import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { AS_CARD, CaptureFields } from '@/components/capture';
import { Button, CancelButton, Modal, submitWith } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/* ------------------------------------------------------ anotar o pedido */

/**
 * "Novo pedido ou card" num modal: só o texto, escrito ou falado (o microfone ao
 * lado). "Virar tarefa" cria a tarefa na hora; "Criar card no Azure" leva o
 * texto ao rascunho do card (tipo, título, onde fica na árvore), para conferir
 * antes de criar. Não há formulário para preencher.
 */
export function CaptureDialog({ pasted, listen }: { pasted?: string; listen?: boolean }): ReactNode {
  const { close, features } = useApp();
  const formId = useId();
  const [listening, setListening] = useState(false);
  return (
    <Modal
      title={t.capture.title}
      kind="request"
      onClose={close}
      width={features.cardsCreate ? 'lg' : 'md'}
      footer={
        <>
          <CancelButton />
          {features.cardsCreate ? (
            <Button disabled={listening} onClick={() => submitWith(formId, AS_CARD)}>
              {t.spoken.fromCapture}
            </Button>
          ) : null}
          <Button disabled={listening} onClick={() => submitWith(formId, 'convert')}>
            {t.capture.saveAndConvert}
          </Button>
          <Button variant="primary" type="submit" form={formId} disabled={listening}>
            {t.capture.save}
          </Button>
        </>
      }
    >
      <CaptureFields formId={formId} pasted={pasted} listen={listen} onListening={setListening} />
    </Modal>
  );
}
