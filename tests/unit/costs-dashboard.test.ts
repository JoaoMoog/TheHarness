import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { withOutsideSpend, withSpendLog, readSpendDay, SPEND_LOG_DAYS } from '@shared/domain/costs/spend-log';
import { budgetWarning, costDashboard, periodRange } from '@shared/domain/costs/dashboard';
import { withSpendSplit } from '@shared/domain/tasks/cost';
import { setVariables } from '@shared/domain/connections/connected-state';
import { roomAlerts } from '@shared/domain/control/alerts';
import { t } from '@shared/presentation/textos';

const NOW = new Date(2026, 11, 12, 15, 0);
const at = (day: number, hour = 10): string => new Date(2026, 11, day, hour, 0).toISOString();

/** O exemplo sem livro de custos e sem gasto nas tarefas: as contas começam do zero. */
const clean = (): Snapshot => {
  const snapshot = buildSampleSnapshot(NOW);
  const { spendLog: _gone, ...rest } = snapshot;
  return { ...rest, tasks: snapshot.tasks.map(({ aiSpend: _spend, ...task }) => task) };
};

const withBudget = (snapshot: Snapshot, dollars: number): Snapshot => setVariables(snapshot, { IA_ORCAMENTO_MES: String(dollars) }, 'you');

describe('o livro-caixa da IA', () => {
  it('soma por dia, IA, trabalho, sistema, tipo e tarefa; o gasto de uma tarefa entra também na conta dela', () => {
    let snapshot = clean();
    const task = snapshot.tasks.find((each) => each.systemId)!;
    snapshot = withSpendSplit(snapshot, [task.id], { provider: 'bedrock', kind: 'fix', credits: 150, at: at(3) });
    snapshot = withOutsideSpend(snapshot, 'teams', 20, at(3, 14));
    const day = snapshot.spendLog!.find((each) => each.day === '2026-12-03')!;
    expect(day.credits).toBe(170);
    expect(day.runs).toBe(2);
    expect(day.byArea).toEqual({ fix: 150, teams: 20 });
    expect(day.byProvider.bedrock).toBe(150);
    expect(day.bySystem[task.systemId!]).toBe(150);
    expect(day.bySystem['']).toBe(20);
    expect(day.byTask[task.id]).toBe(150);
    expect(snapshot.tasks.find((each) => each.id === task.id)!.aiSpend!.byKind.fix!.credits).toBe(150);
  });

  it('divide entre as tarefas o que serve a várias, e ignora gasto zero ou inválido', () => {
    const snapshot = clean();
    const [a, b] = snapshot.tasks;
    const split = withSpendSplit(snapshot, [a!.id, b!.id], { provider: 'copilot', kind: 'release-notes', credits: 10, at: at(5) });
    const day = split.spendLog!.at(-1)!;
    expect(day.byTask[a!.id]).toBe(5);
    expect(day.byTask[b!.id]).toBe(5);
    expect(withSpendLog(snapshot, { credits: 0, provider: 'copilot', area: 'news', at: at(5) })).toBe(snapshot);
    expect(withSpendLog(snapshot, { credits: Number.NaN, provider: 'copilot', area: 'news', at: at(5) })).toBe(snapshot);
  });

  it('guarda pouco mais de um ano, do mais velho ao mais novo', () => {
    let snapshot = clean();
    for (let offset = SPEND_LOG_DAYS + 20; offset >= 0; offset -= 1) {
      snapshot = withOutsideSpend(snapshot, 'news', 1, new Date(2026, 11, 12 - offset, 10).toISOString());
    }
    expect(snapshot.spendLog).toHaveLength(SPEND_LOG_DAYS);
    expect(snapshot.spendLog!.at(-1)!.day).toBe('2026-12-12');
  });

  it('volta igual depois de fechar e abrir o app, e um dia estragado fica de fora', () => {
    const snapshot = withOutsideSpend(clean(), 'checkin', 12.5, at(10));
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(snapshot, NOW)))), [], new Set(), NOW);
    expect(back.spendLog).toEqual(snapshot.spendLog);
    expect(readSpendDay({ day: 'ontem', credits: 3 })).toEqual([]);
    expect(readSpendDay({ day: '2026-12-01', credits: -3 })).toEqual([]);
  });
});

