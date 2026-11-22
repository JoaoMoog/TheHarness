import type { ReactNode } from 'react';
import { useApp } from '@/lib/app';
import { PromoteDialog, RunDialog } from './delivery';
import { CaptureDialog, ConvertDialog } from './requests';
import { SearchDialog } from './search';

/** Shows the one overlay that is open, if any. */
export function Overlays(): ReactNode {
  const { overlay } = useApp();
  if (!overlay) return null;

  switch (overlay.kind) {
    case 'capture':
      return <CaptureDialog />;
    case 'search':
      return <SearchDialog />;
    case 'convert':
      return <ConvertDialog inboxId={overlay.inboxId} />;
    case 'promote':
      return <PromoteDialog taskId={overlay.taskId} environment={overlay.environment} />;
    case 'run':
      return <RunDialog pipelineId={overlay.pipelineId} taskId={overlay.taskId} environment={overlay.environment} />;
  }
}
