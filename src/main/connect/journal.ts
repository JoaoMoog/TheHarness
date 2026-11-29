import { redactText } from '@shared/capture/redact';
import { redact } from './secrets';

/**
 * Uma memória curta do que as conexões fizeram (as últimas centenas de chamadas
 * ao Azure DevOps, ao Azure CLI e ao motor da IA), para o "Gerar diagnóstico".
 * Guardada só na memória, e já sem nada pessoal: os tokens são tirados, e
 * nomes, e-mails e endereços viram x e 9.
 */

export interface JournalEntry {
  at: string;
  what: string;
  [detail: string]: unknown;
}

const MAX = 300;
const entries: JournalEntry[] = [];

/** Palavras dos próprios endereços do Azure DevOps: dizem o que foi pedido, e nada sobre quem. */
const API_WORDS = new Set(['_apis', 'connectiondata', 'projects', 'teams', 'git', 'repositories', 'wit', 'wiql', 'workitemsbatch', 'workitems', 'pipelines', 'build', 'definitions', 'profile', 'profiles', 'me', 'accounts']);
const KEPT_QUERY = new Set(['api-version', '$top', '$mine', 'includeallurls', 'continuationtoken']);

/** Um endereço com a organização, os projetos e os repositórios trocados por x e 9. */
export function maskUrl(address: string): string {
  try {
    const url = new URL(address);
    const path = url.pathname
      .split('/')
      .map((part) => (API_WORDS.has(part.toLowerCase()) || part === '' ? part : redactText(decodeURIComponent(part))))
      .join('/');
    const query = [...url.searchParams.entries()]
      .map(([key, value]) => `${key}=${KEPT_QUERY.has(key.toLowerCase()) ? (key.toLowerCase() === 'continuationtoken' ? '…' : value) : redactText(value)}`)
      .join('&');
    const host = /(^|\.)(dev\.azure\.com|visualstudio\.com|github\.com|githubcopilot\.com|npmjs\.org|127\.0\.0\.1|localhost)$/i.test(url.hostname) ? url.host : redactText(url.host);
    return `${url.protocol}//${host}${path}${query ? `?${query}` : ''}`;
  } catch {
    return redactText(address);
  }
}

/**
 * Uma mensagem do Azure, do CLI ou da IA, sem tokens, e com e-mails, endereços
 * e nomes entre aspas trocados por x e 9. Os códigos de erro (AADSTS50076,
 * TF400813) e as palavras em volta ficam: são eles que explicam o problema.
 */
export function maskMessage(text: string): string {
  return redact(text)
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, (email) => redactText(email))
    .replace(/https?:\/\/[^\s'"<>)]+/g, (address) => maskUrl(address))
    .replace(/'([^']{1,120})'/g, (_quoted, inside: string) => `'${redactText(inside)}'`)
    .replace(/"([^"]{1,120})"/g, (_quoted, inside: string) => `"${redactText(inside)}"`)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, (guid) => redactText(guid));
}

/** Anota uma coisa que uma conexão fez. Os textos são mascarados aqui, antes de serem guardados. */
export function note(what: string, detail: Record<string, unknown> = {}): void {
  const masked: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(detail)) masked[key] = typeof value === 'string' ? maskMessage(value) : value;
  entries.push({ at: new Date().toISOString(), what, ...masked });
  if (entries.length > MAX) entries.splice(0, entries.length - MAX);
}

export const journal = (): JournalEntry[] => entries.map((entry) => ({ ...entry }));
