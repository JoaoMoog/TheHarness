import { afterEach, describe, expect, it } from 'vitest';
import { boardFieldsOf, boardPatternOf, cardLevel, fieldLabel, insideRtb, isRtbCard, isRtbWork, parentsThatFit, rtbEpicFor, sameRtbSubject, storyHtml, storyText, tagsValue } from '@shared/domain/tasks/board-pattern';
import { PARENTS_FOR_AI, parentMatches, parentScopes, parentsForAi, parentsUnder } from '@shared/domain/tasks/board-pattern';
import type { BoardSample } from '@shared/domain/tasks/board-pattern';
import { createAzureService } from '../../src/main/adapters/azure-devops/azure';
import { createHttp } from '../../src/main/adapters/http';
// @ts-expect-error: um substituto em JavaScript puro, compartilhado com os testes do app de verdade.
import { FAKE_PAT, startFakeAzure } from '../fixtures/fake-azure.mjs';

const sample = (title: string, fields: Record<string, unknown>): BoardSample => ({ type: 'User Story', title, fields: { 'System.Title': title, ...fields } });

const TEAM = [
  sample('Pix noturno', { 'System.Tags': 'Pagamentos; Pix', 'Microsoft.VSTS.Scheduling.StoryPoints': 3, 'Microsoft.VSTS.Scheduling.TargetDate': '2026-12-12T00:00:00Z', 'Custom.Sistema': 'Pagamentos', 'Custom.Ticket': 'T-1' }),
  sample('Segunda via', { 'System.Tags': 'Pagamentos; Boletos', 'Microsoft.VSTS.Scheduling.StoryPoints': 5, 'Custom.Sistema': 'Pagamentos', 'Custom.Ticket': 'T-2' }),
  sample('Estorno', { 'System.Tags': 'Pagamentos', 'Microsoft.VSTS.Scheduling.StoryPoints': 3, 'Microsoft.VSTS.Scheduling.StartDate': '2026-12-01T00:00:00Z', 'Custom.Sistema': 'Pagamentos', 'Custom.Ticket': 'T-3' }),
  sample('Saldo', { 'Custom.Sistema': 'Cartões', 'System.AssignedTo': { displayName: 'Ana' } }),
];

const SPRINTS = [
  { path: 'Pagamentos\\Sprint 41', name: 'Sprint 41', when: 'current' as const, start: '2026-12-08', finish: '2026-12-19' },
  { path: 'Pagamentos\\Sprint 42', name: 'Sprint 42', when: 'future' as const },
];

