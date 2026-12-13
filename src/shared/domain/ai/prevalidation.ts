import type { FindingSection } from '../model';
import type { RememberIdea } from '../brain/brain-judge';
import type { SentNote, SimilarTask } from '../brain/brain-search';
import { cleanText, compact, isRecord, jsonIn, plainRepositoryPath } from '../checkin/answers';
import { readIdeas } from '../brain/brain-judge';

export { plainRepositoryPath } from '../checkin/answers';
import { redactSecrets } from '../../kernel/redact';

/**
 * O que a IA respondeu depois de ler o código de uma tarefa, conferido antes
 * que algo o mostre: um repositório que ela cita precisa ser um dos que ela
 * recebeu, um caminho precisa ser um caminho simples dentro dele, uma nota
 * precisa ser uma das que foram enviadas a ela, e tudo o que parece um segredo
 * que ela possa ter lido no código é tirado.
 */

const MAX_UNDERSTANDING = 1500;
const MAX_FINDING = 600;
const MAX_WHY = 300;
const MAX_FINDINGS = 30;

const SECTIONS: readonly FindingSection[] = ['where', 'changes', 'questions', 'risks'];
const SIZES = ['small', 'medium', 'large'] as const;
const CONFIDENCES = ['low', 'medium', 'high'] as const;

const MAX_LINE = 300;
const MAX_LINES = 8;

/** Uma lista de frases curtas da IA: sem vazias, sem segredos, no máximo umas poucas. */
const lines = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [])
    .map((line) => redactSecrets(cleanText(line, MAX_LINE, { oneLine: true })))
    .filter(Boolean)
    .slice(0, MAX_LINES);

const oneOf = <T extends string>(value: unknown, options: readonly T[]): T | undefined =>
  options.includes(value as T) ? (value as T) : undefined;

/** A resposta, conferida; `null` quando não dá para lê-la de jeito nenhum. Créditos e modelo vêm da sessão, não da resposta. */
export function readPrevalidationAnswer(
  raw: unknown,
  input: Pick<PrevalidationInput, 'repositories' | 'notes'>,
): Omit<PrevalidationAnswer, 'credits' | 'model'> | null {
  const answer = typeof raw === 'string' ? jsonIn(raw) : raw;
  if (!isRecord(answer)) return null;
  const said = (value: unknown, max: number): string => redactSecrets(cleanText(value, max));
  const understanding = said(answer['understanding'], MAX_UNDERSTANDING);
  if (!understanding) return null;

  const repositories = new Set(input.repositories.map((repository) => repository.name));
  const notes = new Set(input.notes.map((note) => note.id));
  const findings = (Array.isArray(answer['findings']) ? answer['findings'] : [])
    .flatMap((finding): PrevalidationAnswer['findings'] => {
      if (!isRecord(finding)) return [];
      const section = oneOf(finding['section'], SECTIONS);
      const text = said(finding['text'], MAX_FINDING);
      if (!section || !text) return [];
      const repository = typeof finding['repository'] === 'string' && repositories.has(finding['repository']) ? finding['repository'] : undefined;
      return [compact({ section, text, repository, path: plainRepositoryPath(finding['path']) })];
    })
    .slice(0, MAX_FINDINGS);

  return {
    understanding,
    size: oneOf(answer['size'], SIZES) ?? 'medium',
    sizeWhy: said(answer['sizeWhy'], MAX_WHY),
    // Não dizer o quanto tem certeza conta como pouca certeza.
    confidence: oneOf(answer['confidence'], CONFIDENCES) ?? 'low',
    findings,
    usedNoteIds: (Array.isArray(answer['usedNoteIds']) ? answer['usedNoteIds'] : []).filter(
      (id): id is string => typeof id === 'string' && notes.has(id),
    ),
    remember: readIdeas(answer['remember'], repositories),
    acceptance: lines(answer['suggestedAcceptance']),
    testSteps: lines(answer['testSteps']),
  };
}

/** O que vai para a IA numa pré-validação. Nada mais sai do computador. */
export interface PrevalidationInput {
  /** A tarefa no app: as consultas ao banco que o agente fizer ficam registradas nela. */
  taskId?: string;
  task: {
    title: string;
    summary: string;
    acceptance: string[];
    requestedBy?: string;
    /** Pendências pedidas depois, nas palavras em que chegaram. */
    followUps: string[];
  };
  systemName?: string;
  /** O código que ela pode ler; o primeiro é onde ela começa. */
  repositories: Array<{ name: string; path: string; branch?: string }>;
  /** Do Cérebro: o resumo do sistema (`summary`), depois o que combina com este pedido. */
  notes: SentNote[];
  /** Tarefas terminadas parecidas com esta. */
  similar?: SimilarTask[];
  /** Pede o que vale lembrar, quando o Cérebro aprende sozinho. */
  remember: boolean;
  /** "auto" deixa o serviço escolher. */
  model: string;
  maxCredits: number;
  /** O que a pessoa escreveu na tela Agentes sobre o que este agente deve e não deve fazer (`domain/ai/agent-guides`). */
  instructions?: string;
}

export interface PrevalidationAnswer {
  understanding: string;
  size: 'small' | 'medium' | 'large';
  sizeWhy: string;
  confidence: 'low' | 'medium' | 'high';
  findings: Array<{ section: FindingSection; text: string; repository?: string; path?: string }>;
  /** As notas que ela diz que usou. */
  usedNoteIds: string[];
  /** O que ela achou que vale lembrar, no máximo umas poucas coisas. */
  remember: RememberIdea[];
  /** Num card vago: os critérios de aceite e os passos de teste que ela sugere. Vazios num card bem escrito. */
  acceptance?: string[];
  testSteps?: string[];
  credits: number;
  model: string;
}

/* ------------------------------------------- não pagar duas vezes (ideia 5) */

/** Um resumo curto e estável de um texto (cyrb53): igual para o mesmo texto, diferente para quase qualquer mudança. */
export function shortHash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/**
 * O que a pré-validação leu, num resumo: o texto da tarefa, o código (o commit
 * de cada repositório, com as mudanças locais), o modelo, as instruções do
 * agente e as notas que foram junto. Com o mesmo resumo, a resposta anterior
 * continua valendo e nada é pago de novo.
 */
export function prevalidationKey(input: {
  text: string;
  systemId: string;
  model: string;
  code: readonly string[];
  noteIds: readonly string[];
  similarIds?: readonly string[];
  instructions?: unknown;
}): string {
  return shortHash(
    JSON.stringify([input.text, input.systemId, input.model, [...input.code], [...input.noteIds].sort(), [...(input.similarIds ?? [])].sort(), input.instructions ?? null]),
  );
}
