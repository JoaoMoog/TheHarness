import type { RepoFacts, RepoStack } from './study';

/**
 * O que o topo de um clone diz, lido dos nomes e de poucos arquivos: o README,
 * o package.json, os arquivos de projeto. Puro: quem abre os arquivos é o
 * serviço dos repositórios, e passa só os nomes e o que eles dizem.
 */

/** Pastas do topo que não dizem onde fica o código: escondidas, geradas ou de ferramentas. */
const NOT_CODE = new Set([
  'node_modules', 'bin', 'obj', 'dist', 'build', 'out', 'target', 'packages', 'vendor', 'coverage', '__pycache__',
  'venv', '.venv', 'env', 'tmp', 'temp', 'logs',
]);

/** Os arquivos que dizem a linguagem do projeto, pelo nome (ou pela extensão). */
export function stacksOf(names: readonly string[]): RepoStack[] {
  const lower = names.map((name) => name.toLowerCase());
  const has = (name: string): boolean => lower.includes(name);
  const ends = (suffix: string): boolean => lower.some((name) => name.endsWith(suffix));
  const found: RepoStack[] = [];
  if (ends('.sln') || ends('.csproj') || ends('.slnx') || has('global.json') || has('directory.build.props')) found.push('dotnet');
  if (has('package.json')) found.push('node');
  if (has('pyproject.toml') || has('requirements.txt') || has('setup.py') || has('pipfile')) found.push('python');
  if (has('pom.xml') || has('build.gradle') || has('build.gradle.kts')) found.push('java');
  if (has('go.mod')) found.push('go');
  if (has('composer.json')) found.push('php');
  if (has('gemfile')) found.push('ruby');
  return found;
}

/** As pastas do topo que dizem onde fica o código, na ordem em que apareceram. */
export function codeFolders(folders: readonly string[]): string[] {
  return folders.filter((name) => !name.startsWith('.') && !NOT_CODE.has(name.toLowerCase()));
}

/** Os arquivos de pipeline do Azure no topo do clone (ou numa pasta de pipelines). */
export function pipelineFiles(paths: readonly string[]): string[] {
  return paths.filter((path) => /(^|\/)azure-pipelines[^/]*\.ya?ml$/i.test(path) || /^(\.azuredevops|\.pipelines|pipelines)\/[^/]+\.ya?ml$/i.test(path));
}

/** O primeiro parágrafo de verdade de um README em Markdown: sem título, selos, imagens, HTML ou código. */
export function readmeSummary(markdown: string): string | undefined {
  const blocks = markdown
    .replace(/\r\n?/g, '\n')
    .replace(/```[\s\S]*?```/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '\n')
    .split(/\n\s*\n/);
  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !/^(#|>|\||[-*+] |\d+\. |=+$|-+$|<)/.test(line) && !/^!?\[!\[|^!\[/.test(line));
    const text = lines
      .join(' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[`*_]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    // Uma frase de verdade: algumas palavras, não só um link ou um selo.
    if (text.split(' ').length >= 4) return text;
  }
  return undefined;
}

/** Os comandos de um package.json: "npm test" quando há script de teste, e assim por diante. Os de sempre do npm, nada inventado. */
export function nodeCommands(packageJson: string, runner: 'npm' | 'yarn' | 'pnpm' = 'npm'): RepoFacts['commands'] {
  let scripts: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(packageJson) as { scripts?: unknown };
    if (parsed && typeof parsed.scripts === 'object' && parsed.scripts !== null) scripts = parsed.scripts as Record<string, unknown>;
  } catch {
    return {};
  }
  const has = (name: string): boolean => typeof scripts[name] === 'string';
  // O "test" que o npm cria sozinho só diz que não há testes.
  const realTest = has('test') && !/no test specified/i.test(String(scripts['test']));
  const run = (name: string): string => (runner === 'npm' && (name === 'test' || name === 'start') ? `${runner} ${name}` : `${runner} run ${name}`);
  const start = has('dev') ? 'dev' : has('start') ? 'start' : undefined;
  return {
    ...(realTest ? { test: run('test') } : {}),
    ...(has('build') ? { build: run('build') } : {}),
    ...(start ? { start: run(start) } : {}),
  };
}

/** Os comandos de sempre de cada linguagem, quando o projeto não diz outros. */
export function usualCommands(stacks: readonly RepoStack[], names: readonly string[]): RepoFacts['commands'] {
  const lower = names.map((name) => name.toLowerCase());
  if (stacks[0] === 'dotnet') return { test: 'dotnet test', build: 'dotnet build' };
  if (stacks[0] === 'java') return lower.includes('pom.xml') ? { test: 'mvn test', build: 'mvn package' } : { test: 'gradle test', build: 'gradle build' };
  if (stacks[0] === 'go') return { test: 'go test ./...', build: 'go build ./...' };
  if (stacks[0] === 'python' && (lower.includes('pytest.ini') || lower.includes('pyproject.toml') || lower.includes('tests'))) return { test: 'pytest' };
  return {};
}

/** O gerenciador de pacotes do Node, pelo arquivo de lock. */
export function nodeRunner(names: readonly string[]): 'npm' | 'yarn' | 'pnpm' {
  const lower = names.map((name) => name.toLowerCase());
  if (lower.includes('pnpm-lock.yaml')) return 'pnpm';
  if (lower.includes('yarn.lock')) return 'yarn';
  return 'npm';
}
