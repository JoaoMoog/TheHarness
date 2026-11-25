import { describe, expect, it } from 'vitest';
import type { InboxItem } from '@shared/domain';
import { dueFromText, priorityFromText } from '@shared/rules/due';
import { organizeInputOf, readOrganizeAnswer, rulesDraft } from '@shared/rules/organize';
import { buildSampleSnapshot } from '@shared/sample/snapshot';

/** A Wednesday. */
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

describe('deadlines written in words', () => {
  it.each([
    ['O financeiro fecha na sexta.', '2026-11-27'],
    ['Preciso disso hoje.', '2026-11-25'],
    ['Consegue até amanhã?', '2026-11-26'],
    ['Pode ser depois de amanhã.', '2026-11-27'],
    // Said on a Wednesday, "quarta" is next week's.
    ['Entrega na quarta.', '2026-12-02'],
    ['Até terça-feira, por favor.', '2026-12-01'],
    ['Vence dia 30.', '2026-11-30'],
    // A day that already went by this month is next month's.
    ['Vence dia 10.', '2026-12-10'],
    ['Prazo 30/11.', '2026-11-30'],
    ['Foi combinado para 10/11.', '2027-11-10'],
    ['Até 5/1/2027.', '2027-01-05'],
    ['Na semana que vem.', '2026-12-04'],
    ['Até o fim do mês.', '2026-11-30'],
    // The first one said is the one that counts.
    ['Amanhã ou no máximo sexta.', '2026-11-26'],
  ])('"%s" is %s', (text, due) => {
    expect(dueFromText(text, NOW)).toBe(due);
  });

  it('finds none where there is none, or where the day does not exist', () => {
    expect(dueFromText('O PDF sai sem o total.', NOW)).toBeUndefined();
    expect(dueFromText('Vence 31/02.', NOW)).toBeUndefined();
  });

  it('reads how urgent it is', () => {
    expect(priorityFromText('É urgente, o cliente está parado em produção!')).toBe(1);
    expect(priorityFromText('Sem pressa, quando der.')).toBe(3);
    expect(priorityFromText('Não é urgente.')).toBe(3);
    expect(priorityFromText('O PDF sai sem o total.')).toBe(2);
  });
});

describe('what the AI is told about a request', () => {
  it('the request, today, the systems with their repositories, the tasks under way and the notes that match', () => {
    const input = organizeInputOf(sample, request('O PDF do extrato sai sem o total.', { systemId: 'portal' }), NOW);
    expect(input.request).toEqual({ text: 'O PDF do extrato sai sem o total.', from: 'Marina Duarte', receivedAt: NOW.toISOString(), systemId: 'portal' });
    expect(input.today).toEqual({ date: '2026-11-25', weekday: 'quarta-feira' });
    expect(input.systems.map((system) => system.id)).toEqual(sample.systems.map((system) => system.id));
    expect(input.systems[0]!.repositories.length).toBeGreaterThan(0);
    // Finished tasks are not offered.
    expect(input.openTasks.every((task) => sample.tasks.find((each) => each.id === task.id)?.stage !== 'done')).toBe(true);
    expect(input.notes.some((note) => note.text.includes('PDF'))).toBe(true);
    expect(input.model).toBe('auto');
  });

  it('never sends more than a long conversation needs', () => {
    const input = organizeInputOf(sample, request('a'.repeat(20_000)), NOW);
    expect(input.request.text).toHaveLength(8000);
  });
});

describe('checking what the AI answered', () => {
  const item = request('O PDF do extrato sai sem o total. O financeiro fecha na sexta.');

  it('takes a new task as written, cleaned up', () => {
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

  it('does not believe a system or a task it made up, nor an impossible deadline', () => {
    const made = readOrganizeAnswer(
      { kind: 'follow-up', taskId: 't-inventada', title: null, summary: null, acceptance: [], systemId: 'sistema-inventado', priority: 9, dueOn: '2026-02-30', requestedBy: null },
      sample,
      item,
      NOW,
    );
    // A follow-up of a task that does not exist is new work, drafted from the request.
    expect(made).toMatchObject({ kind: 'new', draft: { title: 'O PDF do extrato sai sem o total', priority: 2, dueOn: '2026-11-27' }, requestedBy: 'Marina Duarte' });
    expect(made?.kind === 'new' ? made.draft.systemId : 'x').toBeUndefined();

    const past = readOrganizeAnswer({ kind: 'new', title: 'x', dueOn: '2026-11-01' }, sample, item, NOW);
    expect(past?.kind === 'new' ? past.draft.dueOn : '').toBe('2026-11-27');
    // "No deadline" is an answer too.
    const none = readOrganizeAnswer({ kind: 'new', title: 'x', dueOn: null }, sample, item, NOW);
    expect(none?.kind === 'new' ? none.draft.dueOn : '').toBeUndefined();
  });

  it('files a follow-up under a task that is under way', () => {
    const task = sample.tasks.find((candidate) => candidate.stage === 'doing')!;
    expect(readOrganizeAnswer({ kind: 'follow-up', taskId: task.id }, sample, item, NOW)).toEqual({ kind: 'follow-up', taskId: task.id });
  });

  it('says why something is not a request, in its words or the app\'s', () => {
    expect(readOrganizeAnswer({ kind: 'not-a-request', why: 'É um agradecimento.' }, sample, item, NOW)).toEqual({ kind: 'not-a-request', why: 'É um agradecimento.' });
    expect(readOrganizeAnswer({ kind: 'not-a-request', why: null }, sample, item, NOW)).toEqual({ kind: 'not-a-request', why: 'Não parece um pedido de trabalho.' });
  });

  it('finds the answer among words, and gives up on what is not one', () => {
    expect(readOrganizeAnswer('Claro! {"kind":"not-a-request","why":"ok"} Até mais.', sample, item, NOW)).toEqual({ kind: 'not-a-request', why: 'ok' });
    expect(readOrganizeAnswer('Não sei responder.', sample, item, NOW)).toBeNull();
    expect(readOrganizeAnswer({ kind: 'talvez' }, sample, item, NOW)).toBeNull();
    expect(readOrganizeAnswer(['new'], sample, item, NOW)).toBeNull();
  });
});

describe('the draft plain rules make', () => {
  it('the first sentence, the request, the deadline and the urgency the words give', () => {
    expect(rulesDraft(request('Bom dia! O PDF sai sem o total. É urgente, fecha amanhã.'), { systems: [], repositories: [] }, NOW)).toEqual({
      title: 'O PDF sai sem o total',
      summary: 'Bom dia! O PDF sai sem o total. É urgente, fecha amanhã.',
      acceptance: [],
      priority: 1,
      dueOn: '2026-11-26',
    });
  });

  it('the system: the one marked, the only one, or the one whose repository the request names', () => {
    const portal = sample.systems[0]!;
    const [one, two] = sample.systems;
    expect(rulesDraft(request('x', { systemId: two!.id }), sample, NOW).systemId).toBe(two!.id);
    expect(rulesDraft(request('x'), { systems: [one!], repositories: sample.repositories }, NOW).systemId).toBe(one!.id);
    const repository = sample.repositories.find((candidate) => portal.repositoryIds.includes(candidate.id))!;
    expect(rulesDraft(request(`O ${repository.name} está lento.`), sample, NOW).systemId).toBe(portal.id);
    expect(rulesDraft(request('Algo está lento.'), sample, NOW).systemId).toBeUndefined();
  });
});
