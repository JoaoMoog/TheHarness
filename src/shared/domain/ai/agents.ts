import type { Snapshot } from '../snapshot';
import type { AgentActivity, Task } from '../model';
import { t } from '../../presentation/textos';
import { cleanText, compact, isRecord, jsonIn, plainRepositoryPath } from '../checkin/answers';
import { redactSecrets } from '../../kernel/redact';

/**
 * As regras dos agentes de uma tarefa: o nome da branch da correção e o que a
 * IA respondeu, conferido como na pré-validação (repositórios conhecidos,
 * caminhos simples, nada que pareça um segredo).
 */

const VERDICTS = ['reproduced', 'not-reproduced', 'unclear'] as const;
const MAX_TEXT = 1500;
const MAX_LINE = 400;
const MAX_ITEMS = 20;

const said = (value: unknown, max: number): string => redactSecrets(cleanText(value, max));
const lines = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [])
    .map((line) => said(line, MAX_LINE))
    .filter(Boolean)
    .slice(0, MAX_ITEMS);

/** "Pode iniciar" sempre numa branch nova: fix/<card ou título>-<AAAAMMDD>. */
export function fixBranchName(task: Pick<Task, 'cardId' | 'title' | 'id'>, now: Date): string {
  const day = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const slug = task.title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  const who = task.cardId ? String(task.cardId) : slug || task.id.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  return `fix/${who}-${day}`;
}

/** O título do commit e do pull request: o card primeiro, como o Azure liga os dois. */
export function fixTitle(task: Pick<Task, 'cardId' | 'title'>): string {
  const title = task.title.replace(/\s+/g, ' ').trim().slice(0, 200);
  return task.cardId ? `#${task.cardId} ${title}` : title;
}

export function readReproduceAnswer(raw: unknown, repositories: readonly string[]): Omit<ReproduceAnswer, 'credits' | 'model'> | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const verdict = VERDICTS.find((each) => each === answer['verdict']);
  const explanation = said(answer['explanation'], MAX_TEXT);
  if (!verdict || !explanation) return null;
  const known = new Set(repositories);
  const where = (Array.isArray(answer['where']) ? answer['where'] : [])
    .flatMap((point): ReproduceAnswer['where'] => {
      if (!isRecord(point)) return [];
      const text = said(point['text'], MAX_LINE);
      if (!text) return [];
      const repository = typeof point['repository'] === 'string' && known.has(point['repository']) ? point['repository'] : undefined;
      const line = Number.isInteger(point['line']) && (point['line'] as number) > 0 ? (point['line'] as number) : undefined;
      return [compact({ repository, path: plainRepositoryPath(point['path']), line, text })];
    })
    .slice(0, MAX_ITEMS);
  return { verdict, explanation, steps: lines(answer['steps']), where };
}

export function readFixAnswer(raw: unknown): Omit<FixAnswer, 'credits' | 'model'> | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const summary = said(answer['summary'], MAX_TEXT);
  if (!summary) return null;
  const replies = (Array.isArray(answer['replies']) ? answer['replies'] : []).flatMap((entry): NonNullable<FixAnswer['replies']> => {
    if (!isRecord(entry) || typeof entry['key'] !== 'string') return [];
    const reply = said(entry['reply'], MAX_TEXT);
    return reply ? [{ key: entry['key'].slice(0, 200), reply, changed: entry['changed'] === true }] : [];
  });
  const verdict = answer['verdict'] === 'test-outdated' || answer['verdict'] === 'app-broken' || answer['verdict'] === 'unsure' ? answer['verdict'] : undefined;
  return { summary, check: lines(answer['check']), ...(replies.length > 0 ? { replies: replies.slice(0, 50) } : {}), ...(verdict ? { verdict } : {}) };
}

