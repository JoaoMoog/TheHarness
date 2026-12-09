import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@shared/contracts/api';
import { agentActions } from '@shared/application/ai/agents';
import type { Services } from '@shared/application/ports';
import { readTestPlanAnswer, testPlanFileName } from '@shared/domain/ai/test-plan';
import { activityOf } from '@shared/domain/ai/agents';
import { createFakeServices } from '@shared/adapters/sample/fake-services';
import { buildSampleSnapshot } from '@shared/adapters/sample/snapshot';
import { columnName, crc32, workbookFiles, writeXlsx } from '@shared/kernel/xlsx';
import { testPlanSheets, testPlanXlsx } from '@shared/presentation/test-plan-sheet';

const NOW = new Date(2026, 10, 25, 9, 30);

function host(services: Services, change: (snapshot: Snapshot) => Snapshot = (snapshot) => snapshot) {
  let snapshot = change(buildSampleSnapshot(NOW));
  let sequence = 0;
  const actions = agentActions({
    read: () => snapshot,
    write: (next) => {
      snapshot = next;
    },
    context: () => ({ now: NOW.toISOString(), newId: (prefix) => `${prefix}-new-${++sequence}` }),
    services,
    progressEveryMs: 0,
  });
  return { actions, get: () => snapshot, task: (id = 't-4521') => snapshot.tasks.find((task) => task.id === id)! };
}

const fakes = (): Services => createFakeServices({ delayMs: 0, projects: () => buildSampleSnapshot(NOW).azureProjects });

describe('o especialista em teste', () => {
  it('lê a tarefa e o código e escreve o roteiro, com o que a validação já disse', async () => {
    const services = fakes();
    const seen: unknown[] = [];
    const ai = services.ai!;
    const original = ai.writeTestPlan!.bind(ai);
    ai.writeTestPlan = (input, progress, signal) => {
      seen.push(input);
      return original(input, progress, signal);
    };
    const app = host(services);
    await app.actions.beginReproduction('t-4521').done;
    const before = app.get().aiUsage.used;
    await app.actions.beginTestPlan('t-4521').done;
    const plan = app.task().testPlan;
    expect(plan).toMatchObject({ status: 'done', credits: 1.6 });
    expect(plan?.cases?.map((each) => each.kind)).toEqual(['main', 'variation', 'regression']);
    expect(plan?.before).toHaveLength(2);
    expect(app.task().history[0]?.text).toBe('O especialista em teste escreveu o roteiro (3 casos).');
    expect(app.get().aiUsage.used).toBe(before + 2);
    expect(seen[0]).toMatchObject({ reproduction: { steps: expect.any(Array) }, repositories: expect.any(Array) });
    expect(activityOf(app.get()).some((entry) => entry.agentId === 'tester')).toBe(true);
  });

  it('não lê o código de um sistema em que a IA não pode ler', async () => {
    const app = host(fakes(), (snapshot) => ({ ...snapshot, systems: snapshot.systems.map((system) => ({ ...system, aiAllowed: false })) }));
    await app.actions.beginTestPlan('t-4521').done;
    expect(app.task().testPlan).toMatchObject({ status: 'failed', problem: 'not-allowed' });
  });

  it('para quando pedem', async () => {
    const app = host(createFakeServices({ delayMs: 50, projects: () => [] }));
    const run = app.actions.beginTestPlan('t-4521');
    expect(app.task().testPlan?.status).toBe('running');
    await app.actions.stopAgentWork('t-4521', 'testPlan');
    await run.done;
    expect(app.task().testPlan?.status).toBe('cancelled');
  });

  it('anexa a planilha ao card e avisa num comentário', async () => {
    const services = fakes();
    const sent: Array<{ project: string; id: number; name: string; data: Uint8Array }> = [];
    const azure = services.azure!;
    const attach = azure.attachFile!.bind(azure);
    azure.attachFile = (org, project, id, file) => {
      sent.push({ project, id, name: file.name, data: file.data });
      return attach(org, project, id, file);
    };
    const app = host(services);
    await expect(app.actions.attachTestPlan('t-4521')).rejects.toThrow();
    await app.actions.beginTestPlan('t-4521').done;
    await app.actions.attachTestPlan('t-4521');
    const task = app.task();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ id: task.cardId, name: `roteiro-de-teste-${task.cardId}.xlsx` });
    expect([...sent[0]!.data.slice(0, 2)]).toEqual([0x50, 0x4b]);
    expect(task.testPlan?.attached).toEqual({ at: NOW.toISOString(), file: `roteiro-de-teste-${task.cardId}.xlsx` });
    const comments = await azure.comments('org', 'p', task.cardId!);
    expect(comments[0]?.text).toContain('Roteiro de teste manual anexado');
  });
});

