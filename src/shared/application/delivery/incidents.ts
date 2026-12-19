import { systemOfService } from '../../domain/connections/my-boards';
import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { HealthLogErrors, IncidentSource, ProductionIncident } from '../../domain/model';
import { datadogAlarms, datadogConfig, errorQuery } from '../../domain/delivery/datadog';
import { datadogConnected } from './datadog';
import { openedWar } from '../../domain/delivery/war-room';
import { causeOf, incidentConfig, incidentDraft, keepIncidents, LOGS_BEFORE_MINUTES, newFirings, suspectRelease, systemOfIncident, withCleared, withTemplatesFilled } from '../../domain/delivery/incident';
import { changeTask } from '../../domain/connections/connected-state';
import * as change from '../../domain/tasks/transitions';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import type { Services } from '../ports';
import { releaseRepositoryChanges } from './health';

/**
 * Erro em produção vira card, pela AWS e pelo Datadog de verdade.
 *
 * A cada poucos minutos, com a AWS (ou o Datadog) conectada, o app olha os
 * alarmes de produção (os de SAUDE_ALARMES) e os monitores do Datadog em
 * alerta (os de DATADOG_MONITORES). Um alarme que entrou em alarme vira um
 * erro em produção: os erros dos logs de SAUDE_LOGS perto do disparo, a
 * provável causa (a Subida mais recente e o commit mais suspeito) e o sistema.
 * Com PRODUCAO_ERRO_CARD em "fazer", a tarefa, o card de bug e o fluxo do
 * agente de bug começam sozinhos; em "propor", esperam o clique na Sala.
 *
 * Só lê a AWS: nada muda lá.
 */

export interface IncidentsHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** Cria o card da tarefa no board do sistema. */
  createCard(taskId: string): Promise<void>;
  /** Começa o fluxo de bug dos agentes na tarefa. */
  runBugFlow(taskId: string): Promise<void>;
}

export type IncidentActions = Pick<MaestroApi, 'makeIncidentCard' | 'ignoreIncident'> & {
  /** Uma olhada nos alarmes, quando já passou o intervalo. */
  tick(): Promise<void>;
  dispose(): void;
};

/** De quanto em quanto tempo perguntar à AWS. */
export const INCIDENTS_EVERY_MS = 2 * 60_000;
/** Um alarme que disparou antes disso não vira card: é de antes de o app estar olhando. */
const OLDEST_FIRING_MS = 24 * 3_600_000;
const SAMPLES = 3;

