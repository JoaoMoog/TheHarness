import type { MaestroApi, Snapshot } from '../../contracts/api';
import { withOutsideSpend } from '../../domain/costs/spend-log';
import { reviewerRules } from '../../domain/ai/agent-guides';
import type { ReviewRequest, ReviewRequestAi, ReviewVote, ReviewVoteResult } from '../../domain/model';
import { modelFor } from '../../domain/ai/ai-provider';
import { reviewModeOf } from '../../domain/review/pr-review';
import { VOTE_VALUE, reviewRequestId, reviewRequestProjects } from '../../domain/review/review-requests';
import { variableValue } from '../../domain/connections/variables';
import type { ChangeContext } from '../../domain/tasks/transitions';
import { t } from '../../presentation/textos';
import { aiOf } from '../ai/ai';
import { ConnectError, FixError, NotAvailableError, VoteRefusedError } from '../ports';
import type { Services } from '../ports';

/**
 * Os pull requests de outras pessoas em que quem usa o app é revisor. O app
 * os lê do Azure DevOps de tempos em tempos e, para cada um novo (ou com
 * commit novo), a IA lê o que ele muda e resume. A IA nunca vota: o voto
 * (aprovar, aprovar com sugestões, esperar o autor, rejeitar) só vai para o
 * Azure quando a pessoa clica.
 */

export interface ReviewRequestsHost {
  read(): Snapshot;
  write(next: Snapshot): void;
  context(): ChangeContext;
  services: Services;
  /** De quanto em quanto tempo a lista é lida de novo. */
  everyMs?: number;
}

export type ReviewRequestActions = Pick<MaestroApi, 'reviewWithAi' | 'voteOnReview'> & {
  /** Lê a lista de novo, se já deu o tempo (ou sempre, com `force`), e põe a IA nos que ainda não foram lidos. */
  refresh(force?: boolean): Promise<void>;
  /** Espera as leituras da IA em andamento terminarem. */
  idle(): Promise<void>;
  dispose(): void;
};

const EVERY_MS = 5 * 60_000;
const REVIEW_TIMEOUT_MS = 10 * 60_000;
const DEFAULT_CREDITS = 50;
const REVIEW_CREDITS_FACTOR = 2;

