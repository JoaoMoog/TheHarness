import { AgentsMdDialog } from '@/components/agents-md';
import { SubirDialog } from './subir';
import { CompareModelsDialog } from '@/components/compare-models';
import { SpokenCardDialog } from './spoken-card';
import { CloseCardDialog, LooseLinksDialog, TrailDialog } from './trail';
import { ReorganizeDialog } from './reorganize';
import { CodeSessionsDialog } from './code-sessions';
import { DeleteTaskDialog } from './delete-task';
import { LaterDialog, ResumeThreadDialog, SwitchThreadDialog, TodayDialog } from './thread';
import { SlicesDialog } from '@/components/card-slicing';
import { PrEnvSettingsDialog } from '@/components/pr-environments';
import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { markFunctionUsed } from '@/lib/usage';
import { useApp } from '@/lib/app';
import { PromoteDialog, RunDialog } from './delivery';
import { WeekPlanDialog } from '@/screens/week-plan';
import { FirstDayDialog } from '@/screens/first-day';
import { IncidentDialog } from '@/screens/incident';
import { IncidentsDialog } from '@/components/production-incidents';
import { ConsentDialog, ReleaseDialog, RescheduleReleaseDialog, RunbookDialog, ScheduleReleaseDialog } from './release';
import { PeekDialog, PeekListDialog, PickPipelineDialog } from './control';
import { AttachDialog, ImageDialog } from './pending';
import { CaptureDialog } from './requests';
import { SearchDialog } from './search';
import { StartDialog } from './work';
import { DatadogDialog } from './datadog';
import { NowDialog } from '@/screens/control/now';
import { HomologNoticeDialog, TeamDialog, TeamPersonDialog, TeamRosterDialog } from './team';
import { AgentFlowDialog } from './flow';
import { EsteiraStartDialog } from './esteira';
import { ReleaseBoardDialog } from './release-board';
import { AgentGuideDialog } from '@/components/agent-guide';
import { CardStatusDialog } from '@/components/card-status';
import { SpecDialog } from '@/components/spec';
import { HotspotsDialog } from '@/components/hotspots';
import { TimeMachineDialog } from '@/components/time-machine';
import { ForecastDialog } from '@/components/forecast';
import { PasteVariablesDialog } from '@/screens/variables';
import { TeachDialog } from '@/screens/brain';
import { RoomLayoutDialog } from '@/screens/control';
import { GlossaryDialog } from '@/components/help';
import { WorkMapDialog } from '@/components/work-map';
import { MagnifierDialog } from '@/components/magnifier';
import { WhatsNewDialog } from '@/components/whats-new';
import { AlertsDialog } from '@/components/alerts';
import { DailyDialog } from './my-day';
import { FollowUpMessageDialog, WaitingDialog } from '@/components/follow-ups';
import { DemoScriptDialog, TellRequesterDialog, WikiDialog } from '@/components/people';
import { RecipeDialog } from '@/components/habits';
import { DeliveryCardDialog, RetroDialog, TeamDailyDialog } from '@/components/rituals';

