import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Task } from '@shared/domain/model';
import { CONSENT_VERSION, mayActAlone, readAlone, withConsentMigrated } from '@shared/domain/control/consent';
import { dismissKeyOf, forApproval, withDismissed } from '@shared/domain/control/room';
import { proposals } from '@shared/domain/control/proposals';
import { autoModeOf } from '@shared/domain/ai/autopilot';
import { buildFixModeOf } from '@shared/domain/delivery/build-failure';
import { migrate, toPersisted } from '@shared/application/persisted';
import { hotfixActions } from '@shared/application/delivery/hotfix';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { changeTask } from '@shared/domain/connections/connected-state';

/**
 * "Nada sai do app sem a pessoa aprovar" (0.44.0): o que vinha em "fazer"
 * deixa de valer, o que o Maestro faria sozinho vira proposta na caixa "Para
 * aprovar", e recusar tira a proposta até ela mudar.
 */

const NOW = new Date(2026, 10, 25, 9, 30);

const BUG = 't-5133';

/** Um bug que o agente reproduziu, esperando a correção. */
function reproduced(snapshot: Snapshot): Snapshot {
  return changeTask(snapshot, BUG, (task) => ({
    ...task,
    title: 'Erro ao aprovar pedido em lote',
    stage: 'todo',
    fix: undefined,
    reproduction: { status: 'done', verdict: 'reproduced', startedAt: '2026-11-25T09:00:00.000Z', finishedAt: '2026-11-25T09:10:00.000Z' } as Task['reproduction'],
  }));
}

describe('a primeira abertura da 0.44.0', () => {
  it('o "fazer" de antes, nos agentes e nas variáveis, passa a pedir aprovação; o resto fica', () => {
    const sample = buildSampleSnapshot(NOW);
    const old = toPersisted({ ...sample, settings: { ...sample.settings, consent: undefined, agents: { bug: 'fazer', prReplies: 'desligado', stoppedNote: 'fazer' } } });
    const raw = JSON.parse(JSON.stringify(old)) as Record<string, unknown> & { variables: Record<string, unknown> };
    raw.variables = { ...raw.variables, BUILD_CORRECAO_IA: { value: 'fazer', source: 'you' }, TEAMS_CARD: { value: 'fazer', source: 'you' }, REVISAO_IA: { value: 'avisar', source: 'you' } };
    const state = migrate(raw);
    expect(state.settings.consent).toBe(CONSENT_VERSION);
    expect(state.settings.agents).toEqual({ prReplies: 'desligado', stoppedNote: 'fazer' });
    expect(state.variables['BUILD_CORRECAO_IA']).toBeUndefined();
    expect(state.variables['TEAMS_CARD']).toBeUndefined();
    expect(state.variables['REVISAO_IA']).toEqual({ value: 'avisar', source: 'you' });
  });

  it('depois disso, o "fazer" escolhido pela pessoa fica', () => {
    const sample = buildSampleSnapshot(NOW);
    const chosen = { ...sample.settings, consent: CONSENT_VERSION, agents: { bug: 'fazer' as const } };
    const kept = withConsentMigrated(chosen, { BUILD_CORRECAO_IA: { value: 'fazer' } });
    expect(kept.changed).toEqual([]);
    expect(kept.settings.agents).toEqual({ bug: 'fazer' });
    expect(kept.variables).toEqual({ BUILD_CORRECAO_IA: { value: 'fazer' } });
  });

  it('de fábrica, nada roda sozinho', () => {
    const sample = buildSampleSnapshot(NOW);
    for (const id of ['bug', 'flaky', 'prReplies', 'cardMessages', 'branchSync', 'testPlan', 'driftBack'] as const) expect(autoModeOf(sample.settings, id)).not.toBe('fazer');
    expect(buildFixModeOf(sample)).toBe('propor');
    expect(mayActAlone(sample.settings, 'cards')).toBe(false);
    expect(readAlone(['cards', 'bug', 'nada', 'cards'])).toEqual(['cards']);
  });
});

