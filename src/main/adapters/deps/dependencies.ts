import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import type { Dependency, DependencyEcosystem, Vulnerability } from '@shared/domain/model';
import type { DependencyService } from '@shared/application/ports';
import { behindOf, compareVersions, fixedInOf, isPrerelease, manifestKind, parseManifest, severityOf } from '@shared/domain/delivery/dependencies';
import type { DeclaredDependency } from '@shared/domain/delivery/dependencies';

/**
 * As bibliotecas de um clone, de verdade: os arquivos de dependências achados
 * nas pastas do repositório (sem node_modules, bin, obj...), a versão mais
 * nova de cada biblioteca perguntada a quem publica (registry do npm, NuGet,
 * PyPI, proxy do Go) e as falhas conhecidas perguntadas à OSV (osv.dev, a
 * base aberta do Google que junta GitHub Advisories, NuGet, PyPI e Go).
 *
 * Só lê. Vai à internet pela mesma sessão de rede do resto do app (o proxy da
 * empresa vale). Nada do código vai junto: só os nomes e as versões.
 */

export interface DependencyServiceOptions {
  fetch: typeof fetch;
  note?: (what: string, detail?: Record<string, unknown>) => void;
  /** Onde perguntar; os testes apontam para um servidor de mentira. */
  endpoints?: Partial<typeof ENDPOINTS>;
}

const ENDPOINTS = {
  npm: 'https://registry.npmjs.org',
  nuget: 'https://api.nuget.org/v3-flatcontainer',
  pypi: 'https://pypi.org/pypi',
  go: 'https://proxy.golang.org',
  osv: 'https://api.osv.dev/v1',
};

/** As pastas que nunca têm o arquivo de dependências do próprio projeto. */
const SKIP = new Set(['node_modules', '.git', 'bin', 'obj', 'dist', 'build', 'out', 'vendor', '.venv', 'venv', '__pycache__', 'coverage', 'packages', '.next', '.nuxt', 'target']);
const MAX_DEPTH = 4;
const MAX_MANIFESTS = 20;
/** Quantos pedidos de uma vez a quem publica. */
const PARALLEL = 6;
/** Quantas falhas detalhadas, no máximo, por conferida. */
const MAX_VULN_DETAILS = 60;
const TIMEOUT_MS = 15_000;
/** A versão mais nova de uma biblioteca é lembrada por este tempo. */
const LATEST_KEEP_MS = 6 * 3_600_000;

const OSV_ECOSYSTEM: Record<DependencyEcosystem, string> = { npm: 'npm', nuget: 'NuGet', pypi: 'PyPI', go: 'Go' };

/** Os arquivos de dependências de um clone, relativos a ele. */
export async function findManifests(root: string): Promise<string[]> {
  const found: string[] = [];
  async function walk(folder: string, depth: number): Promise<void> {
    if (depth > MAX_DEPTH || found.length >= MAX_MANIFESTS) return;
    let entries;
    try {
      entries = await readdir(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (found.length >= MAX_MANIFESTS) return;
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name.toLowerCase()) && !entry.name.startsWith('.')) await walk(path, depth + 1);
      } else if (entry.isFile() && manifestKind(entry.name)) {
        found.push(relative(root, path).replaceAll('\\', '/'));
      }
    }
  }
  await walk(root, 0);
  return found;
}

/** Um pedaço do caminho de um módulo Go no proxy: maiúsculas viram "!" e a minúscula. */
const goEscape = (module: string): string => module.replace(/[A-Z]/g, (letter) => `!${letter.toLowerCase()}`);

/** Roda `work` em cada item, alguns de cada vez. */
async function pool<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        out[index] = await work(items[index]!);
      }
    }),
  );
  return out;
}

