import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import { inboxActions } from '@shared/application/control/inbox';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import type { Services } from '@shared/application/ports';
import { canUndo, doneByDay, filterDone, recordDone } from '@shared/domain/control/done';
import type { DoneDraft } from '@shared/domain/control/done';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const NOW = new Date(2026, 11, 10, 15, 0);
let sequence = 0;
const context = () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-${++sequence}` });

/** O exemplo, sem nada feito ainda. */
const fresh = (): Snapshot => ({ ...buildSampleSnapshot(NOW), doneForYou: [] });

function host(start: Snapshot, undoTask?: (taskId: string) => Promise<void>) {
  let snapshot = start;
  const services = createFakeServices({ delayMs: 0, projects: () => [] }) as Services;
  const sent = vi.fn();
  const actions = inboxActions({ read: () => snapshot, write: (next) => (snapshot = next), context, services, sendToCards: sent, ...(undoTask ? { undoTask } : {}) });
  const did = (draft: DoneDraft): string => {
    snapshot = recordDone(snapshot, draft, context());
    return snapshot.doneForYou![0]!.id;
  };
  const entry = (id: string) => snapshot.doneForYou!.find((each) => each.id === id)!;
  return { actions, services, sent, did, entry, get: () => snapshot, set: (next: Snapshot) => (snapshot = next) };
}

describe('o que o Maestro fez por você', () => {
  it('guarda o mais novo primeiro, com o título da tarefa da hora', () => {
    const one = recordDone(fresh(), { kind: 'commit', text: 'Fez o commit', taskId: 't-4521' }, context());
    const two = recordDone(one, { kind: 'test-plan', text: 'Escreveu o roteiro' }, context());
    expect(two.doneForYou!.map((entry) => entry.kind)).toEqual(['test-plan', 'commit']);
    expect(two.doneForYou![1]!.taskTitle).toBe('Limite do PIX por horário');
  });

  it('filtra por área, por texto e pelo que ainda dá para desfazer, e junta por dia', () => {
    let snapshot = fresh();
    snapshot = recordDone(snapshot, { kind: 'commit', text: 'Fez o commit "ajusta o PIX"' }, context());
    snapshot = recordDone(snapshot, { kind: 'card-moved', text: 'Moveu o card', taskId: 't-4467', undo: { kind: 'card-move', taskId: 't-4467', from: 'Active', to: 'Em homologação' } }, context());
    const all = snapshot.doneForYou!;
    expect(filterDone(all, { area: 'cards' }, snapshot).map((entry) => entry.kind)).toEqual(['card-moved']);
    expect(filterDone(all, { text: 'pix' }, snapshot).map((entry) => entry.kind)).toEqual(['commit']);
    expect(filterDone(all, { undoable: true }, snapshot).map((entry) => entry.kind)).toEqual(['card-moved']);
    expect(doneByDay(all)).toHaveLength(1);
  });

  it('desfaz um PR aberto: abandona no Azure', async () => {
    const app = host(fresh());
    const abandon = vi.spyOn(app.services.azure!, 'abandonPullRequest');
    const id = app.did({ kind: 'fix-pr', text: 'Abriu o PR', undo: { kind: 'abandon-pr', project: 'Pagamentos', repository: 'portal-api', pullRequestId: 318 } });
    await app.actions.undoDone(id);
    expect(abandon).toHaveBeenCalledWith(expect.any(String), 'Pagamentos', 'portal-api', 318);
    expect(app.entry(id).undoneAt).toBe(NOW.toISOString());
    expect(canUndo(app.entry(id), app.get())).toBe(false);
  });

  it('o Azure recusou: o motivo fica, e dá para tentar de novo', async () => {
    const app = host(fresh());
    vi.spyOn(app.services.azure!, 'deleteComment').mockRejectedValueOnce(new Error('o comentário não existe mais'));
    const id = app.did({ kind: 'card-comment', text: 'Comentou', undo: { kind: 'delete-comment', project: 'Gestão', cardId: 4467, commentId: 905 } });
    await app.actions.undoDone(id);
    expect(app.entry(id)).toMatchObject({ undoProblem: 'o comentário não existe mais' });
    expect(app.entry(id).undoneAt).toBeUndefined();
    await app.actions.undoDone(id);
    expect(app.entry(id).undoneAt).toBeDefined();
    expect(app.entry(id).undoProblem).toBeUndefined();
  });

  it('desfaz uma pipeline rodada de novo enquanto ela roda; depois de terminar, não dá mais', async () => {
    const app = host(fresh());
    const running = app.get().runs.find((run) => run.status === 'running')!;
    app.set({ ...app.get(), runs: app.get().runs.map((run) => (run.id === running.id ? { ...run, azureRunId: 55 } : run)) });
    const cancel = vi.spyOn(app.services.azure!, 'cancelRun');
    const id = app.did({ kind: 'pipeline-rerun', text: 'Rodou de novo', undo: { kind: 'cancel-run', runId: running.id } });
    await app.actions.undoDone(id);
    expect(cancel).toHaveBeenCalledWith(expect.any(String), expect.any(String), 55);
    const done = app.get().runs.find((run) => run.status === 'succeeded')!;
    const late = app.did({ kind: 'pipeline-rerun', text: 'Rodou de novo', undo: { kind: 'cancel-run', runId: done.id } });
    expect(canUndo(app.entry(late), app.get())).toBe(false);
  });

  it('desfaz um card movido: ele volta para o estado de antes pelo mesmo caminho do "Desfazer" de começar', async () => {
    const app = host(fresh());
    const id = app.did({ kind: 'card-moved', text: 'Moveu', taskId: 't-4467', undo: { kind: 'card-move', taskId: 't-4467', from: 'Active', to: 'Em homologação' } });
    await app.actions.undoDone(id);
    expect(app.get().tasks.find((task) => task.id === 't-4467')!.board?.move).toMatchObject({ why: 'undo', from: 'Em homologação', state: 'Active' });
    expect(app.sent).toHaveBeenCalled();
  });

  it('desfaz o recado do card que virou pendência e critério', async () => {
    const app = host(fresh());
    const task = app.get().tasks.find((each) => each.id === 't-4521')!;
    const line = 'Mostra o limite da noite no extrato.';
    app.set({
      ...app.get(),
      pending: [{ id: 'pe-recado', taskId: 't-4521', text: 'Confirmar o horário', createdAt: NOW.toISOString(), source: 'other' }, ...app.get().pending],
      tasks: app.get().tasks.map((each) => (each.id === task.id ? { ...each, acceptance: [...each.acceptance, line] } : each)),
    });
    const id = app.did({ kind: 'card-message', text: 'Pegou o recado', taskId: 't-4521', undo: { kind: 'card-message', taskId: 't-4521', pendingId: 'pe-recado', acceptance: [line] } });
    await app.actions.undoDone(id);
    expect(app.get().pending.some((item) => item.id === 'pe-recado')).toBe(false);
    expect(app.get().tasks.find((each) => each.id === 't-4521')!.acceptance).toEqual(task.acceptance);
  });

  it('desfaz o pedido do Teams e o "onde parei" da IA; a tarefa do Automático volta pela regra dele', async () => {
    const undoTask = vi.fn(async () => undefined);
    const app = host(fresh(), undoTask);
    const inboxId = app.get().inbox[0]!.id;
    const request = app.did({ kind: 'request-made', text: 'Virou pedido', undo: { kind: 'discard-request', inboxId } });
    await app.actions.undoDone(request);
    expect(app.get().inbox.some((item) => item.id === inboxId)).toBe(false);

    const at = NOW.toISOString();
    app.set({ ...app.get(), tasks: app.get().tasks.map((task) => (task.id === 't-5120' ? { ...task, stoppedAt: { note: 'Parei no teste', at, by: 'ai' as const } } : task)) });
    const note = app.did({ kind: 'stopped-note', text: 'Escreveu', taskId: 't-5120', undo: { kind: 'stopped-note', taskId: 't-5120', at } });
    await app.actions.undoDone(note);
    expect(app.get().tasks.find((task) => task.id === 't-5120')!.stoppedAt).toBeUndefined();

    // Uma tarefa com card não volta: o Automático só desfaz o que ainda é só dele.
    const made = app.did({ kind: 'task-made', text: 'Virou tarefa', taskId: 't-5133', undo: { kind: 'remove-task', taskId: 't-5133' } });
    expect(canUndo(app.entry(made), app.get())).toBe(false);
    await app.actions.undoDone(made);
    expect(undoTask).not.toHaveBeenCalled();
  });

  it('vai e volta do arquivo de dados', () => {
    const snapshot = recordDone(fresh(), { kind: 'fix-pr', text: 'Abriu o PR', url: 'https://x', undo: { kind: 'abandon-pr', project: 'P', repository: 'r', pullRequestId: 1 } }, context());
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(snapshot, NOW)))));
    expect(back.doneForYou).toEqual(snapshot.doneForYou);
  });
});
