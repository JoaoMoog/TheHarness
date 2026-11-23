import { describe, expect, it } from 'vitest';
import type { InboxItem, Task } from '@shared/domain';
import { parsePastedRequest, recentRequesters, suggestTitle } from '@shared/rules/request';
import { buildSampleSnapshot } from '@shared/sample/snapshot';

/** A fixed Wednesday morning, so "yesterday" and "two days ago" are stable. */
const NOW = new Date(2026, 10, 25, 9, 30);

describe('a message pasted from a chat', () => {
  it('takes who wrote it and drops the time stamp', () => {
    expect(parsePastedRequest('[10:32] Marina Duarte\nO relatório está sem os estornos.')).toEqual({
      text: 'O relatório está sem os estornos.',
      from: 'Marina Duarte',
      source: 'teams',
    });
  });

  it('reads a message that follows the name on the same line', () => {
    expect(parsePastedRequest('[10:32, 22/11/2026] Carlos Lima: Pode entrar na próxima sprint.')).toEqual({
      text: 'Pode entrar na próxima sprint.',
      from: 'Carlos Lima',
      source: 'teams',
    });
  });

  it('accepts a date in the stamp, "da/de/do" in the name and a note between brackets', () => {
    const parsed = parsePastedRequest('[22/11 10:32] Ana Paula da Silva (Convidado)\nPreciso do extrato em PDF.');
    expect(parsed).toMatchObject({ from: 'Ana Paula da Silva', text: 'Preciso do extrato em PDF.' });
  });

  it('joins several messages from the same person', () => {
    const pasted = '[10:32] Paula Reis\nBom dia!\n[10:33] Paula Reis\nO botão precisa dizer “Pagar agora”.';
    expect(parsePastedRequest(pasted)).toEqual({
      text: 'Bom dia!\nO botão precisa dizer “Pagar agora”.',
      from: 'Paula Reis',
      source: 'teams',
    });
  });

  it('keeps what somebody else said, with their name in front', () => {
    const pasted = [
      '[10:32] Marina Duarte',
      'O relatório está sem os estornos.',
      '[10:35] Carlos Lima',
      'Isso é urgente.',
      '[10:36] Marina Duarte',
      'O financeiro fecha na sexta.',
    ].join('\n');
    expect(parsePastedRequest(pasted)).toEqual({
      text: 'O relatório está sem os estornos.\nCarlos Lima: Isso é urgente.\nO financeiro fecha na sexta.',
      from: 'Marina Duarte',
      source: 'teams',
    });
  });

  it('copes with Windows line endings and blank lines around the text', () => {
    expect(parsePastedRequest('\r\n[10:32] Marina Duarte\r\nLinha um\r\nLinha dois\r\n')).toMatchObject({
      from: 'Marina Duarte',
      text: 'Linha um\nLinha dois',
    });
  });

  it('leaves anything that is not a copied chat exactly as it came', () => {
    const untouched = [
      'Trocar o texto do botão de pagar.',
      'Marina Duarte: trocar o texto do botão.',
      '[1] Relatório\nsegunda linha',
      'Segue a conversa:\n[10:32] Marina Duarte\nO relatório está sem os estornos.',
      '[10:32] Reunião marcada para amanhã',
      '[10:32] Marina Duarte',
    ];
    for (const text of untouched) expect(parsePastedRequest(text)).toEqual({ text });
  });
});

describe('a first title for the card', () => {
  it('is the first sentence, without the final full stop', () => {
    expect(suggestTitle('Cliente pediu para exportar a lista de pagamentos pendentes em Excel.')).toBe(
      'Cliente pediu para exportar a lista de pagamentos pendentes em Excel',
    );
  });

  it('skips sentences that only say hello', () => {
    expect(suggestTitle('Oi! O relatório do mês está saindo sem os estornos. Consegue ver essa semana?')).toBe(
      'O relatório do mês está saindo sem os estornos',
    );
    expect(suggestTitle('Bom dia, Marina! Tudo bem? Preciso do extrato em PDF.')).toBe('Preciso do extrato em PDF');
    expect(suggestTitle('Olá pessoal. Segue o pedido do cliente.')).toBe('Segue o pedido do cliente');
  });

  it('drops a hello at the start of the sentence and starts with a capital', () => {
    expect(suggestTitle('oi, preciso trocar o texto do botão')).toBe('Preciso trocar o texto do botão');
  });

  it('does not take a short request for a hello', () => {
    expect(suggestTitle('Oi, troca o botão. Obrigado!')).toBe('Troca o botão');
    expect(suggestTitle('Tudo bem com o relatório novo?')).toBe('Tudo bem com o relatório novo');
  });

  it('cuts a long sentence at a word', () => {
    const long = 'Precisamos que o aprovador veja o histórico completo de quem já aprovou antes dele em cada pedido';
    const title = suggestTitle(long);
    expect(title).toBe('Precisamos que o aprovador veja o histórico completo de quem já aprovou');
    expect(title.length).toBeLessThanOrEqual(72);
  });

  it('falls back to what there is', () => {
    expect(suggestTitle('Bom dia!')).toBe('Bom dia');
    expect(suggestTitle('   ')).toBe('');
  });
});

describe('who asked lately', () => {
  it('lists each person once, most recent first', () => {
    expect(recentRequesters(buildSampleSnapshot(NOW))).toEqual([
      'Marina Duarte',
      'Equipe de conciliação',
      'Carlos Lima',
      'Reunião de alinhamento',
    ]);
  });

  it('respects the limit', () => {
    expect(recentRequesters(buildSampleSnapshot(NOW), 2)).toEqual(['Marina Duarte', 'Equipe de conciliação']);
  });

  it('treats different capitalisation as the same person and skips requests with no name', () => {
    const item = (id: string, receivedAt: string, from?: string): InboxItem => ({
      id,
      text: 'x',
      from,
      source: 'other',
      receivedAt,
    });
    const inbox = [
      item('a', '2026-11-25T09:00:00.000Z', 'marina duarte'),
      item('b', '2026-11-25T10:00:00.000Z'),
      item('c', '2026-11-25T08:00:00.000Z', 'Marina Duarte'),
      item('d', '2026-11-25T07:00:00.000Z', '  '),
    ];
    expect(recentRequesters({ inbox, tasks: [] as Task[] })).toEqual(['marina duarte']);
  });
});
