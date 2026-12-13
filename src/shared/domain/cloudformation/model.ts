import type { AgentWorkStatus, PrevalidationProblem } from '../ai/model';
import { cleanText, isRecord, jsonIn } from '../checkin/answers';
import { redactSecrets } from '../../kernel/redact';

/**
 * "Conferir CloudFormation": o especialista em CloudFormation e API Gateway lê
 * os modelos da tarefa, confere cada um aqui no computador, confere a conexão
 * da AWS e, quando dá, faz um rascunho da subida (um change set) que é apagado
 * em seguida, sem criar nenhum recurso. No fim diz, em palavras simples, se a
 * subida vai funcionar, o que vai falhar e como corrigir.
 *
 * O que a AWS respondeu fica anotado aqui (`evidence`), tal como veio: a tela
 * mostra isso ao lado do que a IA concluiu, para a pessoa poder conferir.
 */

export type CfnSeverity = 'error' | 'warning' | 'info';

/** Um achado da conferência local de um modelo. */
export interface CfnFinding {
  rule: string;
  severity: CfnSeverity;
  /** O id lógico do recurso, quando o achado é de um. */
  resource?: string;
  /** Onde no modelo: Resources/Api/Properties/... */
  path?: string;
  message: string;
  fix: string;
}

/** Um recurso que a subida mexeria, como o change set da AWS descreve. */
export interface CfnChange {
  action: 'Add' | 'Modify' | 'Remove' | 'Import' | 'Dynamic' | string;
  logicalId: string;
  type: string;
  /** Só numa mudança: se o recurso seria apagado e criado de novo. */
  replacement?: 'True' | 'False' | 'Conditional' | string;
}

/** Um problema que a validação da AWS (antes da subida) achou no change set. */
export interface CfnValidation {
  logicalId?: string;
  type?: string;
  /** FAIL: a subida não passaria; WARN: passaria, mas vale olhar. */
  mode?: 'FAIL' | 'WARN' | string;
  name?: string;
  reason: string;
  path?: string;
}

/** O que cada ferramenta do especialista viu, anotado pelo app (não pela IA). */
export type CloudEvidence =
  | { kind: 'identity'; at: string; ok: boolean; account?: string; who?: string; region: string; problem?: string }
  | { kind: 'lint'; at: string; repository: string; file: string; errors: number; warnings: number; findings: CfnFinding[] }
  | {
      kind: 'dry-run';
      at: string;
      repository: string;
      file: string;
      stack: string;
      region: string;
      /** Pilha que já existe (update) ou nova (create). */
      mode?: 'create' | 'update';
      /** ok: rascunho pronto; no-changes: nada mudaria; failed: a AWS recusou; skipped: não deu para fazer. */
      status: 'ok' | 'no-changes' | 'failed' | 'skipped';
      reason?: string;
      changes: CfnChange[];
      validations: CfnValidation[];
      /** O rascunho (e a pilha vazia em revisão, numa pilha nova) foi apagado. */
      cleaned: boolean;
    };

export type CloudVerdict = 'will-work' | 'will-fail' | 'attention' | 'unclear';

export interface CloudProblem {
  /** Onde: arquivo, recurso. */
  where: string;
  what: string;
  fix: string;
  severity: CfnSeverity;
}

export interface CloudCheckAnswer {
  verdict: CloudVerdict;
  /** Em 1 a 3 frases, para quem não é especialista. */
  summary: string;
  problems: CloudProblem[];
  /** O que muda de endereço ou é substituído, e o que isso causa. */
  impact: string[];
  /** O que de fato foi conferido (local, conexão, rascunho na AWS). */
  checked: string[];
  next: string[];
}

export interface CloudCheck {
  runId: string;
  status: AgentWorkStatus;
  startedAt: string;
  finishedAt?: string;
  progress?: string;
  /** O que a pessoa pediu para olhar: a pilha, a região, uma dúvida. */
  ask: CloudAsk;
  evidence: CloudEvidence[];
  answer?: CloudCheckAnswer;
  credits?: number;
  model?: string;
  problem?: PrevalidationProblem | 'no-code';
}

export interface CloudAsk {
  /** O nome da pilha, quando a pessoa sabe. Sem ele, o especialista procura no repositório (samconfig, pipeline). */
  stack?: string;
  /** A região; sem ela, a da conexão da AWS. */
  region?: string;
  /** Uma dúvida ou o que olhar com mais cuidado. */
  question?: string;
}

const VERDICTS: readonly CloudVerdict[] = ['will-work', 'will-fail', 'attention', 'unclear'];
const SEVERITIES: readonly CfnSeverity[] = ['error', 'warning', 'info'];
const MAX_TEXT = 1200;
const MAX_LINE = 500;
const MAX_ITEMS = 20;

