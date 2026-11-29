/**
 * O que o app e o processo à parte da IA local dizem um ao outro.
 *
 * O processo roda o modelo (node-llama-cpp, que é o llama.cpp) longe da janela:
 * na prioridade mais baixa, com metade dos núcleos, e só enquanto é preciso.
 * Pará-lo é como a memória dele volta, e como uma resposta longa é interrompida
 * quando a pessoa volta ao computador.
 */

/** Os dois modelos que este processo roda: um acha notas pelo sentido, o outro julga pares de notas para o jardineiro. A voz tem um processo à parte (../voice). */
export type LlamaPurpose = 'search' | 'gardener';

/**
 * Um JSON schema no subconjunto que o motor transforma em gramática, para que a
 * resposta tenha sempre este formato: `enum`, `const`, `oneOf`, `minLength`/`maxLength`
 * de texto, `minItems`/`maxItems` de lista. Toda propriedade é sempre escrita
 * (`required` não é lido), e o modelo nunca vê as `description`s.
 */
export type AnswerSchema = Record<string, unknown>;

export type LocalAiRequest =
  | { kind: 'hello' }
  | { kind: 'load'; purpose: LlamaPurpose; modelPath: string; contextSize: number }
  | { kind: 'unload'; purpose: LlamaPurpose }
  | { kind: 'embed'; texts: string[] }
  | { kind: 'ask'; system: string; prompt: string; schema: AnswerSchema; maxTokens: number };

/** Por que um pedido falhou, em poucas palavras que o app pode transformar em palavras simples para a pessoa. */
export type LocalAiProblem =
  /** Os próprios arquivos do motor não carregaram: faltam, o antivírus os bloqueou, ou falta o runtime de C++. */
  | 'missing-runtime'
  /** Não há memória suficiente para o modelo. */
  | 'no-memory'
  /** O arquivo de modelo falta ou não é um modelo que o motor consegue ler. */
  | 'bad-file'
  /** Uma pergunta para um modelo que não está carregado. */
  | 'not-loaded'
  /** O processo parou sozinho. */
  | 'crashed'
  /** O processo demorou demais e foi parado. */
  | 'timeout'
  /** O app o parou: a pessoa voltou, ou o trabalho foi cancelado. */
  | 'stopped';

export interface LocalAiHello {
  /** A versão do node-llama-cpp. */
  engine: string;
  /** Quantos núcleos ele pode usar. */
  threads: number;
  /** De onde os próprios arquivos do motor foram carregados: a parte nativa dele e o runtime de C++ ao lado. */
  loadedFrom: string[];
}

export interface Loaded {
  purpose: LlamaPurpose;
  /** Quanto tempo levou para carregar. */
  seconds: number;
  contextSize: number;
}

export interface Embedded {
  /** Um vetor por texto, na mesma ordem, cada um de comprimento 1. */
  vectors: number[][];
}

export interface Answered {
  /** A resposta, já lida como JSON e conferida contra o schema. */
  answer: unknown;
  /** Quantos pedaços de texto (tokens) a resposta levou, e quanto tempo. */
  tokens: number;
  seconds: number;
}

export type ResultOf<R extends LocalAiRequest> = R extends { kind: 'hello' }
  ? LocalAiHello
  : R extends { kind: 'load' }
    ? Loaded
    : R extends { kind: 'embed' }
      ? Embedded
      : R extends { kind: 'ask' }
        ? Answered
        : null;

/** Um pedido a caminho do processo, com o número que a resposta dele vai levar. */
export type Envelope = { id: number } & LocalAiRequest;

export type Reply = { id: number; ok: true; result: unknown } | { id: number; ok: false; problem: LocalAiProblem; detail?: string };

export function isReply(message: unknown): message is Reply {
  if (typeof message !== 'object' || message === null) return false;
  const reply = message as Record<string, unknown>;
  return typeof reply['id'] === 'number' && typeof reply['ok'] === 'boolean';
}
