import type { BrainNote, RepositoryDef, SystemDef } from '../model';
import type { ImpactItem } from './model';

/**
 * "Quem é afetado pela mudança": antes do PR, o que a branch muda é procurado
 * fora dela. Do diff saem os termos que outros usam (as rotas de API, os nomes
 * públicos, as tabelas, os nomes dos arquivos); o Git procura esses termos no
 * código dos outros repositórios deste computador, e o Cérebro diz quais
 * notas falam deles ou dos arquivos que mudaram. A lista vai para o roteiro
 * de teste e para o texto do PR.
 */

const MAX_TERMS = 14;
const MAX_ITEMS = 40;
const MIN_TERM = 4;

/** Palavras que aparecem em todo código e não dizem nada sozinhas. */
const COMMON = new Set(
  [
    'index', 'main', 'utils', 'util', 'helpers', 'helper', 'types', 'type', 'model', 'models', 'data', 'test', 'tests', 'spec', 'config', 'constants', 'common',
    'string', 'number', 'boolean', 'object', 'value', 'values', 'item', 'items', 'list', 'result', 'error', 'errors', 'name', 'props', 'state', 'default',
    'program', 'startup', 'readme', 'package', 'app', 'service', 'services', 'controller', 'handler', 'handlers', 'component', 'components', 'styles', 'style',
    'async', 'await', 'return', 'public', 'private', 'static', 'class', 'interface', 'function', 'const', 'export', 'import', 'void', 'task', 'override',
    'get', 'set', 'post', 'put', 'delete', 'patch', 'toString', 'equals', 'init', 'setup', 'render', 'create', 'update', 'remove', 'dispose', 'execute',
  ].map((word) => word.toLowerCase()),
);

