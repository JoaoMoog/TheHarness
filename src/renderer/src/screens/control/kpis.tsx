import { Activity, CalendarClock, FlaskConical, Flame, Inbox, ListTodo, Siren, Workflow } from 'lucide-react';
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { datadogKpi, datadogTone, kpiTone, roomKpis } from '@shared/domain/control/kpis';
import { clock, dayLabel } from '@shared/presentation/format/dates';
import { KpiRow, KpiTile } from '@/components/kpi';
import { useReleaseBoard } from '@/components/release-board';
import { useApp } from '@/lib/app';
import { useHiddenFunctions } from '@/lib/functions';
import { navigate } from '@/lib/router';
import { t } from '@/textos';

const k = t.clareza.kpis;

/**
 * Os indicadores do alto da Sala (0.109.0): tarefas, o que espera você, erros
 * em produção, pipelines, homologação e a próxima subida. Cada um leva ao
 * detalhe. Ficam no lugar da frase do dia e da faixa das Subidas.
 */
export function RoomKpis({ compact = false }: { compact?: boolean }): ReactNode {
  const { snapshot, now, systemId, open } = useApp();
  const kpis = useMemo(() => roomKpis(snapshot, now, systemId), [snapshot, now, systemId]);
  const board = useReleaseBoard();
  // Os serviços no Datadog são um número só (0.119.0); some sem o Datadog ou com a função escondida em Ajustes.
  const off = useHiddenFunctions();
  const datadog = useMemo(() => (off.includes('datadog') ? undefined : datadogKpi(snapshot)), [off, snapshot]);
  const testing = board.counts.queue + board.counts.testing;
  const next = board.next;
  const nextAt = next ? new Date(next.at) : undefined;
  const testingDetail = board.counts.clashes > 0 ? k.clashes(board.counts.clashes) : board.counts.consent > 0 ? k.consent(board.counts.consent) : undefined;
  return (
    <KpiRow label={k.label} columns={datadog ? 7 : 6} className={compact ? '@min-[44rem]/kpis:grid-cols-3' : undefined}>
      <KpiTile
        id="tasks"
        icon={<ListTodo />}
        label={k.tasks}
        value={kpis.tasks.count}
        detail={kpis.tasks.urgent > 0 ? k.urgent(kpis.tasks.urgent) : undefined}
        tone={kpiTone('tasks', kpis)}
        hint={k.open.tasks}
        onClick={() => navigate({ screen: 'tasks' })}
      />
      <KpiTile
        id="waiting"
        icon={<Inbox />}
        label={k.waiting}
        value={kpis.waiting.count}
        detail={kpis.waiting.urgent > 0 ? k.urgent(kpis.waiting.urgent) : kpis.waiting.count === 0 ? k.allGood : undefined}
        tone={kpiTone('waiting', kpis)}
        hint={k.open.waiting}
        onClick={() => open({ kind: 'alerts', tab: 'needs' })}
      />
      <KpiTile
        id="production"
        icon={<Siren />}
        label={k.production}
        value={kpis.production}
        detail={kpis.production === 0 ? k.allGood : undefined}
        tone={kpiTone('production', kpis)}
        hint={k.open.production}
        onClick={() => open({ kind: 'incidents' })}
      />
      <KpiTile
        id="failed"
        icon={<Workflow />}
        label={k.failed}
        value={kpis.failed}
        detail={kpis.failed === 0 ? k.allGood : undefined}
        tone={kpiTone('failed', kpis)}
        hint={k.open.failed}
        onClick={() => navigate({ screen: 'pipelines' })}
      />
      <KpiTile
        id="testing"
        icon={<FlaskConical />}
        label={k.testing}
        value={testing}
        detail={testingDetail}
        tone={kpiTone('clashes', kpis, board.counts.clashes)}
        hint={k.open.testing}
        onClick={() => open({ kind: 'release-board' })}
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
        icon={next?.hotfix ? <Flame /> : <CalendarClock />}
        label={k.next}
        value={nextAt ? clock(nextAt) : '—'}
        detail={nextAt && next ? k.nextCount(dayLabel(nextAt, now), next.count) : k.nextNone}
        hint={k.open.next}
        onClick={() => open({ kind: 'release-board' })}
      />
    </KpiRow>
  );
}
