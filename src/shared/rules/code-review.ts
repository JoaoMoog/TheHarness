import type { AiReviewVerdict, ReviewStatus, TaskReviewTests } from '../domain';

/**
 * A revisão antes do pull request aprova quando a IA não achou nada que segure
 * a subida e nenhum teste falhou. Testes que não rodaram (branch fechada, sem
 * comando) não reprovam: a tela diz que não rodaram.
 */
export function reviewedStatus(verdict: AiReviewVerdict | undefined, tests: readonly TaskReviewTests[]): ReviewStatus {
  if (tests.some((each) => each.status === 'failed')) return 'changes-requested';
  return verdict === 'blocking' ? 'changes-requested' : 'approved';
}
