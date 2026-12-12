import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import type { Services } from '@shared/application/ports';
import { planningActions } from '@shared/application/parallel/planning';
import { cleanOrder, isBigTask, plainSlices, readSliceAnswer, sliceCardType, sliceWaves } from '@shared/domain/tasks/slicing';
import type { CardSlice } from '@shared/domain/tasks/slicing';
import { areaOf, areasByName, mondayOf, planWaves, planWeek, readPlanAnswer, weekPlanText } from '@shared/domain/delivery/week-plan';
import type { PlanCard } from '@shared/domain/delivery/week-plan';
import { firstDayMarkdown, firstTaskCandidates, plainFirstDay } from '@shared/domain/brain/first-day';
import { migrate, toPersisted, toSnapshot } from '@shared/application/persisted';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { changeTask } from '@shared/domain/connections/connected-state';
import { t } from '@shared/presentation/textos';

const NOW = new Date(2026, 11, 14, 9, 30);

function host(services: Services, change: (snapshot: Snapshot) => Snapshot = (snapshot) => snapshot) {
  let snapshot = change(buildSampleSnapshot(NOW));
  const created: Array<{ type: string; title: string; links: unknown }> = [];
  const wrapped: Services = {
    ...services,
    ...(services.azure
      ? {
          azure: {
            ...services.azure,
            async createCard(org, project, type, fields, options) {
              const made = await services.azure!.createCard(org, project, type, fields, options);
              if (!options?.validateOnly) created.push({ type, title: String(fields.find((field) => field.path === '/fields/System.Title')?.value), links: options?.links });
              return made;
            },
          },
        }
      : {}),
  };
  let sequence = 0;
  const actions = planningActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix: string) => `${prefix}-${++sequence}` }),
    services: wrapped,
  });
  return { actions, get: () => snapshot, created, task: (id: string) => snapshot.tasks.find((task) => task.id === id)! };
}

const fakes = (extra: Partial<Parameters<typeof createFakeServices>[0]> = {}): Services =>
  createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects, ...extra });

const slice = (id: string, after: string[] = []): CardSlice => ({ id, title: `Parte ${id}`, summary: '', acceptance: [], after, size: 'P' });

describe('fatiar o card grande', () => {
  it('grande é feature ou história com muitos critérios, demorada ou estimada em mais de 3 dias; bug nunca', () => {
    const base = { acceptance: ['a', 'b'], stage: 'todo' as const };
    expect(isBigTask({ ...base, card: { type: 'Feature' } as never })).toBe(true);
    expect(isBigTask({ ...base, acceptance: ['a', 'b', 'c', 'd'], card: { type: 'User Story' } as never })).toBe(true);
    expect(isBigTask({ ...base, effort: 'long' })).toBe(true);
    expect(isBigTask({ ...base, estimate: { high: 40 } as never })).toBe(true);
    expect(isBigTask({ ...base, card: { type: 'User Story' } as never })).toBe(false);
    expect(isBigTask({ ...base, acceptance: ['a', 'b', 'c', 'd', 'e'], card: { type: 'Bug' } as never })).toBe(false);
    expect(isBigTask({ ...base, effort: 'long', stage: 'done' })).toBe(false);
  });

  it('a ordem só vale para partes de antes (sem ciclo) e as levas dizem o que anda junto', () => {
    const clean = cleanOrder([slice('s1', ['s3']), slice('s2', ['s1', 's1']), slice('s3', ['s1', 's9'])]);
    expect(clean.map((each) => each.after)).toEqual([[], ['s1'], ['s1']]);
    expect(sliceWaves(clean).map((wave) => wave.map((each) => each.id))).toEqual([['s1'], ['s2', 's3']]);
  });

  it('a resposta da IA vira partes; números de "depois de" viram as partes de verdade', () => {
    const read = readSliceAnswer({ why: 'porque sim', slices: [{ title: 'A', summary: 'a', acceptance: ['x'], after: [], size: 'M' }, { title: 'B', summary: 'b', acceptance: [], after: [1], size: 'P' }] });
    expect(read?.slices.map((each) => [each.id, each.after, each.size])).toEqual([
      ['s1', [], 'M'],
      ['s2', ['s1'], 'P'],
    ]);
    expect(readSliceAnswer({ slices: [{ title: 'só uma' }] })).toBeNull();
  });

  it('sem a IA, uma parte por critério; o tipo é história para feature e o mesmo do card para história', () => {
    expect(plainSlices({ title: 'Extrato', summary: '', acceptance: ['Baixa em CSV.', 'Tem as colunas do PDF.'] }).map((each) => each.title)).toEqual(['Extrato: baixa em CSV', 'Extrato: tem as colunas do PDF']);
    expect(plainSlices({ title: 'X', summary: '', acceptance: ['só um'] })).toEqual([]);
    expect(sliceCardType('Feature', 'Product Backlog Item')).toBe('Product Backlog Item');
    expect(sliceCardType('User Story', 'Product Backlog Item')).toBe('User Story');
  });

  it('propõe, a pessoa ajusta, e cada parte vira um card filho com o predecessor', async () => {
    const app = host(fakes(), (snapshot) =>
      changeTask(snapshot, 't-5133', (task) => ({ ...task, acceptance: ['O filtro aparece junto dos outros.', 'A lista mostra só os pedidos do centro escolhido.', 'O filtro fica lembrado.'] })),
    );
    await app.actions.proposeSlices('t-5133');
    const proposed = app.task('t-5133').slicing!;
    expect(proposed).toMatchObject({ status: 'ready', by: 'ai' });
    expect(proposed.slices).toHaveLength(3);
    // A pessoa tira a última parte e renomeia a primeira.
    await app.actions.saveSlices('t-5133', [{ ...proposed.slices[0]!, title: 'Filtro na lista' }, proposed.slices[1]!]);
    expect(app.task('t-5133').slicing?.slices.map((each) => each.title)).toEqual(['Filtro na lista', proposed.slices[1]!.title]);
    const result = await app.actions.createSlices('t-5133');
    expect(result.created).toBe(2);
    expect(app.created[0]).toMatchObject({ title: 'Filtro na lista', links: [{ kind: 'parent', id: 5133 }] });
    const first = app.task('t-5133').slicing!.created![0]!.cardId;
    expect(app.created[1]?.links).toEqual([
      { kind: 'parent', id: 5133 },
      { kind: 'after', id: first },
    ]);
    expect(app.task('t-5133').slicing?.status).toBe('created');
    expect(app.task('t-5133').history[0]?.text).toMatch(/fatiado em 2 partes/);
    // O que foi criado volta ao abrir o app.
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(app.get(), NOW)))), [], new Set(), NOW);
    expect(back.tasks.find((task) => task.id === 't-5133')?.slicing).toMatchObject({ status: 'created', created: [{ cardId: first }, {}] });
  });

  it('sem card no Azure, não cria nada e diz por quê', async () => {
    const app = host(fakes(), (snapshot) => changeTask(snapshot, 't-5133', (task) => ({ ...task, cardId: undefined, acceptance: ['a', 'b'] })));
    await app.actions.proposeSlices('t-5133');
    await expect(app.actions.createSlices('t-5133')).rejects.toThrow(t.parallel.slicing.noCard);
    expect(app.created).toHaveLength(0);
  });
});

