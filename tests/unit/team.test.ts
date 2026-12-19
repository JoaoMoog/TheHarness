import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import { promotionActions } from '@shared/application/delivery/promotion';
import { teamActions } from '@shared/application/delivery/team';
import type { Services } from '@shared/application/ports';
import { assembleBranches, inHomologation, myFiles, teamOverlaps, teamPeople } from '@shared/domain/delivery/team';
import { blockingNotice, currentNotices, noticeCardType, noticeDescription, noticeForTask, noticeState, noticeTitle, readNoticeText } from '@shared/domain/delivery/homolog-notice';
import type { HomologNotice } from '@shared/domain/delivery/homolog-notice';
import { buildTimeline } from '@shared/domain/control/room';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const NOW = new Date(2026, 11, 11, 10, 0);
const REPO = { id: 'portal-api', name: 'portal-api', azureProject: 'Pagamentos MM', baseBranch: 'main', environmentBranches: { dev: 'develop', hml: 'homologation', prod: 'main' } };

const fakes = (): Services => createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects });

describe('o que o time está fazendo', () => {
  it('junta branch, pull requests e pipeline, sem as branches de ambiente', () => {
    const branches = assembleBranches(
      REPO,
      [
        { branch: 'feature/a', author: 'Ana', lastCommitAt: '2026-12-11T09:00:00Z', lastCommit: 'a', commit: '1', ahead: 2, files: ['src/A.cs'] },
        { branch: 'develop', author: 'Bot', lastCommitAt: '2026-12-11T09:30:00Z', lastCommit: 'merge', commit: '2', ahead: 9, files: [] },
      ],
      [
        { id: 1, repository: 'portal-api', source: 'feature/a', target: 'develop', status: 'completed', title: 'a', url: 'u1' },
        { id: 2, repository: 'portal-api', source: 'feature/a', target: 'homologation', status: 'active', title: 'a', url: 'u2' },
        { id: 3, repository: 'outro', source: 'feature/a', target: 'homologation', status: 'completed', title: 'x', url: 'u3' },
      ],
      [
        { repository: 'portal-api', branch: 'feature/a', name: 'ci', status: 'failed', at: '2026-12-11T08:00:00Z' },
        { repository: 'portal-api', branch: 'feature/a', name: 'ci', status: 'running', at: '2026-12-11T09:05:00Z' },
      ],
    );
    expect(branches).toHaveLength(1);
    expect(branches[0]).toMatchObject({ id: 'portal-api:feature/a', reached: ['dev'], pullRequest: { id: 2, environment: 'hml' }, pipeline: { status: 'running' } });
    expect(inHomologation(branches[0]!)).toBe(true);
  });

  it('quem mexe nos mesmos arquivos vem primeiro; já em homologação pesa mais; as próprias branches não contam', () => {
    const team = buildSampleSnapshot(NOW).team!;
    const files = [
      { repository: 'portal-api', path: 'src/Boletos/Juros.cs' },
      { repository: 'portal-web', path: 'src/Pedidos/Validacao.cs' },
    ];
    const overlaps = teamOverlaps(files, team, { environment: 'hml' });
    expect(overlaps.map((overlap) => [overlap.branch.author, overlap.level])).toEqual([
      ['Ana Ribeiro', 'high'],
      ['Rafael Nunes', 'low'],
    ]);
    expect(overlaps[0]!.sameFiles).toEqual(['src/Boletos/Juros.cs']);
    expect(overlaps[1]!.sameFolder).toEqual(['src/Pedidos/Resumo.cs']);
    // Para dev, a Ana não está "lá" com um pull request aberto: os mesmos arquivos ainda pesam médio.
    expect(teamOverlaps(files, team, { environment: 'dev' })[0]!.level).toBe('high');
  });

  it('as pessoas, cada uma com as suas branches; a própria pessoa fica de fora', () => {
    const people = teamPeople(buildSampleSnapshot(NOW).team);
    expect(people.map((person) => person.name)).toEqual(['Rafael Nunes', 'Ana Ribeiro', 'Carla Mendes', 'Bruno Teixeira']);
    expect(people.find((person) => person.name === 'Bruno Teixeira')?.branches).toHaveLength(2);
    expect(teamPeople(buildSampleSnapshot(NOW).team, { includeMine: true }).at(-1)?.mine).toBe(true);
    expect(myFiles(buildSampleSnapshot(NOW).team).map((file) => file.path)).toContain('src/Pedidos/Validacao.cs');
  });

  it('é lido do Azure DevOps; os arquivos de uma branch só são lidos de novo quando o commit muda', async () => {
    const services = fakes();
    const branches = vi.spyOn(services.azure!, 'teamBranches');
    let snapshot: Snapshot = { ...buildSampleSnapshot(NOW), team: undefined, homologNotices: undefined };
    const team = teamActions({ read: () => snapshot, write: (next) => (snapshot = next), context: () => ({ now: NOW.toISOString(), newId: (p) => `${p}-1` }), services });
    await team.refreshTeam();
    expect(snapshot.team?.branches.some((branch) => branch.author === 'Ana Ribeiro' && branch.reached.includes('hml'))).toBe(true);
    expect(snapshot.homologNotices).toHaveLength(1);
    const first = branches.mock.calls.length;
    await team.refreshTeam();
    const again = branches.mock.calls.slice(first).find((call) => call[2] === 'portal-api')![3];
    expect(again.known['feature/4533-juros-boleto-atrasado']).toMatchObject({ commit: 'a4b19c2e7d', files: expect.arrayContaining(['src/Boletos/Juros.cs']) });
  });
});

