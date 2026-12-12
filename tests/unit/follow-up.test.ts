import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { InboxItem, Task, WatchedCard } from '@shared/domain/model';
import { emptyState, migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { ALL_FEATURES } from '@shared/domain/connections/features';
import {
  addWorkingDays,
  cardsToWatch,
  clearWaitingOn,
  dueToWarn,
  followUps,
  guessDue,
  headsUpFor,
  markDueWarned,
  nudgeCopied,
  nudgeFor,
  seenWaitingMove,
  setWaitingOn,
  watchedCardFailed,
  watchedCardRead,
  withDue,
} from '@shared/domain/tasks/follow-up';
import { convertInboxItem } from '@shared/domain/tasks/transitions';
import { editTask } from '@shared/domain/tasks/auto-state';
import { cardNumberOf, followUpActions } from '@shared/application/tasks/follow-up';
import type { Services } from '@shared/application/ports';
import { ConnectError } from '@shared/application/ports';

/**
 * Parado e prazos: o prazo que o Maestro dá a um pedido sem prazo, o aviso de
 * prazo perto uma vez por dia, a tarefa travada esperando alguém (e o card de
 * outro time que andou), o texto da cobrança e a lista da Sala.
 */

/** Quinta-feira, 10 de dezembro de 2026. */
const at = (hour: number, minute = 0, day = 10): Date => new Date(2026, 11, day, hour, minute);
let sequence = 0;
const context = (now: Date) => ({ now: now.toISOString(), newId: (prefix: string) => `${prefix}-${++sequence}` });

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: `Tarefa ${id}`,
    summary: '',
    acceptance: [],
    priority: 2,
    stage: 'doing',
    lastActivityAt: at(8).toISOString(),
    repositories: [],
    review: { status: 'none' },
    promotions: { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } },
    clientValidation: 'not-sent',
    documents: [],
    history: [],
    ...extra,
  };
}

function picture(tasks: Task[], extra: Partial<Snapshot> = {}): Snapshot {
  return { ...toSnapshot(emptyState()), features: ALL_FEATURES, tasks, ...extra };
}

const card = (extra: Partial<WatchedCard> = {}): WatchedCard => ({
  id: 7310,
  project: 'Approver Core',
  type: 'User Story',
  title: 'Endpoint de aprovação em lote',
  url: 'https://dev.azure.com/empresa/Approver%20Core/_workitems/edit/7310',
  state: 'Active',
  category: 'in-progress',
  assignedTo: 'Paula Ribeiro',
  checkedAt: at(9).toISOString(),
  ...extra,
});

describe('o prazo de um pedido', () => {
  it('conta só dias úteis', () => {
    // Quinta + 2 dias úteis = segunda.
    expect(addWorkingDays(at(10), 2).getDate()).toBe(14);
    expect(addWorkingDays(at(10, 0, 11), 1).getDay()).toBe(1);
  });

  it('é dado pelo tamanho quando o pedido não diz: rápido 2 dias úteis, demorado 10, sem tamanho 5', () => {
    expect(guessDue('quick', at(10))).toBe('2026-12-14');
    expect(guessDue('long', at(10))).toBe('2026-12-24');
    expect(guessDue(undefined, at(10))).toBe('2026-12-17');
    expect(withDue({ title: 'x', summary: '', acceptance: [], effort: 'quick' }, at(10))).toMatchObject({ dueOn: '2026-12-14', dueGuessed: true });
    // O que o pedido disse fica.
    expect(withDue({ title: 'x', summary: '', acceptance: [], dueOn: '2026-12-11' }, at(10))).toEqual({ title: 'x', summary: '', acceptance: [], dueOn: '2026-12-11' });
  });

  it('um pedido do Teams vira tarefa sempre com prazo; um de outro lugar, não', () => {
    const request = (source: InboxItem['source']): InboxItem => ({ id: `in-${source}`, text: 'Ajustar o relatório', from: 'Marina', source, receivedAt: at(9).toISOString() });
    const teams = convertInboxItem(picture([], { inbox: [request('teams')] }), 'in-teams', { title: 'Relatório', summary: '', acceptance: [], effort: 'long' }, context(at(10))).result;
    expect(teams).toMatchObject({ dueOn: '2026-12-24', dueGuessed: true });
    const other = convertInboxItem(picture([], { inbox: [request('other')] }), 'in-other', { title: 'Relatório', summary: '', acceptance: [] }, context(at(10))).result;
    expect(other.dueOn).toBeUndefined();
  });

  it('mudado pela pessoa, deixa de ser sugerido e pode avisar de novo', () => {
    const snapshot = picture([task('a', { dueOn: '2026-12-11', dueGuessed: true, dueWarnedOn: '2026-12-10' })]);
    const edited = editTask(snapshot, 'a', { dueOn: '2026-12-15' }, context(at(10))).tasks[0]!;
    expect(edited.dueGuessed).toBeUndefined();
    expect(edited.dueWarnedOn).toBeUndefined();
  });
});

