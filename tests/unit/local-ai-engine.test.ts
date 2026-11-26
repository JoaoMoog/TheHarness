import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../../src/shared/api';
import type { LocalAiChoice, LocalAiModel, LocalAiPurpose, LocalAiTest } from '../../src/shared/domain';
import { emptyState, toSnapshot } from '../../src/shared/engine/persisted';
import { localAiActions } from '../../src/shared/engine/local-ai';
import type { LocalAiService } from '../../src/shared/engine/services';

/**
 * The local AI as the screens see it, with a scripted service in place of the
 * main process: what is on the computer, "Escolher arquivos" with its
 * progress, stopping, freeing the disk and "Testar".
 */

const READY: LocalAiModel = { model: { name: 'Qwen3.5 4B', bytes: 2_740_937_888, from: 'chosen' } };
const SEARCH: LocalAiModel = { model: { name: 'Qwen3-Embedding 0.6B', bytes: 639_150_592, from: 'chosen' } };

function host(service: LocalAiService) {
  let snapshot: Snapshot = { ...toSnapshot(emptyState()), localAi: { search: {}, gardener: {} } };
  const seen: Snapshot[] = [];
  const actions = localAiActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
      seen.push(next);
    },
    services: { localAi: service },
  });
  return { actions, now: () => snapshot, seen };
}

function scripted(overrides: Partial<LocalAiService> = {}): LocalAiService & { here: Record<LocalAiPurpose, LocalAiModel> } {
  const here: Record<LocalAiPurpose, LocalAiModel> = { search: SEARCH, gardener: {} };
  return {
    here,
    async status() {
      return { ...here };
    },
    async choose(progress) {
      progress(10);
      progress(60);
      here.gardener = READY;
      return { at: '2026-11-26T18:00:00.000Z', kept: ['Qwen3.5 4B'], unknown: ['foto.png'], incomplete: [] } satisfies LocalAiChoice;
    },
    async remove(purpose) {
      here[purpose] = {};
    },
    async test() {
      const at = '2026-11-26T18:01:00.000Z';
      return { search: { at, ok: true, loadSeconds: 1.2, perSecond: 9 }, gardener: { at, ok: true, loadSeconds: 2.4, perSecond: 2.6 } } satisfies Partial<
        Record<LocalAiPurpose, LocalAiTest>
      >;
    },
    ...overrides,
  };
}

describe('the local AI, as the screens see it', () => {
  it('shows what is on the computer, the progress of a choice and what came of it', async () => {
    const service = scripted();
    const { actions, now, seen } = host(service);
    await actions.refresh();
    expect(now().localAi).toEqual({ search: SEARCH, gardener: {} });

    await actions.chooseLocalAiFiles();
    expect([...new Set(seen.map((each) => each.localAi?.checking).filter((value) => value !== undefined))]).toEqual([10, 60]);
    expect(now().localAi?.checking).toBeUndefined();
    expect(now().localAi?.chosen).toMatchObject({ kept: ['Qwen3.5 4B'], unknown: ['foto.png'] });
    expect(now().localAi?.gardener).toEqual(READY);
  });

  it('keeps the last "Testar" with its model, and forgets it when the model goes', async () => {
    const service = scripted();
    service.here.gardener = READY;
    const { actions, now } = host(service);
    await actions.refresh();
    await actions.testLocalAi();
    expect(now().localAi?.testing).toBeUndefined();
    expect(now().localAi?.gardener.test).toMatchObject({ ok: true, perSecond: 2.6 });

    await actions.refresh();
    expect(now().localAi?.gardener.test).toMatchObject({ loadSeconds: 2.4 });

    await actions.removeLocalAi('gardener');
    expect(now().localAi?.gardener).toEqual({});
    expect(now().localAi?.search.test).toMatchObject({ perSecond: 9 });
  });

  it('"Parar" stops a choice under way, and nothing is said to have failed', async () => {
    const service = scripted({
      async choose(progress, signal) {
        progress(5);
        await new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(Object.assign(new Error('stopped'), { name: 'AbortError' }))),
        );
        return null;
      },
    });
    const { actions, now } = host(service);
    const choosing = actions.chooseLocalAiFiles();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(now().localAi?.checking).toBe(5);
    // One thing at a time: a "Testar" asked meanwhile does nothing.
    await actions.testLocalAi();
    expect(now().localAi?.testing).toBeUndefined();
    await actions.cancelLocalAi();
    await choosing;
    expect(now().localAi?.checking).toBeUndefined();
    expect(now().localAi?.chosen).toBeUndefined();
  });

  it('closing the window without choosing leaves the last outcome as it was', async () => {
    const service = scripted({ choose: async () => null });
    const { actions, now } = host(service);
    await actions.chooseLocalAiFiles();
    expect(now().localAi?.chosen).toBeUndefined();
  });

  it('without a local AI in this app, the methods say so', async () => {
    const actions = localAiActions({ read: () => toSnapshot(emptyState()), write: () => undefined, services: {} });
    await actions.refresh();
    await expect(actions.chooseLocalAiFiles()).rejects.toThrow(/localAi/);
    await expect(actions.testLocalAi()).rejects.toThrow(/localAi/);
  });
});