describe('a resposta do especialista em teste', () => {
  it('só vale com casos completos, e põe os principais primeiro', () => {
    expect(readTestPlanAnswer('nada')).toBeNull();
    expect(readTestPlanAnswer({ intro: 'x', before: [], cases: [{ title: 'Sem passos', kind: 'main', steps: [], expected: 'algo' }] })).toBeNull();
    const read = readTestPlanAnswer(
      JSON.stringify({
        intro: 'Muda o desconto.',
        before: ['Um usuário', ''],
        cases: [
          { title: 'Não quebra o resto', kind: 'regression', data: null, steps: ['Abra'], expected: 'Abre' },
          { title: 'O pedido', kind: 'qualquer', data: 'Cupom X', steps: ['1. Entre no portal', '2) Pague'], expected: 'Pago' },
        ],
      }),
    );
    expect(read?.before).toEqual(['Um usuário']);
    expect(read?.cases.map((each) => each.title)).toEqual(['O pedido', 'Não quebra o resto']);
    expect(read?.cases[0]).toEqual({ title: 'O pedido', kind: 'main', data: 'Cupom X', steps: ['Entre no portal', 'Pague'], expected: 'Pago' });
    expect(read?.cases[1]?.data).toBeUndefined();
  });

  it('o arquivo leva o card, ou o título sem acentos', () => {
    expect(testPlanFileName({ cardId: 4521, title: 'x', id: 't' })).toBe('roteiro-de-teste-4521.xlsx');
    expect(testPlanFileName({ title: 'Ação no relatório!', id: 't' })).toBe('roteiro-de-teste-acao-no-relatorio.xlsx');
  });
});

describe('a planilha', () => {
  const plan = {
    intro: 'Agora dá para pagar com cupom.',
    before: ['Um usuário de teste'],
    finishedAt: NOW.toISOString(),
    cases: [
      { title: 'Pagar com cupom', kind: 'main' as const, data: 'Cupom BEMVINDO10', steps: ['Entre', 'Pague'], expected: 'Pago & confirmado <ok>' },
      { title: 'Sem cupom', kind: 'regression' as const, steps: ['Pague'], expected: 'Pago' },
    ],
  };

  it('tem o cabeçalho para quem testa, uma linha por caso e as opções de resultado', () => {
    const [roteiro, resumo] = testPlanSheets({ task: { cardId: 4521, title: 'Desconto no pagamento' }, plan, system: 'Portal' });
    expect(roteiro?.rows[0]?.cells[0]).toMatchObject({ value: 'Roteiro de teste · #4521 · Desconto no pagamento' });
    const header = roteiro!.rows[7]!.cells.map((cell) => (cell && typeof cell === 'object' && 'value' in cell ? cell.value : cell));
    expect(header).toEqual(['Nº', 'Tipo', 'O que testar', 'Dados para usar', 'Passo a passo', 'O que deve acontecer', 'Resultado', 'Observações']);
    const first = roteiro!.rows[8]!.cells.map((cell) => (cell && typeof cell === 'object' && 'value' in cell ? cell.value : cell));
    expect(first.slice(0, 6)).toEqual([1, 'Principal', 'Pagar com cupom', 'Cupom BEMVINDO10', '1. Entre\n2. Pague', 'Pago & confirmado <ok>']);
    expect(roteiro?.choices).toEqual([{ range: 'G9:G10', options: ['Passou', 'Falhou', 'Não deu para testar'], prompt: expect.any(String) }]);
    expect(roteiro?.freezeRows).toBe(8);
    expect(resumo?.rows[3]?.cells[1]).toMatchObject({ value: { formula: `COUNTIF('Roteiro de teste'!G9:G10,"Passou")` } });
  });

  it('vira um .xlsx: um ZIP com o XML escapado e as abas', () => {
    const files = workbookFiles(testPlanSheets({ task: { title: 'Desconto' }, plan }));
    expect(files.map((file) => file.name)).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'docProps/core.xml',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
      'xl/styles.xml',
    ]);
    const sheet = files.find((file) => file.name === 'xl/worksheets/sheet1.xml')!.text;
    expect(sheet).toContain('Pago &amp; confirmado &lt;ok&gt;');
    expect(sheet).toContain('<dataValidation type="list"');
    expect(sheet).toContain('<pane ySplit="8"');
    expect(files.find((file) => file.name === 'xl/workbook.xml')!.text).toContain('<sheet name="Roteiro de teste"');
    const bytes = testPlanXlsx({ task: { title: 'Desconto' }, plan });
    // Começa com um cabeçalho de arquivo do ZIP e termina com o fim do diretório.
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect([...bytes.slice(-22, -18)]).toEqual([0x50, 0x4b, 0x05, 0x06]);
  });

  it('o ZIP e as colunas seguem as regras do formato', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
    expect(writeXlsx([{ name: 'a', rows: [] }, { name: 'A', rows: [] }]).length).toBeGreaterThan(0);
    expect(workbookFiles([{ name: 'a/b', rows: [] }, { name: 'A b', rows: [] }])[3]!.text).toContain('<sheet name="A b 2"');
  });
});
