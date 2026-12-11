import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import { reviewRequestActions } from '@shared/application/review/review-requests';
import type { Services } from '@shared/application/ports';
import { ConnectError, VoteRefusedError } from '@shared/application/ports';
import { reviewRequestId, reviewRequestProjects, voteOf, waitingReviews } from '@shared/domain/review/review-requests';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const NOW = new Date(2026, 10, 25, 9, 30);

function host(services: Services, start: Snapshot) {
  let snapshot = start;
  const actions = reviewRequestActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix) => `${prefix}-new` }),
    services,
  });
  return { actions, get: () => snapshot };
}

const fakes = (): Services => createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects });
const empty = (): Snapshot => ({ ...buildSampleSnapshot(NOW), reviewRequests: [] });

describe('os pull requests para revisar', () => {
  it('procura nos projetos do código e dá um id estável a cada pull request', () => {
    const snapshot = buildSampleSnapshot(NOW);
    expect(reviewRequestProjects(snapshot).sort()).toEqual(['Approver', 'Pagamentos MM']);
    expect(reviewRequestId({ repository: 'portal-web', pullRequestId: 9821 })).toBe('portal-web#9821');
  });

  it('o que espera você vem do mais antigo para o mais novo; aprovado sai; o sistema escolhido filtra', () => {
    const snapshot = buildSampleSnapshot(NOW);
    expect(waitingReviews(snapshot, null).map((request) => request.id)).toEqual(['portal-web#9821', 'approver-api#4410']);
    const approver = snapshot.systems.find((system) => system.name === 'Approver')!.id;
    expect(waitingReviews(snapshot, approver).map((request) => request.id)).toEqual(['approver-api#4410']);
    const approved = { ...snapshot, reviewRequests: snapshot.reviewRequests!.map((request) => ({ ...request, vote: 'approved' as const })) };
    expect(waitingReviews(approved, null)).toEqual([]);
  });

  it('lê a lista do Azure e a IA resume sozinha os que ainda não leu, uma vez por commit', async () => {
    const services = fakes();
    const review = vi.spyOn(services.ai!, 'reviewChanges');
    const app = host(services, empty());
    await app.actions.refresh(true);
    await app.actions.idle();
    const requests = app.get().reviewRequests!;
    expect(requests.map((request) => request.id).sort()).toEqual(['approver-api#4410', 'portal-web#9821']);
    expect(requests.every((request) => request.ai?.status === 'done' && request.ai.summary)).toBe(true);
    expect(review).toHaveBeenCalledTimes(2);
    // O que a IA leu vai como a mudança do pull request: a branch dele contra a de destino.
    expect(review.mock.calls[0]![0].repositories[0]).toMatchObject({ branch: expect.stringMatching(/^feature\//), target: 'develop' });

    // Ler de novo a lista não pede de novo à IA: o commit é o mesmo.
    await app.actions.refresh(true);
    await app.actions.idle();
    expect(review).toHaveBeenCalledTimes(2);
  });

  it('não lê sozinho com a revisão da IA desligada; "Revisar com a IA" lê quando a pessoa pede', async () => {
    const services = fakes();
    const start = empty();
    const off = { ...start, variables: [...start.variables.filter((variable) => variable.name !== 'REVISAO_IA'), { name: 'REVISAO_IA', value: 'desligada', set: true, source: 'you' as const }] };
    const app = host(services, off);
    await app.actions.refresh(true);
    await app.actions.idle();
    expect(app.get().reviewRequests!.every((request) => request.ai === undefined)).toBe(true);
    await app.actions.reviewWithAi('approver-api#4410');
    await app.actions.idle();
    expect(app.get().reviewRequests!.find((request) => request.id === 'approver-api#4410')?.ai).toMatchObject({ status: 'done', commit: 'f9e8d7c' });
  });

  it('sem o repositório neste computador, diz o que falta em vez de ler', async () => {
    const start = empty();
    const app = host(fakes(), { ...start, repositories: start.repositories.filter((repository) => repository.name !== 'approver-api') });
    await app.actions.refresh(true);
    await app.actions.idle();
    await app.actions.reviewWithAi('approver-api#4410');
    expect(app.get().reviewRequests!.find((request) => request.id === 'approver-api#4410')?.ai).toMatchObject({
      status: 'failed',
      problem: expect.stringContaining('não está neste computador'),
    });
  });

  it('o número do Azure vira o voto', () => {
    expect([10, 5, 0, -5, -10].map(voteOf)).toEqual(['approved', 'suggestions', 'none', 'waiting', 'rejected']);
  });

  it('"Aprovar" envia o voto 10 ao Azure, guarda o voto e o pull request sai do "Para revisar"', async () => {
    const services = fakes();
    const vote = vi.spyOn(services.azure!, 'voteOnPullRequest');
    const start = buildSampleSnapshot(NOW);
    const app = host(services, { ...start, reviewRequests: start.reviewRequests!.map((request) => (request.id === 'portal-web#9821' ? { ...request, required: true, repositoryId: 'r-9' } : request)) });
    expect(await app.actions.voteOnReview('portal-web#9821', 'approved')).toEqual({ ok: true });
    expect(vote).toHaveBeenCalledWith(expect.any(String), { project: 'Pagamentos MM', repository: 'r-9', pullRequestId: 9821, vote: 10, required: true });
    expect(app.get().reviewRequests!.find((request) => request.id === 'portal-web#9821')?.vote).toBe('approved');
    expect(waitingReviews(app.get(), null).map((request) => request.id)).toEqual(['approver-api#4410']);

    // Aguardar o autor: -5, e continua esperando você.
    expect(await app.actions.voteOnReview('approver-api#4410', 'waiting')).toEqual({ ok: true });
    expect(vote).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ repository: 'approver-api', vote: -5 }));
    expect(waitingReviews(app.get(), null).map((request) => request.id)).toEqual(['approver-api#4410']);
  });

  it('o que o Azure recusa volta nas palavras dele e o voto não muda; um pull request que sumiu sai da lista', async () => {
    const services = fakes();
    const app = host(services, buildSampleSnapshot(NOW));
    vi.spyOn(services.azure!, 'voteOnPullRequest').mockRejectedValueOnce(new VoteRefusedError('TF401181: The pull request cannot be edited due to its state.'));
    expect(await app.actions.voteOnReview('portal-web#9821', 'approved')).toEqual({ ok: false, why: 'refused', said: 'TF401181: The pull request cannot be edited due to its state.' });
    expect(app.get().reviewRequests!.find((request) => request.id === 'portal-web#9821')?.vote).toBe('none');

    vi.spyOn(services.azure!, 'voteOnPullRequest').mockRejectedValueOnce(new ConnectError('offline', '503'));
    expect(await app.actions.voteOnReview('portal-web#9821', 'approved')).toEqual({ ok: false, why: 'offline' });

    vi.spyOn(services.azure!, 'voteOnPullRequest').mockRejectedValueOnce(new VoteRefusedError('TF401180: The requested pull request was not found.', true));
    expect(await app.actions.voteOnReview('portal-web#9821', 'approved')).toMatchObject({ ok: false, why: 'gone' });
    expect(app.get().reviewRequests!.some((request) => request.id === 'portal-web#9821')).toBe(false);
  });
});