describe('o padrão do board', () => {
  it('tira as tags mais usadas, o esforço, as datas e os campos que quase todo card tem igual', () => {
    const pattern = boardPatternOf(TEAM, SPRINTS);
    expect(pattern.read).toBe(4);
    expect(pattern.tags[0]).toBe('Pagamentos');
    expect(pattern.tags).toEqual(expect.arrayContaining(['Pix', 'Boletos']));
    expect(pattern.effort).toEqual({ field: 'Microsoft.VSTS.Scheduling.StoryPoints', label: 'Story Points', typical: 3 });
    expect(pattern.dates).toBe(true);
    // "Sistema" em 3 de 4 com o mesmo valor vira costume; o ticket muda de card para card e a pessoa nunca é costume.
    expect(pattern.habits).toEqual([{ field: 'Custom.Sistema', label: 'Sistema', value: 'Pagamentos', share: 0.75 }]);
    expect(pattern.iterations.map((each) => each.name)).toEqual(['Sprint 41', 'Sprint 42']);
  });

  it('com poucos cards, não há padrão: só a sprint', () => {
    const pattern = boardPatternOf(TEAM.slice(0, 2), SPRINTS);
    expect(pattern).toMatchObject({ read: 2, tags: [], dates: false, habits: [] });
    expect(pattern.effort).toBeUndefined();
  });

  it('o card novo ganha só os campos que o tipo dele tem, sem repetir os que já vão', () => {
    const pattern = boardPatternOf(TEAM, SPRINTS);
    const typeFields = ['Microsoft.VSTS.Scheduling.StoryPoints', 'Microsoft.VSTS.Scheduling.StartDate', 'Custom.Sistema'];
    const fields = boardFieldsOf({ tags: ['Pix', 'pix', 'Boletos'], start: '2026-12-16', target: '2026-12-19', effort: 5 }, pattern, typeFields, [
      { op: 'add', path: '/fields/Custom.Sistema', value: 'Já escolhido' },
    ]);
    expect(Object.fromEntries(fields.map((field) => [field.path.replace('/fields/', ''), field.value]))).toEqual({
      'System.Tags': 'Pix; Boletos',
      'System.IterationPath': 'Pagamentos\\Sprint 41',
      'Microsoft.VSTS.Scheduling.StartDate': '2026-12-16T00:00:00Z',
      'Microsoft.VSTS.Scheduling.StoryPoints': 5,
    });
    // Sem a lista de campos do tipo, só os do próprio Azure.
    expect(boardFieldsOf({ effort: 3 }, pattern, undefined).map((field) => field.path)).toEqual(['/fields/System.IterationPath']);
    // "Sem sprint" escolhido: nenhuma.
    expect(boardFieldsOf({ iteration: '' }, pattern, []).map((field) => field.path)).toEqual([]);
  });

  it('"fica dentro de": só o nível logo acima, os mais parecidos primeiro', () => {
    expect(['Iniciativa', 'Epic', 'Épico', 'Feature', 'Bug', 'User Story', 'Task', 'Quick Win'].map(cardLevel)).toEqual([4, 3, 3, 2, 1, 1, 0, 1]);
    const options = [
      { id: 1, type: 'Initiative', title: 'Pagamentos 2027' },
      { id: 2, type: 'Epic', title: 'Relatórios' },
      { id: 3, type: 'Feature', title: 'Limites do Pix' },
      { id: 4, type: 'Feature', title: 'Relatório mensal de pagamentos' },
    ];
    expect(parentsThatFit('Bug', 'Estorno some do relatório mensal', options).map((each) => each.id)).toEqual([4, 3]);
    expect(parentsThatFit('Feature', 'x', options).map((each) => each.id)).toEqual([2]);
    // Sem nenhum do nível logo acima, os de mais acima.
    expect(parentsThatFit('Bug', 'x', options.slice(0, 2)).map((each) => each.id)).toEqual([2, 1]);
  });

  it('RTB: correção e coisa temporária vão para o Épico de RTB, reaproveitando a Feature do assunto', () => {
    expect(['Corrigir o fluxo de pagamentos', 'Bug no extrato', 'Ajuste temporário no boleto', 'RTB: limite do Pix'].map(isRtbWork)).toEqual([true, true, true, true]);
    expect(isRtbWork('Nova tela de extrato')).toBe(false);
    expect(['RTB Pagamentos', 'Sustentação', 'Run the business'].map(isRtbCard)).toEqual([true, true, true]);
    const options = [
      { id: 1, type: 'Initiative', title: 'Pagamentos 2027' },
      { id: 2, type: 'Epic', title: 'Relatórios', parentId: 1 },
      { id: 3, type: 'Epic', title: 'RTB Pagamentos', parentId: 1 },
      { id: 4, type: 'Feature', title: 'Fluxo de pagamentos novo', parentId: 2 },
      { id: 5, type: 'Feature', title: 'Fluxo de pagamentos', parentId: 3 },
    ];
    // Sem RTB, empate fica pela ordem; com correção, a Feature de dentro do RTB ganha.
    expect(parentsThatFit('User Story', 'Fluxo de pagamentos com parcelas', options)[0]!.id).toBe(4);
    expect(parentsThatFit('Bug', 'Corrigir o fluxo de pagamentos', options)[0]!.id).toBe(5);
    expect(insideRtb(options[4]!, options)).toBe(true);
    expect(insideRtb(options[3]!, options)).toBe(false);
    expect(rtbEpicFor('Corrigir boleto', options)?.id).toBe(3);
    expect(rtbEpicFor('Corrigir boleto', options.filter((each) => each.id !== 3))).toBeUndefined();
    // Para a IA: com muitos, os de RTB vão junto quando é correção.
    const many = [...options, ...Array.from({ length: 100 }, (_, index) => ({ id: 100 + index, type: 'Feature', title: `Tela ${index}`, parentId: 2 }))];
    expect(parentsForAi(many, 'corrigir um erro', 10).map((each) => each.id)).toEqual(expect.arrayContaining([3, 5]));
    // Mesmo assunto: duas palavras em comum, sem contar "corrigir", "erro", "rtb".
    expect(sameRtbSubject('Corrigir erro no extrato do boleto', 'RTB: extrato do boleto com valor errado')).toEqual(['extrato', 'boleto']);
    expect(sameRtbSubject('Corrigir erro no extrato', 'Corrigir erro no Pix')).toEqual([]);
  });

  it('horas: a estimativa e o que falta pelo andamento, só se o tipo tem os campos', () => {
    const fields = ['Microsoft.VSTS.Scheduling.OriginalEstimate', 'Microsoft.VSTS.Scheduling.RemainingWork'];
    expect(boardFieldsOf({ hours: 10, progress: 60 }, undefined, fields).map((field) => [field.path, field.value])).toEqual([
      ['/fields/Microsoft.VSTS.Scheduling.OriginalEstimate', 10],
      ['/fields/Microsoft.VSTS.Scheduling.RemainingWork', 4],
    ]);
    expect(boardFieldsOf({ hours: 10 }, undefined, [])).toEqual([]);
  });

  it('a descrição padrão: resumo, o que foi pedido, o que foi feito e como está', () => {
    const story = { asked: 'O João pediu o <limite> noturno.', done: '', next: 'Falta o teste', progress: 42 };
    const html = storyHtml('Limite do Pix à noite.', story);
    expect(html).toBe(
      '<p>Limite do Pix à noite.</p><h3>O que foi pedido</h3><p>O João pediu o &lt;limite&gt; noturno.</p><h3>O que foi feito</h3><p>Ainda não começou.</p><h3>Como está</h3><p>Andamento: 42%. Falta o teste.</p>',
    );
    expect(storyText('Resumo.', story)).toContain('Como está\nAndamento: 42%. Falta o teste.');
    expect(tagsValue([' a ', 'A', 'b;c'])).toBe('a; b c');
    expect(fieldLabel('Microsoft.VSTS.Common.ValueArea')).toBe('Value Area');
  });
});