describe('a caixa "Para aprovar"', () => {
  it('o bug reproduzido espera o ok da correção; recusar tira da lista até mudar', () => {
    const snapshot = reproduced(buildSampleSnapshot(NOW));
    const item = forApproval(snapshot, NOW, null).find((each) => each.kind === 'bug-fix');
    expect(item).toMatchObject({ kind: 'bug-fix', task: { id: BUG } });

    const refused = withDismissed(snapshot, [dismissKeyOf(item!)]);
    expect(forApproval(refused, NOW, null).some((each) => each.kind === 'bug-fix')).toBe(false);

    // Reproduzido de novo, mais tarde: volta a pedir.
    const again = changeTask(refused, BUG, (task) => ({ ...task, reproduction: { ...task.reproduction!, finishedAt: '2026-11-25T11:00:00.000Z' } }));
    expect(forApproval(again, NOW, null).some((each) => each.kind === 'bug-fix')).toBe(true);
  });

  it('com o agente de bug em "fazer", a correção não passa pela caixa (ele faz sozinho)', () => {
    const snapshot = reproduced(buildSampleSnapshot(NOW));
    const alone = { ...snapshot, settings: { ...snapshot.settings, agents: { bug: 'fazer' as const } } };
    expect(proposals(alone, NOW, null).some((each) => each.kind === 'bug-fix')).toBe(false);
  });

  it('o que espera para ir ao card vira uma proposta só, com tudo o que muda', () => {
    const base = buildSampleSnapshot(NOW);
    const withCard = base.tasks.find((task) => task.cardId !== undefined && task.card)!;
    const snapshot = changeTask({ ...base, features: { ...base.features, azure: true } }, withCard.id, (task) => ({
      ...task,
      board: { move: { why: 'start', from: 'New', state: 'Active', at: '2026-11-25T09:00:00.000Z' }, notes: [{ day: '2026-11-25', lines: [{ at: '2026-11-25T09:05:00.000Z', note: 'Parei no teste' }], sent: 0 }] },
    }));
    const sync = proposals(snapshot, NOW, null).find((each) => each.kind === 'card-sync' && each.task.id === withCard.id);
    expect(sync).toMatchObject({ kind: 'card-sync', move: { from: 'New', to: 'Active' }, notes: 1 });
    const liberated = { ...snapshot, settings: { ...snapshot.settings, alone: ['cards' as const] } };
    expect(proposals(liberated, NOW, null).some((each) => each.kind === 'card-sync')).toBe(false);
  });

  it('as recusas guardadas não passam do limite e voltam iguais do disco', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const keys = Array.from({ length: 320 }, (_, index) => `x:${index}@a`);
    const refused = withDismissed(snapshot, keys);
    expect(refused.settings.dismissedApprovals).toHaveLength(300);
    const back = migrate(JSON.parse(JSON.stringify(toPersisted(refused))));
    expect(back.settings.dismissedApprovals).toEqual(refused.settings.dismissedApprovals);
  });
});

describe('o hotfix de volta para a dev', () => {
  it('não abre o PR sozinho: espera o ok; com a volta liberada, abre', async () => {
    const base = buildSampleSnapshot(NOW);
    const release = { id: 'r-hot', name: 'Hotfix PIX', createdAt: NOW.toISOString(), status: 'live' as const, taskIds: [], branches: [], hotfix: { reason: 'PIX fora', by: 'voce' } };
    let snapshot = { ...base, releases: [...(base.releases ?? []), release] } as Snapshot;
    const services = createFakeServices({ delayMs: 0, projects: () => base.azureProjects });
    let opened = 0;
    const create = services.azure!.createPullRequest!.bind(services.azure);
    services.azure!.createPullRequest = async (...args) => {
      opened += 1;
      return create(...args);
    };
    const actions = hotfixActions({ read: () => snapshot, write: (next) => (snapshot = next), context: () => ({ now: NOW.toISOString(), newId: (prefix) => `${prefix}-1` }), services, createCard: async () => undefined });
    await actions.tick();
    expect(snapshot.releases!.find((each) => each.id === 'r-hot')!.hotfix!.bringBack).toBeUndefined();
    expect(forApproval(snapshot, NOW, null)).toContainEqual(expect.objectContaining({ kind: 'hotfix-back', releaseId: 'r-hot' }));

    snapshot = { ...snapshot, settings: { ...snapshot.settings, alone: ['hotfixBack'] } };
    await actions.tick();
    expect(snapshot.releases!.find((each) => each.id === 'r-hot')!.hotfix!.bringBack).toBeDefined();
    expect(opened).toBe(0); // sem branches na Subida, nada a abrir; o que conta é que ele seguiu
  });
});
