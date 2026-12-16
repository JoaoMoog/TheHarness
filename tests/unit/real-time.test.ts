import { describe, expect, it } from 'vitest';
import type { Task } from '@shared/domain/model';
import type { PipelineRun } from '@shared/domain/delivery/model';
import type { LinkedCodeSession } from '@shared/domain/vscode/sessions';
import { dayFacts, halfHours, hoursRequest, hoursToSend, realDayOf, stateHints } from '@shared/domain/vscode/real-time';
import type { RealDayInput } from '@shared/domain/vscode/real-time';
import { readChatRequests } from '@shared/domain/chat/requests';
import { createSampleApi } from '@shared/adapters/sample/api';

/** 16/12/2026 é uma quarta. Tudo em hora local, como o app. */
const DAY = '2026-12-16';
const at = (h: number, m = 0): string => new Date(2026, 11, 16, h, m).toISOString();
const SETTINGS = { workday: { start: '09:00', end: '18:00' } };

function session(id: string, taskId: string | undefined, turnsAt: string[], extra: Partial<LinkedCodeSession> = {}): LinkedCodeSession {
  return {
    id,
    source: 'chat',
    app: 'VS Code',
    title: `Sessão ${id}`,
    startedAt: turnsAt[0]!,
    lastAt: turnsAt.at(-1)!,
    turns: turnsAt.length,
    turnsAt,
    prompts: [],
    files: [],
    commits: [],
    big: false,
    bigWhy: [],
    ...(taskId ? { taskId } : {}),
    ...extra,
  };
}

function input(extra: Partial<RealDayInput>): RealDayInput {
  return { day: DAY, sessions: [], focus: [], runs: [], settings: SETTINGS, now: new Date(2026, 11, 16, 20, 0), ...extra };
}

function task(extra: Partial<Task> & Pick<Task, 'id'>): Task {
  return { title: 'Tarefa', summary: '', acceptance: [], priority: 2, stage: 'doing', repositories: [], lastActivityAt: at(10), ...extra } as Task;
}

describe('tempo real: blocos do dia', () => {
  it('pedidos a até 30 min viram um bloco, com 5 min antes e 15 depois', () => {
    const real = realDayOf(input({ sessions: [session('a', 't1', [at(10), at(10, 20), at(10, 45)])] }));
    expect(real.tasks).toHaveLength(1);
    const [block] = real.tasks[0]!.blocks;
    expect(block!.start).toBe(at(9, 55));
    expect(block!.end).toBe(at(11, 0));
    expect(real.tasks[0]!.minutes).toBe(65);
    expect(block!.sources).toEqual(['session']);
  });

  it('uma pausa maior que 30 min (o almoço) quebra em dois blocos', () => {
    const real = realDayOf(input({ sessions: [session('a', 't1', [at(11), at(11, 20), at(13, 30)])] }));
    expect(real.tasks[0]!.blocks).toHaveLength(2);
    expect(real.tasks[0]!.minutes).toBe(40 + 20);
  });

  it('só conta o horário de trabalho e o dia de trabalho', () => {
    const night = realDayOf(input({ sessions: [session('a', 't1', [at(8, 40), at(9, 10), at(17, 50), at(19)])] }));
    // 8:25–9:25 vira 9:00–9:25; 17:45–18:05 (o das 19 h fica fora) vira 17:45–18:00.
    expect(night.tasks[0]!.minutes).toBe(25 + 15);
    const sunday = realDayOf(input({ day: '2026-12-13', sessions: [session('a', 't1', [new Date(2026, 11, 13, 10).toISOString()])] }));
    expect(sunday.tasks).toEqual([]);
  });

  it('não passa de agora', () => {
    const real = realDayOf(input({ now: new Date(2026, 11, 16, 10, 10), sessions: [session('a', 't1', [at(10)])] }));
    expect(real.tasks[0]!.minutes).toBe(15);
  });

  it('commits estendem o bloco e entram como fonte', () => {
    const real = realDayOf(input({ sessions: [session('a', 't1', [at(10)], { commits: [{ sha: 'abc', at: at(10, 25), subject: 'm' }] })] }));
    expect(real.tasks[0]!.blocks[0]!.end).toBe(at(10, 40));
    expect(real.tasks[0]!.blocks[0]!.sources).toEqual(['commit', 'session']);
    expect(real.tasks[0]!.commits).toBe(1);
  });

  it('duas sessões ao mesmo tempo: a tarefa atual ganha; o minuto conta uma vez só', () => {
    const both = [session('a', 't1', [at(10), at(10, 30)]), session('b', 't2', [at(10, 10), at(10, 30)])];
    const focused = realDayOf(input({ sessions: both, focus: [{ taskId: 't1', from: at(9), to: at(12) }] }));
    expect(focused.tasks.map((each) => each.taskId)).toEqual(['t1']);
    expect(focused.tasks[0]!.minutes).toBe(50);
    const free = realDayOf(input({ sessions: both }));
    // Sem foco, a que começou por último (t2) leva os minutos em comum.
    expect(free.tasks.find((each) => each.taskId === 't2')!.minutes).toBe(40);
    expect(free.tasks.reduce((sum, each) => sum + each.minutes, 0)).toBe(50);
  });

  it('sessão sem tarefa fica em "sem tarefa" e não conta', () => {
    const real = realDayOf(input({ sessions: [session('solta', undefined, [at(14)])] }));
    expect(real.tasks).toEqual([]);
    expect(real.loose.minutes).toBe(20);
    expect(real.loose.sessions).toEqual([{ id: 'solta', title: 'Sessão solta' }]);
  });

  it('Teams (quando ligado) conta 15 min; pipeline falhada marca "corrigindo o build"', () => {
    const runs = [{ id: 'r1', taskId: 't1', startedAt: at(10), finishedAt: at(10, 20), status: 'failed' } as PipelineRun];
    const real = realDayOf(input({ sessions: [session('a', 't1', [at(11)])], teams: [{ taskId: 't1', at: at(15) }], runs }));
    const day = real.tasks[0]!;
    expect(day.minutes).toBe(20 + 15);
    expect(day.blocks[0]).toMatchObject({ fixing: true });
    expect(day.blocks[1]).toMatchObject({ sources: ['teams'] });
    expect(day.blocks[1]!.fixing).toBeUndefined();
    expect(day.pipelines).toMatchObject([{ runId: 'r1', status: 'failed' }]);
    expect(dayFacts(day, 0.5)).toContain('pipeline falhou');
  });
});

