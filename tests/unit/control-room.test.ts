import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { buildTimeline, forApproval, forecasts, healthGrid, liveFeed, roomStats, upcomingReleases } from '@shared/domain/control/room';
import { parseCommand, whenOf } from '@shared/domain/control/command';
import { autoSteps, releaseSlots, tonightAt } from '@shared/domain/control/schedule';
import { isoToZoned } from '@shared/domain/delivery/release';
import type { Release, Task } from '@shared/domain/model';
import type { Snapshot } from '@shared/contracts/api';

/** Uma manhã de quarta-feira fixa (14h em UTC: 11h em Brasília). */
const NOW = new Date('2026-11-25T14:00:00Z');

const sample = (): Snapshot => buildSampleSnapshot(NOW);
const task = (snapshot: Snapshot, id: string): Task => snapshot.tasks.find((each) => each.id === id)!;

function withRelease(snapshot: Snapshot, release: Partial<Release> & Pick<Release, 'id' | 'taskIds'>): Snapshot {
  const full: Release = { name: 'release/2026-11-25-2200', createdAt: NOW.toISOString(), status: 'armed', branches: [], scheduledFor: '2026-11-26T01:00:00Z', ...release };
  return { ...snapshot, releases: [full, ...(snapshot.releases ?? [])] };
}

describe('a Sala de controle: os números do alto', () => {
  it('conta o que precisa da pessoa, as tarefas abertas, as pipelines e os PRs', () => {
    const stats = roomStats(sample(), NOW, null);
    expect(stats.attention.count).toBeGreaterThan(0);
    expect(stats.attention.urgent).toBeLessThanOrEqual(stats.attention.count);
    expect(stats.tasks.count).toBeGreaterThan(0);
    expect(stats.nextRelease).toBeUndefined();
  });

  it('mostra a próxima Subida marcada, e não uma que já passou', () => {
    const snapshot = withRelease(withRelease(sample(), { id: 'old', taskIds: ['t-4521'], scheduledFor: '2026-11-24T01:00:00Z' }), { id: 'next', taskIds: ['t-4521'] });
    expect(upcomingReleases(snapshot, NOW).map((release) => release.id)).toEqual(['next']);
    expect(roomStats(snapshot, NOW, null).nextRelease).toEqual({ releaseId: 'next', at: '2026-11-26T01:00:00Z', tasks: 1 });
  });
});

describe('a linha do tempo de hoje', () => {
  it('só tem marcas de hoje, em raias conhecidas, e começa cedo o bastante', () => {
    const timeline = buildTimeline(sample(), NOW, null);
    expect(timeline.toHour).toBe(24);
    expect(timeline.fromHour).toBeLessThanOrEqual(7);
    for (const mark of timeline.marks) {
      expect(['pipelines', 'releases', 'pullRequests', 'cards', 'requests', 'agents']).toContain(mark.lane);
      expect(new Date(mark.start).toDateString()).toBe(NOW.toDateString());
    }
  });

  it('põe a Subida marcada para hoje na raia das Subidas', () => {
    const snapshot = withRelease(sample(), { id: 'tonight', taskIds: ['t-4521'], scheduledFor: '2026-11-25T23:00:00Z' });
    expect(buildTimeline(snapshot, NOW, null).marks.find((mark) => mark.id === 'release-tonight')).toMatchObject({ lane: 'releases', state: 'scheduled' });
  });
});

describe('o fluxo ao vivo', () => {
  it('vem do mais novo para o mais antigo, e tem um limite', () => {
    const feed = liveFeed(sample(), NOW, null, 5);
    expect(feed.length).toBeLessThanOrEqual(5);
    const times = feed.map((event) => event.at);
    expect([...times].sort().reverse()).toEqual(times);
  });

  it('não mostra o que é de outro sistema', () => {
    const snapshot = sample();
    const system = snapshot.systems[0]!.id;
    for (const event of liveFeed(snapshot, NOW, system, 50)) {
      if (event.target?.kind === 'task') expect(task(snapshot, event.target.taskId).systemId).toBe(system);
    }
  });
});

