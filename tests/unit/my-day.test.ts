import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Release, Task } from '@shared/domain/model';
import { emptyState, migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { myDayActions } from '@shared/application/tasks/my-day';
import { CardRefusedError } from '@shared/application/ports';
import type { AiService, AzureService, Services } from '@shared/application/ports';
import { ALL_FEATURES } from '@shared/domain/connections/features';
import { dailyOf, dailyText, previousWorkday } from '@shared/domain/checkin/daily';
import { durationText, hoursOfDay, hoursWaiting, minutesByTask, quarterHours, withWorkLog } from '@shared/domain/tasks/work-log';
import { weekNumbers, weekReady } from '@shared/domain/tasks/week';
import { handoffCandidates, handoffDraft, handoffHtml, readHandoffAnswer } from '@shared/domain/tasks/handoff';
import { variablesOf } from '@shared/domain/connections/variables';
import { toLocalDateString } from '@shared/kernel/time';

/**
 * "Meu dia": o tempo em cada tarefa (sem cronômetro, pela tarefa atual), a daily
 * pronta, as horas no Completed Work do card, a semana em números e a passagem
 * de bastão.
 */

/** Segunda-feira, 7 de dezembro de 2026; o horário vai das 09:00 às 18:00. */
const at = (day: number, hour: number, minute = 0): Date => new Date(2026, 11, day, hour, minute);
const iso = (day: number, hour: number, minute = 0): string => at(day, hour, minute).toISOString();
const MONDAY = at(7, 10, 0);
const ORG = 'https://dev.azure.com/empresa';

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: `Tarefa ${id}`,
    summary: '',
    acceptance: [],
    priority: 2,
    stage: 'doing',
    lastActivityAt: iso(1, 8),
    repositories: [],
    review: { status: 'none' },
    promotions: { dev: { status: 'not-started' }, hml: { status: 'not-started' }, prod: { status: 'not-started' } },
    clientValidation: 'not-sent',
    documents: [],
    history: [],
    ...extra,
  };
}

const withCard = (cardId: number, type = 'Task'): Partial<Task> => ({
  cardId,
  card: { url: `${ORG}/Pagamentos%20MM/_workitems/edit/${cardId}`, state: 'Active', category: 'in-progress', type },
});

function picture(extra: Partial<Snapshot> = {}): Snapshot {
  return {
    ...toSnapshot(emptyState()),
    features: ALL_FEATURES,
    variables: variablesOf({ AZURE_DEVOPS_ORG: { value: ORG, source: 'connect' } }, new Set()),
    ...extra,
  };
}

describe('o tempo em cada tarefa', () => {
  it('ao sair de uma tarefa, o tempo em que ela foi a atual vira um pedaço guardado', () => {
    const before = picture({ tasks: [task('a'), task('b')], focus: { taskId: 'a', since: iso(7, 9), how: 'click' } });
    const next = withWorkLog(before, { ...before, focus: { taskId: 'b', since: iso(7, 10), how: 'click' } }, iso(7, 10));
    expect(next.workLog).toEqual([{ taskId: 'a', from: iso(7, 9), to: iso(7, 10) }]);
    // Nada muda quando a tarefa atual continua a mesma, ou quando a troca foi logo em seguida.
    expect(withWorkLog(next, { ...next }, iso(7, 11))).toEqual(next);
    const quick = withWorkLog(next, { ...next, focus: undefined }, new Date(Date.parse(iso(7, 10)) + 20_000).toISOString());
    expect(quick.workLog).toHaveLength(1);
  });

  it('só conta dentro do horário de trabalho, e a tarefa atual conta até agora', () => {
    const snapshot = picture({
      tasks: [task('a'), task('b')],
      // Das 7h às 10h: só as 9h–10h contam.
      workLog: [{ taskId: 'a', from: iso(7, 7), to: iso(7, 10) }],
      focus: { taskId: 'b', since: iso(7, 10), how: 'click' },
    });
    const minutes = minutesByTask(snapshot, ['2026-12-07'], at(7, 11, 30));
    expect(minutes.get('a')).toBe(60);
    expect(minutes.get('b')).toBe(90);
  });

  it('a tarefa atual que ficou aberta no fim de semana não conta sábado e domingo', () => {
    const snapshot = picture({ tasks: [task('a')], focus: { taskId: 'a', since: iso(4, 17), how: 'click' } });
    const minutes = minutesByTask(snapshot, ['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'], MONDAY);
    // Sexta 17h–18h e segunda 9h–10h.
    expect(minutes.get('a')).toBe(120);
  });

  it('o tempo é dito como a pessoa fala, e as horas em quartos de hora', () => {
    expect(durationText(50)).toBe('50 min');
    expect(durationText(60)).toBe('1h');
    expect(durationText(95)).toBe('1h35');
    expect(quarterHours(100)).toBe(1.75);
  });

  it('volta igual quando o app abre de novo; os pedaços de tarefas que sumiram ficam de fora', () => {
    const snapshot = picture({
      tasks: [task('a', { hours: { sent: [{ day: '2026-12-07', hours: 2, at: iso(7, 18) }] }, handoff: { to: 'ana@empresa.com', at: iso(7, 18), summary: '- Onde parei: x' } })],
      workLog: [
        { taskId: 'a', from: iso(7, 9), to: iso(7, 10) },
        { taskId: 'sumiu', from: iso(7, 10), to: iso(7, 11) },
      ],
    });
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(snapshot, MONDAY)))));
    expect(back.workLog).toEqual([{ taskId: 'a', from: iso(7, 9), to: iso(7, 10) }]);
    expect(back.tasks[0]?.hours).toEqual({ sent: [{ day: '2026-12-07', hours: 2, at: iso(7, 18) }] });
    expect(back.tasks[0]?.handoff?.to).toBe('ana@empresa.com');
  });
});

