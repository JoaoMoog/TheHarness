import type { AuditEntry, CommitRef, Release, ReleaseConsent, TaskDocument } from '../model';
import type { Snapshot } from '../snapshot';
import type { RiskFile } from './risk';
import { sensitiveKindOf } from './risk';
import { stageForEnvironment } from './pipeline';

/**
 * "O que sobe": tudo o que uma Subida leva para produção, por repositório. O
 * Git diz os arquivos que mudam entre produção e o commit guardado; dos
 * arquivos de dependências (package.json, .csproj, requirements.txt, go.mod)
 * sai a lista dos pacotes que entram, mudam de versão ou saem. Puro: quem lê o
 * Git é o adaptador.
 */

/** Um pacote de dependência que muda com a Subida. */
export interface PackageChange {
  /** O arquivo onde ele está declarado ("src/Api/Api.csproj"). */
  manifest: string;
  name: string;
  change: 'added' | 'updated' | 'removed';
  from?: string;
  to?: string;
  /** Só de desenvolvimento (devDependencies): não vai para o servidor. */
  dev?: boolean;
}

/** Um arquivo de dependências como estava em produção e como fica com a Subida. Ausente: não existia. */
export interface ManifestPair {
  path: string;
  before?: string;
  after?: string;
}

/** O que a Subida leva num repositório. */
export interface ReleaseRepoContents {
  repository: string;
  /** Os arquivos que mudam, com as linhas, como o `git diff --numstat` conta. */
  files: RiskFile[];
  packages: PackageChange[];
  /** Os scripts de banco como ficam com a Subida (alguns, cortados), para a IA sugerir a volta. */
  scripts?: Array<{ path: string; text: string }>;
  /** Por que não deu para ler este repositório (sem clone neste computador, sem Git, sem rede). */
  problem?: 'no-clone' | 'no-git' | 'unreadable';
}

export interface ReleaseContents {
  releaseId: string;
  at: string;
  repositories: ReleaseRepoContents[];
}

/** Quantos arquivos de dependências o adaptador lê por repositório, no máximo. */
export const MANIFESTS_MAX = 20;

/** Quanto de cada script de banco o adaptador lê: o bastante para a IA e para o pacote H/N (maior que isso, o pacote avisa que veio cortado). */
export const DB_SCRIPT_CHARS = 20_000;

/** Os arquivos de dependências que o app sabe ler. Os de lock ficam de fora: mudam junto e repetem o mesmo. */
const MANIFEST = /(^|\/)(package\.json|[^/]+\.(cs|fs|vb)proj|directory\.packages\.props|packages\.config|requirements[^/]*\.txt|go\.mod)$/i;

export const isManifest = (path: string): boolean => MANIFEST.test(path) && !/(^|\/)node_modules\//.test(path);

type Versions = Map<string, { version: string; dev?: boolean }>;

function parsePackageJson(text: string): Versions {
  const found: Versions = new Map();
  try {
    const json = JSON.parse(text) as Record<string, unknown>;
    for (const [field, dev] of [['dependencies', false], ['optionalDependencies', false], ['peerDependencies', false], ['devDependencies', true]] as const) {
      const block = json[field];
      if (!block || typeof block !== 'object') continue;
      for (const [name, version] of Object.entries(block as Record<string, unknown>)) {
        if (typeof version !== 'string' || found.has(name)) continue;
        found.set(name, dev ? { version, dev } : { version });
      }
    }
  } catch {
    // Um package.json quebrado não tem pacotes para comparar.
  }
  return found;
}

/** `<PackageReference Include="X" Version="1.2" />`, `<PackageVersion …>`, `<Version>1.2</Version>` dentro, e o `packages.config` antigo. */
function parseDotnet(text: string): Versions {
  const found: Versions = new Map();
  const attribute = (tag: string, name: string): string | undefined => new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag)?.[1];
  for (const match of text.matchAll(/<(PackageReference|PackageVersion|package)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1\s*>)/gi)) {
    const attributes = match[2] ?? '';
    const name = attribute(attributes, 'Include') ?? attribute(attributes, 'Update') ?? attribute(attributes, 'id');
    if (!name) continue;
    const version = attribute(attributes, 'Version') ?? /<Version>\s*([^<]+?)\s*<\/Version>/i.exec(match[4] ?? '')?.[1] ?? '';
    const dev = /\bdevelopmentDependency\s*=\s*"true"/i.test(attributes) || /<PrivateAssets>\s*all\s*<\/PrivateAssets>/i.test(match[4] ?? '');
    found.set(name, dev ? { version, dev } : { version });
  }
  return found;
}

