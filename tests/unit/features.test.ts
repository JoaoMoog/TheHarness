import { describe, expect, it } from 'vitest';
import type { Connection } from '@shared/domain/model';
import { emptyState, toSnapshot } from '@shared/application/persisted';
import { ALL_FEATURES, IMPLEMENTED, NO_FEATURES, boardStages, featuresOf, isScreenAvailable } from '@shared/domain/connections/features';
import type { FeatureId } from '@shared/domain/connections/features';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const everything = Object.fromEntries(Object.keys(NO_FEATURES).map((id) => [id, true])) as Record<FeatureId, boolean>;
const connected = (...ids: Connection['id'][]): Connection[] => ids.map((id) => ({ id, status: 'connected', detail: '' }));

describe('o que o app oferece', () => {
  it('mostra no exemplo tudo o que foi desenhado, e nada que precise de conexão num app novo', () => {
    expect(buildSampleSnapshot(new Date(2026, 10, 25)).features).toEqual(ALL_FEATURES);
    expect(toSnapshot(emptyState()).features).toEqual(NO_FEATURES);
  });

  it('liga um recurso só quando o que ele precisa está conectado e o app sabe fazê-lo', () => {
    // Conectado: esta versão lê o Azure e os cards da pessoa (e os move), encontra os clones e deixa a IA organizar pedidos, ler o código,
    // validar o cenário e corrigir numa branch; a aba Agentes mostra o que cada um faz.
    expect(featuresOf(connected('azure', 'copilot', 'folders'))).toEqual({
      ...NO_FEATURES,
      azure: true,
      repos: true,
      ai: true,
      organize: true,
      prevalidate: true,
      brain: true,
      cards: true,
      cardsCreate: true,
      cardsMove: true,
      fix: true,
      agents: true,
      promote: true,
      release: true,
      branches: true,
      review: true,
    });
    expect(featuresOf([], IMPLEMENTED)).toEqual(NO_FEATURES);
    // Feito e conectado: ligado.
    expect(featuresOf(connected('copilot', 'folders'), everything)).toMatchObject({ ai: true, prevalidate: true, azure: false, cards: false });
    // A IA lendo o código precisa também do código neste computador.
    expect(featuresOf(connected('copilot'), everything)).toMatchObject({ ai: true, prevalidate: false, review: false });
    // Uma conexão que precisa de atenção não é conexão.
    expect(featuresOf([{ id: 'azure', status: 'attention' }], everything).azure).toBe(false);
  });

  it('deixa de fora os lugares que precisam de pipelines ou agentes até eles funcionarem', () => {
    expect(isScreenAvailable('promotions', NO_FEATURES)).toBe(false);
    expect(isScreenAvailable('pipelines', NO_FEATURES)).toBe(false);
    expect(isScreenAvailable('agents', { ...NO_FEATURES, ai: true })).toBe(false);
    expect(isScreenAvailable('agents', { ...NO_FEATURES, agents: true })).toBe(true);
    expect(isScreenAvailable('connections', NO_FEATURES)).toBe(true);
    expect(boardStages(NO_FEATURES)).toEqual(['todo', 'doing']);
    expect(boardStages(ALL_FEATURES)).toEqual(['todo', 'doing', 'homologation', 'ready']);
  });
});
