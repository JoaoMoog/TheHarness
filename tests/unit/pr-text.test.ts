import { describe, expect, it } from 'vitest';
import { plainPullRequestText, readPullRequestText } from '@shared/domain/delivery/pr-text';

describe('o texto do pull request', () => {
  const task = { cardId: 4521, title: 'Limite do PIX por horário', summary: 'O limite noturno está errado.', acceptance: ['Às 22h o limite é 1000.'] };

  it('o número do card vai no começo, posto pelo app, mesmo se a IA também o escrever', () => {
    expect(readPullRequestText({ title: '#4521 - Corrige o limite noturno', description: '## O que muda\n- x' }, task)).toEqual({ title: '#4521 Corrige o limite noturno', description: '## O que muda\n- x' });
    expect(readPullRequestText(JSON.stringify({ title: 'Corrige', description: 'd' }), task)?.title).toBe('#4521 Corrige');
  });

  it('uma resposta vazia ou torta não vira pull request', () => {
    expect(readPullRequestText({ title: '  ', description: 'd' }, task)).toBeNull();
    expect(readPullRequestText({ title: 't' }, task)).toBeNull();
    expect(readPullRequestText('não é json', task)).toBeNull();
  });

  it('sem a IA, leva o resumo e os critérios de aceite como passos de teste', () => {
    const text = plainPullRequestText(task, 'Desenvolvimento', 'rodapé');
    expect(text.title).toBe('#4521 Limite do PIX por horário → Desenvolvimento');
    expect(text.description).toBe('O limite noturno está errado.\n\n## Como testar\n- Às 22h o limite é 1000.\n\nrodapé');
  });
});