describe('os avisos de homologação', () => {
  const notice = (start: string, end: string, extra: Partial<HomologNotice> = {}): HomologNotice => ({
    id: '1',
    cardId: 1,
    project: 'Gestão de Demandas',
    start,
    end,
    reason: 'sprint 42',
    by: 'Marina',
    createdAt: start,
    url: 'u',
    ...extra,
  });

  it('a janela vai escrita no card e volta igual; mudar a linha no Azure muda o aviso', () => {
    const input = { start: '2026-12-12T17:00:00.000Z', end: '2026-12-13T21:00:00.000Z', reason: 'Homologação <sprint 42>', by: 'Marina' };
    expect(noticeTitle(input)).toBe('Homologação: não subir nada de 12/12 14:00 até 13/12 18:00');
    expect(readNoticeText(noticeDescription(input))).toEqual({ start: input.start, end: input.end, reason: 'Homologação <sprint 42>' });
    expect(readNoticeText('<div>Janela: 2026-12-12 14:00 -> 2026-12-12 16:30</div>')).toMatchObject({ end: '2026-12-12T19:30:00.000Z' });
    expect(readNoticeText('<div>sem janela</div>')).toBeNull();
    expect(readNoticeText('<div>Janela: 2026-12-12 14:00 → 2026-12-12 10:00</div>')).toBeNull();
  });

  it('vale só dentro da janela, só nos projetos dele, e não depois de fechado', () => {
    const n = notice('2026-12-11T12:00:00.000Z', '2026-12-11T20:00:00.000Z');
    expect(noticeState(n, '2026-12-11T11:00:00.000Z')).toBe('upcoming');
    expect(noticeState(n, '2026-12-11T15:00:00.000Z')).toBe('active');
    expect(noticeState(n, '2026-12-11T20:00:00.000Z')).toBe('past');
    expect(blockingNotice([n], ['Gestão de Demandas'], '2026-12-11T15:00:00.000Z')).toBe(n);
    expect(blockingNotice([n], ['Outro'], '2026-12-11T15:00:00.000Z')).toBeUndefined();
    expect(blockingNotice([{ ...n, ended: true }], ['Gestão de Demandas'], '2026-12-11T15:00:00.000Z')).toBeUndefined();
    expect(currentNotices([n, notice('2026-12-20T12:00:00.000Z', '2026-12-20T13:00:00.000Z', { id: '2' })], new Date('2026-12-11T11:00:00.000Z')).map((each) => each.id)).toEqual(['1']);
  });

  it('o card do aviso é do tipo Issue, ou o que o processo tiver', () => {
    expect(noticeCardType(['User Story', 'Task', 'Issue'])).toBe('Issue');
    expect(noticeCardType(['Product Backlog Item', 'Impediment', 'Task'])).toBe('Impediment');
    expect(noticeCardType(['Requisito'])).toBe('Requisito');
    expect(noticeCardType([])).toBeNull();
  });

  it('a tarefa do portal é travada pelo aviso do projeto dos cards dela', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const task = snapshot.tasks.find((each) => each.id === 't-4521')!;
    const [sample] = snapshot.homologNotices!;
    expect(noticeForTask(snapshot, task, NOW)).toBeUndefined();
    expect(noticeForTask(snapshot, task, new Date(new Date(sample!.start).getTime() + 60_000))).toBe(sample);
  });

  it('aparece na linha do tempo do Dashboard, na raia de homologação', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const tomorrow = buildTimeline(snapshot, NOW, null, 'day', 1);
    expect(tomorrow.marks.filter((mark) => mark.lane === 'notices')).toHaveLength(1);
    const week = buildTimeline(snapshot, NOW, null, 'week', 0);
    // Começa amanhã e termina depois de amanhã: um pedaço por dia (o segundo pode cair na semana seguinte).
    expect(week.marks.filter((mark) => mark.lane === 'notices').length).toBeGreaterThanOrEqual(1);
  });
});