function parseRequirements(text: string): Versions {
  const found: Versions = new Map();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line || line.startsWith('-')) continue;
    const match = /^([A-Za-z0-9_.\-[\]]+)\s*(?:(==|>=|<=|~=|!=|>|<)\s*([^;\s]+))?/.exec(line);
    if (!match) continue;
    const version = match[3] ? (match[2] === '==' ? match[3] : `${match[2]}${match[3]}`) : '';
    found.set(match[1]!.toLowerCase(), { version });
  }
  return found;
}

function parseGoMod(text: string): Versions {
  const found: Versions = new Map();
  let inBlock = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (/^require\s*\($/.test(line)) {
      inBlock = true;
      continue;
    }
    if (inBlock && line === ')') {
      inBlock = false;
      continue;
    }
    const match = (inBlock ? /^(\S+)\s+(\S+)/ : /^require\s+(\S+)\s+(\S+)/).exec(line);
    if (match) found.set(match[1]!, { version: match[2]! });
  }
  return found;
}

function parseManifest(path: string, text: string | undefined): Versions {
  if (text === undefined) return new Map();
  const name = path.split('/').pop()!.toLowerCase();
  if (name === 'package.json') return parsePackageJson(text);
  if (name === 'go.mod') return parseGoMod(text);
  if (name.endsWith('.txt')) return parseRequirements(text);
  return parseDotnet(text);
}

/** Os pacotes que entram, mudam de versão ou saem de um arquivo de dependências. */
export function packageChanges(pair: ManifestPair): PackageChange[] {
  const before = parseManifest(pair.path, pair.before);
  const after = parseManifest(pair.path, pair.after);
  const changes: PackageChange[] = [];
  for (const [name, now] of after) {
    const old = before.get(name);
    const dev = now.dev ? { dev: true } : {};
    if (!old) changes.push({ manifest: pair.path, name, change: 'added', ...(now.version ? { to: now.version } : {}), ...dev });
    else if (old.version !== now.version) changes.push({ manifest: pair.path, name, change: 'updated', from: old.version, to: now.version, ...dev });
  }
  for (const [name, old] of before) {
    if (!after.has(name)) changes.push({ manifest: pair.path, name, change: 'removed', ...(old.version ? { from: old.version } : {}), ...(old.dev ? { dev: true } : {}) });
  }
  const order = { updated: 0, added: 1, removed: 2 } as const;
  return changes.sort((a, b) => Number(a.dev ?? false) - Number(b.dev ?? false) || order[a.change] - order[b.change] || a.name.localeCompare(b.name));
}

