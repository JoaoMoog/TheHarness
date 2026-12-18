import type { ReactNode } from 'react';
import { Modal } from '@/components/kit';
import { ReleaseBoardView } from '@/components/release-board';
import { useApp } from '@/lib/app';
import { t } from '@/textos';

/** O quadro das subidas em modal, aberto pela faixa da Sala: sem tela nova. */
export function ReleaseBoardDialog(): ReactNode {
  const { close } = useApp();
  return (
    <Modal title={t.subidas.board.title} kind="release" width="xl" onClose={close}>
      <p className="mb-4 text-sm text-muted-foreground">{t.subidas.board.hint}</p>
      <ReleaseBoardView />
    </Modal>
  );
}