describe('a subida para homologação respeita o aviso do time', () => {
  function app(at: () => Date, services: Services = fakes()) {
    const base = buildSampleSnapshot(NOW);
    const start = new Date(NOW.getTime() - 3_600_000).toISOString();
    const end = new Date(NOW.getTime() + 3 * 3_600_000).toISOString();
    let snapshot: Snapshot = {
      ...base,
      variables: [...base.variables.filter((variable) => variable.name !== 'REVISAO_IA'), { name: 'REVISAO_IA', value: 'desligada', set: true, source: 'you' }],
      homologNotices: [{ id: '5188', cardId: 5188, project: 'Gestão de Demandas', start, end, reason: 'sprint 42', by: 'Marina', createdAt: start, url: 'u' }],
      tasks: base.tasks.map((task) => (task.id === 't-4521' ? { ...task, promotions: { ...task.promotions, hml: { status: 'not-started' as const } } } : task)),
    };
    const actions = promotionActions({ read: () => snapshot, write: (next) => (snapshot = next), context: () => ({ now: at().toISOString(), newId: (p) => `${p}-1` }), services });
    return { actions, task: () => snapshot.tasks.find((task) => task.id === 't-4521')!, end, services };
  }

  it('sem motivo, não abre pull request: fica agendada para o fim do aviso', async () => {
    const services = fakes();
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const one = app(() => NOW, services);
    await one.actions.promote({ taskId: 't-4521', environment: 'hml' });
    expect(created).not.toHaveBeenCalled();
    expect(one.task().promotions.hml).toMatchObject({ status: 'scheduled', scheduledFor: one.end });
    expect(one.task().history[0]?.text).toMatch(/aviso do time/);
  });

  it('agendada para dentro do aviso, na hora espera o aviso acabar', async () => {
    let at = new Date(NOW.getTime() - 2 * 3_600_000);
    const one = app(() => at);
    await one.actions.promote({ taskId: 't-4521', environment: 'hml', scheduledFor: NOW.toISOString() });
    at = new Date(NOW.getTime() + 60_000);
    await one.actions.tick();
    expect(one.task().promotions.hml).toMatchObject({ status: 'scheduled', scheduledFor: one.end });
  });

  it('com motivo, sobe assim mesmo e o motivo vai como comentário no card do aviso', async () => {
    const services = fakes();
    const comment = vi.spyOn(services.azure!, 'saveComment');
    const created = vi.spyOn(services.azure!, 'createPullRequest');
    const one = app(() => NOW, services);
    await one.actions.promote({ taskId: 't-4521', environment: 'hml', noticeOverride: 'Correção pedida pelo cliente' });
    expect(created).toHaveBeenCalled();
    expect(one.task().promotions.hml.noticeOverride).toMatchObject({ noticeId: '5188', reason: 'Correção pedida pelo cliente' });
    expect(comment).toHaveBeenCalledWith(expect.any(String), 'Gestão de Demandas', 5188, expect.stringContaining('Correção pedida pelo cliente'));
  });
});

