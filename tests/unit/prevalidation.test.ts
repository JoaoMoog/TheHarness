import { describe, expect, it } from 'vitest';
import { plainRepositoryPath, readPrevalidationAnswer } from '@shared/domain/ai/prevalidation';

const input = {
  repositories: [
    { name: 'portal-api', path: 'D:\\projetos\\portal-api' },
    { name: 'portal-web', path: 'D:\\projetos\\portal-web' },
  ],
  notes: [{ id: 'nt-1', text: 'Todo PDF é gerado no portal-api.' }],
};

describe('conferindo o que a IA encontrou no código', () => {
  it('mantém o que faz sentido, e descarta o que aponta para lugares que ela não recebeu', () => {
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
      // Um segredo lido no código nunca chega à tela.
      { section: 'risks', text: 'O teste usa a senha password=[segredo] do banco de testes.' },
    ]);
  });

  it('fica com pouca certeza quando ela não diz, e desiste de uma resposta em que nada foi entendido', () => {
    expect(readPrevalidationAnswer({ understanding: 'Entendi.', findings: 'muitas' }, input)).toEqual({
      understanding: 'Entendi.',
      size: 'medium',
      sizeWhy: '',
      confidence: 'low',
      findings: [],
      usedNoteIds: [],
      remember: [],
      acceptance: [],
      testSteps: [],
    });
    expect(readPrevalidationAnswer({ understanding: '' }, input)).toBeNull();
    expect(readPrevalidationAnswer('Não consegui ler o código.', input)).toBeNull();
  });

  it('num card vago, lê os critérios de aceite e os passos de teste sugeridos: frases curtas, sem segredos, poucas', () => {
    const read = readPrevalidationAnswer(
      {
        understanding: 'Entendi.',
        suggestedAcceptance: ['O limite noturno é R$ 1.000.', '', 'senha: hunter2-token ghp_abcdefghijklmnopqrstuvwxyz0123456789', ...Array.from({ length: 10 }, (_, index) => `Critério ${index}`)],
        testSteps: ['Entre como cliente.', 42],
      },
      input,
    );
    expect(read?.acceptance).toHaveLength(8);
    expect(read?.acceptance?.[0]).toBe('O limite noturno é R$ 1.000.');
    expect(read?.acceptance?.join(' ')).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
    expect(read?.testSteps).toEqual(['Entre como cliente.']);
  });

  it('lê o que ela achou que vale lembrar como ideias: poucas, de tipos que o app conhece, sobre repositórios que ela recebeu', () => {
    const read = readPrevalidationAnswer(
      {
        understanding: 'Entendi.',
        remember: [
          { kind: 'careful', text: 'O cálculo do total está repetido no portal-api e no portal-web.', repository: 'portal-api', path: './src/Total' },
          { kind: 'where', text: 'Fica num repositório que não foi dado.', repository: 'outro', path: 'src' },
          { kind: 'ordem', text: 'Tipo que não existe.' },
          { kind: 'how-to', text: '' },
          { kind: 'how-it-works', text: 'Um.' },
          { kind: 'how-it-works', text: 'Dois.' },
          { kind: 'how-it-works', text: 'Três, que passa do limite.' },
        ],
      },
      input,
    );
    expect(read?.remember).toEqual([
      { kind: 'careful', text: 'O cálculo do total está repetido no portal-api e no portal-web.', repository: 'portal-api', path: 'src/Total' },
      { kind: 'where', text: 'Fica num repositório que não foi dado.' },
      { kind: 'how-it-works', text: 'Um.' },
    ]);
  });

  it('aceita só caminhos simples dentro de um repositório', () => {
    expect(plainRepositoryPath('./src/a.cs')).toBe('src/a.cs');
    expect(plainRepositoryPath('src\\a.cs')).toBe('src/a.cs');
    for (const path of ['/etc/passwd', 'C:\\Windows\\win.ini', 'c:/x', 'src/../../x', '..', '', 'a\u0000b', 7]) {
      expect(plainRepositoryPath(path), String(path)).toBeUndefined();
    }
  });
});
