import { describe, expect, it } from 'vitest';
import { plainReleaseNotes, plainTechnicalNotes, readReleaseNotesAnswer } from '@shared/domain/delivery/release-notes';

const INPUT = {
  name: 'release/2026-12-05-1400',
  tasks: [
    {
      cardId: 4521,
      title: 'Limite noturno do PIX',
      kind: 'Bug',
      summary: '',
      acceptance: [],
      system: 'Portal',
      repositories: ['portal-api'],
      pullRequests: [{ repository: 'portal-api', id: 88 }, { repository: 'portal-api', id: 91 }],
      commits: ['limite noturno', 'teste do limite'],
    },
    { cardId: null, title: 'Extrato em PDF', summary: '', acceptance: [], system: null, commits: [] },
  ],
};

describe('as notas de versão', () => {
  it('a resposta da IA vira Markdown, com o card de cada mudança', () => {
    const notes = readReleaseNotesAnswer(
      JSON.stringify({
        headline: 'PIX à noite e extrato mais fácil.',
        items: [
          { card: 4521, text: 'O PIX à noite aceita até R$ 1.000.' },
          { card: null, text: 'O extrato sai em PDF.' },
        ],
        attention: ['Avise o suporte do novo limite.'],
        technical: {
          summary: 'Ajuste no limite do PIX e novo extrato.',
          items: [
            { card: 4521, text: 'Bug: o limite noturno usava o valor diurno.' },
            { card: null, text: 'Extrato gerado no servidor.' },
          ],
          deploy: ['Variável PIX_LIMITE_NOITE nova.'],
        },
      }),
      INPUT,
    );
    expect(notes?.technical).toBe(
      [
        '### Versão 2026-12-05-1400 — notas técnicas',
        '',
        'Ajuste no limite do PIX e novo extrato.',
        '',
        '**Repositórios:** portal-api',
        '',
        '**O que entrou:**',
        '- Bug: o limite noturno usava o valor diurno. (#4521, portal-api !88, portal-api !91)',
        '- Extrato gerado no servidor.',
        '',
        '**Na subida, confira:**',
        '- Variável PIX_LIMITE_NOITE nova.',
      ].join('\n'),
    );
    expect(notes?.text).toBe(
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
    const notes = readReleaseNotesAnswer(
      {
        headline: 'Versão',
        items: [{ card: 999, text: 'Ajuste. token: ghp_abcdefghijklmnopqrstuvwxyz0123456789' }],
        attention: [],
        technical: { summary: 'Técnico', items: [{ card: 999, text: 'senha: ghp_abcdefghijklmnopqrstuvwxyz0123456789' }], deploy: [] },
      },
      INPUT,
    );
    expect(JSON.stringify(notes)).not.toContain('#999');
    expect(JSON.stringify(notes)).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
    expect(readReleaseNotesAnswer({ headline: 'Versão', items: [], attention: [] }, INPUT)).toBeNull();
    expect(readReleaseNotesAnswer('não é JSON', INPUT)).toBeNull();
  });

  it('sem a parte técnica, o texto de negócio fica e o técnico é a lista das tarefas', () => {
    const notes = readReleaseNotesAnswer({ headline: 'Versão', items: [{ card: 4521, text: 'PIX.' }], attention: [] }, INPUT);
    expect(notes?.text).toContain('- PIX. (#4521)');
    expect(notes?.technical).toBe(plainTechnicalNotes(INPUT));
  });

  it('sem IA, as notas técnicas trazem o tipo do card, os pull requests e os commits', () => {
    expect(plainTechnicalNotes(INPUT)).toBe(
      [
        '### Versão 2026-12-05-1400 — notas técnicas',
        '',
        '2 tarefas sobem nesta versão.',
        '',
        '**Repositórios:** portal-api',
        '',
        '**O que entrou:**',
        '- [Bug] Limite noturno do PIX: limite noturno; teste do limite (#4521, portal-api !88, portal-api !91)',
        '- Extrato em PDF',
      ].join('\n'),
    );
  });

  it('sem IA, as notas são a lista das tarefas', () => {
    expect(plainReleaseNotes(INPUT)).toBe(['### Versão 2026-12-05-1400', '', 'Esta versão leva 2 mudanças para produção.', '', '- Limite noturno do PIX (#4521)', '- Extrato em PDF'].join('\n'));
  });
});
