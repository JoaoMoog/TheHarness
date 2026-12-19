import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { boardChoices, datadogServicesOf, isMyBoard, mySystemIds, openTasksByBoard, scopeToMyBoards, systemOfService, toggleBoard, toggleSystem, unlinkedBoards } from '@shared/domain/connections/my-boards';
import { migrate } from '@shared/application/persisted';

const NOW = new Date(2026, 11, 18, 10, 0);

const withBoards = (snapshot: Snapshot, myBoards: Snapshot['settings']['myBoards']): Snapshot => ({ ...snapshot, settings: { ...snapshot.settings, myBoards } });

describe('meus boards', () => {
  it('cada board do projeto dos cards com sistema vira uma escolha; o sem sistema fica à parte', () => {
    const snapshot = buildSampleSnapshot(NOW);
    expect(boardChoices(snapshot).map((choice) => choice.board)).toEqual(['Pagamentos', 'Approver']);
    expect(unlinkedBoards(snapshot)).toEqual(['Plataforma']);
  });

  it('sem escolha vale tudo; escolher todos também', () => {
    const snapshot = buildSampleSnapshot(NOW);
    expect(mySystemIds(snapshot)).toBeNull();
    expect(scopeToMyBoards(snapshot)).toBe(snapshot);
    const all = withBoards(snapshot, [
      { project: 'Gestão de Demandas', board: 'Pagamentos' },
      { project: 'Gestão de Demandas', board: 'Approver' },
    ]);
    expect(mySystemIds(all)).toBeNull();
  });

  it('uma escolha velha (board que não existe mais) não esvazia o app', () => {
    const snapshot = withBoards(buildSampleSnapshot(NOW), [{ project: 'Outro', board: 'Sumiu' }]);
    expect(mySystemIds(snapshot)).toBeNull();
  });

  it('com um board escolhido, some o que é dos outros: tarefas, pipelines, repositórios, Subidas e o time', () => {
    const base = buildSampleSnapshot(NOW);
    const approver = base.systems.find((system) => system.name === 'Approver')!;
    const portal = base.systems.find((system) => system.name !== 'Approver')!;
    const snapshot = withBoards({ ...base, focus: undefined }, [{ project: 'Gestão de Demandas', board: 'pagamentos' }]);
    const scoped = scopeToMyBoards(snapshot);

    expect(scoped.systems.map((system) => system.id)).toEqual([portal.id]);
    expect(scoped.tasks.some((task) => task.systemId === approver.id)).toBe(false);
    expect(scoped.tasks.some((task) => task.systemId === portal.id)).toBe(true);
    expect(scoped.pipelines.every((pipeline) => pipeline.systemId === portal.id)).toBe(true);
    expect(scoped.repositories.some((repository) => approver.repositoryIds.includes(repository.id))).toBe(false);
    expect(scoped.team?.cards?.map((card) => card.id)).not.toContain(4540);
    expect(scoped.team?.cards?.map((card) => card.id)).toContain(4533);
    expect(scoped.team?.branches.some((branch) => approver.repositoryIds.includes(branch.repositoryId))).toBe(false);
    expect(isMyBoard(snapshot, { project: 'Gestão de Demandas', board: 'Approver' })).toBe(false);
    // O que guarda os ajustes não muda: Conexões continua vendo todos os sistemas.
    expect(snapshot.systems).toHaveLength(2);
  });

  it('com um board escolhido, o Cérebro mostra só as notas dos sistemas dele (e as que valem para todos)', () => {
    const base = buildSampleSnapshot(NOW);
    const approver = base.systems.find((system) => system.name === 'Approver')!;
    expect(base.brain.some((note) => note.systemId === approver.id)).toBe(true);
    const scoped = scopeToMyBoards(withBoards(base, [{ project: 'Gestão de Demandas', board: 'pagamentos' }]));
    expect(scoped.brain.some((note) => note.systemId === approver.id)).toBe(false);
    expect(scoped.brain.some((note) => !note.systemId)).toBe(base.brain.some((note) => !note.systemId));
  });

  it('a tarefa atual nunca some, mesmo de outro board', () => {
    const base = buildSampleSnapshot(NOW);
    const approver = base.systems.find((system) => system.name === 'Approver')!;
    const task = base.tasks.find((each) => each.systemId === approver.id)!;
    const snapshot = withBoards({ ...base, focus: { taskId: task.id, since: NOW.toISOString(), how: 'click' } }, [{ project: 'Gestão de Demandas', board: 'Pagamentos' }]);
    expect(scopeToMyBoards(snapshot).tasks.map((each) => each.id)).toContain(task.id);
  });

  it('ligar e desligar: tirar o último ou marcar todos volta a valer tudo', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const pagamentos = { project: 'Gestão de Demandas', board: 'Pagamentos' };
    const approver = { project: 'Gestão de Demandas', board: 'Approver' };
    // Sem escolha, desmarcar um deixa só o outro.
    expect(toggleBoard(snapshot, approver, false)).toEqual([pagamentos]);
    const one = withBoards(snapshot, [pagamentos]);
    expect(toggleBoard(one, pagamentos, false)).toBeUndefined();
    expect(toggleBoard(one, approver, true)).toBeUndefined();
  });

  it('conta as tarefas abertas de cada board', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const counts = openTasksByBoard(snapshot);
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
    expect(total).toBe(snapshot.tasks.filter((task) => task.stage !== 'done' && task.systemId).length);
  });

  it('a escolha fica guardada e é conferida ao ler o arquivo', () => {
    const read = migrate({ version: 1, settings: { myBoards: [{ project: 'Gestão de Demandas', board: 'Pagamentos' }] } });
    expect(read.settings.myBoards).toEqual([{ project: 'Gestão de Demandas', board: 'Pagamentos' }]);
    const junk = migrate({ version: 1, settings: { myBoards: [{ project: '' }, 'x', { project: 'A', board: 1 }, { project: 'A', board: '' }] } });
    expect(junk.settings.myBoards).toEqual([{ project: 'A', board: '' }]);
    expect(migrate({ version: 1, settings: {} }).settings.myBoards).toBeUndefined();
  });
});

