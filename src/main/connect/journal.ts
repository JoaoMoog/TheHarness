import { redactText } from '@shared/capture/redact';
import { redact } from './secrets';

/**
 * A short memory of what the connections did (the last few hundred calls to
 * Azure DevOps, to the Azure CLI and to the AI engine), for "Gerar
 * diagnóstico". Kept only in memory, and already without anything personal:
 * tokens are taken out, and names, e-mails and addresses become x and 9.
 */

export interface JournalEntry {
  at: string;
  what: string;
  [detail: string]: unknown;
}

const MAX = 300;
const entries: JournalEntry[] = [];

/** Words of Azure DevOps' own addresses: they say what was asked, and nothing about whom. */
const API_WORDS = new Set(['_apis', 'connectiondata', 'projects', 'teams', 'git', 'repositories', 'wit', 'wiql', 'workitemsbatch', 'workitems', 'pipelines', 'build', 'definitions', 'profile', 'profiles', 'me', 'accounts']);
const KEPT_QUERY = new Set(['api-version', '$top', '$mine', 'includeallurls', 'continuationtoken']);

/** An address with the organization, projects and repositories turned into x and 9. */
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
 * A message from Azure, the CLI or the AI, without tokens, and with e-mails,
 * addresses and quoted names turned into x and 9. Error codes (AADSTS50076,
 * TF400813) and the words around them stay: they are what explains the problem.
 */
export function maskMessage(text: string): string {
  return redact(text)
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, (email) => redactText(email))
    .replace(/https?:\/\/[^\s'"<>)]+/g, (address) => maskUrl(address))
    .replace(/'([^']{1,120})'/g, (_quoted, inside: string) => `'${redactText(inside)}'`)
    .replace(/"([^"]{1,120})"/g, (_quoted, inside: string) => `"${redactText(inside)}"`)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, (guid) => redactText(guid));
}

/** Writes down one thing a connection did. Texts are masked here, before they are kept. */
export function note(what: string, detail: Record<string, unknown> = {}): void {
  const masked: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(detail)) masked[key] = typeof value === 'string' ? maskMessage(value) : value;
  entries.push({ at: new Date().toISOString(), what, ...masked });
  if (entries.length > MAX) entries.splice(0, entries.length - MAX);
}

export const journal = (): JournalEntry[] => entries.map((entry) => ({ ...entry }));
