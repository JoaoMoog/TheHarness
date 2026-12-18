import { describe, expect, it } from 'vitest';
import type { InboxItem } from '@shared/domain/model';
import { dueFromText, priorityFromText } from '@shared/domain/tasks/due';
import { organizeInputOf, readOrganizeAnswer, rulesDraft } from '@shared/domain/tasks/organize';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';

/** Uma quarta-feira. */
const NOW = new Date(2026, 10, 25, 9, 30);
const sample = buildSampleSnapshot(NOW);

const request = (text: string, extra: Partial<InboxItem> = {}): InboxItem => ({
  id: 'in-9',
  text,
  from: 'Marina Duarte',
  source: 'teams',
  receivedAt: NOW.toISOString(),
  ...extra,
});

describe('prazos escritos por extenso', () => {
  it.each([
    ['O financeiro fecha na sexta.', '2026-11-27'],
    ['Preciso disso hoje.', '2026-11-25'],
    ['Consegue até amanhã?', '2026-11-26'],
    ['Pode ser depois de amanhã.', '2026-11-27'],
    // Dito numa quarta-feira, "quarta" é a da semana que vem.
    ['Entrega na quarta.', '2026-12-02'],
    ['Até terça-feira, por favor.', '2026-12-01'],
    ['Vence dia 30.', '2026-11-30'],
    // Um dia que já passou neste mês é o do mês que vem.
    ['Vence dia 10.', '2026-12-10'],
    ['Prazo 30/11.', '2026-11-30'],
    ['Foi combinado para 10/11.', '2027-11-10'],
    ['Até 5/1/2027.', '2027-01-05'],
    ['Na semana que vem.', '2026-12-04'],
    ['Até o fim do mês.', '2026-11-30'],
    // O primeiro que foi dito é o que vale.
    ['Amanhã ou no máximo sexta.', '2026-11-26'],
  ])('"%s" é %s', (text, due) => {
    expect(dueFromText(text, NOW)).toBe(due);
  });

  it('não encontra nenhum onde não há, nem onde o dia não existe', () => {
    expect(dueFromText('O PDF sai sem o total.', NOW)).toBeUndefined();
    expect(dueFromText('Vence 31/02.', NOW)).toBeUndefined();
  });

  it('entende o quanto é urgente', () => {
    expect(priorityFromText('É urgente, o cliente está parado em produção!')).toBe(1);
    expect(priorityFromText('Sem pressa, quando der.')).toBe(3);
    expect(priorityFromText('Não é urgente.')).toBe(3);
    expect(priorityFromText('O PDF sai sem o total.')).toBe(2);
  });
});

describe('o que a IA fica sabendo sobre um pedido', () => {
  it('o pedido, o dia de hoje, os sistemas com os repositórios, as tarefas em andamento e as notas que combinam', () => {
    const input = organizeInputOf(sample, request('O PDF do extrato sai sem o total.', { systemId: 'portal' }), NOW);
    expect(input.request).toEqual({ text: 'O PDF do extrato sai sem o total.', from: 'Marina Duarte', receivedAt: NOW.toISOString(), systemId: 'portal' });
    expect(input.today).toEqual({ date: '2026-11-25', weekday: 'quarta-feira' });
    expect(input.systems.map((system) => system.id)).toEqual(sample.systems.map((system) => system.id));
    expect(input.systems[0]!.repositories.length).toBeGreaterThan(0);
    // Tarefas concluídas não são oferecidas.
    expect(input.openTasks.every((task) => sample.tasks.find((each) => each.id === task.id)?.stage !== 'done')).toBe(true);
    expect(input.notes.some((note) => note.text.includes('PDF'))).toBe(true);
    // O organizador não escreve código: o modelo "para o resto" (o Haiku 5.5 da lista), com raciocínio baixo.
    expect(input.model).toBe('claude-haiku-5.5#effort=low');
  });

  it('nunca envia mais do que uma conversa longa precisa', () => {
    const input = organizeInputOf(sample, request('a'.repeat(20_000)), NOW);
    expect(input.request.text).toHaveLength(8000);
  });
});

