import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot } from '../../src/shared/adapters/sample/snapshot';
import { dayMoment, momentStarts } from '../../src/shared/domain/control/moment';
import { arrangeMain, blockVoice, roomVoices } from '../../src/shared/domain/control/calm';
import type { BlockVoice } from '../../src/shared/domain/control/calm';
import { NOW_WEIGHT, nowQueue, withoutSkipped } from '../../src/shared/domain/control/now-queue';
import { needsMe } from '../../src/shared/domain/control/needs-me';
import { parseCommand } from '../../src/shared/domain/control/command';
import { DEFAULT_LAYOUT, isQuiet, normalizeLayout, setQuiet } from '../../src/shared/domain/control/layout';
import type { RoomBlockId } from '../../src/shared/domain/control/layout';
import type { Snapshot } from '../../src/shared/domain/snapshot';

/** A Sala mais simples (0.30.0): o momento do dia, os blocos calmos, o "Agora" e os pedidos escritos. */

const at = (clock: string): Date => new Date(`2026-12-14T${clock}:00`);
const workday = { workday: { start: '09:00', end: '18:00' } };

describe('o momento do dia', () => {
  it('manhã nas duas primeiras horas, fim do dia uma hora antes do fim do expediente', () => {
    // O fim do dia começa uma hora antes do fim do expediente (18:00): às 17:00.
    expect(momentStarts(workday)).toEqual({ day: 11 * 60, evening: 17 * 60 });
    expect(dayMoment(workday, at('07:30'))).toBe('morning');
    expect(dayMoment(workday, at('10:59'))).toBe('morning');
    expect(dayMoment(workday, at('11:00'))).toBe('day');
    expect(dayMoment(workday, at('16:59'))).toBe('day');
    expect(dayMoment(workday, at('17:00'))).toBe('evening');
    expect(dayMoment(workday, at('22:00'))).toBe('evening');
  });

  it('segue o fim do expediente que a pessoa escolheu', () => {
    const early = { workday: { start: '08:00', end: '16:00' } };
    expect(dayMoment(early, at('14:59'))).toBe('day');
    expect(dayMoment(early, at('15:00'))).toBe('evening');
  });


});

describe('blocos que só falam quando têm algo a dizer', () => {
  const now = at('14:00');
  const sample = buildSampleSnapshot(now);

  it('os do alto e as tarefas sempre falam', () => {
    for (const block of ['needsMe', 'tasks', 'team', 'incidents', 'myDay'] as RoomBlockId[]) {
      expect(blockVoice(block, sample, { now, systemId: null })).toEqual({ kind: 'speaks' });
    }
  });

  it('a saúde toda verde é calma; um vermelho fala', () => {
    const green: Snapshot = { ...sample, runs: [], drift: [], releases: [], tasks: sample.tasks.map((task) => ({ ...task, promotions: { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } } })) } as Snapshot;
    expect(blockVoice('health', green, { now, systemId: null }).kind).toBe('calm');
    expect(blockVoice('health', sample, { now, systemId: null }).kind).toBe('speaks');
  });

  it('um bloco vazio continua falando: a tela vazia ensina o que conectar', () => {
    const empty: Snapshot = { ...sample, systems: [], repositories: [] } as Snapshot;
    expect(blockVoice('health', empty, { now, systemId: null })).toEqual({ kind: 'speaks' });
    expect(blockVoice('forecasts', empty, { now, systemId: null })).toEqual({ kind: 'speaks' });
  });

  it('arruma a área principal: os calmos no pé, os abertos voltam (0.64.0: sem momento do dia)', () => {
    const blocks: RoomBlockId[] = ['myDay', 'health', 'awsCost'];
    const voices = Object.fromEntries(blocks.map((block) => [block, { kind: 'speaks' }])) as Record<RoomBlockId, BlockVoice>;
    voices.health = { kind: 'calm' };
    expect(arrangeMain(blocks, voices)).toEqual({ shown: ['myDay', 'awsCost'], calm: ['health'] });
    expect(arrangeMain(blocks, voices, { opened: ['health'] }).shown).toContain('health');
    expect(roomVoices(sample, { now, systemId: null }).needsMe).toEqual({ kind: 'speaks' });
  });
});

