import { describe, expect, it } from 'vitest';
import { readReviewAnswer, reviewComment, reviewHolds, reviewModeOf, trimDiff } from '@shared/domain/review/pr-review';

describe('a revisão da IA antes de subir', () => {
  it('lê a resposta conferindo repositórios, caminhos e segredos, e nunca é mais branda que os achados', () => {
    const read = readReviewAnswer(
      JSON.stringify({
        verdict: 'approve',
        summary: 'Faz o que o pedido diz.',
        findings: [
          { severity: 'suggestion', repository: 'portal-api', path: 'src/A.cs', line: 3, text: 'Um teste a mais.' },
          { severity: 'blocker', repository: 'outro-repo', path: 'C:\\Users\\eu\\A.cs', line: 0, text: 'Senha no código: password=SuperSecreta123' },
          { severity: 'grave', text: 'Sem severidade conhecida.' },
        ],
      }),
      ['portal-api'],
    );
    expect(read?.verdict).toBe('blocking');
    expect(read?.findings.map((finding) => finding.severity)).toEqual(['blocker', 'suggestion']);
    expect(read?.findings[0]).not.toHaveProperty('repository');
    expect(read?.findings[0]?.text).not.toContain('SuperSecreta123');
    expect(read?.findings[1]).toEqual({ severity: 'suggestion', repository: 'portal-api', path: 'src/A.cs', line: 3, text: 'Um teste a mais.' });

    // Um "bloqueia" sem nenhum achado que bloqueie vira atenção; um "pode subir" com atenção, também.
    expect(readReviewAnswer({ verdict: 'blocking', summary: 'x', findings: [] }, [])?.verdict).toBe('attention');
    expect(readReviewAnswer({ verdict: 'approve', summary: 'x', findings: [{ severity: 'warning', text: 'y' }] }, [])?.verdict).toBe('attention');
    expect(readReviewAnswer({ verdict: 'approve', summary: '', findings: [] }, [])).toBeNull();
    expect(readReviewAnswer('não é json', [])).toBeNull();
  });

  it('segura só em "bloquear" e só um problema sério; o padrão é bloquear', () => {
    expect(reviewModeOf(undefined)).toBe('bloquear');
    expect(reviewModeOf(' Avisar ')).toBe('avisar');
    expect(reviewHolds('blocking', 'bloquear')).toBe(true);
    expect(reviewHolds('attention', 'bloquear')).toBe(false);
    expect(reviewHolds('blocking', 'avisar')).toBe(false);
  });

  it('o comentário do pull request leva o veredito, o resumo e os achados daquele repositório', () => {
    const text = reviewComment(
      {
        verdict: 'blocking',
        summary: 'Quase lá.',
        model: 'anthropic.claude-opus-5-5',
        findings: [
          { severity: 'blocker', repository: 'portal-api', path: 'src/A.cs', line: 12, text: 'Total negativo passa.' },
          { severity: 'warning', repository: 'portal-web', path: 'src/b.ts', text: 'De outro repositório.' },
          { severity: 'suggestion', text: 'Sem repositório: vale para todos.' },
        ],
      },
      'portal-api',
      'Homologação',
      true,
    );
    expect(text).toContain('### ⛔ Revisão da IA: Segura a subida');
    expect(text).toContain('- ⛔ `src/A.cs:12` — Total negativo passa.');
    expect(text).toContain('- 💡 Sem repositório: vale para todos.');
    expect(text).not.toContain('De outro repositório.');
    expect(text).toContain('antes da subida para Homologação');
    expect(text).toContain('não junta sozinho até alguém decidir');
  });

  it('corta um diff grande no fim de uma linha', () => {
    expect(trimDiff('a\nb\n', 10)).toEqual({ diff: 'a\nb\n', truncated: false });
    expect(trimDiff('linha1\nlinha2\nlinha3\n', 10)).toEqual({ diff: 'linha1', truncated: true });
  });
});
