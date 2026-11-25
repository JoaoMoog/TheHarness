import { describe, expect, it } from 'vitest';
import type { Connection } from '@shared/domain';
import { emptyState, toSnapshot } from '@shared/engine/persisted';
import { ALL_FEATURES, IMPLEMENTED, NO_FEATURES, boardStages, featuresOf, isScreenAvailable } from '@shared/rules/features';
import type { FeatureId } from '@shared/rules/features';
import { buildSampleSnapshot } from '@shared/sample/snapshot';

const everything = Object.fromEntries(Object.keys(NO_FEATURES).map((id) => [id, true])) as Record<FeatureId, boolean>;
const connected = (...ids: Connection['id'][]): Connection[] => ids.map((id) => ({ id, status: 'connected', detail: '' }));

describe('what the app offers', () => {
  it('shows the whole design in the sample, and nothing that needs a connection in a fresh app', () => {
    expect(buildSampleSnapshot(new Date(2026, 10, 25)).features).toEqual(ALL_FEATURES);
    expect(toSnapshot(emptyState()).features).toEqual(NO_FEATURES);
  });

  it('turns a feature on only when what it needs is connected and the app knows how to do it', () => {
    // Connected: this version reads Azure and the person's cards (and moves them), finds the clones, and lets the AI organize requests and read the code.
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
    });
    expect(featuresOf([], IMPLEMENTED)).toEqual(NO_FEATURES);
    // Implemented, and connected: on.
    expect(featuresOf(connected('copilot', 'folders'), everything)).toMatchObject({ ai: true, prevalidate: true, azure: false, cards: false });
    // The AI reading the code needs the code on this computer too.
    expect(featuresOf(connected('copilot'), everything)).toMatchObject({ ai: true, prevalidate: false, review: false });
    // A connection that needs attention is not a connection.
    expect(featuresOf([{ id: 'azure', status: 'attention' }], everything).azure).toBe(false);
  });

  it('keeps the places that need pipelines or agents away until they work', () => {
    expect(isScreenAvailable('promotions', NO_FEATURES)).toBe(false);
    expect(isScreenAvailable('pipelines', NO_FEATURES)).toBe(false);
    expect(isScreenAvailable('agents', { ...NO_FEATURES, ai: true })).toBe(false);
    expect(isScreenAvailable('agents', { ...NO_FEATURES, agents: true })).toBe(true);
    expect(isScreenAvailable('connections', NO_FEATURES)).toBe(true);
    expect(boardStages(NO_FEATURES)).toEqual(['todo', 'doing']);
    expect(boardStages(ALL_FEATURES)).toEqual(['todo', 'doing', 'homologation', 'ready']);
  });
});
