import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Services } from '@shared/application/ports';
import { prEnvironmentsActions } from '@shared/application/delivery/pr-environments';
import {
  autoStopAt,
  canStart,
  costOf,
  envName,
  envUrl,
  monthProjection,
  monthSpent,
  prEnvCandidates,
  readPrEnvSettings,
  readPrEnvironments,
  stopReasonOf,
} from '@shared/domain/delivery/pr-environments';
import type { PrEnvSettings, PrEnvironment } from '@shared/domain/delivery/pr-environments';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const NOW = new Date(2026, 11, 14, 10, 0);
const at = (hour: number, minute = 0, day = 14): string => new Date(2026, 11, day, hour, minute).toISOString();

const SETTINGS: PrEnvSettings = {
  repos: [{ repositoryId: 'portal-web', pipelineId: 'portal-web', hourlyCost: 0.5, urlPattern: 'https://{nome}.teste.x.com' }],
  idleHours: 2,
  maxHours: 8,
  endOfDay: 19,
  monthlyCap: 20,
};

const env = (over: Partial<PrEnvironment> = {}): PrEnvironment => ({
  id: 'e1',
  repositoryId: 'portal-web',
  branch: 'feature/1-a',
  name: 'pr-1',
  title: 'A',
  status: 'up',
  startedAt: at(9),
  usedAt: at(9),
  hourlyCost: 0.5,
  ...over,
});

describe('ambiente de teste por PR: as regras', () => {
  it('o nome é pr-N, ou a branch limpa', () => {
    expect(envName('feature/1-a', 42)).toBe('pr-42');
    expect(envName('feature/4467-Extrato em PDF')).toBe('br-4467-extrato-em-pdf');
    expect(envUrl('https://{nome}.teste.x.com', 'pr-42')).toBe('https://pr-42.teste.x.com');
    expect(envUrl('javascript:alert(1)', 'pr-42')).toBeUndefined();
  });

  it('o custo conta do pedido de criar até desligar; com desligar falho, segue contando', () => {
    expect(costOf(env(), at(10))).toBeCloseTo(0.5);
    expect(costOf(env({ status: 'down', stoppedAt: at(9, 30) }), at(12))).toBeCloseTo(0.25);
    expect(costOf(env({ status: 'failed', stoppedAt: at(9, 30), stopFailed: true }), at(12))).toBeCloseTo(1.5);
  });

  it('o mês conta só a parte deste mês, e a projeção soma o que falta até desligar sozinho', () => {
    const old = env({ id: 'old', status: 'down', startedAt: new Date(2026, 10, 30, 22).toISOString(), stoppedAt: new Date(2026, 11, 1, 2).toISOString() });
    expect(monthSpent([old], at(10))).toBeCloseTo(1);
    // Ligado às 9, usado às 9: desliga às 11 por falta de uso (antes do máximo e do fim do dia).
    expect(autoStopAt(env(), SETTINGS)).toBe(Date.parse(at(11)));
    expect(monthProjection([env()], SETTINGS, at(10))).toBeCloseTo(1);
  });

  it('desliga por PR fechado, teto, tempo máximo, falta de uso e fim do dia', () => {
    expect(stopReasonOf(env(), SETTINGS, at(10), false, 0)).toBe('closed');
    expect(stopReasonOf(env(), SETTINGS, at(10), true, 20)).toBe('cap');
    expect(stopReasonOf(env({ usedAt: at(16) }), SETTINGS, at(17, 1), true, 0)).toBe('max');
    expect(stopReasonOf(env(), SETTINGS, at(11, 1), true, 0)).toBe('idle');
    expect(stopReasonOf(env({ startedAt: at(18), usedAt: at(18, 30) }), SETTINGS, at(19, 1), true, 0)).toBe('end-of-day');
    expect(stopReasonOf(env(), SETTINGS, at(10), true, 0)).toBeNull();
    expect(stopReasonOf(env({ status: 'down' }), SETTINGS, at(20), false, 0)).toBeNull();
  });

  it('não liga o que passaria do teto, o que já está ligado nem repositório sem configuração', () => {
    const key = { repositoryId: 'portal-web', branch: 'feature/2-b' };
    expect(canStart([], SETTINGS, key, at(10))).toEqual({ ok: true, estimate: 1 });
    expect(canStart([env({ branch: 'feature/2-b' })], SETTINGS, key, at(10)).ok).toBe(false);
    const spent = env({ id: 'big', status: 'down', startedAt: at(1, 0, 2), stoppedAt: at(1, 0, 4) });
    expect(canStart([spent], SETTINGS, key, at(10))).toMatchObject({ ok: false, reason: 'cap' });
    expect(canStart([], SETTINGS, { repositoryId: 'outro', branch: 'x' }, at(10))).toMatchObject({ ok: false, reason: 'not-configured' });
  });

  it('pode ligar: tarefas em andamento e PRs para revisar dos repositórios configurados', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const list = prEnvCandidates({ settings: SETTINGS, repositories: snapshot.repositories, tasks: snapshot.tasks, reviewRequests: snapshot.reviewRequests });
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((candidate) => candidate.repositoryId === 'portal-web')).toBe(true);
    expect(list.some((candidate) => candidate.title === 'Ajuste no cálculo de juros')).toBe(false);
  });

  it('lê o que foi guardado e descarta o que não faz sentido', () => {
    expect(readPrEnvSettings({ repos: [{ repositoryId: 'r' }], idleHours: -3, monthlyCap: 10, endOfDay: 40 })).toEqual({ repos: [], idleHours: 0.5, maxHours: 8, monthlyCap: 10 });
    expect(readPrEnvironments([env(), { id: 'x' }, env({ id: 'e2', status: 'weird' as never })])).toEqual([env()]);
    const snapshot = { ...buildSampleSnapshot(NOW), prEnvironments: [env()] };
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(snapshot)))), [], new Set(), NOW);
    expect(back.prEnvironments).toEqual([env()]);
    expect(back.settings.prEnvironments).toEqual(snapshot.settings.prEnvironments);
  });
});

