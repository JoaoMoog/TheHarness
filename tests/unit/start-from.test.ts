import { describe, expect, it } from 'vitest';
import { startBaseOf } from '../../src/shared/domain/tasks/naming';

const repository = (environmentBranches: { dev: string; hml: string; prod: string }, baseBranch = 'main') => ({ environmentBranches, baseBranch });

describe('de onde a tarefa parte', () => {
  it('por padrão, de produção; sem a de produção descoberta, da padrão do repositório', () => {
    expect(startBaseOf(repository({ dev: 'develop', hml: 'homolog', prod: 'master' }))).toBe('master');
    expect(startBaseOf(repository({ dev: '', hml: '', prod: '' }, 'trunk'))).toBe('trunk');
  });

  it('um ambiente que o repositório não tem cai em produção; outra branch vale como escrita', () => {
    expect(startBaseOf(repository({ dev: 'develop', hml: '', prod: 'main' }), { environment: 'hml' })).toBe('main');
    expect(startBaseOf(repository({ dev: 'develop', hml: '', prod: 'main' }), { environment: 'dev' })).toBe('develop');
    expect(startBaseOf(repository({ dev: '', hml: '', prod: '' }), { branch: ' feature/base ' })).toBe('feature/base');
  });
});
