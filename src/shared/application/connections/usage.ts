import type { Snapshot } from '../../contracts/api';
import { addAlerts } from '../../domain/control/alerts';
import { addUsage, emptyUsage, pacedEvery, usageReport, usageWarnings } from '../../domain/connections/usage';
import type { UsageService } from '../../domain/connections/usage';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { startOfDay } from '../../kernel/time';
import { t } from '../../presentation/textos';
import type { Services } from '../ports';

/**
 * Quanto o Maestro consulta, do lado do motor: junta os pedidos que o app de
 * computador contou (`services.usage`) ao retrato, avisa no sino quando um
 * serviço está perto do limite, e diz às conferidas se devem esperar mais.
 */

export interface UsageHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export interface UsageActions {
  /** Junta o que foi contado desde a última vez. Chamado a cada minuto e quando a tela abre o painel. */
  tick(): void;
  /**
   * Se uma conferida que roda a cada `baseMs` já deve rodar de novo, desde a
   * última em `lastAt`: espera o dobro na bateria e mais quando o serviço está
   * perto do limite.
   */
  due(baseMs: number, lastAt: number, service?: UsageService): boolean;
}

/** Folga para um relógio que bate um pouco antes da hora. */
const SLACK_MS = 5_000;

export function usageActions(host: UsageHost): UsageActions {
  const { read, write, services } = host;

  function tick(): void {
    const meter = services.usage;
    if (!meter) return;
    const events = meter.drain();
    const snapshot = read();
    const now = host.context().now;
    const onBattery = meter.onBattery();
    const before = snapshot.requestUsage ?? emptyUsage(now);
    let log = addUsage(before, events, now);
    if (Boolean(log.onBattery) !== onBattery) log = { ...log, onBattery };
    if (log === snapshot.requestUsage) return;
    let next: Snapshot = { ...snapshot, requestUsage: log };
    const nowDate = new Date(now);
    const report = usageReport(log, nowDate, startOfDay(nowDate));
    const warnings = usageWarnings(report);
    if (warnings.length > 0 && next.alerts !== undefined) {
      const hour = now.slice(0, 13);
      next = addAlerts(
        next,
        warnings.map((row) => {
          const said = t.usage.alert(row.service, row.level, row.waitUntil ? new Date(row.waitUntil) : undefined);
          return { key: `usage:${row.service}:${row.level}:${hour}`, group: 'connections' as const, title: said.title, body: said.body, tone: row.level === 'blocked' ? ('danger' as const) : ('warn' as const), target: { kind: 'screen' as const, screen: 'connections' as const } };
        }),
        host.context(),
      );
    }
    write(next);
  }

  function due(baseMs: number, lastAt: number, service?: UsageService): boolean {
    const snapshot = read();
    const log = snapshot.requestUsage;
    const level = service && log ? usageReport(log, new Date(host.context().now), startOfDay(new Date(host.context().now))).rows.find((row) => row.service === service)?.level : undefined;
    const every = pacedEvery(baseMs, { onBattery: Boolean(log?.onBattery), paceOnBattery: snapshot.settings.paceOnBattery !== false, ...(level ? { level } : {}) });
    return Date.now() - lastAt >= every - SLACK_MS;
  }

  return { tick, due };
}
