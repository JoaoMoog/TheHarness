import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Variable } from '@shared/domain/model';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { ConnectError } from '@shared/application/ports';
import type { AzureService, DatabaseService, DatadogService, HealthService, Services, TeamsService } from '@shared/application/ports';
import { proofActions } from '@shared/application/proof/proof';
import { RehearsalError, watchServices } from '@shared/application/proof/watched-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { METHOD_FEATURES, writesOutside } from '@shared/domain/proof/catalog';
import { describeWrite, shortText } from '@shared/domain/proof/describe';
import { noteRehearsed, noteUse, readProof, reasonOf, useCounts, useRows, useStatus } from '@shared/domain/proof/proof-state';
import { t } from '@shared/presentation/textos';

const NOW = new Date('2026-12-12T13:00:00.000Z');
const at = (minutes: number): string => new Date(NOW.getTime() + minutes * 60_000).toISOString();

const variables = (values: Record<string, string>): Variable[] => Object.entries(values).map(([name, value]) => ({ name, value, set: true, source: 'you' as const }));

/** Um retrato do exemplo com as conexões escolhidas ligadas e mais nada de "Pôr à prova". */
function base(connected: string[], extra: Partial<Snapshot> = {}): Snapshot {
  const sample = buildSampleSnapshot(NOW);
  return {
    ...sample,
    proof: undefined,
    alerts: [],
    connections: sample.connections.map((connection) => ({ ...connection, status: connected.includes(connection.id) ? 'connected' : 'disconnected' })),
    ...extra,
  };
}

/** O motor do jeito mais simples: um retrato numa variável, "Pôr à prova" e os serviços vigiados. */
function harness(snapshot: Snapshot, given: Services) {
  let current = snapshot;
  let clock = 0;
  const context = () => ({ now: at(clock), newId: (prefix: string) => `${prefix}-${++clock}` });
  const proof = proofActions({ read: () => current, write: (next) => (current = next), context, services: () => services });
  const services = watchServices(given, proof.hooks);
  return { proof, services, read: () => current, tick: (minutes: number) => (clock += minutes) };
}

describe('o que já rodou de verdade', () => {
  it('anota a primeira vez, e de novo só depois de um tempo ou quando muda', () => {
    const first = noteUse(undefined, 'teams-read', { ok: true }, at(0));
    expect(first.use['teams-read']).toEqual({ firstOkAt: at(0), lastOkAt: at(0) });
    // Um minuto depois, nada muda: o arquivo não é gravado a cada leitura.
    expect(noteUse(first, 'teams-read', { ok: true }, at(1))).toBe(first);
    expect(noteUse(first, 'teams-read', { ok: true }, at(16)).use['teams-read']?.lastOkAt).toBe(at(16));
    // Uma falha entra na hora, e a volta também.
    const failed = noteUse(first, 'teams-read', { ok: false, problem: '403 Forbidden' }, at(2));
    expect(useStatus(failed.use['teams-read'])).toBe('failed');
    const back = noteUse(failed, 'teams-read', { ok: true }, at(3));
    expect(useStatus(back.use['teams-read'])).toBe('ok');
    expect(back.use['teams-read']?.firstOkAt).toBe(at(0));
  });

  it('lista cada função, com as nunca usadas', () => {
    const proof = noteUse(noteUse(undefined, 'azure-read-cards', { ok: true }, at(0)), 'teams-post', { ok: false, problem: 'x' }, at(1));
    const rows = useRows(proof);
    expect(rows.find((row) => row.feature === 'azure-read-cards')?.status).toBe('ok');
    expect(rows.find((row) => row.feature === 'teams-post')).toMatchObject({ status: 'failed', writes: true, lastAt: at(1) });
    const counts = useCounts(rows);
    expect(counts.ok).toBe(1);
    expect(counts.failed).toBe(1);
    expect(counts.never).toBe(rows.length - 2);
  });

  it('todo método do catálogo tem nome na tela', () => {
    for (const features of Object.values(METHOD_FEATURES)) for (const feature of Object.values(features)) expect(t.proof.use.feature[feature]).toBeTruthy();
  });
});

