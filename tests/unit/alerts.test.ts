import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { inboxActions } from '@shared/application/control/inbox';
import type { Services } from '@shared/application/ports';
import {
  addAlerts,
  alertSections,
  markAlertUnread,
  markAlertsRead,
  muteAlertGroup,
  roomAlerts,
  seedAlerts,
  unreadAlerts,
  withRoomAlerts,
} from '@shared/domain/control/alerts';
import type { AlertDraft } from '@shared/domain/control/alerts';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const NOW = new Date(2026, 11, 10, 15, 0);

let sequence = 0;
const context = (now = NOW) => ({ now: now.toISOString(), newId: (prefix: string) => `${prefix}-${++sequence}` });

/** O exemplo, com a caixa vazia: cada teste diz o que entra nela. */
const empty = (): Snapshot => ({ ...buildSampleSnapshot(NOW), alerts: [], settings: { ...buildSampleSnapshot(NOW).settings, mutedAlerts: [] } });

const health: AlertDraft = { key: 'health:rel-1@x', group: 'health', title: 'Produção com problema', body: 'Depois da Subida: 14 erros.', tone: 'danger', system: true };
const day: AlertDraft = { key: 'costs:2026-12-10', group: 'costs', title: 'Gasto da IA perto do limite', body: 'Já foi 80% do orçamento do mês.', tone: 'info', system: true };

describe('a caixa de avisos', () => {
  it('guarda um aviso uma vez só, pela chave, e conta como não lido', () => {
    const once = addAlerts(empty(), [health], context());
    const twice = addAlerts(once, [health], context());
    expect(twice.alerts).toHaveLength(1);
    expect(unreadAlerts(twice)).toHaveLength(1);
    expect(twice.alerts![0]).toMatchObject({ group: 'health', system: true, at: NOW.toISOString() });
  });

  it('marca como lido um, ou todos, e volta para não lido', () => {
    const both = addAlerts(empty(), [health, day], context());
    const one = markAlertsRead(both, [both.alerts![0]!.id], NOW.toISOString());
    expect(unreadAlerts(one)).toHaveLength(1);
    const all = markAlertsRead(one, 'all', NOW.toISOString());
    expect(unreadAlerts(all)).toHaveLength(0);
    const back = markAlertUnread(all, all.alerts![1]!.id);
    expect(unreadAlerts(back).map((alert) => alert.id)).toEqual([all.alerts![1]!.id]);
  });

  it('um grupo silenciado guarda os avisos já como vistos e não conta no sino', () => {
    const muted = muteAlertGroup(addAlerts(empty(), [day], context()), 'costs', true, NOW.toISOString());
    // O que o grupo tinha de novo passa a visto.
    expect(unreadAlerts(muted)).toHaveLength(0);
    // O que chega depois também entra visto.
    const later = addAlerts(muted, [{ ...day, key: 'costs:2026-12-11' }], context());
    expect(later.alerts).toHaveLength(2);
    expect(later.alerts!.every((alert) => alert.readAt)).toBe(true);
    expect(alertSections(later)[0]).toMatchObject({ group: 'costs', muted: true, unread: 0 });
    // Voltar a avisar não muda o que já estava.
    const unmuted = muteAlertGroup(later, 'costs', false, NOW.toISOString());
    expect(unmuted.settings.mutedAlerts).toEqual([]);
  });

  it('separa por grupo, na ordem de importância, e filtra só os não lidos', () => {
    const snapshot = addAlerts(empty(), [day, health], context());
    expect(alertSections(snapshot).map((section) => section.group)).toEqual(['health', 'costs']);
    const read = markAlertsRead(snapshot, [snapshot.alerts!.find((alert) => alert.group === 'costs')!.id], NOW.toISOString());
    expect(alertSections(read, 'unread').map((section) => section.group)).toEqual(['health']);
  });

  it('esquece o que tem mais de 30 dias', () => {
    const old = addAlerts(empty(), [{ ...health, at: new Date(2026, 9, 1).toISOString() }], context());
    const later = addAlerts(old, [day], context());
    expect(later.alerts!.map((alert) => alert.group)).toEqual(['costs']);
  });
});

