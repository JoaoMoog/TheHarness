import type { Snapshot } from '../snapshot';
import type { Task } from '../model';
import { ENVIRONMENT_ORDER } from '../model';
import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { escapeHtml } from './cards';
import { redactSecrets } from '../../kernel/redact';
import { t } from '../../presentation/textos';

/**
 * "Passagem de bastão": para férias ou troca de time, cada tarefa aberta ganha
 * um resumo para quem vai continuar (onde parou, branch, pull request, Subida
 * agendada, quem pediu, o que falta) e o card vai para o colega, com o resumo
 * como comentário. O resumo das regras sai na hora; a IA pode reescrevê-lo, e a
 * pessoa sempre lê e ajusta antes de passar.
 */

type Handing = Pick<Snapshot, 'tasks' | 'pending' | 'releases' | 'repositories'>;

const h = t.myDay.handoff;

/** As tarefas que dá para passar: abertas, com card (sem card não há onde o colega ver), e ainda não passadas. */
export function handoffCandidates(snapshot: Pick<Snapshot, 'tasks'>): Task[] {
  return snapshot.tasks.filter((task) => task.stage !== 'done' && !task.handoff);
}

/** O pull request aberto da tarefa, quando há um. */
export function openPullRequestOf(task: Task): string | undefined {
  for (const environment of [...ENVIRONMENT_ORDER].reverse()) {
    const url = task.promotions[environment].pullRequests?.find((each) => !each.done)?.url;
    if (url) return url;
  }
  return task.fix?.branches.find((branch) => branch.pullRequest)?.pullRequest?.url;
}

/** Os fatos da tarefa que vão no resumo, um por linha, nas palavras do app. */
export function handoffFacts(snapshot: Handing, task: Task, now: Date): string[] {
  const facts: string[] = [];
  facts.push(task.stoppedAt ? h.facts.stopped(task.stoppedAt.note.trim()) : h.facts.noStopped);
  for (const entry of task.repositories) {
    if (!entry.branch) continue;
    const name = snapshot.repositories.find((repository) => repository.id === entry.repositoryId)?.name ?? entry.repositoryId;
    facts.push(h.facts.branch(entry.branch, name, entry.unsentChanges));
  }
  const pullRequest = openPullRequestOf(task);
  if (pullRequest) facts.push(h.facts.pullRequest(pullRequest));
  const release = snapshot.releases.find((each) => each.taskIds.includes(task.id) && (each.status === 'scheduled' || each.status === 'armed' || each.status === 'missed'));
  if (release?.scheduledFor) {
    const at = new Date(release.scheduledFor);
    facts.push(h.facts.release(at.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }), `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`, release.scheduledFor < now.toISOString()));
  }
  const environments = ENVIRONMENT_ORDER.filter((environment) => task.promotions[environment].status === 'live');
  if (environments.length > 0) facts.push(h.facts.live(environments.map((environment) => t.environment[environment]).join(', ')));
  if (task.requestedBy) facts.push(h.facts.requestedBy(task.requestedBy));
  if (task.dueOn) facts.push(h.facts.due(task.dueOn.split('-').reverse().slice(0, 2).join('/')));
  const open = snapshot.pending.filter((item) => item.taskId === task.id && !item.doneAt);
  if (open.length > 0) facts.push(h.facts.pending(open.slice(0, 5).map((item) => item.text.trim())));
  return facts;
}

/** O resumo das regras: os fatos, um por linha. */
export function handoffDraft(snapshot: Handing, task: Task, now: Date): string {
  return handoffFacts(snapshot, task, now)
    .map((fact) => `- ${fact}`)
    .join('\n');
}

/** O comentário no card: quem passou para quem, e o resumo, como o Azure guarda (HTML, sem segredos). */
export function handoffHtml(to: string, summary: string): string {
  const lines = redactSecrets(summary)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const items = lines.map((line) => `<li>${escapeHtml(line.replace(/^[-•*]\s*/, ''))}</li>`).join('');
  return `<p><b>${escapeHtml(h.commentTitle(to))}</b></p><ul>${items}</ul><p><i>${escapeHtml(h.commentFooter)}</i></p>`;
}

/** O resumo que a IA escreveu: algumas linhas curtas, sem marcação e sem segredos. `null` quando não veio. */
export function readHandoffAnswer(raw: unknown): string | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer) || !Array.isArray(answer['lines'])) return null;
  const lines = answer['lines']
    .map((line) => redactSecrets(cleanText(line, 300, { oneLine: true })))
    .filter(Boolean)
    .slice(0, 8);
  return lines.length > 0 ? lines.map((line) => `- ${line.replace(/^[-•*]\s*/, '')}`).join('\n') : null;
}