describe('o modo ensaio', () => {
  it('sabe o que escreve lá fora', () => {
    expect(writesOutside('teams', 'postToChat', [])).toBe('teams');
    expect(writesOutside('teams', 'messagesSince', [])).toBeUndefined();
    expect(writesOutside('azure', 'changeCard', [])).toBe('azure');
    expect(writesOutside('repos', 'pushBranch', [])).toBe('git');
    // Perguntar ao Azure se ele aceitaria o card não escreve nada.
    expect(writesOutside('azure', 'createCard', ['org', 'p', 'Bug', [], { validateOnly: true }])).toBeUndefined();
    expect(writesOutside('azure', 'createCard', ['org', 'p', 'Bug', []])).toBe('azure');
  });

  it('descreve o que iria, sem marcação nem segredo', () => {
    const post = describeWrite('teams', 'postToChat', [{ chatId: 'c1', html: '<p>Card <b>#12</b> pronto para teste</p><br>Token ghp_abcdefghijklmnopqrstuvwxyz0123', file: { name: 'roteiro.xlsx' } }], {
      chatName: () => 'Homologação Pagamentos',
    });
    expect(post.title).toBe('postar no grupo Homologação Pagamentos');
    expect(post.details[0]).toContain('Card #12 pronto para teste');
    expect(post.details[0]).not.toContain('ghp_');
    expect(post.details).toContain('Arquivo: roteiro.xlsx');
    expect(describeWrite('azure', 'changeCard', ['org', 12, [{ op: 'add', path: '/fields/System.State', value: 'Active' }], 3])).toEqual({ title: 'mudar o card #12', details: ['State: Active'] });
    expect(describeWrite('repos', 'pushBranch', [{ path: '/x', branch: 'feature/juros' }]).title).toBe('enviar a branch feature/juros');
    expect(shortText('a'.repeat(400), 10)).toHaveLength(10);
  });

  it('soma o mesmo pedido de novo na mesma linha', () => {
    const context = { now: at(0), newId: () => 'ens-1' };
    const action = { target: 'azure' as const, feature: 'azure-change-card' as const, title: 'mudar o card #12', details: ['State: Active'] };
    const one = noteRehearsed(undefined, action, context);
    expect(one.fresh).toBe(true);
    const two = noteRehearsed(one.proof, action, { now: at(5), newId: () => 'ens-2' });
    expect(two.fresh).toBe(false);
    expect(two.proof.rehearsed).toHaveLength(1);
    expect(two.proof.rehearsed?.[0]).toMatchObject({ times: 2, lastAt: at(5) });
    // Depois de uma hora, é outra linha.
    expect(noteRehearsed(two.proof, action, { now: at(70), newId: () => 'ens-3' }).proof.rehearsed).toHaveLength(2);
  });

  it('segura o post no Teams, guarda o que iria e avisa no sino; a leitura segue normal', async () => {
    const sent: unknown[] = [];
    const teams = {
      async messagesSince() {
        return [];
      },
      async postToChat(input: unknown) {
        sent.push(input);
        return { messageId: 'm1' };
      },
    } as unknown as TeamsService;
    const h = harness(base(['teams'], { variables: variables({ TEAMS_HOMOLOGACAO_GRUPO: 'chat-1', TEAMS_HOMOLOGACAO_NOME: 'Homologação' }) }), { teams });
    await h.proof.setRehearsal('teams', true);
    await expect(h.services.teams!.postToChat!({ chatId: 'chat-1', html: '<p>Oi</p>' })).rejects.toBeInstanceOf(RehearsalError);
    await expect(h.services.teams!.postToChat!({ chatId: 'chat-1', html: '<p>Oi</p>' })).rejects.toThrow('Modo ensaio: nada foi enviado. O Maestro faria: postar no grupo Homologação.');
    expect(sent).toEqual([]);
    const held = h.read().proof?.rehearsed ?? [];
    expect(held).toHaveLength(1);
    expect(held[0]).toMatchObject({ title: 'postar no grupo Homologação', times: 2, details: ['Texto: Oi'] });
    expect(h.read().alerts?.filter((alert) => alert.key.startsWith('ensaio:'))).toHaveLength(1);
    expect(useStatus(h.read().proof?.use['teams-post'])).toBe('rehearsed');
    // A leitura não é segurada, e conta como uso real.
    await h.services.teams!.messagesSince({ since: at(-60) });
    expect(useStatus(h.read().proof?.use['teams-read'])).toBe('ok');
    // Desligado, vai de verdade.
    await h.proof.setRehearsal('teams', false);
    await h.services.teams!.postToChat!({ chatId: 'chat-1', html: '<p>Oi</p>' });
    expect(sent).toHaveLength(1);
    expect(useStatus(h.read().proof?.use['teams-post'])).toBe('ok');
  });

  it('uma recusa do Azure prova que a conexão funciona; uma falha de rede, não', async () => {
    const azure = {
      async changeCard() {
        const error = new Error('card refused: rule');
        error.name = 'CardRefusedError';
        throw error;
      },
      async myCards() {
        throw new Error('fetch failed');
      },
    } as unknown as AzureService;
    const h = harness(base([]), { azure });
    await expect(h.services.azure!.changeCard('o', 1, [], 1)).rejects.toThrow();
    expect(useStatus(h.read().proof?.use['azure-change-card'])).toBe('ok');
    await expect(h.services.azure!.myCards('o', [])).rejects.toThrow();
    expect(h.read().proof?.use['azure-read-cards']).toMatchObject({ lastProblem: 'fetch failed' });
  });

  it('um retrato antigo gravado por outra parte não apaga o ensaio', async () => {
    // O motor faz isso no update(); aqui, o dono do estado é que diz qual é o atual.
    const h = harness(base([]), {});
    await h.proof.setRehearsal('azure', true);
    expect(h.proof.current()?.rehearsal?.azure).toBe(true);
  });
});

