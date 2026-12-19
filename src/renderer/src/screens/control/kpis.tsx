import { Activity, CalendarClock, FlaskConical, Flame, GitBranch, Hourglass, Inbox, Siren, Workflow } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { datadogKpi, datadogTone, kpiTone, roomKpis } from '@shared/domain/control/kpis';
import { blocksRelease, homologLines, nextRelease, stalledTasks, worseAfterRelease } from '@shared/domain/control/dashboard';
import { needsMe } from '@shared/domain/control/needs-me';
import { clock, dayLabel } from '@shared/presentation/format/dates';
import { KpiRow, KpiTile } from '@/components/kpi';
import { useDeadBranchCount } from '@/components/dead-branches';
import { useReleaseBoard } from '@/components/release-board';
import { useApp } from '@/lib/app';
import { useHiddenFunctions } from '@/lib/functions';
import { writeRemembered } from '@/lib/remembered';
import { navigate } from '@/lib/router';
import { t } from '@/textos';
import { FailingPipelinesDialog, useFailingPipelines } from './dashboard';

const k = t.clareza.kpis;

/**
 * Os indicadores do alto do Dashboard, na ordem da lista que o João aprovou (19/12): o que espera você, produção,
 * o Datadog, o que sobe, a homologação, as pipelines, as tarefas paradas e as branches sem uso. Cada um leva ao
 * detalhe; a cor diz se precisa de alguém.
 */
