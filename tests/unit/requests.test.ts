import { describe, expect, it } from 'vitest';
import type { InboxItem, Task } from '@shared/domain/model';
import { parsePastedRequest, recentRequesters, suggestTitle } from '@shared/domain/tasks/request';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

/** Uma manhã de quarta-feira fixa, para que "ontem" e "há dois dias" fiquem estáveis. */
const NOW = new Date(2026, 10, 25, 9, 30);

describe('uma mensagem colada de um chat', () => {
  it('pega quem escreveu e tira a marca de horário', () => {
    expect(parsePastedRequest('[10:32] Marina Duarte\nO relatório está sem os estornos.')).toEqual({
      text: 'O relatório está sem os estornos.',
      from: 'Marina Duarte',
      source: 'teams',
    });
  });

  it('lê uma mensagem que vem depois do nome na mesma linha', () => {
    expect(parsePastedRequest('[10:32, 22/11/2026] Carlos Lima: Pode entrar na próxima sprint.')).toEqual({
      text: 'Pode entrar na próxima sprint.',
      from: 'Carlos Lima',
      source: 'teams',
    });
  });

  it('aceita uma data na marca, "da/de/do" no nome e uma observação entre parênteses', () => {
    const parsed = parsePastedRequest('[22/11 10:32] Ana Paula da Silva (Convidado)\nPreciso do extrato em PDF.');
    expect(parsed).toMatchObject({ from: 'Ana Paula da Silva', text: 'Preciso do extrato em PDF.' });
  });

  it('junta várias mensagens da mesma pessoa', () => {
    const pasted = '[10:32] Paula Reis\nBom dia!\n[10:33] Paula Reis\nO botão precisa dizer “Pagar agora”.';
    expect(parsePastedRequest(pasted)).toEqual({
      text: 'Bom dia!\nO botão precisa dizer “Pagar agora”.',
      from: 'Paula Reis',
      source: 'teams',
    });
  });

  it('mantém o que outra pessoa disse, com o nome dela na frente', () => {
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

  it('lida com fins de linha do Windows e linhas em branco em volta do texto', () => {
    expect(parsePastedRequest('\r\n[10:32] Marina Duarte\r\nLinha um\r\nLinha dois\r\n')).toMatchObject({
      from: 'Marina Duarte',
      text: 'Linha um\nLinha dois',
    });
  });

  it('deixa exatamente como veio tudo o que não é um chat copiado', () => {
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

describe('um primeiro título para o card', () => {
  it('é a primeira frase, sem o ponto final', () => {
    expect(suggestTitle('Cliente pediu para exportar a lista de pagamentos pendentes em Excel.')).toBe(
      'Cliente pediu para exportar a lista de pagamentos pendentes em Excel',
    );
  });

  it('pula as frases que só cumprimentam', () => {
    expect(suggestTitle('Oi! O relatório do mês está saindo sem os estornos. Consegue ver essa semana?')).toBe(
      'O relatório do mês está saindo sem os estornos',
    );
    expect(suggestTitle('Bom dia, Marina! Tudo bem? Preciso do extrato em PDF.')).toBe('Preciso do extrato em PDF');
    expect(suggestTitle('Olá pessoal. Segue o pedido do cliente.')).toBe('Segue o pedido do cliente');
  });

  it('tira um cumprimento do começo da frase e começa com maiúscula', () => {
    expect(suggestTitle('oi, preciso trocar o texto do botão')).toBe('Preciso trocar o texto do botão');
  });

  it('não confunde um pedido curto com um cumprimento', () => {
    expect(suggestTitle('Oi, troca o botão. Obrigado!')).toBe('Troca o botão');
    expect(suggestTitle('Tudo bem com o relatório novo?')).toBe('Tudo bem com o relatório novo');
  });

  it('corta uma frase longa no fim de uma palavra', () => {
    const long = 'Precisamos que o aprovador veja o histórico completo de quem já aprovou antes dele em cada pedido';
    const title = suggestTitle(long);
    expect(title).toBe('Precisamos que o aprovador veja o histórico completo de quem já aprovou');
    expect(title.length).toBeLessThanOrEqual(72);
  });

  it('usa o que houver', () => {
    expect(suggestTitle('Bom dia!')).toBe('Bom dia');
    expect(suggestTitle('   ')).toBe('');
  });
});

describe('quem pediu recentemente', () => {
  it('lista cada pessoa uma vez, a mais recente primeiro', () => {
    expect(recentRequesters(buildSampleSnapshot(NOW))).toEqual([
      'Marina Duarte',
      'Equipe de conciliação',
      'Carlos Lima',
      'Reunião de alinhamento',
    ]);
  });

  it('respeita o limite', () => {
    expect(recentRequesters(buildSampleSnapshot(NOW), 2)).toEqual(['Marina Duarte', 'Equipe de conciliação']);
  });

  it('trata maiúsculas e minúsculas diferentes como a mesma pessoa, e pula pedidos sem nome', () => {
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
