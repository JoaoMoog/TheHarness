import type { Task } from '../model';
import { fixTitle } from '../ai/agents';
import { jsonIn } from '../checkin/answers';

/**
 * O título e a descrição do pull request que leva uma tarefa para
 * desenvolvimento: escritos pela IA a partir da tarefa e do diff quando dá,
 * e, sem ela, montados da própria tarefa. O número do card vai sempre no
 * começo do título, posto pelo app (a IA não precisa acertar isso).
 */

/** Quantos revisores o app sugere num pull request: os que mais revisam no repositório. */
export const SUGGESTED_REVIEWERS = 2;

export interface PullRequestText {
  title: string;
  description: string;
}

const clean = (text: string): string => text.replace(/\s+/g, ' ').trim();

export function readPullRequestText(raw: unknown, task: Pick<Task, 'cardId' | 'title'>): PullRequestText | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!answer || typeof answer !== 'object') return null;
  const { title, description } = answer as Record<string, unknown>;
  if (typeof title !== 'string' || typeof description !== 'string' || !clean(title) || !description.trim()) return null;
  const short = clean(title).replace(/^#?\d+\s*[-:]?\s*/, '').slice(0, 120);
  return { title: fixTitle({ cardId: task.cardId, title: short }), description: description.trim().slice(0, 3500) };
}

/** Sem a IA: o que a tarefa já diz, com os critérios de aceite para quem revisa saber o que testar. */
export function plainPullRequestText(task: Pick<Task, 'cardId' | 'title' | 'summary' | 'acceptance'>, environment: string, footer: string): PullRequestText {
  const lines = [
    ...(task.summary.trim() ? [task.summary.trim(), ''] : []),
    ...(task.acceptance.length > 0 ? ['## Como testar', ...task.acceptance.map((line) => `- ${line}`), ''] : []),
    footer,
  ];
  return { title: `${fixTitle(task)} → ${environment}`, description: lines.join('\n') };
}