const said = (value: unknown, max: number): string => redactSecrets(cleanText(value, max, { oneLine: true }));
const lines = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [])
    .map((line) => said(line, MAX_LINE))
    .filter(Boolean)
    .slice(0, MAX_ITEMS);

export function readCloudCheckAnswer(raw: unknown): CloudCheckAnswer | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const verdict = VERDICTS.find((each) => each === answer['verdict']);
  const summary = said(answer['summary'], MAX_TEXT);
  if (!verdict || !summary) return null;
  const problems = (Array.isArray(answer['problems']) ? answer['problems'] : [])
    .flatMap((item): CloudProblem[] => {
      if (!isRecord(item)) return [];
      const what = said(item['what'], MAX_LINE);
      if (!what) return [];
      const severity = SEVERITIES.find((each) => each === item['severity']) ?? 'warning';
      return [{ where: said(item['where'], 200), what, fix: said(item['fix'], MAX_LINE), severity }];
    })
    .slice(0, MAX_ITEMS);
  return { verdict, summary, problems, impact: lines(answer['impact']), checked: lines(answer['checked']), next: lines(answer['next']) };
}

/** O JSON que a IA devolve no fim. */
export const CLOUD_CHECK_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: [...VERDICTS] },
    summary: { type: 'string' },
    problems: {
      type: 'array',
      items: {
        type: 'object',
        properties: { where: { type: 'string' }, what: { type: 'string' }, fix: { type: 'string' }, severity: { type: 'string', enum: [...SEVERITIES] } },
        required: ['where', 'what', 'fix', 'severity'],
        additionalProperties: false,
      },
    },
    impact: { type: 'array', items: { type: 'string' } },
    checked: { type: 'array', items: { type: 'string' } },
    next: { type: 'array', items: { type: 'string' } },
  },
  required: ['verdict', 'summary', 'problems', 'impact', 'checked', 'next'],
  additionalProperties: false,
} as const;

/** Recursos que, substituídos, mudam o endereço que os clientes chamam. */
const ADDRESS_TYPES = new Set(['AWS::ApiGateway::RestApi', 'AWS::ApiGatewayV2::Api', 'AWS::ApiGateway::DomainName', 'AWS::ApiGatewayV2::DomainName', 'AWS::CloudFront::Distribution']);

/** Se a mudança apaga ou substitui algo (o que mais pede atenção). */
export const isRisky = (change: CfnChange): boolean => change.action === 'Remove' || change.replacement === 'True' || change.replacement === 'Conditional';

/** Se a mudança troca o endereço da API (substituir a RestApi ou o domínio dá um endereço novo). */
export const changesAddress = (change: CfnChange): boolean => ADDRESS_TYPES.has(change.type) && (change.action === 'Remove' || change.replacement === 'True' || change.replacement === 'Conditional');

/** Os rascunhos na AWS que falharam ou que pedem atenção, para o resumo da tela. */
export function evidenceSummary(evidence: readonly CloudEvidence[]): { identity?: Extract<CloudEvidence, { kind: 'identity' }>; files: number; errors: number; warnings: number; dryRuns: Array<Extract<CloudEvidence, { kind: 'dry-run' }>> } {
  const identities = evidence.filter((each): each is Extract<CloudEvidence, { kind: 'identity' }> => each.kind === 'identity');
  const lints = evidence.filter((each): each is Extract<CloudEvidence, { kind: 'lint' }> => each.kind === 'lint');
  const latest = new Map<string, Extract<CloudEvidence, { kind: 'lint' }>>();
  for (const lint of lints) latest.set(`${lint.repository}/${lint.file}`, lint);
  const files = [...latest.values()];
  return {
    ...(identities.at(-1) ? { identity: identities.at(-1)! } : {}),
    files: files.length,
    errors: files.reduce((sum, each) => sum + each.errors, 0),
    warnings: files.reduce((sum, each) => sum + each.warnings, 0),
    dryRuns: evidence.filter((each): each is Extract<CloudEvidence, { kind: 'dry-run' }> => each.kind === 'dry-run'),
  };
}

/** Uma conta da AWS mostrada pela metade: 1234••••9012. */
export const maskAccount = (account: string): string => (account.length >= 8 ? `${account.slice(0, 4)}••••${account.slice(-4)}` : account);

/** Se o card fala de infraestrutura da AWS (CloudFormation, API Gateway, SAM, pilha): o bloco aparece mais em cima na tarefa. */
export function mentionsCloud(task: { title: string; summary: string; acceptance?: readonly string[] }): boolean {
  const text = [task.title, task.summary, ...(task.acceptance ?? [])].join(' ');
  return /cloud\s?formation|\bcfn\b|api\s?gateway|apigateway|\bsam\b|\bstack\b|\bpilha\b|lambda|change\s?set|\binfra/i.test(text);
}
