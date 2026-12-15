import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { withSampleDeliveries } from '@shared/adapters/sample/deliveries';
import { findSecretsInLog, openLogLeaks, resolveLogLeak, withLogLeaks } from '@shared/domain/delivery/log-secrets';
import { doraReport, median } from '@shared/domain/delivery/dora';
import { dossierFileName, dossierHtml, dossierOf, dossierState, withDossierAttached } from '@shared/domain/tasks/dossier';
import { advsecBase, alertsForTask, readAzureAlert, severityOf, sortAlerts, waitingSecurityFix } from '@shared/domain/quality/security-alerts';
import type { SecurityAlert } from '@shared/domain/quality/security-alerts';
import { isSafeTestFile, readScreenVerdict, screenTestCommand, screenTestFailure } from '@shared/domain/quality/screen-test';
import { roomAlerts } from '@shared/domain/control/alerts';
import { POLLY_VOICES } from '@shared/domain/settings/questions';
import { t } from '@shared/presentation/textos';
import { GENERATIVE_ONLY_VOICES, voiceFor } from '../../src/main/workers/reading/polly';

/** Ideias 7 a 12 do levantamento "novidades de dezembro". */

const NOW = new Date('2026-12-15T13:00:00.000Z');

describe('segredo no log da pipeline (ideia 8)', () => {
  const log = [
    '2026-12-15T12:00:00.0000000Z Iniciando o passo',
    '2026-12-15T12:00:01.0000000Z aws configure set aws_access_key_id AKIA7Q2LMN4XPZ8RT3VW',
    '2026-12-15T12:00:02.0000000Z de novo AKIA7Q2LMN4XPZ8RT3VW',
    '2026-12-15T12:00:03.0000000Z ##[error] falhou',
  ];

  it('acha o segredo com a linha certa, uma vez só e sem guardar o valor', () => {
    const leaks = findSecretsInLog(log, 41);
    expect(leaks).toHaveLength(1);
    expect(leaks[0]!.line).toBe(42);
    expect(leaks[0]!.excerpt).not.toContain('AKIA7Q2LMN4XPZ8RT3VW');
    expect(JSON.stringify(leaks)).not.toContain('AKIA7Q2LMN4XPZ8RT3VW');
  });

  it('log limpo não acha nada', () => {
    expect(findSecretsInLog(['npm test', 'Error: expected 2 to be 3'])).toEqual([]);
  });

  it('guarda na execução, avisa no sino e some com "Já resolvi"', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const run = snapshot.runs[0]!;
    const clean = { ...snapshot, runs: snapshot.runs.map((each) => ({ ...each, logLeak: undefined })) };
    const leaks = findSecretsInLog(log);
    const next = withLogLeaks(clean, run.id, 'Build', leaks, NOW.toISOString());
    expect(openLogLeaks(next.runs).map((each) => each.id)).toEqual([run.id]);
    expect(withLogLeaks(next, run.id, 'Build', leaks, NOW.toISOString())).toBe(next);
    expect(roomAlerts(next, NOW).some((alert) => alert.key.startsWith(`log-secret:${run.id}`))).toBe(true);
    const resolved = resolveLogLeak(next, run.id, NOW.toISOString());
    expect(openLogLeaks(resolved.runs)).toEqual([]);
    expect(roomAlerts(resolved, NOW).some((alert) => alert.key.startsWith('log-secret:'))).toBe(false);
  });
});

describe('os 4 números de entrega (ideia 11)', () => {
  it('mediana', () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });

  it('o cenário de entregas tem números nos dois períodos e uma Subida com problema', () => {
    const snapshot = withSampleDeliveries(buildSampleSnapshot(NOW), NOW);
    const report = doraReport(snapshot, NOW, null);
    expect(report.empty).toBe(false);
    expect(report.current.releases.length).toBeGreaterThan(0);
    expect(report.previous.releases.length).toBeGreaterThan(0);
    expect(report.current.perWeek).toBeGreaterThan(0);
    const all = [...report.current.releases, ...report.previous.releases];
    expect(all.some((each) => each.trouble)).toBe(true);
    for (const period of [report.current, report.previous]) {
      if (period.failureRate !== null) expect(period.failureRate).toBeGreaterThanOrEqual(0);
      if (period.failureRate !== null) expect(period.failureRate).toBeLessThanOrEqual(1);
    }
  });

  it('sem Subida no ar fica vazio (a tela ensina)', () => {
    const snapshot = { ...buildSampleSnapshot(NOW), releases: [] };
    expect(doraReport(snapshot, NOW, null).empty).toBe(true);
  });
});

describe('dossiê da tarefa (ideia 7)', () => {
  it('monta, dá nome versionado e fica atrás quando muda', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const task = { ...snapshot.tasks[0]!, acceptance: ['Aprovar pedido em lote'], dossier: undefined };
    const dossier = dossierOf(task, snapshot);
    expect(dossier.tests?.acceptance).toEqual(['Aprovar pedido em lote']);
    expect(dossierState(task, dossier)).toMatchObject({ next: 1, outdated: false });
    expect(dossierFileName(task, 1)).toMatch(/^dossie-.+-v1\.html$/);
    const attached = withDossierAttached(task, { version: 1, at: NOW.toISOString(), file: dossierFileName(task, 1), fingerprint: dossier.fingerprint });
    expect(dossierState(attached, dossier)).toMatchObject({ next: 2, outdated: false });
    const changed = { ...attached, acceptance: ['Aprovar pedido em lote', 'Avisar quem pediu'] };
    expect(dossierState(changed, dossierOf(changed, snapshot)).outdated).toBe(true);
  });

  it('o HTML escapa o que vem do card', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const task = { ...snapshot.tasks[0]!, title: '<script>alert(1)</script>', acceptance: ['a & b'] };
    const html = dossierHtml(task, dossierOf(task, snapshot), 1, NOW.toISOString(), t.dossier.words);
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
  });
});

