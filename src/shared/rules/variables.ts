import type { Variable } from '../domain';

/**
 * The values the app uses to connect, shown in Ajustes › Administração like
 * the variables of an `.env` file. The "Conectar" buttons fill in what they
 * find; the person can change any of them by hand.
 *
 * Secrets (tokens, a proxy that may carry a password) go one way: they are
 * kept encrypted by the desktop app and never come back to the screen, to a
 * copied configuration or to a diagnostic.
 */

export type VariableKind = 'url' | 'org' | 'guid' | 'folder' | 'file' | 'text' | 'number' | 'secret';
export type VariableGroup = 'azure' | 'repos' | 'copilot' | 'microsoft' | 'local-ai' | 'network';

export interface VariableDef {
  name: string;
  group: VariableGroup;
  kind: VariableKind;
  secret: boolean;
  /** Used while nobody gave a value. */
  fallback?: string;
  /** What a value looks like, shown in the empty field. */
  example?: string;
  /** For numbers: the smallest one accepted. */
  min?: number;
}

export const VARIABLES: readonly VariableDef[] = [
  { name: 'AZURE_DEVOPS_ORG', group: 'azure', kind: 'org', secret: false, example: 'https://dev.azure.com/empresa' },
  { name: 'AZURE_TENANT_ID', group: 'azure', kind: 'guid', secret: false, example: '00000000-0000-0000-0000-000000000000' },
  { name: 'AZURE_DEVOPS_PAT', group: 'azure', kind: 'secret', secret: true },
  { name: 'PASTA_REPOSITORIOS', group: 'repos', kind: 'folder', secret: false, example: 'C:\\src' },
  { name: 'COPILOT_GITHUB_TOKEN', group: 'copilot', kind: 'secret', secret: true },
  { name: 'COPILOT_MOTOR', group: 'copilot', kind: 'file', secret: false, example: 'C:\\copilot\\copilot-runtime.exe' },
  { name: 'COPILOT_MODELO', group: 'copilot', kind: 'text', secret: false, fallback: 'auto' },
  // The AI engine refuses a ceiling under 30 credits.
  { name: 'COPILOT_LIMITE_CREDITOS', group: 'copilot', kind: 'number', secret: false, fallback: '50', min: 30 },
  // What Automático may spend in a day: about what a Copilot Business seat gives per working day (1,900 a month).
  { name: 'COPILOT_LIMITE_DIA', group: 'copilot', kind: 'number', secret: false, fallback: '100', min: 30 },
  { name: 'GITHUB_HOST', group: 'copilot', kind: 'url', secret: false, example: 'https://empresa.ghe.com' },
  // The app the company's IT registered for Harness to read the calendar. The directory is AZURE_TENANT_ID's.
  { name: 'M365_CLIENT_ID', group: 'microsoft', kind: 'guid', secret: false, example: '00000000-0000-0000-0000-000000000000' },
  // The local AI's model files, where the IT team left them (used as they are, without a copy).
  { name: 'IA_LOCAL_MODELO', group: 'local-ai', kind: 'file', secret: false, example: 'C:\\modelos\\Qwen3.5-4B-Q4_K_M.gguf' },
  { name: 'IA_LOCAL_BUSCA', group: 'local-ai', kind: 'file', secret: false, example: 'C:\\modelos\\Qwen3-Embedding-0.6B-Q8_0.gguf' },
  { name: 'IA_LOCAL_VOZ', group: 'local-ai', kind: 'file', secret: false, example: 'C:\\modelos\\ggml-small-q8_0.bin' },
  { name: 'HTTPS_PROXY', group: 'network', kind: 'secret', secret: true },
];

export const VARIABLE_GROUPS: readonly VariableGroup[] = ['azure', 'repos', 'copilot', 'microsoft', 'local-ai', 'network'];

const BY_NAME = new Map(VARIABLES.map((variable) => [variable.name, variable]));

export function variableDef(name: string): VariableDef | undefined {
  return BY_NAME.get(name);
}

/** What was given for a variable that is not secret, and by whom. */
export interface KeptValue {
  value: string;
  source: 'you' | 'connect';
}

/**
 * The list the screen shows: every variable, with its value (or that a secret
 * is set), and where the value came from.
 */