describe('os alertas do Dashboard na caixa', () => {
  it('cada alerta do Dashboard vira um aviso com o mesmo texto e para onde levar', () => {
    const drafts = roomAlerts(buildSampleSnapshot(NOW), NOW);
    expect(drafts.length).toBeGreaterThan(3);
    expect(new Set(drafts.map((draft) => draft.key)).size).toBe(drafts.length);
    const failed = drafts.find((draft) => draft.key.startsWith('pipeline-failed:'));
    expect(failed).toMatchObject({ group: 'pipelines', tone: 'danger', target: { kind: 'run' } });
    expect(drafts.some((draft) => draft.group === 'reviews' && draft.target?.kind === 'review')).toBe(true);
  });

  it('começa com o que o Dashboard já mostra, visto; só o que aparece depois é novo', () => {
    const start = seedAlerts({ ...buildSampleSnapshot(NOW), alerts: undefined }, context());
    expect(start.alerts!.length).toBeGreaterThan(0);
    expect(unreadAlerts(start)).toHaveLength(0);

    // Uma pipeline quebra: o aviso dela entra, não lido.
    const run = start.runs.find((candidate) => candidate.status === 'running')!;
    const broke = { ...start, runs: start.runs.map((candidate) => (candidate.id === run.id ? { ...candidate, status: 'failed' as const } : candidate)) };
    const after = withRoomAlerts(start, broke, context());
    expect(unreadAlerts(after).map((alert) => alert.key)).toEqual([`pipeline-failed:${run.id}`]);
    // A mesma mudança vista de novo não repete o aviso.
    expect(withRoomAlerts(after, { ...after, runs: [...after.runs] }, context()).alerts).toHaveLength(after.alerts!.length);
  });

  it('sem a caixa ainda, nada é guardado: o motor a começa primeiro', () => {
    const before = { ...buildSampleSnapshot(NOW), alerts: undefined };
    expect(withRoomAlerts(before, { ...before, runs: [] }, context()).alerts).toBeUndefined();
  });
});

describe('o aviso do Windows passa pela caixa', () => {
  const host = (start: Snapshot) => {
    let snapshot = start;
    const actions = inboxActions({ read: () => snapshot, write: (next) => (snapshot = next), context: () => context(), services: createFakeServices({ delayMs: 0, projects: () => [] }) as Services });
    return { actions, get: () => snapshot };
  };

  it('é guardado e aparece no Windows; silenciado, fica só na caixa', async () => {
    const box = host(empty());
    expect(box.actions.recordAlert(health)).toBe(true);
    await box.actions.muteAlertGroup('costs', true);
    expect(box.actions.recordAlert(day)).toBe(false);
    expect(box.get().alerts).toHaveLength(2);
    expect(unreadAlerts(box.get()).map((alert) => alert.group)).toEqual(['health']);
  });
});

describe('a caixa no arquivo de dados', () => {
  it('vai e volta igual, com os grupos silenciados', () => {
    const snapshot = muteAlertGroup(addAlerts(empty(), [health, day], context()), 'costs', true, NOW.toISOString());
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(snapshot, NOW)))));
    expect(back.alerts).toEqual(snapshot.alerts);
    expect(back.settings.mutedAlerts).toEqual(['costs']);
  });

  it('um arquivo de antes da caixa abre sem ela, e um aviso estranho fica de fora', () => {
    const persisted = toPersisted(empty(), NOW) as unknown as Record<string, unknown>;
    const { alerts: _gone, ...before } = persisted;
    expect(toSnapshot(migrate(before)).alerts).toBeUndefined();
    const odd = toSnapshot(migrate({ ...before, alerts: [{ id: 'x', key: 'k', group: 'nada', at: NOW.toISOString(), title: 'a', body: 'b' }], settings: { ...(before['settings'] as object), mutedAlerts: ['costs', 'nada'] } }));
    expect(odd.alerts).toEqual([]);
    expect(odd.settings.mutedAlerts).toEqual(['costs']);
  });
});
