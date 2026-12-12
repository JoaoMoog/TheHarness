import type { Snapshot } from '../../domain/snapshot';
import { addUsage, emptyUsage } from '../../domain/connections/usage';
import type { UsageEvent, UsageService } from '../../domain/connections/usage';

/**
 * Quanto o Maestro consulta, no exemplo: o app aberto desde as 8h, com o Azure
 * DevOps conferindo a cada minuto, o Teams também, o calendário e o Datadog de
 * vez em quando, e o Azure DevOps dizendo há pouco que está perto do limite.
 * Sempre o mesmo, para as telas e os testes saírem iguais.
 */

const PER_HOUR: ReadonlyArray<[UsageService, number]> = [
  ['azure', 140],
  ['microsoft365', 66],
  ['datadog', 24],
  ['aws', 6],
  ['github', 18],
  ['login', 1],
];

export function withSampleUsage(snapshot: Snapshot, now: Date): Snapshot {
  const opened = new Date(now);
  opened.setHours(8, 0, 0, 0);
  if (opened.getTime() > now.getTime()) opened.setDate(opened.getDate() - 1);
  const events: UsageEvent[] = [];
  const hours = Math.max(1, Math.ceil((now.getTime() - opened.getTime()) / 3_600_000));
  for (let hour = 0; hour < hours; hour++) {
    const start = opened.getTime() + hour * 3_600_000;
    // Mais pedidos no meio da manhã e no começo da tarde, quando a pessoa mexe mais.
    const busy = [1, 1.3, 1.6, 1.2, 0.7, 1.1, 1.5, 1.2, 0.9, 0.8][hour % 10] ?? 1;
    const end = Math.min(start + 3_600_000, now.getTime());
    const share = (end - start) / 3_600_000;
    for (const [service, base] of PER_HOUR) {
      const count = Math.round(base * busy * share);
      for (let index = 0; index < count; index++) {
        const at = new Date(start + Math.floor(((index + 0.5) / Math.max(count, 1)) * (end - start)));
        events.push({ service, at: at.toISOString(), status: 200 });
      }
    }
  }
  // O Azure DevOps, há 4 minutos: 84% do limite usado. O Graph mandou esperar uma vez de manhã.
  events.push({ service: 'azure', at: new Date(now.getTime() - 4 * 60_000).toISOString(), status: 200, limit: 200, remaining: 32 });
  events.push({ service: 'microsoft365', at: new Date(opened.getTime() + 90 * 60_000).toISOString(), status: 429, retryAfterSeconds: 30 });
  events.push({ service: 'datadog', at: new Date(now.getTime() - 10 * 60_000).toISOString(), status: 200, limit: 1000, remaining: 940 });
  events.sort((a, b) => a.at.localeCompare(b.at));
  const log = addUsage(emptyUsage(opened.toISOString()), events, now.toISOString());
  return { ...snapshot, requestUsage: { ...log, onBattery: false } };
}