describe('para aprovar, feito pela IA', () => {
  it('traz o pedido que a IA já escreveu como card', () => {
    const snapshot = sample();
    const organized = snapshot.inbox.find((item) => item.suggestion);
    const items = forApproval(snapshot, NOW, null);
    if (organized) expect(items).toContainEqual(expect.objectContaining({ kind: 'request', inboxId: organized.id }));
  });

  it('traz as respostas à revisão prontas e a correção do agente pronta', () => {
    const snapshot = sample();
    const base = task(snapshot, 't-4521');
    const ready: Task = {
      ...base,
      prReplies: { runId: 'r', status: 'ready', startedAt: NOW.toISOString(), replies: [], handled: {} },
      fix: { runId: 'f', status: 'done', startedAt: NOW.toISOString(), branches: [{ repository: 'portal-api', branch: 'fix/x', base: 'develop', changedFiles: [], pullRequest: { id: 1, url: 'https://example.test/pr/1' } }] },
    };
    const items = forApproval({ ...snapshot, tasks: snapshot.tasks.map((each) => (each.id === base.id ? ready : each)) }, NOW, null);
    expect(items).toContainEqual(expect.objectContaining({ kind: 'pr-replies', task: ready }));
    expect(items).toContainEqual(expect.objectContaining({ kind: 'fix', url: 'https://example.test/pr/1' }));
  });
});

describe('a saúde por repositório', () => {
  it('tem uma linha por repositório dos sistemas e uma célula por ambiente', () => {
    const snapshot = sample();
    const rows = healthGrid(snapshot, NOW, null);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.cells.map((cell) => cell.environment)).toEqual(['dev', 'hml', 'prod']);
  });

  it('marca como quebrado o ambiente cuja última execução falhou', () => {
    const snapshot = sample();
    const failed = snapshot.runs.find((run) => run.status === 'failed');
    if (!failed) return;
    const pipeline = snapshot.pipelines.find((each) => each.id === failed.pipelineId)!;
    const row = healthGrid(snapshot, NOW, null).find((each) => each.repository.id === pipeline.repositoryId);
    const environment = (['dev', 'hml', 'prod'] as const).find((env) => row?.repository.environmentBranches[env] === failed.branch);
    if (!row || !environment) return;
    const newest = snapshot.runs.filter((run) => run.pipelineId === failed.pipelineId && run.branch === failed.branch).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0]!;
    if (newest.id !== failed.id) return;
    expect(['failed', 'flaky']).toContain(row.cells.find((cell) => cell.environment === environment)!.state);
  });

  it('mostra a Subida marcada na célula de produção', () => {
    const snapshot = sample();
    const withRepo = snapshot.tasks.find((each) => each.repositories.length > 0)!;
    const rows = healthGrid(withRelease(snapshot, { id: 'next', taskIds: [withRepo.id] }), NOW, null);
    const row = rows.find((each) => each.repository.id === withRepo.repositories[0]!.repositoryId)!;
    expect(row.cells[2]!.release).toMatchObject({ releaseId: 'next', tasks: 1 });
  });
});

describe('a previsão de prazo', () => {
  it('diz risco quando um prazo passou', () => {
    const snapshot = sample();
    const late = snapshot.tasks.find((each) => each.stage !== 'done' && each.systemId)!;
    const changed = { ...snapshot, tasks: snapshot.tasks.map((each) => (each.id === late.id ? { ...each, dueOn: '2026-11-20' } : each)) };
    const forecast = forecasts(changed, NOW, late.systemId!)[0]!;
    expect(forecast.status).toBe('risk');
    expect(forecast.reason.kind).toBe('overdue');
  });

  it('tem a porcentagem entre 0 e 100, e o pior primeiro', () => {
    const items = forecasts(sample(), NOW, null);
    const order = { risk: 2, attention: 1, 'on-track': 0 } as const;
    for (const item of items) expect(item.percent).toBeGreaterThanOrEqual(0);
    for (const item of items) expect(item.percent).toBeLessThanOrEqual(100);
    expect(items.map((item) => order[item.status])).toEqual([...items.map((item) => order[item.status])].sort((a, b) => b - a));
  });
});

