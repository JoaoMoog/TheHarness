import type { MaestroApi, Snapshot } from '../../contracts/api';
import type { CardDraft, Task } from '../../domain/model';
import { acceptanceFieldHtml, askAuthorHtml, cardQuestionsOf, mergedAcceptance } from '../../domain/tasks/card-writing';
import { projectOfCard } from '../../domain/tasks/cards';
import { variableValue } from '../../domain/connections/variables';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { CardChangedError } from '../ports';
import { escapeHtml } from '../../domain/tasks/cards';
import { redactSecrets } from '../../kernel/redact';

/** O comentário da pessoa como o Azure guarda: HTML, sem segredos, uma linha por parágrafo. */
export function commentHtml(text: string): string {
  return redactSecrets(text)
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join('');
}
import type { Services } from '../ports';

/**
 * "Card bem escrito": num card vago, a pré-validação já sugeriu critérios de
 * aceite e passos de teste, e juntou as dúvidas para quem pediu. Com um
 * clique, os critérios vão para a tarefa e para o card (com "Como testar"
 * abaixo); com outro, as dúvidas viram um comentário no card, para o autor.
 * Nada é escrito no card sem o clique da pessoa.
 */

export interface CardWritingHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
}

export type CardWritingActions = Pick<MaestroApi, 'completeCard' | 'askCardAuthor' | 'commentOnCard'>;

export function cardWritingActions(host: CardWritingHost): CardWritingActions {
  const { read, write, services } = host;
  const orgOf = (): string | undefined => variableValue(read().variables, 'AZURE_DEVOPS_ORG');

  function taskWithDraft(taskId: string): { task: Task; draft: CardDraft } {
    const task = read().tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error(`Unknown task "${taskId}".`);
    const draft = task.prevalidation?.cardDraft;
    if (!draft) throw new Error('This task has no card suggestions.');
    return { task, draft };
  }

  function change(taskId: string, patch: Partial<CardDraft>, history: string, edit: (task: Task) => Task = (task) => task): void {
    const at = host.context().now;
    const snapshot = read();
    write({
      ...snapshot,
      tasks: snapshot.tasks.map((task) =>
        task.id === taskId && task.prevalidation?.cardDraft
          ? edit({ ...task, prevalidation: { ...task.prevalidation, cardDraft: { ...task.prevalidation.cardDraft, ...patch } }, history: [{ at, text: history }, ...task.history] })
          : task,
      ),
    });
  }

  /** O card da tarefa no Azure, quando há como escrever nele. */
  function cardOf(task: Task): { org: string; project: string; cardId: number } | null {
    const org = orgOf();
    const project = task.card ? projectOfCard(task.card.url) : undefined;
    if (!services.azure || !org || !project || task.cardId === undefined) return null;
    return { org, project, cardId: task.cardId };
  }

  return {
    async completeCard(taskId) {
      const { task, draft } = taskWithDraft(taskId);
      const acceptance = mergedAcceptance(task.acceptance, draft.acceptance);
      const at = host.context().now;
      const card = cardOf(task);
      if (card) {
        const azure = services.azure!;
        const value = acceptanceFieldHtml(acceptance, draft.testSteps, t.cardWriting.howToTest);
        // Outra pessoa mexeu no card enquanto isso: lê de novo e tenta uma vez mais.
        for (let attempt = 0; ; attempt++) {
          const rev = attempt === 0 && task.card?.rev !== undefined ? task.card.rev : (await azure.cardNow(card.org, card.cardId)).rev;
          try {
            const now = await azure.changeCard(card.org, card.cardId, [{ op: 'add', path: '/fields/Microsoft.VSTS.Common.AcceptanceCriteria', value }], rev);
            change(taskId, { appliedAt: at }, t.cardWriting.history.applied(card.cardId), (latest) => ({
              ...latest,
              acceptance,
              ...(latest.card ? { card: { ...latest.card, rev: now.rev } } : {}),
            }));
            return;
          } catch (error) {
            if (error instanceof CardChangedError && attempt === 0) continue;
            throw error;
          }
        }
      }
      change(taskId, { appliedAt: at }, t.cardWriting.history.appliedLocal, (latest) => ({ ...latest, acceptance }));
    },

    async askCardAuthor(taskId) {
      const { task } = taskWithDraft(taskId);
      const questions = cardQuestionsOf(task);
      if (questions.length === 0) throw new Error('No questions to ask.');
      const card = cardOf(task);
      if (!card) throw new Error(t.cardWriting.noCard);
      await services.azure!.saveComment(card.org, card.project, card.cardId, askAuthorHtml(questions, task.requestedBy, t.cardWriting.askIntro));
      change(taskId, { askedAt: host.context().now }, t.cardWriting.history.asked(task.requestedBy));
    },

    async commentOnCard(taskId, text) {
      const said = text.trim();
      if (!said) throw new Error('Empty comment.');
      const task = read().tasks.find((candidate) => candidate.id === taskId);
      if (!task) throw new Error(`Unknown task "${taskId}".`);
      const card = cardOf(task);
      // Sem segredos e como o Azure guarda: HTML, uma linha por parágrafo.
      if (card) await services.azure!.saveComment(card.org, card.project, card.cardId, commentHtml(said));
      const at = host.context().now;
      const snapshot = read();
      write({
        ...snapshot,
        tasks: snapshot.tasks.map((each) =>
          each.id === taskId ? { ...each, lastActivityAt: at, history: [{ at, text: card ? t.cardWriting.history.commented(redactSecrets(said)) : t.cardWriting.history.noted(redactSecrets(said)) }, ...each.history] } : each,
        ),
      });
      return card ? 'card' : 'task';
    },
  };
}