describe('alertas de segurança (ideia 9)', () => {
  const raw = {
    alertId: 7,
    alertType: 'code',
    severity: 'high',
    title: 'SQL montado com texto do usuário',
    physicalLocations: [{ filePath: '/src/pedidos.ts', region: { lineStart: 12 } }],
    tools: [{ name: 'CodeQL' }],
  };

  it('lê o formato do Azure e ignora o que não interessa', () => {
    expect(readAzureAlert(raw, 'approver-api', 'https://x/alerts')).toMatchObject({ id: 7, type: 'code', severity: 'high', file: 'src/pedidos.ts', line: 12, tool: 'CodeQL', url: 'https://x/alerts/7' });
    expect(readAzureAlert({ ...raw, alertType: 'malware' }, 'r')).toBeNull();
    expect(readAzureAlert({ ...raw, title: '' }, 'r')).toBeNull();
    expect(severityOf('warning')).toBe('medium');
    expect(severityOf(undefined)).toBe('low');
  });

  it('só os arquivos da tarefa, bibliotecas sempre, mais graves primeiro', () => {
    const alerts: SecurityAlert[] = [
      { id: 1, repository: 'api', type: 'code', severity: 'medium', title: 'a', file: 'src/outro.ts' },
      { id: 2, repository: 'api', type: 'code', severity: 'high', title: 'b', file: 'src/pedidos.ts' },
      { id: 3, repository: 'api', type: 'dependency', severity: 'critical', title: 'c', dependency: 'lodash' },
    ];
    const changed = new Map([['api', ['src/pedidos.ts']]]);
    expect(alertsForTask(alerts, changed).map((each) => each.id)).toEqual([3, 2]);
    expect(alertsForTask(alerts, new Map()).map((each) => each.id)).toEqual([3, 2, 1]);
    expect(sortAlerts(alerts)[0]!.id).toBe(3);
  });

  it('o pedido de correção espera até começar', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const alert: SecurityAlert = { id: 2, repository: 'api', type: 'code', severity: 'high', title: 'b' };
    const task = { ...snapshot.tasks[0]!, security: { at: NOW.toISOString(), alerts: [alert], total: 1, off: [], ask: { alertId: 2, repository: 'api', at: NOW.toISOString() } } };
    expect(waitingSecurityFix(task)?.id).toBe(2);
    expect(waitingSecurityFix({ ...task, security: { ...task.security, ask: { ...task.security.ask, startedAt: NOW.toISOString() } } })).toBeUndefined();
  });

  it('endereço da API pela organização', () => {
    expect(advsecBase('https://dev.azure.com/empresa/')).toBe('https://advsec.dev.azure.com/empresa');
    expect(advsecBase('https://empresa.visualstudio.com')).toBe('https://advsec.dev.azure.com/empresa');
    expect(advsecBase('https://outro.com/x')).toBeNull();
  });
});

describe('teste de tela que se conserta (ideia 10)', () => {
  const log = [
    '  1) [chromium] › tests/checkout.spec.ts:12:5 › carrinho › finalizar pedido ──────',
    '    Error: expect(locator).toBeVisible() failed',
    "    Locator: getByRole('button', { name: 'Finalizar' })",
    '    Timed out 5000ms waiting for expect(locator).toBeVisible()',
  ];

  it('acha o arquivo, o nome e o erro', () => {
    const failure = screenTestFailure(log)!;
    expect(failure).toMatchObject({ file: 'tests/checkout.spec.ts', title: 'finalizar pedido' });
    expect(failure.error.length).toBeGreaterThan(0);
    expect(screenTestCommand(failure)).toBe('npx playwright test "tests/checkout.spec.ts" -g "finalizar pedido" --reporter=line --retries=0');
  });

  it('falha que não é de tela e nomes perigosos ficam de fora', () => {
    expect(screenTestFailure(['error TS2322: Type string is not assignable'])).toBeNull();
    expect(isSafeTestFile('tests/a.spec.ts; rm -rf /')).toBe(false);
    const evil = screenTestFailure(log.map((line) => line.replace('finalizar pedido', 'x"; rm -rf / #')))!;
    expect(evil.title).toBeUndefined();
    expect(screenTestCommand(evil)).not.toContain('rm -rf');
    expect(readScreenVerdict('app-broken')).toBe('app-broken');
    expect(readScreenVerdict('qualquer')).toBe('unsure');
  });
});

describe('vozes Leo e Carolina (ideia 12)', () => {
  it('estão na lista e só usam o motor generativo', () => {
    expect(POLLY_VOICES).toEqual(expect.arrayContaining(['Leo', 'Carolina']));
    expect([...GENERATIVE_ONLY_VOICES].sort()).toEqual(['Carolina', 'Leo']);
    expect(voiceFor('Leo', 'generative')).toBe('Leo');
    expect(voiceFor('Leo', 'neural')).toBe('Camila');
    expect(voiceFor('Thiago', 'neural')).toBe('Thiago');
    expect(voiceFor('', 'generative')).toBe('Camila');
  });
});
