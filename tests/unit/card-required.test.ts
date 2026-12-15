import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { createEngine } from '@shared/application/engine';
import { createMemoryStore } from '@shared/application/memory-store';
import { toPersisted } from '@shared/application/persisted';
import { ConnectError } from '@shared/application/ports';
import type { AzureCard, AzureService } from '@shared/application/ports';
import { cardBack, cardRequired, cardTextOf, removeTask, requestCardText, tasksWithoutCard, withoutCard } from '@shared/domain/tasks/card-required';
import { applyCards } from '@shared/domain/tasks/cards-state';
import { forApproval } from '@shared/domain/control/room';
import { noticeStateOf } from '@shared/domain/tasks/notice';
import type { Snapshot } from '@shared/domain/snapshot';
import type { Task } from '@shared/domain/model';

/**
 * "Tarefa sempre no Azure" e "Excluir tarefa" (15/12): com o Azure ligado, uma
 * tarefa nasce como card; a que ficou só no Maestro aparece para criar o card
 * ou excluir; e excluir tira do Maestro, com ou sem o card no Azure.
 */

const NOW = new Date(2026, 11, 15, 17, 0);
const context = { now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-novo` };

const local = (snapshot: Snapshot, extra: Partial<Task> = {}): Task => {
  const base = snapshot.tasks.find((task) => task.cardId !== undefined)!;
  const { cardId: _c, card: _card, cardCreation: _creation, ...rest } = base;
  return { ...rest, id: 't-local', title: 'Trocar o texto do botão', summary: 'O botão diz "Enviar" e devia dizer "Pagar".', acceptance: ['O botão diz Pagar.'], stage: 'todo', ...extra };
};

describe('quando a tarefa precisa nascer como card', () => {
  const sample = buildSampleSnapshot(NOW);

  it('com o Azure podendo criar cards; sem ele, a tarefa fica no Maestro', () => {
    expect(cardRequired(sample)).toBe(true);
    expect(cardRequired({ features: { ...sample.features, cardsCreate: false } })).toBe(false);
  });

  it('acha as tarefas abertas sem card, e só quando o Azure pode criar', () => {
    const snapshot = { ...sample, tasks: [...sample.tasks, local(sample)] };
    expect(tasksWithoutCard(snapshot).map((task) => task.id)).toContain('t-local');
    expect(tasksWithoutCard({ ...snapshot, features: { ...snapshot.features, cardsCreate: false } })).toEqual([]);
    // Uma concluída, ou com o card sendo criado agora, não conta.
    expect(withoutCard(local(sample, { stage: 'done' }))).toBe(false);
    expect(withoutCard(local(sample, { cardCreation: { startedAt: context.now, project: 'X', title: 'Y' } }))).toBe(false);
  });

  it('o rascunho do card leva o que a tarefa (ou o pedido) diz, e quem pediu', () => {
    expect(cardTextOf({ title: 'Trocar o botão', summary: 'Diz Enviar.', acceptance: ['Diz Pagar.', ' '], requestedBy: 'Carla' })).toBe(
      'Trocar o botão\nDiz Enviar.\nCritérios: Diz Pagar.\nPedido por Carla.',
    );
    expect(requestCardText({ text: ' Precisa de um filtro por data ', from: 'Ana' })).toBe('Precisa de um filtro por data\nPedido por Ana.');
    expect(requestCardText({ text: 'Sem autor' })).toBe('Sem autor');
  });

  it('a tarefa sem card espera na caixa "Para aprovar", para abrir o rascunho do card', () => {
    const snapshot = { ...sample, tasks: [...sample.tasks, local(sample)] };
    const items = forApproval(snapshot, NOW, null).filter((item) => item.kind === 'task-card');
    expect(items.map((item) => (item.kind === 'task-card' ? item.task.id : ''))).toContain('t-local');
    expect(forApproval({ ...snapshot, features: { ...snapshot.features, cardsCreate: false } }, NOW, null).some((item) => item.kind === 'task-card')).toBe(false);
  });

  it('o aviso do canto oferece "Criar card no Azure" no lugar de "Virar tarefa"', () => {
    const snapshot: Snapshot = { ...sample, inbox: [{ id: 'in-1', text: 'Precisa de filtro', source: 'other', receivedAt: context.now }, ...sample.inbox] };
    expect(noticeStateOf(snapshot, 'in-1')).toMatchObject({ stage: 'saved', asCard: true });
    expect(noticeStateOf({ ...snapshot, features: { ...snapshot.features, cardsCreate: false } }, 'in-1')?.asCard).toBeUndefined();
  });
});

describe('excluir uma tarefa', () => {
  const sample = buildSampleSnapshot(NOW);

  it('sem card: sai do Maestro com as pendências dela e o "fazendo agora"', () => {
    const task = local(sample);
    const snapshot: Snapshot = {
      ...sample,
      tasks: [...sample.tasks, task],
      pending: [...sample.pending, { id: 'p-1', taskId: task.id, text: 'Ver com a Carla', source: 'other', createdAt: context.now }] as Snapshot['pending'],
      focus: { taskId: task.id, since: context.now } as Snapshot['focus'],
    };
    const after = removeTask(snapshot, task.id, 'maestro');
    expect(after.tasks.some((each) => each.id === task.id)).toBe(false);
    expect(after.pending.some((item) => item.taskId === task.id)).toBe(false);
    expect(after.focus).toBeUndefined();
    expect(after.settings.removedCards).toBeUndefined();
  });

  it('só do Maestro, com card: o card fica lembrado e a leitura dos cards não o traz de volta', () => {
    const task = sample.tasks.find((each) => each.cardId !== undefined && each.stage !== 'done')!;
    const after = removeTask(sample, task.id, 'maestro');
    expect(after.settings.removedCards).toEqual([task.cardId]);
    const card: AzureCard = {
      id: task.cardId!,
      rev: 99,
      project: 'Gestão de Demandas',
      area: 'Gestão de Demandas\\Pagamentos',
      type: 'User Story',
      title: task.title,
      description: '',
      acceptance: '',
      state: 'New',
      category: 'proposed',
      url: `https://dev.azure.com/empresa/x/_workitems/edit/${task.cardId}`,
      changedAt: context.now,
    };
    expect(applyCards(after, [card], context, { quiet: true }).snapshot.tasks.some((each) => each.cardId === task.cardId)).toBe(false);
    // Ligado de novo à mão: volta a ser lido.
    expect(cardBack(after, task.cardId!).settings.removedCards).toEqual([]);
  });

  it('também no Azure: não fica lembrado (o card foi para a Lixeira)', () => {
    const task = sample.tasks.find((each) => each.cardId !== undefined)!;
    expect(removeTask(sample, task.id, 'azure').settings.removedCards).toBeUndefined();
  });
});

