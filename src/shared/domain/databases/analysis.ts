import type { AgentWorkStatus, PrevalidationProblem } from '../ai/model';
import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { redactSecrets } from '../../kernel/redact';

/**
 * "Analisar com o banco": o analista de dados lê a pergunta (a tarefa, ou um
 * pedido que chegou pelo Teams), consulta os bancos liberados, só lendo, e
 * responde em palavras simples com o que achou e as consultas que usou, para a
 * pessoa poder conferir. Aqui fica o que a IA respondeu, conferido.
 */

export type AnalysisConfidence = 'high' | 'medium' | 'low';

export interface AnalysisQuery {
  /** O banco, pelo nome que a pessoa deu. */
  database: string;
  sql: string;
  /** O que a consulta mostrou, numa frase. */
  showed: string;
}

export interface DataAnalysis {
  runId: string;
  status: AgentWorkStatus;
  startedAt: string;
  finishedAt?: string;
  progress?: string;
  /** O que foi perguntado. */
  question: string;
  /** Os bancos que o analista podia consultar nesta análise. */
  databaseIds: string[];
  /** A resposta, em 1 a 4 frases. */
  answer?: string;
  /** O que sustenta a resposta: números, casos achados. */
  findings?: string[];
  /** As consultas que ele usou para chegar lá (o SQL, para conferir no DBeaver). */
  queries?: AnalysisQuery[];
  /** O que pode estar errado ou faltou ver. */
  caveats?: string[];
  /** O que fazer agora, quando há algo. */
  next?: string[];
  confidence?: AnalysisConfidence;
  /** Quantas consultas foram feitas ao banco durante a análise. */
  ran?: number;
  credits?: number;
  model?: string;
  problem?: PrevalidationProblem | 'no-database';
  /**
   * Veio do arquivo: só a conclusão e o SQL ficaram guardados. Os números e
   * casos que o banco devolveu (`findings`, `showed`) não vão para o disco.
   */
  trimmed?: true;
}

export interface DataAnalysisAnswer {
  answer: string;
  findings: string[];
  queries: AnalysisQuery[];
  caveats: string[];
  next: string[];
  confidence: AnalysisConfidence;
}

const MAX_ANSWER = 1200;
const MAX_LINE = 500;
const MAX_SQL = 4000;

const said = (value: unknown, max: number): string => redactSecrets(cleanText(value, max, { oneLine: true }));
const lines = (value: unknown, max: number): string[] =>
  (Array.isArray(value) ? value : [])
    .map((line) => said(line, MAX_LINE))
    .filter(Boolean)
    .slice(0, max);

export function readDataAnalysisAnswer(raw: unknown): DataAnalysisAnswer | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const text = said(answer['answer'], MAX_ANSWER);
  if (!text) return null;
  const queries = (Array.isArray(answer['queries']) ? answer['queries'] : []).flatMap((item): AnalysisQuery[] => {
    if (!isRecord(item)) return [];
    const sql = redactSecrets(cleanText(item['sql'], MAX_SQL));
    if (!sql) return [];
    return [{ database: said(item['database'], 120), sql, showed: said(item['showed'], MAX_LINE) }];
  });
  const confidence = (['high', 'medium', 'low'] as const).find((each) => each === answer['confidence']) ?? 'medium';
  return {
    answer: text,
    findings: lines(answer['findings'], 12),
    queries: queries.slice(0, 12),
    caveats: lines(answer['caveats'], 6),
    next: lines(answer['next'], 6),
    confidence,
  };
}

/** A pergunta de uma tarefa: o título, o que o card diz e o que precisa ficar pronto. */
export function questionOf(task: { title: string; summary: string; acceptance: readonly string[] }): string {
  return [task.title, task.summary, ...task.acceptance.map((line) => `- ${line}`)].filter((part) => part.trim()).join('\n').slice(0, 4000);
}
