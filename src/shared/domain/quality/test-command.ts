import type { RepositoryDef, Variable } from '../model';
import { variableValue } from '../connections/variables';

/**
 * Como cada repositório se testa (0.36.0). Antes havia um TESTES_COMANDO só,
 * para todos: quem tem um repositório em Node e outro em .NET não conseguia os
 * dois. Agora o comando fica em cada repositório, e a variável global vira só
 * o padrão. Sem nenhum dos dois, o app descobre sozinho (package.json, .sln,
 * pom.xml, gradle, go.mod, pytest).
 */

/** O maior comando que o app guarda. */
export const TEST_COMMAND_MAX = 300;

/** O comando que vale num repositório: o dele, senão TESTES_COMANDO. `undefined`: o app descobre sozinho. */
export function testCommandOf(snapshot: { variables: readonly Variable[] }, repository: Pick<RepositoryDef, 'testCommand'>): string | undefined {
  const own = repository.testCommand?.trim();
  if (own) return own;
  const global = variableValue(snapshot.variables, 'TESTES_COMANDO')?.trim();
  return global || undefined;
}

/** Confere o que a pessoa escreveu: uma linha só, sem nada além do comando. Vazio volta ao padrão. */
export function cleanTestCommand(raw: string): string | undefined {
  const line = raw.replace(/[\r\n]+/g, ' ').trim().slice(0, TEST_COMMAND_MAX);
  return line || undefined;
}

/** O repositório com o comando novo (ou sem nenhum, voltando ao padrão). */
export function withTestCommand(repository: RepositoryDef, raw: string): RepositoryDef {
  const { testCommand: _old, ...rest } = repository;
  const command = cleanTestCommand(raw);
  return command ? { ...rest, testCommand: command } : rest;
}

/** Uma pasta do repositório: o caminho a partir da raiz ('' é a raiz), os nomes que há nela e o package.json, se tem. */
export interface TestFolder {
  dir: string;
  names: readonly string[];
  packageJson?: string;
}

/** O que dá para rodar numa pasta, na ordem de quem é mais provável. */
function commandsIn(folder: TestFolder, platform: string): string[] {
  const names = new Set(folder.names);
  const out: string[] = [];
  if (folder.packageJson !== undefined) {
    let scripts: Record<string, unknown> = {};
    try {
      scripts = ((JSON.parse(folder.packageJson) as { scripts?: Record<string, unknown> }).scripts ?? {}) as Record<string, unknown>;
    } catch {
      // Um package.json quebrado não sugere nada.
    }
    const runner = names.has('pnpm-lock.yaml') ? 'pnpm' : names.has('yarn.lock') ? 'yarn' : 'npm';
    const test = scripts['test'];
    // O "test" que o npm init deixa só falha: não é um teste.
    if (typeof test === 'string' && !/no test specified/.test(test)) out.push(`${runner} test`);
    for (const name of Object.keys(scripts).filter((each) => each !== 'test' && /(^|[:_-])(test|tests|spec)([:_-]|$)/i.test(each)).slice(0, 3)) {
      out.push(runner === 'npm' ? `npm run ${name}` : `${runner} ${name}`);
    }
  }
  const project = folder.names.find((name) => /\.sln$/i.test(name)) ?? folder.names.find((name) => /\.csproj$/i.test(name));
  if (project) out.push(folder.dir ? 'dotnet test' : `dotnet test ${project}`);
  if (names.has('pom.xml')) out.push('mvn -q test');
  if (names.has('gradlew') || names.has('gradlew.bat')) out.push(platform === 'win32' ? 'gradlew.bat test' : './gradlew test');
  else if (names.has('build.gradle') || names.has('build.gradle.kts')) out.push('gradle test');
  if (names.has('go.mod')) out.push('go test ./...');
  if (names.has('pytest.ini') || names.has('pyproject.toml') || names.has('setup.cfg') || names.has('tox.ini')) out.push('python -m pytest -q');
  return out;
}

/**
 * Sugestões de comando para um repositório que o app não soube testar sozinho:
 * o que a raiz tem (scripts como "test:unit") e o que as pastas de dentro têm
 * (um "api/" com .csproj vira `cd api && dotnet test`). No máximo 4, sem repetir.
 */
export function testCommandSuggestions(folders: readonly TestFolder[], platform: string): string[] {
  const out: string[] = [];
  const sorted = [...folders].sort((a, b) => Number(Boolean(a.dir)) - Number(Boolean(b.dir)) || a.dir.localeCompare(b.dir));
  for (const folder of sorted) {
    for (const command of commandsIn(folder, platform)) {
      const full = folder.dir ? `cd ${/\s/.test(folder.dir) ? `"${folder.dir}"` : folder.dir} && ${command}` : command;
      if (!out.includes(full)) out.push(full);
    }
  }
  return out.slice(0, 4);
}
