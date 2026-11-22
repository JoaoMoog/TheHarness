import type { ReactNode } from 'react';
import type { HarnessApi } from '@shared/api';
import type { Route } from '@shared/routes';
import { Shell } from '@/components/shell';
import { Overlays } from '@/dialogs';
import { AppProvider } from '@/lib/app';
import { useRoute } from '@/lib/router';
import { AgentsScreen } from '@/screens/agents';
import { ConnectionsScreen } from '@/screens/connections';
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
      return <TaskScreen cardId={route.cardId} />;
    case 'inbox':
      return <InboxScreen />;
    case 'promotions':
      return <PromotionsScreen />;
    case 'pipelines':
      return <PipelinesScreen pipelineId={route.pipelineId} />;
    case 'agents':
      return <AgentsScreen />;
    case 'connections':
      return <ConnectionsScreen />;
    case 'settings':
      return <SettingsScreen />;
  }
}

function Root(): ReactNode {
  const route = useRoute();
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
      <Root />
    </AppProvider>
  );
}