export function createDependencyService(options: DependencyServiceOptions): DependencyService {
  const at = { ...ENDPOINTS, ...options.endpoints };
  const note = options.note ?? (() => undefined);
  const latestKnown = new Map<string, { at: number; version?: string }>();

  async function getJson<T>(url: string, init: RequestInit = {}, signal?: AbortSignal): Promise<T | undefined> {
    const started = Date.now();
    const signals = [AbortSignal.timeout(TIMEOUT_MS), ...(signal ? [signal] : [])];
    const response = await options.fetch(url, { ...init, headers: { accept: 'application/json', ...(init.headers ?? {}) }, signal: AbortSignal.any(signals) });
    // Só para onde foi e como terminou: nunca o que veio.
    note('dependencies', { host: new URL(url).host, status: response.status, ms: Date.now() - started });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`${new URL(url).host}: HTTP ${response.status}`);
    return (await response.json()) as T;
  }

  /** A versão estável mais nova, como quem publica diz. */
  async function latestOf(dependency: DeclaredDependency, signal?: AbortSignal): Promise<string | undefined> {
    const key = `${dependency.ecosystem}:${dependency.name.toLowerCase()}`;
    const known = latestKnown.get(key);
    if (known && Date.now() - known.at < LATEST_KEEP_MS) return known.version;
    let version: string | undefined;
    try {
      switch (dependency.ecosystem) {
        case 'npm': {
          const answer = await getJson<{ version?: string }>(`${at.npm}/${dependency.name.replace('/', '%2F')}/latest`, {}, signal);
          version = answer?.version;
          break;
        }
        case 'nuget': {
          const answer = await getJson<{ versions?: string[] }>(`${at.nuget}/${encodeURIComponent(dependency.name.toLowerCase())}/index.json`, {}, signal);
          version = (answer?.versions ?? []).filter((each) => !isPrerelease(each)).sort(compareVersions).pop();
          break;
        }
        case 'pypi': {
          const answer = await getJson<{ info?: { version?: string } }>(`${at.pypi}/${encodeURIComponent(dependency.name)}/json`, {}, signal);
          version = answer?.info?.version;
          break;
        }
        case 'go': {
          const answer = await getJson<{ Version?: string }>(`${at.go}/${goEscape(dependency.name)}/@latest`, {}, signal);
          version = answer?.Version;
          break;
        }
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      // Quem publica não respondeu: a biblioteca aparece sem a versão mais nova, e as falhas ainda são conferidas.
      return known?.version;
    }
    latestKnown.set(key, { at: Date.now(), ...(version ? { version } : {}) });
    return version;
  }

  /** As falhas conhecidas de cada biblioteca, na versão em uso. */
  async function vulnerabilitiesOf(declared: readonly DeclaredDependency[], signal?: AbortSignal): Promise<Vulnerability[][]> {
    if (declared.length === 0) return [];
    const queries = declared.map((each) => ({ package: { name: each.name, ecosystem: OSV_ECOSYSTEM[each.ecosystem] }, version: each.ecosystem === 'go' ? each.current.replace(/^v/, '') : each.current }));
    const ids: string[][] = [];
    for (let start = 0; start < queries.length; start += 500) {
      const answer = await getJson<{ results?: Array<{ vulns?: Array<{ id?: string }> }> }>(
        `${at.osv}/querybatch`,
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ queries: queries.slice(start, start + 500) }) },
        signal,
      );
      for (const result of answer?.results ?? []) ids.push((result.vulns ?? []).flatMap((vuln) => (vuln.id ? [vuln.id] : [])));
    }
    const unique = [...new Set(ids.flat())].slice(0, MAX_VULN_DETAILS);
    type OsvVuln = Parameters<typeof severityOf>[0] & Parameters<typeof fixedInOf>[0] & { id?: string; summary?: string; details?: string; aliases?: string[] };
    const details = new Map<string, OsvVuln>();
    await pool(unique, async (id) => {
      const vuln = await getJson<OsvVuln>(`${at.osv}/vulns/${encodeURIComponent(id)}`, {}, signal).catch(() => undefined);
      if (vuln) details.set(id, vuln);
    });
    return declared.map((dependency, index) =>
      (ids[index] ?? []).map((id): Vulnerability => {
        const vuln = details.get(id);
        const fixedIn = vuln ? fixedInOf(vuln, dependency.name, dependency.ecosystem === 'go' ? dependency.current.replace(/^v/, '') : dependency.current) : undefined;
        return {
          id,
          severity: vuln ? severityOf(vuln) : 'unknown',
          ...(vuln?.summary ? { summary: vuln.summary.slice(0, 200) } : {}),
          ...(fixedIn ? { fixedIn: dependency.ecosystem === 'go' && !fixedIn.startsWith('v') ? `v${fixedIn}` : fixedIn } : {}),
          url: `https://osv.dev/vulnerability/${encodeURIComponent(id)}`,
        };
      }),
    );
  }

  return {
    async check({ path, signal }) {
      const manifests = await findManifests(path);
      const declared: Array<DeclaredDependency & { manifest: string }> = [];
      for (const manifest of manifests) {
        const text = await readFile(join(path, manifest), 'utf8').catch(() => '');
        const lock = manifestKind(manifest) === 'npm' ? await readFile(join(path, dirname(manifest), 'package-lock.json'), 'utf8').catch(() => undefined) : undefined;
        for (const each of parseManifest(manifest, text, lock)) {
          // A mesma biblioteca em dois projetos do repositório aparece uma vez por arquivo: cada um atualiza o seu.
          declared.push({ ...each, manifest });
        }
      }
      const [latest, vulnerabilities] = await Promise.all([pool(declared, (each) => latestOf(each, signal)), vulnerabilitiesOf(declared, signal)]);
      const items: Dependency[] = declared.map((each, index) => {
        const newest = latest[index];
        const behind = behindOf(each.current, newest);
        return {
          name: each.name,
          ecosystem: each.ecosystem,
          manifest: each.manifest,
          current: each.current,
          ...(newest ? { latest: newest } : {}),
          ...(behind ? { behind } : {}),
          vulnerabilities: vulnerabilities[index] ?? [],
          ...(each.dev ? { dev: true } : {}),
        };
      });
      return { items, manifests };
    },
  };
}