/** Mostra a camada que estiver aberta, se houver. */
export function Overlays(): ReactNode {
  const { overlay } = useApp();
  const kind = overlay?.kind;
  // Abrir o modal de uma função conta como uso dela (a limpeza sugerida, 0.47.0).
  useEffect(() => markFunctionUsed(kind === 'week-plan' ? 'plan' : kind === 'first-day' ? 'firstDay' : undefined), [kind]);
  if (!overlay) return null;

  switch (overlay.kind) {
    case 'switch-thread':
      return <SwitchThreadDialog key={`${overlay.from}-${overlay.to ?? ''}`} from={overlay.from} to={overlay.to} start={overlay.start} />;
    case 'today':
      return <TodayDialog />;
    case 'later':
      return <LaterDialog />;
    case 'resume-thread':
      return <ResumeThreadDialog away={overlay.away} since={overlay.since} />;
    case 'capture':
      return <CaptureDialog pasted={overlay.pasted} listen={overlay.listen} />;
    case 'search':
      return <SearchDialog query={overlay.query} />;
    case 'attach':
      return <AttachDialog key={overlay.inboxId} inboxId={overlay.inboxId} />;
    case 'image':
      return <ImageDialog image={overlay.image} caption={overlay.caption} />;
    case 'start':
      return <StartDialog key={overlay.taskId} taskId={overlay.taskId} />;
    case 'promote':
      // Homologação sobe pelo "Subir" da Gestão de release (18/12); desenvolvimento segue no modal de sempre.
      return overlay.environment === 'hml' ? (
        <SubirDialog target="hml" taskId={overlay.taskId} />
      ) : (
        <PromoteDialog taskId={overlay.taskId} environment={overlay.environment} scheduledFor={overlay.scheduledFor} />
      );
    case 'release-desk':
      return <SubirDialog target={overlay.target} taskId={overlay.taskId} taskIds={overlay.taskIds} />;
    case 'consent':
      return <ConsentDialog key={overlay.taskId} taskId={overlay.taskId} />;
    case 'release':
      return <ReleaseDialog taskIds={overlay.taskIds} scheduledFor={overlay.scheduledFor} />;
    case 'reschedule-release':
      return <RescheduleReleaseDialog releaseId={overlay.releaseId} />;
    case 'runbook':
      return <RunbookDialog key={overlay.releaseId} releaseId={overlay.releaseId} />;
    case 'run':
      return <RunDialog pipelineId={overlay.pipelineId} taskId={overlay.taskId} environment={overlay.environment} />;
    case 'paste-variables':
      return <PasteVariablesDialog />;
    case 'teach':
      return <TeachDialog key={overlay.noteId ?? 'new'} noteId={overlay.noteId} systemId={overlay.systemId} />;
    case 'schedule-release':
      return <ScheduleReleaseDialog taskIds={overlay.taskIds} scheduledFor={overlay.scheduledFor} pipelines={overlay.pipelines} emergency={overlay.emergency} />;
    case 'pick-pipeline':
      return <PickPipelineDialog />;
    case 'homolog-notice':
      return <HomologNoticeDialog />;
    case 'team-person':
      return <TeamPersonDialog key={overlay.personKey} personKey={overlay.personKey} />;
    case 'team-roster':
      return <TeamRosterDialog />;
    case 'team':
      return <TeamDialog />;
    case 'datadog':
      return <DatadogDialog />;
    case 'now':
      return <NowDialog />;
    case 'peek':
      return <PeekDialog key={JSON.stringify(overlay.target)} target={overlay.target} />;
    case 'peek-list':
      return <PeekListDialog list={overlay.list} />;
    case 'release-board':
      return <ReleaseBoardDialog />;
    case 'esteira-start':
      return <EsteiraStartDialog key={overlay.taskIds.join(',')} taskIds={overlay.taskIds} />;
    case 'agent-flow':
      return <AgentFlowDialog key={overlay.taskId} taskId={overlay.taskId} fromButton={overlay.fromButton} />;
    case 'agent-guide':
      return <AgentGuideDialog key={overlay.agent} agent={overlay.agent} />;
    case 'spec':
      return <SpecDialog key={overlay.taskId} taskId={overlay.taskId} start={overlay.start} />;
    case 'hotspots':
      return <HotspotsDialog key={overlay.systemId ?? 'all'} systemId={overlay.systemId} />;
    case 'time-machine':
      return <TimeMachineDialog />;
    case 'forecast':
      return <ForecastDialog key={overlay.cardId} cardId={overlay.cardId} title={overlay.title} />;
    case 'card-status':
      return <CardStatusDialog key={overlay.cardId} cardId={overlay.cardId} title={overlay.title} />;
    case 'trail':
      return <TrailDialog key={overlay.taskId} taskId={overlay.taskId} />;
    case 'close-card':
      return <CloseCardDialog key={overlay.taskId} taskId={overlay.taskId} />;
    case 'loose-links':
      return <LooseLinksDialog />;
    case 'room-layout':
      return <RoomLayoutDialog />;
    case 'glossary':
      return <GlossaryDialog key={overlay.term ?? 'all'} term={overlay.term} />;
    case 'whats-new':
      return <WhatsNewDialog all={overlay.all} />;
    case 'alerts':
      return <AlertsDialog tab={overlay.tab} />;
    case 'daily':
      return <DailyDialog />;
    case 'waiting-on':
      return <WaitingDialog key={overlay.taskId} taskId={overlay.taskId} />;
    case 'follow-up-message':
      return <FollowUpMessageDialog key={`${overlay.taskId}-${overlay.message}`} taskId={overlay.taskId} message={overlay.message} />;
    case 'tell-requester':
      return <TellRequesterDialog key={overlay.taskId} taskId={overlay.taskId} />;
    case 'wiki':
      return <WikiDialog key={overlay.taskId} taskId={overlay.taskId} />;
    case 'demo-script':
      return <DemoScriptDialog />;
    case 'slices':
      return <SlicesDialog key={overlay.taskId} taskId={overlay.taskId} />;
    case 'pr-env-settings':
      return <PrEnvSettingsDialog />;
    case 'agents-md':
      return <AgentsMdDialog repositoryId={overlay.repositoryId} />;
    case 'compare-models':
      return <CompareModelsDialog agent={overlay.agent} taskId={overlay.taskId} />;
    case 'spoken-card':
      return <SpokenCardDialog listen={overlay.listen} text={overlay.text} inboxId={overlay.inboxId} taskId={overlay.taskId} systemId={overlay.systemId} systemWhy={overlay.systemWhy} ready={overlay.ready} codeSessionId={overlay.codeSessionId} trailKey={overlay.trailKey} requestId={overlay.requestId} images={overlay.images} files={overlay.files} />;
    case 'reorganize':
      return <ReorganizeDialog />;
    case 'code-sessions':
      return <CodeSessionsDialog {...(overlay.only ? { only: overlay.only } : {})} />;
    case 'delete-task':
      return <DeleteTaskDialog key={overlay.taskId} taskId={overlay.taskId} />;
    case 'work-map':
      return <WorkMapDialog />;
    case 'magnifier':
      return <MagnifierDialog key={overlay.text} text={overlay.text} />;
    case 'recipe':
      return <RecipeDialog key={overlay.recipeId ?? 'suggest'} recipeId={overlay.recipeId} />;
    case 'team-daily':
      return <TeamDailyDialog />;
    case 'retro':
      return <RetroDialog />;
    case 'delivery-card':
      return <DeliveryCardDialog key={overlay.releaseId ?? 'last'} releaseId={overlay.releaseId} />;
    case 'week-plan':
      return <WeekPlanDialog />;
    case 'first-day':
      return <FirstDayDialog />;
    case 'incidents':
      return <IncidentsDialog />;
    case 'incident':
      return <IncidentDialog key={overlay.incidentId} incidentId={overlay.incidentId} />;
  }
}