describe('conferindo o que a IA respondeu', () => {
  const item = request('O PDF do extrato sai sem o total. O financeiro fecha na sexta.');

  it('aceita uma tarefa nova como foi escrita, só que limpa', () => {
    const answer = {
      kind: 'new',
      title: '  Total no PDF\n do extrato  ',
      summary: 'O PDF do extrato precisa mostrar o total.',
      acceptance: ['O total aparece no fim do PDF.', '', 'O total soma as linhas.\u0007'],
      systemId: sample.systems[0]!.id,
      priority: 1,
      dueOn: '2026-11-27',
      requestedBy: 'Marina Duarte',
      taskId: null,
      why: null,
    };
    expect(readOrganizeAnswer(JSON.stringify(answer), sample, item, NOW)).toEqual({
      kind: 'new',
      draft: {
        title: 'Total no PDF do extrato',
        summary: 'O PDF do extrato precisa mostrar o total.',
        acceptance: ['O total aparece no fim do PDF.', 'O total soma as linhas.'],
        systemId: sample.systems[0]!.id,
        priority: 1,
        dueOn: '2026-11-27',
      },
      requestedBy: 'Marina Duarte',
    });
  });

  it('não acredita num sistema ou numa tarefa que ela inventou, nem num prazo impossível', () => {
    const made = readOrganizeAnswer(
      { kind: 'follow-up', taskId: 't-inventada', title: null, summary: null, acceptance: [], systemId: 'sistema-inventado', priority: 9, dueOn: '2026-02-30', requestedBy: null },
      sample,
      item,
      NOW,
    );
    // Uma pendência de uma tarefa que não existe é trabalho novo, rascunhado a partir do pedido.
    expect(made).toMatchObject({ kind: 'new', draft: { title: 'O PDF do extrato sai sem o total', priority: 2, dueOn: '2026-11-27' }, requestedBy: 'Marina Duarte' });
    expect(made?.kind === 'new' ? made.draft.systemId : 'x').toBeUndefined();

    const past = readOrganizeAnswer({ kind: 'new', title: 'x', dueOn: '2026-11-01' }, sample, item, NOW);
    expect(past?.kind === 'new' ? past.draft.dueOn : '').toBe('2026-11-27');
    // "Sem prazo" também é uma resposta.
    const none = readOrganizeAnswer({ kind: 'new', title: 'x', dueOn: null }, sample, item, NOW);
    expect(none?.kind === 'new' ? none.draft.dueOn : '').toBeUndefined();
  });

  it('arquiva uma pendência numa tarefa em andamento', () => {
    const task = sample.tasks.find((candidate) => candidate.stage === 'doing')!;
    expect(readOrganizeAnswer({ kind: 'follow-up', taskId: task.id }, sample, item, NOW)).toEqual({ kind: 'follow-up', taskId: task.id });
  });

  it('diz por que algo não é pedido, com as palavras dela ou as do app', () => {
    expect(readOrganizeAnswer({ kind: 'not-a-request', why: 'É um agradecimento.' }, sample, item, NOW)).toEqual({ kind: 'not-a-request', why: 'É um agradecimento.' });
    expect(readOrganizeAnswer({ kind: 'not-a-request', why: null }, sample, item, NOW)).toEqual({ kind: 'not-a-request', why: 'Não parece um pedido de trabalho.' });
  });

  it('encontra a resposta no meio das palavras, e desiste do que não é resposta', () => {
    expect(readOrganizeAnswer('Claro! {"kind":"not-a-request","why":"ok"} Até mais.', sample, item, NOW)).toEqual({ kind: 'not-a-request', why: 'ok' });
    expect(readOrganizeAnswer('Não sei responder.', sample, item, NOW)).toBeNull();
    expect(readOrganizeAnswer({ kind: 'talvez' }, sample, item, NOW)).toBeNull();
    expect(readOrganizeAnswer(['new'], sample, item, NOW)).toBeNull();
  });
});

describe('o rascunho que as regras simples fazem', () => {
  it('a primeira frase, o pedido, o prazo e a urgência que as palavras dão', () => {
    expect(rulesDraft(request('Bom dia! O PDF sai sem o total. É urgente, fecha amanhã.'), { systems: [], repositories: [] }, NOW)).toEqual({
      title: 'O PDF sai sem o total',
      summary: 'Bom dia! O PDF sai sem o total. É urgente, fecha amanhã.',
      acceptance: [],
      priority: 1,
      dueOn: '2026-11-26',
    });
  });

  it('o sistema: o marcado, o único, ou aquele cujo repositório o pedido cita', () => {
    const portal = sample.systems[0]!;
    const [one, two] = sample.systems;
    expect(rulesDraft(request('x', { systemId: two!.id }), sample, NOW).systemId).toBe(two!.id);
    expect(rulesDraft(request('x'), { systems: [one!], repositories: sample.repositories }, NOW).systemId).toBe(one!.id);
    const repository = sample.repositories.find((candidate) => portal.repositoryIds.includes(candidate.id))!;
    expect(rulesDraft(request(`O ${repository.name} está lento.`), sample, NOW).systemId).toBe(portal.id);
    expect(rulesDraft(request('Algo está lento.'), sample, NOW).systemId).toBeUndefined();
  });
});
