/**
 * "Primeiro os testes do que mudou": antes da suíte inteira, roda só os
 * testes ligados aos arquivos que a branch muda e responde em minutos. A
 * suíte inteira roda logo depois, do mesmo jeito de antes.
 *
 * Cada tipo de projeto tem o seu jeito de achar os testes ligados:
 * - vitest: `vitest related`; jest: `--findRelatedTests` (os dois seguem os imports);
 * - pytest: os arquivos test_<nome>.py / <nome>_test.py dos arquivos mudados;
 * - .NET: `--filter` com as classes dos arquivos mudados (e as de teste delas);
 * - Maven/Gradle: as classes <Nome>Test dos arquivos mudados;
 * - Go: os pacotes (pastas) que mudaram.
 *
 * TESTES_RAPIDOS_COMANDO troca tudo isso por um comando da pessoa, com
 * {arquivos} no lugar dos arquivos mudados. TESTES_DO_QUE_MUDOU=desligado
 * volta a rodar só a suíte inteira.
 */

export interface QuickTestInput {
  /** Os nomes na raiz do repositório. */
  names: readonly string[];
  /** O package.json da raiz, quando há. */
  packageJson?: string;
  /** Os arquivos que a branch muda, relativos ao repositório. */
  changed: readonly string[];
  /** Os arquivos do repositório (git ls-files), para achar os testes pelo nome. */
  tracked: readonly string[];
  platform: string;
  /** TESTES_RAPIDOS_COMANDO, quando a pessoa deu. */
  custom?: string;
}

export interface QuickTestPlan {
  command: string;
  /** Quantos arquivos (ou classes, ou pacotes) o comando cobre. */
  targets: number;
}

const MAX_TARGETS = 60;

const quote = (value: string): string => (/^[\w./@:+-]+$/.test(value) ? value : `"${value.replaceAll('"', '\\"')}"`);
const baseName = (path: string): string => (path.split('/').pop() ?? path).replace(/\.[^.]+$/, '');
const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|vue|svelte)$/i;

function runnerOf(names: readonly string[]): 'npx' | 'pnpm exec' | 'yarn' {
  if (names.includes('pnpm-lock.yaml')) return 'pnpm exec';
  if (names.includes('yarn.lock')) return 'yarn';
  return 'npx';
}

/** O comando dos testes ligados ao que mudou, ou null quando não há como saber quais são. */
export function quickTestCommand(input: QuickTestInput): QuickTestPlan | null {
  const changed = input.changed.filter(Boolean).slice(0, MAX_TARGETS);
  if (changed.length === 0) return null;
  if (input.custom?.trim()) {
    const command = input.custom.includes('{arquivos}') ? input.custom.replaceAll('{arquivos}', changed.map(quote).join(' ')) : input.custom;
    return { command, targets: changed.length };
  }

  if (input.packageJson !== undefined) {
    let deps: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(input.packageJson) as { dependencies?: Record<string, unknown>; devDependencies?: Record<string, unknown> };
      deps = { ...parsed.dependencies, ...parsed.devDependencies };
    } catch {
      deps = {};
    }
    const code = changed.filter((file) => CODE.test(file));
    if (code.length === 0) return null;
    const run = runnerOf(input.names);
    if ('vitest' in deps) return { command: `${run} vitest related --run --passWithNoTests ${code.map(quote).join(' ')}`, targets: code.length };
    if ('jest' in deps) return { command: `${run} jest --findRelatedTests --passWithNoTests ${code.map(quote).join(' ')}`, targets: code.length };
    return null;
  }

  if (input.names.some((name) => /\.(sln|csproj)$/i.test(name))) {
    const classes = [...new Set(changed.filter((file) => /\.cs$/i.test(file)).map(baseName).map((name) => name.replace(/Tests?$/, '')))].filter((name) => name.length >= 3);
    if (classes.length === 0) return null;
    return { command: `dotnet test --filter ${quote(classes.map((name) => `FullyQualifiedName~${name}`).join('|'))}`, targets: classes.length };
  }

  const tracked = new Set(input.tracked);
  const testsNamed = (names: (base: string) => RegExp): string[] => {
    const wanted = changed.map((file) => names(baseName(file)));
    return input.tracked.filter((file) => wanted.some((pattern) => pattern.test(file)));
  };

  if (input.names.includes('pom.xml') || input.names.some((name) => /^(gradlew(\.bat)?|build\.gradle(\.kts)?)$/.test(name))) {
    const classes = [...new Set(testsNamed((base) => new RegExp(`(^|/)${escapeRe(base.replace(/Tests?$/, ''))}Tests?\\.(java|kt)$`)).map(baseName))];
    if (classes.length === 0) return null;
    if (input.names.includes('pom.xml')) return { command: `mvn -q test -Dtest=${quote(classes.join(','))} -Dsurefire.failIfNoSpecifiedTests=false`, targets: classes.length };
    const gradle = input.names.includes('gradlew') || input.names.includes('gradlew.bat') ? (input.platform === 'win32' ? 'gradlew.bat' : './gradlew') : 'gradle';
    return { command: `${gradle} test ${classes.map((name) => `--tests ${quote(name)}`).join(' ')}`, targets: classes.length };
  }

  if (input.names.includes('go.mod')) {
    const packages = [...new Set(changed.filter((file) => file.endsWith('.go')).map((file) => (file.includes('/') ? `./${file.slice(0, file.lastIndexOf('/'))}` : '.')))];
    if (packages.length === 0) return null;
    return { command: `go test ${packages.map(quote).join(' ')}`, targets: packages.length };
  }

  if (input.names.some((name) => ['pytest.ini', 'pyproject.toml', 'setup.cfg', 'tox.ini'].includes(name))) {
    const ownTests = changed.filter((file) => /(^|\/)(test_[^/]+|[^/]+_test)\.py$/.test(file) && tracked.has(file));
    const related = testsNamed((base) => new RegExp(`(^|/)(test_${escapeRe(base)}|${escapeRe(base)}_test)\\.py$`));
    const tests = [...new Set([...ownTests, ...related])];
    if (tests.length === 0) return null;
    return { command: `python -m pytest -q ${tests.map(quote).join(' ')}`, targets: tests.length };
  }
  return null;
}

function escapeRe(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function quickTestsOn(value: string | undefined): boolean {
  return value?.trim().toLowerCase() !== 'desligado';
}
