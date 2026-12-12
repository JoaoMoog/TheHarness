/**
 * O modelo deste contexto: a qualidade antes da homologação. O que a tarefa
 * guarda sobre os testes dos critérios de aceite, sobre quem pode ser afetado
 * pela mudança, sobre o tamanho dela e sobre a lista do que é "pronto".
 */
import type { AgentWorkStatus, PrevalidationProblem, WorkKind } from '../ai/model';
import type { SensitiveKind } from '../delivery/risk';

/* --------------------------------------------- critérios viram testes */

/** Um critério de aceite escrito como cenário: dado que… quando… então… */
export interface AcceptanceScenario {
  /** O critério de aceite de onde ele veio, como está no card. */
  criterion: string;
  given: string;
  when: string;
  then: string;
}

/** Um arquivo de teste automático escrito a partir dos cenários. Ele ainda falha: o código é que vai fazê-lo passar. */
export interface AcceptanceFile {
  repository: string;
  /** Relativo à raiz do repositório, com barras normais. */
  path: string;
  content: string;
}

/** O que aconteceu quando os arquivos foram postos na branch da tarefa, neste computador. */
export interface AcceptancePlaced {
  at: string;
  /** Os arquivos criados. Ficam sem commit: a pessoa (ou o agente) programa até eles passarem. */
  written: Array<{ repository: string; path: string }>;
  /** Os que já existiam e ficaram como estavam. */
  kept: Array<{ repository: string; path: string }>;
  /** Os repositórios em que a branch da tarefa não estava aberta. */
  notOpen: string[];
}

export interface AcceptanceTests {
  runId: string;
  status: AgentWorkStatus;
  startedAt: string;
  finishedAt?: string;
  progress?: string;
  /** Quem escreveu: a IA lendo o código, ou as regras (só os cenários, sem arquivos). */
  by?: 'ai' | 'rules';
  /** O framework de teste que o repositório usa, como a IA viu (vitest, xunit, pytest...). */
  framework?: string;
  scenarios: AcceptanceScenario[];
  files: AcceptanceFile[];
  placed?: AcceptancePlaced;
  credits?: number;
  model?: string;
  problem?: PrevalidationProblem;
}

/* ------------------------------------------------ quem é afetado */

/**
 * Alguém (um sistema, uma tela, uma integração) que usa o que mudou:
 * `code` foi achado no código de um repositório deste computador; `note`, numa
 * nota do Cérebro.
 */
export interface ImpactItem {
  kind: 'code' | 'note';
  /** O repositório (nome) em que o uso foi achado. */
  repository?: string;
  /** O sistema dono do que foi achado, quando se sabe. */
  systemId?: string;
  path?: string;
  /** O que liga os dois: a rota, o nome, a tabela. */
  term?: string;
  /** Uma frase dizendo o que foi achado. */
  text: string;
  noteId?: string;
  /** Fora dos repositórios da tarefa: é o lado que ninguém lembra de testar. */
  outside: boolean;
}

export interface ImpactReport {
  at: string;
  /** Quantos arquivos a branch muda. */
  changedFiles: number;
  /** O que foi procurado: rotas, nomes públicos, tabelas e nomes de arquivo. */
  terms: string[];
  items: ImpactItem[];
  /** Os repositórios que não deu para olhar (sem clone neste computador). */
  unmeasured: string[];
  /** A pessoa olhou a lista e disse que conferiu. */
  checkedAt?: string;
}

/* --------------------------------------------------- tamanho e risco */

/** O tamanho da mudança como foi medido da última vez, e os tipos de arquivo sensível dela. */
export interface ChangeSize {
  at: string;
  /** Linhas somadas e removidas, sem arquivos de lock e gerados. */
  lines: number;
  files: number;
  sensitive: SensitiveKind[];
  /** A nota de risco (0 a 100) para desenvolvimento, nessa hora. */
  score: number;
  /** Só texto, documentação ou configuração. */
  onlyTextOrConfig: boolean;
  /** Algum arquivo da mudança parece um script de volta (rollback, down, revert). */
  rollbackFile?: boolean;
  /** Os arquivos que mais mudam, para a tela e para a sugestão de como dividir. */
  biggest: Array<{ repository: string; path: string; lines: number }>;
}

/** Uma sugestão de como dividir um PR grande em partes menores que sobem sozinhas. */
export interface SplitSuggestion {
  at: string;
  by: 'ai' | 'rules';
  parts: Array<{ title: string; files: string[]; why: string }>;
  credits?: number;
  model?: string;
}

/* --------------------------------------------- o que é "pronto" */

/** O que o Maestro confere sozinho num item da lista; `manual` é a pessoa que marca. */
export type DoneCheck =
  | 'tests-passed'
  | 'review-approved'
  | 'acceptance-tests'
  | 'test-plan'
  | 'impact-checked'
  | 'small-change'
  | 'rollback-script'
  | 'manual';

export interface DoneItem {
  id: string;
  label: string;
  check: DoneCheck;
}

/** A lista do que é "pronto" para cada tipo de card. */
export type DoneLists = Record<WorkKind, DoneItem[]>;

/** O que a tarefa guarda da qualidade antes da homologação. */
export interface TaskQuality {
  acceptance?: AcceptanceTests;
  impact?: ImpactReport;
  size?: ChangeSize;
  split?: SplitSuggestion;
  /** Os itens manuais da lista de pronto que a pessoa marcou (pelo id do item). */
  doneTicks?: string[];
}
