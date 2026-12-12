import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Task } from '@shared/domain/model';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { emptyState, migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { learningActions } from '@shared/application/learning/learning';
import { deliveredAt, flowReport, flowStepOf, readFlowLog, taskJourney, trimFlowLog, withFlowLog, workHoursBetween } from '@shared/domain/tasks/flow-time';
import type { FlowMark } from '@shared/domain/tasks/flow-time';
import { isBug, originGuesses, reopens, reworkReport } from '@shared/domain/tasks/bug-origin';
import { lessonCandidates, lessonLine, reviewRemarks, themeOf } from '@shared/domain/review/lessons';
import type { ReviewRemark } from '@shared/domain/review/lessons';
import { agentGuideOf, guideText } from '@shared/domain/ai/agent-guides';

/**
 * Aprender: o tempo em cada etapa (onde o trabalho espera), o bug ligado à
 * entrega de origem e as regras que a revisão aprendeu.
 */

/** Quinta-feira, 10 de dezembro de 2026, 15:00. */
const NOW = new Date(2026, 11, 10, 15, 0);
const at = (day: number, hour = 10, minute = 0): string => new Date(2026, 11, day, hour, minute).toISOString();

function sample(): Snapshot {
  return buildSampleSnapshot(NOW);
}

function byId(snapshot: Snapshot, id: string): Task {
  return snapshot.tasks.find((task) => task.id === id)!;
}

describe('a etapa de cada tarefa', () => {
  it('lê a etapa pelo que a tarefa mostra', () => {
    const snapshot = sample();
    expect(flowStepOf(byId(snapshot, 't-4498'))).toBe('coding');
    expect(flowStepOf(byId(snapshot, 't-4540'))).toBe('blocked');
    // A subida para produção está agendada, mas o cliente ainda testa: vale a homologação.
    expect(flowStepOf(byId(snapshot, 't-4467'))).toBe('homolog');
    expect(flowStepOf(byId(snapshot, 't-4521'))).toBe('release');
    expect(flowStepOf(byId(snapshot, 't-4412'))).toBe('done');
    const task = byId(snapshot, 't-4521');
    expect(flowStepOf({ ...task, review: { status: 'changes-requested' } })).toBe('fixing');
    expect(
      flowStepOf({
        ...task,
        promotions: { ...task.promotions, hml: { status: 'pr-open' } },
      }),
    ).toBe('review');
    expect(
      flowStepOf({
        ...task,
        stage: 'todo',
        promotions: {
          dev: { status: 'not-started' },
          hml: { status: 'not-started' },
          prod: { status: 'not-started' },
        },
      }),
    ).toBe('queue');
  });

  it('anota uma marca quando a etapa muda, e só então', () => {
    const before = sample();
    const task = byId(before, 't-4498');
    const same = withFlowLog(
      before,
      {
        ...before,
        tasks: before.tasks.map((each) => (each.id === task.id ? { ...each, title: 'outro título' } : each)),
      },
      at(10, 15),
    );
    expect(same.flowLog).toEqual(before.flowLog);
    const moved = withFlowLog(
      before,
      {
        ...before,
        tasks: before.tasks.map((each) => (each.id === task.id ? { ...each, waitingOn: { who: 'Ana', since: at(10, 15) } } : each)),
      },
      at(10, 15),
    );
    expect(moved.flowLog!.at(-1)).toEqual({
      taskId: 't-4498',
      step: 'blocked',
      at: at(10, 15),
    });
  });

  it('guarda as marcas e esquece as velhas, menos a última de cada tarefa', () => {
    const log: FlowMark[] = [
      { taskId: 'a', step: 'queue', at: at(1) },
      { taskId: 'a', step: 'coding', at: new Date(2026, 5, 2).toISOString() },
      { taskId: 'b', step: 'queue', at: new Date(2026, 4, 1).toISOString() },
      { taskId: 'gone', step: 'queue', at: at(1) },
    ];
    expect(
      trimFlowLog([...log].reverse(), [{ id: 'a' }, { id: 'b' }], at(10))
        .map((mark) => mark.taskId)
        .sort(),
    ).toEqual(['a', 'b']);
    expect(readFlowLog([...log, { taskId: 'a', step: 'nada', at: at(2) }, 'lixo'], new Set(['a']))).toHaveLength(2);
    const snapshot = sample();
    const again = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(snapshot)))), []);
    expect(again.flowLog).toEqual(snapshot.flowLog);
  });

  it('conta só as horas úteis: o fim de semana e a noite ficam de fora', () => {
    const settings = { workday: { start: '09:00', end: '18:00' } };
    // Sexta 17h até segunda 10h: 1 h na sexta e 1 h na segunda.
    expect(workHoursBetween(new Date(2026, 11, 4, 17).getTime(), new Date(2026, 11, 7, 10).getTime(), settings)).toBe(2);
  });
});