describe('o aviso de prazo perto', () => {
  it('sai para o que vence hoje, amanhã ou já passou, uma vez por dia', () => {
    const snapshot = picture([
      task('hoje', { dueOn: '2026-12-10' }),
      task('amanha', { dueOn: '2026-12-11' }),
      task('passou', { dueOn: '2026-12-08' }),
      task('depois', { dueOn: '2026-12-14' }),
      task('pronta', { dueOn: '2026-12-10', stage: 'done' }),
    ]);
    expect(dueToWarn(snapshot, at(10)).map((each) => each.id)).toEqual(['hoje', 'amanha', 'passou']);
    const warned = markDueWarned(snapshot, ['hoje', 'amanha', 'passou'], at(10));
    expect(dueToWarn(warned, at(16))).toEqual([]);
    // No dia seguinte, avisa de novo.
    expect(dueToWarn(warned, at(9, 0, 11)).map((each) => each.id)).toEqual(['hoje', 'amanha', 'passou']);
  });
});

describe('esperando alguém', () => {
  it('marca quem, o que e desde quando, e destrava', () => {
    const snapshot = setWaitingOn(picture([task('a')]), 'a', { who: ' Rafael ', what: 'liberar a fila' }, context(at(10)));
    expect(snapshot.tasks[0]!.waitingOn).toEqual({ who: 'Rafael', what: 'liberar a fila', since: at(10).toISOString() });
    expect(snapshot.tasks[0]!.history[0]!.text).toBe('Esperando Rafael.');
    const nudged = nudgeCopied(snapshot, 'a', context(at(11)));
    expect(nudged.tasks[0]!.waitingOn?.nudgedAt).toBe(at(11).toISOString());
    const free = clearWaitingOn(nudged, 'a', context(at(12)));
    expect(free.tasks[0]!.waitingOn).toBeUndefined();
    expect(free.tasks[0]!.history[0]!.text).toBe('Não espera mais Rafael.');
  });

  it('sem nome nem card, recusa', () => {
    expect(() => setWaitingOn(picture([task('a')]), 'a', { who: '  ' }, context(at(10)))).toThrow();
  });

  it('o card vigiado: andou, fica anotado até "Entendi"; voltar ao mesmo estado apaga', () => {
    let snapshot = setWaitingOn(picture([task('a')]), 'a', { who: 'Paula', card: card() }, context(at(10)));
    snapshot = watchedCardRead(snapshot, 'a', { title: 'Endpoint', state: 'Resolved', category: 'resolved', assignedTo: 'Paula Ribeiro' }, context(at(11)));
    expect(snapshot.tasks[0]!.waitingOn?.card).toMatchObject({ state: 'Resolved', category: 'resolved', moved: { from: 'Active', to: 'Resolved' } });
    expect(snapshot.tasks[0]!.history[0]!.text).toBe('O card #7310 andou: Active → Resolved.');
    // Andou de novo antes de a pessoa ver: conta de onde ela viu até agora.
    snapshot = watchedCardRead(snapshot, 'a', { title: 'Endpoint', state: 'Closed', category: 'completed' }, context(at(12)));
    expect(snapshot.tasks[0]!.waitingOn?.card?.moved).toMatchObject({ from: 'Active', to: 'Closed' });
    snapshot = seenWaitingMove(snapshot, 'a');
    expect(snapshot.tasks[0]!.waitingOn?.card?.moved).toBeUndefined();
    // Sem mudança de estado, só a hora da leitura muda.
    const same = watchedCardRead(snapshot, 'a', { title: 'Endpoint', state: 'Closed', category: 'completed' }, context(at(13)));
    expect(same.tasks[0]!.waitingOn?.card?.moved).toBeUndefined();
    expect(same.tasks[0]!.history.length).toBe(snapshot.tasks[0]!.history.length);
  });

  it('um card que foi e voltou entre as leituras não conta como andar', () => {
    let snapshot = setWaitingOn(picture([task('a')]), 'a', { who: 'Paula', card: card() }, context(at(10)));
    snapshot = watchedCardRead(snapshot, 'a', { title: 'x', state: 'Resolved', category: 'resolved' }, context(at(11)));
    snapshot = watchedCardRead(snapshot, 'a', { title: 'x', state: 'Active', category: 'in-progress' }, context(at(12)));
    expect(snapshot.tasks[0]!.waitingOn?.card?.moved).toBeUndefined();
  });

  it('um card é lido de novo a cada 5 minutos, até ficar pronto; uma leitura que falha fica dita', () => {
    const snapshot = setWaitingOn(picture([task('a'), task('b')]), 'a', { who: 'Paula', card: card() }, context(at(10)));
    expect(cardsToWatch(snapshot, at(9, 3)).map((each) => each.id)).toEqual([]);
    expect(cardsToWatch(snapshot, at(9, 5)).map((each) => each.id)).toEqual(['a']);
    const failed = watchedCardFailed(snapshot, 'a', 'sem conexão', context(at(9, 5)));
    expect(failed.tasks[0]!.waitingOn?.card?.problem).toBe('sem conexão');
    const done = setWaitingOn(picture([task('a')]), 'a', { who: 'Paula', card: card({ category: 'completed', state: 'Closed' }) }, context(at(10)));
    expect(cardsToWatch(done, at(12))).toEqual([]);
  });

  it('fica guardado no arquivo e volta igual', () => {
    const snapshot = setWaitingOn(
      picture([task('a', { dueOn: '2026-12-11', dueGuessed: true, dueWarnedOn: '2026-12-10' })]),
      'a',
      { who: 'Paula', what: 'a API', card: card({ moved: { from: 'New', to: 'Active', at: at(9).toISOString() } }) },
      context(at(10)),
    );
    const again = migrate(JSON.parse(JSON.stringify(toPersisted(snapshot, at(10)))));
    expect(again.tasks[0]).toMatchObject({ dueGuessed: true, dueWarnedOn: '2026-12-10', waitingOn: snapshot.tasks[0]!.waitingOn });
  });
});

