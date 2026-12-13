import { describe, expect, it } from 'vitest';
import { cleanTestCommand, testCommandOf, testCommandSuggestions, withTestCommand } from '@shared/domain/quality/test-command';
import type { RepositoryDef, Variable } from '@shared/domain/model';

const repository: RepositoryDef = { id: 'web', name: 'portal-web', azureProject: 'P', localPath: 'D:/web', baseBranch: 'main', environmentBranches: { dev: 'develop', hml: 'homolog', prod: 'main' } };
const global = (value: string): Variable[] => [{ name: 'TESTES_COMANDO', value, set: true, source: 'you' }];

describe('comando de testes por repositório (ideia 9)', () => {
  it('o do repositório manda; sem ele, TESTES_COMANDO; sem nenhum, o app descobre', () => {
    expect(testCommandOf({ variables: global('npm test') }, { ...repository, testCommand: 'dotnet test' })).toBe('dotnet test');
    expect(testCommandOf({ variables: global('npm test') }, repository)).toBe('npm test');
    expect(testCommandOf({ variables: [] }, { ...repository, testCommand: '   ' })).toBeUndefined();
  });

  it('guarda uma linha só, e vazio volta ao padrão', () => {
    expect(cleanTestCommand('  npm test\n -- --run ')).toBe('npm test  -- --run');
    expect(withTestCommand({ ...repository, testCommand: 'x' }, '  ')).not.toHaveProperty('testCommand');
    expect(withTestCommand(repository, 'yarn test').testCommand).toBe('yarn test');
  });

  it('sugere pelo que há no repositório: scripts de teste, .sln, pom.xml, e as pastas de dentro', () => {
    const json = JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1', 'test:unit': 'vitest', lint: 'eslint' } });
    expect(
      testCommandSuggestions(
        [
          { dir: 'api', names: ['Portal.Api.csproj'] },
          { dir: '', names: ['package.json', 'yarn.lock'], packageJson: json },
          { dir: 'java', names: ['pom.xml'] },
          { dir: 'docs', names: ['README.md'] },
        ],
        'linux',
      ),
    ).toEqual(['yarn test:unit', 'cd api && dotnet test', 'cd java && mvn -q test']);
    expect(testCommandSuggestions([{ dir: '', names: ['Portal.sln', 'gradlew.bat'] }], 'win32')).toEqual(['dotnet test Portal.sln', 'gradlew.bat test']);
    expect(testCommandSuggestions([{ dir: 'meu app', names: ['go.mod'] }], 'linux')).toEqual(['cd "meu app" && go test ./...']);
    expect(testCommandSuggestions([{ dir: '', names: ['package.json'], packageJson: '{quebrado' }], 'linux')).toEqual([]);
  });
});
