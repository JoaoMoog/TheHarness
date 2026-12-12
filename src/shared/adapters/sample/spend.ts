import type { Snapshot } from '../../domain/snapshot';
import type { AiProviderId } from '../../domain/connections/model';
import type { SpendArea } from '../../domain/costs/spend-log';
import { withSpendLog } from '../../domain/costs/spend-log';
import type { AiSpendKind } from '../../domain/tasks/cost';

/**
 * O livro-caixa da IA no exemplo: uns três meses de gasto, nos dias de
 * semana, nas tarefas do exemplo e fora delas. Sempre o mesmo (sem sorteio de
 * verdade), para as telas e os testes saírem iguais.
 */

/** Um gerador de números que sempre dá a mesma sequência. */
function sequence(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

const TASK_WORK: ReadonlyArray<[AiSpendKind | SpendArea, number]> = [
  ['prevalidation', 38],
  ['fix', 70],
  ['review', 24],
  ['test-plan', 16],
  ['pull-request', 6],
  ['promotion-review', 20],
];

const OUTSIDE: ReadonlyArray<[SpendArea, number]> = [
  ['organize', 4],
  ['teams', 2],
  ['news', 3],
  ['checkin', 5],
  ['pr-review', 18],
  ['brain', 30],
];

export function withSampleSpend(snapshot: Snapshot, now: Date): Snapshot {
  const random = sequence(20_261_212);
  const taskIds = ['t-4521', 't-4498', 't-4540', 't-5120', 't-4467', 't-4412', 't-4389', 't-3260', 't-5098'].filter((id) => snapshot.tasks.some((task) => task.id === id));
  let next: Snapshot = snapshot;
  for (let offset = 95; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset, 10, 0);
    const weekday = date.getDay();
    if (weekday === 0 || weekday === 6) continue;
    // O uso cresce com o tempo: mais agentes ligados no mês atual.
    const growth = 0.7 + ((95 - offset) / 95) * 0.6;
    const jobs = 2 + Math.floor(random() * 4);
    for (let job = 0; job < jobs; job += 1) {
      const outside = random() < 0.3 || taskIds.length === 0;
      const [area, base] = (outside ? OUTSIDE : TASK_WORK)[Math.floor(random() * (outside ? OUTSIDE.length : TASK_WORK.length))]!;
      const provider: AiProviderId = random() < 0.68 ? 'copilot' : 'bedrock';
      const credits = Math.round(base * 3.4 * growth * (0.6 + random() * 0.9) * 10) / 10;
      const at = new Date(date.getTime() + job * 47 * 60_000).toISOString();
      const taskId = taskIds[Math.floor(random() * taskIds.length)]!;
      // Só no livro: a conta de cada tarefa do exemplo fica como está escrita, para as outras telas.
      next = withSpendLog(next, { credits, provider, area, at, ...(outside ? {} : { taskIds: [taskId] }) });
    }
  }
  return next;
}