describe('ambiente de teste por PR: ligar e desligar pela pipeline', () => {
  function host(clock: { now: Date }, change: (snapshot: Snapshot) => Snapshot = (snapshot) => snapshot) {
    let snapshot = change({ ...buildSampleSnapshot(NOW), prEnvironments: [] });
    const runs: Array<Record<string, string>> = [];
    const fake = createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects });
    const services: Services = {
      ...fake,
      azure: {
        ...fake.azure!,
        async runPipelineWith(org, project, pipelineId, input) {
          runs.push(input.parameters);
          return fake.azure!.runPipelineWith!(org, project, pipelineId, input);
        },
      },
    };
    const actions = prEnvironmentsActions({
      read: () => snapshot,
      write: (next) => {
        snapshot = next;
      },
      context: () => ({ now: clock.now.toISOString(), newId: (prefix: string) => `${prefix}-1` }),
      services,
    });
    return { actions, runs, get: () => snapshot };
  }

  it('liga, fica no ar com o endereço, e desliga sozinho depois de 2 horas sem uso (liberado pela pessoa)', async () => {
    const clock = { now: NOW };
    const { actions, runs, get } = host(clock, (snapshot) => ({ ...snapshot, settings: { ...snapshot.settings, alone: ['prEnvOff'] } }));
    const settings = get().settings.prEnvironments!;
    const candidate = prEnvCandidates({ settings, repositories: get().repositories, tasks: get().tasks, reviewRequests: get().reviewRequests })[0]!;
    expect(await actions.startPrEnvironment(candidate.key)).toEqual({ ok: true });
    expect(runs[0]).toMatchObject({ action: 'create', branch: candidate.branch });
    expect(get().prEnvironments![0]!.status).toBe('creating');
    // A pipeline de mentira termina na segunda conferida.
    await actions.tick();
    await actions.tick();
    const up = get().prEnvironments![0]!;
    expect(up.status).toBe('up');
    expect(up.url).toMatch(/^https:\/\/(api-)?(pr|br)-/);
    // Ligar de novo a mesma branch não dá.
    expect(await actions.startPrEnvironment(candidate.key)).toEqual({ ok: false, reason: 'already' });
    clock.now = new Date(NOW.getTime() + 2 * 3_600_000 + 60_000);
    await actions.tick();
    expect(get().prEnvironments![0]).toMatchObject({ status: 'stopping', stopReason: 'idle' });
    expect(runs[1]).toMatchObject({ action: 'destroy', name: up.name });
    await actions.tick();
    await actions.tick();
    expect(get().prEnvironments![0]!.status).toBe('down');
    expect(get().prEnvironments![0]!.stoppedAt).toBeDefined();
  });

  it('"Ainda estou usando" adia o desligar; quando a pipeline de desligar não roda, avisa que pode seguir ligado', async () => {
    const clock = { now: NOW };
    const { actions, get } = host(clock, (snapshot) => ({
      ...snapshot,
      prEnvironments: [env({ id: 'e1', branch: snapshot.tasks.find((task) => task.id === 't-4467')!.repositories[0]!.branch, startedAt: NOW.toISOString(), usedAt: NOW.toISOString(), runId: 1 })],
    }));
    clock.now = new Date(NOW.getTime() + 90 * 60_000);
    await actions.keepPrEnvironment('e1');
    clock.now = new Date(NOW.getTime() + 150 * 60_000);
    await actions.tick();
    expect(get().prEnvironments![0]!.status).toBe('up');
    // Sem a organização do Azure, a pipeline não roda: fica "falhou", com o aviso, e o custo segue contando.
    const noOrg = host(clock, (snapshot) => ({ ...snapshot, variables: snapshot.variables.filter((variable) => variable.name !== 'AZURE_DEVOPS_ORG'), prEnvironments: [env({ runId: 1 })] }));
    await noOrg.actions.stopPrEnvironment('e1');
    expect(noOrg.get().prEnvironments![0]).toMatchObject({ status: 'failed', stopFailed: true });
    expect(noOrg.get().prEnvironments![0]!.problem).toContain('pode seguir ligado');
  });
});