describe('onde o trabalho espera', () => {
  it('soma por etapa, aponta o maior gargalo e o que espera agora', () => {
    const report = flowReport(sample(), NOW, 7);
    expect(report.hasData).toBe(true);
    expect(report.wait).toBeGreaterThan(0);
    expect(report.waitShare).toBeGreaterThan(0);
    expect(report.waitShare).toBeLessThan(1);
    expect(report.bottleneck).toBeDefined();
    expect(['review', 'homolog', 'release', 'blocked']).toContain(report.bottleneck!.step);
    expect(report.waitingNow.map((item) => item.task.id)).toEqual(expect.arrayContaining(['t-4540', 't-4467']));
    expect(report.waitingNow.every((item, index, all) => index === 0 || all[index - 1]!.hours >= item.hours)).toBe(true);
  });

  it('sem marcas, diz que a conta começa agora', () => {
    const report = flowReport({ ...sample(), flowLog: [] }, NOW, 7);
    expect(report.hasData).toBe(false);
    expect(report.bottleneck).toBeUndefined();
  });

  it('diz quando uma tarefa foi entregue e mostra o caminho dela', () => {
    const snapshot = sample();
    expect(deliveredAt(byId(snapshot, 't-4412'), snapshot.flowLog)).toBe(byId(snapshot, 't-4412').promotions.prod.updatedAt);
    expect(deliveredAt(byId(snapshot, 't-4498'), snapshot.flowLog)).toBeUndefined();
    const journey = taskJourney(snapshot, 't-4467', NOW);
    expect(journey.at(-1)).toMatchObject({ step: 'homolog' });
    expect(journey.at(-1)!.to).toBeUndefined();
  });
});

describe('o bug que voltou', () => {
  it('liga o bug da segunda via à entrega dos juros, que subiu pouco antes', () => {
    const snapshot = sample();
    const bug = byId(snapshot, 't-4498');
    expect(isBug(bug)).toBe(true);
    expect(isBug(byId(snapshot, 't-3260'))).toBe(false);
    const [guess] = originGuesses(bug, snapshot);
    expect(guess?.task.id).toBe('t-4412');
    expect(guess?.words).toContain('juros');
    expect(guess?.sameRepository).toBe(true);
  });

  it('acha o card que estava feito e voltou a andar', () => {
    expect(
      reopens([
        { taskId: 'a', step: 'coding', at: at(1) },
        { taskId: 'a', step: 'done', at: at(2) },
        { taskId: 'a', step: 'fixing', at: at(3) },
        { taskId: 'a', step: 'done', at: at(4) },
      ]),
    ).toEqual([{ taskId: 'a', at: at(3) }]);
  });

  it('confirmar liga o bug, guarda a armadilha no Cérebro e entra no retrabalho por sistema', async () => {
    let snapshot = sample();
    let sequence = 0;
    const actions = learningActions({
      read: () => snapshot,
      write: (next) => (snapshot = next),
      context: () => ({
        now: NOW.toISOString(),
        newId: (prefix) => `${prefix}-${++sequence}`,
      }),
    });
    expect(reworkReport(snapshot, NOW).toConfirm.map((item) => item.bug.id)).toEqual(['t-4498']);
    await actions.judgeBugOrigin('t-4498', 't-4412', 'confirmed');
    expect(byId(snapshot, 't-4498').bugOrigins).toEqual([expect.objectContaining({ taskId: 't-4412', verdict: 'confirmed' })]);
    expect(snapshot.brain.some((note) => note.kind === 'careful' && note.text.includes('Ajuste no cálculo de juros'))).toBe(true);
    const report = reworkReport(snapshot, NOW);
    expect(report.toConfirm).toEqual([]);
    expect(report.bySystem.find((system) => system.systemId === 'portal')).toMatchObject({ bugs: 1 });
    // "Não é" tira a sugestão; desfazer volta a sugerir.
    await actions.judgeBugOrigin('t-4498', 't-4412', 'dismissed');
    expect(originGuesses(byId(snapshot, 't-4498'), snapshot)).toEqual([]);
    await actions.judgeBugOrigin('t-4498', 't-4412', null);
    expect(originGuesses(byId(snapshot, 't-4498'), snapshot)[0]?.task.id).toBe('t-4412');
  });
});

