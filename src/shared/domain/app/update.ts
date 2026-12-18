/**
 * Atualização automática: o app procura versão nova sozinho (ao abrir e a
 * cada poucas horas), baixa em segundo plano e instala ao fechar. Quando a
 * pessoa quer agora, "Reiniciar e atualizar" instala na hora. Depois, as
 * Novidades da versão abrem sozinhas. Fim do "baixa o .exe de novo".
 *
 * De onde vem: do que está em ATUALIZACOES, que a TI preenche: as versões de
 * um repositório do GitHub ("github:dono/repositorio") ou o endereço de uma
 * pasta da empresa (um bucket do S3, um servidor). Não há origem embutida no
 * app: sem ATUALIZACOES, ele não procura. Um repositório privado pede um token
 * com leitura (ATUALIZACOES_TOKEN).
 */

export type AppUpdateStatus =
  /** Ainda não procurou, ou a atualização está desligada. */
  | 'idle'
  | 'checking'
  /** Procurou e esta é a versão mais nova. */
  | 'current'
  | 'downloading'
  /** Baixada: instala ao fechar, ou agora com "Reiniciar e atualizar". */
  | 'ready'
  | 'failed'
  /** Este app não se atualiza sozinho: o protótipo, o desenvolvimento, ou um sistema sem instalador. */
  | 'unsupported';

export type AppUpdateProblem = 'offline' | 'not-found' | 'auth' | 'feed' | 'no-feed' | 'unexpected';

export interface AppUpdateState {
  status: AppUpdateStatus;
  /** A versão nova, quando há uma. */
  version?: string;
  /** Quanto já baixou, de 0 a 100. */
  percent?: number;
  /** Quando procurou pela última vez. */
  checkedAt?: string;
  problem?: AppUpdateProblem;
  /** O que o servidor disse, sem segredos, para o diagnóstico. */
  detail?: string;
}

/** De onde vêm as atualizações. */
export type UpdateFeed = { kind: 'github'; owner: string; repo: string } | { kind: 'url'; url: string };

/** Se ATUALIZACOES tem alguma coisa: sem ela, o app não procura versão nova. */
export const hasUpdateFeed = (value: string | undefined): boolean => Boolean(value?.trim());

/** Lê o que está em ATUALIZACOES: "github:dono/repositorio" ou um endereço https. `null` quando está vazio ou não serve. */
export function updateFeedOf(value: string | undefined): UpdateFeed | null {
  const given = (value ?? '').trim();
  if (!given) return null;
  const github = /^github:([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})$/.exec(given);
  if (github) return { kind: 'github', owner: github[1]!, repo: github[2]! };
  try {
    const url = new URL(given);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.search) return { kind: 'url', url: given.replace(/\/+$/, '') };
    if (url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost')) return { kind: 'url', url: given.replace(/\/+$/, '') };
  } catch {
    // Não é um endereço.
  }
  return null;
}

/** De quanto em quanto tempo procura de novo, com o app aberto. */
export const UPDATE_EVERY_MS = 4 * 3_600_000;

/** Por que não deu, pelas palavras do erro. Nada do texto vai para a tela além do tipo. */
export function updateProblemOf(message: string): AppUpdateProblem {
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET|EAI_AGAIN|net::ERR_|offline|network/i.test(message)) return 'offline';
  if (/\b(401|403)\b|Unauthorized|Forbidden|Bad credentials|authentication/i.test(message)) return 'auth';
  if (/\b404\b|Not Found|No published versions|Cannot find latest|latest\.yml/i.test(message)) return 'not-found';
  return 'unexpected';
}

/** Compara "0.21.0" com "0.20.3": positivo quando a primeira é mais nova. */
export function compareVersions(a: string, b: string): number {
  const parts = (version: string): number[] => version.replace(/^v/, '').split(/[.-]/).slice(0, 3).map((part) => Number.parseInt(part, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let index = 0; index < 3; index++) {
    const diff = (x[index] ?? 0) - (y[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