const card = (id: number, title: string, extra: Partial<PlanCard> = {}): PlanCard => ({ id, title, type: 'User Story', summary: '', url: `https://x/${id}`, systemId: 'portal', ...extra });

describe('o plano da semana', () => {
  it('a pasta de um arquivo tem até dois níveis, e o nome da pasta acha o card', () => {
    expect(areaOf('portal-api', 'src/Boletos/Juros.cs')).toBe('portal-api/src/Boletos');
    expect(areaOf('portal-api', 'README.md')).toBe('portal-api');
    const team = buildSampleSnapshot(NOW).team;
    expect(areasByName(card(1, 'Juros do boleto pago no sábado'), team)).toContain('portal-api/src/Boletos');
  });

  it('cards na mesma pasta ficam com a mesma pessoa; quem mexeu na pasta é sugerido', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const plan = planWeek({
      cards: [card(10, 'Juros do boleto pago no sábado', { priority: 1 }), card(11, 'Boleto com desconto no vencimento'), card(12, 'Compartilhar o comprovante do PIX')],
      notes: [],
      repositories: snapshot.repositories,
      systems: snapshot.systems,
      team: snapshot.team,
      at: NOW.toISOString(),
      week: mondayOf(NOW),
    });
    const of = (id: number) => plan.items.find((item) => item.cardId === id)!;
    expect(of(10)).toMatchObject({ person: 'Ana Ribeiro', why: 'knows', wave: 1 });
    expect(of(11).clashes).toContain(10);
    expect(of(11)).toMatchObject({ person: 'Ana Ribeiro', why: 'clash', wave: 1 });
    expect(of(12)).toMatchObject({ person: 'Rafael Nunes', wave: 1 });
    expect(planWaves(plan)).toHaveLength(1);
    expect(mondayOf(new Date(2026, 11, 17))).toBe('2026-12-14');
    expect(weekPlanText(plan, { title: (week) => `Plano ${week}`, wave: (n) => `Leva ${n}`, nobody: '—' })).toContain('- #10 Juros do boleto pago no sábado: Ana Ribeiro');
  });

  it('esbarrar com outra pessoa joga o card para a leva seguinte', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const busy = (name: string) => Array.from({ length: 4 }, (_, index) => card(100 + index, `Outro ${index} ${name}`, { assignedTo: name, systemId: 'outro', priority: 1 }));
    const plan = planWeek({
      cards: [...busy('Ana Ribeiro'), card(10, 'Juros do boleto pago no sábado', { priority: 2 }), card(11, 'Boleto com desconto no vencimento')],
      notes: [],
      repositories: snapshot.repositories,
      systems: snapshot.systems,
      team: snapshot.team,
      at: NOW.toISOString(),
      week: mondayOf(NOW),
    });
    const items = plan.items.filter((item) => item.cardId === 10 || item.cardId === 11);
    // A Ana já tem 4 cards: os dois de boleto vão para outra pessoa juntos, ou um espera o outro.
    expect(items.every((item) => item.person !== 'Ana Ribeiro')).toBe(true);
    const [a, b] = items;
    expect(a!.person === b!.person || a!.wave !== b!.wave).toBe(true);
  });

  it('a IA só troca a pessoa por alguém do time, e explica', () => {
    const snapshot = buildSampleSnapshot(NOW);
    const plan = planWeek({ cards: [card(10, 'Juros do boleto')], notes: [], repositories: snapshot.repositories, systems: snapshot.systems, team: snapshot.team, at: NOW.toISOString(), week: '2026-12-14' });
    expect(readPlanAnswer({ summary: 'ok', cards: [{ card: 10, person: 'Fulano Inventado', why: 'x' }] }, plan, ['Ana Ribeiro'])?.items[0]?.person).toBe(plan.items[0]?.person);
    expect(readPlanAnswer({ summary: 'ok', cards: [{ card: 10, person: 'rafael nunes', why: 'conhece' }] }, plan, ['Rafael Nunes'])?.items[0]).toMatchObject({ person: 'Rafael Nunes', why: 'conhece' });
  });

  it('monta pelos cards do time no Azure, guarda e passa um card para a pessoa sugerida', async () => {
    const app = host(fakes());
    const plan = await app.actions.makeWeekPlan();
    expect(plan.cards.length).toBeGreaterThan(5);
    expect(plan.by).toBe('ai');
    expect(app.get().weekPlan?.week).toBe('2026-12-14');
    const target = plan.items.find((item) => item.person && item.person !== 'Você')!;
    const result = await app.actions.assignPlanCard(target.cardId);
    expect(result).toEqual({ ok: true });
    expect(app.get().weekPlan?.assigned).toContain(target.cardId);
    const back = toSnapshot(migrate(JSON.parse(JSON.stringify(toPersisted(app.get(), NOW)))), [], new Set(), NOW);
    expect(back.weekPlan?.items).toHaveLength(plan.items.length);
  });
});

