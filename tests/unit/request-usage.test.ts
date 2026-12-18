import { describe, expect, it } from 'vitest';
import { addUsage, emptyUsage, levelOf, limitHeaders, pacedEvery, serviceOf, usageReport, usageWarnings } from '../../src/shared/domain/connections/usage';
import type { UsageEvent } from '../../src/shared/domain/connections/usage';
import { buildSampleSnapshot } from '../../src/shared/adapters/sample/snapshot';
import { usageActions } from '../../src/shared/application/connections/usage';
import type { Snapshot } from '../../src/shared/contracts/api';

const NOW = new Date('2026-12-12T15:30:00Z');
const DAY = new Date('2026-12-12T03:00:00Z');
const at = (minutesAgo: number): string => new Date(NOW.getTime() - minutesAgo * 60_000).toISOString();

describe('quanto o Maestro consulta', () => {
  it('diz de que serviço é cada endereço, e não conta o próprio computador', () => {
    expect(serviceOf('https://dev.azure.com/empresa/_apis/wit/workitems')).toBe('azure');
    expect(serviceOf('https://empresa.visualstudio.com/_apis/projects')).toBe('azure');
    expect(serviceOf('https://graph.microsoft.com/v1.0/me/chats')).toBe('microsoft365');
    expect(serviceOf('https://login.microsoftonline.com/common/oauth2/v2.0/token')).toBe('login');
    expect(serviceOf('https://api.datadoghq.eu/api/v1/monitor')).toBe('datadog');
    expect(serviceOf('https://ce.us-east-1.amazonaws.com/')).toBe('aws');
    expect(serviceOf('https://api.github.com/copilot_internal/user')).toBe('github');
    expect(serviceOf('https://github.com/login/device/code')).toBe('login');
    expect(serviceOf('https://example.org/x')).toBe('other');
    expect(serviceOf('http://127.0.0.1:5555/x')).toBeNull();
    expect(serviceOf('não é endereço')).toBeNull();
  });

  it('lê o que os cabeçalhos dizem do limite', () => {
    const headers = new Headers({ 'X-RateLimit-Limit': '200', 'X-RateLimit-Remaining': '30', 'X-RateLimit-Delay': '1.5', 'Retry-After': '12' });
    expect(limitHeaders(headers)).toEqual({ limit: 200, remaining: 30, delayed: true, retryAfterSeconds: 12 });
    expect(limitHeaders(new Headers())).toEqual({});
    expect(limitHeaders(new Headers({ 'x-ratelimit-limit': 'abc' }))).toEqual({});
  });

  it('conta por hora e por serviço, e esquece o que passou de 48 horas', () => {
    const events: UsageEvent[] = [
      { service: 'azure', at: at(5), status: 200 },
      { service: 'azure', at: at(10), status: 429 },
      { service: 'azure', at: at(70), failed: true },
      { service: 'datadog', at: at(3), status: 503 },
      { service: 'aws', at: at(60 * 50), status: 200 },
    ];
    const log = addUsage(emptyUsage(at(60 * 60)), events, NOW.toISOString());
    expect(log.hours.some((each) => each.service === 'aws')).toBe(false);
    const report = usageReport(log, NOW, DAY);
    const azure = report.rows.find((row) => row.service === 'azure')!;
    expect(azure.lastHour).toBe(2);
    expect(azure.today).toBe(3);
    expect(azure.throttled24h).toBe(1);
    expect(azure.failed24h).toBe(1);
    expect(azure.perHour).toHaveLength(24);
    expect(report.rows.find((row) => row.service === 'datadog')!.failed24h).toBe(1);
    expect(addUsage(log, [], NOW.toISOString())).toBe(log);
  });

  it('o nível vem do serviço: perto do limite com 80% gasto, esperando depois de um 429, e o recado velho não vale', () => {
    expect(levelOf({ at: at(2), limit: 200, remaining: 30 }, NOW)).toMatchObject({ level: 'near', share: 0.85 });
    expect(levelOf({ at: at(2), limit: 200, remaining: 100 }, NOW)).toMatchObject({ level: 'ok', share: 0.5 });
    expect(levelOf({ at: at(2), delayedAt: at(2) }, NOW).level).toBe('near');
    expect(levelOf({ at: at(1), throttledAt: at(1) }, NOW).level).toBe('blocked');
    expect(levelOf({ at: at(40), throttledAt: at(40), limit: 200, remaining: 0 }, NOW)).toEqual({ level: 'ok' });
    expect(levelOf({ at: at(40), throttledAt: at(40), waitUntil: new Date(NOW.getTime() + 60_000).toISOString() }, NOW).level).toBe('blocked');
  });

  it('o que está apertado vem primeiro e vira aviso; logins e outros endereços não avisam', () => {
    const log = addUsage(
      emptyUsage(at(120)),
      [
        { service: 'datadog', at: at(1), status: 200 },
        { service: 'datadog', at: at(2), status: 200 },
        { service: 'microsoft365', at: at(1), status: 429, retryAfterSeconds: 120 },
        { service: 'login', at: at(1), status: 429 },
      ],
      NOW.toISOString(),
    );
    const report = usageReport(log, NOW, DAY);
    expect(report.rows[0]!.level).toBe('blocked');
    expect(report.level).toBe('blocked');
    expect(report.rows.find((row) => row.service === 'microsoft365')!.waitUntil).toBe(new Date(NOW.getTime() + 60_000).toISOString());
    expect(usageWarnings(report).map((row) => row.service)).toEqual(['microsoft365']);
  });

  it('espaça as conferidas na bateria e quando o serviço está apertado', () => {
    expect(pacedEvery(60_000, { onBattery: false, paceOnBattery: true })).toBe(60_000);
    expect(pacedEvery(60_000, { onBattery: true, paceOnBattery: true })).toBe(120_000);
    expect(pacedEvery(60_000, { onBattery: true, paceOnBattery: false })).toBe(60_000);
    expect(pacedEvery(60_000, { onBattery: true, paceOnBattery: true, level: 'near' })).toBe(240_000);
    expect(pacedEvery(60_000, { onBattery: false, paceOnBattery: true, level: 'blocked' })).toBe(240_000);
  });

  it('o exemplo mostra os serviços, com o Azure DevOps perto do limite', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const report = usageReport(snapshot.requestUsage, NOW, DAY);
    expect(report.rows[0]).toMatchObject({ service: 'azure', level: 'near' });
    expect(report.totalToday).toBeGreaterThan(100);
  });

  it('o motor junta o que foi contado e avisa no sino uma vez por hora', () => {
    let snapshot: Snapshot = { ...buildSampleSnapshot(NOW), requestUsage: undefined };
    let pending: UsageEvent[] = [{ service: 'azure', at: at(1), status: 200, limit: 200, remaining: 10 }];
    const actions = usageActions({
      read: () => snapshot,
      write: (next) => {
        snapshot = next;
      },
      context: () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-${Math.random()}` }) as never,
      services: {
        usage: {
          drain: () => {
            const out = pending;
            pending = [];
            return out;
          },
          onBattery: () => true,
        },
      },
    });
    const alertsBefore = snapshot.alerts?.length ?? 0;
    actions.tick();
    expect(snapshot.requestUsage?.onBattery).toBe(true);
    expect(snapshot.alerts?.length).toBe(alertsBefore + 1);
    expect(snapshot.alerts?.some((alert) => alert.key.startsWith('usage:azure:near:'))).toBe(true);
    pending = [{ service: 'azure', at: at(0), status: 200, limit: 200, remaining: 5 }];
    actions.tick();
    expect(snapshot.alerts?.length).toBe(alertsBefore + 1);
    // Na bateria e com o Azure apertado, a conferida de 1 minuto espera 4 minutos.
    expect(actions.due(60_000, Date.now() - 2 * 60_000, 'azure')).toBe(false);
    expect(actions.due(60_000, Date.now() - 5 * 60_000, 'azure')).toBe(true);
  });
});
