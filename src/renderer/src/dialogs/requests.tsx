import { useId } from 'react';
import type { ReactNode } from 'react';
import { CaptureFields } from '@/components/capture';
import { Button, CancelButton, Modal, submitWith } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/* ------------------------------------------------------ anotar o pedido */

/**
 * "Anotar pedido" numa janela: só o texto. "Virar tarefa" cria a tarefa na
 * hora; não há formulário para preencher. O que estiver errado é corrigido na
 * própria tarefa.
 */
export function CaptureDialog({ pasted }: { pasted?: string }): ReactNode {
  const { close } = useApp();
  const formId = useId();
  return (
    <Modal
      title={t.capture.title}
      kind="request"
      onClose={close}
      footer={
        <>
          <CancelButton />
          <Button onClick={() => submitWith(formId, 'convert')}>{t.capture.saveAndConvert}</Button>
          <Button variant="primary" type="submit" form={formId}>
            {t.capture.save}
          </Button>
        </>
      }
    >
      <CaptureFields formId={formId} pasted={pasted} />
    </Modal>
  );
}
