import { describe, expect, it } from 'vitest';
import { plainRepositoryPath, readPrevalidationAnswer } from '@shared/rules/prevalidation';

const input = {
  repositories: [
    { name: 'portal-api', path: 'D:\\projetos\\portal-api' },
    { name: 'portal-web', path: 'D:\\projetos\\portal-web' },
  ],
  notes: [{ id: 'nt-1', text: 'Todo PDF é gerado no portal-api.' }],
};

describe('checking what the AI found in the code', () => {
  it('keeps what makes sense, and drops what points anywhere it was not given', () => {
    const answer = {
      understanding: 'O extrato em PDF precisa mostrar o total.',
      size: 'small',
      sizeWhy: 'Uma mudança num gerador de PDF.',
      confidence: 'high',
      findings: [
        { section: 'where', text: 'O PDF é montado aqui.', repository: 'portal-api', path: 'src\\\\Reports\\\\Extrato.cs' },
        { section: 'where', text: 'Um repositório que não foi dado.', repository: 'outro-repo', path: 'src/x.cs' },
        { section: 'where', text: 'Fora do repositório.', repository: 'portal-web', path: '../../segredos.txt' },
        { section: 'changes', text: 'Somar as linhas e mostrar no rodapé.', repository: null, path: null },
        { section: 'questions', text: 'O total inclui os estornos?' },
        { section: 'risks', text: 'O teste usa a senha password=hunter2hunter2 do banco de testes.' },
        { section: 'sideways', text: 'Seção que não existe.' },
        { section: 'where', text: '' },
      ],
      usedNoteIds: ['nt-1', 'nt-inventada'],
    };
    const read = readPrevalidationAnswer(JSON.stringify(answer), input);
    expect(read).toMatchObject({ understanding: 'O extrato em PDF precisa mostrar o total.', size: 'small', confidence: 'high', usedNoteIds: ['nt-1'] });
    expect(read!.findings).toEqual([
      { section: 'where', text: 'O PDF é montado aqui.', repository: 'portal-api', path: 'src/Reports/Extrato.cs' },
      { section: 'where', text: 'Um repositório que não foi dado.', path: 'src/x.cs' },
      { section: 'where', text: 'Fora do repositório.', repository: 'portal-web' },
      { section: 'changes', text: 'Somar as linhas e mostrar no rodapé.' },
      { section: 'questions', text: 'O total inclui os estornos?' },
      // A secret read in the code never reaches the screen.
      { section: 'risks', text: 'O teste usa a senha password=[segredo] do banco de testes.' },
    ]);
  });

  it('is unsure when it does not say, and gives up on an answer with nothing understood', () => {
    expect(readPrevalidationAnswer({ understanding: 'Entendi.', findings: 'muitas' }, input)).toEqual({
      understanding: 'Entendi.',
      size: 'medium',
      sizeWhy: '',
      confidence: 'low',
      findings: [],
      usedNoteIds: [],
    });
    expect(readPrevalidationAnswer({ understanding: '' }, input)).toBeNull();
    expect(readPrevalidationAnswer('Não consegui ler o código.', input)).toBeNull();
  });

  it('takes only plain paths inside a repository', () => {
    expect(plainRepositoryPath('./src/a.cs')).toBe('src/a.cs');
    expect(plainRepositoryPath('src\\a.cs')).toBe('src/a.cs');
    for (const path of ['/etc/passwd', 'C:\\Windows\\win.ini', 'c:/x', 'src/../../x', '..', '', 'a\u0000b', 7]) {
      expect(plainRepositoryPath(path), String(path)).toBeUndefined();
    }
  });
});
