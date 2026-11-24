import type { ReactNode } from 'react';
import { useApp } from '@/lib/app';
import { PickDemoDialog } from '@/components/pick';
import { PromoteDialog, RunDialog } from './delivery';
import { AttachDialog, ImageDialog } from './pending';
import { CaptureDialog, ConvertDialog } from './requests';
import { SearchDialog } from './search';
import { StartDialog } from './work';
import { PasteVariablesDialog } from '@/screens/variables';
import { TeachDialog } from '@/screens/brain';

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
    case 'attach':
      return <AttachDialog key={overlay.inboxId} inboxId={overlay.inboxId} />;
    case 'image':
      return <ImageDialog image={overlay.image} caption={overlay.caption} />;
    case 'pick-demo':
      return <PickDemoDialog />;
    case 'start':
      return <StartDialog key={overlay.taskId} taskId={overlay.taskId} />;
    case 'promote':
      return <PromoteDialog taskId={overlay.taskId} environment={overlay.environment} />;
    case 'run':
      return <RunDialog pipelineId={overlay.pipelineId} taskId={overlay.taskId} environment={overlay.environment} />;
    case 'paste-variables':
      return <PasteVariablesDialog />;
    case 'teach':
      return <TeachDialog key={overlay.noteId ?? 'new'} noteId={overlay.noteId} systemId={overlay.systemId} />;
  }
}
