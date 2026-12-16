import type { Dependency, DependencyEcosystem, DependencyReport, RepositoryDef, SystemDef, Vulnerability, VulnerabilitySeverity } from '../model';

/**
 * As bibliotecas velhas ou com falha conhecida, por sistema: o app lê os
 * arquivos de dependências de cada repositório (package.json, .csproj,
 * requirements.txt, go.mod), pergunta a versão mais nova a quem publica e as
 * falhas conhecidas à base OSV, e um agente atualiza numa branch à parte,
 * roda os testes depois de cada uma e só leva ao pull request o que passou.
 *
 * Aqui ficam as regras, sem rede nem disco: ler e reescrever os arquivos,
 * comparar versões e escolher o que atualizar.
 */

/** Uma biblioteca como o arquivo a declara. */
export interface DeclaredDependency {
  name: string;
  ecosystem: DependencyEcosystem;
  /** A versão exata em uso (do lock, quando há; senão, a do arquivo sem o ^ ou ~). */
  current: string;
  dev?: boolean;
}

/** Os arquivos de dependências que o app sabe ler. */
export function manifestKind(path: string): DependencyEcosystem | undefined {
  const name = path.replaceAll('\\', '/').split('/').pop()!.toLowerCase();
  if (name === 'package.json') return 'npm';
  if (name.endsWith('.csproj') || name.endsWith('.fsproj') || name.endsWith('.vbproj') || name === 'directory.packages.props') return 'nuget';
  if (name === 'requirements.txt' || /^requirements[-.\w]*\.txt$/.test(name)) return 'pypi';
  if (name === 'go.mod') return 'go';
  return undefined;
}

const SEMVER = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?([-+][0-9A-Za-z.+-]*)?$/;

/** A versão exata de um intervalo simples ("^1.2.3" → 1.2.3). Um intervalo que não dá para ler (git, *, workspace) fica de fora. */
export function versionOfRange(range: string): string | undefined {
  const trimmed = range.trim().replace(/^[\^~=v]+|^>=\s*/g, '');
  if (!SEMVER.test(trimmed)) return undefined;
  return trimmed.replace(/^v/, '');
}

/** package.json: dependencies e devDependencies, com a versão do package-lock.json quando ele vem junto. */
export function parsePackageJson(text: string, lock?: string): DeclaredDependency[] {
  let manifest: Record<string, unknown>;
  try {
    manifest = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return [];
  }
  let locked: Record<string, { version?: string }> = {};
  if (lock) {
    try {
      locked = ((JSON.parse(lock) as { packages?: Record<string, { version?: string }> }).packages ?? {}) as Record<string, { version?: string }>;
    } catch {
      locked = {};
    }
  }
  const out: DeclaredDependency[] = [];
  for (const [field, dev] of [['dependencies', false], ['devDependencies', true]] as const) {
    const listed = manifest[field];
    if (!listed || typeof listed !== 'object') continue;
    for (const [name, range] of Object.entries(listed as Record<string, unknown>)) {
      if (typeof range !== 'string' || out.some((each) => each.name === name)) continue;
      const exact = locked[`node_modules/${name}`]?.version ?? versionOfRange(range);
      if (exact && SEMVER.test(exact)) out.push({ name, ecosystem: 'npm', current: exact, ...(dev ? { dev: true } : {}) });
    }
  }
  return out;
}

/** .csproj (e Directory.Packages.props): cada PackageReference/PackageVersion com Version, no atributo ou dentro. */
export function parseCsproj(text: string): DeclaredDependency[] {
  const out: DeclaredDependency[] = [];
  const tag = /<Package(?:Reference|Version)\b([^>]*?)(\/>|>([\s\S]*?)<\/Package(?:Reference|Version)>)/g;
  for (const match of text.matchAll(tag)) {
    const attributes = match[1] ?? '';
    const name = /\b(?:Include|Update)\s*=\s*"([^"]+)"/.exec(attributes)?.[1];
    const version = /\bVersion\s*=\s*"([^"]+)"/.exec(attributes)?.[1] ?? /<Version>\s*([^<\s]+)\s*<\/Version>/.exec(match[3] ?? '')?.[1];
    const exact = version ? versionOfRange(version.replace(/^\[|\]$/g, '')) : undefined;
    if (name && exact && !out.some((each) => each.name.toLowerCase() === name.toLowerCase())) out.push({ name, ecosystem: 'nuget', current: exact });
  }
  return out;
}