describe('por que não funcionou', () => {
  const r = t.proof.check.reason;
  it('diz em português, com o que fazer', () => {
    expect(reasonOf(new Error('HTTP 403 Forbidden'), 'ce:GetCostAndUsage na AWS', 20)).toBe(r.permission('ce:GetCostAndUsage na AWS'));
    expect(reasonOf(Object.assign(new Error('AccessDeniedException: User is not authorized'), { name: 'AccessDeniedException' }), 'x', 20)).toBe(r.permission('x'));
    expect(reasonOf(new Error('status 401'), 'x', 20)).toBe(r.login);
    expect(reasonOf(new Error('fetch failed: ENOTFOUND api.datadoghq.com'), 'x', 20)).toBe(r.network);
    expect(reasonOf(Object.assign(new Error('timed out after 20s'), { name: 'TimeoutError' }), 'x', 20)).toBe(r.timeout(20));
    expect(reasonOf(new Error('429 Too Many Requests'), 'x', 20)).toBe(r.throttled);
    expect(reasonOf(new ConnectError('datadog-credentials', '401'), 'x', 20)).toContain('O Datadog não aceitou a entrada.');
    expect(reasonOf(new ConnectError('teams-no-chat'), 'Chat.Read', 20)).toContain('Falta permissão: Chat.Read');
    expect(reasonOf(new Error('Algo estranho'), 'x', 20)).toBe(r.said('Algo estranho'));
  });
});