/** O que os agentes fizeram nas tarefas, do mais novo para o mais antigo, junto com o que já estava anotado. */
export function activityOf(snapshot: Pick<Snapshot, 'tasks' | 'agentActivity'> & Partial<Pick<Snapshot, 'releases'>>, max = 12): AgentActivity[] {
  const derived = snapshot.tasks.flatMap((task): AgentActivity[] => {
    const out: AgentActivity[] = [];
    const run = task.prevalidation;
    if (run?.finishedAt && (run.status === 'done' || run.status === 'stale')) {
      out.push({ id: `${run.runId}-act`, agentId: 'prevalidator', at: run.finishedAt, taskId: task.id, summary: t.agents.did.prevalidator(task.title), outcome: 'ok' });
    }
    const seen = task.reproduction;
    if (seen?.finishedAt && seen.status === 'done' && seen.verdict) {
      out.push({
        id: `${seen.runId}-act`,
        agentId: 'reproducer',
        at: seen.finishedAt,
        taskId: task.id,
        summary: t.agents.did.reproducer(task.title, t.agentWork.verdict[seen.verdict]),
        outcome: seen.verdict === 'unclear' ? 'attention' : 'ok',
      });
    }
    const fix = task.fix;
    if (fix?.finishedAt && (fix.status === 'done' || fix.status === 'failed')) {
      const branch = fix.branches[0]?.branch;
      out.push({
        id: `${fix.runId}-act`,
        agentId: 'fixer',
        at: fix.finishedAt,
        taskId: task.id,
        summary: fix.status === 'done' && branch ? t.agents.did.fixed(task.title, branch) : t.agents.did.fixFailed(task.title),
        outcome: fix.status === 'done' ? 'ok' : 'attention',
      });
    }
    const plan = task.testPlan;
    if (plan?.finishedAt && plan.status === 'done' && plan.cases) {
      out.push({ id: `${plan.runId}-act`, agentId: 'tester', at: plan.finishedAt, taskId: task.id, summary: t.agents.did.tester(task.title, plan.cases.length), outcome: 'ok' });
    }
    const cloud = task.cloudCheck;
    if (cloud?.finishedAt && cloud.status === 'done' && cloud.answer) {
      out.push({
        id: `${cloud.runId}-act`,
        agentId: 'cloudformation',
        at: cloud.finishedAt,
        taskId: task.id,
        summary: t.agents.did.cloudformation(task.title, t.cloudCheck.verdict[cloud.answer.verdict]),
        outcome: cloud.answer.verdict === 'will-work' ? 'ok' : 'attention',
      });
    }
    // O revisor de código: a revisão da IA do pull request de cada subida.
    for (const promotion of Object.values(task.promotions)) {
      const review = promotion.aiReview;
      if (!review?.finishedAt || review.status !== 'done' || !review.verdict) continue;
      out.push({
        id: `${review.runId}-act`,
        agentId: 'code-reviewer',
        at: review.finishedAt,
        taskId: task.id,
        summary: t.agents.did.reviewed(task.title, t.prReview.verdict[review.verdict]),
        outcome: review.verdict === 'approve' ? 'ok' : 'attention',
      });
    }
    return out;
  });
  // O revisor de subida: o que ele separou para produção, e o que deixou de fora.
  const releases = (snapshot.releases ?? []).flatMap((release): AgentActivity[] => {
    if (release.branches.length === 0 || !release.updatedAt) return [];
    const picked = release.branches.reduce((sum, branch) => sum + branch.picked.reduce((count, entry) => count + entry.commits.length, 0), 0);
    const leftOut = release.branches.reduce((sum, branch) => sum + branch.leftOut.length, 0);
    const conflict = release.status === 'conflict';
    return [
      {
        id: `${release.id}-act`,
        agentId: 'release-reviewer',
        at: release.updatedAt,
        taskId: release.taskIds[0],
        summary: conflict ? t.agents.did.releaseConflict(release.name) : t.agents.did.release(release.name, picked, leftOut),
        outcome: conflict ? 'attention' : 'ok',
      },
    ];
  });
  return [...snapshot.agentActivity, ...derived, ...releases].sort((a, b) => b.at.localeCompare(a.at)).slice(0, max);
}

export interface ReproduceAnswer {
  verdict: 'reproduced' | 'not-reproduced' | 'unclear';
  explanation: string;
  steps: string[];
  where: Array<{ repository?: string; path?: string; line?: number; text: string }>;
  credits: number;
  model: string;
}

export interface FixAnswer {
  summary: string;
  /** O que a pessoa deve conferir antes de aprovar. */
  check: string[];
  /** Respondendo a uma revisão: o que dizer em cada conversa (pela chave dela) e se o código mudou por causa dela. */
  replies?: Array<{ key: string; reply: string; changed: boolean }>;
  /** Consertando um teste de tela: o teste ficou velho, a tela quebrou de verdade, ou não dá para saber. */
  verdict?: 'test-outdated' | 'app-broken' | 'unsure';
  credits: number;
  model: string;
}
