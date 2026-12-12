import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Task } from '@shared/domain/model';
import { emptyState, migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { ALL_FEATURES } from '@shared/domain/connections/features';
import {
  arrivedDuring,
  countByKind,
  dismissFocusSummary,
  endFocusMode,
  focusArrivals,
  focusCalendar,
  focusMinutesLeft,
  focusModeOn,
  focusModeOver,
  startFocusMode,
} from '@shared/domain/control/focus-mode';
import { followUpActions } from '@shared/application/tasks/follow-up';
import type { Services } from '@shared/application/ports';
import { ConnectError } from '@shared/application/ports';

/**
 * O modo foco: o bloco começa e acaba (na hora ou antes), o calendário ganha o
 * bloco quando dá, e no fim aparece tudo o que chegou nesse tempo.
 */

const at = (hour: number, minute = 0): Date => new Date(2026, 11, 10, hour, minute);
const iso = (hour: number, minute = 0): string => at(hour, minute).toISOString();

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: `Tarefa ${id}`,
    summary: '',
    acceptance: [],
    priority: 2,
    stage: 'doing',
    lastActivityAt: iso(8),
    repositories: [],
    review: { status: 'none' },
    promotions: { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } },
    clientValidation: 'not-sent',
    documents: [],
    history: [],
    ...extra,
  };
}

function picture(extra: Partial<Snapshot> = {}): Snapshot {
  return { ...toSnapshot(emptyState()), features: ALL_FEATURES, ...extra };
}

describe('o bloco de foco', () => {
  it('vale por uma hora, com a tarefa atual, e acaba sozinho na hora', () => {
    const snapshot = startFocusMode(picture({ tasks: [task('a')], focus: { taskId: 'a', since: iso(9), how: 'click' } }), 60, at(14));
    expect(snapshot.focusMode).toEqual({ startedAt: iso(14), until: iso(15), taskId: 'a' });
    expect(focusModeOn(snapshot, at(14, 30))).toBe(true);
    expect(focusMinutesLeft(snapshot, at(14, 30))).toBe(30);
    expect(focusModeOver(snapshot, at(15))).toBe(true);
    // Encerrado depois da hora: termina na hora marcada.
    expect(endFocusMode(snapshot, at(15, 10)).focusMode?.endedAt).toBe(iso(15));
  });

  it('"Terminar foco" antes da hora termina agora; "Visto" tira o resumo', () => {
    const ended = endFocusMode(startFocusMode(picture(), 60, at(14)), at(14, 20));
    expect(ended.focusMode?.endedAt).toBe(iso(14, 20));
    expect(focusModeOn(ended, at(14, 25))).toBe(false);
    expect(dismissFocusSummary(ended).focusMode).toBeUndefined();
    // Um bloco que ainda vale não some com "Visto".
    expect(dismissFocusSummary(startFocusMode(picture(), 60, at(14))).focusMode).toBeDefined();
  });

  it('a duração fica entre 5 minutos e 4 horas', () => {
    expect(startFocusMode(picture(), 1, at(14)).focusMode?.until).toBe(iso(14, 5));
    expect(startFocusMode(picture(), 600, at(10)).focusMode?.until).toBe(iso(14));
  });

  it('o bloco no calendário (ou por que não deu) fica guardado no arquivo', () => {
    const snapshot = focusCalendar(startFocusMode(picture(), 60, at(14)), { eventId: 'ev-1' });
    expect(migrate(JSON.parse(JSON.stringify(toPersisted(snapshot, at(14))))).focusMode).toEqual(snapshot.focusMode);
  });
});