export function incidentActions(host: IncidentsHost): IncidentActions {
  const { read, write, services } = host;
  let lookedAt = 0;
  let looking: Promise<void> | null = null;
  let disposed = false;
  const making = new Map<string, Promise<void>>();

  const incidentsOf = (snapshot: Snapshot): ProductionIncident[] => snapshot.incidents ?? [];

  function patch(id: string, change: (incident: ProductionIncident) => ProductionIncident): void {
    const snapshot = read();
    write({ ...snapshot, incidents: incidentsOf(snapshot).map((incident) => (incident.id === id ? change(incident) : incident)) });
  }

  /**
   * Os erros nos logs perto do disparo: um pouco antes dele até agora (no
   * máximo um pouco depois). Do CloudWatch, os grupos de SAUDE_LOGS; do
   * Datadog, os logs de erro de cada serviço do monitor.
   */
  async function logsAround(firing: { since: string; source: IncidentSource; services?: string[] }, now: string): Promise<HealthLogErrors[]> {
    const { since } = firing;
    const from = new Date(new Date(since).getTime() - LOGS_BEFORE_MINUTES * 60_000).toISOString();
    const to = new Date(Math.min(new Date(now).getTime(), new Date(since).getTime() + LOGS_BEFORE_MINUTES * 60_000)).toISOString();
    const shorten = (group: string, errors: { count: number; samples: string[]; more: boolean }): HealthLogErrors => ({
      group,
      count: errors.count,
      samples: errors.samples.slice(0, SAMPLES).map((line) => line.slice(0, 300)),
      ...(errors.more ? { more: true } : {}),
    });
    if (firing.source === 'datadog') {
      const datadog = services.datadog;
      if (!datadog) return [];
      const env = datadogConfig(read().variables).env;
      const found = await Promise.allSettled(
        (firing.services ?? []).slice(0, SAMPLES).map(async (service) => shorten(`service:${service}`, await datadog.errorLogs({ query: errorQuery(env, service), from, to }))),
      );
      return found.flatMap((each) => (each.status === 'fulfilled' ? [each.value] : []));
    }
    const config = incidentConfig(read().variables);
    const aws = services.health!;
    const found = await Promise.allSettled(config.logGroups.map(async (group) => shorten(group, await aws.logErrors({ group, pattern: config.errorPattern, from, to }))));
    return found.flatMap((each) => (each.status === 'fulfilled' ? [each.value] : []));
  }

  /** Os alarmes de agora, de cada lugar que avisa: o CloudWatch (com a AWS) e o Datadog (conectado). Um que falha não segura o outro. */
  async function alarmsNow(): Promise<Array<{ name: string; state: 'OK' | 'ALARM' | 'INSUFFICIENT_DATA'; reason?: string; since?: string; source: IncidentSource; link?: string; services?: string[] }>> {
    const config = incidentConfig(read().variables);
    const aws = services.health;
    const datadog = services.datadog;
    const [cloudwatch, monitors] = await Promise.all([
      aws?.available() ? aws.alarms(config.alarmPrefixes).catch(() => null) : Promise.resolve(null),
      datadog && datadogConnected(read()) ? datadog.monitors({ query: datadogConfig(read().variables).monitorQuery }).catch(() => null) : Promise.resolve(null),
    ]);
    return [
      ...(cloudwatch ?? []).map((alarm) => ({ ...alarm, source: 'cloudwatch' as const })),
      ...(monitors ? datadogAlarms(datadogConfig(read().variables).site, monitors).map((alarm) => ({ ...alarm, source: 'datadog' as const })) : []),
    ];
  }

  async function look(): Promise<void> {
    const config = incidentConfig(read().variables);
    const watching = Boolean(services.health?.available()) || Boolean(services.datadog && datadogConnected(read()));
    if (config.mode === 'desligado' || !watching) return;
    const now = host.context().now;
    const alarms = await alarmsNow();
    if (disposed) return;
    write({ ...read(), incidents: withCleared(withTemplatesFilled(incidentsOf(read()), alarms, now), alarms, now) });
    const floor = new Date(new Date(now).getTime() - OLDEST_FIRING_MS).toISOString();
    const byName = new Map(alarms.map((alarm) => [alarm.name, alarm]));
    for (const firing of newFirings(alarms, incidentsOf(read()), now, floor)) {
      const from = byName.get(firing.name);
      const source: IncidentSource = from?.source ?? 'cloudwatch';
      const logs = await logsAround({ since: firing.since, source, ...(from?.services ? { services: from.services } : {}) }, now);
      if (disposed) return;
      const release = suspectRelease(read().releases ?? [], firing.since);
      const changes = release ? await releaseRepositoryChanges(read(), services, release).catch(() => undefined) : undefined;
      const cause = causeOf({
        releases: read().releases ?? [],
        alarm: firing.name,
        ...(firing.reason ? { reason: firing.reason } : {}),
        since: firing.since,
        logs,
        at: now,
        ...(changes ? { repositories: changes.repositories } : {}),
      });
      const base = { alarm: firing.name, logs, ...(cause ? { cause } : {}) };
      // O sistema também pelos serviços do monitor: "portal-api" acha o sistema Portal.
      const named = from?.services?.length ? { ...base, logs: [...logs, ...from.services.map((service) => ({ group: service, count: 0, samples: [] }))] } : base;
      // Os serviços que a pessoa disse para cada sistema em Conexões valem primeiro.
      const system = (from?.services ?? []).map((service) => systemOfService(read(), service)).find(Boolean) ?? systemOfIncident(read(), named);
      const incident: ProductionIncident = {
        id: host.context().newId('inc'),
        ...base,
        ...(source === 'datadog' ? { source } : {}),
        ...(from?.link ? { link: from.link } : {}),
        ...(firing.reason ? { reason: firing.reason } : {}),
        since: firing.since,
        detectedAt: now,
        ...(system ? { systemId: system.id } : {}),
        status: 'new',
      };
      const latest = read();
      write({ ...latest, incidents: keepIncidents([incident, ...incidentsOf(latest)]) });
      if (config.mode === 'fazer') await make(incident.id).catch(() => undefined);
    }
  }

  /** A tarefa de bug, o card e o fluxo do agente de bug, nessa ordem. O que não der fica dito no erro, com a tarefa. */
  async function make(id: string): Promise<void> {
    const incident = incidentsOf(read()).find((each) => each.id === id);
    if (!incident || incident.status === 'working' || incident.status === 'started') return;
    let taskId = incident.taskId && read().tasks.some((task) => task.id === incident.taskId) ? incident.taskId : undefined;
    if (!taskId) {
      const draft = incidentDraft(incident);
      const context = host.context();
      const fromDatadog = incident.source === 'datadog';
      const item = change.addInboxItem(read(), { text: draft.summary, from: fromDatadog ? 'Datadog' : 'CloudWatch', source: 'other', ...(draft.systemId ? { systemId: draft.systemId } : {}) }, context);
      const made = change.convertInboxItem(item.snapshot, item.result.id, draft, context);
      const said = fromDatadog ? t.incidents.history.createdDatadog(incident.alarm) : t.incidents.history.created(incident.alarm);
      write(changeTask(made.snapshot, made.result.id, (task) => ({ ...task, history: [{ at: context.now, text: said }, ...task.history] })));
      taskId = made.result.id;
    }
    // Aceito: a sala de guerra abre junto, e a linha do tempo começa a contar.
    const by = read().connections.find((connection) => connection.id === 'azure')?.account || undefined;
    patch(id, (current) => openedWar({ ...current, taskId, status: 'working', problem: undefined }, host.context().now, by));

    const fail = (problem: string): void => patch(id, (current) => ({ ...current, status: 'failed', problem }));
    if (!incident.systemId) return fail(t.incidents.problem['no-system']);
    if (read().features.cardsCreate) {
      try {
        await host.createCard(taskId);
      } catch (error) {
        return fail(t.incidents.problem['no-card'](said(error)));
      }
    }
    try {
      await host.runBugFlow(taskId);
    } catch (error) {
      return fail(t.incidents.problem['no-flow'](said(error)));
    }
    patch(id, (current) => ({ ...current, status: 'started' }));
  }

  return {
    async tick() {
      if (looking) return looking;
      if (Date.now() - lookedAt < INCIDENTS_EVERY_MS - 5_000) return;
      lookedAt = Date.now();
      looking = look()
        .catch(() => undefined)
        .finally(() => {
          looking = null;
        });
      return looking;
    },

    makeIncidentCard(incidentId) {
      let running = making.get(incidentId);
      if (!running) {
        running = make(incidentId).finally(() => making.delete(incidentId));
        making.set(incidentId, running);
      }
      return running;
    },

    async ignoreIncident(incidentId) {
      patch(incidentId, (incident) => ({ ...incident, status: 'ignored' }));
    },

    dispose() {
      disposed = true;
    },
  };
}

function said(error: unknown): string {
  return String((error as Error)?.message ?? error).slice(0, 300);
}
