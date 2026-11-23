import type { ReactNode } from 'react';
import { useApp } from '@/lib/app';
import { PromoteDialog, RunDialog } from './delivery';
import { CaptureDialog, ConvertDialog } from './requests';
import { SearchDialog } from './search';
import { StartDialog } from './work';

/** Shows the one overlay that is open, if any. */
export function Overlays(): ReactNode {
  const { overlay } = useApp();
  if (!overlay) return null;

  switch (overlay.kind) {
    case 'capture':
      return <CaptureDialog pasted={overlay.pasted} />;
    case 'search':
      return <SearchDialog />;
    case 'convert':
      return <ConvertDialog key={overlay.inboxId} inboxId={overlay.inboxId} />;
    case 'start':
      return <StartDialog key={overlay.taskId} taskId={overlay.taskId} />;
    case 'promote':
      return <PromoteDialog taskId={overlay.taskId} environment={overlay.environment} />;
    case 'run':
      return <RunDialog pipelineId={overlay.pipelineId} taskId={overlay.taskId} environment={overlay.environment} />;
  }
}