describe('a busca que recebe ordens', () => {
  const snapshot = sample();

  it('entende "sobe o #4521 hoje às 22h" como uma Subida às 22h de Brasília', () => {
    const command = parseCommand('sobe o #4521 hoje às 22h', snapshot, NOW);
    expect(command).toMatchObject({ kind: 'release', taskIds: ['t-4521'] });
    expect(command && command.kind === 'release' && command.scheduledFor ? isoToZoned(command.scheduledFor) : '').toBe('2026-11-25T22:00');
  });

  it('entende "amanhã 10:30" e não aceita uma hora que já passou', () => {
    expect(isoToZoned(whenOf('amanha 10:30', NOW)!)).toBe('2026-11-26T10:30');
    expect(whenOf('hoje às 9h', NOW)).toBeNull();
    expect(whenOf('sem hora nenhuma', NOW)).toBeUndefined();
  });

  it('manda para homologação ou para a dev', () => {
    expect(parseCommand('manda o #4521 para homolog', snapshot, NOW)).toEqual({ kind: 'promote', taskId: 't-4521', environment: 'hml' });
    expect(parseCommand('sobe #4521 na dev', snapshot, NOW)).toEqual({ kind: 'promote', taskId: 't-4521', environment: 'dev' });
  });

  it('roda uma pipeline pelo nome, faz o check-in e anota um pedido', () => {
    const pipeline = snapshot.pipelines[0]!;
    expect(parseCommand(`roda a pipeline ${pipeline.name}`, snapshot, NOW)).toEqual({ kind: 'run', pipelineId: pipeline.id });
    expect(parseCommand('check-in', snapshot, NOW)).toEqual({ kind: 'checkin' });
    expect(parseCommand('anota: o Carlos pediu o extrato em CSV', snapshot, NOW)).toEqual({ kind: 'capture', text: 'o Carlos pediu o extrato em CSV' });
  });

  it('abre a tarefa pelo número do card, e deixa o resto ser uma busca', () => {
    expect(parseCommand('#4521', snapshot, NOW)).toEqual({ kind: 'open', taskId: 't-4521' });
    expect(parseCommand('extrato', snapshot, NOW)).toBeNull();
    expect(parseCommand('sobe o #999999 hoje', snapshot, NOW)).toBeNull();
  });
});

describe('agendar Subida', () => {
  it('a noite é hoje às 22h, ou amanhã se já está perto', () => {
    expect(isoToZoned(tonightAt(NOW))).toBe('2026-11-25T22:00');
    expect(isoToZoned(tonightAt(new Date('2026-11-26T00:45:00Z')))).toBe('2026-11-26T22:00');
  });

  it('oferece a hora da Subida já marcada, a da noite e a sugerida, sem repetir', () => {
    const snapshot = withRelease(sample(), { id: 'next', taskIds: ['t-4521'] });
    const slots = releaseSlots(snapshot, NOW);
    expect(slots[0]).toMatchObject({ id: 'same-as', at: '2026-11-26T01:00:00Z' });
    expect(new Set(slots.map((slot) => slot.at)).size).toBe(slots.length);
    expect(slots.some((slot) => slot.id === 'tonight')).toBe(true);
  });

  it('diz o que o Maestro faz sozinho, com o aviso 15 minutos antes', () => {
    const steps = autoSteps('2026-11-26T01:00:00Z', 30);
    expect(steps.map((step) => step.kind)).toEqual(['build-now', 'heads-up', 'release', 'health', 'if-worse']);
    expect(steps[1]).toEqual({ kind: 'heads-up', at: '2026-11-26T00:45:00.000Z' });
    expect(autoSteps('2026-11-26T01:00:00Z', null).some((step) => step.kind === 'health')).toBe(false);
  });
});