describe('horas no card', () => {
  const snapshot = picture({
    tasks: [
      task('a', { ...withCard(101), stoppedAt: { note: 'Terminei a tela de limites.', at: iso(7, 17) } }),
      task('b', withCard(102)),
      // Sem tempo, mas com "onde parei" de hoje: entra, para a pessoa lançar se quiser.
      task('c', { stoppedAt: { note: 'Li o pedido.', at: iso(7, 16) } }),
      task('d', withCard(104)),
    ],
    workLog: [
      { taskId: 'a', from: iso(7, 9), to: iso(7, 11, 10) },
      { taskId: 'b', from: iso(7, 13), to: iso(7, 14) },
    ],
  });

  it('as tarefas do dia, a que teve mais tempo primeiro, com o que foi dito no registro do dia', () => {
    const rows = hoursOfDay(snapshot, '2026-12-07', at(7, 18));
    expect(rows.map((row) => [row.task.id, row.suggested, row.note ?? null, row.hasCard])).toEqual([
      ['a', 2.25, 'Terminei a tela de limites.', true],
      ['b', 1, null, true],
      ['c', 0, 'Li o pedido.', false],
    ]);
    expect(hoursWaiting(snapshot, at(7, 18))).toBe(2);
  });

  it('somam no Completed Work do card, e o que já foi não é lembrado de novo', async () => {
    let current = snapshot;
    const changeCard = vi.fn(async () => ({ rev: 5, state: 'Active', category: 'in-progress' as const }));
    const completedWork = vi.fn(async (_org: string, id: number) => ({ rev: 4, type: 'Task', ...(id === 101 ? { completed: 3 } : {}) }));
    const actions = myDayActions({
      read: () => current,
      write: (next) => (current = next),
      context: () => ({ now: at(7, 18).toISOString(), newId: (prefix) => `${prefix}-1` }),
      services: { azure: { changeCard, completedWork } as unknown as AzureService } as Services,
    });
    const results = await actions.sendHours([
      { taskId: 'a', day: '2026-12-07', hours: 2.25 },
      { taskId: 'b', day: '2026-12-07', hours: 1 },
      { taskId: 'c', day: '2026-12-07', hours: 1 },
    ]);
    expect(results).toEqual([
      { taskId: 'a', ok: true, total: 5.25 },
      { taskId: 'b', ok: true, total: 1 },
      { taskId: 'c', ok: false, said: 'Sem card no Azure: não há onde lançar.' },
    ]);
    expect(changeCard).toHaveBeenCalledWith(ORG, 101, [{ op: 'add', path: '/fields/Microsoft.VSTS.Scheduling.CompletedWork', value: 5.25 }], 4);
    expect(current.tasks.find((each) => each.id === 'a')?.hours?.sent).toEqual([{ day: '2026-12-07', hours: 2.25, at: at(7, 18).toISOString() }]);
    expect(hoursWaiting(current, at(7, 18))).toBe(0);
  });

  it('um card sem o campo (User Story) volta com as palavras do Azure, e as horas ficam por lançar', async () => {
    let current = snapshot;
    const actions = myDayActions({
      read: () => current,
      write: (next) => (current = next),
      context: () => ({ now: at(7, 18).toISOString(), newId: (prefix) => `${prefix}-1` }),
      services: {
        azure: {
          completedWork: async () => ({ rev: 1, type: 'User Story' }),
          changeCard: async () => {
            throw new CardRefusedError('TF51535: Cannot find field Microsoft.VSTS.Scheduling.CompletedWork.');
          },
        } as unknown as AzureService,
      } as Services,
    });
    const [result] = await actions.sendHours([{ taskId: 'a', day: '2026-12-07', hours: 2 }]);
    expect(result).toEqual({ taskId: 'a', ok: false, said: 'TF51535: Cannot find field Microsoft.VSTS.Scheduling.CompletedWork.' });
    expect(current.tasks.find((each) => each.id === 'a')?.hours?.problem?.said).toMatch(/TF51535/);
    expect(hoursWaiting(current, at(7, 18))).toBe(2);
  });

  it('horas fora de 0 a 24 não vão', async () => {
    const actions = myDayActions({ read: () => snapshot, write: () => undefined, context: () => ({ now: MONDAY.toISOString(), newId: (p) => p }), services: {} });
    expect(await actions.sendHours([{ taskId: 'a', day: '2026-12-07', hours: 30 }])).toEqual([{ taskId: 'a', ok: false, said: 'As horas precisam ficar entre 0 e 24.' }]);
  });
});

