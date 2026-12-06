import type { Snapshot } from '../snapshot';
import type { Release, ReleaseConsent, ReleaseStatus, Task } from '../model';
import { escapeHtml } from '../tasks/cards';
import { redactSecrets } from '../../kernel/redact';

/**
 * A Subida para produção: só tarefas aprovadas em homologação, com um de
 * acordo registrado, numa branch de release por repositório que sai de
 * produção e leva só os commits delas.
 */

/** As Subidas que ainda estão andando: uma tarefa numa delas não entra em outra. */
export const RELEASE_ACTIVE: readonly ReleaseStatus[] = ['scheduled', 'preparing', 'armed', 'missed', 'conflict', 'pr-open', 'waiting-pipeline', 'pipeline-running', 'pipeline-failed'];

/** As que a pessoa pode desistir: nada delas entrou em produção ainda. */
export const RELEASE_CANCELABLE: readonly ReleaseStatus[] = ['scheduled', 'armed', 'missed', 'conflict', 'failed'];

/** As que esperam uma hora: dá para mudar o horário ou subir agora. */
export const RELEASE_RESCHEDULABLE: readonly ReleaseStatus[] = ['scheduled', 'armed', 'missed'];

/**
 * Quanto tempo depois da hora marcada a Subida ainda começa sozinha. Passou
 * disso (o app estava fechado, o computador dormia), ela não sobe no meio do
 * expediente sem ninguém pedir: fica "perdida" e a pessoa decide.
 */
export const RELEASE_GRACE_MS = 30 * 60_000;

/** O computador não dorme a partir de tanto tempo antes da hora marcada. */
export const RELEASE_STAY_AWAKE_MS = 2 * 3600_000;

/** O aviso de que uma Subida vai começar, tanto tempo antes. */
export const RELEASE_HEADS_UP_MS = 15 * 60_000;

/** Fechar o app pergunta antes quando há uma Subida marcada para as próximas horas. */
export const RELEASE_QUIT_WARNING_MS = 24 * 3600_000;

/** O fuso em que as pessoas marcam a hora. O Brasil não tem horário de verão desde 2019, mas o Intl sabe se voltar. */
export const RELEASE_TIME_ZONE = 'America/Sao_Paulo';

/**
 * As Subidas que esperam a hora marcada pelo próprio app, da mais próxima
 * para a mais longe. As entregues ao agendador no Azure DevOps sobem sem ele.
 */
export function waitingReleases(releases: readonly Release[] | undefined): Release[] {
  return (releases ?? [])
    .filter((release) => (release.status === 'scheduled' || release.status === 'armed') && release.scheduledFor && !release.scheduler)
    .sort((a, b) => new Date(a.scheduledFor!).getTime() - new Date(b.scheduledFor!).getTime());
}

/** Verdadeiro quando o computador deve ficar acordado por causa de uma Subida: perto da hora marcada, até a tolerância passar. */
export function releaseKeepsAwake(releases: readonly Release[] | undefined, now: Date): boolean {
  return waitingReleases(releases).some((release) => {
    const at = new Date(release.scheduledFor!).getTime();
    return now.getTime() >= at - RELEASE_STAY_AWAKE_MS && now.getTime() <= at + RELEASE_GRACE_MS;
  });
}

/** A Subida marcada para as próximas horas, que não sobe se o app fechar. */
export function releaseBeforeQuit(releases: readonly Release[] | undefined, now: Date, within = RELEASE_QUIT_WARNING_MS): Release | undefined {
  return waitingReleases(releases).find((release) => {
    const at = new Date(release.scheduledFor!).getTime();
    return at + RELEASE_GRACE_MS >= now.getTime() && at - now.getTime() <= within;
  });
}

/** O deslocamento de um fuso num instante, em minutos (São Paulo: -180). */
function offsetMinutes(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

/**
 * "2026-12-02T20:00", como o campo de data e hora dá, no fuso de São Paulo,
 * em ISO: a hora é a de Brasília, esteja o computador onde estiver.
 */
export function zonedToIso(local: string, timeZone = RELEASE_TIME_ZONE): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number) as [number, number, number, number, number, number];
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let at = guess - offsetMinutes(timeZone, new Date(guess)) * 60_000;
  // Perto de uma troca de horário, o deslocamento certo é o do instante achado.
  at = guess - offsetMinutes(timeZone, new Date(at)) * 60_000;
  return new Date(at).toISOString();
}

/** O contrário: um instante, no formato do campo de data e hora, na hora de São Paulo. */
export function isoToZoned(iso: string | Date, timeZone = RELEASE_TIME_ZONE): string {
  const at = typeof iso === 'string' ? new Date(iso) : iso;
  const shifted = new Date(at.getTime() + offsetMinutes(timeZone, at) * 60_000);
  return shifted.toISOString().slice(0, 16);
}

/** Verdadeiro quando o computador está em outro fuso que o de São Paulo agora. */
export function machineOutsideZone(now: Date, timeZone = RELEASE_TIME_ZONE): boolean {
  return -now.getTimezoneOffset() !== offsetMinutes(timeZone, now);
}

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
