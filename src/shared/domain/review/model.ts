/** O modelo deste contexto: os pull requests para revisar. O resto do modelo está em `domain/model.ts`. */
import type { AiReviewFinding, AiReviewVerdict } from '../tasks/model';

/* ---------------------------------------------- pull requests para revisar */

/** O voto da pessoa num pull request, como o Azure DevOps diz. */
export type ReviewVote = 'none' | 'approved' | 'suggestions' | 'waiting' | 'rejected';

/** Um pull request de outra pessoa em que quem usa o app é revisor. */
export interface ReviewRequest {
  /** `<repositório>#<número>`: único entre os projetos. */
  id: string;
  pullRequestId: number;
  repository: string;
  project: string;
  title: string;
  description?: string;
  author: string;
  createdAt: string;
  url: string;
  source: string;
  target: string;
  vote: ReviewVote;
  /** O último commit da branch: uma revisão da IA de um commit antigo fica desatualizada. */
  commit?: string;
  /** O que a IA achou do que o pull request muda. */
  ai?: ReviewRequestAi;
}

export interface ReviewRequestAi {
  status: 'running' | 'done' | 'failed';
  at: string;
  /** O commit que a IA leu. */
  commit?: string;
  progress?: string;
  verdict?: AiReviewVerdict;
  summary?: string;
  findings?: AiReviewFinding[];
  /** Por que não deu, em palavras simples. */
  problem?: string;
  credits?: number;
}
