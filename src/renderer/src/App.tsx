import { useEffect } from 'react';
import type { ReactNode } from 'react';
import type { HarnessApi } from '@shared/api';
import { isScreenAvailable } from '@shared/rules/features';
import { HOME } from '@shared/routes';
import type { Route } from '@shared/routes';
import { Shell } from '@/components/shell';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Overlays } from '@/dialogs';
import { AppProvider, useApp } from '@/lib/app';
import { wireCaptureTest } from '@/lib/capture-test';
import { navigate, useRoute } from '@/lib/router';
import { AgentsScreen } from '@/screens/agents';
import { BrainScreen } from '@/screens/brain';
import { ConnectionsScreen } from '@/screens/connections';
import { ConversationScreen } from '@/screens/conversation';
import { InboxScreen } from '@/screens/inbox';
import { OverviewScreen } from '@/screens/overview';
import { PipelinesScreen } from '@/screens/pipelines';
import { PromotionsScreen } from '@/screens/promotions';
import { SettingsScreen } from '@/screens/settings';
import { TaskScreen } from '@/screens/task';
import { TasksScreen } from '@/screens/tasks';

function Screen({ route }: { route: Route }): ReactNode {
  switch (route.screen) {
    case 'overview':
      return <OverviewScreen />;
    case 'tasks':
      return <TasksScreen />;
    case 'task':
      return <TaskScreen taskRef={route.ref} />;
    case 'inbox':
      return <InboxScreen />;
    case 'promotions':
      return <PromotionsScreen />;
    case 'pipelines':
      return <PipelinesScreen pipelineId={route.pipelineId} />;
    case 'agents':
      return <AgentsScreen />;
    case 'brain':
      return <BrainScreen />;
    case 'connections':
      return <ConnectionsScreen />;
    case 'settings':
      return <SettingsScreen />;
    case 'conversation':
      return <ConversationScreen />;
  }
}

function Root(): ReactNode {
  const asked = useRoute();
  const { features } = useApp();
  // An address for a place that needs a connection (an old link, a typed address) leads home instead.
  const available = isScreenAvailable(asked.screen, features);
  const route = available ? asked : HOME;
  useEffect(() => {
    if (!available) navigate(HOME);
  }, [available]);

  // In the desktop app, what was just picked from the screen is shown where it can be checked.
  useEffect(() => wireCaptureTest(() => navigate({ screen: 'settings' })), []);
  return (
    <>
      <Shell route={route}>
        <Screen route={route} />
      </Shell>
      <Overlays />
    </>
  );
}

export function App({ api }: { api: HarnessApi }): ReactNode {
  return (
    <AppProvider api={api}>
      <TooltipProvider>
        <Root />
      </TooltipProvider>
    </AppProvider>
  );
}
