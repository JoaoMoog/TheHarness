import type { Snapshot } from '../../domain/snapshot';
import type { Release, Task } from '../../domain/model';
import type { DidMark, RecipeStepKind } from '../../domain/habits/recipes';
import { setVariables } from '../../domain/connections/connected-state';

/**
 * O exemplo "entregas" (`?cenario=entregas`, 0.50.0): Subidas que já foram ao
 * ar, com o que a pessoa fez depois de cada uma (para a receita aparecer), uma
 * Subida de hoje que terminou bem (para o cartão de entrega) e o grupo do
 * time escolhido no Teams. Fica fora do exemplo de sempre para não mudar o que
 * as outras telas mostram.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const iso = (now: Date, ms: number): string => new Date(now.getTime() - ms).toISOString();

function doneTask(base: Task, input: { id: string; cardId: number; title: string; requestedBy: string; at: string }): Task {
  return {
    ...base,
    id: input.id,
    cardId: input.cardId,
    title: input.title,
    requestedBy: input.requestedBy,
    stage: 'done',
    lastActivityAt: input.at,
    promotions: { ...base.promotions, prod: { status: 'live', updatedAt: input.at } },
    history: [],
  };
}

function release(now: Date, input: { id: string; name: string; ago: number; taskIds: string[]; notes?: string }): Release {
  const at = iso(now, input.ago);
  return {
    id: input.id,
    name: input.name,
    createdAt: iso(now, input.ago + 4 * HOUR),
    status: 'live',
    updatedAt: at,
    taskIds: input.taskIds,
    branches: [],
    ...(input.notes ? { notes: { text: input.notes, by: 'ai', at } } : {}),
    health: { status: 'done', startedAt: at, endsAt: iso(now, input.ago - HOUR), minutes: 60, checks: 4, verdict: 'ok', worst: 'ok', firing: [], firedAfter: [], errors: [] },
  } as Release;
}

export function withSampleDeliveries(snapshot: Snapshot, now: Date): Snapshot {
  const base = snapshot.tasks.find((task) => task.id === 't-4412') ?? snapshot.tasks[0]!;
  const old = [
    doneTask(base, { id: 't-4301', cardId: 4301, title: 'Boleto com QR Code do PIX', requestedBy: 'Marina Duarte', at: iso(now, 26 * DAY) }),
    doneTask(base, { id: 't-4325', cardId: 4325, title: 'Exportar pedidos para Excel', requestedBy: 'Carlos Lima', at: iso(now, 19 * DAY) }),
    doneTask(base, { id: 't-4350', cardId: 4350, title: 'Aviso de boleto vencendo', requestedBy: 'Marina Duarte', at: iso(now, 12 * DAY) }),
  ];
  const today = iso(now, 2 * HOUR);
  const fresh: Task = {
    ...(snapshot.tasks.find((task) => task.id === 't-5098') ?? base),
    id: 't-5142',
    cardId: 5142,
    title: 'Comprovante do PIX por e-mail',
    requestedBy: 'Marina Duarte',
    stage: 'ready',
    systemId: 'portal',
    acceptance: ['O e-mail chega com o comprovante logo depois do pagamento.'],
    lastActivityAt: today,
    history: [],
  };
  fresh.promotions = { ...fresh.promotions, prod: { status: 'live', updatedAt: today } };
  const releases = [
    release(now, { id: 'rel-1', name: 'release/2026-11-19-1800', ago: 26 * DAY, taskIds: ['t-4301'] }),
    release(now, { id: 'rel-2', name: 'release/2026-11-26-1800', ago: 19 * DAY, taskIds: ['t-4325'] }),
    release(now, { id: 'rel-3', name: 'release/2026-12-03-1800', ago: 12 * DAY, taskIds: ['t-4350'] }),
    release(now, { id: 'rel-4', name: 'release/2026-12-10-1800', ago: 5 * DAY, taskIds: ['t-4412'] }),
    release(now, {
      id: 'rel-5',
      name: 'release/2026-12-15-1100',
      ago: 2 * HOUR,
      taskIds: ['t-5142', 't-4467'],
      notes: '- O comprovante do PIX chega por e-mail logo depois do pagamento (#5142)\n- O extrato sai em PDF, pronto para mandar ao cliente (#4467)',
    }),
  ];
  const steps: RecipeStepKind[] = ['cards-done', 'notes-teams', 'tell-requesters'];
  const didLog: DidMark[] = releases
    .slice(0, 4)
    .flatMap((each, index) => steps.map((step, order) => ({ at: new Date(Date.parse(each.updatedAt!) + (order + 1) * HOUR + index * 60_000).toISOString(), step, releaseId: each.id })))
    .sort((a, b) => b.at.localeCompare(a.at));
  const tasks = snapshot.tasks.map((task) => (task.id === 't-4467' ? { ...task, stage: 'ready' as const, promotions: { ...task.promotions, prod: { status: 'live' as const, updatedAt: today } } } : task));
  const withGroup = setVariables({ ...snapshot, tasks: [...tasks, ...old, fresh], releases, didLog }, { TEAMS_TIME_GRUPO: '19:time-pagamentos@thread.v2', TEAMS_TIME_NOME: 'Time Pagamentos' }, 'you');
  return withGroup;
}