const ROUTE_IN_QUOTES = /["'`](\/?(?:api|v\d+)\/[A-Za-z0-9_\-{}:./]+|\/[a-z][A-Za-z0-9_-]*(?:\/[A-Za-z0-9_\-{}:.]+)+)["'`]/g;
const ASPNET_ROUTE = /\[(?:Http(?:Get|Post|Put|Delete|Patch)|Route)\(\s*"([^"]+)"/g;
const DECLARED = [
  /\bexport\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g,
  /\bpublic\s+(?:static\s+|virtual\s+|override\s+|async\s+|sealed\s+|abstract\s+|partial\s+)*(?:class|interface|record|enum|struct)\s+([A-Za-z_]\w*)/g,
  /\bpublic\s+(?:static\s+|virtual\s+|override\s+|async\s+|abstract\s+)*[\w<>[\],.? ]+?\s+([A-Z]\w*)\s*\(/g,
  /^\s*def\s+([a-z_]\w*)\s*\(/gm,
  /^\s*class\s+([A-Z]\w*)/gm,
];
const TABLE = /\b(?:create|alter|drop)\s+(?:table|view|procedure|proc|function)\s+(?:if\s+(?:not\s+)?exists\s+)?(?:\[?\w+\]?\.)?\[?([A-Za-z_]\w*)\]?/gi;

/** As linhas que a mudança tira ou põe, sem os cabeçalhos do diff. */
function changedLines(diff: string): string[] {
  return diff.split(/\r?\n/).filter((line) => (line.startsWith('+') || line.startsWith('-')) && !line.startsWith('+++') && !line.startsWith('---')).map((line) => line.slice(1));
}

const TEST_FILE = /(^|\/)(tests?|__tests__|specs?)(\/|$)|[._-](test|spec)s?\.[a-z]+$|Tests?\.(cs|java|kt|py|ts|js)$/i;

/** O nome de um arquivo de código, sem a extensão, quando ele é específico o bastante para ser procurado. */
function fileTerm(path: string): string | null {
  if (TEST_FILE.test(path)) return null;
  const name = path.split('/').pop() ?? '';
  if (!/\.(cs|ts|tsx|js|jsx|py|java|kt|go|vb|sql)$/i.test(name)) return null;
  const base = name.replace(/\.[^.]+$/, '').replace(/\.(service|controller|component|module|page|repository|model)$/i, '');
  return base.length >= 6 && !COMMON.has(base.toLowerCase()) ? base : null;
}

/**
 * Os termos que outros sistemas usariam para chegar ao que mudou: rotas
 * primeiro (é por elas que outro sistema chama), depois tabelas, nomes
 * públicos e nomes de arquivo.
 */
export function impactTerms(diff: string, files: readonly string[]): string[] {
  const lines = changedLines(diff).join('\n');
  const routes: string[] = [];
  for (const match of lines.matchAll(ROUTE_IN_QUOTES)) routes.push(match[1]!.replace(/\/+$/, ''));
  for (const match of lines.matchAll(ASPNET_ROUTE)) routes.push(match[1]!.replace(/^~?\/?/, '').replace(/\/+$/, ''));
  const tables = [...lines.matchAll(TABLE)].map((match) => match[1]!);
  const names = DECLARED.flatMap((pattern) => [...lines.matchAll(pattern)].map((match) => match[1]!));
  const fromFiles = files.map(fileTerm).filter((term): term is string => term !== null);
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const term of [...routes, ...tables, ...names, ...fromFiles]) {
    const clean = term.trim();
    const key = clean.toLowerCase();
    if (clean.length < MIN_TERM || COMMON.has(key) || seen.has(key) || /\s/.test(clean)) continue;
    // Uma rota só com parâmetros ("/{id}") não acha nada.
    if (clean.startsWith('/') && !/[a-z]{3,}/i.test(clean)) continue;
    seen.add(key);
    terms.push(clean);
    if (terms.length >= MAX_TERMS) break;
  }
  return terms;
}

/** Um uso achado pelo Git: o termo, o repositório e o arquivo. */
export interface CodeHit {
  repository: string;
  term: string;
  path: string;
}

export interface ImpactInput {
  /** Os repositórios da tarefa (nomes) e os arquivos que a branch muda em cada um. */
  changed: Array<{ repository: string; files: string[] }>;
  terms: string[];
  hits: CodeHit[];
  notes: readonly BrainNote[];
  systems: readonly SystemDef[];
  repositories: readonly RepositoryDef[];
  /** O sistema da tarefa, para separar "dentro" e "fora". */
  systemId?: string;
}

/** Os arquivos ou pastas de uma nota que caem no que mudou. */
function touches(note: BrainNote, changed: ReadonlySet<string>): string | undefined {
  for (const path of note.paths) {
    const clean = path.replace(/^\.?\/+/, '').replace(/\/+$/, '');
    if (!clean) continue;
    for (const file of changed) if (file === clean || file.startsWith(`${clean}/`)) return clean;
  }
  return undefined;
}

/**
 * A lista de quem pode ser afetado. O que está fora dos repositórios da
 * tarefa vem primeiro: é o lado que ninguém lembra de testar.
 */
export function impactItems(input: ImpactInput, say: { code: (term: string, path: string) => string }): ImpactItem[] {
  const own = new Set(input.changed.map((each) => each.repository));
  const changedKeys = new Set(input.changed.flatMap((each) => each.files.map((file) => `${each.repository}:${file}`)));
  const systemOfRepository = (name: string): string | undefined => {
    const repository = input.repositories.find((each) => each.name === name);
    return repository ? input.systems.find((system) => system.repositoryIds.includes(repository.id))?.id : undefined;
  };
  const items: ImpactItem[] = [];
  const seenCode = new Set<string>();
  for (const hit of input.hits) {
    // O próprio arquivo que mudou usar o termo não é ninguém afetado.
    if (changedKeys.has(`${hit.repository}:${hit.path}`) || TEST_FILE.test(hit.path)) continue;
    const key = `${hit.repository}:${hit.path}`;
    if (seenCode.has(key)) continue;
    seenCode.add(key);
    const systemId = systemOfRepository(hit.repository);
    items.push({
      kind: 'code',
      repository: hit.repository,
      ...(systemId ? { systemId } : {}),
      path: hit.path,
      term: hit.term,
      text: say.code(hit.term, hit.path),
      outside: !own.has(hit.repository),
    });
  }

  const changedFiles = new Set(input.changed.flatMap((each) => each.files));
  const lowerTerms = input.terms.map((term) => ({ term, lower: term.toLowerCase() }));
  for (const note of input.notes) {
    if (note.status !== 'active' || note.kind === 'preference') continue;
    const path = touches(note, changedFiles);
    const text = note.text.toLowerCase();
    const term = path ? undefined : lowerTerms.find((each) => text.includes(each.lower))?.term;
    if (!path && !term) continue;
    const outside = Boolean(note.systemId && input.systemId && note.systemId !== input.systemId);
    items.push({
      kind: 'note',
      noteId: note.id,
      ...(note.systemId ? { systemId: note.systemId } : {}),
      ...(path ? { path } : {}),
      ...(term ? { term } : {}),
      text: note.text,
      outside,
    });
  }
  return items.sort((a, b) => Number(b.outside) - Number(a.outside)).slice(0, MAX_ITEMS);
}

/** A lista em linhas curtas, para o roteiro de teste e para o texto do PR. */
export function impactLines(items: readonly ImpactItem[], systems: readonly SystemDef[], max = 10): string[] {
  return items.slice(0, max).map((item) => {
    const system = systems.find((each) => each.id === item.systemId)?.name;
    const where = [system, item.repository].filter((value, index, all) => value && all.indexOf(value) === index).join(' / ');
    return where ? `${where}: ${item.text}` : item.text;
  });
}