interface FakeAzure {
  org: string;
  calls: Array<{ method: string; path: string; query: string }>;
  close(): Promise<void>;
}
const running: FakeAzure[] = [];
afterEach(async () => {
  await Promise.all(running.splice(0).map((fake) => fake.close()));
});

describe('o padrão do board no Azure', () => {
  it('lê os cards mais novos da área do time com todos os campos e as sprints de agora em diante, uma vez a cada tanto', async () => {
    const fake = (await startFakeAzure({})) as FakeAzure;
    running.push(fake);
    const http = createHttp({ fetch: (url, init) => fetch(url, init), sleep: async () => undefined });
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    const pattern = await azure.boardPattern!(fake.org, 'Pagamentos', 'Squad Boletos');
    expect(pattern.read).toBeGreaterThan(1);
    expect(pattern.iterations.map((each) => [each.name, each.when, each.start])).toEqual([
      ['Sprint 42', 'current', '2026-12-08'],
      ['Sprint 43', 'future', '2026-12-22'],
    ]);
    const read = fake.calls.find((call) => call.path.endsWith('/_apis/wit/workitems') && call.query.includes('ids=101'));
    expect(read?.query).not.toContain('fields=');
    // A Feature da área, o Épico do portfólio (fora da área) e os pais que faltavam, subindo.
    expect(pattern.containers?.map((each) => [each.id, each.type, each.parentId])).toEqual([
      [20, 'Feature', 10],
      [11, 'Epic', 1],
      [10, 'Epic', 1],
      [1, 'Initiative', undefined],
    ]);
    await azure.boardPattern!(fake.org, 'Pagamentos', 'Squad Boletos');
    expect(fake.calls.filter((call) => call.path.endsWith('/teamsettings/iterations'))).toHaveLength(1);
  });
});

