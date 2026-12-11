import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Task } from '@shared/domain/model';
import { cardWritingActions, commentHtml } from '@shared/application/tasks/card-writing';
import { CardChangedError } from '@shared/application/ports';
import type { AzureService, Services } from '@shared/application/ports';
import { acceptanceFieldHtml, askAuthorHtml, mergedAcceptance } from '@shared/domain/tasks/card-writing';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { t } from '@shared/presentation/textos';

const NOW = new Date(2026, 11, 5, 10, 0);
const ORG = 'https://dev.azure.com/empresa';

const DRAFT = {
  acceptance: ['O limite noturno é R$ 1.000.', 'Acima do limite, aparece uma mensagem clara.'],
  testSteps: ['Entre como cliente.', 'Faça um PIX de R$ 1.200 às 22h.', 'Veja a mensagem de limite.'],
};

function vague(task: Task, withCard = true): Task {
  return {
    ...task,
    acceptance: ['acima do limite, aparece uma mensagem clara.'],
    requestedBy: 'Marina Duarte',
    ...(withCard ? { cardId: 4521, card: { url: `${ORG}/Pagamentos%20MM/_workitems/edit/4521`, state: 'Active', category: 'in-progress' as const, type: 'User Story', rev: 3 } } : { cardId: undefined, card: undefined }),
    prevalidation: {
      runId: 'pv-1',
      status: 'done',
      startedAt: NOW.toISOString(),
      findings: [
        { id: 'pv-1-1', section: 'questions', text: 'Vale para pessoa jurídica também?' },
        { id: 'pv-1-2', section: 'risks', text: 'Cuidado com o fuso.' },
      ],
      usedNoteIds: [],
      codeRead: [],
      cardDraft: DRAFT,
    },
  };
}

function host(azure: Partial<AzureService>, withCard = true) {
  const start = buildSampleSnapshot(NOW);
  let snapshot: Snapshot = {
    ...start,
    tasks: start.tasks.map((task) => (task.id === 't-4521' ? vague(task, withCard) : task)),
  };
  const actions = cardWritingActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-new` }),
    services: { azure: azure as AzureService } as Services,
  });
  return { actions, task: () => snapshot.tasks.find((task) => task.id === 't-4521')! };
}

describe('card bem escrito', () => {
  it('os critérios sugeridos vão para a tarefa e para o card, com "Como testar" abaixo', async () => {
    const changeCard = vi.fn(async () => ({ rev: 4, state: 'Active', category: 'in-progress' as const }));
    const app = host({ changeCard });
    await app.actions.completeCard('t-4521');
    expect(changeCard).toHaveBeenCalledWith(ORG, 4521, [{ op: 'add', path: '/fields/Microsoft.VSTS.Common.AcceptanceCriteria', value: acceptanceFieldHtml(app.task().acceptance, DRAFT.testSteps, t.cardWriting.howToTest) }], 3);
    // O que já estava no card fica, e o que se repete não entra duas vezes.
    expect(app.task().acceptance).toEqual(['acima do limite, aparece uma mensagem clara.', 'O limite noturno é R$ 1.000.']);
    expect(app.task().card?.rev).toBe(4);
    expect(app.task().prevalidation?.cardDraft?.appliedAt).toBe(NOW.toISOString());
    expect(app.task().history[0]?.text).toBe(t.cardWriting.history.applied(4521));
  });

  it('alguém mexeu no card no meio: lê de novo e tenta mais uma vez', async () => {
    const changeCard = vi.fn().mockRejectedValueOnce(new CardChangedError()).mockResolvedValueOnce({ rev: 9, state: 'Active', category: 'in-progress' });
    const cardNow = vi.fn(async () => ({ rev: 8, state: 'Active', category: 'in-progress' as const }));
    const app = host({ changeCard, cardNow });
    await app.actions.completeCard('t-4521');
    expect(changeCard).toHaveBeenLastCalledWith(ORG, 4521, expect.anything(), 8);
    expect(app.task().prevalidation?.cardDraft?.appliedAt).toBeDefined();
  });

  it('sem card no Azure, os critérios vão só para a tarefa', async () => {
    const changeCard = vi.fn();
    const app = host({ changeCard }, false);
    await app.actions.completeCard('t-4521');
    expect(changeCard).not.toHaveBeenCalled();
    expect(app.task().acceptance).toHaveLength(2);
    await expect(app.actions.askCardAuthor('t-4521')).rejects.toThrow(t.cardWriting.noCard);
  });

  it('as dúvidas viram um comentário no card, para quem pediu', async () => {
    const saveComment = vi.fn(async () => 901);
    const app = host({ saveComment });
    await app.actions.askCardAuthor('t-4521');
    expect(saveComment).toHaveBeenCalledWith(ORG, 'Pagamentos MM', 4521, askAuthorHtml(['Vale para pessoa jurídica também?'], 'Marina Duarte', t.cardWriting.askIntro));
    expect(app.task().prevalidation?.cardDraft?.askedAt).toBe(NOW.toISOString());
  });

  it('o texto do card escapa o HTML e não leva segredos', () => {
    expect(mergedAcceptance(['A'], ['a', 'B'])).toEqual(['A', 'B']);
    const html = acceptanceFieldHtml(['<b>x</b>'], ['token ghp_abcdefghijklmnopqrstuvwxyz0123456789'], 'Como testar');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
    expect(html).toContain('<p><b>Como testar</b></p><ol>');
  });
});

describe('comentar no card, da Sala de controle', () => {
  it('o comentário vai para o card do Azure, sem segredos, e fica no histórico', async () => {
    const saveComment = vi.fn(async () => 902);
    const app = host({ saveComment });
    await expect(app.actions.commentOnCard('t-4521', 'Falta o teste <b>noturno</b>\ntoken ghp_abcdefghijklmnopqrstuvwxyz0123456789')).resolves.toBe('card');
    const [, project, card, html] = saveComment.mock.calls[0] as unknown as [string, string, number, string];
    expect([project, card]).toEqual(['Pagamentos MM', 4521]);
    expect(html).toBe(commentHtml('Falta o teste <b>noturno</b>\ntoken ghp_abcdefghijklmnopqrstuvwxyz0123456789'));
    expect(html).toContain('&lt;b&gt;noturno&lt;/b&gt;');
    expect(html).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
    expect(app.task().history[0]?.text).toContain('Comentário no card');
    expect(app.task().history[0]?.text).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
  });

  it('sem card, fica anotado só na tarefa', async () => {
    const saveComment = vi.fn();
    const app = host({ saveComment }, false);
    await expect(app.actions.commentOnCard('t-4521', 'lembrar do fuso')).resolves.toBe('task');
    expect(saveComment).not.toHaveBeenCalled();
    expect(app.task().history[0]?.text).toBe(t.cardWriting.history.noted('lembrar do fuso'));
    await expect(app.actions.commentOnCard('t-4521', '   ')).rejects.toThrow();
  });
});