/** Os pacotes de vários arquivos de dependências, sem repetir o mesmo pacote com a mesma mudança. */
export function allPackageChanges(pairs: readonly ManifestPair[]): PackageChange[] {
  const seen = new Set<string>();
  return pairs.flatMap(packageChanges).filter((change) => {
    const key = `${change.name}|${change.change}|${change.from ?? ''}|${change.to ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Os scripts de banco que sobem: migrações, .sql, a pasta db. É onde uma Subida costuma precisar de cuidado. */
export const databaseFiles = (files: readonly RiskFile[]): RiskFile[] => files.filter((file) => sensitiveKindOf(file.path) === 'database');

/** Os arquivos de configuração e de infraestrutura que sobem. */
export const configFiles = (files: readonly RiskFile[]): RiskFile[] => files.filter((file) => {
  const kind = sensitiveKindOf(file.path);
  return kind === 'config' || kind === 'infra';
});

export interface ContentTotals {
  repositories: number;
  files: number;
  added: number;
  removed: number;
  packages: number;
  database: number;
}

export function contentTotals(contents: Pick<ReleaseContents, 'repositories'>): ContentTotals {
  const files = contents.repositories.flatMap((repository) => repository.files);
  return {
    repositories: contents.repositories.length,
    files: files.length,
    added: files.reduce((sum, file) => sum + file.added, 0),
    removed: files.reduce((sum, file) => sum + file.removed, 0),
    packages: contents.repositories.reduce((sum, repository) => sum + repository.packages.filter((change) => !change.dev).length, 0),
    database: databaseFiles(files).length,
  };
}

/**
 * Quem agendou a Subida, e quando: o primeiro registro do histórico com o nome
 * dela. `by` ausente é quem usa este computador.
 */
export function releaseScheduledBy(audit: readonly AuditEntry[], release: Pick<Release, 'name' | 'createdAt'>): { by?: string; at: string } {
  const first = audit
    .filter((entry) => entry.kind === 'release' && entry.release === release.name)
    .sort((a, b) => a.at.localeCompare(b.at))[0];
  if (!first) return { at: release.createdAt };
  return first.by ? { by: first.by, at: first.at } : { at: first.at };
}

/* ------------------------------------------------- a Subida, anotada */

/** Um card da Subida, com o que se precisa saber dele na hora de subir. */
export interface OutlineCard {
  taskId: string;
  cardId?: number;
  title: string;
  /** "Bug", "User Story"... */
  type?: string;
  url?: string;
  consent?: ReleaseConsent;
  /** Os anexos da tarefa: pacote de banco, roteiro de teste, mensagem ao cliente. */
  documents: TaskDocument[];
}

/** Um repositório da Subida: de onde para onde, o commit guardado, a pipeline e os commits por card. */
export interface OutlineRepository {
  repository: string;
  branch: string;
  base: string;
  commit?: string;
  mergeCommit?: string;
  pullRequestUrl?: string;
  /** A pipeline que publica em produção e a etapa dela. Ausente: ninguém publica sozinho. */
  pipeline?: { name: string; stage: string };
  picked: Array<{ taskId: string; title: string; commits: CommitRef[]; head?: string; taskBranch?: string }>;
  contents?: ReleaseRepoContents;
}

export interface ReleaseOutline {
  cards: OutlineCard[];
  repositories: OutlineRepository[];
  leftOut: Array<CommitRef & { repository: string }>;
  commits: number;
}

/** Tudo o que a Subida leva, por card e por repositório, a partir do que o app já sabe (e do Git, quando lido). */
export function releaseOutline(
  snapshot: Pick<Snapshot, 'tasks' | 'repositories' | 'pipelines'>,
  release: Pick<Release, 'taskIds' | 'branches'>,
  contents?: Pick<ReleaseContents, 'repositories'>,
): ReleaseOutline {
  const taskOf = (id: string) => snapshot.tasks.find((task) => task.id === id);
  const cards = release.taskIds.map((id): OutlineCard => {
    const task = taskOf(id);
    if (!task) return { taskId: id, title: id, documents: [] };
    const type = task.card?.type ?? task.cardType;
    return {
      taskId: id,
      ...(task.cardId === undefined ? {} : { cardId: task.cardId }),
      title: task.title,
      ...(type ? { type } : {}),
      ...(task.card?.url ? { url: task.card.url } : {}),
      ...(task.consent ? { consent: task.consent } : {}),
      documents: task.documents ?? [],
    };
  });
  const repositories = release.branches.map((branch): OutlineRepository => {
    const repository = snapshot.repositories.find((each) => each.name === branch.repository);
    const pipelines = repository ? snapshot.pipelines.filter((each) => each.repositoryId === repository.id) : [];
    const pipeline = pipelines.find((each) => each.azureId !== undefined && stageForEnvironment(each, 'prod')) ?? pipelines.find((each) => stageForEnvironment(each, 'prod'));
    const stage = pipeline ? stageForEnvironment(pipeline, 'prod') : undefined;
    const found = contents?.repositories.find((each) => each.repository === branch.repository);
    return {
      repository: branch.repository,
      branch: branch.branch,
      base: branch.base,
      ...(branch.commit ? { commit: branch.commit } : {}),
      ...(branch.pullRequest?.mergeCommit ? { mergeCommit: branch.pullRequest.mergeCommit } : {}),
      ...(branch.pullRequest?.url ? { pullRequestUrl: branch.pullRequest.url } : {}),
      ...(pipeline && stage ? { pipeline: { name: pipeline.name, stage: stage.label || stage.technicalName } } : {}),
      picked: branch.picked.map((entry) => {
        const task = taskOf(entry.taskId);
        const taskBranch = repository ? task?.repositories.find((each) => each.repositoryId === repository.id)?.branch : undefined;
        return { taskId: entry.taskId, title: task?.title ?? entry.taskId, commits: entry.commits, ...(entry.head ? { head: entry.head } : {}), ...(taskBranch ? { taskBranch } : {}) };
      }),
      ...(found ? { contents: found } : {}),
    };
  });
  return {
    cards,
    repositories,
    leftOut: release.branches.flatMap((branch) => branch.leftOut.map((commit) => ({ ...commit, repository: branch.repository }))),
    commits: release.branches.reduce((sum, branch) => sum + branch.picked.reduce((count, entry) => count + entry.commits.length, 0), 0),
  };
}