/* ----------------------------------------------- pelo app, com o Azure de mentira */

async function engineWith(azure: (fakes: AzureService) => Partial<AzureService>) {
  const sample = buildSampleSnapshot(NOW);
  const state = toPersisted({ ...sample, tasks: [...sample.tasks, local(sample)] }, NOW);
  const fakes = createFakeServices({ delayMs: 0, projects: () => sample.azureProjects });
  let sequence = 0;
  return createEngine({
    store: createMemoryStore(state),
    now: () => NOW,
    newId: (prefix) => `${prefix}-${++sequence}`,
    services: { ...fakes, azure: { ...fakes.azure!, ...azure(fakes.azure!) } },
  });
}

describe('excluir pelo app', () => {
  it('"também no Azure" manda o card para a Lixeira (DELETE sem destruir) e tira a tarefa', async () => {
    const deleted: Array<[string, number]> = [];
    const engine = await engineWith(() => ({
      async deleteCard(_org, project, id) {
        deleted.push([project, id]);
      },
    }));
    const task = engine.getSnapshot().tasks.find((each) => each.cardId !== undefined && each.card)!;
    await engine.deleteTask(task.id, 'azure');
    expect(deleted).toEqual([[decodeURIComponent(/dev\.azure\.com\/[^/]+\/([^/]+)\//.exec(task.card!.url)![1]!), task.cardId]]);
    expect(engine.getSnapshot().tasks.some((each) => each.id === task.id)).toBe(false);
  });

  it('"só do Maestro" não chama o Azure', async () => {
    let calls = 0;
    const engine = await engineWith(() => ({
      async deleteCard() {
        calls += 1;
      },
    }));
    const task = engine.getSnapshot().tasks.find((each) => each.cardId !== undefined && each.card)!;
    await engine.deleteTask(task.id, 'maestro');
    expect(calls).toBe(0);
    expect(engine.getSnapshot().settings.removedCards).toContain(task.cardId);
  });

  it('um card que já não está no Azure (404) não impede; sem permissão, a tarefa fica e o porquê aparece', async () => {
    const gone = await engineWith(() => ({
      async deleteCard() {
        throw new ConnectError('no-access', '404 TF401232: Work item does not exist');
      },
    }));
    const first = gone.getSnapshot().tasks.find((each) => each.cardId !== undefined && each.card)!;
    await gone.deleteTask(first.id, 'azure');
    expect(gone.getSnapshot().tasks.some((each) => each.id === first.id)).toBe(false);

    const refused = await engineWith(() => ({
      async deleteCard() {
        throw new ConnectError('no-access', '403 TF237111: sem permissão');
      },
    }));
    const second = refused.getSnapshot().tasks.find((each) => each.cardId !== undefined && each.card)!;
    await expect(refused.deleteTask(second.id, 'azure')).rejects.toThrow(/Excluir e restaurar/);
    expect(refused.getSnapshot().tasks.some((each) => each.id === second.id)).toBe(true);
  });

  it('a tarefa só do Maestro sai sem chamar o Azure', async () => {
    let calls = 0;
    const engine = await engineWith(() => ({
      async deleteCard() {
        calls += 1;
      },
    }));
    await engine.deleteTask('t-local', 'azure');
    expect(calls).toBe(0);
    expect(engine.getSnapshot().tasks.some((each) => each.id === 't-local')).toBe(false);
  });
});
