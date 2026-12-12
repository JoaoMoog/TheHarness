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
  /** Sistemas do arquivo que achei aqui (pelo nome ou pelo projeto do código) e os que ainda não existem neste computador. */
  systems: { matched: number; missing: string[] };
  /** Variáveis que entraram e as que ficaram de fora (desconhecidas ou com valor que não serve). */
  variables: { applied: number; skipped: string[] };
}

/** O que só a janela sabe: o jeito da Sala e o tema, guardados no navegador dela. */
export interface LocalSettings {
  room?: unknown;
  theme?: string;
}