describe('o que chegou durante o foco', () => {
  it('pedidos, pendências, cards, comentários, cards que andaram, PRs e pipelines quebradas, só de dentro do bloco', () => {
    const snapshot = picture({
      inbox: [
        { id: 'in-1', text: 'Pode ajustar o filtro?', from: 'Marina', source: 'teams', receivedAt: iso(14, 10) },
        { id: 'in-0', text: 'Antes do foco', source: 'other', receivedAt: iso(13, 50) },
      ],
      pending: [{ id: 'p-1', taskId: 'a', text: 'Trocar o texto do botão', source: 'teams', createdAt: iso(14, 20) }],
      tasks: [
        task('a', { cardChange: { since: iso(14, 5), at: iso(14, 5), before: { title: 'x', summary: '', acceptance: [], priority: 2 } } }),
        task('b', {
          card: { url: 'u', state: 'New', category: 'proposed', type: 'Bug', arrivedAt: iso(14, 30) },
          cardMessages: { checkedAt: iso(14, 40), items: [{ id: 1, by: 'QA', at: iso(14, 35), text: 'x', kind: 'question', summary: 'Pergunta do QA', status: 'new' }] },
        }),
        task('c', {
          waitingOn: { who: 'Paula', since: iso(9), card: { id: 7310, project: 'P', type: 'US', title: 't', url: 'u', state: 'Resolved', category: 'resolved', checkedAt: iso(14, 45), moved: { from: 'Active', to: 'Resolved', at: iso(14, 45) } } },
        }),
      ],
      runs: [
        { id: 'r-1', pipelineId: 'api', branch: 'develop', upToStageId: 's', startedAt: iso(14, 50), startedBy: 'x', status: 'failed', stages: {} },
        { id: 'r-2', pipelineId: 'api', branch: 'develop', upToStageId: 's', startedAt: iso(14, 51), startedBy: 'x', status: 'succeeded', stages: {} },
      ],
      reviewRequests: [
        { id: 'web#1', pullRequestId: 1, repository: 'web', project: 'P', title: 'Novo botão', author: 'Ana', createdAt: iso(14, 55), url: 'u', source: 'f', target: 'develop', vote: 'none' },
      ],
    });
    const arrived = arrivedDuring(snapshot, iso(14), iso(15));
    expect(arrived.map((each) => each.kind)).toEqual(['request', 'pending', 'card', 'card-change', 'card-message', 'waiting-card', 'review', 'pipeline']);
    expect(arrived[0]).toMatchObject({ title: 'Pode ajustar o filtro?', from: 'Marina', target: { kind: 'inbox', inboxId: 'in-1' } });
    expect(arrived.find((each) => each.kind === 'waiting-card')?.detail).toBe('#7310: Active → Resolved');
    expect(countByKind(arrived)).toEqual(expect.arrayContaining([{ kind: 'request', count: 1 }, { kind: 'pipeline', count: 1 }]));
    // Durante o bloco, conta até agora; depois, até o fim dele.
    const focusing = startFocusMode(snapshot, 60, at(14));
    expect(focusArrivals(focusing, at(14, 15)).map((each) => each.kind)).toEqual(['request', 'card-change']);
    expect(focusArrivals(picture(), at(14))).toEqual([]);
  });
});

describe('o calendário no foco', () => {
  const linked = (snapshot: Snapshot): Snapshot => ({
    ...snapshot,
    connections: snapshot.connections.map((connection) => (connection.id === 'calendar' ? { ...connection, status: 'connected' as const } : connection)),
  });

  function host(calendar: Partial<NonNullable<Services['calendar']>>, start: Snapshot) {
    let snapshot = start;
    let clock = at(14);
    const actions = followUpActions({ read: () => snapshot, write: (next) => (snapshot = next), context: () => ({ now: clock.toISOString(), newId: (p) => `${p}-1` }), services: { calendar: calendar as Services['calendar'] } });
    return { actions, read: () => snapshot, tick: (next: Date) => (clock = next) };
  }

  it('marca o bloco quando dá, e o encurta quando o foco termina antes', async () => {
    const ends: Array<{ id: string; end: string }> = [];
    const { actions, read, tick } = host(
      { blockTime: async () => ({ id: 'ev-1' }), endBlock: async ({ id, end }) => void ends.push({ id, end }) },
      linked(picture()),
    );
    await actions.startFocusMode(60);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(read().focusMode?.calendar).toEqual({ eventId: 'ev-1' });
    tick(at(14, 20));
    await actions.endFocusMode();
    expect(ends).toEqual([{ id: 'ev-1', end: iso(14, 20) }]);
  });

  it('sem a permissão de escrever no calendário, diz o que pedir à TI; o foco vale mesmo assim', async () => {
    const { actions, read } = host({ blockTime: async () => Promise.reject(new ConnectError('m365-no-calendar', '403')) }, linked(picture()));
    await actions.startFocusMode();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(read().focusMode?.calendar?.problem).toMatch(/Calendars\.ReadWrite/);
    expect(focusModeOn(read(), at(14, 1))).toBe(true);
  });

  it('sem calendário conectado, nem tenta', async () => {
    let asked = false;
    const { actions, read } = host({ blockTime: async () => ((asked = true), { id: 'x' }) }, picture());
    await actions.startFocusMode();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(asked).toBe(false);
    expect(read().focusMode?.calendar).toBeUndefined();
  });
});
