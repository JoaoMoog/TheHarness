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
  /** O id do repositório no Azure: é por ele que o voto é enviado. */
  repositoryId?: string;
  /** A pessoa é revisora obrigatória: o voto mantém isso. */
  required?: boolean;
  /** O último commit da branch: uma revisão da IA de um commit antigo fica desatualizada. */
  commit?: string;
  /** O que a IA achou do que o pull request muda. */
  ai?: ReviewRequestAi;
}

/**
 * O que aconteceu ao votar num pull request pelo app. `refused`: o Azure disse
 * não (`said`, nas palavras dele). `gone`: o pull request não está mais lá.
 * `offline`: sem conexão com o Azure.
 */
export type ReviewVoteResult = { ok: true } | { ok: false; why: 'refused' | 'gone' | 'offline'; said?: string };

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

/* ------------------------------------------------- "explica pra mim" */

/** O que a pessoa pediu para a IA explicar: um commit, um pull request ou uma execução que falhou. */
export type ExplainTarget =
  | { kind: 'commit'; repository: string; sha: string; subject?: string }
  | { kind: 'pull-request'; repository: string; id: number; title: string; source: string; target: string; description?: string }
  | { kind: 'failure'; runId: string };

/** O tamanho do impacto, no entender da IA. */
export type ExplainLevel = 'low' | 'medium' | 'high';

/** "Explica pra mim": o que mudou (ou o que aconteceu) e qual o impacto, em linguagem simples. */
export interface Explanation {
  /** `explainKey(target)`: um por commit, pull request ou execução. */
  key: string;
  target: ExplainTarget;
  status: 'running' | 'done' | 'failed';
  at: string;
  /** Uma ou duas frases, sem jargão: o que é isso. */
  summary?: string;
  /** O que mudou (ou, numa falha, o que aconteceu), em poucos tópicos. */
  changes?: string[];
  /** Quem ou o que é afetado, e como. */
  impact?: string;
  level?: ExplainLevel;
  /** O que vale conferir, quando há. */
  watch?: string[];
  /** Por que não deu, em palavras simples. */
  problem?: string;
  credits?: number;
  model?: string;
}
