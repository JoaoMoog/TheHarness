import { useId } from 'react';
import type { ReactNode } from 'react';
import { CaptureFields } from '@/components/capture';
import { Button, CancelButton, Modal, submitWith } from '@/components/kit';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/* ------------------------------------------------------ jotting it down */

/**
 * "Anotar pedido" in a window: only the text. "Virar tarefa" makes the task
 * right away; there is no form to fill in. Whatever is wrong is corrected on
 * the task itself.
 */
export function CaptureDialog({ pasted }: { pasted?: string }): ReactNode {
  const { close } = useApp();
  const formId = useId();
  return (
    <Modal
      title={t.capture.title}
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