describe('a cobrança', () => {
  it('diz o que falta, desde quando e o prazo, e muda quando é a segunda vez', () => {
    let snapshot = setWaitingOn(picture([task('a', { cardId: 5120, title: 'Aprovação em lote', dueOn: '2026-12-11' })]), 'a', { who: 'Paula Ribeiro', card: card() }, context(at(9, 0, 7)));
    const first = nudgeFor(snapshot.tasks[0]!, at(10));
    expect(first).toBe(
      'Oi, Paula! Tudo bem? Estou com a tarefa #5120 (Aprovação em lote): ela está esperando o card #7310 (Endpoint de aprovação em lote), que ainda está em Active há 3 dias. O prazo dela é amanhã. Consegue me dizer uma previsão? Se precisar de algo de mim, me avisa. Obrigado!',
    );
    snapshot = nudgeCopied(snapshot, 'a', context(at(10)));
    expect(nudgeFor(snapshot.tasks[0]!, at(10))).toMatch(/^Oi, Paula! Passando de novo sobre a tarefa/);
  });

  it('sem card, usa o que falta; sem nada, pede o retorno', () => {
    const waiting = setWaitingOn(picture([task('a', { title: 'Relatório' })]), 'a', { who: 'Rafael', what: 'liberar a fila em homologação' }, context(at(10)));
    expect(nudgeFor(waiting.tasks[0]!, at(15))).toContain('ela está esperando liberar a fila em homologação.');
    const plain = setWaitingOn(picture([task('a', { title: 'Relatório' })]), 'a', { who: 'Rafael' }, context(at(10)));
    expect(nudgeFor(plain.tasks[0]!, at(15))).toContain('esperando o seu retorno.');
  });

  it('o aviso para quem pediu diz o prazo e em que pé está', () => {
    const late = task('a', { title: 'Relatório', requestedBy: 'Marina Duarte', dueOn: '2026-12-09' });
    expect(headsUpFor(late, at(10))).toBe('Oi, Marina! Uma atualização sobre "Relatório": O prazo era ontem e ainda não terminei. Ela está em andamento. Te aviso assim que andar.');
    expect(headsUpFor(task('b'), at(10))).toBe('');
  });
});