describe('a revisão que aprende', () => {
  it('reconhece os temas dos comentários', () => {
    expect(themeOf('A taxa pode vir nula do cadastro')?.id).toBe('null');
    expect(themeOf('O log fica sem contexto')?.id).toBe('log-context');
    expect(themeOf('catch vazio engole o erro')?.id).toBe('swallowed-error');
    expect(themeOf('Senha escrita no código')?.id).toBe('secret');
    expect(themeOf('Falta um teste para esse caso')?.id).toBe('tests');
    expect(themeOf('Ótima mudança')).toBeUndefined();
  });

  it('sugere uma regra quando o tema volta 3 vezes em 2 lugares, e agrupa os comentários sem tema', () => {
    const remark = (text: string, ref: string, when = at(8)): ReviewRemark => ({
      source: 'person',
      text,
      at: when,
      ref,
      title: ref,
    });
    const remarks = [
      remark('pode vir nulo aqui', 'a'),
      remark('valor nulo sem tratar', 'a'),
      remark('esse campo pode vir nulo', 'a'),
      remark('Use o componente BotaoPadrao do design system', 'b'),
      remark('Use o componente BotaoPadrao do design system aqui também', 'c'),
      remark('Prefira o componente BotaoPadrao do design system', 'd'),
      // Velho demais para contar.
      remark('valor nulo de novo', 'e', new Date(2026, 8, 1).toISOString()),
    ];
    const found = lessonCandidates(remarks, [], NOW);
    // Os três "nulo" foram no mesmo lugar: ainda não é regra.
    expect(found.map((candidate) => candidate.key)).toEqual([expect.stringMatching(/^w:/)]);
    expect(found[0]!.count).toBe(3);
    expect(lessonCandidates([...remarks, remark('outro nulo', 'f')], [], NOW).map((candidate) => candidate.key)).toContain('null');
  });

  it('lê os achados da IA e os comentários das pessoas do exemplo', () => {
    const snapshot = sample();
    const remarks = reviewRemarks(snapshot);
    expect(remarks.some((remark) => remark.source === 'task-review')).toBe(true);
    expect(
      lessonCandidates(remarks, [], NOW)
        .map((candidate) => candidate.key)
        .sort(),
    ).toEqual(['log-context', 'null']);
  });

  it('adotar põe a regra no "deve" do revisor e no Cérebro; deixar de cobrar tira dos dois', async () => {
    let snapshot = sample();
    let sequence = 0;
    const actions = learningActions({
      read: () => snapshot,
      write: (next) => (snapshot = next),
      context: () => ({
        now: NOW.toISOString(),
        newId: (prefix) => `${prefix}-${++sequence}`,
      }),
    });
    await actions.adoptLesson('null', 'Trate nulos antes de usar.');
    expect(agentGuideOf(snapshot.settings, 'code-reviewer').does).toContain(lessonLine('Trate nulos antes de usar.'));
    expect(guideText(snapshot.settings, 'code-reviewer')).toContain('Trate nulos antes de usar. (regra do time)');
    const lesson = snapshot.reviewLessons!.find((each) => each.key === 'null')!;
    expect(lesson.status).toBe('adopted');
    expect(snapshot.brain.find((note) => note.id === lesson.noteId)?.text).toContain('Trate nulos antes de usar.');
    // Adotar de novo, com outro texto, troca a linha em vez de repetir.
    await actions.adoptLesson('null', 'Trate valores nulos.');
    expect(agentGuideOf(snapshot.settings, 'code-reviewer').does).not.toContain('Trate nulos antes de usar.');
    expect(agentGuideOf(snapshot.settings, 'code-reviewer').does.match(/regra do time/g)).toHaveLength(1);
    await actions.dropLesson('null');
    expect(agentGuideOf(snapshot.settings, 'code-reviewer').does).not.toContain('regra do time');
    expect(snapshot.reviewLessons).toEqual([]);
    expect(snapshot.brain.some((note) => note.text.includes('Trate valores nulos.') && note.status === 'active')).toBe(false);

    await actions.dismissLesson('log-context');
    const again = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(snapshot)))), []);
    expect(again.reviewLessons).toEqual([expect.objectContaining({ key: 'log-context', status: 'dismissed' })]);
    expect(emptyState().version).toBeGreaterThan(0);
  });
});