describe('a daily pronta', () => {
  const releases: Release[] = [
    { id: 'r1', name: 'release/2026-12-07-1500', createdAt: iso(4, 10), scheduledFor: iso(7, 15), status: 'armed', taskIds: ['a'], branches: [] },
  ];
  const snapshot = picture({
    tasks: [
      task('a', {
        ...withCard(101),
        title: 'Limite do PIX',
        stoppedAt: { note: 'Validação pronta. Falta a mensagem de erro.', at: iso(4, 17, 30) },
      }),
      task('b', { ...withCard(102), title: 'Boleto', history: [{ at: iso(4, 15), text: 'Pull request aberto para Desenvolvimento.' }], review: { status: 'changes-requested' } }),
      task('c', { ...withCard(103), title: 'Extrato', clientValidation: 'waiting', clientValidationSince: iso(3, 10), dueOn: '2026-12-07' }),
      task('old', { title: 'Velha', stage: 'done', history: [{ at: iso(1, 10), text: 'Concluída.' }] }),
    ],
    focus: { taskId: 'a', since: iso(7, 9), how: 'click' },
    workLog: [{ taskId: 'a', from: iso(4, 14), to: iso(4, 17, 30) }],
    releases,
  });

  it('numa segunda, "ontem" é a sexta', () => {
    expect(previousWorkday(snapshot.settings, MONDAY)).toBe('2026-12-04');
    expect(previousWorkday(snapshot.settings, at(8, 10))).toBe('2026-12-07');
  });

  it('ontem, hoje e travado, com o "onde parei", o tempo e o que aconteceu nos cards', () => {
    const report = dailyOf(snapshot, MONDAY);
    expect(report.done.map((line) => line.text)).toEqual([
      '#101 Limite do PIX: Validação pronta. Falta a mensagem de erro (3h30)',
      '#102 Boleto: Pull request aberto para Desenvolvimento',
    ]);
    expect(report.today.map((line) => line.text)).toEqual(['Sigo em #101 Limite do PIX', '#103 Extrato vence hoje', 'Subida para produção às 15:00 (#101)', 'Continuar #102 Boleto']);
    expect(report.blocked.map((line) => line.text)).toEqual(['#102 Boleto: a revisão pediu mudanças', '#103 Extrato: esperando a validação do cliente há 4 dias']);
  });

  it('o texto para colar no Teams, sem marcação, diz "Último dia (sexta)" numa segunda', () => {
    const text = dailyText(dailyOf(snapshot, MONDAY), MONDAY);
    expect(text.split('\n')[0]).toBe('Último dia (sexta):');
    expect(text).toContain('\nHoje:\n');
    expect(text).toContain('\nTravado:\n');
    const empty = dailyText(dailyOf(picture(), at(8, 10)), at(8, 10));
    expect(empty).toBe(['Ontem:', '- Nada registrado.', '', 'Hoje:', '- Ainda escolhendo por onde começar.', '', 'Travado:', '- Nada travado.'].join('\n'));
  });
});