describe('tempo real: o lote', () => {
  const real = realDayOf(input({ sessions: [session('a', 't1', [at(10), at(10, 30), at(11), at(11, 30), at(12)]), session('b', 't2', [at(15)])] }));

  it('lança de meia em meia hora, só com card, menos o que já foi lançado no dia', () => {
    expect(halfHours(125)).toBe(2);
    const tasks = [task({ id: 't1', cardId: 10, hours: { sent: [{ day: DAY, hours: 1, at: at(13) }] } as never }), task({ id: 't2' })];
    const items = hoursToSend(real, tasks);
    expect(items.map((each) => [each.task.id, each.hours])).toEqual([['t1', 1.5]]);
    const request = hoursRequest(DAY, items[0]!);
    expect(request).toMatchObject({ kind: 'card-hours', cardId: 10, day: DAY, hours: 1.5 });
    expect(request.facts).toMatch(/^1,5 h, 1 sessão no VS Code/);
  });

  it('sugere o estado do card: começou ou foi para homologação', () => {
    const hints = stateHints([
      { task: task({ id: 'a', card: { category: 'proposed' } as never }) },
      { task: task({ id: 'b', stage: 'homologation', card: { category: 'in-progress' } as never }) },
      { task: task({ id: 'c', card: { category: 'in-progress' } as never }) },
    ]);
    expect(hints).toEqual([
      { taskId: 'a', to: 'in-progress' },
      { taskId: 'b', to: 'resolved' },
    ]);
  });

  it('o pedido "card-hours" guardado volta igual e recusa horas fora de 0–24', () => {
    const base = { id: 'x', kind: 'card-hours', taskId: 't1', cardId: 10, title: 'T', day: DAY, hours: 2, facts: 'f', status: 'waiting', origin: 'real-time', at: at(18) };
    expect(readChatRequests([base])).toMatchObject([{ kind: 'card-hours', hours: 2, origin: 'real-time' }]);
    expect(readChatRequests([{ ...base, hours: 30 }])).toEqual([]);
    expect(readChatRequests([{ ...base, day: 'ontem' }])).toEqual([]);
  });
});

describe('tempo real no exemplo', () => {
  it('monta o lote em "Para aprovar" e, aprovado, soma no Completed Work', async () => {
    const NOW = new Date(2026, 11, 16, 17, 0);
    const api = createSampleApi({ now: () => NOW, agentDelayMs: 0, stageDelayMs: 0 });
    await api.refreshCodeSessions();
    const first = await api.proposeRealTime();
    expect(first.count).toBeGreaterThan(0);
    let snapshot = await api.getSnapshot();
    const hours = snapshot.chatRequests!.filter((each) => each.kind === 'card-hours' && each.status === 'waiting');
    expect(hours.length).toBeGreaterThan(0);
    expect(hours.every((each) => each.origin === 'real-time' && each.batch?.id === first.batchId)).toBe(true);
    expect(snapshot.settings.realTimeDays).toContain(toDay(NOW));

    // De novo no mesmo dia: o que já espera não se repete.
    expect((await api.proposeRealTime()).count).toBe(0);

    const one = hours[0]!;
    if (one.kind !== 'card-hours') throw new Error('tipo');
    await api.approveChatRequest(one.id);
    snapshot = await api.getSnapshot();
    expect(snapshot.chatRequests!.find((each) => each.id === one.id)!.status).toBe('done');
    const sent = snapshot.tasks.find((each) => each.id === one.taskId)!.hours?.sent ?? [];
    expect(sent.reduce((sum, each) => sum + each.hours, 0)).toBe(one.hours);
  });
});

function toDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