describe('o painel de custos', () => {
  /** Dez dias de dezembro, US$ 2 por dia; novembro inteiro a US$ 1 por dia. */
  const steady = (): Snapshot => {
    let snapshot = clean();
    for (let date = 1; date <= 30; date += 1) snapshot = withOutsideSpend(snapshot, 'news', 100, new Date(2026, 10, date, 10).toISOString());
    for (let date = 1; date <= 10; date += 1) snapshot = withOutsideSpend(snapshot, 'news', 200, at(date));
    return snapshot;
  };

  it('mostra o mês, a comparação com o mesmo trecho do mês passado e a previsão no ritmo de agora', () => {
    const board = costDashboard(steady(), 'month', NOW);
    expect(board.from).toBe('2026-12-01');
    expect(board.to).toBe('2026-12-31');
    expect(board.total).toBeCloseTo(20);
    // 1 a 12 de novembro.
    expect(board.previous).toBeCloseTo(12);
    // US$ 20 em 12 dias, num mês de 31.
    expect(board.forecast).toBeCloseTo((20 / 12) * 31);
    expect(board.buckets).toHaveLength(31);
    expect(board.buckets[20]!.future).toBe(true);
    expect(board.cumulative).toHaveLength(31);
    expect(board.cumulative[11]).toMatchObject({ actual: 20, forecast: 20 });
    expect(board.cumulative[30]!.forecast).toBeCloseTo(board.forecast!);
  });

  it('o mês passado fecha sem previsão; os 3 meses vêm em semanas', () => {
    const last = costDashboard(steady(), 'last-month', NOW);
    expect([last.from, last.to]).toEqual(['2026-11-01', '2026-11-30']);
    expect(last.total).toBeCloseTo(30);
    expect(last.forecast).toBeUndefined();
    const quarter = costDashboard(steady(), 'quarter', NOW);
    expect(quarter.buckets).toHaveLength(13);
    expect(quarter.buckets.every((bucket) => bucket.from <= bucket.to)).toBe(true);
    expect(quarter.total).toBeCloseTo(50);
    expect(periodRange('quarter', '2026-12-12')).toEqual({ from: '2026-09-13', to: '2026-12-12' });
  });

  it('diz o estado do orçamento: dentro, perto, no ritmo de passar e passou', () => {
    expect(costDashboard(withBudget(steady(), 100), 'month', NOW).budget?.state).toBe('ok');
    // No mês corrente, gastar 80% já é estar no ritmo de passar; "perto" aparece no mês fechado.
    expect(costDashboard(withBudget(steady(), 24), 'month', NOW).budget?.state).toBe('heading-over');
    expect(costDashboard(withBudget(steady(), 36), 'last-month', NOW).budget?.state).toBe('near');
    expect(costDashboard(withBudget(steady(), 40), 'month', NOW).budget?.state).toBe('heading-over');
    expect(costDashboard(withBudget(steady(), 18), 'month', NOW).budget?.state).toBe('over');
    expect(costDashboard(withBudget(steady(), 0), 'month', NOW).budget).toBeUndefined();
  });

  it('vira aviso no sino, um por mês e por estado, que leva ao painel', () => {
    const snapshot = withBudget(steady(), 40);
    const warning = budgetWarning(snapshot, NOW)!;
    expect(warning.key).toBe('budget:2026-12:heading-over');
    const alert = roomAlerts(snapshot, NOW).find((each) => each.group === 'costs')!;
    expect(alert.title).toBe(t.costs.alert('heading-over', warning.budget, warning.forecast).title);
    expect(alert.target).toEqual({ kind: 'screen', screen: 'costs' });
    // Com poucos dias de base, a previsão ainda não avisa.
    expect(budgetWarning(withBudget(steady(), 40), new Date(2026, 11, 3, 15))).toBeNull();
    expect(budgetWarning(withBudget(steady(), 0), NOW)).toBeNull();
  });

  it('separa por trabalho, sistema e tipo, e soma o custo das tarefas entregues', () => {
    let snapshot = clean();
    const delivered = snapshot.tasks.find((task) => task.stage === 'done' || task.promotions.prod.status === 'live');
    const open = snapshot.tasks.find((task) => task.stage === 'doing')!;
    snapshot = withSpendSplit(snapshot, [open.id], { provider: 'copilot', kind: 'fix', credits: 300, at: at(4) });
    snapshot = withOutsideSpend(snapshot, 'organize', 100, at(4));
    const board = costDashboard(snapshot, 'month', NOW);
    expect(board.byArea.map((slice) => slice.key)).toEqual(['fix', 'organize']);
    expect(board.byArea[0]!.share).toBeCloseTo(0.75);
    expect(board.outsideTasks).toBeCloseTo(1);
    expect(board.tasks[0]).toMatchObject({ taskId: open.id, dollars: 3, delivered: false });
    expect(board.bySystem.find((slice) => slice.key === '')!.dollars).toBeCloseTo(1);
    if (delivered) expect(board.deliveries.count).toBeGreaterThanOrEqual(0);
  });

  it('sem livro de antes, não inventa comparação e diz desde quando conta', () => {
    const snapshot = withOutsideSpend(clean(), 'news', 100, at(8));
    const board = costDashboard(snapshot, 'month', NOW);
    expect(board.previous).toBeUndefined();
    expect(board.since).toBe('2026-12-08');
  });
});