export function variablesOf(kept: Readonly<Record<string, KeptValue>>, secretsSet: ReadonlySet<string>): Variable[] {
  return VARIABLES.map((def): Variable => {
    if (def.secret) return { name: def.name, set: secretsSet.has(def.name), source: secretsSet.has(def.name) ? 'you' : 'default' };
    const given = kept[def.name];
    if (given) return { name: def.name, value: given.value, set: true, source: given.source };
    return def.fallback === undefined
      ? { name: def.name, set: false, source: 'default' }
      : { name: def.name, value: def.fallback, set: true, source: 'default' };
  });
}

/** The value in use for a variable that is not secret: what was given, or its fallback. */
export function variableValue(variables: readonly Variable[], name: string): string | undefined {
  const found = variables.find((variable) => variable.name === name);
  return found?.value ?? variableDef(name)?.fallback;
}

export type VariableProblem = 'unknown' | 'secret' | 'empty' | 'not-an-address' | 'not-an-id' | 'not-a-number';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** An organization's own name: letters, digits and hyphens, as Azure DevOps allows. */
const ORG_NAME = /^[a-z0-9][a-z0-9-]{0,49}$/i;

/** Addresses the app may talk to. Plain http only on this computer, for tests. */
function address(value: string): URL | null {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return url;
    if (url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost')) return url;
  } catch {
    // Not an address at all.
  }
  return null;
}

/**
 * The organization's address, however it was written: the address from the
 * browser, the old `empresa.visualstudio.com`, or just the name.
 */
export function organizationUrl(value: string): string | null {
  const given = value.trim().replace(/\/+$/, '');
  if (ORG_NAME.test(given)) return `https://dev.azure.com/${given.toLowerCase()}`;
  const url = address(given.includes('://') ? given : `https://${given}`);
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  const [first] = url.pathname.split('/').filter(Boolean);
  if (host === 'dev.azure.com') return first && ORG_NAME.test(first) ? `https://dev.azure.com/${first.toLowerCase()}` : null;
  const old = /^([a-z0-9][a-z0-9-]*)\.visualstudio\.com$/.exec(host);
  if (old) return `https://dev.azure.com/${old[1]}`;
  // Anything else (a stand-in server in tests, a proxy in front of Azure DevOps Server) is kept as written.
  return first ? `${url.origin}/${first}` : null;
}

/**
 * Checks a value the person typed and puts it in its usual shape. Secrets are
 * not checked here: they go straight to the desktop app.
 */
export function checkVariable(name: string, raw: string): { value: string } | { problem: VariableProblem } {
  const def = variableDef(name);
  if (!def) return { problem: 'unknown' };
  if (def.secret) return { problem: 'secret' };
  const value = raw.trim().replace(/^["']|["']$/g, '');
  if (!value) return { problem: 'empty' };
  switch (def.kind) {
    case 'org': {
      const url = organizationUrl(value);
      return url ? { value: url } : { problem: 'not-an-address' };
    }
    case 'url': {
      const url = address(value.includes('://') ? value : `https://${value}`);
      return url ? { value: url.origin } : { problem: 'not-an-address' };
    }
    case 'guid':
      return GUID.test(value) ? { value: value.toLowerCase() } : { problem: 'not-an-id' };
    case 'number': {
      const number = Number(value);
      return Number.isInteger(number) && number >= (def.min ?? 1) && number <= 10_000 ? { value: String(number) } : { problem: 'not-a-number' };
    }
    default:
      return { value };
  }
}

const HEADER = '# Harness: configuração de conexão (sem tokens)';

/**
 * The configuration to hand to a colleague: only variables that are not
 * secret and that somebody gave a value to. Built from the list of what may
 * leave, never from "everything but the secrets".
 */
export function exportVariables(variables: readonly Variable[]): string {
  const lines = VARIABLES.filter((def) => !def.secret).flatMap((def) => {
    const found = variables.find((variable) => variable.name === def.name);
    return found && found.source !== 'default' && found.value !== undefined ? [`${def.name}=${found.value}`] : [];
  });
  return `${[HEADER, ...lines].join('\n')}\n`;
}

export interface ImportedVariables {
  /** Checked and in their usual shape, ready to keep. */
  values: Record<string, string>;
  /** Names that were left out: unknown, secret, or with a value that does not fit. */
  skipped: string[];
}

/** Reads a configuration somebody copied (or a `.env` file). Secrets in it are left out. */
export function importVariables(text: string): ImportedVariables {
  const values: Record<string, string> = {};
  const skipped: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed);
    if (!match) continue;
    const [, name = '', raw = ''] = match;
    const checked = checkVariable(name, raw);
    if ('value' in checked) values[name] = checked.value;
    else skipped.push(name);
  }
  return { values, skipped };
}