describe('Conferir de verdade', () => {
  it('lê cada serviço conectado, diz o que leu, e pula o que não está conectado', async () => {
    const calls: string[] = [];
    const azure = {
      async card(_org: string, id: number) {
        calls.push(`card ${id}`);
        return { id, title: 'Erro no juros' };
      },
      async myCards() {
        return [];
      },
      async pipelines() {
        calls.push('pipelines');
        throw new Error('HTTP 403 Forbidden');
      },
      async changeCard() {
        throw new Error('a conferência nunca escreve');
      },
    } as unknown as AzureService;
    const datadog = {
      async monitors() {
        return [{ id: 1 }, { id: 2 }];
      },
      async errorCounts() {
        return null;
      },
    } as unknown as DatadogService;
    const health = {
      available: () => true,
      async alarms() {
        return [{ name: 'a', state: 'ALARM' }, { name: 'b', state: 'OK' }];
      },
      async costs(input: { start: string; end: string }) {
        calls.push(`costs ${input.start}..${input.end}`);
        return { unit: 'USD', results: [{ day: input.start, groups: [{ key: 'sistema$portal', amount: 12.5 }] }] };
      },
    } as unknown as HealthService;
    const databases = {
      async test() {
        return { version: 'PostgreSQL 16.4', tables: 42, canWrite: true };
      },
    } as unknown as DatabaseService;
    const snapshot = base(['azure', 'datadog'], {
      variables: variables({ AZURE_DEVOPS_ORG: 'https://dev.azure.com/acme', AWS_CUSTO_TAG: 'sistema' }),
      azureProjects: [{ name: 'Pagamentos', boards: [], repositories: [], pipelines: [] }],
    });
    snapshot.tasks = [{ ...snapshot.tasks[0]!, cardId: 12 }];
    snapshot.databases = [{ ...(buildSampleSnapshot(NOW).databases?.[0] ?? ({} as never)), id: 'db1', name: 'Pagamentos hml', auth: 'password', passwordKept: true } as never];
    const h = harness(snapshot, { azure, datadog, health, databases });
    await h.proof.checkForReal();
    const items = h.read().proof?.check?.items ?? [];
    const byId = Object.fromEntries(items.map((item) => [item.id, item]));
    expect(h.read().proof?.check?.finishedAt).toBeTruthy();
    expect(byId['azure-card']).toMatchObject({ status: 'ok', said: 'Card #12: Erro no juros' });
    expect(byId['azure-pipeline']).toMatchObject({ status: 'fail', reason: 'Falta permissão: Build (Read) no Azure DevOps.' });
    expect(byId['teams-messages']).toMatchObject({ status: 'skipped', said: 'Teams (Microsoft 365) não está conectado.' });
    expect(byId['aws-alarms']).toMatchObject({ status: 'ok', said: '2 alarmes, 1 em alerta' });
    expect(byId['aws-cost']?.status).toBe('ok');
    expect(byId['aws-cost']?.said).toContain('11/12/2026');
    expect(calls).toContain('costs 2026-12-11..2026-12-12');
    expect(byId['datadog-monitors']).toMatchObject({ status: 'ok', said: '2 monitores' });
    expect(byId['datadog-logs']?.status).toBe('warn');
    expect(byId['database:db1']).toMatchObject({ status: 'warn', label: 'Pagamentos hml' });
    // A conferência também conta como uso real.
    expect(useStatus(h.read().proof?.use['azure-read-cards'])).toBe('ok');
    expect(useStatus(h.read().proof?.use['azure-read-pipelines'])).toBe('failed');
  });

  it('volta do arquivo como estava, e uma conferência interrompida fica dita', () => {
    const snapshot = base([], {
      proof: {
        use: { 'teams-read': { firstOkAt: at(0), lastOkAt: at(0) } },
        rehearsal: { teams: true, azure: false },
        rehearsed: [{ id: 'e1', at: at(0), times: 2, target: 'teams', feature: 'teams-post', title: 'postar no grupo X', details: ['Texto: oi'] }],
        check: { startedAt: at(0), items: [{ id: 'calendar', connection: 'calendar', status: 'running' }] },
      },
    });
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(snapshot, NOW)))));
    expect(back.proof?.use['teams-read']?.lastOkAt).toBe(at(0));
    expect(back.proof?.rehearsal).toEqual({ teams: true });
    expect(back.proof?.rehearsed?.[0]?.times).toBe(2);
    expect(back.proof?.check?.items[0]).toMatchObject({ status: 'skipped', said: t.proof.check.interrupted });
    expect(readProof({ use: { nada: {} }, rehearsed: [{ id: 1 }] })).toEqual({ use: {} });
  });
});
