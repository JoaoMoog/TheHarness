import type { Variable } from '../model';
import { checkVariable, variableDef, variableValue } from '../connections/variables';

/**
 * Ajustes em perguntas: as variáveis que mudam como o Maestro trabalha (não
 * como ele se conecta) viram perguntas em português, com respostas prontas e
 * um bom padrão. As mesmas variáveis continuam em Ajustes › Avançado, com o
 * nome técnico, para quem quiser; o que se responde aqui é o que fica lá.
 *
 * O que só serve para conectar (endereços, IDs, tokens, pastas, regiões) não
 * vira pergunta: os botões de Conexões preenchem, e o Avançado mostra.
 */

export type QuestionGroupId = 'ai' | 'quality' | 'spend' | 'health' | 'requests';

/** Uma resposta pronta: o valor da variável e se é o padrão. */
export interface Answer {
  value: string;
  isDefault: boolean;
}

export type Question =
  /** Escolher uma das respostas. */
  | { variable: string; kind: 'choice'; answers: readonly string[] }
  /** Um número, de `min` em diante, numa unidade (créditos, minutos, erros). */
  | { variable: string; kind: 'number'; unit: QuestionUnit; min: number; max: number };

export type QuestionUnit = 'credits' | 'minutes' | 'errors' | 'dollars' | 'lines' | 'points';

export interface QuestionGroup {
  id: QuestionGroupId;
  questions: readonly Question[];
}

const choice = (variable: string, answers?: readonly string[]): Question => ({
  variable,
  kind: 'choice',
  answers: answers ?? variableDef(variable)?.options ?? [],
});

const number = (variable: string, unit: QuestionUnit, max: number): Question => ({
  variable,
  kind: 'number',
  unit,
  min: variableDef(variable)?.min ?? 1,
  max,
});

/** As vozes do Amazon Polly que falam português do Brasil. */
/** Leo e Carolina chegaram em out/2026, só no motor generativo: mais naturais com números, datas e horários. */
export const POLLY_VOICES = ['Camila', 'Carolina', 'Vitoria', 'Leo', 'Thiago'] as const;

export const QUESTION_GROUPS: readonly QuestionGroup[] = [
  {
    id: 'ai',
    questions: [choice('RESUMO_IA'), choice('BUILD_CORRECAO_IA'), choice('REVISAO_IA')],
  },
  {
    id: 'quality',
    questions: [
      choice('CRITERIOS_VIRAM_TESTES'),
      choice('PRONTO_ANTES_HML'),
      number('PR_LIMITE_LINHAS', 'lines', 20_000),
      choice('TESTES_DO_QUE_MUDOU'),
      choice('REVISAO_PELO_RISCO'),
      number('REVISAO_RISCO_BAIXO_ATE', 'points', 100),
      number('REVISAO_RISCO_ALTO_DESDE', 'points', 100),
    ],
  },
  {
    id: 'spend',
    // Um orçamento só (0.36.0): o limite do dia e o teto por trabalho saem dele, e os dois em créditos ficam em Avançado.
    questions: [number('IA_ORCAMENTO_MES', 'dollars', 1_000_000)],
  },
  {
    id: 'health',
    questions: [number('SAUDE_JANELA_MINUTOS', 'minutes', 24 * 60), number('SAUDE_LIMITE_ERROS', 'errors', 10_000)],
  },
  {
    id: 'requests',
    questions: [choice('TEAMS_CARD'), choice('POLLY_VOZ', POLLY_VOICES)],
  },
];

/** As variáveis que têm pergunta. */
export const QUESTION_VARIABLES: readonly string[] = QUESTION_GROUPS.flatMap((group) => group.questions.map((question) => question.variable));

/** A resposta de agora: o valor em uso (o dado ou o padrão) e se alguém mudou o padrão. */
export function currentAnswer(variables: readonly Variable[], name: string): { value: string; changed: boolean } {
  const found = variables.find((variable) => variable.name === name);
  const value = variableValue(variables, name) ?? '';
  return { value, changed: found !== undefined && found.source !== 'default' };
}

/** As respostas prontas de uma pergunta de escolha, com o padrão marcado. */
export function answersOf(question: Extract<Question, { kind: 'choice' }>): Answer[] {
  const fallback = variableDef(question.variable)?.fallback;
  return question.answers.map((value) => ({ value, isDefault: value === fallback }));
}

/**
 * Confere uma resposta antes de guardar. Um número fora do que a pergunta
 * aceita volta como problema; o resto segue a mesma conferência do Avançado.
 */
export function checkAnswer(question: Question, raw: string): { value: string } | { problem: 'not-a-number' | 'not-an-option' | 'empty' } {
  const value = raw.trim();
  if (!value) return { problem: 'empty' };
  if (question.kind === 'choice') {
    // A voz não é uma escolha no Avançado (lá cabe qualquer voz do Polly), mas aqui são só as do português.
    const chosen = question.answers.find((answer) => answer.toLowerCase() === value.toLowerCase());
    return chosen ? { value: chosen } : { problem: 'not-an-option' };
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < question.min || parsed > question.max) return { problem: 'not-a-number' };
  const checked = checkVariable(question.variable, String(parsed));
  return 'value' in checked ? checked : { problem: 'not-a-number' };
}

/** Créditos do Copilot em dólares: 1 crédito vale US$ 0,01. */
export function creditsInDollars(credits: number): number {
  return credits / 100;
}