describe('a lista "Parado e prazos"', () => {
  it('junta prazo, espera e parado, o mais urgente primeiro', () => {
    let snapshot = picture([
      task('parada', { lastActivityAt: at(9, 0, 5).toISOString() }),
      task('vence', { dueOn: '2026-12-11', dueGuessed: true, requestedBy: 'Marina' }),
      task('passou', { dueOn: '2026-12-08' }),
      task('espera', { lastActivityAt: at(9, 0, 1).toISOString() }),
      task('andou'),
      task('tranquila', { dueOn: '2026-12-30' }),
    ]);
    snapshot = setWaitingOn(snapshot, 'espera', { who: 'Rafael' }, context(at(9, 0, 8)));
    snapshot = setWaitingOn(snapshot, 'andou', { who: 'Paula', card: card() }, context(at(9)));
    snapshot = watchedCardRead(snapshot, 'andou', { title: 'x', state: 'Resolved', category: 'resolved' }, context(at(9, 30)));
    const list = followUps(snapshot, at(10));
    expect(list.map((item) => item.task.id)).toEqual(['andou', 'passou', 'vence', 'espera', 'parada']);
    expect(list.find((item) => item.task.id === 'vence')).toMatchObject({ reasons: [{ kind: 'due-soon', days: 1, guessed: true }], canHeadsUp: true, canNudge: false });
    expect(list.find((item) => item.task.id === 'espera')?.reasons).toEqual([{ kind: 'waiting', who: 'Rafael', days: 2 }]);
    expect(list.find((item) => item.task.id === 'andou')?.reasons[0]).toEqual({ kind: 'card-moved', cardId: 7310, from: 'Active', to: 'Resolved', done: true });
    // Uma tarefa que espera alguém não conta como parada: ela está travada.
    expect(list.find((item) => item.task.id === 'espera')?.reasons.some((reason) => reason.kind === 'stalled')).toBe(false);
  });
});

describe('o número do card', () => {
  it('aceita o número, #número e o endereço do Azure DevOps', () => {
    expect(cardNumberOf('7310')).toBe(7310);
    expect(cardNumberOf(' #7310 ')).toBe(7310);
    expect(cardNumberOf('https://dev.azure.com/empresa/Approver%20Core/_workitems/edit/7310/')).toBe(7310);
    expect(cardNumberOf('https://dev.azure.com/empresa/Projeto/_boards/board?workitem=88')).toBe(88);
    expect(cardNumberOf('abc')).toBeUndefined();
    expect(cardNumberOf('0')).toBeUndefined();
  });
});

describe('marcar a espera pelo app', () => {
  const connected = (snapshot: Snapshot): Snapshot => ({
    ...snapshot,
    connections: snapshot.connections.map((connection) => (connection.id === 'azure' ? { ...connection, status: 'connected' as const } : connection)),
    variables: snapshot.variables.map((variable) => (variable.name === 'AZURE_DEVOPS_ORG' ? { ...variable, value: 'empresa', source: 'you' as const } : variable)),
  });

  function host(services: Services, start: Snapshot) {
    let snapshot = start;
    const actions = followUpActions({ read: () => snapshot, write: (next) => (snapshot = next), context: () => context(at(10)), services });
    return { actions, read: () => snapshot };
  }

  const azureCard = { id: 7310, rev: 2, project: 'Approver Core', area: '', type: 'User Story', title: 'Endpoint de aprovação em lote', description: '', acceptance: '', state: 'Active', category: 'in-progress' as const, url: 'u', changedAt: '', assignedTo: 'Paula Ribeiro' };

  it('com o número de um card, lê o card e vale com quem ele está', async () => {
    const { actions, read } = host({ azure: { card: async () => azureCard } as unknown as Services['azure'] }, connected(picture([task('a')])));
    await actions.setWaitingOn('a', { card: '7310' });
    expect(read().tasks[0]!.waitingOn).toMatchObject({ who: 'Paula Ribeiro', card: { id: 7310, state: 'Active', project: 'Approver Core' } });
  });

  it('um card que não existe é dito em palavras simples', async () => {
    const { actions } = host({ azure: { card: async () => Promise.reject(new ConnectError('unexpected', '404')) } as unknown as Services['azure'] }, connected(picture([task('a')])));
    await expect(actions.setWaitingOn('a', { card: '99' })).rejects.toThrow('waiting refused: Não deu para ler o card: esse card não existe, ou você não tem acesso a ele.');
  });

  it('sem o Azure conectado, um card não é aceito, mas uma pessoa é', async () => {
    const { actions, read } = host({}, picture([task('a')]));
    await expect(actions.setWaitingOn('a', { card: '7310' })).rejects.toThrow(/Conecte o Azure DevOps/);
    await actions.setWaitingOn('a', { who: 'Rafael' });
    expect(read().tasks[0]!.waitingOn?.who).toBe('Rafael');
  });

  it('a vigia lê os cards na hora e anota o que andou', async () => {
    let state = 'Active';
    const { actions, read } = host({ azure: { card: async () => ({ ...azureCard, state }) } as unknown as Services['azure'] }, connected(picture([task('a')])));
    await actions.setWaitingOn('a', { card: '7310' });
    state = 'Resolved';
    // Lido agora há pouco: ainda não é hora.
    await actions.refreshWaitingCards();
    expect(read().tasks[0]!.waitingOn?.card?.state).toBe('Active');
  });
});
