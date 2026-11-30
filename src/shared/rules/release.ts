import type { Snapshot } from '../api';
import type { Release, ReleaseConsent, ReleaseStatus, Task } from '../domain';
import { escapeHtml } from './cards';
import { redactSecrets } from './redact';

/**
 * A Subida para produção: só tarefas aprovadas em homologação, com um de
 * acordo registrado, numa branch de release por repositório que sai de
 * produção e leva só os commits delas.
 */

/** As Subidas que ainda estão andando: uma tarefa numa delas não entra em outra. */
export const RELEASE_ACTIVE: readonly ReleaseStatus[] = ['scheduled', 'preparing', 'conflict', 'pr-open', 'waiting-pipeline', 'pipeline-running', 'pipeline-failed'];

/** As que a pessoa pode desistir: nada delas entrou em produção ainda. */
export const RELEASE_CANCELABLE: readonly ReleaseStatus[] = ['scheduled', 'conflict', 'failed'];

const two = (value: number): string => String(value).padStart(2, '0');

/** "release/2026-11-30-1400", na hora local de quando ela foi marcada para subir. */
export function releaseName(when: Date): string {
  return `release/${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())}-${two(when.getHours())}${two(when.getMinutes())}`;
}

export type CandidateBlock = 'needs-consent' | 'in-release' | 'no-branch';

export interface ReleaseCandidate {
  task: Task;
  /** Ausente quando a tarefa pode entrar na Subida. */
  blocked?: CandidateBlock;
  /** A Subida em que ela já está, quando está numa. */
  releaseId?: string;
}

/** O que pode subir para produção: as tarefas no ar em homologação que ainda não estão em produção. */
export function releaseCandidates(snapshot: Pick<Snapshot, 'tasks' | 'releases'>, systemId: string | null = null): ReleaseCandidate[] {
  const active = (snapshot.releases ?? []).filter((release) => RELEASE_ACTIVE.includes(release.status));
  return snapshot.tasks
    .filter((task) => (systemId === null || task.systemId === systemId) && task.promotions.hml.status === 'live' && task.promotions.prod.status !== 'live')
    .map((task) => {
      const inRelease = active.find((release) => release.taskIds.includes(task.id));
      if (inRelease) return { task, blocked: 'in-release' as const, releaseId: inRelease.id };
      if (!task.repositories.some((entry) => entry.branch)) return { task, blocked: 'no-branch' as const };
      if (!hasConsent(task)) return { task, blocked: 'needs-consent' as const };
      return { task };
    });
}

/** Um de acordo vale quando foi registrado com evidência, ou quando o cliente aprovou pelo app e alguém anotou quem. */
export function hasConsent(task: Pick<Task, 'consent'>): boolean {
  return Boolean(task.consent && task.consent.evidence.trim() && task.consent.by.trim());
}

const CONSENT_SIGN = '(registrado no mharness)';

/** O comentário com a evidência do de acordo, no card. HTML, como o Azure guarda; segredos nunca vão. */
export function consentCommentText(consent: Pick<ReleaseConsent, 'kind' | 'by' | 'evidence'>, title: { client: string; developer: string }): string {
  const heading = consent.kind === 'client' ? title.client : title.developer;
  const lines = redactSecrets(consent.evidence.trim())
    .split(/\r?\n/)
    .map((line) => escapeHtml(line))
    .join('<br>');
  return `<p><b>${escapeHtml(heading)}</b>: ${escapeHtml(consent.by.trim())} <i>${CONSENT_SIGN}</i></p><blockquote>${lines}</blockquote>`;
}

/** Quantos commits uma Subida leva, e quantos ficam de fora, somando os repositórios. */
export function releaseCounts(release: Pick<Release, 'branches'>): { picked: number; leftOut: number } {
  return release.branches.reduce(
    (sum, branch) => ({
      picked: sum.picked + branch.picked.reduce((count, entry) => count + entry.commits.length, 0),
      leftOut: sum.leftOut + branch.leftOut.length,
    }),
    { picked: 0, leftOut: 0 },
  );
}