describe('minha semana em números', () => {
  const friday = at(11, 16);
  const snapshot = picture({
    tasks: [
      task('bug', { ...withCard(1, 'Bug'), aiSpend: { byProvider: { copilot: 30 }, byKind: { fix: { credits: 30, runs: 1 } }, byDay: { '2026-12-08': { credits: 30, runs: 1 }, '2026-11-20': { credits: 99, runs: 3 } }, firstAt: iso(8, 9), lastAt: iso(8, 9) } }),
      task('story', { ...withCard(2, 'User Story'), stage: 'done', lastActivityAt: iso(10, 15), history: [{ at: iso(10, 15), text: 'Concluída.' }] }),
      task('loose', { history: [] }),
      task('passed', { stage: 'done', lastActivityAt: iso(10, 16), handoff: { to: 'ana', at: iso(10, 16), summary: '' } }),
    ],
    workLog: [
      { taskId: 'bug', from: iso(8, 9), to: iso(8, 12) },
      { taskId: 'story', from: iso(9, 9), to: iso(9, 10) },
      // 5 horas sem nada acontecer: travou.
      { taskId: 'loose', from: iso(10, 9), to: iso(10, 14) },
    ],
    releases: [
      { id: 'ok', name: 'r', createdAt: iso(8, 10), status: 'live', taskIds: [], branches: [], health: { status: 'done', startedAt: iso(8, 14), endsAt: iso(8, 15), minutes: 60, checks: 3, worst: 'ok', firing: [], firedAfter: [], errors: [] } },
      { id: 'bad', name: 'r', createdAt: iso(9, 10), status: 'live', taskIds: [], branches: [], health: { status: 'done', startedAt: iso(9, 14), endsAt: iso(9, 15), minutes: 60, checks: 3, worst: 'bad', firing: [], firedAfter: [], errors: [] } },
      { id: 'old', name: 'r', createdAt: iso(1, 10), status: 'live', taskIds: [], branches: [], health: { status: 'done', startedAt: iso(1, 14), endsAt: iso(1, 15), minutes: 60, checks: 3, worst: 'ok', firing: [], firedAfter: [], errors: [] } },
    ],
  });

  it('tempo por tipo de card, concluídas, onde travou, IA e Subidas da semana', () => {
    const week = weekNumbers(snapshot, friday);
    expect([week.from, week.to]).toEqual(['2026-12-07', '2026-12-13']);
    expect(week.minutes).toBe(9 * 60);
    expect(week.byKind.map((kind) => [kind.type, kind.minutes])).toEqual([
      ['', 300],
      ['Bug', 180],
      ['User Story', 60],
    ]);
    expect(week.concluded.map((each) => each.id)).toEqual(['story']);
    expect(week.stuck.map((each) => [each.task.id, each.why ?? null])).toEqual([['loose', null]]);
    expect(week.ai).toEqual({ credits: 30, jobs: 1, tasks: 1 });
    expect(week.releases).toEqual({ total: 2, clean: 1, withProblem: 1, failed: 0 });
  });

  it('a semana anterior, e a sexta à tarde como a hora de mostrar', () => {
    expect(weekNumbers(snapshot, friday, -1).from).toBe('2026-11-30');
    expect(weekNumbers(snapshot, friday, -1).minutes).toBe(0);
    expect(weekReady(friday, snapshot.settings.workday)).toBe(true);
    expect(weekReady(at(11, 10), snapshot.settings.workday)).toBe(false);
    expect(weekReady(at(10, 16), snapshot.settings.workday)).toBe(false);
  });
});

