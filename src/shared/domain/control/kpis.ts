import type { Snapshot } from '../snapshot';
import { serviceNeedsAttention } from '../delivery/datadog';
import { failedToday, productionErrors } from './day-sentence';
import { needsMe } from './needs-me';
import { openTasks } from './room';

/**
 * Os indicadores do alto da Sala (0.109.0, pedido do João: "usar mais KPIs,
 * porque tá com muito texto"). Bate o olho e entende: um número grande por
 * coisa, com um detalhe curto embaixo, e um clique leva para onde aquilo se
 * resolve. Substituem a frase do dia e a faixa das Subidas: nenhum número
 * aparece em dois lugares da Sala.
 *
 * Aqui só os números que vêm do retrato; os das Subidas vêm do quadro delas
 * (`domain/delivery/release-board`), montado na tela.
 */

export type KpiTone = 'bad' | 'warn' | 'ok' | 'neutral';

export interface RoomKpis {
  /** As tarefas abertas com a pessoa e, delas, as urgentes. */
  tasks: { count: number; urgent: number };
  /** O que espera a pessoa (a caixa "Precisa de mim") e, disso, o urgente. */
  waiting: { count: number; urgent: number };
  /** Erros em produção ativos. */
  production: number;
  /** Pipelines cuja última execução de hoje falhou. */
  failed: number;
}

export function roomKpis(snapshot: Snapshot, now: Date, systemId: string | null): RoomKpis {
  const tasks = openTasks(snapshot, systemId);
  const waiting = needsMe(snapshot, now, systemId);
  return {
    tasks: { count: tasks.length, urgent: tasks.filter((task) => task.priority === 1).length },
    waiting: { count: waiting.length, urgent: waiting.filter((item) => item.tone === 'danger').length },
    production: productionErrors(snapshot, systemId),
    failed: failedToday(snapshot, now, systemId),
  };
}

/**
 * Os serviços no Datadog num número (0.119.0, pedido do João: "só com número, não precisa ter um card"): quantos pedem
 * atenção (em alerta, em aviso ou com erros subindo), quantos em alerta e quantos ao todo. Sem o Datadog, nada.
 */
export interface DatadogKpi {
  attention: number;
  alert: number;
  total: number;
}

export function datadogKpi(snapshot: Snapshot): DatadogKpi | undefined {
  const connected = snapshot.connections.some((each) => each.id === 'datadog' && each.status === 'connected');
  const services = snapshot.datadog?.services;
  if (!connected && !services) return undefined;
  const list = services ?? [];
  return { attention: list.filter(serviceNeedsAttention).length, alert: list.filter((each) => each.state === 'alert').length, total: list.length };
}

/** Vermelho com serviço em alerta, âmbar com algum pedindo atenção, verde com todos bem. */
export function datadogTone(kpi: DatadogKpi): KpiTone {
  return kpi.alert > 0 ? 'bad' : kpi.attention > 0 ? 'warn' : kpi.total > 0 ? 'ok' : 'neutral';
}

/** A cor de um número: vermelho quando algo está mal, âmbar quando algo urgente espera, verde quando zerou o que precisa zerar. */
export function kpiTone(kind: keyof RoomKpis | 'clashes', kpis: RoomKpis, clashes = 0): KpiTone {
  switch (kind) {
    case 'production':
      return kpis.production > 0 ? 'bad' : 'ok';
    case 'failed':
      return kpis.failed > 0 ? 'bad' : 'ok';
    case 'waiting':
      return kpis.waiting.urgent > 0 ? 'warn' : kpis.waiting.count === 0 ? 'ok' : 'neutral';
    case 'tasks':
      return kpis.tasks.urgent > 0 ? 'warn' : 'neutral';
    case 'clashes':
      return clashes > 0 ? 'warn' : 'neutral';
  }
}
