import type { Task, TestCase, TestCaseKind } from '../model';
import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { redactSecrets } from '../../kernel/redact';

/**
 * O especialista em teste: lê a tarefa (e o código, só lendo) e escreve o
 * roteiro de teste manual para quem vai validar, uma pessoa que não é
 * técnica. Aqui fica o que a IA respondeu, conferido: sem caso, ou com um
 * caso sem passos ou sem o resultado esperado, não vale.
 */

const KINDS: readonly TestCaseKind[] = ['main', 'variation', 'regression'];
const MAX_INTRO = 600;
const MAX_TITLE = 200;
const MAX_LINE = 400;
const MAX_STEPS = 15;
const MAX_CASES = 25;
const MAX_BEFORE = 8;

const said = (value: unknown, max: number): string => redactSecrets(cleanText(value, max, { oneLine: true }));
const lines = (value: unknown, max: number): string[] =>
  (Array.isArray(value) ? value : [])
    .map((line) => said(line, MAX_LINE))
    .filter(Boolean)
    .slice(0, max);

export interface TestPlanAnswer {
  intro: string;
  before: string[];
  cases: TestCase[];
  credits: number;
  model: string;
}

export function readTestPlanAnswer(raw: unknown): Omit<TestPlanAnswer, 'credits' | 'model'> | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const cases = (Array.isArray(answer['cases']) ? answer['cases'] : []).flatMap((item): TestCase[] => {
    if (!isRecord(item)) return [];
    const title = said(item['title'], MAX_TITLE);
    const steps = lines(item['steps'], MAX_STEPS).map((step) => step.replace(/^\s*\d+[.)-]\s*/, ''));
    const expected = said(item['expected'], MAX_LINE);
    if (!title || steps.length === 0 || !expected) return [];
    const kind = KINDS.find((each) => each === item['kind']) ?? 'main';
    const data = said(item['data'], MAX_LINE);
    return [{ title, kind, steps, expected, ...(data ? { data } : {}) }];
  });
  if (cases.length === 0) return null;
  // Os principais primeiro, depois as variações e, no fim, o que não pode quebrar.
  const ordered = KINDS.flatMap((kind) => cases.filter((each) => each.kind === kind)).slice(0, MAX_CASES);
  return { intro: said(answer['intro'], MAX_INTRO), before: lines(answer['before'], MAX_BEFORE), cases: ordered };
}

/** O nome do arquivo do roteiro: "roteiro-de-teste-4521.xlsx", ou com o título quando a tarefa não tem card. */
export function testPlanFileName(task: Pick<Task, 'cardId' | 'title' | 'id'>): string {
  const slug = task.title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return `roteiro-de-teste-${task.cardId ?? (slug || task.id.replace(/[^a-z0-9]+/gi, '-').toLowerCase())}.xlsx`;
}
