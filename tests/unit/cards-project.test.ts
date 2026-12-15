import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { boardFor, cardsProjectOf, setCardsProject } from '@shared/domain/connections/cards-project';
import { projectsInUse } from '@shared/domain/connections/connected-state';
import { reviewRequestProjects } from '@shared/domain/review/review-requests';
import { cardProjects } from '@shared/domain/tasks/cards';
import { migrate } from '@shared/application/persisted';

const NOW = new Date(2026, 11, 15, 10, 0);

describe('o projeto que guarda os cards', () => {
  it('o exemplo já tem um: os cards de todos moram nele, e ele não é código de ninguém', () => {
    const snapshot = buildSampleSnapshot(NOW);
    expect(cardsProjectOf(snapshot)).toBe('Gestão de Demandas');
    expect(cardProjects(snapshot)).toEqual(['Gestão de Demandas']);
    expect(reviewRequestProjects(snapshot)).not.toContain('Gestão de Demandas');
    expect(projectsInUse(snapshot).has('Gestão de Demandas')).toBe(false);
  });

  it('acha o time de cada sistema pelo nome, ou cai no time padrão do projeto', () => {
    const boards = ['Gestão', 'Pagamentos', 'Approver'];
    expect(boardFor('Approver', 'Gestão', boards)).toBe('Approver');
    expect(boardFor('Portal de Pagamentos MM', 'Gestão', boards)).toBe('Pagamentos');
    expect(boardFor('Cobrança', 'Gestão', boards)).toBe('Gestão');
    expect(boardFor('Cobrança', 'Outro', ['A', 'B'])).toBe('A');
    expect(boardFor('Cobrança', 'Outro', [])).toBe('');
  });

  it('escolher um projeto tira o sistema dele e muda os cards dos outros; tirar a escolha volta cada um para casa', () => {
    const base = buildSampleSnapshot(NOW);
    // Antes: cada sistema com os cards no próprio projeto, e um sistema que era o projeto de cards.
    const own: Snapshot = {
      ...base,
      settings: { ...base.settings, cardsProject: undefined },
      systems: [
        ...base.systems.map((system) => ({ ...system, cards: { azureProject: system.code.azureProject, board: system.code.azureProject } })),
        { ...base.systems[0]!, id: 'gestao', name: 'Gestão de Demandas', cards: { azureProject: 'Gestão de Demandas', board: 'Pagamentos' }, code: { azureProject: 'Gestão de Demandas' }, pipelines: { azureProject: 'Gestão de Demandas' }, repositoryIds: [], pipelineIds: [] },
      ],
    };
    delete own.settings.cardsProject;

    const chosen = setCardsProject(own, 'Gestão de Demandas');
    expect(chosen.settings.cardsProject).toBe('Gestão de Demandas');
    expect(chosen.systems.map((system) => system.id)).not.toContain('gestao');
    expect(chosen.systems.map((system) => system.cards)).toEqual([
      { azureProject: 'Gestão de Demandas', board: 'Pagamentos' },
      { azureProject: 'Gestão de Demandas', board: 'Approver' },
    ]);
    // Nada de código mudou.
    expect(chosen.systems.map((system) => system.code.azureProject)).toEqual(['Pagamentos MM', 'Approver']);

    const back = setCardsProject(chosen, '');
    expect(back.settings.cardsProject).toBeUndefined();
    expect(back.systems.map((system) => system.cards.azureProject)).toEqual(['Pagamentos MM', 'Approver']);
  });

  it('fica guardado entre aberturas do app', () => {
    const state = migrate({ version: 1, settings: { cardsProject: '  Gestão de Demandas ' } });
    expect(state.settings.cardsProject).toBe('Gestão de Demandas');
    expect(migrate({ version: 1, settings: {} }).settings.cardsProject).toBeUndefined();
  });
});
