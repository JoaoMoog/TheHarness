import { powerMonitor } from 'electron';
import { pacedEvery, usageReport } from '@shared/domain/connections/usage';
import type { UsageService } from '@shared/domain/connections/usage';
import { startOfDay } from '@shared/kernel/time';
import { data } from '../app/data';

/**
 * O tempo até a próxima conferida de um serviço: o normal, o dobro na bateria
 * (a não ser que a pessoa tenha desligado em Conexões) e mais quando o serviço
 * disse que está perto do limite (`domain/connections/usage`).
 */
export function paced(baseMs: number, service: UsageService): number {
  try {
    const snapshot = data().getSnapshot();
    const now = new Date();
    const row = snapshot.requestUsage ? usageReport(snapshot.requestUsage, now, startOfDay(now)).rows.find((each) => each.service === service) : undefined;
    let onBattery = false;
    try {
      onBattery = powerMonitor.isOnBatteryPower();
    } catch {
      onBattery = false;
    }
    return pacedEvery(baseMs, { onBattery, paceOnBattery: snapshot.settings.paceOnBattery !== false, ...(row ? { level: row.level } : {}) });
  } catch {
    return baseMs;
  }
}
