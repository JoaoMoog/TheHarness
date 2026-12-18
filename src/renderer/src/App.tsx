import { Festive } from '@/components/festive';
import { useAskToday, useResumeAfterAway } from '@/components/thread';
import { useEffect } from 'react';
import type { ReactNode } from 'react';
import type { MaestroApi } from '@shared/contracts/api';
import { isScreenAvailable } from '@shared/domain/connections/features';
import { isScreenHidden } from '@shared/domain/settings/functions';
import { useHiddenFunctions } from '@/lib/functions';
import { ScreenErrorBoundary } from '@/components/screen-error';
import { HOME, hashFor, modalLinkOf, parseHash, placeOf } from '@shared/contracts/routes';
import type { Route } from '@shared/contracts/routes';
import { Shell, availableTabs } from '@/components/shell';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Overlays } from '@/dialogs';
import { Tour } from '@/components/tour';
import { startTourIfFirstTime } from '@/lib/tour';
import { startFirstDayIfFirstTime } from '@/components/chat/first-day-chat';
import { AppProvider, useApp } from '@/lib/app';
import { navigate, useRoute } from '@/lib/router';
import { useWhatsNewOnUpdate } from '@/lib/whats-new';
import { NewsWalk } from '@/components/whats-new';
import { useDensity } from '@/lib/density';
import { useRememberPlace } from '@/lib/restore';
import { KeyboardShortcuts } from '@/components/shortcuts';
import { AgentsScreen } from '@/screens/agents';
import { BrainScreen } from '@/screens/brain';
import { CostsScreen } from '@/screens/costs';
import { LearningScreen } from '@/screens/learning';
import { ConnectionsScreen } from '@/screens/connections';
import { ControlRoomScreen } from '@/screens/control';
import { PipelinesScreen } from '@/screens/pipelines';
import { ScheduleScreen } from '@/screens/schedule';
import { SettingsScreen } from '@/screens/settings';
import { TaskScreen } from '@/screens/task';
import { TasksScreen } from '@/screens/tasks';

function Screen({ route }: { route: Route }): ReactNode {
  switch (route.screen) {
    case 'control':
      return <ControlRoomScreen />;
    case 'tasks':
      return <TasksScreen />;
    case 'task':
      return <TaskScreen taskRef={route.ref} />;
    case 'promotions':
      return <ScheduleScreen />;
    case 'schedule':
      return <ScheduleScreen />;
    case 'environments':
      return <ScheduleScreen part="history" />;
    case 'pipelines':
      return <PipelinesScreen pipelineId={route.pipelineId} />;
    case 'agents':
      return <AgentsScreen />;
    case 'brain':
      return <BrainScreen />;
    case 'costs':
      return <CostsScreen />;
    case 'learning':
      return <LearningScreen />;
    case 'connections':
      return <ConnectionsScreen />;
    case 'settings':
      return <SettingsScreen part={route.part} />;
  }
}

function Root(): ReactNode {
  const asked = useRoute();
  const { features, open } = useApp();
  const hidden = useHiddenFunctions();
  // O endereço de uma tela que precisa de conexão (um link antigo, um endereço digitado) leva a outra
  // aba do mesmo lugar que funcione (Inteligência sem Agentes abre o Cérebro), ou ao início.
  // Uma tela escondida em Ajustes › Funções faz o mesmo: o link leva a outra aba do lugar.
  const available = isScreenAvailable(asked.screen, features) && !isScreenHidden(asked.screen, hidden);
  const route = available ? asked : (availableTabs(placeOf(asked), features, hidden)[0] ?? HOME);
  const target = hashFor(route);
  useEffect(() => {
    if (!available) navigate(parseHash(target));
  }, [available, target]);
  // Um endereço antigo do que virou modal (#planejar, #primeiro-dia, #incidente-…): a tela de baixo, com o modal aberto.
  useEffect(() => {
    const follow = (): void => {
      const link = modalLinkOf(window.location.hash);
      if (!link) return;
      // Sem um "hashchange" a mais: a tela de baixo já é a que o endereço antigo mostra, e o modal fecharia com ele.
      window.history.replaceState(window.history.state, '', hashFor(link.under));
      open(link.modal);
    };
    follow();
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, [open]);
  // Depois de uma atualização, as novidades desta versão aparecem uma vez.
  useWhatsNewOnUpdate();
  // A tela e a rolagem ficam guardadas para o app voltar aqui na próxima vez; o tamanho escolhido vale já.
  useRememberPlace(target);
  useDensity();
  // Uma coisa por vez: de volta depois de um tempo longe, onde você estava; e, uma vez por dia, as de hoje.
  useResumeAfterAway();
  useAskToday();
  // Na primeira vez que a pessoa abre o app, um passeio pela Sala de controle mostra o que é cada coisa.
  const atRoom = route.screen === 'control';
  useEffect(() => {
    if (atRoom && !startFirstDayIfFirstTime()) startTourIfFirstTime();
  }, [atRoom]);

  // No app de computador, o que acabou de ser pego da tela aparece onde dá para conferir.
  return (
    <>
      <Shell route={route}>
        {/* Uma tela que quebra mostra o erro no lugar dela; trocar de tela começa de novo. */}
        <ScreenErrorBoundary key={target}>
          <Screen route={route} />
        </ScreenErrorBoundary>
      </Shell>
      <Overlays />
      <KeyboardShortcuts />
      <Tour />
      <NewsWalk />
      {/* Os enfeites (Ajustes › Enfeites): a neve do Natal ou os agentes passeando. */}
      <Festive />
    </>
  );
}

export function App({ api }: { api: MaestroApi }): ReactNode {
  return (
    <AppProvider api={api}>
      <TooltipProvider>
        <Root />
      </TooltipProvider>
    </AppProvider>
  );
}
