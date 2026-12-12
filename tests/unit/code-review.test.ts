import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import { codeReviewActions } from '@shared/application/review/code-review';
import type { Services } from '@shared/application/ports';
import { reviewedStatus } from '@shared/domain/review/code-review';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const NOW = new Date(2026, 10, 25, 9, 30);

function host(services: Services, start: Snapshot = buildSampleSnapshot(NOW)) {
  let snapshot = start;
  const actions = codeReviewActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix) => `${prefix}-new` }),
    services,
  });
  return { actions, get: () => snapshot, task: (id: string) => snapshot.tasks.find((task) => task.id === id)! };
}

const fakes = (): Services => createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects });

describe('a revisão antes do pull request', () => {
  it('roda os testes no clone, a IA lê a branch local contra a develop, e aprova quando nada segura', async () => {
    const services = fakes();
    const tests = vi.spyOn(services.repos!, 'runTests');
    const checkout = vi.spyOn(services.repos!, 'reviewCheckout');
    const app = host(services);
    await app.actions.requestReview('t-4540');
    expect(tests).toHaveBeenCalledWith(expect.objectContaining({ branch: expect.any(String), path: expect.stringMatching(/portal-conciliacao$/) }));
    expect(checkout).toHaveBeenCalledWith(expect.objectContaining({ target: 'develop', local: true }));
    const review = app.task('t-4540').review;
    expect(review.status).toBe('approved');
    expect(review.tests).toEqual([expect.objectContaining({ repository: 'portal-conciliacao', status: 'passed', command: 'npm test' })]);
    expect(review.summary).toContain('Os testes passaram.');
    expect(app.task('t-4540').history[0]?.text).toBe('Revisão antes do PR: aprovada.');
  });

  it('um teste que falha pede correção, com o fim da saída; o comando de Administração vale', async () => {
    const services = fakes();
    const tests = vi.spyOn(services.repos!, 'runTests').mockResolvedValue({ status: 'failed', command: 'make check', output: ['FAIL Juros.spec'] });
    const snapshot = buildSampleSnapshot(NOW);
    const app = host(services, { ...snapshot, variables: [...snapshot.variables.filter((each) => each.name !== 'TESTES_COMANDO'), { name: 'TESTES_COMANDO', value: 'make check', set: true, source: 'you' }] });
    await app.actions.requestReview('t-4540');
    expect(tests).toHaveBeenCalledWith(expect.objectContaining({ command: 'make check' }));
    const review = app.task('t-4540').review;
    expect(review.status).toBe('changes-requested');
    expect(review.summary).toContain('Os testes falharam em portal-conciliacao.');
    expect(review.tests?.[0]?.output).toEqual(['FAIL Juros.spec']);
  });

  it('sem a IA liberada para o sistema, só os testes contam e o código não sai do computador', async () => {
    const services = fakes();
    const ai = vi.spyOn(services.ai!, 'reviewChanges');
    const snapshot = buildSampleSnapshot(NOW);
    const app = host(services, { ...snapshot, systems: snapshot.systems.map((system) => ({ ...system, aiAllowed: false })) });
    await app.actions.requestReview('t-4540');
    expect(ai).not.toHaveBeenCalled();
    expect(app.task('t-4540').review.status).toBe('approved');
  });

  it('testes que não rodaram não reprovam; um problema sério da IA reprova', () => {
    expect(reviewedStatus('approve', [{ repository: 'a', status: 'not-run', reason: 'not-checked-out' }])).toBe('approved');
    expect(reviewedStatus('attention', [])).toBe('approved');
    expect(reviewedStatus('blocking', [{ repository: 'a', status: 'passed' }])).toBe('changes-requested');
    expect(reviewedStatus(undefined, [{ repository: 'a', status: 'failed' }])).toBe('changes-requested');
  });
});
