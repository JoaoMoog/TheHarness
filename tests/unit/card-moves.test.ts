import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import { promotionActions } from '@shared/application/delivery/promotion';
import type { Services } from '@shared/application/ports';
import { homologationStateFor, releaseEvidenceText } from '@shared/domain/tasks/cards';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

const NOW = new Date(2026, 10, 25, 9, 30);

describe('o card anda sozinho', () => {
  it('acha a coluna de homologação pelo nome, ou a que a pessoa disse', () => {
    const states = [
      { name: 'New', category: 'proposed' as const },
      { name: 'Active', category: 'in-progress' as const },
      { name: 'Homologação', category: 'in-progress' as const },
      { name: 'Done', category: 'completed' as const },
    ];
    expect(homologationStateFor(states)).toBe('Homologação');
    expect(homologationStateFor(states, 'active')).toBe('Active');
    expect(homologationStateFor(states, 'Não existe')).toBeUndefined();
    expect(homologationStateFor(states.filter((state) => state.name !== 'Homologação'))).toBeUndefined();
  });

  it('a evidência de produção diz a Subida, os pull requests, os commits e quem deu o de acordo, sem HTML de fora', () => {
    const text = releaseEvidenceText(
      {
        release: 'release/2026-11-25-1400',
        at: '2026-11-25T17:00:00.000Z',
        pullRequests: [{ repository: 'portal-api', url: 'https://dev.azure.com/e/p/_git/portal-api/pullrequest/7', commit: 'abcdef1234567' }],
        commits: ['1111111aaaa', '2222222bbbb'],
        consent: { by: 'Carlos <script>', kind: 'client' },
      },
      { title: 'Em produção', consent: (by, client) => (client ? `De acordo do cliente: ${by}.` : `Liberado por ${by}.`), commits: 'Commits' },
    );
    expect(text).toContain('<b>Em produção</b> — release/2026-11-25-1400, 25/11/2026, 14:00');
    expect(text).toContain('pullrequest/7');
    expect(text).toContain('<code>abcdef12</code>');
    expect(text).toContain('<code>1111111a</code>, <code>2222222b</code>');
    expect(text).toContain('De acordo do cliente: Carlos &lt;script&gt;.');
  });

  it('o pull request para dev juntado marca o card para ir para homologação', async () => {
    const services: Services = createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects });
    const sample = buildSampleSnapshot(NOW);
    const base: Snapshot = {
      ...sample,
      variables: [...sample.variables, { name: 'REVISAO_IA', value: 'desligada', set: true, source: 'you' }],
      tasks: sample.tasks.map((task) =>
        task.id === 't-4521'
          ? {
              ...task,
              card: { ...task.card!, state: 'Active', category: 'in-progress' as const },
              board: {},
              repositories: [{ repositoryId: 'portal-api', branch: 'feature/4521', unsentChanges: 0, changedFiles: 2 }],
              promotions: { dev: { status: 'not-started' as const }, hml: { status: 'not-started' as const }, prod: { status: 'not-started' as const } },
            }
          : task,
      ),
    };
    let snapshot = base;
    const actions = promotionActions({
      read: () => snapshot,
      write: (next) => {
        snapshot = next;
      },
      context: () => ({ now: NOW.toISOString(), newId: (prefix) => `${prefix}-new` }),
      services,
    });
    vi.spyOn(services.azure!, 'pullRequestStatus').mockResolvedValue('completed');
    await actions.findPipelines();
    await actions.promote({ taskId: 't-4521', environment: 'dev' });
    await actions.tick();
    expect(snapshot.tasks.find((task) => task.id === 't-4521')!.board?.move).toMatchObject({ why: 'homologation', from: 'Active' });
  });
});
