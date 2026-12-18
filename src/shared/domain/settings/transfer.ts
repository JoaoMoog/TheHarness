/**
 * Levar os ajustes para outro computador: as partes do arquivo e o que a
 * importação diz. A montagem e a leitura do arquivo moram em
 * `application/app/settings-transfer`.
 */

/** As partes que podem ir e voltar. `room` e `theme` ficam no navegador da janela, e são aplicadas por ela. */
export type TransferPartId = 'general' | 'agents' | 'flows' | 'room' | 'freeze' | 'repositories' | 'variables' | 'theme';
export const TRANSFER_PARTS: readonly TransferPartId[] = ['general', 'agents', 'flows', 'room', 'freeze', 'repositories', 'variables', 'theme'];
/** As partes que a janela aplica sozinha (o que ela guarda neste computador). */
export const LOCAL_PARTS: readonly TransferPartId[] = ['room', 'theme'];

export type TransferProblem = 'not-json' | 'not-maestro' | 'newer-format' | 'empty';

/** O que cada parte do arquivo traz, para a pessoa escolher o que importar. */
export interface TransferPartSummary {
  id: TransferPartId;
  /** Quantas coisas a parte traz (ajustes, fluxos, sistemas, variáveis...). */
  count: number;
}

export interface TransferResult {
  /** As partes que entraram. */
  applied: TransferPartId[];
  /** Sistemas do arquivo que achei aqui (pelo nome ou pelo projeto do código) e os que ainda não existem: esses ficam guardados até a pessoa entrar no Azure. */
  systems: { matched: number; missing: string[] };
  /** Variáveis que entraram e as que ficaram de fora (desconhecidas ou com valor que não serve). */
  variables: { applied: number; skipped: string[] };
}

/**
 * Um sistema, pelo nome e pelos projetos do Azure: os ids mudam de um
 * computador para outro. Quem recebe a configuração de um colega e ainda não
 * tem o sistema guarda este pedaço (`Settings.sharedSystems`) até entrar no
 * Azure: aí os projetos já vêm marcados e o sistema nasce do jeito do arquivo.
 */
export interface TransferSystem {
  name: string;
  codeProject: string;
  cardsProject: string;
  board: string;
  pipelinesProject: string;
  aiAllowed: boolean;
  /** O endereço da dev do sistema, quando a pessoa disse (para a esteira conferir a tarefa lá). */
  devUrl?: string;
  /** Os repositórios escolhidos, pelo nome, com as branches de cada ambiente. */
  repositories: Array<{ name: string; baseBranch: string; environmentBranches: Record<string, string>; testCommand?: string }>;
}

/** O que só a janela sabe: o jeito da Sala e o tema, guardados no navegador dela. */
export interface LocalSettings {
  room?: unknown;
  theme?: string;
}

const textOf = (value: unknown, max = 200): string => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/**
 * Os sistemas de um arquivo (ou dos ajustes guardados), conferidos campo por
 * campo: o arquivo veio de outra pessoa, então o que não for texto vira vazio
 * e o que não tiver nome fica de fora. No máximo 50 sistemas e 100 repositórios em cada.
 */
export function readTransferSystems(value: unknown): TransferSystem[] {
  if (!Array.isArray(value)) return [];
  const out: TransferSystem[] = [];
  for (const entry of value.slice(0, 50)) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const name = textOf(record['name']);
    if (!name || out.some((each) => each.name.toLowerCase() === name.toLowerCase())) continue;
    const repositories = (Array.isArray(record['repositories']) ? record['repositories'] : []).slice(0, 100).flatMap((repo): TransferSystem['repositories'] => {
      if (!repo || typeof repo !== 'object') return [];
      const given = repo as Record<string, unknown>;
      const repoName = textOf(given['name']);
      if (!repoName) return [];
      const branches = given['environmentBranches'] && typeof given['environmentBranches'] === 'object' ? (given['environmentBranches'] as Record<string, unknown>) : {};
      const testCommand = textOf(given['testCommand'], 500);
      return [
        {
          name: repoName,
          baseBranch: textOf(given['baseBranch']),
          environmentBranches: { dev: textOf(branches['dev']), hml: textOf(branches['hml']), prod: textOf(branches['prod']) },
          ...(testCommand ? { testCommand } : {}),
        },
      ];
    });
    const devUrl = textOf(record['devUrl'], 500);
    out.push({
      name,
      codeProject: textOf(record['codeProject']) || name,
      cardsProject: textOf(record['cardsProject']),
      board: textOf(record['board']),
      pipelinesProject: textOf(record['pipelinesProject']),
      aiAllowed: record['aiAllowed'] === true,
      ...(/^https?:\/\//i.test(devUrl) ? { devUrl } : {}),
      repositories,
    });
  }
  return out;
}
