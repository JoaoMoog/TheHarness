import type { Task, TestCase, TestPlan } from '../domain/model';
import { writeXlsx } from '../kernel/xlsx';
import type { Cell, CellStyle, Sheet, SheetRow } from '../kernel/xlsx';
import { t } from './textos';

/**
 * A planilha do roteiro de teste, para quem vai validar e não é técnico: um
 * cabeçalho com a tarefa, onde testar e o que preparar; uma linha por caso,
 * com o passo a passo, o que deve acontecer e uma coluna "Resultado" com as
 * três opções (verde, vermelho, amarelo); e uma aba de resumo que conta tudo.
 */

const INK = '111111';
const MUTED = '595959';
const LINE = 'F2F2F2';
const HEADER: CellStyle = { bold: true, color: 'FFFFFF', fill: INK, border: true, wrap: true, valign: 'center' };
const BODY: CellStyle = { border: true, wrap: true, valign: 'top' };
const LABEL: CellStyle = { bold: true, valign: 'top' };
const TEXT: CellStyle = { wrap: true, valign: 'top' };
const BLANK: CellStyle = { border: true, fill: LINE };

/** Larguras das colunas: Nº, Tipo, O que testar, Dados, Passo a passo, O que deve acontecer, Resultado, Observações. */
const WIDTHS = [5, 15, 30, 24, 58, 40, 20, 38];
const LAST = 'H';
/** A linha dos títulos da tabela (a primeira é 1). */
const TABLE_AT = 8;

/** Quantas linhas um texto ocupa numa coluna dessa largura, mais ou menos como o Excel quebra. */
function linesIn(text: string, width: number): number {
  const perLine = Math.max(4, Math.floor(width * 1.15));
  return text.split('\n').reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / perLine)), 0);
}

/** A altura de uma linha que cabe o texto mais longo dela (o Excel não recalcula sozinho ao abrir). */
function heightFor(texts: ReadonlyArray<[string, number]>, size = 11): number {
  const most = Math.max(1, ...texts.map(([text, width]) => linesIn(text, width)));
  return Math.min(409, Math.ceil(most * size * 1.35 + 6));
}

const sum = (from: number, to: number): number => WIDTHS.slice(from, to + 1).reduce((total, width) => total + width, 0);
const cell = (value: Cell['value'], style?: CellStyle): Cell => ({ value, style });

function caseRow(each: TestCase, index: number): SheetRow {
  const steps = each.steps.map((step, at) => `${at + 1}. ${step}`).join('\n');
  const texts: Array<[string, number]> = [
    [each.title, WIDTHS[2]!],
    [each.data ?? '', WIDTHS[3]!],
    [steps, WIDTHS[4]!],
    [each.expected, WIDTHS[5]!],
  ];
  return {
    height: heightFor(texts),
    cells: [
      cell(index + 1, { ...BODY, align: 'center' }),
      cell(t.testPlan.kind[each.kind], BODY),
      cell(each.title, { ...BODY, bold: true }),
      cell(each.data ?? '', BODY),
      cell(steps, BODY),
      cell(each.expected, BODY),
      cell('', { ...BODY, align: 'center', valign: 'center' }),
      cell('', BODY),
    ],
  };
}

export interface TestPlanSheetInput {
  task: Pick<Task, 'cardId' | 'title'>;
  plan: Pick<TestPlan, 'intro' | 'before' | 'cases' | 'finishedAt'>;
  system?: string;
}

/** As abas da planilha (separado de `testPlanXlsx` para os testes lerem o conteúdo). */
export function testPlanSheets({ task, plan, system }: TestPlanSheetInput): Sheet[] {
  const s = t.testPlan.sheet;
  const cases = plan.cases ?? [];
  const before = plan.before && plan.before.length > 0 ? plan.before.map((line) => `• ${line}`).join('\n') : s.nothingBefore;
  const wide = sum(2, 7);
  const heading = s.heading(task.cardId, task.title);
  const rows: SheetRow[] = [
    { height: 26, cells: [cell(heading, { bold: true, size: 16 })] },
    { height: plan.intro ? heightFor([[plan.intro, sum(0, 7)]]) : undefined, cells: [cell(plan.intro ?? '', { ...TEXT, color: MUTED })] },
    { cells: [cell(s.system, LABEL), null, cell(system ?? '', TEXT), null, cell(s.where, LABEL), cell(s.whereValue, TEXT)] },
    { height: 22, cells: [cell(s.tester, LABEL), null, cell('', BLANK), cell('', BLANK), cell(s.date, LABEL), cell('', BLANK)] },
    { height: heightFor([[before, wide]]), cells: [cell(s.before, LABEL), null, cell(before, TEXT)] },
    { height: heightFor([[s.howText, wide]]), cells: [cell(s.how, LABEL), null, cell(s.howText, TEXT)] },
    { cells: [] },
    { height: 22, cells: s.columns.map((name) => cell(name, HEADER)) },
    ...cases.map(caseRow),
  ];
  const first = TABLE_AT + 1;
  const last = Math.max(first, TABLE_AT + cases.length);
  const results = `G${first}:G${last}`;
  const roteiro: Sheet = {
    name: s.name,
    columns: WIDTHS,
    rows,
    merges: [`A1:${LAST}1`, `A2:${LAST}2`, 'A3:B3', 'C3:D3', `F3:${LAST}3`, 'A4:B4', 'C4:D4', `F4:${LAST}4`, 'A5:B5', `C5:${LAST}5`, 'A6:B6', `C6:${LAST}6`],
    freezeRows: TABLE_AT,
    choices: [{ range: results, options: [s.passed, s.failed, s.blocked], prompt: s.choose }],
    highlights: [
      { range: results, equals: s.passed, style: { fill: 'D9F2DC', color: '1E6B2E', bold: true } },
      { range: results, equals: s.failed, style: { fill: 'FADBD8', color: '9C1C12', bold: true } },
      { range: results, equals: s.blocked, style: { fill: 'FDF0C8', color: '7A5300', bold: true } },
    ],
    landscape: true,
  };

  const ref = `'${s.name}'!${results}`;
  const count = (label: string, formula: string, style?: CellStyle): SheetRow => ({ cells: [cell(label, LABEL), cell({ formula }, { bold: true, align: 'right', ...style })] });
  const resumo: Sheet = {
    name: s.summary,
    columns: [28, 12],
    rows: [
      { height: 24, cells: [cell(heading, { bold: true, size: 14 })] },
      { cells: [] },
      count(s.total, String(cases.length)),
      count(s.passed, `COUNTIF(${ref},"${s.passed}")`, { color: '1E6B2E' }),
      count(s.failed, `COUNTIF(${ref},"${s.failed}")`, { color: '9C1C12' }),
      count(s.blocked, `COUNTIF(${ref},"${s.blocked}")`, { color: '7A5300' }),
      count(s.open, `${cases.length}-COUNTA(${ref})`),
      { cells: [] },
      { cells: [cell(plan.finishedAt ? s.madeBy(new Date(plan.finishedAt).toLocaleDateString('pt-BR')) : '', { italic: true, color: MUTED })] },
    ],
    merges: ['A1:F1'],
  };
  return [roteiro, resumo];
}

/** O arquivo .xlsx do roteiro, em bytes. */
export function testPlanXlsx(input: TestPlanSheetInput): Uint8Array {
  return writeXlsx(testPlanSheets(input), t.testPlan.sheet.heading(input.task.cardId, input.task.title));
}