export function RoomKpis({ compact = false }: { compact?: boolean }): ReactNode {
  const { snapshot, now, systemId, open } = useApp();
  const kpis = useMemo(() => roomKpis(snapshot, now, systemId), [snapshot, now, systemId]);
  const board = useReleaseBoard();
  // Os serviços no Datadog são um número só (0.119.0); some sem o Datadog ou com a função escondida em Ajustes.
  const off = useHiddenFunctions();
  const datadog = useMemo(() => (off.includes('datadog') ? undefined : datadogKpi(snapshot)), [off, snapshot]);
  // As pipelines falhando abrem num modal (0.128.0): o bloco delas saiu do Dashboard porque repetia este número.
  const [showFailing, setShowFailing] = useState(false);

  // 1. O que espera você: a caixa (aprovações, PRs, prazos) e os pedidos que ainda não viraram card.
  const needs = useMemo(() => needsMe(snapshot, now, systemId), [snapshot, now, systemId]);
  const reviews = needs.filter((item) => item.kind === 'review').length;
  const requests = snapshot.inbox.filter((item) => item.auto?.step !== 'organizing' && (systemId === null || item.systemId === undefined || item.systemId === systemId)).length;
  const waiting = needs.length + requests;

  // 2. Produção: os erros de agora e se a última subida piorou alguma coisa.
  const worse = useMemo(() => worseAfterRelease(snapshot.releases, now), [snapshot.releases, now]);

  // 3. O que sobe: a próxima, se está pronta e o que falta.
  const next = useMemo(() => nextRelease(board, snapshot.releases, snapshot.tasks), [board, snapshot.releases, snapshot.tasks]);
  const nextAt = board.next ? new Date(board.next.at) : undefined;
  const missing = next ? next.issues.filter(blocksRelease).length : 0;

  // 4. Homologação: o que está lá e o que está sem de acordo ou esquecido.
  const homolog = useMemo(() => homologLines(board, snapshot.tasks, now), [board, snapshot.tasks, now]);
  const noConsent = homolog.filter((line) => line.noConsent).length;
  const stale = homolog.filter((line) => line.item.stale).length;

  // 5. Pipelines falhando: as que quebraram (a última execução falhou), as mesmas do painel.
  const failing = useFailingPipelines();

  // 7. Tarefas paradas.
  const stalled = useMemo(() => stalledTasks(snapshot, now, systemId), [snapshot, now, systemId]);

  // 8. Branches sem uso.
  const branches = useDeadBranchCount();

  return (
    <KpiRow label={k.label} columns={datadog ? 8 : 7} className={compact ? '@min-[44rem]/kpis:grid-cols-3' : undefined}>
      <KpiTile
        id="waiting"
        icon={<Inbox />}
        label={k.waiting}
        value={waiting}
        detail={waiting === 0 ? k.allGood : k.waitingDetail(reviews, requests) || (kpis.waiting.urgent > 0 ? k.urgent(kpis.waiting.urgent) : undefined)}
        tone={kpis.waiting.urgent > 0 ? 'warn' : waiting === 0 ? 'ok' : 'neutral'}
        hint={k.open.waiting}
        onClick={() => open({ kind: 'alerts', tab: 'needs' })}
      />
      <KpiTile
        id="production"
        icon={<Siren />}
        label={k.production}
        value={kpis.production}
        detail={worse ? k.worse : kpis.production === 0 ? k.allGood : undefined}
        tone={worse ? 'bad' : kpiTone('production', kpis)}
        hint={k.open.production}
        onClick={() => open({ kind: 'incidents' })}
      />
      {datadog ? (
        <KpiTile
          id="datadog"
          icon={<Activity />}
          label={k.datadog}
          value={datadog.total > 0 ? datadog.attention : '—'}
          detail={datadog.total === 0 ? k.datadogNone : datadog.alert > 0 ? k.datadogAlert(datadog.alert) : datadog.attention === 0 ? k.allGood : k.datadogOf(datadog.total)}
          tone={datadogTone(datadog)}
          hint={k.open.datadog}
          onClick={() => open({ kind: 'datadog' })}
        />
      ) : null}
      <KpiTile
        id="next"
        icon={board.next?.hotfix || next?.issues.includes('emergency') ? <Flame /> : <CalendarClock />}
        label={k.next}
        value={nextAt ? clock(nextAt) : '—'}
        detail={nextAt ? (missing > 0 ? k.nextMissing(dayLabel(nextAt, now), missing) : k.nextReady(dayLabel(nextAt, now))) : k.nextNone}
        tone={!nextAt ? 'neutral' : missing > 0 ? 'warn' : 'ok'}
        hint={k.open.next}
        onClick={() => open({ kind: 'release-board' })}
      />
      <KpiTile
        id="testing"
        icon={<FlaskConical />}
        label={k.testing}
        value={homolog.length}
        detail={k.testingDetail(noConsent, stale) || undefined}
        tone={stale > 0 || noConsent > 0 ? 'warn' : 'neutral'}
        hint={k.open.testing}
        onClick={() => open({ kind: 'release-board' })}
      />
      <KpiTile
        id="failed"
        icon={<Workflow />}
        label={k.failed}
        value={failing.length}
        detail={failing.length === 0 ? k.allGood : failing[0]!.pipeline.name}
        tone={failing.length > 0 ? 'bad' : 'ok'}
        hint={k.open.failed}
        onClick={() => setShowFailing(true)}
      />
      <KpiTile
        id="stalled"
        icon={<Hourglass />}
        label={k.stalled}
        value={stalled.length}
        detail={stalled[0] ? k.stalledDetail(stalled[0].days) : k.allGood}
        tone={stalled.length > 0 ? 'warn' : 'ok'}
        hint={k.open.stalled}
        onClick={() => navigate({ screen: 'tasks' })}
      />
      <KpiTile
        id="branches"
        icon={<GitBranch />}
        label={k.branches}
        value={branches.count ?? '—'}
        detail={branches.count === undefined ? (branches.looking ? k.branchesLooking : k.branchesNone) : branches.merged > 0 ? k.branchesDetail(branches.merged) : branches.count === 0 ? k.allGood : undefined}
        tone={branches.count === undefined ? 'neutral' : branches.count > 0 ? 'warn' : 'ok'}
        hint={k.open.branches}
        onClick={() => {
          // Abre a Gestão de release já na parte das branches sem uso.
          writeRemembered('gestao-release:parte', 'dead');
          navigate({ screen: 'schedule' });
        }}
      />
      {showFailing ? <FailingPipelinesDialog onClose={() => setShowFailing(false)} /> : null}
    </KpiRow>
  );
}