/** requirements.txt: só as linhas com a versão presa (nome==1.2.3). */
export function parseRequirements(text: string): DeclaredDependency[] {
  const out: DeclaredDependency[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const match = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]*\])?\s*==\s*([0-9][0-9A-Za-z.+-]*)\s*(?:;.*)?$/.exec(line);
    if (match && !out.some((each) => each.name.toLowerCase() === match[1]!.toLowerCase())) out.push({ name: match[1]!, ecosystem: 'pypi', current: match[2]! });
  }
  return out;
}

/** go.mod: o que está em require, sem as indiretas. */
export function parseGoMod(text: string): DeclaredDependency[] {
  const out: DeclaredDependency[] = [];
  const add = (line: string): void => {
    if (/\/\/\s*indirect/.test(line)) return;
    const match = /^\s*([^\s]+)\s+(v[0-9][^\s]*)/.exec(line);
    if (match && !out.some((each) => each.name === match[1])) out.push({ name: match[1]!, ecosystem: 'go', current: match[2]! });
  };
  for (const block of text.matchAll(/^require\s*\(([\s\S]*?)^\)/gm)) for (const line of block[1]!.split(/\r?\n/)) add(line);
  for (const single of text.matchAll(/^require\s+([^(\s].*)$/gm)) add(single[1]!);
  return out;
}

/** Um arquivo de dependências, lido conforme o tipo dele. */
export function parseManifest(path: string, text: string, lock?: string): DeclaredDependency[] {
  switch (manifestKind(path)) {
    case 'npm':
      return parsePackageJson(text, lock);
    case 'nuget':
      return parseCsproj(text);
    case 'pypi':
      return parseRequirements(text);
    case 'go':
      return parseGoMod(text);
    default:
      return [];
  }
}

/** As partes de uma versão: 1.2.3-beta → [1, 2, 3] e "-beta". */
function partsOf(version: string): { numbers: [number, number, number]; pre: string } | undefined {
  const match = SEMVER.exec(version.trim());
  if (!match) return undefined;
  return { numbers: [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)], pre: match[4]?.startsWith('-') ? match[4] : '' };
}

/** Negativo quando `a` é mais velha que `b`. Uma pré-versão vem antes da versão dela. */
export function compareVersions(a: string, b: string): number {
  const left = partsOf(a);
  const right = partsOf(b);
  if (!left || !right) return a.localeCompare(b);
  for (let index = 0; index < 3; index += 1) {
    const diff = left.numbers[index]! - right.numbers[index]!;
    if (diff !== 0) return diff;
  }
  if (left.pre === right.pre) return 0;
  if (!left.pre) return 1;
  if (!right.pre) return -1;
  return left.pre.localeCompare(right.pre);
}

export const isPrerelease = (version: string): boolean => Boolean(partsOf(version)?.pre);

/** O quanto `current` está atrás de `latest`, ou nada quando está em dia. */
export function behindOf(current: string, latest: string | undefined): Dependency['behind'] {
  if (!latest || compareVersions(current, latest) >= 0) return undefined;
  const a = partsOf(current)?.numbers;
  const b = partsOf(latest)?.numbers;
  if (!a || !b) return undefined;
  if (b[0] !== a[0]) return 'major';
  if (b[1] !== a[1]) return 'minor';
  return 'patch';
}

const SEVERITY_ORDER: Record<VulnerabilitySeverity, number> = { critical: 0, high: 1, medium: 2, low: 3, unknown: 4 };

/** A mais grave das falhas, ou nada. */
export function worstOf(vulnerabilities: readonly Vulnerability[]): VulnerabilitySeverity | undefined {
  return [...vulnerabilities].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])[0]?.severity;
}

/** A gravidade numa resposta da OSV: o que o GitHub diz (MODERATE é média), ou a nota CVSS quando só ela vem. */
export function severityOf(raw: { database_specific?: { severity?: unknown }; severity?: Array<{ type?: string; score?: string }> }): VulnerabilitySeverity {
  const said = String(raw.database_specific?.severity ?? '').toUpperCase();
  if (said === 'CRITICAL') return 'critical';
  if (said === 'HIGH') return 'high';
  if (said === 'MODERATE' || said === 'MEDIUM') return 'medium';
  if (said === 'LOW') return 'low';
  const score = raw.severity?.map((each) => Number(/^(\d+(?:\.\d+)?)$/.exec(each.score ?? '')?.[1])).find((each) => Number.isFinite(each));
  if (score === undefined) return 'unknown';
  return score >= 9 ? 'critical' : score >= 7 ? 'high' : score >= 4 ? 'medium' : 'low';
}

