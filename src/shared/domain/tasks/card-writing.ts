import type { Task } from '../model';
import { escapeHtml } from './cards';
import { redactSecrets } from '../../kernel/redact';

/**
 * "Card bem escrito": num card vago, a pré-validação sugere critérios de
 * aceite e passos de teste, e junta as dúvidas para quem pediu. Aqui fica como
 * isso vira o texto do card e o comentário que pergunta ao autor.
 */

const ASK_SIGN = '(perguntado pelo mharness)';

/** As dúvidas da pré-validação, para quem pediu. */
export const cardQuestionsOf = (task: Pick<Task, 'prevalidation'>): string[] =>
  (task.prevalidation?.findings ?? []).filter((finding) => finding.section === 'questions').map((finding) => finding.text);

/** Os critérios da tarefa com os sugeridos, sem repetir um que já está lá. */
export function mergedAcceptance(current: readonly string[], suggested: readonly string[]): string[] {
  const seen = new Set(current.map((line) => line.trim().toLowerCase()));
  return [...current, ...suggested.filter((line) => !seen.has(line.trim().toLowerCase()))];
}

/** O campo "Critérios de aceite" do card: os critérios e, abaixo, como testar. */
export function acceptanceFieldHtml(acceptance: readonly string[], testSteps: readonly string[], heading: string): string {
  const items = (lines: readonly string[]) => lines.map((line) => `<li>${escapeHtml(redactSecrets(line))}</li>`).join('');
  return [
    acceptance.length > 0 ? `<ul>${items(acceptance)}</ul>` : '',
    testSteps.length > 0 ? `<p><b>${escapeHtml(heading)}</b></p><ol>${items(testSteps)}</ol>` : '',
  ].join('');
}

/** O comentário que pergunta a quem pediu o que falta no card. */
export function askAuthorHtml(questions: readonly string[], to: string | undefined, intro: (to?: string) => string): string {
  return `<p>${escapeHtml(intro(to))} <i>${ASK_SIGN}</i></p><ol>${questions.map((line) => `<li>${escapeHtml(redactSecrets(line))}</li>`).join('')}</ol>`;
}
