import type { RepositoryDrift } from '../../domain/delivery/drift';

const hoursAgo = (now: Date, hours: number): string => new Date(now.getTime() - hours * 3_600_000).toISOString();

/** A divergência entre os ambientes, no exemplo: um hotfix que foi direto para produção e nunca voltou. */
export function sampleDrift(now: Date): RepositoryDrift[] {
  return [
    {
      repositoryId: 'portal-api',
      checkedAt: hoursAgo(now, 0.2),
      branches: { dev: 'develop', hml: 'homologation', prod: 'main' },
      commits: [
        {
          sha: 'c41f9e27b8d0a5136e2f4c9d7a1b3e5f60718293',
          subject: 'hotfix: boleto vencido no sábado calculava juros a mais',
          author: 'Rafael Lima',
          at: hoursAgo(now, 62),
          foundIn: ['prod'],
          missingIn: ['dev', 'hml'],
        },
      ],
    },
  ];
}