describe('passagem de bastão', () => {
  const snapshot = picture({
    tasks: [
      task('a', {
        ...withCard(101),
        title: 'Limite do PIX',
        requestedBy: 'Marina Duarte',
        stoppedAt: { note: 'Validação pronta.', at: iso(4, 17) },
        repositories: [{ repositoryId: 'portal-api', branch: 'feature/101-limite', unsentChanges: 2, changedFiles: 3 }],
        promotions: { dev: { status: 'live' }, hml: { status: 'pr-open', pullRequests: [{ repository: 'portal-api', id: 9, url: `${ORG}/pr/9` }] }, prod: { status: 'not-started' } },
      }),
      task('b', { title: 'Sem card' }),
      task('done', { stage: 'done' }),
    ],
    pending: [{ id: 'p1', taskId: 'a', text: 'Mudar a mensagem de erro', source: 'teams', createdAt: iso(4, 10) }],
    releases: [{ id: 'r1', name: 'r', createdAt: iso(4, 10), scheduledFor: iso(9, 14), status: 'scheduled', taskIds: ['a'], branches: [] }],
  });

  it('o resumo diz onde parou, a branch, o pull request, a Subida, quem pediu e o que falta', () => {
    expect(handoffCandidates(snapshot).map((each) => each.id)).toEqual(['a', 'b']);
    expect(handoffDraft(snapshot, snapshot.tasks[0]!, MONDAY).split('\n')).toEqual([
      '- Onde parei: Validação pronta.',
      '- Branch feature/101-limite em portal-api (2 commits ainda não enviados)',
      `- Pull request aberto: ${ORG}/pr/9`,
      '- Subida para produção agendada para 09/12 às 14:00',
      '- Já está em: Desenvolvimento',
      '- Quem pediu: Marina Duarte',
      '- Falta: Mudar a mensagem de erro',
    ]);
  });

  it('o comentário no card é HTML sem marcação perigosa e sem segredos', () => {
    const html = handoffHtml('ana@empresa.com', '- Onde <b>parei</b>\n- token ghp_abcdefghijklmnopqrstuvwxyz0123456789');
    expect(html).toContain('<li>Onde &lt;b&gt;parei&lt;/b&gt;</li>');
    expect(html).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
    expect(html).toContain('Passagem de bastão para ana@empresa.com');
  });

  it('a resposta da IA vira linhas; uma resposta fora do combinado não vale', () => {
    expect(readHandoffAnswer(JSON.stringify({ lines: ['O que é: limite.', '', '- Falta a mensagem.'] }))).toBe('- O que é: limite.\n- Falta a mensagem.');
    expect(readHandoffAnswer('{"note":"x"}')).toBeNull();
  });

  it('o resumo vai como comentário, o card passa a ser do colega e a tarefa sai da lista', async () => {
    let current: Snapshot = { ...snapshot, focus: { taskId: 'a', since: iso(7, 9), how: 'click' } };
    const saveComment = vi.fn(async () => 1);
    const changeCard = vi.fn(async () => ({ rev: 8, state: 'Active', category: 'in-progress' as const }));
    const actions = myDayActions({
      read: () => current,
      write: (next) => (current = next),
      context: () => ({ now: MONDAY.toISOString(), newId: (prefix) => `${prefix}-1` }),
      services: { azure: { saveComment, changeCard, cardNow: async () => ({ rev: 7, state: 'Active', category: 'in-progress' as const }) } as unknown as AzureService } as Services,
    });
    const results = await actions.handOff({ to: 'ana@empresa.com', items: [{ taskId: 'a', summary: '- Onde parei: x' }, { taskId: 'b', summary: 'y' }] });
    expect(results).toEqual([
      { taskId: 'a', ok: true },
      { taskId: 'b', ok: false, said: 'Sem card no Azure: não há onde lançar.' },
    ]);
    expect(saveComment).toHaveBeenCalledWith(ORG, 'Pagamentos MM', 101, expect.stringContaining('Passagem de bastão para ana@empresa.com'));
    expect(changeCard).toHaveBeenCalledWith(ORG, 101, [{ op: 'add', path: '/fields/System.AssignedTo', value: 'ana@empresa.com' }], 7);
    const passed = current.tasks.find((each) => each.id === 'a')!;
    expect(passed.stage).toBe('done');
    expect(passed.handoff).toEqual({ to: 'ana@empresa.com', at: MONDAY.toISOString(), summary: '- Onde parei: x' });
    expect(current.focus).toBeUndefined();
    expect(handoffCandidates(current).map((each) => each.id)).toEqual(['b']);
  });

  it('com a IA, o resumo é dela; sem a IA (ou se ela falhar), fica o das regras', async () => {
    const assist = vi.fn(async () => ({ answer: JSON.stringify({ lines: ['Resumo da IA.'] }), credits: 0.5, model: 'm' }));
    const system = { id: 'portal', name: 'Portal', cards: { azureProject: '', board: '' }, code: { azureProject: '' }, pipelines: { azureProject: '' }, repositoryIds: [], pipelineIds: [], aiAllowed: true };
    let current: Snapshot = { ...snapshot, systems: [system], tasks: snapshot.tasks.map((each) => ({ ...each, systemId: 'portal' })) };
    const actions = myDayActions({
      read: () => current,
      write: (next) => (current = next),
      context: () => ({ now: MONDAY.toISOString(), newId: (prefix) => `${prefix}-1` }),
      services: { ai: { assist } as unknown as AiService } as Services,
    });
    const drafts = await actions.draftHandoff(['a'], 'ana@empresa.com', { ai: true });
    expect(drafts).toEqual([{ taskId: 'a', summary: '- Resumo da IA.', by: 'ai' }]);
    expect(assist).toHaveBeenCalledWith(expect.objectContaining({ kind: 'handoff', to: 'ana@empresa.com' }), expect.anything());
    expect(current.tasks.find((each) => each.id === 'a')?.aiSpend?.byDay?.[toLocalDateString(MONDAY)]).toEqual({ credits: 0.5, runs: 1 });
    const plain = await actions.draftHandoff(['a'], 'ana@empresa.com');
    expect(plain[0]?.by).toBe('rules');
  });
});