describe('Agora', () => {
  const now = at('09:30');
  const sample = buildSampleSnapshot(now);
  const needs = needsMe(sample, now, null);

  it('junta a caixa, o próximo passo da tarefa atual e, de manhã, a daily, o mais importante primeiro', () => {
    const current = sample.tasks.find((task) => task.id === sample.focus?.taskId);
    const queue = nowQueue(sample, { needs, now, moment: 'morning', ...(current ? { current } : {}) });
    expect(queue.length).toBeGreaterThan(needs.length);
    expect(queue.some((item) => item.kind === 'daily')).toBe(true);
    for (let index = 1; index < queue.length; index++) expect(queue[index - 1]!.weight).toBeGreaterThanOrEqual(queue[index]!.weight);
    expect(queue.find((item) => item.kind === 'daily')!.weight).toBe(NOW_WEIGHT.daily);
  });

  it('no fim do dia, o Agora não pede mais nada além do que espera você', () => {
    const evening = at('17:40');
    expect(nowQueue(sample, { needs: [], now: evening, moment: 'evening' })).toEqual([]);
  });

  it('sem tarefa atual, sugere por onde começar (menos no fim do dia)', () => {
    const task = sample.tasks.find((each) => each.stage === 'todo')!;
    const suggestion = { taskId: task.id, reasons: [{ kind: 'next-in-line' as const }], score: 1 };
    expect(nowQueue(sample, { needs: [], now, moment: 'day', suggestion }).map((item) => item.kind)).toEqual(['suggest']);
    expect(nowQueue(sample, { needs: [], now, moment: 'evening', suggestion }).map((item) => item.kind)).toEqual([]);
  });

  it('"Depois" tira da frente; tudo para depois deixa a frente vazia', () => {
    const queue = nowQueue(sample, { needs, now, moment: 'morning' });
    const first = queue[0]!;
    expect(withoutSkipped(queue, new Set([first.id]))[0]?.id).not.toBe(first.id);
    expect(withoutSkipped(queue, new Set(queue.map((item) => item.id)))).toEqual([]);
  });
});

describe('pedidos escritos', () => {
  const now = at('09:30');
  const sample = buildSampleSnapshot(now);

  it('entende foco e a daily', () => {
    expect(parseCommand('foco 30 min', sample, now)).toEqual({ kind: 'focus', minutes: 30 });
    expect(parseCommand('modo foco', sample, now)).toEqual({ kind: 'focus' });
    expect(parseCommand('foco 2h', sample, now)).toEqual({ kind: 'focus', minutes: 120 });
    expect(parseCommand('foco 5 min', sample, now)).toBeNull();
    expect(parseCommand('daily', sample, now)).toEqual({ kind: 'daily' });
    expect(parseCommand('ver a daily', sample, now)).toEqual({ kind: 'daily' });
  });
});

describe('como a Sala se arruma, guardado', () => {
  it('calma por padrão; guarda só o que difere; um "acompanhar o dia" antigo é ignorado (0.64.0)', () => {
    expect(isQuiet(DEFAULT_LAYOUT)).toBe(true);
    const off = setQuiet(DEFAULT_LAYOUT, false);
    expect(off).toMatchObject({ quiet: false });
    expect(normalizeLayout({ ...JSON.parse(JSON.stringify(off)), followDay: false })).toEqual({ ...off });
    expect(setQuiet(off, true)).not.toHaveProperty('quiet');
    expect(normalizeLayout({ mode: 'complete', quiet: 'sim' })).not.toHaveProperty('quiet');
  });
});
