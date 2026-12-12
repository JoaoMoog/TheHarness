import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import { agentActions } from '@shared/application/ai/agents';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { addSpend, costLines, costOverview, dollarsOf, totalCredits, withSpendSplit, withTaskSpend } from '@shared/domain/tasks/cost';
import { t } from '@shared/presentation/textos';
import { toLocalDateString } from '@shared/kernel/time';

const NOW = new Date(2026, 10, 25, 9, 30);
const AT = NOW.toISOString();

/** Um retrato sem gasto nenhum, para as contas começarem do zero. */
const clean = (): Snapshot => {
  const snapshot = buildSampleSnapshot(NOW);
  return { ...snapshot, tasks: snapshot.tasks.map(({ aiSpend: _gone, ...task }) => task) };
};

describe('custo por tarefa', () => {
  it('soma cada gasto por trabalho e por IA, sem nunca substituir o anterior', () => {
    let spend = addSpend(undefined, { provider: 'copilot', kind: 'prevalidation', credits: 12.5, at: AT });
    spend = addSpend(spend, { provider: 'copilot', kind: 'prevalidation', credits: 7.5, at: AT });
    spend = addSpend(spend, { provider: 'bedrock', kind: 'fix', credits: 80, at: '2026-11-26T10:00:00.000Z' });
    expect(spend).toEqual({
      byProvider: { copilot: 20, bedrock: 80 },
      byKind: { prevalidation: { credits: 20, runs: 2 }, fix: { credits: 80, runs: 1 } },
      // Por dia local, para "Minha semana em números".
      byDay: { [toLocalDateString(NOW)]: { credits: 20, runs: 2 }, [toLocalDateString(new Date('2026-11-26T10:00:00.000Z'))]: { credits: 80, runs: 1 } },
      firstAt: AT,
      lastAt: '2026-11-26T10:00:00.000Z',
    });
    expect(totalCredits(spend)).toBe(100);
    expect(dollarsOf(totalCredits(spend))).toBe(1);
    expect(costLines(spend!.byKind).map((line) => [line.kind, line.average])).toEqual([
      ['fix', 80],
      ['prevalidation', 10],
    ]);
  });

  it('ignora o que não é gasto: zero, negativo, NaN, ou uma tarefa que não existe mais', () => {
    expect(addSpend(undefined, { provider: 'copilot', kind: 'fix', credits: 0, at: AT })).toBeUndefined();
    expect(addSpend(undefined, { provider: 'copilot', kind: 'fix', credits: Number.NaN, at: AT })).toBeUndefined();
    const snapshot = clean();
    expect(withTaskSpend(snapshot, 't-4521', { provider: 'copilot', kind: 'fix', credits: 0, at: AT })).toBe(snapshot);
    // Uma tarefa que não existe mais não ganha conta, mas o gasto aconteceu: entra no livro do mês, fora de tarefa.
    for (const taskId of ['nao-existe', undefined]) {
      const after = withTaskSpend(snapshot, taskId, { provider: 'copilot', kind: 'fix', credits: 5, at: AT });
      expect(after.tasks).toBe(snapshot.tasks);
      const day = after.spendLog!.at(-1)!;
      expect(day.byArea.fix).toBeGreaterThanOrEqual(5);
      expect(day.byTask['nao-existe']).toBeUndefined();
    }
  });

  it('divide em partes iguais o que serve a várias tarefas, e o total por trabalho volta a ser uma vez só', () => {
    const snapshot = withSpendSplit(clean(), ['t-4521', 't-5133'], { provider: 'bedrock', kind: 'release-notes', credits: 10, at: AT });
    const of = (id: string) => snapshot.tasks.find((task) => task.id === id)!.aiSpend;
    expect(of('t-4521')?.byKind['release-notes']).toEqual({ credits: 5, runs: 0.5 });
    expect(of('t-5133')?.byProvider).toEqual({ bedrock: 5 });
    const overview = costOverview(snapshot.tasks);
    expect(overview.credits).toBe(10);
    expect(overview.lines).toEqual([{ kind: 'release-notes', credits: 10, runs: 1, average: 10 }]);
    expect(overview.counted).toBe(2);
  });

  it('o resumo põe as tarefas mais caras primeiro', () => {
    let snapshot = withTaskSpend(clean(), 't-4521', { provider: 'copilot', kind: 'prevalidation', credits: 3, at: AT });
    snapshot = withTaskSpend(snapshot, 't-5133', { provider: 'copilot', kind: 'fix', credits: 40, at: AT });
    const overview = costOverview(snapshot.tasks);
    expect(overview.tasks.map((each) => [each.task.id, each.credits])).toEqual([
      ['t-5133', 40],
      ['t-4521', 3],
    ]);
    expect(overview.byProvider).toEqual({ copilot: 43 });
  });

  it('fica guardado com a tarefa e volta igual quando o app abre de novo', () => {
    const snapshot = withTaskSpend(clean(), 't-4521', { provider: 'bedrock', kind: 'review', credits: 4.25, at: AT });
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(snapshot, NOW)))), [], new Set(), NOW);
    expect(back.tasks.find((task) => task.id === 't-4521')?.aiSpend).toEqual({
      byProvider: { bedrock: 4.25 },
      byKind: { review: { credits: 4.25, runs: 1 } },
      byDay: { [toLocalDateString(NOW)]: { credits: 4.25, runs: 1 } },
      firstAt: AT,
      lastAt: AT,
    });
  });

  it('um arquivo mexido à mão não quebra a conta', () => {
    const state = toPersisted(clean(), NOW);
    const raw = JSON.parse(JSON.stringify(state));
    raw.tasks[0].aiSpend = { byProvider: { copilot: 'muito', bedrock: -3 }, byKind: { fix: { credits: 2 } } };
    raw.tasks[1].aiSpend = { byProvider: { copilot: 9 }, byKind: { fix: { credits: 9, runs: 1 }, inventado: { credits: 1, runs: 1 } } };
    const tasks = migrate(raw).tasks;
    expect(tasks[0]!.aiSpend).toBeUndefined();
    expect(tasks[1]!.aiSpend?.byKind).toEqual({ fix: { credits: 9, runs: 1 } });
  });

  it('a IA que valida o cenário conta o gasto na tarefa, com a IA que fez o trabalho', async () => {
    let snapshot = clean();
    const actions = agentActions({
      read: () => snapshot,
      write: (next) => {
        snapshot = next;
      },
      context: () => ({ now: AT, newId: (prefix) => `${prefix}-1` }),
      services: createFakeServices({ delayMs: 0, projects: () => [] }),
      progressEveryMs: 0,
    });
    await actions.beginReproduction('t-4521').done;
    const spend = snapshot.tasks.find((task) => task.id === 't-4521')?.aiSpend;
    expect(spend?.byKind.reproduction).toEqual({ credits: 1.8, runs: 1 });
    expect(spend?.byProvider).toEqual({ copilot: 1.8 });
  });

  it('diz o dinheiro do jeito brasileiro, sem mostrar US$ 0,00 para um gasto pequeno', () => {
    expect(t.cost.money(0.42)).toBe('US$ 0,42');
    expect(t.cost.money(0.004)).toBe('menos de US$ 0,01');
    expect(t.cost.money(12)).toBe('US$ 12,00');
    expect(t.cost.runs(0.5)).toBe('1 vez');
    expect(t.cost.runs(3)).toBe('3 vezes');
  });
});
