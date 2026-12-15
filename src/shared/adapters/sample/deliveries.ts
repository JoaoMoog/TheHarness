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
  // Os 4 números de entrega (Aprender): o mês anterior para comparar, uma Subida que voltou (rollback) e um hotfix logo depois de outra.
  const previous = [
    release(now, { id: 'rel-0a', name: 'release/2026-10-22-1800', ago: 54 * DAY, taskIds: ['t-4301'] }),
    release(now, { id: 'rel-0b', name: 'release/2026-11-05-1800', ago: 40 * DAY, taskIds: ['t-4325'] }),
    { ...release(now, { id: 'rel-0c', name: 'release/2026-11-12-1800', ago: 33 * DAY, taskIds: ['t-4350'] }), rollback: { status: 'done', at: iso(now, 33 * DAY - 2 * HOUR), branches: [] } } as Release,
  ];
  const hotfix = {
    ...release(now, { id: 'rel-4h', name: 'hotfix/2026-12-11-0930', ago: 4 * DAY - 15 * HOUR, taskIds: ['t-4412'] }),
    hotfix: { reason: 'O boleto saía com juros em dobro depois da Subida de ontem.', by: 'Você', at: iso(now, 4 * DAY - 15 * HOUR) },
  } as Release;
  releases[3] = { ...releases[3]!, branches: [{ repository: 'portal-api', branch: 'release/2026-12-10-1800', base: 'main', picked: [], leftOut: [] }] };
  hotfix.branches = [{ repository: 'portal-api', branch: 'hotfix/2026-12-11-0930', base: 'main', picked: [], leftOut: [] }];
  releases.splice(4, 0, hotfix);
  const coding = (taskId: string, ago: number) => ({ taskId, step: 'coding' as const, at: iso(now, ago) });
  const flowLog = [
    ...(snapshot.flowLog ?? []),
    coding('t-4301', 29 * DAY),
    coding('t-4325', 23 * DAY),
    coding('t-4350', 15 * DAY),
    coding('t-4412', 8 * DAY),
    coding('t-5142', 3 * DAY),
    coding('t-4467', 4 * DAY),
  ];
  const steps: RecipeStepKind[] = ['cards-done', 'notes-teams', 'tell-requesters'];
  const didLog: DidMark[] = releases
    .slice(0, 4)
    .flatMap((each, index) => steps.map((step, order) => ({ at: new Date(Date.parse(each.updatedAt!) + (order + 1) * HOUR + index * 60_000).toISOString(), step, releaseId: each.id })))
    .sort((a, b) => b.at.localeCompare(a.at));
  const tasks = snapshot.tasks.map((task) => (task.id === 't-4467' ? { ...task, stage: 'ready' as const, promotions: { ...task.promotions, prod: { status: 'live' as const, updatedAt: today } } } : task));
  // Teste de tela que se conserta: a pipeline da web quebrou num teste do Playwright porque o botão mudou de nome.
  const failed = snapshot.runs.find((run) => run.id === 'run-4');
  const runs = failed
    ? [
        ...snapshot.runs,
        {
          ...failed,
          id: 'run-6',
          startedAt: iso(now, 3 * HOUR),
          logLeak: undefined,
          failure: {
            status: 'done' as const,
            at: iso(now, 3 * HOUR - 12 * 60_000),
            step: 'npx playwright test',
            cause: 'test' as const,
            summary: 'O teste de tela "aprovar pedidos em lote" não achou o botão "Aprovar selecionados": o botão agora se chama "Aprovar".',
            suggestion: 'Se o nome novo do botão é o certo, o teste precisa acompanhar.',
            log: [
              'Running 48 tests using 4 workers',
              '  1) [chromium] › tests/aprovacao.spec.ts:31:3 › aprovação › aprovar pedidos em lote ─────────',
              "    Error: expect(locator).toBeVisible() failed",
              "    Locator: getByRole('button', { name: 'Aprovar selecionados' })",
              '    Expected: visible',
              '    Timed out 5000ms waiting for expect(locator).toBeVisible()',
              '  1 failed',
              '  47 passed (1.2m)',
              '##[error]Bash exited with code 1.',
            ],
          },
        },
      ]
    : snapshot.runs;
  const withGroup = setVariables({ ...snapshot, runs, tasks: [...tasks, ...old, fresh], releases: [...releases, ...previous], didLog, flowLog }, { TEAMS_TIME_GRUPO: '19:time-pagamentos@thread.v2', TEAMS_TIME_NOME: 'Time Pagamentos' }, 'you');
  return withGroup;
}