describe('o primeiro dia', () => {
  it('a primeira tarefa é pequena, sem ninguém e do sistema', () => {
    const tasks = firstTaskCandidates(
      [
        card(1, 'Texto do e-mail de aprovação', { type: 'Bug' }),
        card(2, 'Nova tela de relatórios', { summary: 'x'.repeat(400) }),
        card(3, 'Mensagem de erro em inglês', { type: 'Bug', assignedTo: 'Ana' }),
        card(4, 'Ajuste no campo de CPF', { type: 'Task', systemId: 'outro' }),
      ],
      'portal',
      '2026-12-14',
    );
    expect(tasks.map((task) => task.cardId)).toEqual([1]);
    expect(tasks[0]?.why).toBe('small-change');
  });

  it('o guia sai das notas do Cérebro e do time; a IA escreve o roteiro e escolhe a tarefa', async () => {
    const snapshot = buildSampleSnapshot(NOW);
    const portal = snapshot.systems.find((system) => system.id === 'portal')!;
    const plain = plainFirstDay({ system: portal, repositories: snapshot.repositories, notes: snapshot.brain, team: snapshot.team, cards: [], at: NOW.toISOString() });
    expect(plain.where.map((each) => each.text).join(' ')).toMatch(/QuestPDF/);
    expect(plain.careful.join(' ')).toMatch(/portal-web/);
    // Nota de pouca confiança não entra.
    expect(plain.rules.join(' ')).not.toMatch(/22h/);
    expect(plain.people.map((person) => person.name)).toContain('Ana Ribeiro');

    const app = host(fakes());
    const guide = await app.actions.makeFirstDay({ systemId: 'portal', newcomer: 'Júlia' });
    expect(guide).toMatchObject({ by: 'ai', newcomer: 'Júlia' });
    expect(guide.steps?.length).toBeGreaterThanOrEqual(3);
    expect(guide.firstTasks[0]?.cardId).toBe(5146);
    const markdown = firstDayMarkdown(guide, portal.name, { ...t.parallel.firstDay, title: t.parallel.firstDay.titleFor, whyOf: (why) => why });
    expect(markdown).toMatch(/^# Primeiro dia no Portal/);
    expect(markdown).toContain('#5146');
    expect(app.get().firstDay?.systemId).toBe('portal');
  });
});