/** A primeira versão sem a falha, para a versão em uso, numa resposta da OSV. */
export function fixedInOf(raw: { affected?: Array<{ package?: { name?: string }; ranges?: Array<{ events?: Array<{ fixed?: string }> }> }> }, name: string, current: string): string | undefined {
  const fixes = (raw.affected ?? [])
    .filter((each) => !each.package?.name || each.package.name.toLowerCase() === name.toLowerCase())
    .flatMap((each) => each.ranges ?? [])
    .flatMap((range) => range.events ?? [])
    .flatMap((event) => (event.fixed ? [event.fixed] : []))
    .filter((fixed) => compareVersions(fixed, current) > 0)
    .sort(compareVersions);
  return fixes[0];
}

/** As que pedem atenção primeiro: com falha (da mais grave), depois as muito atrás, depois as um pouco atrás. */
export function sortDependencies(items: readonly Dependency[]): Dependency[] {
  const rank = (item: Dependency): number => {
    const worst = worstOf(item.vulnerabilities);
    if (worst) return SEVERITY_ORDER[worst];
    return item.behind === 'major' ? 10 : item.behind === 'minor' ? 11 : item.behind === 'patch' ? 12 : 20;
  };
  return [...items].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/** Só as que pedem algo: com falha ou atrás da mais nova. */
export const needsAttention = (item: Dependency): boolean => item.vulnerabilities.length > 0 || item.behind !== undefined;

/** Uma atualização para o agente fazer. */
export interface DependencyBump {
  name: string;
  ecosystem: DependencyEcosystem;
  manifest: string;
  from: string;
  to: string;
}

/**
 * Para que versão ir: com falha, a primeira sem ela (ou a mais nova); sem
 * falha, a mais nova. Uma major (que costuma quebrar) só quando a pessoa
 * escolher, ou quando é o único jeito de sair de uma falha.
 */
export function targetOf(item: Dependency, allowMajor: boolean): string | undefined {
  const fixed = item.vulnerabilities
    .map((each) => each.fixedIn)
    .filter((each): each is string => Boolean(each))
    .sort(compareVersions)
    .pop();
  if (item.vulnerabilities.length > 0) {
    if (fixed && compareVersions(fixed, item.current) > 0) return fixed;
    return item.latest && compareVersions(item.latest, item.current) > 0 ? item.latest : undefined;
  }
  if (!item.behind || !item.latest) return undefined;
  if (item.behind === 'major' && !allowMajor) return undefined;
  return item.latest;
}

/** O que o agente atualiza quando a pessoa não escolheu: as com falha e as atrás sem mudar a major. */
export function defaultBumps(report: Pick<DependencyReport, 'items'>, chosen?: readonly string[]): DependencyBump[] {
  const wanted = chosen ? new Set(chosen) : undefined;
  return report.items.flatMap((item) => {
    if (wanted && !wanted.has(item.name)) return [];
    const to = targetOf(item, Boolean(wanted));
    return to ? [{ name: item.name, ecosystem: item.ecosystem, manifest: item.manifest, from: item.current, to }] : [];
  });
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * O arquivo com a nova versão de uma biblioteca, mudando só ela: o ^ ou ~ do
 * package.json fica, o resto do arquivo fica como estava. Sem achar onde
 * mudar, volta igual.
 */
export function bumpManifest(text: string, ecosystem: DependencyEcosystem, name: string, to: string): string {
  const quoted = escapeRegExp(name);
  switch (ecosystem) {
    case 'npm':
      return text.replace(new RegExp(`("${quoted}"\\s*:\\s*")([\\^~]?)(?:>=\\s*)?v?[0-9][^"]*(")`, 'g'), (_all, start: string, prefix: string, end: string) => `${start}${prefix}${to}${end}`);
    case 'nuget':
      return text
        .replace(new RegExp(`(<Package(?:Reference|Version)\\b[^>]*?\\b(?:Include|Update)\\s*=\\s*"${quoted}"[^>]*?\\bVersion\\s*=\\s*")[^"]*(")`, 'gi'), `$1${to}$2`)
        .replace(new RegExp(`(<Package(?:Reference|Version)\\b[^>]*?\\bVersion\\s*=\\s*")[^"]*("[^>]*?\\b(?:Include|Update)\\s*=\\s*"${quoted}")`, 'gi'), `$1${to}$2`)
        .replace(new RegExp(`(<Package(?:Reference|Version)\\b[^>]*?\\b(?:Include|Update)\\s*=\\s*"${quoted}"[^>]*>\\s*<Version>)[^<]*(</Version>)`, 'gi'), `$1${to}$2`);
    case 'pypi':
      return text.replace(new RegExp(`^(\\s*${quoted}(?:\\[[^\\]]*\\])?\\s*==\\s*)[0-9][0-9A-Za-z.+-]*`, 'gim'), `$1${to}`);
    case 'go':
      return text.replace(new RegExp(`^(\\s*(?:require\\s+)?${quoted}\\s+)v[0-9][^\\s]*`, 'gm'), `$1${to}`);
  }
}

/** Os números de um sistema: quantas com falha, quantas atrás. */
export function countsOf(reports: readonly DependencyReport[]): { vulnerable: number; outdated: number; critical: number } {
  const items = reports.flatMap((report) => report.items);
  return {
    vulnerable: items.filter((item) => item.vulnerabilities.length > 0).length,
    critical: items.filter((item) => ['critical', 'high'].includes(worstOf(item.vulnerabilities) ?? '')).length,
    outdated: items.filter((item) => item.vulnerabilities.length === 0 && item.behind !== undefined).length,
  };
}

/** Um repositório de um projeto, com a última conferida dele. */
export interface DependencyRow {
  repository: RepositoryDef;
  report?: DependencyReport;
}

/** Um projeto (sistema) na tela de bibliotecas: os repositórios dele e o que somam. */
export interface DependencyProject {
  system: SystemDef;
  rows: DependencyRow[];
  counts: { vulnerable: number; outdated: number; critical: number };
  /** Algum repositório não deu para conferir (não clonado, erro). */
  problem: boolean;
  checkedAt?: string;
}

/** 0 = falha crítica ou alta, 1 = outra falha, 2 = desatualizada, 3 = não conferiu, 4 = em dia, 5 = nunca conferido. */
export function dependencyRank(report: DependencyReport | undefined): number {
  if (!report) return 5;
  const counts = countsOf([report]);
  if (counts.critical > 0) return 0;
  if (counts.vulnerable > 0) return 1;
  if (counts.outdated > 0) return 2;
  if (report.status === 'failed' || report.status === 'not-cloned') return 3;
  return 4;
}

/** Se o projeto pede atenção: falha, desatualizada ou algo que não deu para conferir. */
export const projectNeedsAttention = (project: DependencyProject): boolean => project.counts.vulnerable + project.counts.outdated > 0 || project.problem;

/**
 * Os projetos com os seus repositórios, o que mais pede atenção primeiro (nos
 * projetos e dentro de cada um). Um repositório em dois sistemas aparece só no
 * primeiro, para não conferir nem contar duas vezes.
 */
export function dependencyProjects(
  snapshot: {
    systems: readonly SystemDef[];
    repositories: readonly RepositoryDef[];
    dependencies?: readonly DependencyReport[];
  },
  systemId: string | null,
): DependencyProject[] {
  const seen = new Set<string>();
  const reports = snapshot.dependencies ?? [];
  const projects: DependencyProject[] = [];
  for (const system of snapshot.systems) {
    if (systemId && system.id !== systemId) continue;
    const rows: DependencyRow[] = [];
    for (const id of system.repositoryIds) {
      const repository = snapshot.repositories.find((each) => each.id === id);
      if (!repository || seen.has(id)) continue;
      seen.add(id);
      const report = reports.find((each) => each.repositoryId === id);
      rows.push(report ? { repository, report } : { repository });
    }
    if (rows.length === 0) continue;
    rows.sort((a, b) => dependencyRank(a.report) - dependencyRank(b.report) || a.repository.name.localeCompare(b.repository.name, 'pt-BR'));
    const checked = rows
      .map((row) => row.report?.checkedAt)
      .filter((each): each is string => Boolean(each))
      .sort();
    const checkedAt = checked.at(-1);
    projects.push({
      system,
      rows,
      counts: countsOf(rows.flatMap((row) => (row.report ? [row.report] : []))),
      problem: rows.some((row) => row.report?.status === 'failed' || row.report?.status === 'not-cloned'),
      ...(checkedAt ? { checkedAt } : {}),
    });
  }
  const weight = (project: DependencyProject): number => Math.min(...project.rows.map((row) => dependencyRank(row.report)));
  return projects.sort((a, b) => weight(a) - weight(b) || a.system.name.localeCompare(b.system.name, 'pt-BR'));
}

/** Uma conferida com mais de um dia já pede outra. */
export const CHECK_EVERY_MS = 24 * 3_600_000;

export function wantsCheck(report: DependencyReport | undefined, now: Date): boolean {
  if (!report) return true;
  if (report.status === 'checking' || report.update?.status === 'running') return false;
  return !report.checkedAt || now.getTime() - new Date(report.checkedAt).getTime() > CHECK_EVERY_MS;
}

/** O nome da branch do agente: "maestro/dependencias-2026-12-12". */
export function updateBranchName(now: Date): string {
  return `maestro/dependencias-${now.toISOString().slice(0, 10)}-${now.toISOString().slice(11, 16).replace(':', '')}`;
}