export function reviewRequestActions(host: ReviewRequestsHost): ReviewRequestActions {
  const { read, write, services } = host;
  let readAt = 0;
  let reading: Promise<void> | null = null;
  let disposed = false;
  const working = new Map<string, { controller: AbortController; done: Promise<void> }>();

  const orgOf = (): string | undefined => variableValue(read().variables, 'AZURE_DEVOPS_ORG');

  function setAi(id: string, ai: ReviewRequestAi): void {
    const now = read();
    write({ ...now, reviewRequests: (now.reviewRequests ?? []).map((request) => (request.id === id ? { ...request, ai } : request)) });
  }

  /** O repositório deste computador e o sistema dele, quando a IA pode ler o código. */
  function codeOf(snapshot: Snapshot, request: ReviewRequest) {
    const repository = snapshot.repositories.find((candidate) => candidate.name === request.repository && candidate.localPath);
    const system = repository ? snapshot.systems.find((candidate) => candidate.repositoryIds.includes(repository.id)) : undefined;
    return { repository, system };
  }

  /** Se a IA vai ler este pull request sozinha: ela está conectada, a revisão não foi desligada e o código está aqui. */
  function automatic(snapshot: Snapshot, request: ReviewRequest): boolean {
    if (reviewModeOf(variableValue(snapshot.variables, 'REVISAO_IA')) === 'desligada') return false;
    const ai = aiOf(services, snapshot)?.service;
    if (!ai?.reviewChanges || !services.repos?.reviewCheckout) return false;
    const { repository, system } = codeOf(snapshot, request);
    // Já lido neste commit (ou tentando): não lê de novo sozinho.
    const seen = request.ai && (request.ai.commit === request.commit || request.ai.status === 'running');
    return Boolean(repository && system?.aiAllowed && !seen && request.vote === 'none');
  }

  function begin(id: string): { done: Promise<void> } {
    const snapshot = read();
    const request = snapshot.reviewRequests?.find((candidate) => candidate.id === id);
    if (!request) throw new Error(`Unknown review request "${id}".`);
    const ai = aiOf(services, snapshot)?.service;
    const reviewCheckout = services.repos?.reviewCheckout?.bind(services.repos);
    if (!ai?.reviewChanges || !reviewCheckout) throw new NotAvailableError('reviewWithAi');
    const { repository, system } = codeOf(snapshot, request);
    const at = host.context().now;
    const commit = request.commit;
    const base = { at, ...(commit ? { commit } : {}) };
    if (!repository) {
      setAi(id, { ...base, status: 'failed', problem: t.reviewRequests.problem.noCode(request.repository) });
      return { done: Promise.resolve() };
    }
    if (!system?.aiAllowed) {
      setAi(id, { ...base, status: 'failed', problem: t.reviewRequests.problem.notAllowed });
      return { done: Promise.resolve() };
    }

    working.get(id)?.controller.abort();
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(REVIEW_TIMEOUT_MS)]);
    setAi(id, { ...base, status: 'running', progress: t.reviewRequests.reading });
    const stillMine = (): boolean => read().reviewRequests?.find((candidate) => candidate.id === id)?.ai?.at === at;

    const done = (async () => {
      try {
        const checkout = await reviewCheckout({ path: repository.localPath, source: request.source, target: request.target, signal });
        let last = 0;
        const answer = await ai.reviewChanges!(
          {
            task: { title: request.title, summary: request.description ?? '', acceptance: [], followUps: [], ...(request.author ? { requestedBy: request.author } : {}) },
            systemName: system.name,
            environment: request.target,
            repositories: [{ name: repository.name, path: checkout.worktree, branch: request.source, target: request.target, files: checkout.files, diff: checkout.diff, truncated: checkout.truncated }],
            notes: [],
            model: modelFor(snapshot, 'code-reviewer'),
            maxCredits: (Number(variableValue(snapshot.variables, 'COPILOT_LIMITE_CREDITOS')) || DEFAULT_CREDITS) * REVIEW_CREDITS_FACTOR,
            // As regras do revisor (as da pessoa e as do time que a revisão aprendeu) valem aqui também.
            ...reviewerRules(snapshot.settings),
          },
          (text) => {
            const now = Date.now();
            if (now - last < 700 || !stillMine()) return;
            last = now;
            setAi(id, { ...base, status: 'running', progress: text });
          },
          signal,
        );
        if (answer.credits > 0) {
          const now = read();
          write(withOutsideSpend({ ...now, aiUsage: { ...now.aiUsage, used: now.aiUsage.used + Math.ceil(answer.credits) } }, 'pr-review', answer.credits, host.context().now));
        }
        if (!stillMine()) return;
        setAi(id, { ...base, status: 'done', verdict: answer.verdict, summary: answer.summary, findings: answer.findings, credits: answer.credits });
      } catch (error) {
        if (!stillMine() || disposed) return;
        setAi(id, { ...base, status: 'failed', problem: problemOf(error) });
      } finally {
        if (working.get(id)?.controller === controller) working.delete(id);
      }
    })();
    working.set(id, { controller, done });
    return { done };
  }

  async function readOnce(): Promise<void> {
    const azure = services.azure;
    const org = orgOf();
    const snapshot = read();
    const projects = reviewRequestProjects(snapshot);
    if (!azure?.reviewRequests || !org || projects.length === 0 || !snapshot.features.azure) return;
    const found = await azure.reviewRequests(org, projects);
    // O que a IA já disse de um pull request fica com ele; um que saiu da lista (juntado, abandonado, revisado) some.
    const known = new Map((read().reviewRequests ?? []).map((request) => [request.id, request]));
    const next: ReviewRequest[] = found.map((entry) => {
      const id = reviewRequestId(entry);
      const before = known.get(id)?.ai;
      return before ? { ...entry, id, ai: before } : { ...entry, id };
    });
    write({ ...read(), reviewRequests: next });
    for (const request of next) {
      if (disposed) return;
      if (automatic(read(), request)) await begin(request.id).done;
    }
  }

  return {
    async refresh(force = false) {
      if (reading) return reading;
      if (!force && Date.now() - readAt < (host.everyMs ?? EVERY_MS)) return;
      readAt = Date.now();
      reading = readOnce()
        .catch(() => undefined)
        .finally(() => {
          reading = null;
        });
      return reading;
    },
    async reviewWithAi(id) {
      begin(id);
    },
    async voteOnReview(id: string, vote: ReviewVote): Promise<ReviewVoteResult> {
      const request = read().reviewRequests?.find((candidate) => candidate.id === id);
      const azure = services.azure;
      const org = orgOf();
      if (!request || !azure?.voteOnPullRequest || !org) return { ok: false, why: 'offline' };
      try {
        await azure.voteOnPullRequest(org, {
          project: request.project,
          repository: request.repositoryId ?? request.repository,
          pullRequestId: request.pullRequestId,
          vote: VOTE_VALUE[vote],
          ...(request.required ? { required: true } : {}),
        });
      } catch (error) {
        if (error instanceof VoteRefusedError) {
          // Um pull request que não está mais lá sai da lista.
          if (error.gone) {
            const now = read();
            write({ ...now, reviewRequests: (now.reviewRequests ?? []).filter((candidate) => candidate.id !== id) });
          }
          return { ok: false, why: error.gone ? 'gone' : 'refused', ...(error.reason ? { said: error.reason } : {}) };
        }
        if (error instanceof ConnectError && error.kind === 'unexpected') return { ok: false, why: 'refused', ...(error.detail ? { said: error.detail.replace(/^\d{3}\s*/, '') } : {}) };
        return { ok: false, why: 'offline' };
      }
      const now = read();
      write({ ...now, reviewRequests: (now.reviewRequests ?? []).map((candidate) => (candidate.id === id ? { ...candidate, vote } : candidate)) });
      return { ok: true };
    },
    async idle() {
      await reading;
      await Promise.all([...working.values()].map((each) => each.done));
    },
    dispose() {
      disposed = true;
      for (const { controller } of working.values()) controller.abort();
    },
  };
}

function problemOf(error: unknown): string {
  const p = t.reviewRequests.problem;
  if (error instanceof FixError) return error.kind === 'git-missing' ? p.gitMissing : error.kind === 'no-base' ? p.noBranch : p.unexpected;
  if (error instanceof ConnectError && error.kind === 'offline') return p.offline;
  if ((error as Error)?.name === 'TimeoutError' || (error as Error)?.name === 'AbortError') return p.timeout;
  return p.unexpected;
}
