import { describe, expect, it } from 'vitest';
import { plainReleaseNotes, readReleaseNotesAnswer } from '@shared/domain/delivery/release-notes';

const INPUT = {
  name: 'release/2026-12-05-1400',
  tasks: [
    { cardId: 4521, title: 'Limite noturno do PIX', summary: '', acceptance: [], system: 'Portal', commits: [] },
    { cardId: null, title: 'Extrato em PDF', summary: '', acceptance: [], system: null, commits: [] },
  ],
};

describe('as notas de versão', () => {
  it('a resposta da IA vira Markdown, com o card de cada mudança', () => {
    const text = readReleaseNotesAnswer(
      JSON.stringify({
        headline: 'PIX à noite e extrato mais fácil.',
        items: [
          { card: 4521, text: 'O PIX à noite aceita até R$ 1.000.' },
          { card: null, text: 'O extrato sai em PDF.' },
        ],
        attention: ['Avise o suporte do novo limite.'],
      }),
      INPUT,
    );
    expect(text).toBe(
      [
        '### Versão 2026-12-05-1400',
        '',
        'PIX à noite e extrato mais fácil.',
        '',
        '- O PIX à noite aceita até R$ 1.000. (#4521)',
        '- O extrato sai em PDF.',
        '',
        '**Atenção:**',
        '- Avise o suporte do novo limite.',
      ].join('\n'),
    );
  });

  it('um card que não é da Subida sai, um segredo não aparece, e sem itens não vale', () => {
    const text = readReleaseNotesAnswer({ headline: 'Versão', items: [{ card: 999, text: 'Ajuste. token: ghp_abcdefghijklmnopqrstuvwxyz0123456789' }], attention: [] }, INPUT);
    expect(text).not.toContain('#999');
    expect(text).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
    expect(readReleaseNotesAnswer({ headline: 'Versão', items: [], attention: [] }, INPUT)).toBeNull();
    expect(readReleaseNotesAnswer('não é JSON', INPUT)).toBeNull();
  });

  it('sem IA, as notas são a lista das tarefas', () => {
    expect(plainReleaseNotes(INPUT)).toBe(['### Versão 2026-12-05-1400', '', 'Esta versão leva 2 mudanças para produção.', '', '- Limite noturno do PIX (#4521)', '- Extrato em PDF'].join('\n'));
  });
});