describe('o filtro do alto, por sistema', () => {
  const NOW2 = new Date(2026, 11, 19, 10, 0);
  it('escolher um sistema separa tudo dele, Datadog e erros em produção inclusive; vale mais que os boards', () => {
    const base = buildSampleSnapshot(NOW2);
    const approver = base.systems.find((system) => system.name === 'Approver')!;
    const portal = base.systems.find((system) => system.name !== 'Approver')!;
    const withDatadog: Snapshot = {
      ...base,
      focus: undefined,
      datadog: { readAt: NOW2.toISOString(), site: 'datadoghq.com', logs: 'ok', services: ['portal-api', 'approver-api', 'gateway'].map((name) => ({ name, state: 'ok' as const, firing: [], monitors: 1 })) },
      incidents: [{ id: 'i1', alarm: 'x', since: NOW2.toISOString(), detectedAt: NOW2.toISOString(), logs: [], status: 'new', systemId: approver.id }],
      settings: { ...base.settings, mySystems: [portal.id], myBoards: [{ project: 'Gestão de Demandas', board: 'Approver' }] },
    };
    const scoped = scopeToMyBoards(withDatadog);
    expect(scoped.systems.map((system) => system.id)).toEqual([portal.id]);
    // O serviço de ninguém (gateway) fica; o do Approver sai.
    expect(scoped.datadog?.services.map((service) => service.name)).toEqual(['portal-api', 'gateway']);
    expect(scoped.incidents).toEqual([]);
  });

  it('serviços do Datadog: os ditos em Conexões, senão os nomes dos repositórios', () => {
    const base = buildSampleSnapshot(NOW2);
    const portal = base.systems.find((system) => system.name !== 'Approver')!;
    expect(datadogServicesOf(portal, base.repositories)).toContain('portal-api');
    expect(datadogServicesOf({ ...portal, datadogServices: ['boletos-worker'] }, base.repositories)).toEqual(['boletos-worker']);
    const told = { ...base, systems: base.systems.map((system) => (system.id === portal.id ? { ...system, datadogServices: ['boletos-worker'] } : system)) };
    expect(systemOfService(told, 'Boletos-Worker')?.id).toBe(portal.id);
  });

  it('ligar e desligar sistemas: tirar o último ou marcar todos volta a valer tudo', () => {
    const base = buildSampleSnapshot(NOW2);
    const [a, b] = base.systems;
    expect(toggleSystem(base, b!.id, false)).toEqual([a!.id]);
    const one = { ...base, settings: { ...base.settings, mySystems: [a!.id] } };
    expect(toggleSystem(one, a!.id, false)).toBeUndefined();
    expect(toggleSystem(one, b!.id, true)).toBeUndefined();
    expect(migrate({ version: 1, settings: { mySystems: ['x', 'x', 3, ''] } }).settings.mySystems).toEqual(['x']);
  });
});