describe('busca do "Fica dentro de" no Azure', () => {
  it('acha pelo nome no projeto todo, com os pais, e pelo número', async () => {
    const fake = (await startFakeAzure({})) as FakeAzure;
    running.push(fake);
    const http = createHttp({ fetch: (url, init) => fetch(url, init), sleep: async () => undefined });
    const azure = createAzureService({ http, az: () => null, pat: () => FAKE_PAT });
    const byName = await azure.searchParents!(fake.org, 'Pagamentos', 'open finance');
    expect(byName.map((each) => each.id)).toEqual([11, 1]);
    const byNumber = await azure.searchParents!(fake.org, 'Pagamentos', '#20');
    expect(byNumber.map((each) => each.id)).toEqual([20, 10, 1]);
    expect(await azure.searchParents!(fake.org, 'Pagamentos', '  ')).toEqual([]);
  });
});

describe('os cards de cima que vão para a IA', () => {
  it('com muitos, vão os que combinam com o pedido, as Iniciativas e os Épicos, e os pais de cada um; nunca os fechados', () => {
    const many = Array.from({ length: 300 }, (_, index) => ({ id: 1000 + index, type: 'Feature', title: `Assunto ${index}`, parentId: 10 }));
    const options = [
      { id: 1, type: 'Initiative', title: 'Receitas 2027' },
      { id: 10, type: 'Epic', title: 'Cobrança', parentId: 1 },
      { id: 2, type: 'Epic', title: 'Antigo', closed: true as const },
      ...many,
      { id: 9999, type: 'Feature', title: 'Juros e multas do boleto', parentId: 10 },
    ];
    const chosen = parentsForAi(options, 'corrigir juros do boleto atrasado');
    expect(chosen.length).toBeLessThanOrEqual(PARENTS_FOR_AI + 2);
    expect(chosen[0]!.id).toBe(9999);
    expect(chosen.map((each) => each.id)).toEqual(expect.arrayContaining([1, 10]));
    expect(chosen.some((each) => each.id === 2)).toBe(false);
  });
});

describe('filtros do "Fica dentro de"', () => {
  const options = [
    { id: 1, type: 'Initiative', title: 'Portal novo' },
    { id: 2, type: 'Epic', title: 'PIX empresarial', parentId: 1 },
    { id: 3, type: 'Epic', title: 'Boletos', parentId: 1 },
    { id: 10, type: 'Feature', title: 'Limites do PIX', parentId: 2 },
    { id: 11, type: 'Feature', title: 'Segunda via', parentId: 3 },
    { id: 12, type: 'Feature', title: 'Solta' },
  ];

  it('os cards debaixo de uma Iniciativa ou Épico, em qualquer nível', () => {
    expect(parentsUnder(options, 1).map((each) => each.id)).toEqual([2, 3, 10, 11]);
    expect(parentsUnder(options, 2).map((each) => each.id)).toEqual([10]);
    expect(parentsUnder([{ id: 5, type: 'Epic', title: 'a', parentId: 6 }, { id: 6, type: 'Epic', title: 'b', parentId: 5 }], 9)).toEqual([]);
  });

  it('as Iniciativas e Épicos que têm candidato debaixo, os de cima primeiro', () => {
    const features = options.filter((each) => each.type === 'Feature');
    expect(parentScopes(options, features).map((each) => each.id)).toEqual([1, 3, 2]);
  });

  it('busca pelo número ou por palavras, sem acento', () => {
    expect(parentMatches(options[3]!, '#10')).toBe(true);
    expect(parentMatches(options[3]!, 'limites pix')).toBe(true);
    expect(parentMatches({ id: 7, type: 'Feature', title: 'Aprovação' }, 'aprovacao')).toBe(true);
    expect(parentMatches(options[4]!, 'pix')).toBe(false);
  });
});
