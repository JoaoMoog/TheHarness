import type { ReactNode } from 'react';
import { Modal } from '@/components/kit';
import { DatadogServices } from '@/components/datadog-services';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/** Os serviços no Datadog, inteiros, ao clicar no indicador do alto da Sala (0.119.0: o bloco virou um número). */
export function DatadogDialog(): ReactNode {
  const { close } = useApp();
  return (
    <Modal title={t.clareza.kpis.datadog} width="lg" onClose={close}>
      <DatadogServices />
    </Modal>
  );
}
